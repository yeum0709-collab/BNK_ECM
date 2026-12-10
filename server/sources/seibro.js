// SEIBRO 오픈플랫폼(한국예탁결제원) — https://openplatform.seibro.or.kr
//  호출 형식: https://seibro.or.kr/OpenPlatform/callOpenAPI.jsp?key=KEY&apiId=API&params=K1:V1,K2:V2
//  응답 형식(XML): <SeibroAPI><vector result="N"><data><result><FIELD value="..."/>...</result></data>...</vector></SeibroAPI>
//
//  - getBondOptionXrcInfo (ERLY_RED_DT)  : 날짜별 조기상환(Put/Call) 일정 → 조기상환 예정
//  - getBondIssuInfo (ISSU_DT)           : 날짜별 채권 발행내역 → 만기도래 대상 모집
//  - getBondStatInfo (ISIN)              : 종목 상세(발행금액·발행잔액·표면이율·만기보장수익률·만기일)
//  - getXrcStkStatInfo (XRC_STK_ISIN)    : 주식 기준 연결 CB/BW/EB 목록과 현재 행사가
// ──────────────────────────────────────────────
import { fetchT, num, dash, HttpError } from '../util.js';

const BASE = 'https://seibro.or.kr/OpenPlatform/callOpenAPI.jsp';

export async function seibroGet(env, budget, apiId, params) {
  if (!env.SEIBRO_API_KEY) throw new HttpError(400, 'SEIBRO_API_KEY가 설정되지 않았습니다.');
  budget?.take(1, 'seibro');
  const p = Object.entries(params)
    .map(([k, v]) => `${k}:${v}`)
    .join(',');
  const url = `${env.SEIBRO_BASE || BASE}?key=${encodeURIComponent(env.SEIBRO_API_KEY)}&apiId=${apiId}&params=${encodeURIComponent(p)}`;
  let lastErr;
  for (let i = 0; i < 2; i++) {
    const res = await fetchT(url, { redirect: 'manual' }, 20000);
    if (res.status >= 300 && res.status < 400) throw new Error('SEIBRO: 인증키 또는 접근 권한을 확인하세요(리다이렉트 응답).');
    if (!res.ok) throw new Error(`SEIBRO HTTP ${res.status}`);
    const xml = await res.text();
    try {
      return parseSeibroXml(xml);
    } catch (e) {
      lastErr = e;
      if (!e.transient) throw e; // 일시 오류(003)만 1회 재시도
    }
  }
  throw lastErr;
}

const decode = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function parseSeibroXml(xml) {
  const vm = xml.match(/<vector[^>]*\sresult="(\d+)"/i);
  if (!vm) {
    const code = (xml.match(/<code\s+value="([^"]*)"/i) || [])[1];
    const content = (xml.match(/<content\s+value="([^"]*)"/i) || [])[1];
    const valid = (xml.match(/validErrorMsg\s+value="([^"]*)"/i) || [])[1];
    const err = new Error(`SEIBRO: ${valid || content || '응답 형식을 읽지 못했습니다.'}`);
    if (code === '003') err.transient = true;
    throw err;
  }
  if (vm[1] === '0') return [];
  const rows = [];
  for (const m of xml.matchAll(/<result>([\s\S]*?)<\/result>/gi)) {
    const rec = {};
    for (const f of m[1].matchAll(/<([A-Za-z0-9_]+)\s+value="([^"]*)"\s*\/?>/g)) rec[f[1].toUpperCase()] = decode(f[2]);
    rows.push(rec);
  }
  return rows;
}

/** 채권명으로 주식관련사채(CB/BW/EB) 후보 판별 — 예: "한일철강2(사모/전/풋)", "씨제이 씨지브이 35CB" */
export function looksStockLinked(name) {
  const n = String(name || '');
  return /CB|BW|EB|전환|신주인수권|교환|[(/]\s*(전|신|교)\s*[/)]/.test(n);
}

export const KIND_BY_CODE = { 1: 'CB', 2: 'EB', 3: 'BW', 4: 'BW' }; // PARTICUL_BOND_KIND_TPCD
const RECU = { 11: '공모', 12: '사모', 21: '매출' };
export const OPTION = { 9401: 'Call', 9402: 'Put', 9403: 'Call+Put', 9404: 'Note' };

/** getBondStatInfo 한 건 → issues 행(주식관련사채가 아니면 null) */
export function mapBondStat(r) {
  const kind = KIND_BY_CODE[r.PARTICUL_BOND_KIND_TPCD];
  if (!kind) return null;
  return {
    category: kind,
    corp_name: corpFromBondName(r.KOR_SECN_NM),
    round: roundFromBondName(r.KOR_SECN_NM),
    method: RECU[r.RECU_WHCD] || null,
    pay_date: dash(r.ISSU_DT),
    maturity_date: dash(r.XPIR_DT),
    amount: num(r.FIRST_ISSU_AMT),
    remaining: num(r.ISSU_REMA),
    coupon: num(r.COUPON_RATE),
    ytm: num(r.XPIR_GUAR_PRATE) || null,
    _bond_name: r.KOR_SECN_NM,
    _option: OPTION[r.OPTION_TPCD] || null,
  };
}

/** "한일철강2(사모/전/풋)" → "한일철강",  "씨제이 씨지브이 35CB(신종)" → "씨제이 씨지브이" */
export function corpFromBondName(name) {
  const n = String(name || '').replace(/\(.*$/, '').trim();
  return n.replace(/\s*\d+\s*(CB|BW|EB)?\s*$/i, '').trim() || n;
}
export function roundFromBondName(name) {
  const n = String(name || '').replace(/\(.*$/, '').trim();
  const m = n.match(/(\d+)\s*(CB|BW|EB)?\s*$/i);
  return m ? m[1] : null;
}
