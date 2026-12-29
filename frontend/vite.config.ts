import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Same-origin /api/v1 everywhere. The proxy preserves the full path, Host,
// Origin, Cookie, Set-Cookie and X-CSRFToken (backend/CURRENT_STATE.md).
// A phone's localhost points at that phone, so phone rehearsal needs a
// reachable deployment, not this server.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/static/pingo/' : '/',
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.PINGO_DEV_API || 'http://127.0.0.1:8000',
        changeOrigin: false,
      },
    },
  },
  build: {
    // No service worker and no response caching: the contract forbids both.
    sourcemap: false,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
}))