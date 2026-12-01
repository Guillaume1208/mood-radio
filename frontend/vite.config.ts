import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Spotify only accepts loopback IPs (not "localhost") as redirect hosts, so the
    // front end runs on 127.0.0.1 too. That keeps the back end's session cookie
    // on the same host once Phase 2 adds login.
    host: '127.0.0.1',
    port: 5173,
  },
})
