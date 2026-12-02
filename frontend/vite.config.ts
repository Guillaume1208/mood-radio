import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Override with MOOD_RADIO_BACKEND=http://127.0.0.1:8001 to point at another back end (e.g. a test one).
const BACKEND = process.env.MOOD_RADIO_BACKEND ?? 'http://127.0.0.1:8000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Spotify only accepts loopback IPs (not "localhost") as redirect hosts, so the
    // front end runs on 127.0.0.1 too: the back end's session cookie is set for
    // 127.0.0.1 and is then sent with every proxied /api request.
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': BACKEND,
      '/auth': BACKEND,
    },
  },
})
