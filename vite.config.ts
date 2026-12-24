import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Static build for GitHub Pages. base './' lets the site work from any sub-path
// (https://<user>.github.io/<repo>/). The flow URL comes from VITE_FLOW_URL at build time.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: { sourcemap: false, outDir: 'dist' },
});
