import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
  },
  build: {
    // three.js alone is about 590 kB minified (146 kB gzipped) and cannot be split further.
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        // three.js changes far less often than the app, so it caches as its own file.
        manualChunks: { three: ['three'] },
      },
    },
  },
});
