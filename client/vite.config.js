import { defineConfig } from 'vite';

const proxy = { '/api': process.env.API_TARGET ?? 'http://127.0.0.1:3000' };

export default defineConfig({
  server: { host: '127.0.0.1', port: 5174, strictPort: true, proxy },
  preview: { host: '127.0.0.1', proxy },
  esbuild: { jsx: 'automatic' },
});
