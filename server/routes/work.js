// 업무 현황: 담당 RM, 선택 목록(딜 종류·PM·단계 등), 딜
// ──────────────────────────────────────────────
import { json, HttpError, readJson, nowIso, actor } from '../util.js';
import { remember } from '../db.js';

const OPTION_KINDS = ['deal_type', 'stage', 'pm', 'underwriter', 'product', 'vehicle'];

// ── 선택 목록 ────────────────────────────────
export async function listOptions(req, env) {
  const r = await env.DB.prepare('SELECT kind, name FROM options ORDER BY kind, sort, name').all();
  const out = Object.fromEntries(OPTION_KINDS.map((k) => [k, []]));
  for (const row of r.results || []) (out[row.kind] ||= []).push(row.name);
  return json(out);
}

export async function addOption(req, env) {
  const { kind, name } = await readJson(req);
  if (!OPTION_KINDS.includes(kind)) throw new HttpError(400, '목록 종류를 확인하세요.');
  if (!name || !String(name).trim()) throw new HttpError(400, '이름을 입력하세요.');
  await remember(env, kind, name);
  return listOptions(req, env);
}

export async function deleteOption(req, env, url) {
  const kind = url.searchParams.get('kind');
  const name = url.searchParams.get('name');
  await env.DB.prepare('DELETE FROM options WHERE kind = ? AND name = ?').bind(kind, name).run();
  return listOptions(req, env);
}

// ── RM ──────────────────────────────────────
export async function listRms(req, env) {
  const r = await env.DB.prepare(
    `SELECT r.*,
       (SELECT COUNT(*) FROM deals d WHERE d.rm_id = r.id AND d.status = 'active') AS active_count,
       (SELECT COUNT(*) FROM deals d WHERE d.rm_id = r.id AND d.status = 'dropped') AS dropped_count
     FROM rms r ORDER BY r.active DESC, r.sort, r.name`,
  ).all();
  return json(r.results || []);
}

export async function createRm(req, env) {
  const { name, team } = await readJson(req);
  const n = String(name || '').trim();
  if (!n) throw new HttpError(400, 'RM 이름을 입력하세요.');
  const exist = await env.DB.prepare('SELECT * FROM rms WHERE name = ?').bind(n).first();
  if (exist) {
    await env.DB.prepare('UPDATE rms SET active = 1, team = COALESCE(?, team) WHERE id = ?').bind(team || null, exist.id).run();
  } else {
    await env.DB.prepare('INSERT INTO rms (name, team) VALUES (?, ?)').bind(n, team || null).run();
  }
  return listRms(req, env);
}

export async function updateRm(req, env, url, { id }) {
  const body = await readJson(req);
  const sets = [];
  const vals = [];
  for (const k of ['name', 'team', 'sort', 'active']) {
    if (body[k] !== undefined) sets.push(`${k} = ?`), vals.push(body[k]);
  }
  if (sets.length) await env.DB.prepare(`UPDATE rms SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
  return listRms(req, env);
}

export async function deleteRm(req, env, url, { id }) {
  const used = await env.DB.prepare('SELECT COUNT(*) AS n FROM deals WHERE rm_id = ?').bind(id).first();
  if (used?.n) await env.DB.prepare('UPDATE rms SET active = 0 WHERE id = ?').bind(id).run();
  else await env.DB.prepare('DELETE FROM rms WHERE id = ?').bind(id).run();
  return listRms(req, env);
}

// ── 딜 ──────────────────────────────────────
const DEAL_FIELDS = ['rm_id', 'deal_type', 'company', 'title', 'amount', 'stage', 'sales_status', 'pm', 'work_status', 'next_action', 'due_date'];
const LOGGED = { sales_status: '영업진행현황', work_status: '실무진행현황', stage: '단계', pm: '담당 PM', rm_id: '담당 RM' };

const dealSelect = `SELECT d.*, r.name AS rm_name FROM deals d LEFT JOIN rms r ON r.id = d.rm_id`;

export async function listDeals(req, env, url) {
  const rm = url.searchParams.get('rm_id');
  const status = url.searchParams.get('status') || 'active';
  const where = [];
  const vals = [];
  if (rm) where.push('d.rm_id = ?'), vals.push(Number(rm));
  if (status !== 'all') where.push('d.status = ?'), vals.push(status);
  const r = await env.DB.prepare(`${dealSelect} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY d.updated_at DESC`).bind(...vals).all();
  return json(r.results || []);
}

function pickDeal(body) {
  const out = {};
  for (const k of DEAL_FIELDS) {
    if (body[k] === undefined) continue;
    let v = body[k];
    if (typeof v === 'string') v = v.trim();
    if (v === '') v = null;
    if (k === 'amount' && v !== null) {
      v = Number(String(v).replace(/,/g, ''));
      if (!Number.isFinite(v)) v = null;
    }
    if (k === 'rm_id' && v !== null) v = Number(v);
    out[k] = v;
  }
  return out;
}

async function rememberDealOptions(env, d) {
  await remember(env, 'deal_type', d.deal_type);
  await remember(env, 'pm', d.pm);
  await remember(env, 'stage', d.stage);
}

export async function createDeal(req, env) {
  const body = pickDeal(await readJson(req));
  if (!body.company) throw new HttpError(400, '회사명을 입력하세요.');
  const by = actor(req);
  const now = nowIso();
  const cols = Object.keys(body);
  const r = await env.DB.prepare(
    `INSERT INTO deals (${cols.join(', ')}, status, created_at, created_by, updated_at, updated_by)
     VALUES (${cols.map(() => '?').join(', ')}, 'active', ?, ?, ?, ?)`,
  )
    .bind(...cols.map((c) => body[c]), now, by, now, by)
    .run();
  const id = r.meta?.last_row_id;
  await env.DB.prepare('INSERT INTO deal_log (deal_id, at, by, field, value) VALUES (?, ?, ?, ?, ?)').bind(id, now, by, 'created', '신규 등록').run();
  for (const k of ['sales_status', 'work_status']) {
    if (body[k]) await env.DB.prepare('INSERT INTO deal_log (deal_id, at, by, field, value) VALUES (?, ?, ?, ?, ?)').bind(id, now, by, k, body[k]).run();
  }
  await rememberDealOptions(env, body);
  return json(await env.DB.prepare(`${dealSelect} WHERE d.id = ?`).bind(id).first(), 201);
}

export async function updateDeal(req, env, url, { id }) {
  const before = await env.DB.prepare('SELECT * FROM deals WHERE id = ?').bind(id).first();
  if (!before) throw new HttpError(404, '딜을 찾을 수 없습니다.');
  const body = pickDeal(await readJson(req));
  const by = actor(req);
  const now = nowIso();
  const changed = Object.keys(body).filter((k) => String(body[k] ?? '') !== String(before[k] ?? ''));
  if (changed.length) {
    await env.DB.prepare(`UPDATE deals SET ${changed.map((k) => `${k} = ?`).join(', ')}, updated_at = ?, updated_by = ? WHERE id = ?`)
      .bind(...changed.map((k) => body[k]), now, by, id)
      .run();
    for (const k of changed) {
      if (!LOGGED[k]) continue;
      let v = body[k];
      if (k === 'rm_id' && v) v = (await env.DB.prepare('SELECT name FROM rms WHERE id = ?').bind(v).first())?.name || v;
      await env.DB.prepare('INSERT INTO deal_log (deal_id, at, by, field, value) VALUES (?, ?, ?, ?, ?)').bind(id, now, by, k, v ?? '(비움)').run();
    }
    await rememberDealOptions(env, body);
  }
  return json(await env.DB.prepare(`${dealSelect} WHERE d.id = ?`).bind(id).first());
}

export async function dropDeal(req, env, url, { id }) {
  const { reason } = await readJson(req);
  const by = actor(req);
  const now = nowIso();
  await env.DB.prepare(`UPDATE deals SET status = 'dropped', drop_reason = ?, dropped_at = ?, updated_at = ?, updated_by = ? WHERE id = ?`)
    .bind(reason || null, now, now, by, id)
    .run();
  await env.DB.prepare('INSERT INTO deal_log (deal_id, at, by, field, value) VALUES (?, ?, ?, ?, ?)').bind(id, now, by, 'drop', reason || '사유 미입력').run();
  return json(await env.DB.prepare(`${dealSelect} WHERE d.id = ?`).bind(id).first());
}

export async function restoreDeal(req, env, url, { id }) {
  const by = actor(req);
  const now = nowIso();
  await env.DB.prepare(`UPDATE deals SET status = 'active', updated_at = ?, updated_by = ? WHERE id = ?`).bind(now, by, id).run();
  await env.DB.prepare('INSERT INTO deal_log (deal_id, at, by, field, value) VALUES (?, ?, ?, ?, ?)').bind(id, now, by, 'restore', '진행 중으로 복원').run();
  return json(await env.DB.prepare(`${dealSelect} WHERE d.id = ?`).bind(id).first());
}

export async function deleteDeal(req, env, url, { id }) {
  await env.DB.batch([env.DB.prepare('DELETE FROM deal_log WHERE deal_id = ?').bind(id), env.DB.prepare('DELETE FROM deals WHERE id = ?').bind(id)]);
  return json({ ok: true });
}

export async function dealLog(req, env, url, { id }) {
  const r = await env.DB.prepare('SELECT * FROM deal_log WHERE deal_id = ? ORDER BY at DESC, id DESC LIMIT 200').bind(id).all();
  return json(r.results || []);
}
