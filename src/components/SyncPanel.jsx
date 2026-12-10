// 발행 현황 상단의 자동 업데이트 상태 줄
//  - 매일 0시 자동 업데이트, 과거 5년 채우기 진행률, 마지막 확인 시각
//  - "지금 업데이트": 오늘 공시를 바로 반영(대기 작업이 끝날 때까지 몇 초 간격으로 진행)
//  - "연결 점검": DART·KRX·SEIBRO 등에 실제로 한 번씩 요청해 응답 여부 확인
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { relTime, mmddhhmm, n0 } from '../lib/format.js';
import { Modal } from './ui.jsx';

export default function SyncPanel({ onUpdated, toast }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [diag, setDiag] = useState(null);
  const stop = useRef(false);

  const refresh = () => api('/sync/status').then(setSt).catch(() => {});
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 30000);
    return () => {
      clearInterval(t);
      stop.current = true;
    };
  }, []);

  async function runNow() {
    setBusy(true);
    stop.current = false;
    try {
      let r = await api('/sync/run', { method: 'POST' });
      setSt(r.status);
      const until = Date.now() + 4 * 60000;
      while (!stop.current && r.status.queue.daily > 0 && Date.now() < until) {
        await new Promise((ok) => setTimeout(ok, 2500));
        r = await api('/sync/run', { method: 'POST', query: { continue: 1 } });
        setSt(r.status);
      }
      if (r.status.queue.daily > 0) toast('나머지는 자동으로 이어서 처리됩니다. 잠시 뒤 다시 확인하세요.');
      else toast('오늘 업데이트를 반영했습니다.');
      onUpdated?.();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function runDiag() {
    setDiag({ loading: true });
    try {
      setDiag(await api('/diag'));
    } catch (e) {
      setDiag({ error: e.message });
    }
  }

  if (!st) return <div className="mb-3 h-[46px] rounded-md border border-rule bg-white" />;
  const bf = st.backfill;
  const lastMs = st.lastRunAt ? Date.parse(st.lastRunAt) : null;
  const stale = lastMs && Date.now() - lastMs > 15 * 60000 && (st.queue.daily || st.queue.backfill);
  const noKeys = !st.keys.dart && !st.keys.seibro;
  const errRecent = st.lastError && lastMs && Date.parse(st.lastError.slice(0, 24)) > lastMs - 30 * 60000;

  return (
    <div className="mb-3 rounded-md border border-rule bg-white">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${noKeys ? 'bg-ink-3' : stale ? 'bg-brand' : 'bg-harbor'}`} aria-hidden />
          <span className="text-body">
            {noKeys ? '인증키를 넣으면 자동 업데이트가 시작됩니다' : '매일 0시 자동 업데이트'}
          </span>
        </div>
        {!noKeys && (
          <span className="text-meta text-ink-2">
            {st.dailyLast ? `오늘 업데이트 ${st.dailyLast === st.today ? '완료' : st.dailyLast}` : '첫 업데이트 대기 중'}
            {st.queue.daily > 0 && ` · 남은 작업 ${n0(st.queue.daily)}건`}
            {lastMs && ` · 마지막 확인 ${relTime(lastMs)}`}
          </span>
        )}
        {st.keys.dart && (
          <div className="flex min-w-[260px] flex-1 items-center gap-3">
            <span className="whitespace-nowrap text-meta text-ink-2">
              과거 {bf.years}년 {bf.done ? '모두 수집' : `채우는 중 ${bf.pct}%`}
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-paper" role="progressbar" aria-valuenow={bf.pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-harbor" style={{ width: `${bf.pct}%` }} />
            </div>
            <span className="whitespace-nowrap text-meta tabular-nums text-ink-3">{bf.done ? bf.start : bf.started ? `${bf.reached}까지` : '곧 시작'}</span>
          </div>
        )}
        <div className="ml-auto flex gap-2">
          <button className="btn-quiet btn-sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? '기록 닫기' : '기록 보기'}
          </button>
          <button className="btn-quiet btn-sm" onClick={runDiag}>
            연결 점검
          </button>
          <button className="btn-primary btn-sm" disabled={busy || noKeys} onClick={runNow}>
            {busy ? '업데이트 중…' : '지금 업데이트'}
          </button>
        </div>
      </div>

      {(stale || errRecent) && !open && (
        <p className="border-t border-rule px-4 py-2 text-meta text-up">
          {stale ? '15분 넘게 자동 업데이트가 진행되지 않았습니다. Cloudflare의 Worker 설정에서 Cron 트리거가 등록됐는지 확인하세요. ' : ''}
          {errRecent ? `최근 오류: ${st.lastError.slice(25)}` : ''}
        </p>
      )}

      {open && (
        <div className="grid gap-4 border-t border-rule px-4 py-3 md:grid-cols-[1fr_260px]">
          <ul className="max-h-48 space-y-0.5 overflow-y-auto text-meta">
            {st.logs.length === 0 && <li className="text-ink-3">아직 기록이 없습니다.</li>}
            {st.logs.map((l, i) => (
              <li key={i} className={`flex gap-3 ${l.level === 'error' ? 'text-up' : l.level === 'warn' ? 'text-ink' : 'text-ink-2'}`}>
                <span className="shrink-0 tabular-nums text-ink-3">{mmddhhmm(Date.parse(l.at))}</span>
                <span className="min-w-0 break-words">{l.msg}</span>
              </li>
            ))}
          </ul>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-meta">
            <dt className="text-ink-3">모은 공시</dt>
            <dd className="tabular-nums">{n0(st.db.issues)}건{st.db.oldest ? ` (${st.db.oldest}부터)` : ''}</dd>
            <dt className="text-ink-3">잔액 남은 사채</dt>
            <dd className="tabular-nums">{n0(st.db.open)}건</dd>
            <dt className="text-ink-3">대기 작업</dt>
            <dd className="tabular-nums">
              오늘분 {n0(st.queue.daily)} · 과거분 {n0(st.queue.backfill)}
            </dd>
            <dt className="text-ink-3">오늘 DART 호출</dt>
            <dd className="tabular-nums">
              {n0(st.usage.dart)} / {n0(st.usage.dartLimit)}
            </dd>
            <dt className="text-ink-3">오늘 SEIBRO 호출</dt>
            <dd className="tabular-nums">{n0(st.usage.seibro)}</dd>
          </dl>
        </div>
      )}

      <Modal
        open={!!diag}
        title="연결 점검"
        onClose={() => setDiag(null)}
        footer={
          <>
            <button className="btn-quiet" onClick={runDiag} disabled={diag?.loading}>
              다시 점검
            </button>
            <button className="btn-primary" onClick={() => setDiag(null)}>
              닫기
            </button>
          </>
        }
      >
        {diag?.loading && <p className="text-body text-ink-2">각 기관 서버에 요청을 보내는 중입니다. 최대 25초 걸릴 수 있습니다.</p>}
        {diag?.error && <p className="text-body text-up">{diag.error}</p>}
        {diag?.results && (
          <>
            <table className="w-full text-body">
              <tbody>
                {diag.results.map((r) => (
                  <tr key={r.name} className="border-b border-rule last:border-0">
                    <td className="py-1.5 pr-3 font-medium">{r.name}</td>
                    <td className={`py-1.5 pr-3 ${r.ok ? 'text-harbor' : 'text-up'}`}>{r.ok ? '정상' : '실패'}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums text-ink-3">{r.ms != null ? `${(r.ms / 1000).toFixed(1)}초` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="mt-3 space-y-1 text-meta text-ink-2">
              {diag.results
                .filter((r) => !/^정상/.test(r.msg) || !r.ok)
                .map((r) => (
                  <li key={r.name}>
                    {r.name}: {r.msg}
                  </li>
                ))}
            </ul>
            {diag.colo && <p className="mt-2 text-meta text-ink-3">요청을 보낸 Cloudflare 위치: {diag.colo}</p>}
          </>
        )}
      </Modal>
    </div>
  );
}
