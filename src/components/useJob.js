import { useEffect, useRef, useState } from 'react';
import { api, store } from '../lib/api.js';

/**
 * 서버 수집 작업을 끝날 때까지 반복 호출한다.
 * 창을 닫았다가 다시 열어도 진행 중이던 작업을 이어갈 수 있도록 작업 번호를 기억한다.
 */
export function useJob(storageKey, onFinish) {
  const [job, setJob] = useState(null);
  const [error, setError] = useState(null);
  const [running, setRunning] = useState(false);
  const stop = useRef(false);

  useEffect(() => {
    const id = store.get(storageKey);
    if (!id) return;
    api(`/jobs/${id}`)
      .then((j) => (j.state === 'running' ? setJob({ ...j, paused: true }) : store.remove(storageKey)))
      .catch(() => store.remove(storageKey));
  }, [storageKey]);

  async function loop(j) {
    setRunning(true);
    setError(null);
    stop.current = false;
    try {
      while (j.state !== 'done' && !stop.current) {
        j = await api(`/jobs/${j.id}/step`, { method: 'POST' });
        setJob(j);
      }
      if (j.state === 'done') {
        store.remove(storageKey);
        await onFinish?.(j);
      } else setJob({ ...j, paused: true });
    } catch (e) {
      setError(e.message);
      setJob((x) => (x ? { ...x, paused: true } : x));
    } finally {
      setRunning(false);
    }
  }

  async function start(kind, params) {
    setError(null);
    try {
      const j = await api('/jobs', { method: 'POST', body: { kind, params } });
      store.set(storageKey, j.id);
      setJob(j);
      await loop(j);
    } catch (e) {
      setError(e.message);
    }
  }

  return {
    job,
    error,
    running,
    start,
    resume: () => job && loop(job),
    pause: () => (stop.current = true),
    clear: () => {
      stop.current = true;
      store.remove(storageKey);
      setJob(null);
      setError(null);
    },
  };
}
