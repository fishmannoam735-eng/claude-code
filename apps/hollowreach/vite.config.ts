import { defineConfig } from 'vite';

// base './' so the built folder works from any URL path (Netlify, an artifact, a file server).
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
