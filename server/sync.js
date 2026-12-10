// 자동 수집 엔진 — 기간을 고르지 않아도 사이트가 스스로 데이터를 쌓는다.
//
//  ● 매일 0시(한국시간) "일일 업데이트"
//     - DART: 최근 3일 신규 공시(유상증자·일반공모/소액공모·CB·BW·EB) + 주관사 + YTP/YTC + 본사 주소
//     - SEIBRO: 상환·전환이 남은 CB·BW·EB 전체의 잔여금액 갱신, 향후 조기상환(Put/Call) 일정
//  ● "과거 5년 채우기" (처음 한 번, 며칠에 걸쳐 자동 진행)
//     - 최근 → 과거 순서로 두 달씩 DART 공시를 모으고, 상장사 CB·BW·EB는 SEIBRO에서 잔여금액을 붙인다
//     - DART 하루 호출 한도(약 2만 건)를 넘지 않도록 하루 사용량을 나눠 쓴다
//
//  Cloudflare Cron(1분마다)이 runSync 를 부르고, 한 번에 할 수 있는 만큼만 처리한다
//  (무료 플랜: 요청당 외부 호출 50회, CPU 10ms). 할 일은 D1 tasks 테이블에 쌓아 둔다.
// ──────────────────────────────────────────────
import { Budget, nowIso, dash, addDays, isWeekend, ymd, kstDate, MARKET, bugFromAddress } from './util.js';
import { dartGet, classifyReport, isCorrection, mapBond, mapRights, underwritersFromGroups, normalizeBroker } from './sources/dart.js';
import { kosdaqSections, stockIsin } from './sources/krx.js';
import { fetchDocumentText, extractOptionYields } from './sources/dartdoc.js';
import { corpDirectory } from './sources/kind.js';
import { seibroGet, looksStockLinked, mapBondStat, roundFromBondName, OPTION } from './sources/seibro.js';
import { upsertAuto, applyCorpInfo, safeArr } from './issues.js';
import { rememberMany } from './db.js';

// 우선순위(작을수록 먼저): 0~3 일일 업데이트, 5~7 과거 채우기
const P = { DAILY: 0, DAILY_DOC: 1, DAILY_SB: 2, BACK: 5, BACK_SB: 6, BACK_DOC: 7 };
const SRC = (t) => (t.startsWith('sb_') ? 'seibro' : t === 'warm_kind' ? 'kind' : t === 'dart_small' ? 'none' : 'dart');
const HEAVY = new Set(['dart_doc', 'warm_kind']); // CPU를 많이 쓰는 작업
const DART_SEQUENCE = ['B001', 'C006', 'C001', 'C002'];
const TYPE_NAME = { B001: '주요사항보고서', C006: '소액공모', C001: '지분증권 신고서', C002: '채무증권 신고서' };

const num = (v, d) => (Number.isFinite(Number(v)) && v !== undefined && v !== '' ? Number(v) : d);
const limits = (env) => ({
  years: num(env.BACKFILL_YEARS, 5),
  dartDaily: num(env.DART_DAILY_LIMIT, 18000), // DART 전체 하루 한도(여유분 포함)
  dartBackfill: num(env.BACKFILL_DART_PER_DAY, 12000), // 그중 과거 채우기에 쓸 몫
  seibroDaily: num(env.SEIBRO_DAILY_LIMIT, 8000),
  seibroBackfill: num(env.BACKFILL_SEIBRO_PER_DAY, 4000),
  paid: num(env.SUBREQUEST_BUDGET, 40) > 50,
});

// ── meta 도우미 ─────────────────────────────
async function getMeta(env, k) {
  return (await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(k).first())?.v ?? null;
}
async function setMeta(env, k, v) {
  await env.DB.prepare('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)').bind(k, v === null ? null : String(v)).run();
}
async function addUsage(env, day, src, n) {
  if (!n) return;
  const k = `usage:${src}:${day}`;
  await env.DB.prepare(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + ?`).bind(k, String(n), n).run();
}
export async function log(env, msg, level = 'info') {
  await env.DB.prepare('INSERT INTO sync_log (at, level, msg) VALUES (?, ?, ?)').bind(nowIso(), level, String(msg).slice(0, 500)).run();
}

/** 동시에 두 번 돌지 않도록 짧은 잠금 */
async function lock(env) {
  const now = Date.now();
  const r = await env.DB.prepare(
    `INSERT INTO meta (k, v) VALUES ('sync_lock', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE CAST(meta.v AS INTEGER) < ?`,
  ).bind(String(now + 150000), now).run(); // 응답이 늦는 요청이 있어도 다음 회차와 겹치지 않게 넉넉히
  return (r.meta?.changes || 0) > 0;
}
const unlock = (env) => env.DB.prepare(`UPDATE meta SET v = '0' WHERE k = 'sync_lock'`).run();

async function enqueue(env, tasks) {
  if (!tasks.length) return;
  const now = nowIso();
  const stmts = tasks.map(({ pri, ...t }) =>
    env.DB.prepare('INSERT INTO tasks (pri, src, payload, tries, created_at) VALUES (?, ?, ?, 0, ?)').bind(pri ?? P.BACK, SRC(t.t), JSON.stringify(t), now),
  );
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
}

// ── 할 일 만들기 ─────────────────────────────
/** 하루 한 번(한국시간 날짜가 바뀐 뒤 첫 실행) 일일 업데이트 작업을 넣는다 */
async function seedDaily(env, { force = false } = {}) {
  const today = ymd();
  const last = await getMeta(env, 'daily_last');
  if (!force && last === today) return false;
  if (force && (await env.DB.prepare(`SELECT 1 AS x FROM tasks WHERE pri < ${P.BACK} LIMIT 1`).first())) return false; // 이미 진행 중
  const seeds = [];
  if (env.DART_API_KEY) {
    // 마지막 일일 업데이트 3일 전부터(며칠 멈췄던 경우도 빠짐없이, 최대 60일)
    let from = addDays(last && last < today ? last : today, -3);
    if (from < addDays(today, -60)) from = addDays(today, -60);
    seeds.push({ t: 'dart_list', ty: 'B001', page: 1, from, to: today, pri: P.DAILY });
  }
  if (env.SEIBRO_API_KEY) {
    seeds.push({ t: 'warm_kind', pri: P.DAILY_SB });
    // 조기상환 일정: 매일 앞으로 3주, 월요일(또는 수동 실행)에는 3개월까지
    const wide = kstDate().getUTCDay() === 1 || force || !last;
    for (let i = 0; i <= (wide ? 92 : 21); i++) {
      const d = addDays(today, i);
      if (!isWeekend(d)) seeds.push({ t: 'sb_red_day', date: d, pri: P.DAILY_SB });
    }
    // 잔여금액: 만기 전이고 잔액이 남은 CB·BW·EB 전부(가까운 Put·만기 순)
    await env.DB.prepare(`DELETE FROM tasks WHERE pri = ${P.DAILY_SB} AND payload LIKE '{"t":"sb_bond"%'`).run(); // 전날 못 끝낸 갱신은 새 목록으로 대체
    const t = dash(today);
    const open = await env.DB.prepare(
      `SELECT isin FROM issues WHERE isin IS NOT NULL AND category IN ('CB','BW','EB')
       AND (maturity_date IS NULL OR maturity_date >= ?) AND (remaining IS NULL OR remaining > 0)
       ORDER BY COALESCE(put_date, maturity_date) LIMIT ?`,
    ).bind(t, num(env.REFRESH_MAX, 4000)).all();
    for (const r of open.results || []) seeds.push({ t: 'sb_bond', isin: r.isin, pri: P.DAILY_SB });
    // 월요일: 아직 예탁원 코드(ISIN)를 못 찾은 상장사 사채 다시 찾기
    if (wide) {
      const noIsin = await env.DB.prepare(
        `SELECT id, stock_code, round, category FROM issues WHERE isin IS NULL AND stock_code IS NOT NULL
         AND category IN ('CB','BW','EB') AND (maturity_date IS NULL OR maturity_date >= ?) LIMIT 800`,
      ).bind(t).all();
      for (const r of noIsin.results || []) seeds.push({ t: 'sb_resolve', id: r.id, stock_code: r.stock_code, round: r.round, category: r.category, pri: P.BACK_SB });
    }
  }
  if (!seeds.length) return false;
  await enqueue(env, seeds);
  if (!force || !last) await setMeta(env, 'daily_last', today);
  await log(env, `${force ? '수동' : '일일'} 업데이트 시작 — 작업 ${seeds.length}건`);
  return true;
}

/** 과거 채우기: 대기 중인 과거 DART 작업이 없으면 다음 두 달 구간을 넣는다(최근 → 과거) */
async function seedBackfill(env, L) {
  if (!env.DART_API_KEY) return;
  if ((await getMeta(env, 'backfill_done')) === '1') return;
  const pending = await env.DB.prepare(`SELECT 1 AS x FROM tasks WHERE src = 'dart' AND pri >= ${P.BACK} LIMIT 1`).first();
  if (pending) return;
  const today = ymd();
  const start = addDays(today, -Math.round(365.25 * L.years));
  let cursor = (await getMeta(env, 'backfill_cursor')) || today;
  if (cursor < start) {
    await setMeta(env, 'backfill_done', '1');
    await log(env, `과거 ${L.years}년 채우기 완료`);
    return;
  }
  // DART 공시검색은 회사를 정하지 않으면 3개월까지만 조회되므로 두 달씩 나눈다
  const from = addDays(cursor, -59) < start ? start : addDays(cursor, -59);
  await enqueue(env, [{ t: 'dart_list', ty: 'B001', page: 1, from, to: cursor, pri: P.BACK }]);
  await setMeta(env, 'backfill_start', start);
  await setMeta(env, 'backfill_cursor', addDays(from, -1));
  await log(env, `과거 채우기: ${dash(from)} ~ ${dash(cursor)} 구간 시작`);
}

// ── 실행 ────────────────────────────────────
/**
 * Cron(1분마다)과 화면의 "지금 업데이트"가 부른다. 한 번에 할 수 있는 만큼만 하고 나머지는 다음 회차로.
 * @param opts.manual  화면에서 누른 경우 — 오늘 일일 업데이트를 한 번 더 넣는다(진행 중이면 생략)
 */
export async function runSync(env, { manual = false, maxMs = 20000 } = {}) {
  const today = ymd();
  if (!env.DART_API_KEY && !env.SEIBRO_API_KEY) return { idle: true, reason: '인증키 없음' };
  // 할 일이 없으면 아무것도 쓰지 않고 끝(D1 쓰기 한도 절약)
  if (!manual) {
    const [last, any, done] = await Promise.all([
      getMeta(env, 'daily_last'),
      env.DB.prepare('SELECT 1 AS x FROM tasks LIMIT 1').first(),
      getMeta(env, 'backfill_done'),
    ]);
    if (last === today && !any && (done === '1' || !env.DART_API_KEY)) return { idle: true };
  }
  if (!(await lock(env))) return { skipped: '다른 업데이트가 진행 중입니다.' };
  const L = limits(env);
  const budget = new Budget(num(env.SUBREQUEST_BUDGET, 40));
  const started = Date.now();
  let processed = 0;
  let heavy = 0;
  try {
    await seedDaily(env, { force: manual });
    await seedBackfill(env, L);

    const used = {
      dart: num(await getMeta(env, `usage:dart:${today}`), 0),
      seibro: num(await getMeta(env, `usage:seibro:${today}`), 0),
    };
    // 하루 한도: 전체 한도를 넘으면 그 출처 작업을 모두 멈추고, 과거 채우기 몫을 넘으면 과거 작업만 멈춘다
    const blockAll = [];
    const blockBack = [];
    if (used.dart >= L.dartDaily || !env.DART_API_KEY) blockAll.push('dart');
    else if (used.dart >= L.dartBackfill) blockBack.push('dart');
    if (used.seibro >= L.seibroDaily || !env.SEIBRO_API_KEY) blockAll.push('seibro');
    else if (used.seibro >= L.seibroBackfill) blockBack.push('seibro');

    const q = (list) => list.map((x) => `'${x}'`).join(',') || "''";
    const rows = await env.DB.prepare(
      `SELECT id, pri, src, payload, tries FROM tasks
       WHERE src NOT IN (${q(blockAll)}) AND NOT (pri >= ${P.BACK} AND src IN (${q(blockBack)}))
       ORDER BY pri, id LIMIT 30`,
    ).all();

    for (const row of rows.results || []) {
      if (Date.now() - started > maxMs || budget.left < 1) break;
      const task = JSON.parse(row.payload);
      const isHeavy = HEAVY.has(task.t);
      if (isHeavy && heavy >= (L.paid ? 20 : 1)) continue; // 무료 플랜: CPU를 많이 쓰는 작업은 한 회차에 하나
      if (!TASKS[task.t] || row.tries >= 3) {
        await env.DB.prepare('DELETE FROM tasks WHERE id = ?').bind(row.id).run();
        if (TASKS[task.t]) await log(env, `건너뜀(${task.t}${task.corp_name ? ' ' + task.corp_name : ''}): 세 번 실패`, 'error');
        continue;
      }
      if (isHeavy) {
        // 처리 도중 CPU 한도로 끊겨도 무한 반복하지 않도록 미리 시도 횟수를 올린다
        await env.DB.prepare('UPDATE tasks SET tries = tries + 1 WHERE id = ?').bind(row.id).run();
        heavy++;
      }
      const pushed = [];
      const ctx = { env, budget, pri: row.pri, push: (t) => pushed.push({ pri: row.pri, ...t }), log: (m, lv) => log(env, m, lv) };
      try {
        await TASKS[task.t](ctx, task);
      } catch (e) {
        if (e.budget) break; // 이번 회차 외부호출 한도 소진 → 다음 회차에 이어서
        const tries = row.tries + 1;
        if (!isHeavy) await env.DB.prepare('UPDATE tasks SET tries = ? WHERE id = ?').bind(tries, row.id).run();
        await log(env, `${tries >= 3 ? '실패' : '재시도 예정'}(${task.t}${task.corp_name ? ' ' + task.corp_name : ''}): ${e.message}`, tries >= 3 ? 'error' : 'warn');
        await setMeta(env, 'last_error', `${nowIso()} ${task.t}: ${e.message}`);
        if (/DART/.test(e.message) && /응답|연결/.test(e.message)) break; // 서버가 응답하지 않으면 이번 회차는 쉬기
        continue;
      }
      // 완료 처리와 후속 작업 등록을 한 번에(중간에 끊겨도 일이 사라지거나 두 번 생기지 않게)
      const now = nowIso();
      const stmts = [env.DB.prepare('DELETE FROM tasks WHERE id = ?').bind(row.id)];
      for (const { pri, ...t } of pushed)
        stmts.push(env.DB.prepare('INSERT INTO tasks (pri, src, payload, tries, created_at) VALUES (?, ?, ?, 0, ?)').bind(pri ?? P.BACK, SRC(t.t), JSON.stringify(t), now));
      for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
      processed++;
    }
    await addUsage(env, today, 'dart', budget.bySrc.dart || 0);
    await addUsage(env, today, 'seibro', budget.bySrc.seibro || 0);
    await setMeta(env, 'last_run_at', nowIso());
    if (kstDate().getUTCHours() === 0 && (await getMeta(env, 'housekeep_last')) !== today) {
      await housekeeping(env);
      await setMeta(env, 'housekeep_last', today);
    }
    return { processed, calls: budget.used };
  } finally {
    await unlock(env);
  }
}

/** 화면에 보여 줄 상태 */
export async function syncStatus(env) {
  const day = ymd();
  const L = limits(env);
  const [counts, logs, metaRows, db] = await Promise.all([
    env.DB.prepare(`SELECT CASE WHEN pri < ${P.BACK} THEN 'daily' ELSE 'backfill' END AS g, COUNT(*) AS n FROM tasks GROUP BY g`).all(),
    env.DB.prepare('SELECT at, level, msg FROM sync_log ORDER BY id DESC LIMIT 12').all(),
    env.DB.prepare(
      `SELECT k, v FROM meta WHERE k IN ('backfill_start','backfill_cursor','backfill_done','last_run_at','daily_last','last_error','sync_lock', ?, ?)`,
    ).bind(`usage:dart:${day}`, `usage:seibro:${day}`).all(),
    env.DB.prepare(
      `SELECT COUNT(*) AS n, MIN(rcept_dt) AS oldest,
              SUM(CASE WHEN category IN ('CB','BW','EB') AND (remaining IS NULL OR remaining > 0) AND (maturity_date IS NULL OR maturity_date >= ?) THEN 1 ELSE 0 END) AS open
       FROM issues`,
    ).bind(dash(day)).first(),
  ]);
  const c = Object.fromEntries((counts.results || []).map((r) => [r.g, r.n]));
  const m = Object.fromEntries((metaRows.results || []).map((r) => [r.k, r.v]));
  const start = m.backfill_start || addDays(day, -Math.round(365.25 * L.years));
  const cursor = m.backfill_cursor || day;
  const doneFlag = m.backfill_done === '1';
  const span = Date.parse(dash(day)) - Date.parse(dash(start));
  const pct = doneFlag ? 100 : Math.max(0, Math.min(99, Math.round(((Date.parse(dash(day)) - Date.parse(dash(cursor))) / span) * 100)));
  return {
    today: dash(day),
    keys: { dart: !!env.DART_API_KEY, seibro: !!env.SEIBRO_API_KEY },
    queue: { daily: c.daily || 0, backfill: c.backfill || 0 },
    running: Number(m.sync_lock || 0) > Date.now(),
    backfill: { start: dash(start), reached: dash(addDays(cursor, 1)), done: doneFlag, pct, years: L.years, started: !!m.backfill_cursor },
    lastRunAt: m.last_run_at || null,
    dailyLast: dash(m.daily_last) || null,
    lastError: m.last_error || null,
    usage: { dart: num(m[`usage:dart:${day}`], 0), seibro: num(m[`usage:seibro:${day}`], 0), dartLimit: L.dartDaily },
    db: { issues: db?.n || 0, oldest: db?.oldest || null, open: db?.open || 0 },
    logs: logs.results || [],
  };
}

/** 오래된 기록 정리(하루 한 번) */
export async function housekeeping(env) {
  await env.DB.prepare(`DELETE FROM sync_log WHERE id < (SELECT COALESCE(MAX(id), 0) - 500 FROM sync_log)`).run();
  await env.DB.prepare(`DELETE FROM meta WHERE k LIKE 'usage:%' AND substr(k, -8) < ?`).bind(addDays(ymd(), -7)).run();
  await env.DB.prepare(`DELETE FROM cache WHERE at < ?`).bind(Math.floor(Date.now() / 1000) - 7 * 86400).run();
}

// ──────────────────────────────────────────────
// 작업 단위 — 같은 작업이 다시 실행돼도 결과가 같아야 한다(중간에 끊기면 다시 실행됨)
// ──────────────────────────────────────────────
const bump = (pri, to) => (pri >= P.BACK ? to.back : to.daily);

export const TASKS = {
  async warm_kind(ctx) {
    try {
      await corpDirectory(ctx.env, ctx.budget);
    } catch (e) {
      if (e.budget) throw e;
      await ctx.log(`KIND 상장법인목록 조회 실패: ${e.message}`, 'warn');
    }
  },

  async dart_list(ctx, task) {
    const { env, budget } = ctx;
    const j = await dartGet(env, budget, '/list.json', {
      bgn_de: task.from,
      end_de: task.to,
      pblntf_detail_ty: task.ty,
      page_no: task.page,
      page_count: 100,
      sort: 'date',
      sort_mth: 'asc',
    });
    let picked = 0;
    for (const it of j.list || []) {
      const base = {
        corp_code: it.corp_code,
        corp_name: it.corp_name,
        corp_cls: it.corp_cls,
        stock_code: (it.stock_code || '').trim() || null,
        rcept_no: it.rcept_no,
        rcept_dt: it.rcept_dt,
        report_nm: (it.report_nm || '').trim(),
      };
      const nm = base.report_nm.replace(/\s/g, '');
      if (/철회/.test(nm)) continue;
      if (task.ty === 'B001') {
        const c = classifyReport(nm);
        if (c) ctx.push({ t: 'dart_detail', ...base, kind: c.kind, api: c.api, free: !!c.free }), picked++;
      } else if (task.ty === 'C006') {
        if (/소액공모/.test(nm) && !/실적/.test(nm)) ctx.push({ t: 'dart_small', ...base }), picked++;
      } else if (task.ty === 'C001') {
        if (/증권신고서\(지분증권\)/.test(nm)) ctx.push({ t: 'dart_rs', rs: 'estk', ...base }), picked++;
      } else if (task.ty === 'C002') {
        if (/증권신고서\(채무증권\)/.test(nm)) ctx.push({ t: 'dart_rs', rs: 'bd', ...base }), picked++;
      }
    }
    const pages = j.total_page || 1;
    if (task.page === 1) await ctx.log(`DART ${TYPE_NAME[task.ty]} ${dash(task.from)}~${dash(task.to)} 확인 (${pages}쪽)`);
    if (pages > task.page) ctx.push({ ...task, page: task.page + 1 });
    else {
      const nextTy = DART_SEQUENCE[DART_SEQUENCE.indexOf(task.ty) + 1];
      if (nextTy) ctx.push({ ...task, ty: nextTy, page: 1 });
    }
  },

  async dart_detail(ctx, task) {
    const { env, budget } = ctx;
    const j = await dartGet(env, budget, task.api, { corp_code: task.corp_code, bgn_de: task.rcept_dt, end_de: task.rcept_dt });
    const list = j.list || [];
    const it = list.find((x) => x.rcept_no === task.rcept_no) || list[list.length - 1];
    if (!it) return;
    const fields = task.kind === 'RIGHTS' ? mapRights(it, task.free) : mapBond(task.kind, it);
    delete fields._shares;
    if (fields.underwriter) fields.underwriter = normalizeBroker(fields.underwriter);
    const data = {
      id: `dart:${task.rcept_no}`,
      source: 'dart',
      rcept_no: task.rcept_no,
      rcept_dt: dash(task.rcept_dt),
      report_nm: task.report_nm,
      stock_code: task.stock_code,
      market: fields.market || MARKET[task.corp_cls] || null,
      ...fields,
      corrected: isCorrection(task.report_nm) ? 1 : 0,
      raw: JSON.stringify(it),
    };
    await enrichCorp(ctx, data);
    const r = await upsertAuto(env, data, { findExisting: () => findSimilar(env, data, isCorrection(task.report_nm)) });
    if (data.underwriter) await rememberMany(env, 'underwriter', data.underwriter);
    if (task.kind !== 'RIGHTS') {
      // CB·BW·EB: 공시 원문에서 YTP·YTC, 상장사는 SEIBRO에서 잔여금액
      ctx.push({ t: 'dart_doc', id: r.id, rcept_no: task.rcept_no, corp_name: task.corp_name, pri: bump(ctx.pri, { daily: P.DAILY_DOC, back: P.BACK_DOC }) });
      if (env.SEIBRO_API_KEY && task.stock_code)
        ctx.push({ t: 'sb_resolve', id: r.id, stock_code: task.stock_code, round: fields.round, category: fields.category, pri: bump(ctx.pri, { daily: P.DAILY_SB, back: P.BACK_SB }) });
    }
  },

  async dart_doc(ctx, task) {
    const { env, budget } = ctx;
    const row = await env.DB.prepare('SELECT rcept_no, yield_src FROM issues WHERE id = ?').bind(task.id).first();
    if (!row) return;
    if (row.rcept_no && row.rcept_no > task.rcept_no) return; // 더 최신 정정 공시가 따로 처리됨
    if ((row.yield_src || '').startsWith(`원문 ${task.rcept_no}`)) return; // 이미 읽은 원문
    const text = await fetchDocumentText(env, budget, task.rcept_no);
    const y = extractOptionYields(text);
    const data = { id: task.id, yield_src: `원문 ${task.rcept_no}\n${y.src || '조기상환·매도청구 수익률 문구를 찾지 못했습니다.'}` };
    if (y.ytp !== null) data.ytp = y.ytp;
    if (y.ytc !== null) data.ytc = y.ytc;
    await upsertAuto(env, data);
  },

  async dart_small(ctx, task) {
    const { env } = ctx;
    const rd = dash(task.rcept_dt);
    const existing = await env.DB.prepare(
      `SELECT * FROM issues WHERE corp_code = ? AND category IN ('유상증자','일반공모')
       AND COALESCE(rcept_dt, '') >= date(?, '-60 day') AND COALESCE(rcept_dt, '') <= date(?, '+30 day')
       ORDER BY rcept_dt DESC LIMIT 1`,
    ).bind(task.corp_code, rd, rd).first();
    if (existing) {
      const method = existing.method && existing.method.includes('소액공모') ? existing.method : [existing.method, '소액공모'].filter(Boolean).join(' · ');
      await upsertAuto(env, { id: existing.id, category: '일반공모', method });
      return;
    }
    const data = {
      id: `dart:${task.rcept_no}`,
      source: 'dart',
      rcept_no: task.rcept_no,
      rcept_dt: rd,
      report_nm: task.report_nm,
      category: '일반공모',
      method: '소액공모',
      corp_name: task.corp_name,
      corp_code: task.corp_code,
      stock_code: task.stock_code,
      market: MARKET[task.corp_cls] || null,
    };
    await enrichCorp(ctx, data);
    await upsertAuto(env, data);
  },

  async dart_rs(ctx, task) {
    const { env, budget } = ctx;
    const rd = dash(task.rcept_dt);
    const cats = task.rs === 'estk' ? `'유상증자','일반공모'` : `'CB','BW','EB'`;
    const target = await env.DB.prepare(
      `SELECT * FROM issues WHERE corp_code = ? AND category IN (${cats})
       AND COALESCE(rcept_dt, '') >= date(?, '-150 day') AND COALESCE(rcept_dt, '') <= date(?, '+30 day')
       ORDER BY rcept_dt DESC LIMIT 1`,
    ).bind(task.corp_code, rd, rd).first();
    if (!target) return; // 발행결정이 없는 신고서(IPO·일반 회사채 등)는 대상 아님
    if (task.rs === 'bd' && target.method && !/공모/.test(target.method)) return;
    if (target.underwriter && (target.locked || '').includes('underwriter')) return;
    const j = await dartGet(env, budget, task.rs === 'estk' ? '/estkRs.json' : '/bdRs.json', {
      corp_code: task.corp_code,
      bgn_de: addDays(task.rcept_dt, -150),
      end_de: task.rcept_dt,
    });
    const uw = underwritersFromGroups(j.group || []);
    if (uw) {
      await upsertAuto(env, { id: target.id, underwriter: uw });
      await rememberMany(env, 'underwriter', uw);
    }
  },

  async corp(ctx, task) {
    const { env, budget } = ctx;
    if (await env.DB.prepare('SELECT 1 FROM corp_info WHERE corp_code = ?').bind(task.corp_code).first()) return;
    const j = await dartGet(env, budget, '/company.json', { corp_code: task.corp_code });
    const info = {
      corp_code: task.corp_code,
      stock_code: (j.stock_code || '').trim() || null,
      name: j.corp_name,
      address: j.adres || null,
      induty: j.induty_code || null,
      corp_cls: j.corp_cls || null,
    };
    await env.DB.prepare(
      `INSERT OR REPLACE INTO corp_info (corp_code, stock_code, name, address, induty, corp_cls, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(info.corp_code, info.stock_code, info.name, info.address, info.induty, info.corp_cls, nowIso()).run();
    await applyCorpInfo(env, task.corp_code, info);
  },

  // ── SEIBRO ──────────────────────────────────
  async sb_red_day(ctx, task) {
    const { env, budget } = ctx;
    const rows = await seibroGet(env, budget, 'getBondOptionXrcInfo', { ERLY_RED_DT: task.date });
    let picked = 0;
    for (const r of rows) {
      if (!r.ISIN) continue;
      const tracked = await env.DB.prepare('SELECT 1 FROM issues WHERE isin = ?').bind(r.ISIN).first();
      if (!tracked && !looksStockLinked(r.KOR_SECN_NM)) continue;
      picked++;
      ctx.push({
        t: 'sb_bond',
        isin: r.ISIN,
        red: { date: dash(r.ERLY_RED_DT), option: OPTION[r.OPTION_TPCD] || r.OPTION_TPCD, amount: r.ERLY_REDAMT_VAL, begin: dash(r.XRC_BEGIN_DT), end: dash(r.XRC_EXPRY_DT) },
      });
    }
  },

  async sb_bond(ctx, task) {
    const { env, budget } = ctx;
    const rows = await seibroGet(env, budget, 'getBondStatInfo', { ISIN: task.isin });
    const m = rows[0] && mapBondStat(rows[0]);
    if (!m) return;
    const { _bond_name, _option, ...fields } = m;
    const data = { id: `seibro:${task.isin}`, source: 'seibro', isin: task.isin, ...fields };
    if (task.red) {
      if (/^Call$/i.test(task.red.option || '')) data.call_date = task.red.date;
      else data.put_date = task.red.date;
    }
    // 이미 있는 행(DART 공시로 들어온 사채)이면 그 행을 갱신 — 공시 기준 정보(회사명·회차·발행금액·출처)는 그대로 둔다
    const existing = await env.DB.prepare('SELECT id, source, corp_code, amount FROM issues WHERE isin = ? LIMIT 1').bind(task.isin).first();
    const raw = JSON.stringify({ bond: _bond_name, option: _option, red: task.red || null, stat: rows[0] });
    if (existing) {
      data.id = existing.id;
      if (existing.source !== 'seibro') {
        delete data.source;
        delete data.corp_name;
        delete data.round;
        delete data.method;
        delete data.category;
        if (existing.amount) delete data.amount;
      } else data.raw = raw;
    } else {
      await enrichByName(ctx, data);
      data.raw = raw;
    }
    await upsertAuto(env, data);
  },

  /** DART로 들어온 상장사 CB·BW·EB에 예탁원 종목코드(ISIN)를 붙이고 잔여금액을 읽는다 */
  async sb_resolve(ctx, task) {
    const { env, budget } = ctx;
    const row = await env.DB.prepare('SELECT isin FROM issues WHERE id = ?').bind(task.id).first();
    if (!row) return;
    if (row.isin) return ctx.push({ t: 'sb_bond', isin: row.isin });
    const isin = stockIsin(task.stock_code);
    if (!isin) return;
    const rows = await seibroGet(env, budget, 'getXrcStkStatInfo', { XRC_STK_ISIN: isin });
    const kindRe = { CB: /CB|전환/, BW: /BW|신주인수권/, EB: /EB|교환/ }[task.category] || /./;
    const hit = rows.find((r) => String(roundFromBondName(r.BOND_SECN_NM)) === String(task.round) && kindRe.test(`${r.BOND_KIND_NM || ''}${r.BOND_SECN_NM || ''}`));
    if (!hit) return;
    const patch = { id: task.id, isin: hit.BOND_ISIN };
    const price = Number(hit.XRC_PRICE);
    if (price > 0) patch.conv_price = price;
    // 같은 사채가 예탁원 조기상환 일정으로 먼저 들어와 있으면 하나로 합친다(일정·메모·직접 넣은 O/X 이어받기)
    const dup = await env.DB.prepare(`SELECT * FROM issues WHERE isin = ? AND id != ? AND source = 'seibro' LIMIT 1`).bind(hit.BOND_ISIN, task.id).first();
    if (dup) {
      const mine = await env.DB.prepare('SELECT * FROM issues WHERE id = ?').bind(task.id).first();
      for (const k of ['put_date', 'call_date', 'remaining', 'memo', 'is_venture', 'underwriter'])
        if (dup[k] !== null && dup[k] !== undefined && (mine?.[k] === null || mine?.[k] === undefined)) patch[k] = dup[k];
      await env.DB.prepare('DELETE FROM issues WHERE id = ?').bind(dup.id).run();
      const keep = safeArr(dup.locked).filter((k) => k in patch);
      if (keep.length) {
        await upsertAuto(env, patch);
        const merged = [...new Set([...safeArr(mine?.locked), ...keep])];
        await env.DB.prepare('UPDATE issues SET locked = ? WHERE id = ?').bind(JSON.stringify(merged), task.id).run();
        ctx.push({ t: 'sb_bond', isin: hit.BOND_ISIN });
        return;
      }
    }
    await upsertAuto(env, patch);
    ctx.push({ t: 'sb_bond', isin: hit.BOND_ISIN });
  },
};

/**
 * 같은 발행 건 찾기(정정공시 대응)
 *  - CB/BW/EB: 같은 회사·종류·회차, 접수일 ±180일
 *  - 유상증자: 정정이면 직전 180일 안의 원공시, 원공시면 이후 180일 안의 정정 행
 */
async function findSimilar(env, data, correction) {
  const bond = ['CB', 'BW', 'EB'].includes(data.category);
  const cats = bond ? [data.category] : ['유상증자', '일반공모'];
  let sql = `SELECT * FROM issues WHERE corp_code = ? AND category IN (${cats.map(() => '?').join(',')}) AND id != ? AND COALESCE(source, '') != 'manual'`;
  const vals = [data.corp_code, ...cats, data.id];
  if (bond) {
    sql += ` AND COALESCE(rcept_dt, '') BETWEEN date(?, '-180 day') AND date(?, '+180 day')`;
    vals.push(data.rcept_dt, data.rcept_dt);
    if (data.round) sql += ' AND round = ?', vals.push(data.round);
    else sql += ` AND COALESCE(rcept_dt, '') BETWEEN date(?, '-30 day') AND date(?, '+30 day')`, vals.push(data.rcept_dt, data.rcept_dt);
  } else if (correction) {
    sql += ` AND COALESCE(rcept_dt, '') BETWEEN date(?, '-180 day') AND ?`;
    vals.push(data.rcept_dt, data.rcept_dt);
  } else {
    sql += ` AND corrected = 1 AND COALESCE(rcept_dt, '') BETWEEN ? AND date(?, '+180 day')`;
    vals.push(data.rcept_dt, data.rcept_dt);
  }
  sql += ' ORDER BY rcept_dt DESC LIMIT 1';
  return env.DB.prepare(sql).bind(...vals).first();
}

/** 회사 정보 보강: 부울경(DART 기업개황 주소). 코스닥벤처는 담당자가 직접 확인해 입력 */
async function enrichCorp(ctx, data) {
  const { env } = ctx;
  if (!data.corp_code) return;
  const info = await env.DB.prepare('SELECT * FROM corp_info WHERE corp_code = ?').bind(data.corp_code).first();
  if (info) {
    data.address = info.address;
    data.is_bug = bugFromAddress(info.address);
  } else ctx.push({ t: 'corp', corp_code: data.corp_code });
}

/** SEIBRO 행은 회사코드가 없으므로 KIND 상장법인목록에서 회사명으로 찾는다 */
async function enrichByName(ctx, data) {
  try {
    const dir = await corpDirectory(ctx.env, ctx.budget, { cacheOnly: true });
    if (!dir) return;
    const name = (data.corp_name || '').replace(/\s/g, '');
    const code = Object.keys(dir).find((k) => (dir[k][2] || '').replace(/\s/g, '') === name);
    if (!code) {
      data.market = data.market || '비상장';
      return;
    }
    const [sector, region] = dir[code];
    data.stock_code = code;
    data.sector = sector || null;
    data.address = region || null;
    data.is_bug = bugFromAddress(region);
    if (ctx.env.KRX_API_KEY) {
      const sect = await kosdaqSections(ctx.env, ctx.budget);
      data.market = sect[code] !== undefined ? '코스닥' : '유가';
    } else data.market = '상장';
  } catch (e) {
    if (e.budget) throw e;
  }
}
