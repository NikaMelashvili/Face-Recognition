import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In development the Flask backend runs on :3200 (python app.py).
const backend = process.env.BACKEND_URL || 'http://localhost:3200'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': backend,
      '/ws': { target: backend.replace(/^http/, 'ws'), ws: true },
    },
  },
})
