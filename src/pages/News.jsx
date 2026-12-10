import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { tone, arrow, signed, relTime, mmddhhmm, hhmm, d8 } from '../lib/format.js';
import Spark from '../components/Spark.jsx';
import { Notice, Segmented, Spinner } from '../components/ui.jsx';

export default function News({ onMarkets }) {
  const [markets, setMarkets] = useState(null);
  const [limits, setLimits] = useState(null);
  const [news, setNews] = useState(null);
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);

  async function load(refresh = false) {
    setBusy(true);
    const q = refresh ? { refresh: 1 } : undefined;
    const run = (path, set, key) =>
      api(path, { query: q })
        .then((d) => {
          set(d);
          setErr((e) => ({ ...e, [key]: null }));
          return d;
        })
        .catch((e) => setErr((x) => ({ ...x, [key]: e.message })));
    await Promise.all([
      run('/news/markets', setMarkets, 'markets').then((d) => d && onMarkets?.(d)),
      run('/news/limits', setLimits, 'limits').then(async (d) => {
        // 업종표가 아직 없으면 따로 받아 둔 뒤 다시 조회
        if (d?.dirPending) {
          await api('/news/sectors', { method: 'POST' }).catch(() => null);
          await run('/news/limits', setLimits, 'limits');
        }
      }),
      run('/news/headlines', setNews, 'news'),
    ]);
    setBusy(false);
  }

  useEffect(() => {
    load();
  }, []);

  const usAsOf = markets?.us?.find((x) => x.name === 'S&P 500')?.asOf;

  return (
    <div className="space-y-10">
      <Section
        title="미국 증시"
        meta={usAsOf ? `한국시간 ${mmddhhmm(usAsOf)} 기준` : null}
        right={
          <span className="flex items-center gap-3 text-meta text-ink-3">
            {markets?.fetchedAt && <span className="hidden sm:inline">{relTime(markets.fetchedAt)} 갱신</span>}
            <button className="btn-quiet btn-sm" onClick={() => load(true)} disabled={busy}>
              {busy ? '불러오는 중' : '새로고침'}
            </button>
          </span>
        }
      >
        {err.markets && <Notice tone="error">{err.markets}</Notice>}
        {!markets && !err.markets ? <Spinner /> : <QuoteGrid items={markets?.us || []} />}
      </Section>

      <Section title="국내 증시" meta={markets?.krDate ? `KRX ${d8(markets.krDate)} 종가` : markets ? '참고 시세' : null}>
        {markets && <QuoteGrid items={markets.kr || []} cols={4} showValue />}
        {markets && !markets.krDate && <p className="mt-2 text-meta text-ink-3">KRX 인증키를 등록하면 코스피 200·코스닥 150과 거래대금이 거래소 공식 종가로 표시됩니다.</p>}
      </Section>

      <Section title="전일 상한가·하한가" meta={limits?.date ? `${d8(limits.date)} 거래일` : null}>
        {err.limits && <Notice tone="error">{err.limits}</Notice>}
        {limits?.needKey ? (
          <Notice>{limits.message}</Notice>
        ) : !limits ? (
          !err.limits && <Spinner />
        ) : (
          <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
            <LimitColumn label="상한가" groups={limits.upper} toneCls="text-up" />
            <LimitColumn label="하한가" groups={limits.lower} toneCls="text-down" />
          </div>
        )}
        {limits?.dirPending && <p className="mt-2 text-meta text-ink-3">업종 정보(KIND)를 아직 받지 못해 종목이 ‘업종 미확인’으로 묶였습니다. 새로고침하면 다시 시도합니다.</p>}
      </Section>

      <Headlines data={news} error={err.news} />
    </div>
  );
}

function Section({ title, meta, children, right }) {
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-ink pb-2">
        <h2 className="text-h2 font-semibold tracking-[-0.01em]">{title}</h2>
        {meta && <span className="text-meta text-ink-3">{meta}</span>}
        {right && <div className="ml-auto">{right}</div>}
      </div>
      {children}
    </section>
  );
}

function QuoteGrid({ items, cols = 4, showValue }) {
  return (
    <div className={`grid grid-cols-2 border-l border-t border-rule bg-white ${cols === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-4'}`}>
      {items.map((q) => (
        <Quote key={q.name} q={q} showValue={showValue} />
      ))}
    </div>
  );
}

function Quote({ q, showValue }) {
  if (q.error)
    return (
      <div className="border-b border-r border-rule px-4 py-3">
        <div className="text-meta text-ink-2">{q.name}</div>
        <div className="mt-2 text-meta text-ink-3">불러오지 못함</div>
      </div>
    );
  const isRate = q.unit === '%';
  const digits = isRate ? 3 : 2;
  return (
    <div className="flex items-stretch justify-between gap-2 border-b border-r border-rule px-4 py-3">
      <div className="min-w-0">
        <div className="text-meta text-ink-2">{q.name}</div>
        <div className="mt-1 text-fig font-semibold tabular-nums tracking-[-0.01em]">
          {q.close?.toLocaleString('ko-KR', { maximumFractionDigits: digits, minimumFractionDigits: digits })}
          {isRate && <span className="ml-0.5 text-body font-normal text-ink-3">%</span>}
        </div>
        <div className={`mt-0.5 text-meta tabular-nums ${tone(q.change)}`}>
          {arrow(q.change)} {isRate ? `${signed(q.change * 100, 1)}bp` : `${signed(q.change, 2)} (${signed(q.rate, 2, '%')})`}
        </div>
        {showValue && q.value ? <div className="mt-0.5 text-meta text-ink-3">거래대금 {(q.value / 1e12).toFixed(1)}조</div> : null}
      </div>
      <div className="hidden self-end sm:block">
        <Spark data={q.spark} up={q.change > 0 ? true : q.change < 0 ? false : undefined} />
      </div>
    </div>
  );
}

function LimitColumn({ label, groups = [], toneCls }) {
  const total = groups.reduce((a, g) => a + g.items.length, 0);
  return (
    <div>
      <div className="mb-2 flex items-baseline gap-2">
        <span className={`text-h3 font-semibold ${toneCls}`}>{label}</span>
        <span className="text-meta text-ink-2">
          {total}종목, {groups.length}개 업종
        </span>
      </div>
      {total === 0 ? (
        <p className="text-meta text-ink-3">해당 종목이 없습니다.</p>
      ) : (
        <ul className="divide-y divide-rule border-y border-rule bg-white">
          {groups.map((g) => (
            <li key={g.sector} className="grid grid-cols-[minmax(0,180px)_1fr] gap-4 px-3 py-2.5">
              <div className="text-cell font-medium text-ink">
                {g.sector}
                <span className="ml-1.5 text-meta font-normal text-ink-3">{g.items.length}</span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {g.items.map((s) => (
                  <a
                    key={s.code}
                    href={`https://finance.naver.com/item/main.naver?code=${s.code}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-cell hover:underline"
                    title={`${s.market} · 종가 ${s.close?.toLocaleString()}원 · 거래대금 ${Math.round((s.value || 0) / 1e8).toLocaleString()}억`}
                  >
                    {s.name}
                    <span className={`ml-1 tabular-nums ${toneCls}`}>{signed(s.rate, 1, '%')}</span>
                    <span className="ml-1 text-meta text-ink-3">{s.market === '코스닥' ? 'Q' : 'K'}</span>
                  </a>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Headlines({ data, error }) {
  const [filter, setFilter] = useState('all');
  const items = (data?.items || []).filter((x) => filter === 'all' || x.ecm);
  return (
    <Section
      title="주요 뉴스"
      meta={data?.items ? `${new Set(data.items.map((x) => x.source)).size}개 매체, 최근 48시간` : null}
      right={<Segmented size="sm" value={filter} onChange={setFilter} options={[{ value: 'all', label: '전체' }, { value: 'ecm', label: 'ECM 관련' }]} />}
    >
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Spinner />}
      {data && (
        <ul className="divide-y divide-rule border-y border-rule bg-white">
          {items.slice(0, 30).map((n) => (
            <li key={n.link} className="grid grid-cols-[48px_76px_1fr] items-baseline gap-3 px-3 py-2.5">
              <span className="text-meta tabular-nums text-ink-3">{hhmm(n.at)}</span>
              <span className="truncate text-meta text-ink-2">{n.source}</span>
              <a href={n.link} target="_blank" rel="noreferrer" className="text-body hover:text-harbor hover:underline">
                {n.ecm && <span className="mr-2 rounded bg-harbor-soft px-1.5 py-0.5 text-meta font-medium text-harbor-ink">ECM</span>}
                {n.title}
              </a>
            </li>
          ))}
          {!items.length && <li className="px-3 py-4 text-meta text-ink-3">조건에 맞는 기사가 없습니다.</li>}
        </ul>
      )}
      {data?.failed?.length > 0 && <p className="mt-2 text-meta text-ink-3">불러오지 못한 매체: {data.failed.map((f) => f.name).join(', ')}</p>}
    </Section>
  );
}
