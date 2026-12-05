import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  server: { proxy: { '/api': 'http://127.0.0.1:4180' } },
  build: {
    rollupOptions: {
      input: {
        lab: fileURLToPath(new URL('./index.html', import.meta.url)),
        sandbox: fileURLToPath(new URL('./sandbox/index.html', import.meta.url)),
      },
    },
  },
});
