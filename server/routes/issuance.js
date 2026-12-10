// 발행 현황 + 수집 작업 + 직접 투자
// ──────────────────────────────────────────────
import { json, HttpError, readJson, nowIso, actor, Budget } from '../util.js';
import { listIssues, patchManual, unlock, getIssue, ISSUE_EDITABLE, normalizeValue } from '../issues.js';
import { createJob, stepJob, getJob } from '../jobs.js';
import { rememberMany, remember } from '../db.js';
import { closingPrices } from '../sources/krx.js';

// ── 발행 현황 ────────────────────────────────
export async function getIssues(req, env, url) {
  const p = url.searchParams;
  const rows = await listIssues(env, {
    view: p.get('view') || 'new',
    from: p.get('from'),
    to: p.get('to'),
    category: p.get('category'),
    q: p.get('q'),
    includeHidden: p.get('hidden') === '1',
  });
  return json(rows);
}

export async function createIssue(req, env) {
  const body = await readJson(req);
  if (!body.corp_name) throw new HttpError(400, '회사명을 입력하세요.');
  if (!body.category) throw new HttpError(400, '구분(유상증자·CB 등)을 선택하세요.');
  const id = `manual:${crypto.randomUUID()}`;
  const by = actor(req);
  const cols = ISSUE_EDITABLE.filter((c) => body[c] !== undefined && body[c] !== '');
  const vals = cols.map((c) => normalizeValue(c, body[c]));
  const now = nowIso();
  await env.DB.prepare(
    `INSERT INTO issues (id, source, ${cols.join(', ')}, locked, created_at, updated_at, updated_by)
     VALUES (?, 'manual', ${cols.map(() => '?').join(', ')}, ?, ?, ?, ?)`,
  )
    .bind(id, ...vals, JSON.stringify(cols), now, now, by)
    .run();
  if (body.underwriter) await rememberMany(env, 'underwriter', body.underwriter);
  return json(await getIssue(env, id), 201);
}

export async function updateIssue(req, env, url, { id }) {
  const body = await readJson(req);
  const row = await patchManual(env, decodeURIComponent(id), body, actor(req));
  if (!row) throw new HttpError(404, '항목을 찾을 수 없습니다.');
  if (body.underwriter) await rememberMany(env, 'underwriter', body.underwriter);
  return json(row);
}

export async function unlockIssue(req, env, url, { id }) {
  const { field } = await readJson(req);
  return json(await unlock(env, decodeURIComponent(id), field));
}

export async function deleteIssue(req, env, url, { id }) {
  const key = decodeURIComponent(id);
  if (key.startsWith('manual:')) await env.DB.prepare('DELETE FROM issues WHERE id = ?').bind(key).run();
  else await env.DB.prepare('UPDATE issues SET hidden = 1, updated_at = ?, updated_by = ? WHERE id = ?').bind(nowIso(), actor(req), key).run();
  return json({ ok: true });
}

// ── 수집 작업 ────────────────────────────────
export async function postJob(req, env) {
  const { kind, params } = await readJson(req);
  return json(await createJob(env, kind, params || {}), 201);
}
export const postJobStep = (req, env, url, { id }) => stepJob(env, id).then((r) => json(r));
export const getJobInfo = (req, env, url, { id }) => getJob(env, id).then((r) => json(r));

// ── 직접 투자 ────────────────────────────────
const INV_FIELDS = [
  'name', 'stock_code', 'listed', 'product', 'vehicle', 'round', 'invest_date', 'maturity_date', 'put_date', 'call_date',
  'amount', 'remaining', 'coupon', 'ytm', 'ytp', 'ytc', 'conv_price', 'refix_floor', 'shares', 'pm', 'status',
  'is_venture', 'is_bug', 'isin', 'memo',
];
const INV_NUM = new Set(['amount', 'remaining', 'coupon', 'ytm', 'ytp', 'ytc', 'conv_price', 'refix_floor', 'shares']);

function pickInv(body) {
  const out = {};
  for (const k of INV_FIELDS) {
    if (body[k] === undefined) continue;
    let v = body[k];
    if (typeof v === 'string') v = v.trim();
    if (v === '') v = null;
    if (INV_NUM.has(k) && v !== null) {
      v = Number(String(v).replace(/,/g, ''));
      if (!Number.isFinite(v)) v = null;
    }
    if (k === 'stock_code' && v) v = String(v).padStart(6, '0');
    out[k] = v;
  }
  return out;
}

export async function listInvestments(req, env) {
  const r = await env.DB.prepare(`SELECT * FROM investments ORDER BY CASE status WHEN '회수완료' THEN 1 ELSE 0 END, maturity_date`).all();
  let prices = null;
  let priceError = null;
  if (env.KRX_API_KEY && (r.results || []).some((x) => x.stock_code)) {
    try {
      prices = await closingPrices(env, new Budget(30), r.results.filter((x) => x.stock_code && x.status !== '회수완료').map((x) => x.stock_code));
    } catch (e) {
      priceError = e.message;
    }
  }
  return json({ rows: r.results || [], prices, priceError });
}

export async function createInvestment(req, env) {
  const body = pickInv(await readJson(req));
  if (!body.name) throw new HttpError(400, '종목(회사)명을 입력하세요.');
  const now = nowIso();
  const by = actor(req);
  const cols = Object.keys(body);
  const r = await env.DB.prepare(
    `INSERT INTO investments (${cols.join(', ')}, created_at, updated_at, updated_by) VALUES (${cols.map(() => '?').join(', ')}, ?, ?, ?)`,
  )
    .bind(...cols.map((c) => body[c]), now, now, by)
    .run();
  await remember(env, 'product', body.product);
  await remember(env, 'vehicle', body.vehicle);
  await remember(env, 'pm', body.pm);
  return json(await env.DB.prepare('SELECT * FROM investments WHERE id = ?').bind(r.meta?.last_row_id).first(), 201);
}

export async function updateInvestment(req, env, url, { id }) {
  const body = pickInv(await readJson(req));
  const cols = Object.keys(body);
  if (cols.length)
    await env.DB.prepare(`UPDATE investments SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ?, updated_by = ? WHERE id = ?`)
      .bind(...cols.map((c) => body[c]), nowIso(), actor(req), id)
      .run();
  await remember(env, 'product', body.product);
  await remember(env, 'vehicle', body.vehicle);
  await remember(env, 'pm', body.pm);
  return json(await env.DB.prepare('SELECT * FROM investments WHERE id = ?').bind(id).first());
}

export async function deleteInvestment(req, env, url, { id }) {
  await env.DB.prepare('DELETE FROM investments WHERE id = ?').bind(id).run();
  return json({ ok: true });
}
