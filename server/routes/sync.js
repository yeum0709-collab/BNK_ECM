// 자동 수집 상태·수동 실행·연결 점검
// ──────────────────────────────────────────────
import { json, fetchT, UA, ymd, addDays, isWeekend } from '../util.js';
import { runSync, syncStatus } from '../sync.js';

export const status = async (req, env) => json(await syncStatus(env));

/** "지금 업데이트": 오늘 일일 업데이트를 넣고 한 회차를 바로 처리. 화면은 대기 작업이 0이 될 때까지 몇 초 간격으로 다시 부른다 */
export async function run(req, env, url) {
  const first = url.searchParams.get('continue') !== '1';
  const r = await runSync(env, { manual: first, maxMs: 15000 });
  return json({ ...r, status: await syncStatus(env) });
}

/** 연결 점검 — 각 데이터 출처에 한 번씩 요청해 응답 시간과 결과를 보여 준다 */
export async function diag(req, env) {
  const today = ymd();
  let prev = addDays(today, -1);
  while (isWeekend(prev)) prev = addDays(prev, -1);
  const dartUrl = (proto) =>
    `${proto}://opendart.fss.or.kr/api/list.json?crtfc_key=${encodeURIComponent(env.DART_API_KEY || '')}&bgn_de=${prev}&end_de=${today}&pblntf_detail_ty=B001&page_count=1`;
  const checks = [
    ['DART (https)', env.DART_API_KEY, () => fetchT(dartUrl('https'), { headers: { 'user-agent': UA } }, 25000), dartOk],
    ['DART (http)', env.DART_API_KEY, () => fetchT(dartUrl('http'), { headers: { 'user-agent': UA } }, 25000), dartOk],
    [
      'KRX',
      env.KRX_API_KEY,
      () => fetchT(`https://data-dbg.krx.co.kr/svc/apis/idx/kospi_dd_trd?basDd=${prev}`, { headers: { AUTH_KEY: env.KRX_API_KEY || '' } }, 15000),
      async (res) => {
        const j = await res.json();
        return j.OutBlock_1 ? `정상 (${(j.OutBlock_1 || []).length}행)` : `응답: ${JSON.stringify(j).slice(0, 80)}`;
      },
    ],
    [
      'SEIBRO',
      env.SEIBRO_API_KEY,
      () =>
        fetchT(
          `https://seibro.or.kr/OpenPlatform/callOpenAPI.jsp?key=${encodeURIComponent(env.SEIBRO_API_KEY || '')}&apiId=getBondOptionXrcInfo&params=${encodeURIComponent(`ERLY_RED_DT:${today}`)}`,
          { redirect: 'manual' },
          20000,
        ),
      async (res) => {
        if (res.status >= 300 && res.status < 400) return '인증키 또는 접근 권한 확인 필요(리다이렉트)';
        const t = await res.text();
        const err = t.match(/<result>\s*<err[^>]*>|ERR_CD[^>]*value="([^"]*)"/);
        return /<vector/.test(t) ? '정상' : `응답: ${(err && err[0]) || t.slice(0, 80)}`;
      },
    ],
    ['KIND', true, () => fetchT('https://kind.krx.co.kr/corpgeneral/corpList.do?method=download&searchType=13', { headers: { 'user-agent': UA } }, 20000), async (res) => `정상 (${Math.round((await res.arrayBuffer()).byteLength / 1024)}KB)`],
    ['Yahoo', true, () => fetchT('https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?range=5d&interval=1d', { headers: { 'user-agent': UA } }, 10000), async () => '정상'],
  ];
  const results = await Promise.all(
    checks.map(async ([name, key, go, read]) => {
      if (!key) return { name, ok: false, ms: null, msg: '인증키 없음' };
      const t0 = Date.now();
      try {
        const res = await go();
        const ms = Date.now() - t0;
        if (!res.ok && !(res.status >= 300 && res.status < 400)) return { name, ok: false, ms, msg: `HTTP ${res.status}` };
        const msg = await read(res);
        return { name, ok: /^정상/.test(msg), ms, msg };
      } catch (e) {
        const ms = Date.now() - t0;
        return { name, ok: false, ms, msg: e.name === 'AbortError' || /abort/i.test(e.message) ? `${Math.round(ms / 1000)}초 동안 응답 없음` : e.message };
      }
    }),
  );
  return json({ at: new Date().toISOString(), colo: req.cf?.colo || null, results });
}

async function dartOk(res) {
  const j = await res.json();
  if (j.status === '000' || j.status === '013') return `정상 (어제~오늘 주요사항보고서 ${j.total_count ?? 0}건)`;
  return `DART ${j.status} ${j.message || ''}`.trim();
}
