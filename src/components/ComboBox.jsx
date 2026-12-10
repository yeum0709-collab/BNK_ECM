import { useEffect, useId, useMemo, useRef, useState } from 'react';

/**
 * 고르거나 새로 입력하는 선택창.
 * 목록에 없는 값을 입력하면 "새로 추가" 항목이 나타나고, 저장하면 서버 목록에 쌓여 다음부터 모두가 고를 수 있다.
 * multi=true 이면 쉼표로 구분된 여러 값(공동 주관사 등)을 다룬다.
 */
export default function ComboBox({ value, onChange, options = [], placeholder = '선택 또는 입력', multi = false, autoFocus, compact, onCommit, onDone }) {
  const values = multi ? splitMulti(value) : [];
  const [text, setText] = useState(multi ? '' : value || '');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const boxRef = useRef(null);
  const inputRef = useRef(null);
  const listId = useId();

  useEffect(() => {
    if (!multi) setText(value || '');
  }, [value, multi]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => !boxRef.current?.contains(e.target) && close();
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  });

  const q = text.trim();
  const filtered = useMemo(() => {
    const base = options.filter((o) => !values.includes(o));
    if (!q) return base.slice(0, 80);
    const low = q.toLowerCase();
    return base.filter((o) => o.toLowerCase().includes(low)).slice(0, 80);
  }, [options, q, values.join('|')]);
  const exact = options.some((o) => o === q);
  // 일치하는 기존 항목을 먼저, '새로 추가'는 맨 아래
  const items = [...filtered.map((v) => ({ kind: 'opt', v })), ...(q && !exact && !values.includes(q) ? [{ kind: 'new', v: q }] : [])];

  function close() {
    setOpen(false);
    if (!multi && text !== (value || '')) {
      onChange(text.trim());
      onCommit?.(text.trim());
    }
    onDone?.();
  }

  function pick(v) {
    if (multi) {
      const next = [...values, v].join(', ');
      onChange(next);
      setText('');
      inputRef.current?.focus();
    } else {
      setText(v);
      onChange(v);
      setOpen(false);
      onCommit?.(v);
    }
  }

  function remove(v) {
    onChange(values.filter((x) => x !== v).join(', '));
  }

  return (
    <div ref={boxRef} className="relative">
      <div
        className={`flex min-h-9 flex-wrap items-center gap-1 rounded-md border bg-white ${compact ? 'min-h-7 px-1' : 'px-1.5'} ${
          open ? 'border-harbor ring-2 ring-harbor/15' : 'border-rule-strong'
        }`}
        onClick={() => inputRef.current?.focus()}
      >
        {multi &&
          values.map((v) => (
            <span key={v} className="inline-flex items-center gap-1 rounded bg-harbor-soft px-1.5 py-0.5 text-meta text-harbor-ink">
              {v}
              <button className="text-harbor/70 hover:text-harbor" aria-label={`${v} 빼기`} onClick={(e) => (e.stopPropagation(), remove(v))}>
                ×
              </button>
            </span>
          ))}
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          autoFocus={autoFocus}
          className={`min-w-[4rem] flex-1 bg-transparent px-1 outline-none placeholder:text-ink-3 ${compact ? 'h-7 text-cell' : 'h-8 text-body'}`}
          placeholder={multi && values.length ? '' : placeholder}
          value={text}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setHi(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setHi((h) => Math.min(h + 1, items.length - 1)), e.preventDefault();
            else if (e.key === 'ArrowUp') setHi((h) => Math.max(h - 1, 0)), e.preventDefault();
            else if (e.key === 'Enter') {
              e.preventDefault();
              if (items[hi]) pick(items[hi].v);
              else if (!multi) close();
            } else if (e.key === 'Escape') (setOpen(false), onDone?.());
            else if (e.key === 'Backspace' && multi && !text && values.length) remove(values[values.length - 1]);
            else if (e.key === 'Tab') close();
          }}
        />
      </div>
      {open && items.length > 0 && (
        <ul id={listId} role="listbox" className="absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-md border border-rule-strong bg-white py-1 shadow-float">
          {items.map((it, i) => (
            <li
              key={it.kind + it.v}
              role="option"
              aria-selected={i === hi}
              onMouseDown={(e) => (e.preventDefault(), pick(it.v))}
              onMouseEnter={() => setHi(i)}
              className={`cursor-pointer px-3 py-1.5 text-body ${i === hi ? 'bg-harbor-soft' : ''}`}
            >
              {it.kind === 'new' ? (
                <span>
                  <span className="font-medium text-harbor">‘{it.v}’</span> 새로 추가
                </span>
              ) : (
                it.v
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function splitMulti(v) {
  return String(v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
