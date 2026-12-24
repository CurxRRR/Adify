// Run with: npx electron scripts/render-primitive-cases.mjs
// Requires FFmpeg with libx264 on PATH (or set FFMPEG to the executable).
import { app, BrowserWindow } from 'electron';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = path.join(root, 'public', 'primitive-cases');
const scratch = mkdtempSync(path.join(os.tmpdir(), 'adify-case-films-'));
app.setPath('userData', scratch);
const fps = 24;
let activeEncoder;

function captions(example, project) {
  const timestamp = index => new Date(Math.round(index * example.secondsPerStep * 1000)).toISOString().slice(11, 23);
  const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replace(/\s+/g, ' ').trim();
  const cues = project.snapshots.map((snapshot, index) => {
    const groups = example.stepGroups[index];
    const title = index ? '步骤 ' + index + '：' + snapshot.title + (groups.length ? '｜群组：' + groups.join('、') : '') : snapshot.model.name + ' · 成品预览';
    const description = index ? snapshot.description : example.subtitle;
    return timestamp(index) + ' --> ' + timestamp(index + 1) + '\n' + escape(title) + '\n' + escape(description);
  });
  return 'WEBVTT\n\n' + cues.join('\n\n') + '\n';
}

async function record(window, example, document) {
  const run = source => window.webContents.executeJavaScript(source);
  const call = (method, ...args) => run('adifyFilm.' + method + '(' + args.map(value => JSON.stringify(value)).join(',') + ')');
  await call('prepare', example.id, true);
  const cover = Buffer.from(await call('frame', example.count - 1, 1), 'base64');
  await writeFile(path.join(scratch, example.id + '.jpg'), cover);
  await call('prepare', example.id, false);
  const movie = path.join(scratch, example.id + '.mp4');
  const encoder = spawn(process.env.FFMPEG || 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', 'pipe:0',
    '-vf', 'scale=out_range=tv', '-c:v', 'libx264', '-threads', '4', '-preset', 'fast', '-crf', '20',
    '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-movflags', '+faststart', movie,
  ], { windowsHide: true, stdio: ['pipe', 'ignore', 'inherit'] });
  activeEncoder = encoder;
  const finished = once(encoder, 'close');
  finished.catch(() => {}); // Don't signal an unhandled rejection before spawn is checked.
  await once(encoder, 'spawn');
  encoder.stdin.on('error', () => {}); // Each write below reports its own error.
  const framesPerStep = Math.round(fps * example.secondsPerStep);
  for (let index = 0; index < example.count; index++) {
    for (let i = 0; i < framesPerStep; i++) {
      const jpeg = Buffer.from(await call('frame', index, i / (framesPerStep - 1)), 'base64');
      await new Promise((resolve, reject) => encoder.stdin.write(jpeg, error => error ? reject(error) : resolve()));
    }
  }
  encoder.stdin.end();
  const [code] = await finished;
  if (code !== 0) throw new Error('FFmpeg failed (' + code + '): ' + example.id);
  activeEncoder = null;
  // Only publish the movie and cover after FFmpeg has written the seek index.
  await rename(movie, path.join(output, example.id + '.mp4'));
  await rename(path.join(scratch, example.id + '.jpg'), path.join(output, example.id + '.jpg'));
  await writeFile(path.join(output, example.id + '.adify.json'), JSON.stringify(document) + '\n');
  console.log(example.id + ': ' + example.count + ' stages, ' + example.count * framesPerStep + ' frames');
}

app.whenReady().then(async () => {
  await mkdir(output, { recursive: true });
  const [bundle] = await build({ root, configFile: false, logLevel: 'error', publicDir: false, build: {
    write: false, lib: { entry: path.join(root, 'scripts', 'primitive-film.js'), formats: ['iife'], name: 'AdifyFilm' },
  } });
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, backgroundThrottling: false } });
  const page = path.join(scratch, 'film.html');
  await writeFile(page, '<!doctype html><meta charset="utf-8"><title>Adify</title>');
  await window.loadFile(page);
  await window.webContents.executeJavaScript(bundle.output[0].code + '\nglobalThis.adifyFilm = AdifyFilm; void 0;');
  const only = process.argv.find(value => value.startsWith('--only='))?.slice(7);
  for (const example of await window.webContents.executeJavaScript('adifyFilm.cases')) {
    if (only && example.id !== only) continue;
    const document = await window.webContents.executeJavaScript('adifyFilm.documentFor(' + JSON.stringify(example.id) + ')');
    if (!process.argv.includes('--captions-only')) await record(window, example, document);
    await writeFile(path.join(output, example.id + '.vtt'), captions(example, document.project));
  }
  window.destroy();
}).catch(error => {
  activeEncoder?.kill();
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  // Chromium may hold user-data files on Windows until process exit.
  await rm(scratch, { recursive: true, force: true }).catch(() => {});
  app.exit(process.exitCode || 0);
});
