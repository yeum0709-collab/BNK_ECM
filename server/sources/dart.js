// OpenDART (금융감독원 전자공시) — https://opendart.fss.or.kr
// 사용 API
//  - 공시검색 list.json                     : 기간 내 주요사항보고서·증권신고서·소액공모 목록
//  - 주요사항보고서 cvbdIsDecsn / bdwtIsDecsn / exbdIsDecsn : CB / BW / EB 발행결정
//  - 주요사항보고서 piicDecsn / pifricDecsn  : 유상증자 / 유무상증자 결정
//  - 증권신고서 estkRs / bdRs               : 지분·채무증권 신고서(인수인 = 주관사)
//  - 기업개황 company.json                  : 본사 주소(부울경 판단)
// ──────────────────────────────────────────────
import { fetchT, num, sum, clean, parseKoDate, MARKET, HttpError, UA } from '../util.js';

const BASE = 'https://opendart.fss.or.kr/api';

/**
 * DART 요청 — 응답이 늦으면 한 번 더, 그래도 안 되면 http 주소로 한 번 더 시도한다.
 * (해외 서버에서 DART로 가는 연결이 가끔 오래 걸려 "The operation was aborted"가 나던 문제)
 */
export async function dartFetch(env, budget, url, ms = 25000) {
  if (env.DART_TIMEOUT_MS) ms = Number(env.DART_TIMEOUT_MS) || ms;
  const tries = [url, url];
  if (!env.DART_BASE && env.DART_HTTP_FALLBACK !== '0') tries.push(url.replace(/^https:/, 'http:'));
  let last;
  for (let i = 0; i < tries.length; i++) {
    budget?.take(1, 'dart');
    try {
      const res = await fetchT(tries[i], { headers: { 'user-agent': UA, accept: '*/*' } }, ms);
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) {
      if (e.budget) throw e;
      last = e;
    }
  }
  const why = last?.name === 'AbortError' || /abort/i.test(last?.message || '') ? `${Math.round(ms / 1000)}초 안에 응답 없음` : last?.message || '연결 실패';
  throw new Error(`DART 서버 응답 없음(${why}) — 잠시 뒤 자동으로 다시 시도합니다`);
}

export async function dartGet(env, budget, path, params = {}) {
  if (!env.DART_API_KEY) throw new HttpError(400, 'DART_API_KEY가 설정되지 않았습니다.');
  const u = new URL((env.DART_BASE || BASE) + path); // DART_BASE: 로컬 테스트용
  u.searchParams.set('crtfc_key', env.DART_API_KEY);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
  const res = await dartFetch(env, budget, u.toString());
  if (!res.ok) throw new Error(`DART HTTP ${res.status}`);
  const j = await res.json();
  if (j.status === '013') return { ...j, list: [], group: [] }; // 조회된 데이터 없음
  if (j.status === '020') throw new Error('DART 하루 사용한도(약 2만 건)를 넘었습니다 — 내일 0시 이후 이어서 진행합니다');
  if (j.status !== '000') throw new Error(`DART ${j.status} ${j.message || ''}`.trim());
  return j;
}

export const DETAIL_API = {
  CB: '/cvbdIsDecsn.json',
  BW: '/bdwtIsDecsn.json',
  EB: '/exbdIsDecsn.json',
  RIGHTS: '/piicDecsn.json',
  RIGHTS_FREE: '/pifricDecsn.json',
};

/** 공시 제목 → 처리 방식. 대상이 아니면 null */
export function classifyReport(reportNm) {
  const n = String(reportNm || '').replace(/\s/g, '');
  if (/철회/.test(n)) return null;
  if (n.includes('전환사채권발행결정')) return { kind: 'CB', api: DETAIL_API.CB };
  if (n.includes('신주인수권부사채권발행결정')) return { kind: 'BW', api: DETAIL_API.BW };
  if (n.includes('교환사채권발행결정')) return { kind: 'EB', api: DETAIL_API.EB };
  if (n.includes('유무상증자결정')) return { kind: 'RIGHTS', api: DETAIL_API.RIGHTS_FREE, free: true };
  if (n.includes('유상증자결정')) return { kind: 'RIGHTS', api: DETAIL_API.RIGHTS };
  return null;
}

export const isCorrection = (reportNm) => /\[(기재|첨부)?정정\]|\[발행조건확정\]/.test(String(reportNm || ''));

const PURPOSE = [
  ['fdpp_fclt', '시설'],
  ['fdpp_bsninh', '영업양수'],
  ['fdpp_op', '운영'],
  ['fdpp_dtrp', '채무상환'],
  ['fdpp_ocsa', '타법인증권'],
  ['fdpp_etc', '기타'],
];

function purposeText(it, prefix = '') {
  const parts = [];
  for (const [k, label] of PURPOSE) {
    const v = num(it[prefix + k]);
    if (v) parts.push(`${label} ${(v / 1e8).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억`);
  }
  return parts.join(', ') || null;
}

/** CB/BW/EB 발행결정 → issues 행 */
export function mapBond(kind, it) {
  const isBW = kind === 'BW';
  const isEB = kind === 'EB';
  return {
    category: kind,
    corp_name: clean(it.corp_name),
    corp_code: clean(it.corp_code),
    market: MARKET[it.corp_cls] || null,
    round: clean(it.bd_tm),
    method: clean(it.bdis_mthn) || (/(사모|공모)/.exec(it.bd_knd || '') || [])[1] || null,
    board_date: parseKoDate(it.bddd),
    pay_date: parseKoDate(it.pymd),
    maturity_date: parseKoDate(it.bd_mtd),
    amount: num(it.bd_fta),
    coupon: num(it.bd_intr_ex),
    ytm: num(it.bd_intr_sf),
    conv_price: num(isBW || isEB ? it.ex_prc : it.cv_prc),
    refix_floor: isEB ? null : num(it.act_mktprcfl_cvprc_lwtrsprc),
    conv_start: parseKoDate(isBW ? it.expd_bgd : isEB ? it.exrqpd_bgd : it.cvrqpd_bgd),
    conv_end: parseKoDate(isBW ? it.expd_edd : isEB ? it.exrqpd_edd : it.cvrqpd_edd),
    purpose: purposeText(it),
    underwriter: clean(it.rpmcmp),
  };
}

/** 유상증자(유무상) 결정 → issues 행. 증자방식에 따라 '유상증자' / '일반공모' 로 나눈다 */
export function mapRights(it, free = false) {
  const p = free ? 'piic_' : '';
  const method = clean(it[p + 'ic_mthn']);
  const amount = sum(PURPOSE.map(([k]) => it[p + k]));
  const shares = sum([it[p + 'nstk_ostk_cnt'], it[p + 'nstk_estk_cnt']]);
  return {
    category: rightsCategory(method),
    corp_name: clean(it.corp_name),
    corp_code: clean(it.corp_code),
    market: MARKET[it.corp_cls] || null,
    method,
    amount,
    purpose: purposeText(it, p),
    _shares: shares,
  };
}

export function rightsCategory(method) {
  const m = String(method || '').replace(/\s/g, '');
  if (/일반공모/.test(m) && !/주주배정/.test(m)) return '일반공모';
  return '유상증자';
}

/** 증권신고서 group 응답에서 주관사(인수인) 이름 목록 */
export function underwritersFromGroups(groups = []) {
  const g = groups.find((x) => x.title === '인수인정보');
  if (!g) return null;
  const names = [];
  for (const r of g.list || []) {
    const name = clean(r.actnmn);
    if (!name) continue;
    const role = String(r.actsen || '');
    // 대표주관·공동주관·주선 등을 우선. 역할 표기가 없으면 인수인 전체
    if (/주관|주선|대표/.test(role) || !role || role === '-') names.push(normalizeBroker(name));
  }
  const uniq = [...new Set(names)];
  if (uniq.length) return uniq.join(', ');
  const all = [...new Set((g.list || []).map((r) => normalizeBroker(clean(r.actnmn))).filter(Boolean))];
  return all.join(', ') || null;
}

/** 모집총액 합계(지분증권 '증권의종류' 또는 채무증권 '일반사항') */
export function offeringTotal(groups = []) {
  const g = groups.find((x) => x.title === '증권의종류') || groups.find((x) => x.title === '일반사항');
  if (!g) return null;
  return sum((g.list || []).map((r) => r.slta));
}

/** "엔에이치투자증권(주)", "㈜한국투자증권" → 증권사 표준 이름 */
export function normalizeBroker(name) {
  if (!name) return name;
  let n = String(name)
    .replace(/\(주\)|㈜|주식회사|\s/g, '')
    .trim();
  const alias = {
    엔에이치투자증권: 'NH투자증권',
    케이비증권: 'KB증권',
    디비금융투자: 'DB증권',
    DB금융투자: 'DB증권',
    하이투자증권: 'iM증권',
    아이엠증권: 'iM증권',
    이베스트투자증권: 'LS증권',
    엘에스증권: 'LS증권',
    아이비케이투자증권: 'IBK투자증권',
    에스케이증권: 'SK증권',
    비엔케이투자증권: 'BNK투자증권',
    하나금융투자: '하나증권',
    신한금융투자: '신한투자증권',
    디에스투자증권: 'DS투자증권',
  };
  return alias[n] || n;
}

/** 공시 원문 링크 */
export const dartLink = (rceptNo) => (rceptNo ? `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${rceptNo}` : null);
