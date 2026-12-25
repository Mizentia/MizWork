import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('\\react\\')) {
              return 'vendor-react';
            }
            if (id.includes('@xyflow') || id.includes('d3-')) {
              return 'vendor-xyflow';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('qrcode') || id.includes('jsqr')) {
              return 'vendor-qr';
            }
            if (id.includes('zustand')) {
              return 'vendor-state';
            }
          }
          if (id.includes('bnDictionary')) {
            return 'i18n-bn';
          }
          if (id.includes('smartEdgeRouter')) {
            return 'edge-router';
          }
        },
      },
    },
  },
  server: {
    host: true,
    port: 5173,
  },
});
