// 서버 호출 — 모든 요청에 화면에서 입력한 작성자 이름을 함께 보낸다.
// VITE_DEMO=1 로 빌드하면 서버 없이 브라우저 안의 예시 데이터로 동작한다(미리보기용).

const DEMO = import.meta.env.VITE_DEMO === '1';
let demo = null;

export const isDemo = DEMO;

// 브라우저 저장소(사용 불가 환경에서는 메모리로 대체)
const mem = {};
export const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return mem[k] ?? null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      mem[k] = v;
    }
  },
  remove(k) {
    try {
      localStorage.removeItem(k);
    } catch {
      delete mem[k];
    }
  },
};

export const getUserName = () => store.get('ecm.user') || (DEMO ? '미리보기' : '');
export const setUserName = (name) => store.set('ecm.user', name);

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body, query } = {}) {
  let url = `/api${path}`;
  if (query) {
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    if ([...qs].length) url += `?${qs}`;
  }
  if (DEMO) {
    demo ||= await import('./demo.js');
    return demo.handle(method, url, body);
  }
  const res = await fetch(url, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      'x-user-name': encodeURIComponent(getUserName() || ''),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* 본문 없음 */
  }
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new CustomEvent('ecm:unauthorized'));
    throw new ApiError(res.status, data?.error || `요청 실패 (${res.status})`);
  }
  return data;
}
