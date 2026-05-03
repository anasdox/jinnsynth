import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Vite serves the Svelte app on :5173 and proxies /api/* to the Express
// proxy on :3001 — that proxy is the only place the OpenAI key lives.
export default defineConfig({
  plugins: [svelte()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
});
