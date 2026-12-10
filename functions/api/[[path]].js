// 모든 /api/* 요청을 server/router.js 로 넘긴다. (Cloudflare Pages Functions)
import { handle } from '../../server/router.js';

export const onRequest = (context) => handle(context.request, context.env);
