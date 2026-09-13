import tailwindcss from '@tailwindcss/postcss';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'electron-renderer',
  publicDir: '../public',
  base: './',
  resolve: {
    alias: { '@': path.resolve(process.cwd()) },
  },
  css: {
    postcss: { plugins: [tailwindcss()] },
  },
  plugins: [react()],
  build: {
    outDir: '../dist-electron/renderer',
    emptyOutDir: true,
  },
});
