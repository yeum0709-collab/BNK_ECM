import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const DEMO = process.env.VITE_DEMO === '1';
const FONT_CDN = 'https://cdn.jsdelivr.net/npm/@fontsource/ibm-plex-sans-kr@5.3.1';

// 미리보기 빌드: 글꼴 파일 수백 개를 싣지 않고 CDN에서 받으며, 스크립트를 한 파일로 묶는다
const demoPlugin = {
  name: 'ecm-demo',
  transformIndexHtml: () =>
    [400, 500, 600, 700].map((w) => ({ tag: 'link', attrs: { rel: 'stylesheet', href: `${FONT_CDN}/${w}.css` }, injectTo: 'head' })),
};

export default defineConfig({
  plugins: [react(), ...(DEMO ? [demoPlugin] : [])],
  resolve: DEMO
    ? { alias: [{ find: /^@fontsource\/ibm-plex-sans-kr\/.*\.css$/, replacement: fileURLToPath(new URL('./src/empty.css', import.meta.url)) }] }
    : {},
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: DEMO ? { output: { inlineDynamicImports: true } } : {},
  },
  server: { proxy: { '/api': 'http://localhost:8788' } },
});
