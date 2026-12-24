// Run after product:web. Keep both offline entry points on the same case
// catalogue and bundle: opening either requires no local server or API key.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { primitiveCases } from '../lib/primitive-cases.ts';

const source = 'dist-product/adify';
const output = 'dist-product/portable';
const license = await readFile(join(source, 'LICENSE.txt'), 'utf8');
await mkdir(output, { recursive: true });
const cssFile = (await readdir(join(source, 'assets'))).find((f) =>
  f.endsWith('.css'),
);
const css = await readFile(join(source, 'assets', cssFile), 'utf8');
const resources = {};
for (const item of primitiveCases) {
  const asset = async (file, mime) =>
    'data:' +
    mime +
    ';base64,' +
    (await readFile(join(source, file))).toString('base64');
  resources[item.id] = {
    video: await asset(item.video, 'video/mp4'),
    cover: await asset(item.cover, 'image/jpeg'),
    captions: await asset(item.captions, 'text/vtt'),
  };
}
const entry = [
  "import {primitiveCases} from './lib/primitive-cases.ts';",
  'const resources=' + JSON.stringify(resources) + ';',
  'for(const item of primitiveCases)Object.assign(item,resources[item.id]);',
  "import('./product-web/main.tsx');",
].join('\n');
const result = await build({
  stdin: { contents: entry, loader: 'js', resolveDir: process.cwd() },
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  bundle: true,
  write: false,
  minify: true,
  jsx: 'automatic',
  tsconfig: 'tsconfig.json',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const script = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const hash = createHash('sha256').update(script).digest('base64');
for (const [id, name, title] of [
  ['r9', 'R9-Adify.html', 'Adify 工作台 · R9 星形发动机'],
  ['pump', 'Adify.html', 'Adify 工作台 · M4 工业离心泵'],
]) {
  const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'"><title>${title}</title><style>${css}</style></head><body data-starter="${id}"><div id="root"></div><script>${script}</script></body></html>`;
  // Keep the notice with the standalone document, even when copied on its own.
  const standalone = page.replace('<head>', () => `<head><!--\n${license}-->`);
  await writeFile(join(output, name), standalone);
  console.log('Standalone:', name, standalone.length);
}
