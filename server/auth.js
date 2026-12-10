// 접속 보호
//  1) 권장: Cloudflare Zero Trust Access로 회사 이메일만 접속 허용(코드 변경 없음)
//  2) 간단: 환경변수 SITE_PASSWORD 를 설정하면 팀 공용 비밀번호로 로그인
//  둘 다 설정하지 않으면 주소를 아는 누구나 접속할 수 있다.
// ──────────────────────────────────────────────

const COOKIE = 'ecm_session';
const MAX_AGE = 60 * 60 * 24 * 30; // 30일

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function readCookie(request, name) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

export const passwordRequired = (env) => Boolean(env.SITE_PASSWORD);

export async function isAuthed(request, env) {
  if (!env.SITE_PASSWORD) return true;
  const token = readCookie(request, COOKIE);
  if (!token) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  return sig === (await hmac(env.SITE_PASSWORD, exp));
}

export async function loginCookie(env, password) {
  if (!env.SITE_PASSWORD) return null;
  const a = await hmac('cmp', String(password || ''));
  const b = await hmac('cmp', env.SITE_PASSWORD);
  if (a !== b) return null;
  const exp = String(Math.floor(Date.now() / 1000) + MAX_AGE);
  const sig = await hmac(env.SITE_PASSWORD, exp);
  return `${COOKIE}=${exp}.${sig}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
}

export const logoutCookie = () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
