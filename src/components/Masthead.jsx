import { useEffect, useRef, useState } from 'react';
import { longDate, weekOfMonth, todayIso, eok } from '../lib/format.js';

/**
 * 왼쪽 위 "BNK투자증권"에 마우스를 올리면 탭 목록이 열린다(터치·키보드는 눌러서 열기).
 * 각 탭 옆에 지금 상태 한 줄을 보여 준다.
 */
export default function Masthead({ tabs, current, onSelect, status = {}, session, user, onUser, onLogout }) {
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const pointer = useRef('keyboard'); // 마우스는 올리면 열림, 터치·키보드는 눌러서 열고 닫기
  const wrap = useRef(null);
  const tab = tabs.find((t) => t.key === current) || tabs[0];
  const { month, week } = weekOfMonth();

  const show = () => {
    clearTimeout(timer.current);
    setOpen(true);
  };
  const hide = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(false), 160);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const i = Number(e.key) - 1;
      if (i >= 0 && i < tabs.length) {
        onSelect(tabs[i].key);
        setOpen(false);
      }
    };
    const onDoc = (e) => !wrap.current?.contains(e.target) && setOpen(false);
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDoc);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDoc);
    };
  }, [tabs, onSelect]);

  const keys = session?.keys || {};

  return (
    <header className="sticky top-0 z-40 border-b border-rule bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1480px] items-center gap-4 px-4 sm:px-6">
        <div
          ref={wrap}
          className="relative"
          onPointerEnter={(e) => e.pointerType === 'mouse' && show()}
          onPointerLeave={(e) => e.pointerType === 'mouse' && hide()}
        >
          <button
            className="group flex items-baseline gap-2.5 rounded-md py-1 pr-2"
            aria-haspopup="menu"
            aria-expanded={open}
            onPointerDown={(e) => (pointer.current = e.pointerType)}
            onClick={() => (pointer.current === 'mouse' ? setOpen(true) : setOpen((o) => !o))}
            onKeyDown={() => (pointer.current = 'keyboard')}
          >
            <span className="text-[19px] font-bold tracking-[-0.01em] text-brand">BNK투자증권</span>
            <span className="text-[19px] font-light text-rule-strong">/</span>
            <span className="text-[17px] font-semibold text-ink">{tab.name}</span>
            <svg width="12" height="12" viewBox="0 0 12 12" className={`self-center text-ink-3 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true">
              <path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" />
            </svg>
          </button>

          {open && (
            <div role="menu" className="absolute left-0 top-full mt-2 w-[min(92vw,600px)] overflow-hidden rounded-xl border border-rule bg-white shadow-float">
              <div className="flex items-baseline justify-between border-b border-rule px-6 pb-3 pt-4">
                <span className="text-meta text-ink-3">ECM Desk</span>
                <span className="hidden text-meta text-ink-3 sm:inline">숫자 키로 바로 이동</span>
              </div>
              <ul>
                {tabs.map((t, i) => {
                  const on = t.key === current;
                  return (
                    <li key={t.key}>
                      <button
                        role="menuitem"
                        onClick={() => {
                          onSelect(t.key);
                          setOpen(false);
                        }}
                        className={`group relative flex w-full items-center gap-5 border-b border-rule/70 px-6 py-4 text-left transition-colors last:border-b-0 hover:bg-paper ${
                          on ? 'bg-paper' : ''
                        }`}
                      >
                        <span className={`absolute left-0 top-3 bottom-3 w-[3px] rounded-r ${on ? 'bg-harbor' : 'bg-transparent group-hover:bg-rule-strong'}`} />
                        <span className="min-w-0 flex-1">
                          <span className={`block text-menu font-semibold tracking-[-0.015em] ${on ? 'text-harbor-ink' : 'text-ink'}`}>{t.name}</span>
                          <span className="mt-1 block truncate text-meta text-ink-2">{status[t.key] || t.desc}</span>
                        </span>
                        <kbd className="flex h-6 w-6 items-center justify-center rounded border border-rule-strong text-meta text-ink-3">{i + 1}</kbd>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule bg-paper px-6 py-2.5 text-meta text-ink-2">
                <span>데이터 연결</span>
                <KeyDot on={keys.dart} label="DART" />
                <KeyDot on={keys.krx} label="KRX" />
                <KeyDot on={keys.seibro} label="SEIBRO" />
              </div>
            </div>
          )}
        </div>

        <div className="ml-auto flex items-center gap-3 text-meta text-ink-2 sm:gap-5">
          <span className="hidden md:inline">{longDate(session?.today || todayIso())}</span>
          <span className="hidden rounded border border-rule px-1.5 py-0.5 md:inline">
            {month}월 {week}주차
          </span>
          <button className="rounded-md px-2 py-1 text-ink hover:bg-paper" onClick={onUser} title="작성자 이름 바꾸기">
            {user || '이름 입력'}
          </button>
          {session?.passwordRequired && (
            <button className="text-ink-3 hover:text-ink" onClick={onLogout}>
              로그아웃
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

function KeyDot({ on, label }) {
  return (
    <span className="inline-flex items-center gap-1.5" title={on ? `${label} 인증키 등록됨` : `${label} 인증키 미등록`}>
      <span className={`h-2 w-2 rounded-full ${on ? 'bg-[#1F9D55] ring-2 ring-[#1F9D55]/20' : 'border border-ink-3 bg-white'}`} />
      <span className={on ? 'text-ink' : 'text-ink-3 line-through decoration-ink-3/60'}>{label}</span>
    </span>
  );
}

/** 탭 목록에 보일 상태 한 줄 */
export function statusLines(summary, markets) {
  const out = {};
  const kospi = markets?.kr?.find((x) => x.name === '코스피');
  const spx = markets?.us?.find((x) => x.name === 'S&P 500');
  const parts = [];
  if (kospi?.close) parts.push(`코스피 ${kospi.close.toLocaleString('ko-KR', { maximumFractionDigits: 2 })} (${kospi.rate > 0 ? '+' : ''}${kospi.rate?.toFixed(2)}%)`);
  if (spx?.close) parts.push(`S&P 500 ${spx.rate > 0 ? '+' : ''}${spx.rate?.toFixed(2)}%`);
  if (parts.length) out.news = parts.join('   ');
  if (summary) {
    out.work = `진행 중 딜 ${summary.activeDeals}건, Drop ${summary.droppedDeals}건`;
    out.issuance = `최근 7일 신규 공시 ${summary.issuesLast7d}건`;
    out.direct = `보유 ${summary.holdings}건${summary.holdingsAmount ? `, 잔액 ${eok(summary.holdingsAmount)}억원` : ''}`;
  }
  return out;
}
