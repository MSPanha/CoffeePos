import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// /api/* is proxied to the Express backend (PORT=5000 in server/.env)
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:5000' } },
})
