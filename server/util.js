// 공통 유틸: 응답, 날짜, 숫자, 캐시, 외부호출 예산
// ──────────────────────────────────────────────

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const nowIso = () => new Date().toISOString();

// 한국시간(KST) 기준 날짜 도우미 ------------------------------------------
export function kstDate(d = new Date()) {
  return new Date(d.getTime() + 9 * 3600 * 1000);
}
/** YYYYMMDD (KST) */
export function ymd(d = new Date()) {
  return kstDate(d).toISOString().slice(0, 10).replace(/-/g, '');
}
export function addDays(yyyymmdd, n) {
  const d = new Date(`${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}
export function isWeekend(yyyymmdd) {
  const d = new Date(`${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}T00:00:00Z`);
  const w = d.getUTCDay();
  return w === 0 || w === 6;
}
/** YYYYMMDD → YYYY-MM-DD */
export const dash = (s) => (s && /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s || null);
/** YYYY-MM-DD → YYYYMMDD */
export const undash = (s) => (s ? String(s).replace(/-/g, '').slice(0, 8) : '');

/** "2028년 08월 16일", "2028.08.16", "20280816", "2028-08-16" → "2028-08-16" */
export function parseKoDate(s) {
  if (!s) return null;
  const t = String(s).trim();
  if (!t || t === '-') return null;
  let m = t.match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

/** "30,000,000,000" / "-" / "" / "2.0" → number | null */
export function num(s) {
  if (s === null || s === undefined) return null;
  if (typeof s === 'number') return Number.isFinite(s) ? s : null;
  const t = String(s).replace(/[,\s원%]/g, '');
  if (!t || t === '-' || t === '–') return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

export const sum = (arr) => {
  const vals = arr.map(num).filter((v) => v !== null);
  return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
};

export function clean(s) {
  if (s === null || s === undefined) return null;
  const t = String(s).trim();
  return !t || t === '-' ? null : t;
}

// 외부 API 호출 예산 ----------------------------------------------------
// Cloudflare 무료 플랜은 요청 1건당 외부호출(subrequest) 50회 제한이 있어
// 대량 수집은 "작업(job)"으로 쪼개 여러 번에 나눠 처리한다.
export class Budget {
  constructor(limit = 40) {
    this.limit = limit;
    this.used = 0;
    this.bySrc = {}; // 출처별 사용량(DART 하루 한도 관리용)
  }
  get left() {
    return this.limit - this.used;
  }
  take(n = 1, src = 'other') {
    if (this.used + n > this.limit) throw new BudgetExhausted();
    this.used += n;
    this.bySrc[src] = (this.bySrc[src] || 0) + n;
  }
}
export class BudgetExhausted extends Error {
  constructor() {
    super('budget');
    this.budget = true;
  }
}

/** 타임아웃 있는 fetch */
export async function fetchT(url, opts = {}, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

export const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

// D1 캐시 ----------------------------------------------------------------
export async function cacheGet(env, key, maxAgeSec) {
  const row = await env.DB.prepare('SELECT v, at FROM cache WHERE k = ?').bind(key).first();
  if (!row) return null;
  if (maxAgeSec && Date.now() / 1000 - row.at > maxAgeSec) return null;
  try {
    return JSON.parse(row.v);
  } catch {
    return null;
  }
}
export async function cachePut(env, key, value) {
  await env.DB.prepare('INSERT OR REPLACE INTO cache (k, v, at) VALUES (?, ?, ?)')
    .bind(key, JSON.stringify(value), Math.floor(Date.now() / 1000))
    .run();
}

/** 요청자 이름: 화면에서 입력한 이름 → Cloudflare Access 이메일 → '익명' */
export function actor(request) {
  const h = request.headers;
  const name = h.get('x-user-name');
  if (name) {
    try {
      return decodeURIComponent(name).slice(0, 40);
    } catch {
      return name.slice(0, 40);
    }
  }
  return h.get('cf-access-authenticated-user-email') || '익명';
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, '요청 본문(JSON)을 읽지 못했습니다.');
  }
}

/**
 * 부울경 여부: 본사 주소에 '부산광역시'·'울산광역시'·'경상남도'가 들어 있으면 O, 아니면 X.
 * ("부산 해운대구"처럼 주소 맨 앞을 줄여 쓴 경우도 O)
 */
export function bugFromAddress(addr) {
  if (!addr) return null;
  const a = String(addr).replace(/\s+/g, '');
  if (/부산광역시|울산광역시|경상남도/.test(a)) return 'O';
  if (/^(부산|울산|경남)/.test(a)) return 'O';
  return 'X';
}

export const MARKET = { Y: '유가', K: '코스닥', N: '코넥스', E: '비상장' };
