import { defineConfig } from 'vite';

// A relative base, so the built site works under any GitHub Pages path
// (https://<user>.github.io/<repository>/) as well as locally.
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 700 },
});
