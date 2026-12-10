import { useEffect, useMemo, useState } from 'react';
import { api, store } from '../lib/api.js';
import writeXlsxFile from 'write-excel-file/browser';
import { d8, dDay, dDayText, eokRaw, mmddhhmm } from '../lib/format.js';
import ComboBox from '../components/ComboBox.jsx';
import { Drawer, Empty, Field, Modal, Spinner, useConfirm } from '../components/ui.jsx';

const FIELD_LABEL = {
  created: '등록',
  sales_status: '영업진행현황',
  work_status: '실무진행현황',
  stage: '단계',
  pm: '담당 PM',
  rm_id: '담당 RM',
  drop: 'Drop',
  restore: '복원',
};

export default function Work({ toast, onChanged }) {
  const [rms, setRms] = useState(null);
  const [options, setOptions] = useState({});
  const [deals, setDeals] = useState(null);
  const [view, setView] = useState(() => store.get('ecm.work.view') || 'all'); // all | drop | <rm id>
  const [typeFilter, setTypeFilter] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null); // deal 객체 또는 {} (신규)
  const [rmDialog, setRmDialog] = useState(null);
  const [confirm, confirmNode] = useConfirm();
  const [counts, setCounts] = useState(null);

  const loadRms = () => Promise.all([api('/rms').then(setRms), api('/summary').then(setCounts)]);
  const loadOptions = () => api('/options').then(setOptions);
  const loadDeals = () => {
    const query = view === 'drop' ? { status: 'dropped' } : view === 'all' ? { status: 'active' } : { status: 'active', rm_id: view };
    return api('/deals', { query }).then(setDeals);
  };

  useEffect(() => {
    loadRms().catch((e) => toast(e.message, 'error'));
    loadOptions().catch(() => {});
  }, []);
  useEffect(() => {
    store.set('ecm.work.view', view);
    setDeals(null);
    loadDeals().catch((e) => toast(e.message, 'error'));
  }, [view]);

  const refreshAll = async () => {
    await Promise.all([loadRms(), loadDeals(), loadOptions()]);
    onChanged?.();
  };

  const activeRms = (rms || []).filter((r) => r.active);
  const totalActive = counts?.activeDeals ?? '';
  const totalDropped = counts?.droppedDeals ?? '';
  const currentRm = rms?.find((r) => String(r.id) === String(view));

  const shown = useMemo(() => {
    let list = deals || [];
    if (typeFilter) list = list.filter((d) => d.deal_type === typeFilter);
    if (q.trim()) {
      const s = q.trim().toLowerCase();
      list = list.filter((d) => [d.company, d.title, d.sales_status, d.work_status, d.pm, d.rm_name].some((x) => (x || '').toLowerCase().includes(s)));
    }
    return list;
  }, [deals, typeFilter, q]);

  const typesInView = [...new Set((deals || []).map((d) => d.deal_type).filter(Boolean))];

  return (
    <div className="grid gap-6 lg:grid-cols-[236px_minmax(0,1fr)]">
      {/* 왼쪽: RM 목록 */}
      <aside className="lg:sticky lg:top-20 lg:self-start">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-h3 font-semibold">담당 RM</h2>
          <button className="btn-ghost btn-sm" onClick={() => setRmDialog({})}>
            RM 추가
          </button>
        </div>
        {!rms ? (
          <Spinner />
        ) : (
          <nav className="flex flex-col border-y border-rule bg-white">
            <RailItem on={view === 'all'} onClick={() => setView('all')} label="전체 딜" count={totalActive} strong />
            {activeRms.map((r) => (
              <RailItem key={r.id} on={String(view) === String(r.id)} onClick={() => setView(String(r.id))} label={r.name} sub={r.team} count={r.active_count} onEdit={() => setRmDialog(r)} />
            ))}
            {!activeRms.length && <p className="px-3 py-3 text-meta text-ink-3">‘RM 추가’로 담당 RM을 먼저 등록하세요.</p>}
          </nav>
        )}
        <button
          onClick={() => setView('drop')}
          className={`mt-4 flex w-full items-center justify-between rounded-md border px-3 py-2.5 text-left text-body ${
            view === 'drop' ? 'border-ink bg-ink text-white' : 'border-rule-strong bg-white text-ink hover:border-ink-3'
          }`}
        >
          <span className="font-medium">Drop 딜</span>
          <span className={`text-meta tabular-nums ${view === 'drop' ? 'text-white/80' : 'text-ink-3'}`}>{totalDropped}</span>
        </button>
        <p className="mt-2 px-1 text-meta text-ink-3">진행을 멈춘 딜은 RM과 상관없이 여기에 모입니다.</p>
      </aside>

      {/* 오른쪽: 딜 표 */}
      <section className="min-w-0">
        <div className="mb-4 flex flex-wrap items-end gap-3 border-b border-ink pb-3">
          <div>
            <h1 className="text-h2 font-semibold tracking-[-0.01em]">{view === 'drop' ? 'Drop 딜' : view === 'all' ? '전체 딜' : `${currentRm?.name || ''} RM`}</h1>
            <p className="mt-0.5 text-meta text-ink-2">
              {deals ? `${shown.length}건` : ''}
              {view === 'all' && deals ? ' 진행 중, RM 구분 없음' : ''}
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <select className="field h-9 w-auto pr-8" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="딜 종류">
              <option value="">딜 종류 전체</option>
              {typesInView.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <input className="field w-48" placeholder="회사·내용 검색" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn-quiet" disabled={!shown.length} onClick={() => exportExcel(shown, view === 'drop')}>
              엑셀 다운로드
            </button>
            {view !== 'drop' && (
              <button className="btn-primary" onClick={() => setEditing({ rm_id: currentRm?.id || null })} disabled={!rms}>
                새 딜 등록
              </button>
            )}
          </div>
        </div>

        {!deals ? (
          <Spinner />
        ) : !shown.length ? (
          view === 'drop' ? (
            <Empty title="Drop된 딜이 없습니다">딜 상세 창에서 ‘Drop’을 누르면 사유와 함께 이곳으로 옮겨집니다.</Empty>
          ) : (
            <Empty title={deals.length ? '조건에 맞는 딜이 없습니다' : '등록된 딜이 없습니다'} action={<button className="btn-primary mt-2" onClick={() => setEditing({ rm_id: currentRm?.id || null })}>새 딜 등록</button>}>
              {deals.length ? '검색어나 딜 종류 필터를 바꿔 보세요.' : '회사명, 딜 종류, 영업·실무 진행현황을 적어 두면 주간회의 때 RM별로 바로 볼 수 있습니다.'}
            </Empty>
          )
        ) : (
          <div className="overflow-x-auto border-x border-rule bg-white">
            <table className="tbl min-w-[1080px]">
              <thead>
                <tr>
                  <th className="w-[180px]">회사 / 딜명</th>
                  {view !== String(currentRm?.id) && <th className="w-[72px]">RM</th>}
                  <th className="w-[120px]">딜 종류</th>
                  <th className="num w-[72px]">규모(억)</th>
                  <th className="w-[76px]">단계</th>
                  <th className="w-[72px]">담당 PM</th>
                  <th>영업진행현황</th>
                  <th>실무진행현황</th>
                  {view === 'drop' ? <th className="w-[180px]">Drop 사유</th> : <th className="w-[150px]">다음 할 일</th>}
                  <th className="w-[96px]">수정</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((d) => (
                  <tr key={d.id} className="cursor-pointer" onClick={() => setEditing(d)}>
                    <td>
                      <div className="font-medium text-ink">{d.company}</div>
                      {d.title && <div className="text-meta text-ink-2">{d.title}</div>}
                    </td>
                    {view !== String(currentRm?.id) && <td className="text-ink-2">{d.rm_name || '–'}</td>}
                    <td>{d.deal_type && <span className="rounded bg-paper px-1.5 py-0.5 text-meta text-ink-2 ring-1 ring-rule">{d.deal_type}</span>}</td>
                    <td className="num">{eokRaw(d.amount)}</td>
                    <td>{d.stage}</td>
                    <td>{d.pm}</td>
                    <td>
                      <Clamp text={d.sales_status} />
                    </td>
                    <td>
                      <Clamp text={d.work_status} />
                    </td>
                    {view === 'drop' ? (
                      <td>
                        <Clamp text={d.drop_reason} />
                        <div className="text-meta text-ink-3">{d8(d.dropped_at)}</div>
                      </td>
                    ) : (
                      <td>
                        <Clamp text={d.next_action} />
                        {d.due_date && <DueTag date={d.due_date} />}
                      </td>
                    )}
                    <td className="text-meta text-ink-3">
                      <div>{d8(d.updated_at)}</div>
                      <div className="truncate">{d.updated_by}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <DealDrawer
        deal={editing}
        rms={rms || []}
        options={options}
        onClose={() => setEditing(null)}
        confirm={confirm}
        toast={toast}
        onSaved={async (msg) => {
          await refreshAll();
          if (msg) toast(msg);
        }}
      />
      <RmDialog
        rm={rmDialog}
        onClose={() => setRmDialog(null)}
        onDone={async (msg) => {
          setRmDialog(null);
          await refreshAll();
          toast(msg);
        }}
        toast={toast}
      />
      {confirmNode}
    </div>
  );
}

function RailItem({ on, onClick, label, sub, count, onEdit, strong }) {
  return (
    <div className={`group relative flex items-center border-b border-rule last:border-b-0 ${on ? 'bg-harbor-soft' : 'hover:bg-paper'}`}>
      {on && <span className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r bg-harbor" />}
      <button onClick={onClick} className="flex min-w-0 flex-1 items-baseline gap-2 px-3 py-2.5 text-left">
        <span className={`truncate ${strong ? 'font-semibold' : 'font-medium'} ${on ? 'text-harbor-ink' : 'text-ink'}`}>{label}</span>
        {sub && <span className="truncate text-meta text-ink-3">{sub}</span>}
        <span className="ml-auto text-meta tabular-nums text-ink-3">{count}</span>
      </button>
      {onEdit && (
        <button className="mr-1 hidden rounded px-1.5 py-1 text-meta text-ink-3 hover:bg-white hover:text-ink group-hover:block focus:block" onClick={onEdit} aria-label={`${label} 정보 수정`}>
          수정
        </button>
      )}
    </div>
  );
}

function Clamp({ text }) {
  if (!text) return <span className="text-ink-3">–</span>;
  return (
    <div className="line-clamp-3 whitespace-pre-line text-cell text-ink" title={text}>
      {text}
    </div>
  );
}

function DueTag({ date }) {
  const n = dDay(date);
  const cls = n < 0 ? 'text-up' : n <= 7 ? 'text-caution' : 'text-ink-3';
  return (
    <div className={`mt-0.5 text-meta tabular-nums ${cls}`}>
      {d8(date)} {dDayText(n)}
    </div>
  );
}

const EMPTY = { rm_id: null, company: '', title: '', deal_type: '', amount: '', stage: '', pm: '', sales_status: '', work_status: '', next_action: '', due_date: '' };

function DealDrawer({ deal, rms, options, onClose, onSaved, confirm, toast }) {
  const [form, setForm] = useState(EMPTY);
  const [rmName, setRmName] = useState('');
  const [log, setLog] = useState(null);
  const [busy, setBusy] = useState(false);
  const isNew = !!deal && !deal.id;

  useEffect(() => {
    if (!deal) return;
    const f = { ...EMPTY };
    for (const k of Object.keys(EMPTY)) f[k] = deal[k] ?? '';
    setForm(f);
    setRmName(rms.find((r) => r.id === deal.rm_id)?.name || '');
    setLog(null);
    if (deal.id) api(`/deals/${deal.id}/log`).then(setLog).catch(() => setLog([]));
  }, [deal]);

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.target ? v.target.value : v }));

  async function save() {
    if (!form.company.trim()) return toast('회사명을 입력하세요.', 'error');
    setBusy(true);
    try {
      let rmId = null;
      const name = rmName.trim();
      if (name) {
        let rm = rms.find((r) => r.name === name);
        if (!rm) {
          const list = await api('/rms', { method: 'POST', body: { name } });
          rm = list.find((r) => r.name === name);
        }
        rmId = rm?.id ?? null;
      }
      const body = { ...form, rm_id: rmId };
      if (isNew) await api('/deals', { method: 'POST', body });
      else await api(`/deals/${deal.id}`, { method: 'PATCH', body });
      onClose();
      await onSaved(isNew ? '딜을 등록했습니다.' : '저장했습니다.');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function drop() {
    const reason = await confirm({ title: `${deal.company} 딜을 Drop할까요?`, body: 'Drop 딜 목록으로 옮겨지며 언제든 다시 복원할 수 있습니다.', input: 'Drop 사유 (예: 발행사 일정 보류, 조건 불일치)', ok: 'Drop' });
    if (reason === null) return;
    await api(`/deals/${deal.id}/drop`, { method: 'POST', body: { reason } });
    onClose();
    onSaved('Drop 딜로 옮겼습니다.');
  }
  async function restore() {
    await api(`/deals/${deal.id}/restore`, { method: 'POST', body: {} });
    onClose();
    onSaved('진행 중으로 복원했습니다.');
  }
  async function remove() {
    const ok = await confirm({ title: '딜을 완전히 삭제할까요?', body: '변경 이력까지 함께 지워지며 되돌릴 수 없습니다. 진행을 멈춘 딜은 삭제 대신 Drop을 권합니다.', ok: '삭제', danger: true });
    if (!ok) return;
    await api(`/deals/${deal.id}`, { method: 'DELETE' });
    onClose();
    onSaved('삭제했습니다.');
  }

  return (
    <Drawer
      open={!!deal}
      title={isNew ? '새 딜 등록' : deal?.company || ''}
      onClose={onClose}
      footer={
        <>
          <button className="btn-primary" onClick={save} disabled={busy}>
            저장
          </button>
          {!isNew && deal?.status === 'active' && (
            <button className="btn-quiet" onClick={drop}>
              Drop
            </button>
          )}
          {!isNew && deal?.status === 'dropped' && (
            <button className="btn-quiet" onClick={restore}>
              진행 중으로 복원
            </button>
          )}
          {!isNew && (
            <button className="btn-ghost ml-auto text-up" onClick={remove}>
              삭제
            </button>
          )}
        </>
      }
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-4">
        <Field label="담당 RM">
          <ComboBox value={rmName} onChange={setRmName} options={rms.filter((r) => r.active).map((r) => r.name)} placeholder="RM 선택 또는 입력" />
        </Field>
        <Field label="딜 종류" hint="목록에 없으면 입력해서 새로 추가">
          <ComboBox value={form.deal_type} onChange={set('deal_type')} options={options.deal_type || []} placeholder="예: 사모 CB" />
        </Field>
        <Field label="회사명">
          <input className="field" value={form.company} onChange={set('company')} placeholder="발행사·고객사" />
        </Field>
        <Field label="딜명(선택)">
          <input className="field" value={form.title} onChange={set('title')} placeholder="예: 3회차 CB 200억" />
        </Field>
        <Field label="규모(억원)">
          <input className="field text-right tabular-nums" inputMode="decimal" value={form.amount} onChange={set('amount')} />
        </Field>
        <Field label="진행 단계">
          <ComboBox value={form.stage} onChange={set('stage')} options={options.stage || []} placeholder="예: 협의" />
        </Field>
        <Field label="담당 PM">
          <ComboBox value={form.pm} onChange={set('pm')} options={options.pm || []} placeholder="PM 선택 또는 입력" />
        </Field>
        <Field label="기한">
          <input className="field" type="date" value={form.due_date || ''} onChange={set('due_date')} />
        </Field>
        <Field label="영업진행현황" wide>
          <textarea className="field" rows={5} value={form.sales_status} onChange={set('sales_status')} placeholder="고객 접촉, 제안 내용, 경쟁 상황 등" />
        </Field>
        <Field label="실무진행현황" wide>
          <textarea className="field" rows={5} value={form.work_status} onChange={set('work_status')} placeholder="실사, 계약서, 투심, 납입 준비 등" />
        </Field>
        <Field label="다음 할 일" wide>
          <input className="field" value={form.next_action} onChange={set('next_action')} placeholder="예: 12/15 텀싯 회신" />
        </Field>
      </div>

      {!isNew && (
        <div className="mt-8">
          <h3 className="mb-2 text-body font-semibold">변경 이력</h3>
          {!log ? (
            <Spinner />
          ) : (
            <ol className="border-l border-rule-strong pl-4">
              {log.map((l) => (
                <li key={l.id} className="relative pb-3">
                  <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-rule-strong" />
                  <div className="text-meta text-ink-3">
                    {mmddhhmm(Date.parse(l.at))} {l.by} — {FIELD_LABEL[l.field] || l.field}
                  </div>
                  {l.field !== 'created' && <div className="whitespace-pre-line text-cell text-ink">{l.value}</div>}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </Drawer>
  );
}

function RmDialog({ rm, onClose, onDone, toast }) {
  const [name, setName] = useState('');
  const [team, setTeam] = useState('');
  useEffect(() => {
    setName(rm?.name || '');
    setTeam(rm?.team || '');
  }, [rm]);
  const isNew = rm && !rm.id;
  async function save() {
    try {
      if (isNew) await api('/rms', { method: 'POST', body: { name, team } });
      else await api(`/rms/${rm.id}`, { method: 'PATCH', body: { name, team } });
      onDone(isNew ? 'RM을 추가했습니다.' : '저장했습니다.');
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  async function remove() {
    await api(`/rms/${rm.id}`, { method: 'DELETE' });
    onDone('목록에서 뺐습니다. 기존 딜 기록은 남아 있습니다.');
  }
  return (
    <Modal
      open={!!rm}
      title={isNew ? 'RM 추가' : 'RM 정보 수정'}
      onClose={onClose}
      footer={
        <>
          {!isNew && (
            <button className="btn-ghost mr-auto text-up" onClick={remove}>
              목록에서 빼기
            </button>
          )}
          <button className="btn-quiet" onClick={onClose}>
            취소
          </button>
          <button className="btn-primary" onClick={save} disabled={!name.trim()}>
            저장
          </button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="이름">
          <input className="field" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="소속(선택)">
          <input className="field" value={team} onChange={(e) => setTeam(e.target.value)} placeholder="예: IB본부" />
        </Field>
      </div>
    </Modal>
  );
}

async function exportExcel(rows, drop) {
  const cols = [
    ['RM', (d) => d.rm_name], ['회사', (d) => d.company], ['딜명', (d) => d.title], ['딜 종류', (d) => d.deal_type],
    ['규모(억원)', (d) => (d.amount ?? null)], ['단계', (d) => d.stage], ['담당 PM', (d) => d.pm],
    ['영업진행현황', (d) => d.sales_status], ['실무진행현황', (d) => d.work_status],
    ...(drop ? [['Drop 사유', (d) => d.drop_reason], ['Drop일', (d) => (d.dropped_at || '').slice(0, 10)]] : [['다음 할 일', (d) => d.next_action], ['기한', (d) => d.due_date]]),
    ['최종 수정', (d) => (d.updated_at || '').slice(0, 10)], ['수정자', (d) => d.updated_by],
  ];
  const head = cols.map(([t]) => ({ value: t, fontWeight: 'bold', backgroundColor: '#E3EFF1' }));
  const body = rows.map((d) => cols.map(([, f]) => {
    const v = f(d);
    return v === null || v === undefined || v === '' ? null : { value: typeof v === 'number' ? v : String(v), wrap: true };
  }));
  const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  await writeXlsxFile([head, ...body], {
    fileName: `업무현황_${drop ? 'Drop_' : ''}${day}.xlsx`,
    columns: cols.map(([t]) => ({ width: /현황|사유|할 일/.test(t) ? 40 : 14 })),
  });
}
