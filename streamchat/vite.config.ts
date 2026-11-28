import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    proxy: {
      // sending each api call to nginx (port 80)
      "/auth": {
        target: "http://localhost",
        changeOrigin: true,
      },
      "/chat": {
        target: "http://localhost",
        changeOrigin: true,
        // ws: true REMOVED — chat_service no longer serves WebSockets
      },
      "/realtime": {
        target: "http://localhost",
        changeOrigin: true,
        ws: true, // WebSocket proxy — moved here from /chat
      },
      "/media": {
        target: "http://localhost",
        changeOrigin: true,
      },
      "/rooms": {
        target: "http://localhost",
        changeOrigin: true,
      },
    },
  },
})
