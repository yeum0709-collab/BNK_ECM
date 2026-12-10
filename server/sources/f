// KRX Open API (한국거래소 정보데이터시스템) — https://openapi.krx.co.kr
//  - idx/kospi_dd_trd, idx/kosdaq_dd_trd : 지수 일별시세
//  - sto/stk_bydd_trd, sto/ksq_bydd_trd  : 유가/코스닥 전종목 일별매매(상한가·하한가 계산, 현재가)
//  - sto/ksq_isu_base_info               : 코스닥 종목기본정보(소속부 = 벤처기업부 → 코스닥벤처 O)
// 인증키는 요청 헤더 AUTH_KEY 로 보낸다. 데이터는 거래일 다음 날 아침부터 조회된다.
// ──────────────────────────────────────────────
import { fetchT, num, ymd, addDays, isWeekend, HttpError, cacheGet, cachePut } from '../util.js';

const BASE = 'https://data-dbg.krx.co.kr/svc/apis';

export async function krxGet(env, budget, path, basDd) {
  if (!env.KRX_API_KEY) throw new HttpError(400, 'KRX_API_KEY가 설정되지 않았습니다.');
  budget?.take();
  const res = await fetchT(`${env.KRX_BASE || BASE}/${path}?basDd=${basDd}`, {
    headers: { AUTH_KEY: env.KRX_API_KEY, 'content-type': 'application/json' },
  });
  if (!res.ok) throw new Error(`KRX HTTP ${res.status} (${path})`);
  const j = await res.json();
  return j.OutBlock_1 || [];
}

/**
 * 가장 최근 거래일(오늘 제외)의 데이터를 찾는다. 결과는 날짜별로 D1에 캐시.
 * @returns {Promise<{basDd:string, rows:any[]}>}
 */
export async function latestDaily(env, budget, path, { maxBack = 8 } = {}) {
  const today = ymd();
  // 같은 날 이미 찾은 거래일이 있으면 그 날짜로 바로 조회(전체 데이터는 캐시하지 않음 — CPU 절약)
  const memo = await cacheGet(env, `krx:lastday:${today}`, 6 * 3600);
  if (memo?.basDd) {
    const rows = await krxGet(env, budget, path, memo.basDd);
    if (rows.length) return { basDd: memo.basDd, rows };
  }
  let d = addDays(today, -1);
  for (let i = 0; i < maxBack; i++, d = addDays(d, -1)) {
    if (isWeekend(d)) continue;
    const rows = await krxGet(env, budget, path, d);
    if (rows.length) {
      await cachePut(env, `krx:lastday:${today}`, { basDd: d });
      return { basDd: d, rows };
    }
  }
  return { basDd: null, rows: [] };
}

// KRX 호가가격단위(2023.1.25~ 유가·코스닥 동일)
export function tick(p) {
  if (p < 2000) return 1;
  if (p < 5000) return 5;
  if (p < 20000) return 10;
  if (p < 50000) return 50;
  if (p < 200000) return 100;
  if (p < 500000) return 500;
  return 1000;
}

/**
 * 상한가/하한가 판정: 등락률이 ±29% 이상이고, 한 호가 더 움직이면 ±30%를 넘는 경우
 * (호가단위 절사 규칙과 무관하게 동작)
 */
export function limitState(row) {
  const close = num(row.TDD_CLSPRC);
  const diff = num(row.CMPPREVDD_PRC);
  const rate = num(row.FLUC_RT);
  if (!close || diff === null || rate === null) return null;
  const base = close - diff;
  if (base <= 0) return null;
  if (rate >= 29 && close + tick(close) > base * 1.3) return 'upper';
  if (rate <= -29 && close - tick(close) < base * 0.7) return 'lower';
  return null;
}

/** 지수 행 정리 */
export function pickIndex(rows, names) {
  const out = [];
  for (const name of names) {
    const r = rows.find((x) => x.IDX_NM === name);
    if (r)
      out.push({
        name,
        close: num(r.CLSPRC_IDX),
        change: num(r.CMPPREVDD_IDX),
        rate: num(r.FLUC_RT),
        value: num(r.ACC_TRDVAL),
      });
  }
  return out;
}

/** 코스닥 소속부 맵 {종목코드: 소속부} — 하루 1회 캐시 */
export async function kosdaqSections(env, budget) {
  const today = ymd();
  const cached = await cacheGet(env, `krx:ksq_sect:${today}`, 24 * 3600);
  if (cached) return cached;
  const { rows } = await latestDaily(env, budget, 'sto/ksq_isu_base_info');
  const map = {};
  for (const r of rows) map[r.ISU_SRT_CD] = r.SECT_TP_NM || '';
  if (rows.length) await cachePut(env, `krx:ksq_sect:${today}`, map);
  return map;
}

/** 요청한 종목들의 전일 종가 {종목코드: [종가, 등락률], _date} — 하루 1회 캐시 (직접투자 패리티 계산용) */
export async function closingPrices(env, budget, codes) {
  const want = [...new Set(codes)].sort();
  const key = `krx:prices:${ymd()}:${want.join(',').slice(0, 400)}`;
  const cached = await cacheGet(env, key, 24 * 3600);
  if (cached) return cached;
  const stk = await latestDaily(env, budget, 'sto/stk_bydd_trd');
  const ksq = await latestDaily(env, budget, 'sto/ksq_bydd_trd');
  const set = new Set(want);
  const map = { _date: stk.basDd || ksq.basDd };
  for (const r of stk.rows) if (set.has(r.ISU_CD)) map[r.ISU_CD] = [num(r.TDD_CLSPRC), num(r.FLUC_RT)];
  for (const r of ksq.rows) if (set.has(r.ISU_CD)) map[r.ISU_CD] = [num(r.TDD_CLSPRC), num(r.FLUC_RT)];
  if (map._date) await cachePut(env, key, map);
  return map;
}

/** 종목코드 → 표준코드(ISIN). 보통주 기준: KR7 + 코드 + 00 + 검증숫자 */
export function stockIsin(code) {
  if (!/^[0-9A-Z]{6}$/.test(code || '')) return null;
  const body = `KR7${code}00`;
  return body + isinCheckDigit(body);
}

export function isinCheckDigit(body11) {
  const digits = body11
    .toUpperCase()
    .split('')
    .map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c))
    .join('');
  let total = 0;
  let double = true; // 오른쪽 끝(검증숫자 바로 앞)부터 두 배
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    total += d;
    double = !double;
  }
  return String((10 - (total % 10)) % 10);
}
