// Cloudflare Workers 배포용 입구 (Pages로 배포할 때는 functions/ 폴더가 대신 쓰인다)
//  - /api/* 는 server/router.js 가 처리
//  - 나머지는 빌드된 화면(dist/)을 그대로 돌려준다
import { handle } from './router.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handle(request, env);
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not found', { status: 404 });
  },
};
