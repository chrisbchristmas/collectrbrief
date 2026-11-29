import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, writeFileSync } from 'node:fs'

// Stamp the service worker with a per-build version so installed apps drop stale caches on every deploy.
const stampServiceWorker = () => ({
  name: 'stamp-sw',
  apply: 'build',
  closeBundle() {
    try {
      const f = 'dist/sw.js'
      writeFileSync(f, readFileSync(f, 'utf8').replace('__BUILD__', Date.now().toString(36)))
    } catch (e) { console.warn('stamp-sw skipped:', e.message) }
  },
})

export default defineConfig({
  plugins: [react(), stampServiceWorker()],
  server: {
    proxy: {
      '/api': 'http://localhost:3001'
    }
  }
})
