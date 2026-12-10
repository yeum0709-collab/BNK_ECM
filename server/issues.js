// 발행 현황(issues) 저장 규칙
//  - 자동 수집(DART·SEIBRO)은 비어 있는 값으로 기존 값을 지우지 않는다.
//  - 사람이 화면에서 고친 칸은 locked 목록에 들어가며, 이후 자동 수집이 덮어쓰지 않는다.
// ──────────────────────────────────────────────
import { nowIso, bugFromAddress } from './util.js';

export const ISSUE_COLS = [
  'source', 'rcept_no', 'isin', 'category', 'corp_name', 'corp_code', 'stock_code', 'market', 'round', 'method',
  'rcept_dt', 'board_date', 'pay_date', 'maturity_date', 'put_date', 'call_date',
  'amount', 'remaining', 'coupon', 'ytm', 'ytc', 'ytp', 'conv_price', 'refix_floor', 'conv_start', 'conv_end',
  'purpose', 'is_venture', 'is_bug', 'underwriter', 'yield_src', 'address', 'sector', 'report_nm', 'memo', 'corrected', 'hidden',
];

// 화면에서 수정 가능한 칸
export const ISSUE_EDITABLE = ISSUE_COLS.filter((c) => !['source', 'rcept_no', 'corrected', 'report_nm', 'yield_src'].includes(c));

export const NUMERIC = new Set(['amount', 'remaining', 'coupon', 'ytm', 'ytc', 'ytp', 'conv_price', 'refix_floor', 'hidden', 'corrected']);

export async function getIssue(env, id) {
  return env.DB.prepare('SELECT * FROM issues WHERE id = ?').bind(id).first();
}

/**
 * 자동 수집 결과 반영
 * @param data  {id, ...ISSUE_COLS, raw}
 * @param opts.findExisting  기존 행을 찾는 함수(정정공시 등)
 */
export async function upsertAuto(env, data, opts = {}) {
  let row = data.id ? await getIssue(env, data.id) : null;
  if (!row && data.isin) row = await env.DB.prepare('SELECT * FROM issues WHERE isin = ? LIMIT 1').bind(data.isin).first();
  if (!row && opts.findExisting) row = await opts.findExisting();
  const now = nowIso();

  if (!row) {
    const cols = ISSUE_COLS.filter((c) => data[c] !== undefined);
    const stmt = `INSERT INTO issues (id, ${cols.join(', ')}, raw, locked, created_at, updated_at, updated_by)
                  VALUES (?, ${cols.map(() => '?').join(', ')}, ?, '[]', ?, ?, ?)`;
    await env.DB.prepare(stmt)
      .bind(data.id, ...cols.map((c) => data[c]), data.raw ?? null, now, now, data.source || 'auto')
      .run();
    return { id: data.id, inserted: true };
  }

  // 같은 건의 더 최근 공시(정정)가 이미 반영돼 있으면 예전 공시로 덮어쓰지 않는다
  if (data.rcept_no && row.rcept_no && data.rcept_no < row.rcept_no) return { id: row.id, unchanged: true };
  const locked = new Set(safeArr(row.locked));
  const sets = [];
  const vals = [];
  for (const c of ISSUE_COLS) {
    if (data[c] === undefined || locked.has(c)) continue;
    if (data[c] === null && row[c] !== null) continue;
    if (data[c] === row[c]) continue;
    if (c === 'rcept_dt' && row.rcept_dt && data.rcept_dt > row.rcept_dt) continue; // 최초 공시일 유지
    sets.push(`${c} = ?`);
    vals.push(data[c]);
  }
  if (data.raw !== undefined && data.raw !== row.raw) {
    sets.push('raw = ?');
    vals.push(data.raw);
  }
  if (!sets.length) return { id: row.id, unchanged: true };
  sets.push('updated_at = ?');
  vals.push(now);
  await env.DB.prepare(`UPDATE issues SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, row.id).run();
  return { id: row.id, updated: true };
}

/** 사람이 고친 값 반영(+잠금) */
export async function patchManual(env, id, patch, by) {
  const row = await getIssue(env, id);
  if (!row) return null;
  const locked = new Set(safeArr(row.locked));
  const sets = [];
  const vals = [];
  for (const [k, v0] of Object.entries(patch)) {
    if (!ISSUE_EDITABLE.includes(k)) continue;
    const v = normalizeValue(k, v0);
    sets.push(`${k} = ?`);
    vals.push(v);
    if (k !== 'hidden' && k !== 'memo') locked.add(k);
  }
  if (!sets.length) return row;
  sets.push('locked = ?', 'updated_at = ?', 'updated_by = ?');
  vals.push(JSON.stringify([...locked]), nowIso(), by);
  await env.DB.prepare(`UPDATE issues SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
  return getIssue(env, id);
}

/** 잠금 해제(자동값 다시 받기) */
export async function unlock(env, id, field) {
  const row = await getIssue(env, id);
  if (!row) return null;
  const locked = safeArr(row.locked).filter((f) => f !== field);
  await env.DB.prepare('UPDATE issues SET locked = ? WHERE id = ?').bind(JSON.stringify(locked), id).run();
  return getIssue(env, id);
}

export function normalizeValue(k, v) {
  if (v === '' || v === undefined) return null;
  if (NUMERIC.has(k)) {
    const n = Number(String(v).replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  if (k === 'is_venture' || k === 'is_bug') return v === 'O' || v === 'X' ? v : null;
  return typeof v === 'string' ? v.trim() : v;
}

/** 같은 회사의 주소를 받아 온 뒤 부울경 여부를 일괄 반영(잠금 칸 제외) */
export async function applyCorpInfo(env, corpCode, info) {
  const rows = await env.DB.prepare('SELECT id, locked FROM issues WHERE corp_code = ?').bind(corpCode).all();
  const bug = bugFromAddress(info.address);
  for (const r of rows.results || []) {
    const locked = new Set(safeArr(r.locked));
    const sets = [];
    const vals = [];
    if (!locked.has('address') && info.address) sets.push('address = ?'), vals.push(info.address);
    if (!locked.has('is_bug') && bug) sets.push('is_bug = ?'), vals.push(bug);
    if (!locked.has('stock_code') && info.stock_code) sets.push('stock_code = COALESCE(stock_code, ?)'), vals.push(info.stock_code);
    if (sets.length) await env.DB.prepare(`UPDATE issues SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, r.id).run();
  }
}

export function safeArr(s) {
  try {
    const v = JSON.parse(s || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** 목록 조회 */
export async function listIssues(env, { view = 'new', from, to, category, q, includeHidden, includeClosed } = {}) {
  const where = [];
  const vals = [];
  const dateCol = view === 'put' ? 'COALESCE(put_date, call_date)' : view === 'maturity' ? 'maturity_date' : 'COALESCE(rcept_dt, board_date, pay_date)';
  if (from) where.push(`${dateCol} >= ?`), vals.push(from);
  if (to) where.push(`${dateCol} <= ?`), vals.push(to);
  if (view !== 'new') where.push(`category IN ('CB','BW','EB')`);
  if (view !== 'new' && !includeClosed) where.push('(remaining IS NULL OR remaining > 0)'); // 전액 상환·전환된 사채는 기본 숨김
  if (category) {
    const cats = String(category).split(',').filter(Boolean);
    if (cats.length) where.push(`category IN (${cats.map(() => '?').join(',')})`), vals.push(...cats);
  }
  if (q) where.push('(corp_name LIKE ? OR underwriter LIKE ? OR memo LIKE ?)'), vals.push(`%${q}%`, `%${q}%`, `%${q}%`);
  if (!includeHidden) where.push('COALESCE(hidden, 0) = 0');
  const sql = `SELECT ${['id', ...ISSUE_COLS, 'locked', 'updated_at', 'updated_by'].join(', ')}, ${dateCol} AS view_date
               FROM issues ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
               ORDER BY view_date ${view === 'new' ? 'DESC' : 'ASC'}, corp_name LIMIT 2000`;
  const r = await env.DB.prepare(sql).bind(...vals).all();
  return (r.results || []).map((x) => ({ ...x, locked: safeArr(x.locked) }));
}
