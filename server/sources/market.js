// 해외 지수·환율 (Yahoo Finance 차트 API, 인증키 불필요)
// 키 없이도 코스피·코스닥 지수를 보여줄 수 있도록 국내 지수도 대체 경로로 지원한다.
// ──────────────────────────────────────────────
import { fetchT, UA } from '../util.js';

export const US_SYMBOLS = [
  { sym: '^DJI', name: '다우존스' },
  { sym: '^GSPC', name: 'S&P 500' },
  { sym: '^IXIC', name: '나스닥' },
  { sym: '^SOX', name: '필라델피아 반도체' },
  { sym: '^VIX', name: 'VIX' },
  { sym: '^TNX', name: '미 국채 10년', unit: '%' },
  { sym: 'KRW=X', name: '달러/원' },
  { sym: 'CL=F', name: 'WTI' },
];

export const KR_FALLBACK = [
  { sym: '^KS11', name: '코스피' },
  { sym: '^KQ11', name: '코스닥' },
];

export async function yahooChart(budget, sym, range = '1mo') {
  budget?.take();
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=1d`;
  const res = await fetchT(url, { headers: { 'user-agent': UA, accept: 'application/json' } }, 10000);
  if (!res.ok) throw new Error(`Yahoo HTTP ${res.status}`);
  const j = await res.json();
  return parseYahoo(j);
}

export function parseYahoo(j) {
  const r = j?.chart?.result?.[0];
  if (!r) throw new Error('Yahoo: 결과 없음');
  const ts = r.timestamp || [];
  const closes = r.indicators?.quote?.[0]?.close || [];
  const series = [];
  ts.forEach((t, i) => {
    if (closes[i] !== null && closes[i] !== undefined) series.push([t * 1000, closes[i]]);
  });
  if (series.length < 2) throw new Error('Yahoo: 데이터 부족');
  const last = series[series.length - 1];
  const prev = series[series.length - 2];
  // 장중이면 meta.regularMarketPrice 가 더 최신
  const price = r.meta?.regularMarketPrice ?? last[1];
  return {
    close: price,
    change: price - prev[1],
    rate: ((price - prev[1]) / prev[1]) * 100,
    asOf: (r.meta?.regularMarketTime ? r.meta.regularMarketTime * 1000 : last[0]),
    spark: series.slice(-22).map((p) => +p[1].toFixed(4)),
  };
}
