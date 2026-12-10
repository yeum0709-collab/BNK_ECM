// News 탭: 미국·국내 증시, 전일 상한가·하한가 업종, 주요 뉴스
// ──────────────────────────────────────────────
import { json, Budget, cacheGet, cachePut, ymd } from '../util.js';
import { US_SYMBOLS, KR_FALLBACK, yahooChart } from '../sources/market.js';
import { latestDaily, pickIndex, limitState } from '../sources/krx.js';
import { corpDirectory } from '../sources/kind.js';
import { feedsFromEnv, fetchFeed, isEcm } from '../sources/rss.js';
import { num } from '../util.js'; // eslint-disable-line

export async function markets(req, env, url) {
  const force = url.searchParams.get('refresh') === '1';
  if (!force) {
    const c = await cacheGet(env, 'news:markets', 600);
    if (c) return json(c);
  }
  const budget = new Budget(45);
  const settle = (list) =>
    Promise.all(
      list.map(async (s) => {
        try {
          return { ...s, ...(await yahooChart(budget, s.sym)) };
        } catch (e) {
          return { ...s, error: e.message };
        }
      }),
    );
  const [us, krY] = await Promise.all([settle(US_SYMBOLS), settle(KR_FALLBACK)]);

  // 국내 지수: KRX 공식 수치(키가 있으면) + 추이선은 Yahoo
  let kr = krY.map((x) => ({ ...x, source: 'yahoo' }));
  let krDate = null;
  if (env.KRX_API_KEY) {
    try {
      const [kospi, kosdaq] = await Promise.all([
        latestDaily(env, budget, 'idx/kospi_dd_trd'),
        latestDaily(env, budget, 'idx/kosdaq_dd_trd'),
      ]);
      krDate = kospi.basDd || kosdaq.basDd;
      const official = [...pickIndex(kospi.rows, ['코스피', '코스피 200']), ...pickIndex(kosdaq.rows, ['코스닥', '코스닥 150'])];
      kr = official.map((o) => {
        const y = krY.find((x) => x.name === o.name);
        return { ...o, spark: y?.spark || null, source: 'krx' };
      });
    } catch (e) {
      kr = kr.map((x) => ({ ...x, note: `KRX 조회 실패: ${e.message}` }));
    }
  }
  const out = { us, kr, krDate, fetchedAt: Date.now() };
  if (us.some((x) => !x.error) || krDate) await cachePut(env, 'news:markets', out); // 전부 실패하면 캐시하지 않음
  return json(out);
}

export async function limits(req, env, url) {
  if (!env.KRX_API_KEY) return json({ needKey: 'KRX', message: 'KRX_API_KEY를 등록하면 전일 상한가·하한가가 표시됩니다.' });
  const key = `news:limits:${ymd()}`;
  if (url.searchParams.get('refresh') !== '1') {
    const c = await cacheGet(env, key, 3 * 3600);
    if (c) return json(c);
  }
  const budget = new Budget(45);
  const [stk, ksq] = await Promise.all([latestDaily(env, budget, 'sto/stk_bydd_trd'), latestDaily(env, budget, 'sto/ksq_bydd_trd')]);
  // 업종표(KIND)는 CPU를 많이 써서 /api/news/sectors 에서 따로 받아 둔다
  const dir = (await corpDirectory(env, budget, { cacheOnly: true })) || {};
  const dirPending = !Object.keys(dir).length;
  const rows = [...stk.rows.map((r) => ({ ...r, _m: '유가' })), ...ksq.rows.map((r) => ({ ...r, _m: '코스닥' }))];
  const pick = (state) => {
    const groups = {};
    for (const r of rows) {
      if (limitState(r) !== state) continue;
      const sector = dir[r.ISU_CD]?.[0] || '업종 미확인';
      (groups[sector] ||= []).push({
        code: r.ISU_CD,
        name: r.ISU_NM,
        market: r._m,
        close: num(r.TDD_CLSPRC),
        rate: num(r.FLUC_RT),
        value: num(r.ACC_TRDVAL),
      });
    }
    return Object.entries(groups)
      .map(([sector, items]) => ({ sector, items: items.sort((a, b) => b.value - a.value) }))
      .sort((a, b) => b.items.length - a.items.length || a.sector.localeCompare(b.sector, 'ko'));
  };
  const out = { date: stk.basDd || ksq.basDd, upper: pick('upper'), lower: pick('lower'), dirPending };
  if (out.date && !dirPending) await cachePut(env, key, out);
  return json(out);
}

/** KIND 상장법인목록(업종·지역)을 받아 캐시 — 하루 1회, 단독 요청으로 처리 */
export async function sectors(req, env) {
  try {
    const dir = await corpDirectory(env, new Budget(2));
    return json({ ok: true, count: Object.keys(dir).length });
  } catch (e) {
    return json({ ok: false, error: e.message }, 502);
  }
}

export async function headlines(req, env, url) {
  if (url.searchParams.get('refresh') !== '1') {
    const c = await cacheGet(env, 'news:headlines', 600);
    if (c) return json(c);
  }
  const budget = new Budget(20);
  const feeds = feedsFromEnv(env);
  const results = await Promise.all(
    feeds.map(async (f) => {
      try {
        return { ok: true, items: await fetchFeed(budget, f) };
      } catch (e) {
        return { ok: false, name: f.name, error: e.message, items: [] };
      }
    }),
  );
  const seen = new Set();
  const cutoff = Date.now() - 2 * 86400000;
  const items = results
    .flatMap((r) => r.items)
    .filter((x) => !x.at || x.at >= cutoff)
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .filter((x) => {
      const k = x.title.replace(/\s|\[.*?\]/g, '').slice(0, 40);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 60)
    .map((x) => ({ ...x, ecm: isEcm(x.title) }));
  const out = { items, failed: results.filter((r) => !r.ok).map((r) => ({ name: r.name, error: r.error })), fetchedAt: Date.now() };
  if (items.length) await cachePut(env, 'news:headlines', out);
  return json(out);
}
