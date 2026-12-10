import { useCallback, useEffect, useState } from 'react';
import { TABS } from './tabs.js';
import Masthead, { statusLines } from './components/Masthead.jsx';
import { Modal, Notice, Spinner, useToast } from './components/ui.jsx';
import { api, getUserName, setUserName, isDemo } from './lib/api.js';

const tabFromHash = () => {
  const k = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  return TABS.some((t) => t.key === k) ? k : TABS[0].key; // 처음 들어오면 첫 번째 탭(News)
};

export default function App() {
  const [tab, setTab] = useState(tabFromHash);
  const [session, setSession] = useState(null);
  const [sessionError, setSessionError] = useState(null);
  const [user, setUser] = useState(getUserName());
  const [askName, setAskName] = useState(false);
  const [summary, setSummary] = useState(null);
  const [markets, setMarkets] = useState(null);
  const toast = useToast();

  const loadSession = useCallback(async () => {
    try {
      setSession(await api('/session'));
      setSessionError(null);
    } catch (e) {
      setSessionError(e.message);
    }
  }, []);

  useEffect(() => {
    loadSession();
    const onUnauthorized = () => setSession((s) => (s ? { ...s, ok: false } : s));
    window.addEventListener('ecm:unauthorized', onUnauthorized);
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('ecm:unauthorized', onUnauthorized);
      window.removeEventListener('hashchange', onHash);
    };
  }, [loadSession]);

  const refreshSummary = useCallback(() => {
    api('/summary').then(setSummary).catch(() => {});
  }, []);

  useEffect(() => {
    if (session?.ok) {
      refreshSummary();
      if (!getUserName()) setAskName(true);
    }
  }, [session?.ok, refreshSummary]);

  const select = (key) => {
    window.location.hash = `/${key}`;
    setTab(key);
    window.scrollTo({ top: 0 });
  };

  if (sessionError)
    return (
      <Centered>
        <Notice tone="error">서버에 연결하지 못했습니다: {sessionError}</Notice>
        <p className="mt-3 text-meta text-ink-2">Cloudflare Pages 배포와 D1 연결(변수 이름 DB)을 확인한 뒤 새로고침하세요.</p>
      </Centered>
    );
  if (!session)
    return (
      <Centered>
        <Spinner />
      </Centered>
    );
  if (!session.ok) return <Login onDone={loadSession} />;

  const Current = TABS.find((t) => t.key === tab).Component;

  return (
    <div className="min-h-screen">
      {/* 가운데 워터마크: public/logo.png 를 올리면 표시됨 */}
      <img src="/logo.png" alt="" aria-hidden="true" onError={(e) => (e.currentTarget.style.display = 'none')}
        className="pointer-events-none fixed left-1/2 top-1/2 z-0 w-[min(60vw,640px)] -translate-x-1/2 -translate-y-1/2 select-none opacity-[0.06]" />
      <Masthead
        tabs={TABS}
        current={tab}
        onSelect={select}
        status={statusLines(summary, markets)}
        session={session}
        user={user}
        onUser={() => setAskName(true)}
        onLogout={async () => {
          await api('/logout', { method: 'POST' });
          loadSession();
        }}
      />
      {isDemo && (
        <div className="border-b border-caution/30 bg-[#FFF8EC] px-6 py-1.5 text-center text-meta text-[#6B4300]">
          미리보기 화면입니다. 예시 데이터로 동작하며 입력 내용은 이 브라우저에만 남습니다.
        </div>
      )}
      <main className="relative z-[1] mx-auto max-w-[1480px] px-4 pb-24 pt-6 sm:px-6">
        <Current session={session} onChanged={refreshSummary} onMarkets={setMarkets} toast={toast} />
      </main>
      <NameDialog
        open={askName}
        initial={user}
        onClose={() => setAskName(false)}
        onSave={(n) => {
          setUserName(n);
          setUser(n);
          setAskName(false);
        }}
      />
    </div>
  );
}

function Centered({ children }) {
  return <div className="flex min-h-screen flex-col items-center justify-center px-6">{children}</div>;
}

function Login({ onDone }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Centered>
      <form
        className="w-full max-w-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr('');
          try {
            await api('/login', { method: 'POST', body: { password: pw } });
            onDone();
          } catch (e2) {
            setErr(e2.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="text-[22px] font-bold text-brand">BNK투자증권</p>
        <p className="mb-6 mt-1 text-body text-ink-2">ECM팀 업무 사이트입니다. 팀 비밀번호를 입력하세요.</p>
        <input className="field" type="password" autoFocus placeholder="비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <p className="mt-2 text-meta text-up">{err}</p>}
        <button className="btn-primary mt-4 w-full" disabled={busy || !pw}>
          들어가기
        </button>
      </form>
    </Centered>
  );
}

function NameDialog({ open, initial, onClose, onSave }) {
  const [name, setName] = useState(initial || '');
  useEffect(() => setName(initial || ''), [initial, open]);
  return (
    <Modal
      open={open}
      title="작성자 이름"
      onClose={onClose}
      footer={
        <>
          <button className="btn-quiet" onClick={onClose}>
            나중에
          </button>
          <button className="btn-primary" disabled={!name.trim()} onClick={() => onSave(name.trim())}>
            저장
          </button>
        </>
      }
    >
      <p className="mb-3 text-body text-ink-2">딜과 발행 현황을 고치면 이 이름이 수정자로 남습니다. 이 브라우저에 저장됩니다.</p>
      <input
        className="field"
        autoFocus
        placeholder="예: 염은서"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && name.trim() && onSave(name.trim())}
      />
    </Modal>
  );
}
