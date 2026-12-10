// Cloudflare Workers 배포용 입구 (Pages로 배포할 때는 functions/ 폴더가 대신 쓰인다)
//  - /api/* 는 server/router.js 가 처리
//  - 나머지는 빌드된 화면(dist/)을 그대로 돌려준다
//  - scheduled: wrangler.jsonc 의 Cron(1분마다)이 부르는 자동 수집(server/sync.js)
import { handle } from './router.js';
import { ensureSchema } from './db.js';
import { runSync } from './sync.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handle(request, env);
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not found', { status: 404 });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        await ensureSchema(env);
        await runSync(env);
      })().catch((e) => console.error('자동 수집 오류', e)),
    );
  },
};
