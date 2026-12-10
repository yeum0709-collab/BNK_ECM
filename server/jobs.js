// 대량 수집 작업 — Cloudflare 무료 플랜의 "요청당 외부호출 50회" 제한 때문에
// 할 일을 큐에 담아 두고 화면이 /api/jobs/:id/step 을 반복 호출하며 조금씩 처리한다.
//
//  dart_sync        DART 공시로 신규발행(유상증자·일반공모·소액공모·CB·BW·EB) 수집
//  seibro_puts      SEIBRO 조기상환(Put/Call) 일정 → 조기상환 예정
//  seibro_universe  SEIBRO 과거 발행내역에서 CB/BW/EB 모집 → 만기도래 대상
//  seibro_refresh   보유 중인 CB/BW/EB의 잔여금액·현재 행사가 갱신
// ──────────────────────────────────────────────
import { Budget, nowIso, dash, undash, addDays, isWeekend, ymd, HttpError, MARKET, bugFromAddress } from './util.js';
import { dartGet, classifyReport, isCorrection, mapBond, mapRights, underwritersFromGroups, normalizeBroker } from './sources/dart.js';
import { kosdaqSections, stockIsin } from './sources/krx.js';
import { fetchDocumentText, extractOptionYields } from './sources/dartdoc.js';
import { corpDirectory } from './sources/kind.js';
import { seibroGet, looksStockLinked, mapBondStat, roundFromBondName, OPTION } from './sources/seibro.js';
import { upsertAuto, applyCorpInfo } from './issues.js';
import { rememberMany } from './db.js';

const LIMITS = { dart_sync: 92, seibro_puts: 120, seibro_universe: 400, seibro_refresh: 99999 };

export async function createJob(env, kind, params = {}) {
  if (!LIMITS[kind]) throw new HttpError(400, `알 수 없는 작업: ${kind}`);
  const from = undash(params.from);
  const to = undash(params.to);
  if (kind !== 'seibro_refresh') {
    if (!/^\d{8}$/.test(from) || !/^\d{8}$/.test(to) || from > to) throw new HttpError(400, '기간(from, to)을 확인하세요.');
    const days = (Date.parse(dash(to)) - Date.parse(dash(from))) / 86400000;
    if (days > LIMITS[kind]) throw new HttpError(400, `한 번에 최대 ${LIMITS[kind]}일까지 조회할 수 있습니다.`);
  }
  if (kind.startsWith('dart') && !env.DART_API_KEY) throw new HttpError(400, 'DART_API_KEY가 설정되지 않았습니다. README의 "API 키 등록"을 참고하세요.');
  if (kind.startsWith('seibro') && !env.SEIBRO_API_KEY) throw new HttpError(400, 'SEIBRO_API_KEY가 설정되지 않았습니다. README의 "API 키 등록"을 참고하세요.');

  const queue = [];
  if (kind === 'dart_sync') {
    queue.push({ t: 'dart_list', ty: 'B001', page: 1 });
  } else if (kind === 'seibro_puts') {
    queue.push({ t: 'warm_kind' });
    for (let d = from; d <= to; d = addDays(d, 1)) if (!isWeekend(d)) queue.push({ t: 'sb_red_day', date: d });
  } else if (kind === 'seibro_universe') {
    queue.push({ t: 'warm_kind' });
    for (let d = from; d <= to; d = addDays(d, 1)) if (!isWeekend(d)) queue.push({ t: 'sb_issue_day', date: d });
  } else if (kind === 'seibro_refresh') {
    const today = dash(ymd());
    const withIsin = await env.DB.prepare(
      `SELECT isin FROM issues WHERE isin IS NOT NULL AND category IN ('CB','BW','EB')
       AND (maturity_date IS NULL OR maturity_date >= ?) AND (remaining IS NULL OR remaining > 0)`,
    ).bind(today).all();
    for (const r of withIsin.results || []) queue.push({ t: 'sb_bond', isin: r.isin });
    const noIsin = await env.DB.prepare(
      `SELECT id, stock_code, round, category FROM issues WHERE isin IS NULL AND stock_code IS NOT NULL
       AND category IN ('CB','BW','EB') AND (maturity_date IS NULL OR maturity_date >= ?)`,
    ).bind(today).all();
    for (const r of noIsin.results || []) queue.push({ t: 'sb_resolve', id: r.id, stock_code: r.stock_code, round: r.round, category: r.category });
  }

  const id = crypto.randomUUID();
  const state = { queue, seen: {}, stats: { inserted: 0, updated: 0, skipped: 0, errors: 0 } };
  await env.DB.prepare(
    `INSERT INTO jobs (id, kind, params, state, queue, done, total, log, created_at, updated_at)
     VALUES (?, ?, ?, 'running', ?, 0, ?, '[]', ?, ?)`,
  )
    .bind(id, kind, JSON.stringify({ from, to }), JSON.stringify(state), queue.length, nowIso(), nowIso())
    .run();
  return summarize({ id, kind, state: 'running', done: 0, total: queue.length, log: '[]' }, state);
}

export async function getJob(env, id) {
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first();
  if (!job) throw new HttpError(404, '작업을 찾을 수 없습니다.');
  return summarize(job, JSON.parse(job.queue));
}

export async function stepJob(env, id) {
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first();
  if (!job) throw new HttpError(404, '작업을 찾을 수 없습니다.');
  const state = JSON.parse(job.queue);
  const params = JSON.parse(job.params || '{}');
  const log = JSON.parse(job.log || '[]');
  if (job.state === 'done') return summarize(job, state);

  const budget = new Budget(Number(env.SUBREQUEST_BUDGET) || 40);
  const started = Date.now();
  const ctx = {
    env,
    budget,
    params,
    state,
    push: (t) => state.queue.push(t),
    next: (t) => state.queue.splice(1, 0, t),
    log: (m) => log.push(`${new Date().toISOString().slice(11, 19)} ${m}`),
  };
  let done = job.done;
  while (state.queue.length && Date.now() - started < 22000) {
    const task = state.queue[0];
    try {
      await runTask(ctx, task);
      if (ctx.yieldNow) {
        ctx.yieldNow = false;
        state.queue.shift();
        done++;
        break; // CPU를 많이 쓴 단계 뒤에는 다음 회차로 넘긴다(무료 플랜 10ms 제한)
      }
    } catch (e) {
      if (e.budget) break; // 이번 회차 호출 한도 소진 → 다음 회차에 이어서
      state.stats.errors++;
      ctx.log(`오류(${task.t}${task.corp_name ? ' ' + task.corp_name : ''}): ${e.message}`);
      if (e.status === 400) {
        // 키 미설정 등 설정 오류는 반복해도 같은 결과
        state.queue.length = 0;
        break;
      }
    }
    state.queue.shift();
    done++;
  }
  const finished = state.queue.length === 0;
  if (finished) ctx.log(`완료 — 신규 ${state.stats.inserted}건, 갱신 ${state.stats.updated}건, 오류 ${state.stats.errors}건`);
  const trimmed = log.slice(-60);
  await env.DB.prepare('UPDATE jobs SET state = ?, queue = ?, done = ?, total = ?, log = ?, updated_at = ? WHERE id = ?')
    .bind(finished ? 'done' : 'running', JSON.stringify(state), done, done + state.queue.length, JSON.stringify(trimmed), nowIso(), id)
    .run();
  return summarize({ id, kind: job.kind, state: finished ? 'done' : 'running', done, total: done + state.queue.length, log: JSON.stringify(trimmed) }, state);
}

function summarize(job, state) {
  return {
    id: job.id,
    kind: job.kind,
    state: job.state,
    done: job.done,
    total: job.total,
    pending: state.queue.length,
    stats: state.stats,
    log: JSON.parse(job.log || '[]').slice(-12),
  };
}

const count = (ctx, r) => {
  if (r?.inserted) ctx.state.stats.inserted++;
  else if (r?.updated) ctx.state.stats.updated++;
  else ctx.state.stats.skipped++;
};

// ──────────────────────────────────────────────
// 작업 단위
// ──────────────────────────────────────────────
async function runTask(ctx, task) {
  const fn = TASKS[task.t];
  if (!fn) throw new Error(`알 수 없는 작업 단위 ${task.t}`);
  return fn(ctx, task);
}

const DART_SEQUENCE = ['B001', 'C006', 'C001', 'C002']; // 주요사항 → 소액공모 → 지분증권 신고서 → 채무증권 신고서

const TASKS = {
  async warm_kind(ctx) {
    ctx.yieldNow = true;
    try {
      await corpDirectory(ctx.env, ctx.budget);
    } catch (e) {
      if (e.budget) throw e;
      ctx.log(`KIND 상장법인목록 조회 실패: ${e.message}`);
    }
  },

  async dart_list(ctx, task) {
    const { env, budget, params } = ctx;
    const j = await dartGet(env, budget, '/list.json', {
      bgn_de: params.from,
      end_de: params.to,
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
    ctx.log(`DART ${task.ty} 목록 ${task.page}/${j.total_page || 1}쪽 — 대상 ${picked}건`);
    if ((j.total_page || 1) > task.page) {
      ctx.next({ ...task, page: task.page + 1 });
    } else {
      const nextTy = DART_SEQUENCE[DART_SEQUENCE.indexOf(task.ty) + 1];
      if (nextTy) ctx.push({ t: 'dart_list', ty: nextTy, page: 1 });
    }
  },

  async dart_detail(ctx, task) {
    const { env, budget } = ctx;
    const j = await dartGet(env, budget, task.api, { corp_code: task.corp_code, bgn_de: task.rcept_dt, end_de: task.rcept_dt });
    const list = j.list || [];
    const it = list.find((x) => x.rcept_no === task.rcept_no) || list[list.length - 1];
    if (!it) {
      ctx.log(`상세 없음: ${task.corp_name} ${task.report_nm}`);
      ctx.state.stats.skipped++;
      return;
    }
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
    count(ctx, r);
    if (data.underwriter) await rememberMany(env, 'underwriter', data.underwriter);
    // CB·BW·EB는 공시 원문에서 YTP·YTC를 읽는다
    if (task.kind !== 'RIGHTS') ctx.push({ t: 'dart_doc', id: r.id, rcept_no: task.rcept_no, corp_name: task.corp_name });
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
    count(ctx, await upsertAuto(env, data));
    if (!(Number(env.SUBREQUEST_BUDGET) > 50)) ctx.yieldNow = true; // 무료 플랜: 원문 한 건마다 회차를 끊는다(CPU 10ms)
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
      count(ctx, await upsertAuto(env, { id: existing.id, category: '일반공모', method }));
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
    count(ctx, await upsertAuto(env, data));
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
    const j = await dartGet(env, budget, task.rs === 'estk' ? '/estkRs.json' : '/bdRs.json', {
      corp_code: task.corp_code,
      bgn_de: addDays(task.rcept_dt, -150),
      end_de: task.rcept_dt,
    });
    const uw = underwritersFromGroups(j.group || []);
    if (uw) {
      count(ctx, await upsertAuto(env, { id: target.id, underwriter: uw }));
      await rememberMany(env, 'underwriter', uw);
    }
  },

  async corp(ctx, task) {
    const { env, budget } = ctx;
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
    ctx.log(`조기상환일 ${dash(task.date)} — 전체 ${rows.length}건 중 주식관련사채 ${picked}건`);
  },

  async sb_issue_day(ctx, task) {
    const { env, budget } = ctx;
    const rows = await seibroGet(env, budget, 'getBondIssuInfo', { ISSU_DT: task.date });
    let picked = 0;
    for (const r of rows) {
      if (r.ISIN && looksStockLinked(r.KOR_SECN_NM)) ctx.push({ t: 'sb_bond', isin: r.ISIN, onlyOutstanding: true }), picked++;
    }
    if (picked) ctx.log(`발행일 ${dash(task.date)} — 주식관련사채 ${picked}건`);
  },

  async sb_bond(ctx, task) {
    const { env, budget } = ctx;
    const seenKey = `b:${task.isin}:${task.red?.date || ''}`;
    if (ctx.state.seen[seenKey]) return;
    const rows = await seibroGet(env, budget, 'getBondStatInfo', { ISIN: task.isin });
    ctx.state.seen[seenKey] = 1;
    const m = rows[0] && mapBondStat(rows[0]);
    if (!m) return;
    if (task.onlyOutstanding && !(m.remaining > 0)) return;
    const { _bond_name, _option, ...fields } = m;
    const data = { id: `seibro:${task.isin}`, source: 'seibro', isin: task.isin, ...fields };
    if (task.red) {
      if (/^Call$/i.test(task.red.option || '')) data.call_date = task.red.date;
      else data.put_date = task.red.date;
    }
    // 이미 DART로 들어온 행이면 회사명 등 기본정보는 건드리지 않는다
    const existing = await env.DB.prepare('SELECT corp_code FROM issues WHERE isin = ?').bind(task.isin).first();
    if (existing?.corp_code) delete data.corp_name;
    else await enrichByName(ctx, data);
    data.raw = JSON.stringify({ bond: _bond_name, option: _option, red: task.red || null, stat: rows[0] });
    count(ctx, await upsertAuto(env, data));
  },

  async sb_resolve(ctx, task) {
    const { env, budget } = ctx;
    const isin = stockIsin(task.stock_code);
    if (!isin) return;
    const rows = await seibroGet(env, budget, 'getXrcStkStatInfo', { XRC_STK_ISIN: isin });
    const want = String(task.category);
    const hit = rows.find(
      (r) => String(roundFromBondName(r.BOND_SECN_NM)) === String(task.round) && String(r.BOND_KIND_NM || '').includes(want),
    );
    if (!hit) return;
    const patch = { id: task.id, isin: hit.BOND_ISIN };
    const price = Number(hit.XRC_PRICE);
    if (price > 0) patch.conv_price = price;
    count(ctx, await upsertAuto(env, patch));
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
  let sql = `SELECT * FROM issues WHERE corp_code = ? AND category IN (${cats.map(() => '?').join(',')}) AND id != ? AND source = 'dart'`;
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
  } else if (!ctx.state.seen[`c:${data.corp_code}`]) {
    ctx.state.seen[`c:${data.corp_code}`] = 1;
    ctx.push({ t: 'corp', corp_code: data.corp_code });
  }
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
