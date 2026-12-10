// DART 공시 원문(document.xml)에서 조기상환수익률(YTP)·매도청구 수익률(YTC) 읽기
//  - 구조화 API(cvbdIsDecsn 등)에는 YTP·YTC 칸이 없어서, 발행결정 공시 원문의
//    「조기상환청구권(Put Option)에 관한 사항」「매도청구권(Call Option)에 관한 사항」 문장에서 찾는다.
//  - 문구가 회사마다 달라 100% 정확하지는 않다. 찾은 문장을 yield_src 에 남겨 화면에서 확인할 수 있게 한다.
// ──────────────────────────────────────────────
import { HttpError } from '../util.js';
import { dartFetch } from './dart.js';

const BASE = 'https://opendart.fss.or.kr/api';

/** 공시 원문 ZIP → 본문 텍스트 */
export async function fetchDocumentText(env, budget, rceptNo) {
  if (!env.DART_API_KEY) throw new HttpError(400, 'DART_API_KEY가 설정되지 않았습니다.');
  const url = `${env.DART_BASE || BASE}/document.xml?crtfc_key=${encodeURIComponent(env.DART_API_KEY)}&rcept_no=${rceptNo}`;
  const res = await dartFetch(env, budget, url, 25000);
  if (!res.ok) throw new Error(`DART 원문 HTTP ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (!(buf[0] === 0x50 && buf[1] === 0x4b)) {
    // ZIP이 아니면 오류 응답(XML)
    const t = new TextDecoder().decode(buf.slice(0, 500));
    const msg = (t.match(/<message>([^<]*)<\/message>/) || [])[1];
    throw new Error(`DART 원문: ${msg || '응답 형식 오류'}`);
  }
  const files = await unzip(buf);
  const main = files.find((f) => f.name.endsWith(`${rceptNo}.xml`)) || files.find((f) => f.name.endsWith('.xml'));
  if (!main) throw new Error('DART 원문: XML 파일이 없습니다.');
  return xmlToText(decodeXml(main.data));
}

/** 최소 ZIP 해제(중앙 디렉터리 기준, 저장·deflate 방식) */
export async function unzip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('ZIP 형식 오류');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    const lNameLen = dv.getUint16(local + 26, true);
    const lExtraLen = dv.getUint16(local + 28, true);
    const start = local + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;
    out.push({ name, data });
  }
  return out;
}

function decodeXml(bytes) {
  const head = new TextDecoder('utf-8').decode(bytes.subarray(0, 200));
  const enc = (head.match(/encoding="([^"]+)"/i) || [])[1];
  if (enc && !/utf-?8/i.test(enc)) {
    try {
      return new TextDecoder(enc.toLowerCase()).decode(bytes);
    } catch {
      /* utf-8로 */
    }
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/** DART XML → 줄바꿈이 살아 있는 평문 */
export function xmlToText(xml) {
  return xml
    .replace(/&cr;/gi, '\n')
    .replace(/<\/(P|TR|TITLE|TABLE)>|<BR\s*\/?>/gi, '\n')
    .replace(/<\/T[DHU]>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/[ \t ]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n');
}

const NUM = '(\\d{1,2}(?:\\.\\d{1,4})?)\\s*%';
const PUT_HEAD = /조기\s*상환\s*청구권|Put\s*Option|풋\s*옵션/gi;
const CALL_HEAD = /매도\s*청구권|Call\s*Option|콜\s*옵션/gi;

/** 제목이 나오는 곳마다 그 뒤 3,000자(다른 옵션 제목이 나오면 거기까지)를 구간으로 */
function sections(text, head, other) {
  const out = [];
  for (const m of text.matchAll(head)) {
    let seg = text.slice(m.index, m.index + 3000);
    other.lastIndex = 0;
    const rest = seg.slice(20);
    const o = rest.search(other);
    if (o >= 0) seg = seg.slice(0, o + 20);
    out.push(seg);
    if (out.length >= 8) break;
  }
  return out;
}

function find(segs, keyed) {
  // 이름이 붙은 수익률 문구를 모든 구간에서 먼저 찾고, 없으면 "연 X%" 형태를 찾는다
  const generic = new RegExp(`연\\s*(?:복리\\s*|단리\\s*)?${NUM}`);
  for (const re of [...keyed, generic]) {
    for (const seg of segs) {
      const m = re.exec(seg);
      if (!m) continue;
      const v = Number(m[1]);
      if (!(v >= 0 && v <= 20)) continue;
      const from = Math.max(0, m.index - 40);
      const src = seg.slice(from, m.index + m[0].length + 25).replace(/\s+/g, ' ').trim();
      return { value: v, src };
    }
  }
  return null;
}

/**
 * @returns {{ytp: number|null, ytc: number|null, src: string|null}}
 */
export function extractOptionYields(text) {
  const put = find(sections(text, PUT_HEAD, CALL_HEAD), [
    new RegExp(`조기\\s*상환\\s*(?:수익률|이율|이자율)[^%\\n]{0,60}?${NUM}`),
    new RegExp(`(?:YTP|Yield\\s*to\\s*Put)[^%\\n]{0,40}?${NUM}`, 'i'),
  ]);
  const call = find(sections(text, CALL_HEAD, PUT_HEAD), [
    new RegExp(`(?:매도\\s*청구\\s*(?:수익률|이율|이자율)|조기\\s*매도\\s*청구\\s*수익률|콜\\s*옵션\\s*수익률)[^%\\n]{0,60}?${NUM}`),
    new RegExp(`(?:YTC|Yield\\s*to\\s*Call)[^%\\n]{0,40}?${NUM}`, 'i'),
  ]);
  const src = [put && `[YTP] …${put.src}…`, call && `[YTC] …${call.src}…`].filter(Boolean).join('\n');
  return { ytp: put?.value ?? null, ytc: call?.value ?? null, src: src || null };
}
