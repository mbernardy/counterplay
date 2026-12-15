import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('../../', import.meta.url)), 'RUNNER_PORT');
  return {
  server: { proxy: { '/api': `http://127.0.0.1:${process.env.RUNNER_PORT || env.RUNNER_PORT || 4180}` } },
  build: {
    rollupOptions: {
      input: {
        lab: fileURLToPath(new URL('./index.html', import.meta.url)),
        sandbox: fileURLToPath(new URL('./sandbox/index.html', import.meta.url)),
        play: fileURLToPath(new URL('./play/index.html', import.meta.url)),
      },
    },
  },
  };
});
