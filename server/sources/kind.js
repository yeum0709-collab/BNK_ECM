// KIND (한국거래소 상장공시시스템) 상장법인목록 — 업종·지역 정보
//  https://kind.krx.co.kr/corpgeneral/corpList.do?method=download&searchType=13
//  EUC-KR 인코딩 HTML 표(회사명, 종목코드, 업종, 주요제품, 상장일, 결산월, 대표자명, 홈페이지, 지역 …)
// ──────────────────────────────────────────────
import { fetchT, UA, ymd, cacheGet, cachePut } from '../util.js';

const URL_ = 'https://kind.krx.co.kr/corpgeneral/corpList.do?method=download&searchType=13';

/** {종목코드: [업종, 지역]} — 하루 1회 캐시 */
export async function corpDirectory(env, budget, { cacheOnly = false } = {}) {
  const today = ymd();
  const cached = await cacheGet(env, `kind:corplist:${today}`, 36 * 3600);
  if (cached) return cached;
  if (cacheOnly) return null; // 무거운 파싱은 별도 요청에서만
  budget?.take();
  const res = await fetchT(env.KIND_URL || URL_, { headers: { 'user-agent': UA, referer: 'https://kind.krx.co.kr/' } }, 20000);
  if (!res.ok) throw new Error(`KIND HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  const html = decodeKorean(buf);
  const map = parseCorpList(html);
  if (Object.keys(map).length > 0) await cachePut(env, `kind:corplist:${today}`, map);
  return map;
}

export function decodeKorean(buf) {
  try {
    return new TextDecoder('euc-kr').decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

const tidy = (t) => {
  if (t.includes('<')) t = t.replace(/<[^>]+>/g, '');
  return t.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
};

/**
 * 표를 앞에서부터 한 번만 훑으며 필요한 칸만 꺼낸다.
 * (Cloudflare 무료 플랜은 요청당 CPU 10ms 제한이 있어 정규식 전체 매칭을 피한다)
 */
export function parseCorpList(html) {
  const low = html.toLowerCase();
  const rows = [];
  let pos = 0;
  for (;;) {
    const tr = low.indexOf('<tr', pos);
    if (tr < 0) break;
    const trEnd = low.indexOf('</tr', tr);
    const end = trEnd < 0 ? low.length : trEnd;
    const cells = [];
    let c = tr;
    for (;;) {
      let open = low.indexOf('<t', c);
      while (open >= 0 && open < end && low[open + 2] !== 'd' && low[open + 2] !== 'h') open = low.indexOf('<t', open + 2);
      if (open < 0 || open > end) break;
      const gt = low.indexOf('>', open);
      const close = low.indexOf('</t', gt);
      if (gt < 0 || close < 0) break;
      cells.push(html.slice(gt + 1, close));
      c = close + 3;
    }
    rows.push(cells);
    pos = end + 4;
  }
  if (!rows.length) return {};
  const head = rows[0].map(tidy);
  const iCode = head.indexOf('종목코드');
  const iSector = head.indexOf('업종');
  const iRegion = head.indexOf('지역');
  const iName = head.indexOf('회사명');
  if (iCode < 0) return {};
  const map = {};
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const code = tidy(r[iCode] || '').padStart(6, '0');
    if (code.length !== 6) continue;
    map[code] = [tidy(r[iSector] || ''), tidy(r[iRegion] || ''), tidy(r[iName] || '')];
  }
  return map;
}
