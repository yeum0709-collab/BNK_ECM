import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { d8, eok, pct, n0, dDay, dDayText, lastWeek, thisWeek, todayIso, addDaysIso, toTsv, downloadCsv, dartUrl, EOK } from '../lib/format.js';
import ComboBox from '../components/ComboBox.jsx';
import { ChipToggle, Drawer, Empty, Field, Modal, Notice, OX, Segmented, Spinner, useConfirm } from '../components/ui.jsx';
import { useJob } from '../components/useJob.js';

const VIEWS = [
  { value: 'new', label: '신규발행' },
  { value: 'put', label: '조기상환 예정' },
  { value: 'maturity', label: '만기도래' },
];
const CATS_NEW = ['유상증자', '일반공모', 'CB', 'BW', 'EB'];
const CATS_BOND = ['CB', 'BW', 'EB'];

function defaultRange(view) {
  const t = todayIso();
  if (view === 'new') return lastWeek(t);
  if (view === 'put') return { from: t, to: addDaysIso(t, 60) };
  return { from: t, to: addDaysIso(t, 90) };
}

const JOB_LABEL = { dart_sync: 'DART 공시 수집', seibro_puts: '조기상환 일정 수집', seibro_universe: '과거 발행분 수집', seibro_refresh: '잔여금액 갱신' };

export default function Issuance({ session, toast, onChanged }) {
  const [view, setView] = useState('new');
  const [range, setRange] = useState(() => defaultRange('new'));
  const [cats, setCats] = useState([]);
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [options, setOptions] = useState({});
  const [editing, setEditing] = useState(null);
  const [universeOpen, setUniverseOpen] = useState(false);
  const [confirm, confirmNode] = useConfirm();
  const keys = session?.keys || {};

  const load = async () => {
    setRows(null);
    try {
      setRows(await api('/issues', { query: { view, from: range.from, to: range.to } }));
    } catch (e) {
      setRows([]);
      toast(e.message, 'error');
    }
  };
  const job = useJob('ecm.issuance.job', async (j) => {
    toast(`${JOB_LABEL[j.kind] || '수집'} 완료 — 신규 ${j.stats.inserted}건, 갱신 ${j.stats.updated}건`);
    await load();
    api('/options').then(setOptions);
    onChanged?.();
  });

  useEffect(() => {
    api('/options').then(setOptions).catch(() => {});
  }, []);
  useEffect(() => {
    load();
  }, [view, range.from, range.to]);

  const switchView = (v) => {
    setView(v);
    setRange(defaultRange(v));
    setCats([]);
  };

  const shown = useMemo(() => {
    let list = rows || [];
    if (cats.length) list = list.filter((r) => cats.includes(r.category));
    if (q.trim()) {
      const s = q.trim().toLowerCase();
      list = list.filter((r) => [r.corp_name, r.underwriter, r.memo, r.method].some((x) => (x || '').toLowerCase().includes(s)));
    }
    return list;
  }, [rows, cats, q]);

  async function patch(row, changes) {
    const prev = rows;
    setRows((rs) => rs.map((r) => (r.id === row.id ? { ...r, ...changes, locked: [...new Set([...(r.locked || []), ...Object.keys(changes)])] } : r)));
    try {
      const saved = await api(`/issues/${encodeURIComponent(row.id)}`, { method: 'PATCH', body: changes });
      setRows((rs) => rs.map((r) => (r.id === row.id ? { ...r, ...saved, locked: JSON.parse(saved.locked || '[]'), view_date: r.view_date } : r)));
      if (changes.underwriter) api('/options').then(setOptions);
    } catch (e) {
      setRows(prev);
      toast(e.message, 'error');
    }
  }

  const dateLabel = view === 'new' ? '공시일' : view === 'put' ? '조기상환일' : '만기일';
  const cols = columns(view, dateLabel);

  const copyReport = async () => {
    const text = toTsv(cols, shown);
    try {
      await navigator.clipboard.writeText(text);
      toast(`${shown.length}건을 복사했습니다. 엑셀이나 보고서에 붙여넣으세요.`);
    } catch {
      toast('클립보드에 복사하지 못했습니다. CSV 내려받기를 이용하세요.', 'error');
    }
  };

  const jobBusy = job.running;
  const presets =
    view === 'new'
      ? [
          { label: '지난주', r: lastWeek() },
          { label: '이번 주', r: thisWeek() },
          { label: '최근 30일', r: { from: addDaysIso(todayIso(), -30), to: todayIso() } },
        ]
      : [
          { label: '30일', r: { from: todayIso(), to: addDaysIso(todayIso(), 30) } },
          { label: '60일', r: { from: todayIso(), to: addDaysIso(todayIso(), 60) } },
          { label: '90일', r: { from: todayIso(), to: addDaysIso(todayIso(), 90) } },
          { label: '6개월', r: { from: todayIso(), to: addDaysIso(todayIso(), 182) } },
        ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-4 border-b border-ink pb-3">
        <h1 className="text-h2 font-semibold tracking-[-0.01em]">발행 현황</h1>
        <Segmented value={view} onChange={switchView} options={VIEWS} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {view === 'new' && (
            <button className="btn-primary" disabled={jobBusy || !keys.dart} title={keys.dart ? '' : 'DART 인증키를 먼저 등록하세요'} onClick={() => job.start('dart_sync', range)}>
              DART에서 불러오기
            </button>
          )}
          {view === 'put' && (
            <button className="btn-primary" disabled={jobBusy || !keys.seibro} title={keys.seibro ? '' : 'SEIBRO 인증키를 먼저 등록하세요'} onClick={() => job.start('seibro_puts', range)}>
              SEIBRO 조기상환 일정 불러오기
            </button>
          )}
          {view !== 'new' && (
            <>
              <button className="btn-quiet" disabled={jobBusy || !keys.seibro} onClick={() => job.start('seibro_refresh', {})}>
                잔여금액 갱신
              </button>
              {view === 'maturity' && (
                <button className="btn-quiet" disabled={jobBusy || !keys.seibro} onClick={() => setUniverseOpen(true)}>
                  과거 발행분 모으기
                </button>
              )}
            </>
          )}
          <button className="btn-quiet" onClick={() => setEditing({ category: 'CB' })}>
            직접 추가
          </button>
        </div>
      </div>

      {/* 조건 */}
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex items-center gap-2">
          <input className="field h-8 w-[136px] text-cell" type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} aria-label="시작일" />
          <span className="text-ink-3">~</span>
          <input className="field h-8 w-[136px] text-cell" type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} aria-label="종료일" />
          <div className="ml-1 flex gap-1">
            {presets.map((p) => (
              <button key={p.label} className={`btn-sm btn ${range.from === p.r.from && range.to === p.r.to ? 'border-ink bg-ink text-white' : 'border-rule-strong bg-white text-ink-2 hover:border-ink-3'}`} onClick={() => setRange(p.r)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <ChipToggle options={view === 'new' ? CATS_NEW : CATS_BOND} value={cats} onChange={setCats} />
        <input className="field h-8 w-52 text-cell" placeholder="회사·주관사·메모 검색" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <JobPanel job={job} />
      {!keys.dart && view === 'new' && <Notice tone="warn">DART 인증키가 등록되지 않아 자동 수집을 쓸 수 없습니다. 직접 추가는 가능합니다.</Notice>}
      {!keys.seibro && view !== 'new' && (
        <Notice tone="warn">SEIBRO 인증키가 등록되지 않아 조기상환 일정·잔여금액을 자동으로 받을 수 없습니다. 신규발행에서 모은 CB/BW/EB의 만기일과 직접 입력한 일정은 그대로 표시됩니다.</Notice>
      )}

      <Summary rows={shown} view={view} />

      {/* 표 */}
      {!rows ? (
        <div className="py-6">
          <Spinner />
        </div>
      ) : !shown.length ? (
        <div className="mt-4">
          <Empty title={rows.length ? '조건에 맞는 항목이 없습니다' : `${d8(range.from)} ~ ${d8(range.to)} 기간에 등록된 항목이 없습니다`}>
            {view === 'new'
              ? '‘DART에서 불러오기’를 누르면 기간 내 유상증자·소액공모·CB·BW·EB 발행 공시를 모읍니다. 과거 기간을 지정하면 만기도래 대상도 함께 쌓입니다.'
              : view === 'put'
                ? '‘SEIBRO 조기상환 일정 불러오기’로 예탁원에 등록된 Put/Call 일정을 모으거나, 직접 추가로 조기상환일을 입력하세요.'
                : '신규발행 탭에서 모은 CB/BW/EB 가운데 만기일이 이 기간에 있는 종목이 표시됩니다. ‘과거 발행분 모으기’로 예탁원 발행내역에서 대상을 채울 수 있습니다.'}
          </Empty>
        </div>
      ) : (
        <>
          <div className="mt-2 flex items-center justify-between">
            <p className="text-meta text-ink-3">칸을 눌러 바로 고칠 수 있습니다. 채워진 점은 직접 고친 값(자동 수집이 덮어쓰지 않음), 빈 점은 공시 원문에서 읽은 YTP·YTC입니다.</p>
            <div className="flex gap-2">
              <button className="btn-quiet btn-sm" onClick={copyReport}>
                보고용 복사
              </button>
              <button className="btn-quiet btn-sm" onClick={() => downloadCsv(`발행현황_${VIEWS.find((v) => v.value === view).label}_${range.from}_${range.to}.csv`, cols, shown)}>
                CSV 내려받기
              </button>
            </div>
          </div>
          <div className="mt-2 max-h-[calc(100vh-220px)] overflow-auto border border-rule bg-white">
            <table className="tbl min-w-[1500px]">
              <thead>
                <tr>
                  {cols.map((c) => (
                    <th key={c.key} className={c.num ? 'num' : ''} style={{ width: c.w }}>
                      {c.label}
                    </th>
                  ))}
                  <th style={{ width: 40 }} />
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    {cols.map((c) => (
                      <Cell key={c.key} col={c} row={r} options={options} onSave={(v) => patch(r, { [c.key]: v })} />
                    ))}
                    <td className="text-center">
                      <button className="btn-ghost btn-sm px-1.5" onClick={() => setEditing(r)} aria-label={`${r.corp_name} 상세`}>
                        상세
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <IssueDrawer
        issue={editing}
        options={options}
        onClose={() => setEditing(null)}
        toast={toast}
        confirm={confirm}
        onSaved={async (msg) => {
          setEditing(null);
          await load();
          api('/options').then(setOptions);
          onChanged?.();
          toast(msg);
        }}
      />
      <UniverseDialog open={universeOpen} onClose={() => setUniverseOpen(false)} onStart={(r) => (setUniverseOpen(false), job.start('seibro_universe', r))} />
      {confirmNode}
    </div>
  );
}

// ── 열 정의(표·복사·CSV 공용) ──────────────────
function columns(view, dateLabel) {
  const c = [
    { key: 'category', label: '구분', w: 64, text: (r) => r.category },
    { key: 'corp_name', label: '회사명', w: 150, text: (r) => r.corp_name, kind: 'corp' },
    { key: 'market', label: '시장', w: 60, edit: 'text', text: (r) => r.market },
    { key: 'view_date', label: dateLabel, w: 84, text: (r) => d8(r.view_date), kind: 'date-view' },
    { key: 'method', label: '발행방법', w: 110, edit: 'text', text: (r) => r.method },
    { key: 'amount', label: '발행금액(억)', w: 92, num: true, edit: 'eok', text: (r) => eok(r.amount) },
    { key: 'remaining', label: '잔여금액(억)', w: 92, num: true, edit: 'eok', text: (r) => eok(r.remaining) },
    { key: 'coupon', label: '표면', w: 60, num: true, edit: 'pct', text: (r) => pct(r.coupon, 2) },
    { key: 'ytm', label: 'YTM', w: 60, num: true, edit: 'pct', text: (r) => pct(r.ytm, 2) },
    { key: 'ytc', label: 'YTC', w: 60, num: true, edit: 'pct', text: (r) => pct(r.ytc, 2) },
    { key: 'ytp', label: 'YTP', w: 60, num: true, edit: 'pct', text: (r) => pct(r.ytp, 2) },
  ];
  if (view !== 'maturity') c.push({ key: 'maturity_date', label: '만기', w: 84, edit: 'date', text: (r) => d8(r.maturity_date) });
  if (view !== 'put') c.push({ key: 'put_date', label: '조기상환일', w: 84, edit: 'date', text: (r) => d8(r.put_date) });
  c.push(
    { key: 'conv_price', label: '전환·행사가', w: 84, num: true, edit: 'num', text: (r) => n0(r.conv_price) },
    { key: 'is_venture', label: '코스닥벤처', w: 70, edit: 'ox', text: (r) => r.is_venture || '' },
    { key: 'is_bug', label: '부울경', w: 56, edit: 'ox', text: (r) => r.is_bug || '' },
    { key: 'underwriter', label: '주관사', w: 150, edit: 'underwriter', text: (r) => r.underwriter },
    { key: 'memo', label: '메모', w: 180, edit: 'text', text: (r) => r.memo },
  );
  return c;
}

// ── 표 한 칸(바로 고치기) ─────────────────────
function Cell({ col, row, options, onSave }) {
  const [editing, setEditing] = useState(false);
  const locked = (row.locked || []).includes(col.key);
  const v = row[col.key];

  if (col.kind === 'corp') {
    const link = dartUrl(row.rcept_no);
    return (
      <td>
        <div className="flex items-baseline gap-1">
          {link ? (
            <a href={link} target="_blank" rel="noreferrer" className="font-medium text-ink hover:text-harbor hover:underline" title="DART 공시 원문">
              {row.corp_name}
            </a>
          ) : (
            <span className="font-medium">{row.corp_name}</span>
          )}
          {row.round && <span className="text-meta text-ink-3">{row.round}회</span>}
        </div>
        {row.corrected ? <div className="text-meta text-caution">정정 반영</div> : null}
      </td>
    );
  }
  if (col.kind === 'date-view') {
    const n = dDay(row.view_date);
    return (
      <td className="whitespace-nowrap tabular-nums">
        {d8(row.view_date)}
        {row.view_date && n !== null && n >= 0 && n <= 30 && <div className={`text-meta ${n <= 7 ? 'text-up' : 'text-caution'}`}>{dDayText(n)}</div>}
      </td>
    );
  }
  if (col.key === 'category') return <td className="font-medium">{row.category}</td>;
  if (col.edit === 'ox')
    return (
      <td className="relative text-center">
        <OX value={v || ''} title={col.label} onChange={(nv) => onSave(nv)} />
        {locked && <LockDot />}
      </td>
    );

  if (!editing)
    return (
      <td
        className={`relative cursor-text ${col.num ? 'num' : ''} ${col.key === 'memo' || col.key === 'method' ? 'text-ink-2' : ''}`}
        onClick={() => setEditing(true)}
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && setEditing(true)}
        title={col.key === 'memo' ? v || '' : (col.key === 'ytp' || col.key === 'ytc') && row.yield_src && !locked ? `공시 원문에서 읽은 값\n${row.yield_src}` : undefined}
      >
        <span className={col.key === 'memo' ? 'line-clamp-2' : ''}>{col.text(row) || <span className="text-ink-3/60">–</span>}</span>
        {locked && <LockDot />}
        {!locked && (col.key === 'ytp' || col.key === 'ytc') && v !== null && v !== undefined && row.yield_src && <SrcMark />}
      </td>
    );

  // 편집 중
  const commit = (raw) => {
    setEditing(false);
    let nv = raw;
    if (col.edit === 'eok') nv = raw === '' ? null : Math.round(Number(String(raw).replace(/,/g, '')) * EOK);
    else if (col.edit === 'pct' || col.edit === 'num') nv = raw === '' ? null : Number(String(raw).replace(/,|%/g, ''));
    if (nv !== null && typeof nv === 'number' && !Number.isFinite(nv)) return;
    if ((nv ?? '') === (v ?? '')) return;
    onSave(nv === '' ? null : nv);
  };
  if (col.edit === 'underwriter')
    return (
      <td className="p-1">
        <ComboBox compact autoFocus multi value={v || ''} options={options.underwriter || []} onChange={(nv) => onSave(nv || null)} onDone={() => setEditing(false)} placeholder="주관사" />
      </td>
    );
  const initial = col.edit === 'eok' ? (v ? String(+(v / EOK).toFixed(2)) : '') : v ?? '';
  return (
    <td className="p-1">
      <input
        autoFocus
        type={col.edit === 'date' ? 'date' : 'text'}
        inputMode={['eok', 'pct', 'num'].includes(col.edit) ? 'decimal' : undefined}
        defaultValue={initial}
        className={`field h-8 text-cell ${col.num ? 'text-right' : ''}`}
        onBlur={(e) => commit(e.target.value.trim())}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setEditing(false);
        }}
      />
    </td>
  );
}

const SrcMark = () => <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full border border-ink-3" title="공시 원문 문장에서 읽은 값 — 마우스를 올리면 근거 문장이 보입니다" />;

const LockDot = () => <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-harbor" title="직접 수정한 값 — 자동 수집이 덮어쓰지 않습니다" />;

// ── 합계 줄 ──────────────────────────────────
function Summary({ rows, view }) {
  if (!rows?.length) return null;
  const groups = {};
  for (const r of rows) {
    const g = (groups[r.category] ||= { n: 0, amt: 0, rem: 0 });
    g.n++;
    g.amt += Number(r.amount) || 0;
    g.rem += Number(r.remaining ?? r.amount) || 0;
  }
  const order = ['유상증자', '일반공모', 'CB', 'BW', 'EB'];
  const keys = Object.keys(groups).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return (
    <div className="mt-3 flex flex-wrap border-l border-t border-rule bg-white">
      {keys.map((k) => (
        <div key={k} className="min-w-[150px] flex-1 border-b border-r border-rule px-4 py-2.5">
          <div className="text-meta text-ink-2">{k}</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-fig font-semibold tabular-nums">{groups[k].n}</span>
            <span className="text-meta text-ink-2">건</span>
            <span className="ml-auto text-body tabular-nums">{eok(view === 'new' ? groups[k].amt : groups[k].rem, 0)}억</span>
          </div>
        </div>
      ))}
    </div>
  );
}

// ── 수집 진행 상황 ───────────────────────────
function JobPanel({ job }) {
  const j = job.job;
  if (!j && !job.error) return null;
  const pct = j?.total ? Math.round((j.done / j.total) * 100) : 0;
  return (
    <div className="mb-3 rounded-md border border-rule bg-white px-4 py-3">
      {j && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-body font-medium">{JOB_LABEL[j.kind] || '수집 작업'}</span>
            <span className="text-meta tabular-nums text-ink-2">
              {j.done} / {j.total} 단계{j.state === 'done' ? ' 완료' : ''}
            </span>
            <span className="text-meta text-ink-3">
              신규 {j.stats?.inserted || 0}, 갱신 {j.stats?.updated || 0}
              {j.stats?.errors ? `, 오류 ${j.stats.errors}` : ''}
            </span>
            <div className="ml-auto flex gap-2">
              {job.running && (
                <button className="btn-quiet btn-sm" onClick={job.pause}>
                  일시정지
                </button>
              )}
              {!job.running && j.state !== 'done' && (
                <button className="btn-primary btn-sm" onClick={job.resume}>
                  이어서 진행
                </button>
              )}
              {!job.running && (
                <button className="btn-ghost btn-sm" onClick={job.clear}>
                  닫기
                </button>
              )}
            </div>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper">
            <div className="h-full rounded-full bg-harbor transition-[width] duration-300" style={{ width: `${j.state === 'done' ? 100 : pct}%` }} />
          </div>
          {j.log?.length > 0 && (
            <ul className="mt-2 max-h-24 overflow-y-auto text-meta text-ink-2">
              {j.log.slice(-5).map((l, i) => (
                <li key={i} className="truncate">
                  {l}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {job.error && <p className="mt-1 text-meta text-up">{job.error}</p>}
    </div>
  );
}

// ── 상세·직접 추가 ───────────────────────────
const FORM_FIELDS = [
  ['category', '구분', 'cat'],
  ['corp_name', '회사명', 'text'],
  ['market', '시장', 'market'],
  ['stock_code', '종목코드', 'text'],
  ['round', '회차', 'text'],
  ['method', '발행방법', 'text'],
  ['rcept_dt', '공시일', 'date'],
  ['pay_date', '납입일', 'date'],
  ['amount', '발행금액(억원)', 'eok'],
  ['remaining', '잔여금액(억원)', 'eok'],
  ['coupon', '표면이율(%)', 'num'],
  ['ytm', 'YTM(%)', 'num'],
  ['ytc', 'YTC(%)', 'num'],
  ['ytp', 'YTP(%)', 'num'],
  ['maturity_date', '만기일', 'date'],
  ['put_date', '조기상환일(Put)', 'date'],
  ['call_date', '매도청구일(Call)', 'date'],
  ['conv_price', '전환·행사가(원)', 'num'],
  ['refix_floor', '리픽싱 하한(원)', 'num'],
  ['conv_start', '전환청구 시작', 'date'],
  ['conv_end', '전환청구 종료', 'date'],
  ['is_venture', '코스닥벤처', 'ox'],
  ['is_bug', '부울경', 'ox'],
  ['underwriter', '주관사', 'underwriter'],
  ['isin', '채권 표준코드(ISIN)', 'text'],
  ['purpose', '자금용도', 'text'],
  ['memo', '메모', 'textarea'],
];

function IssueDrawer({ issue, options, onClose, onSaved, toast, confirm }) {
  const [form, setForm] = useState({});
  const isNew = !!issue && !issue.id;
  useEffect(() => {
    if (!issue) return;
    const f = {};
    for (const [k, , t] of FORM_FIELDS) f[k] = t === 'eok' ? (issue[k] ? String(+(issue[k] / EOK).toFixed(2)) : '') : issue[k] ?? '';
    setForm(f);
  }, [issue]);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.target ? v.target.value : v }));

  async function save() {
    const body = {};
    for (const [k, , t] of FORM_FIELDS) {
      let v = form[k];
      if (t === 'eok') v = v === '' ? null : Math.round(Number(String(v).replace(/,/g, '')) * EOK);
      const before = isNew ? '' : issue[k] ?? '';
      if (isNew ? v !== '' && v !== null : String(v ?? '') !== String(before)) body[k] = v === '' ? null : v;
    }
    try {
      if (isNew) await api('/issues', { method: 'POST', body });
      else if (Object.keys(body).length) await api(`/issues/${encodeURIComponent(issue.id)}`, { method: 'PATCH', body });
      onSaved(isNew ? '추가했습니다.' : '저장했습니다.');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function remove() {
    const manual = issue.id.startsWith('manual:');
    const ok = await confirm({
      title: manual ? '이 항목을 삭제할까요?' : '목록에서 숨길까요?',
      body: manual ? '직접 추가한 항목이라 완전히 삭제됩니다.' : '자동 수집된 항목은 숨김 처리되며, 다시 수집해도 나타나지 않습니다.',
      ok: manual ? '삭제' : '숨기기',
      danger: true,
    });
    if (!ok) return;
    await api(`/issues/${encodeURIComponent(issue.id)}`, { method: 'DELETE' });
    onSaved(manual ? '삭제했습니다.' : '숨겼습니다.');
  }

  const src = issue?.source === 'dart' ? 'DART 공시' : issue?.source === 'seibro' ? '예탁원(SEIBRO)' : '직접 입력';
  return (
    <Drawer
      open={!!issue}
      title={isNew ? '발행 항목 직접 추가' : `${issue?.corp_name || ''} ${issue?.category || ''}`}
      onClose={onClose}
      width={640}
      footer={
        <>
          <button className="btn-primary" onClick={save}>
            저장
          </button>
          {issue && !isNew && dartUrl(issue.rcept_no) && (
            <a className="btn-quiet" href={dartUrl(issue.rcept_no)} target="_blank" rel="noreferrer">
              DART 원문
            </a>
          )}
          {issue && !isNew && (
            <button className="btn-ghost ml-auto text-up" onClick={remove}>
              {issue.id.startsWith('manual:') ? '삭제' : '숨기기'}
            </button>
          )}
        </>
      }
    >
      {!isNew && (
        <p className="mb-4 text-meta text-ink-2">
          출처: {src}
          {issue?.report_nm ? ` — ${issue.report_nm}` : ''}
          {issue?.updated_by ? `, 마지막 수정 ${issue.updated_by}` : ''}
        </p>
      )}
      {!isNew && issue?.yield_src && (
        <div className="mb-4 rounded-md border border-rule bg-white px-3 py-2.5">
          <div className="mb-1 text-meta font-medium text-ink-2">YTP·YTC를 읽은 원문 문장</div>
          <p className="whitespace-pre-line text-meta text-ink">{issue.yield_src.replace(/^원문 \d+\n/, '')}</p>
          <p className="mt-1 text-meta text-ink-3">회사마다 문구가 달라 잘못 읽을 수 있습니다. 다르면 값을 고쳐 주세요(고친 값은 다시 덮어쓰지 않습니다).</p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
        {FORM_FIELDS.map(([k, label, t]) => (
          <Field key={k} label={label} wide={t === 'textarea' || k === 'purpose' || k === 'underwriter'}>
            {t === 'cat' ? (
              <select className="field" value={form[k] || ''} onChange={set(k)}>
                {CATS_NEW.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            ) : t === 'market' ? (
              <select className="field" value={form[k] || ''} onChange={set(k)}>
                <option value="">선택</option>
                {['유가', '코스닥', '코넥스', '비상장'].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            ) : t === 'ox' ? (
              <Segmented size="sm" value={form[k] || ''} onChange={set(k)} options={[{ value: 'O', label: 'O' }, { value: 'X', label: 'X' }, { value: '', label: '미정' }]} />
            ) : t === 'underwriter' ? (
              <ComboBox multi value={form[k] || ''} onChange={set(k)} options={options.underwriter || []} placeholder="주관사 선택(여러 곳 가능)" />
            ) : t === 'textarea' ? (
              <textarea className="field" rows={3} value={form[k] || ''} onChange={set(k)} />
            ) : (
              <input
                className={`field ${['eok', 'num'].includes(t) ? 'text-right tabular-nums' : ''}`}
                type={t === 'date' ? 'date' : 'text'}
                inputMode={['eok', 'num'].includes(t) ? 'decimal' : undefined}
                value={form[k] ?? ''}
                onChange={set(k)}
              />
            )}
          </Field>
        ))}
      </div>
    </Drawer>
  );
}

function UniverseDialog({ open, onClose, onStart }) {
  const t = todayIso();
  const [r, setR] = useState({ from: addDaysIso(t, -365 * 3 - 90), to: addDaysIso(t, -365 * 3 + 90) });
  return (
    <Modal
      open={open}
      title="과거 발행분 모으기"
      onClose={onClose}
      footer={
        <>
          <button className="btn-quiet" onClick={onClose}>
            취소
          </button>
          <button className="btn-primary" onClick={() => onStart(r)}>
            모으기 시작
          </button>
        </>
      }
    >
      <p className="mb-3 text-body text-ink-2">
        예탁원 발행내역에서 아래 기간에 <b>발행된</b> CB·BW·EB 가운데 잔액이 남은 종목을 모읍니다. 만기 3년 사채가 많으므로 기본값은 약 3년 전 6개월입니다. 한 번에 최대 400일까지 가능합니다.
      </p>
      <div className="flex items-center gap-2">
        <input className="field" type="date" value={r.from} onChange={(e) => setR((x) => ({ ...x, from: e.target.value }))} />
        <span className="text-ink-3">~</span>
        <input className="field" type="date" value={r.to} onChange={(e) => setR((x) => ({ ...x, to: e.target.value }))} />
      </div>
    </Modal>
  );
}
