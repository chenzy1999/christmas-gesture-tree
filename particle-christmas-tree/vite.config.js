import { defineConfig } from 'vite';

// 纯前端静态项目。public/ 下的 mediapipe wasm 与 hand_landmarker.task 是本地离线资源，
// 不参与打包，直接以 /mediapipe/... 与 /models/... 绝对路径提供。
export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5174 },
  build: {
    target: 'es2022', outDir: 'dist', assetsInlineLimit: 0,
    chunkSizeWarningLimit: 600,   // three 本体约 520kB，拆包后无需再提示
    rollupOptions: { output: { manualChunks: { three: ['three'] } } },
  },
  worker: { format: 'es' },
});
