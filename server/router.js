// /api/* 라우터 — 새 기능을 붙일 때는 아래 ROUTES 표에 한 줄 추가하고 routes/ 에 처리 함수를 만든다.
// ──────────────────────────────────────────────
import { json, HttpError, readJson, ymd, dash, addDays } from './util.js';
import { ensureSchema } from './db.js';
import { isAuthed, loginCookie, logoutCookie, passwordRequired } from './auth.js';
import * as news from './routes/news.js';
import * as work from './routes/work.js';
import * as iss from './routes/issuance.js';
import * as sync from './routes/sync.js';

const ROUTES = [
  ['GET', '/api/session', session, { public: true }],
  ['POST', '/api/login', login, { public: true }],
  ['POST', '/api/logout', logout, { public: true }],
  ['GET', '/api/summary', summary],
  ['GET', '/api/health', health],

  ['GET', '/api/news/markets', news.markets],
  ['GET', '/api/news/limits', news.limits],
  ['GET', '/api/news/headlines', news.headlines],
  ['POST', '/api/news/sectors', news.sectors],

  ['GET', '/api/options', work.listOptions],
  ['POST', '/api/options', work.addOption],
  ['DELETE', '/api/options', work.deleteOption],

  ['GET', '/api/rms', work.listRms],
  ['POST', '/api/rms', work.createRm],
  ['PATCH', '/api/rms/:id', work.updateRm],
  ['DELETE', '/api/rms/:id', work.deleteRm],

  ['GET', '/api/deals', work.listDeals],
  ['POST', '/api/deals', work.createDeal],
  ['PATCH', '/api/deals/:id', work.updateDeal],
  ['DELETE', '/api/deals/:id', work.deleteDeal],
  ['POST', '/api/deals/:id/drop', work.dropDeal],
  ['POST', '/api/deals/:id/restore', work.restoreDeal],
  ['GET', '/api/deals/:id/log', work.dealLog],

  ['GET', '/api/issues', iss.getIssues],
  ['POST', '/api/issues', iss.createIssue],
  ['PATCH', '/api/issues/:id', iss.updateIssue],
  ['DELETE', '/api/issues/:id', iss.deleteIssue],
  ['POST', '/api/issues/:id/unlock', iss.unlockIssue],

  ['GET', '/api/sync/status', sync.status],
  ['POST', '/api/sync/run', sync.run],
  ['GET', '/api/diag', sync.diag],

  ['GET', '/api/investments', iss.listInvestments],
  ['POST', '/api/investments', iss.createInvestment],
  ['PATCH', '/api/investments/:id', iss.updateInvestment],
  ['DELETE', '/api/investments/:id', iss.deleteInvestment],
];

function match(pattern, path) {
  const a = pattern.split('/');
  const b = path.split('/');
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = b[i];
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

export async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  try {
    let found = null;
    let pathMatched = false;
    for (const [method, pattern, fn, opts] of ROUTES) {
      const params = match(pattern, path);
      if (!params) continue;
      pathMatched = true;
      if (method === request.method) {
        found = { fn, params, opts: opts || {} };
        break;
      }
    }
    if (!found) throw new HttpError(pathMatched ? 405 : 404, pathMatched ? '허용되지 않는 요청 방식입니다.' : 'API 경로를 찾을 수 없습니다.');
    await ensureSchema(env);
    if (!found.opts.public && !(await isAuthed(request, env))) throw new HttpError(401, '로그인이 필요합니다.');
    return await found.fn(request, env, url, found.params);
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error(e);
    return json({ error: e.message || '서버 오류' }, status);
  }
}

// ── 세션·요약 ────────────────────────────────
async function session(req, env) {
  return json({
    ok: await isAuthed(req, env),
    passwordRequired: passwordRequired(env),
    accessUser: req.headers.get('cf-access-authenticated-user-email') || null,
    keys: { dart: !!env.DART_API_KEY, krx: !!env.KRX_API_KEY, seibro: !!env.SEIBRO_API_KEY },
    db: !!env.DB,
    today: dash(ymd()),
  });
}

async function login(req, env) {
  const { password } = await readJson(req);
  if (!passwordRequired(env)) return json({ ok: true });
  const cookie = await loginCookie(env, password);
  if (!cookie) throw new HttpError(401, '비밀번호가 맞지 않습니다.');
  return json({ ok: true }, 200, { 'set-cookie': cookie });
}

async function logout() {
  return json({ ok: true }, 200, { 'set-cookie': logoutCookie() });
}

async function summary(req, env) {
  const today = ymd();
  const weekAgo = dash(addDays(today, -7));
  const [deals, dropped, issues, holdings] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS n FROM deals WHERE status = 'active'`).first(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM deals WHERE status = 'dropped'`).first(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM issues WHERE COALESCE(hidden,0) = 0 AND COALESCE(rcept_dt, board_date) >= ?`).bind(weekAgo).first(),
    env.DB.prepare(`SELECT COUNT(*) AS n, SUM(COALESCE(remaining, amount)) AS amt FROM investments WHERE COALESCE(status,'') != '회수완료'`).first(),
  ]);
  return json({
    activeDeals: deals?.n || 0,
    droppedDeals: dropped?.n || 0,
    issuesLast7d: issues?.n || 0,
    holdings: holdings?.n || 0,
    holdingsAmount: holdings?.amt || 0,
  });
}

async function health(req, env) {
  const tables = await env.DB.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all();
  return json({
    ok: true,
    tables: (tables.results || []).map((t) => t.name),
    keys: { dart: !!env.DART_API_KEY, krx: !!env.KRX_API_KEY, seibro: !!env.SEIBRO_API_KEY, password: passwordRequired(env) },
  });
}
