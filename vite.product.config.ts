import { cp } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import desktop from './vite.electron.config';

// Static distribution: no Electron preload, local bridge or server credentials.
// Only copy the public files used by the editor, not desktop runtime binaries.
const destination = resolve('dist-product/adify');
export default defineConfig({
  ...desktop,
  root: 'product-web',
  publicDir: false,
  build: { outDir: destination, emptyOutDir: true },
  plugins: [
    desktop.plugins,
    {
      name: 'adify-product-assets',
      async writeBundle() {
        await cp('LICENSE', resolve(destination, 'LICENSE.txt'));
        await cp('public/primitive-cases', resolve(destination, 'primitive-cases'), { recursive: true });
      },
    },
  ],
});
