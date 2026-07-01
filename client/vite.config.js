import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    exclude: ['@monaco-editor/react']
  },
  server: {
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'https://interview-coach-api-1rip.onrender.com',
        changeOrigin: true
      }
    }
  }
});
