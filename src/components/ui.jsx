import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

// ── 알림(토스트) ─────────────────────────────
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, kind = 'ok') => {
    const id = Math.random().toString(36).slice(2);
    setItems((x) => [...x, { id, text, kind }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), kind === 'error' ? 6000 : 2600);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-5 left-1/2 z-[80] flex -translate-x-1/2 flex-col items-center gap-2" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-md px-4 py-2.5 text-body shadow-float ${t.kind === 'error' ? 'bg-up text-white' : 'bg-ink text-white'}`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ── 오른쪽 패널(입력 폼) ─────────────────────
export function Drawer({ open, title, onClose, children, footer, width = 560 }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const t = setTimeout(() => ref.current?.querySelector('input,textarea,select')?.focus(), 60);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearTimeout(t);
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={title}>
      <button className="absolute inset-0 cursor-default bg-ink/25" aria-label="닫기" onClick={onClose} />
      <div ref={ref} className="relative flex h-full w-full flex-col bg-paper shadow-float" style={{ maxWidth: width }}>
        <div className="flex items-center justify-between border-b border-rule bg-white px-5 py-3.5">
          <h2 className="text-h3 font-semibold">{title}</h2>
          <button className="btn-ghost btn-sm" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex items-center gap-2 border-t border-rule bg-white px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

// ── 가운데 작은 창 ──────────────────────────
export function Modal({ open, title, onClose, children, footer }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <button className="absolute inset-0 cursor-default bg-ink/30" aria-label="닫기" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-lg bg-white shadow-float">
        <div className="border-b border-rule px-5 py-3.5 text-h3 font-semibold">{title}</div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-rule px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

// ── 입력 칸 묶음 ────────────────────────────
export function Field({ label, hint, children, wide }) {
  return (
    <label className={`flex flex-col gap-1 ${wide ? 'col-span-2' : ''}`}>
      <span className="text-meta font-medium text-ink-2">{label}</span>
      {children}
      {hint && <span className="text-meta text-ink-3">{hint}</span>}
    </label>
  );
}

// ── 세그먼트 버튼 ───────────────────────────
export function Segmented({ value, onChange, options, size = 'md' }) {
  return (
    <div className="inline-flex rounded-md border border-rule-strong bg-white p-0.5" role="tablist">
      {options.map((o) => {
        const v = typeof o === 'string' ? o : o.value;
        const label = typeof o === 'string' ? o : o.label;
        const on = v === value;
        return (
          <button
            key={v}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(v)}
            className={`rounded px-3 ${size === 'sm' ? 'h-7 text-meta' : 'h-8 text-body'} font-medium transition-colors ${
              on ? 'bg-ink text-white' : 'text-ink-2 hover:text-ink'
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

// ── 선택 칩(다중) ───────────────────────────
export function ChipToggle({ options, value, onChange }) {
  const set = new Set(value);
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = set.has(o);
        return (
          <button
            key={o}
            aria-pressed={on}
            onClick={() => {
              const next = new Set(set);
              on ? next.delete(o) : next.add(o);
              onChange([...next]);
            }}
            className={`h-7 rounded-full border px-3 text-meta font-medium transition-colors ${
              on ? 'border-ink bg-ink text-white' : 'border-rule-strong bg-white text-ink-2 hover:border-ink-3'
            }`}
          >
            {o}
          </button>
        );
      })}
    </div>
  );
}

// ── O / X 표시 ──────────────────────────────
export function OX({ value, onChange, readOnly, title }) {
  const next = value === 'O' ? 'X' : value === 'X' ? '' : 'O';
  const mark =
    value === 'O' ? (
      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] border-harbor text-[11px] font-bold text-harbor">O</span>
    ) : value === 'X' ? (
      <span className="inline-flex h-5 w-5 items-center justify-center text-[12px] font-semibold text-ink-3">X</span>
    ) : (
      <span className="inline-flex h-5 w-5 items-center justify-center text-ink-3">·</span>
    );
  if (readOnly) return <span title={title}>{mark}</span>;
  return (
    <button
      className="rounded p-0.5 hover:bg-harbor-soft"
      title={`${title || ''} 클릭하면 ${next || '빈칸'}(으)로 바뀝니다`}
      aria-label={`${title || ''} ${value || '미입력'}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange(next);
      }}
    >
      {mark}
    </button>
  );
}

export function Empty({ title, children, action }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-rule-strong bg-white/60 px-6 py-8">
      <p className="text-h3 font-semibold text-ink">{title}</p>
      {children && <div className="max-w-xl text-body text-ink-2">{children}</div>}
      {action}
    </div>
  );
}

export function Spinner({ label = '불러오는 중' }) {
  return (
    <span className="inline-flex items-center gap-2 text-meta text-ink-3">
      <span className="h-3 w-3 animate-spin rounded-full border-2 border-rule-strong border-t-harbor" />
      {label}
    </span>
  );
}

export function Notice({ tone = 'info', children }) {
  const cls = tone === 'warn' ? 'border-caution/40 bg-[#FFF8EC] text-[#6B4300]' : tone === 'error' ? 'border-up/30 bg-[#FDF2F3] text-up' : 'border-harbor/25 bg-harbor-soft text-harbor-ink';
  return <div className={`rounded-md border px-3 py-2 text-meta ${cls}`}>{children}</div>;
}

/** 확인 창(삭제·Drop 등) */
export function useConfirm() {
  const [state, setState] = useState(null);
  const ask = (opts) => new Promise((resolve) => setState({ ...opts, resolve }));
  const close = (v) => {
    state?.resolve(v);
    setState(null);
  };
  const [text, setText] = useState('');
  const node = (
    <Modal
      open={!!state}
      title={state?.title}
      onClose={() => close(null)}
      footer={
        <>
          <button className="btn-quiet" onClick={() => close(null)}>
            취소
          </button>
          <button
            className={state?.danger ? 'btn-danger' : 'btn-primary'}
            onClick={() => {
              close(state?.input ? text : true);
              setText('');
            }}
          >
            {state?.ok || '확인'}
          </button>
        </>
      }
    >
      {state?.body && <p className="text-body text-ink-2">{state.body}</p>}
      {state?.input && (
        <textarea className="field mt-3" rows={3} placeholder={state.input} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      )}
    </Modal>
  );
  return [ask, node];
}
