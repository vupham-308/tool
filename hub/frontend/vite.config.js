import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { localSpeech } from './tools/vocabulary/localSpeech.js';
import { localAlpha } from './tools/vocabulary/localAlpha.js';

// The whole toolbox UI: one build, several static pages. nginx serves the files; every API call goes through the gateway.
//   /                home page              index.html                src/home/
//   /admin/          admin page             admin/index.html          src/admin/
//   /account/        my account             account/index.html        src/account/
//   /study-quiz/     Study quiz             study-quiz/index.html     src/study-quiz/     API: /study-quiz/api/**
//   /file-transfer/  File transfer          file-transfer/index.html  src/file-transfer/  API: /file-transfer/api/**, /file-transfer/ws
//   /pdf-tools/      PDF tools              pdf-tools/index.html      src/pdf-tools/      API: /pdf-tools/api/v1/** (Stirling-PDF)
//   /dev-tools/      Dev tool               dev-tools/index.html      src/dev-tools/      API: /file-transfer/api/files (My console: .txt in "File của tôi")
//   /qr/             QR generator           qr/index.html             src/qr/             (no API: all in the browser)
//   /japanese/       Tiếng Nhật (Nghe hiểu) japanese/index.html       src/japanese/       API: /japanese/api/** (progress, R2 links); dev lessons: japanese/data/
// Shared: src/shared/ (top bar, colors, illustrations, sign-in).
//
// Local run (npm run dev, http://localhost:5170): API calls are proxied straight to each backend on its default port.
// GATEWAY_URL=http://127.0.0.1:8000 npm run dev  -> API calls go through the gateway like on the VPS.
const PAGES = ['admin', 'account', 'study-quiz', 'file-transfer', 'pdf-tools', 'dev-tools', 'qr', 'japanese'];
const page = (p) => fileURLToPath(new URL(p, import.meta.url));

const gateway = process.env.GATEWAY_URL;
const strip = (prefix) => (p) => p.slice(prefix.length);
const api = gateway
  ? {
      '/study-quiz/api': gateway,
      '/file-transfer/api': gateway,
      '/file-transfer/ws': { target: gateway, ws: true },
      '/pdf-tools/api': gateway,
      '/japanese/api': gateway,
      '/user-service': gateway,
    }
  : {
      '/study-quiz/api': { target: 'http://localhost:8010', rewrite: strip('/study-quiz') },
      '/file-transfer/api': { target: 'http://localhost:8030', rewrite: strip('/file-transfer') },
      '/file-transfer/ws': { target: 'ws://localhost:8030', ws: true, rewrite: strip('/file-transfer') },
      // Stirling-PDF in Docker (stirling-pdf/docker-compose.yml) or through an SSH tunnel to the VPS
      '/pdf-tools/api': { target: 'http://localhost:8050', rewrite: strip('/pdf-tools') },
      '/user-service': { target: 'http://localhost:8002', rewrite: strip('/user-service') },
      '/japanese/api': { target: 'http://localhost:8020', rewrite: strip('/japanese') },
    };

export default defineConfig({
  plugins: [react(), localSpeech(process.env.KAI_ASR_DIRECTORY), localAlpha()],
  // Relative paths: works at the domain root and under a sub-path
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // pdf.js 4 uses top-level await
    target: 'es2022',
    // Study quiz's nested CSS (.fc { ... }) is flattened for older browsers
    cssTarget: ['chrome100', 'edge100', 'firefox100', 'safari15'],
    rollupOptions: {
      input: Object.fromEntries([['home', page('./index.html')], ...PAGES.map((p) => [p, page(`./${p}/index.html`)])]),
    },
  },
  optimizeDeps: { esbuildOptions: { target: 'es2022' } },
  server: {
    port: 5170,
    // host: true  -> expose to phones on the same LAN to test File transfer (WebCrypto needs https or localhost)
    proxy: api,
  },
});
