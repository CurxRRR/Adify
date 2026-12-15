import { cp, mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// Use the pinned npm dependency for viewer binaries, in both desktop and web builds.
const viewer = new URL('../public/rhino3dm/', import.meta.url);
await mkdir(viewer, { recursive: true });
for (const file of ['rhino3dm.js', 'rhino3dm.wasm']) {
  await cp(new URL('../node_modules/rhino3dm/' + file, import.meta.url), new URL(file, viewer));
}

const directory = new URL('../public/gesture-runtime/', import.meta.url);
await mkdir(directory, { recursive: true });
const source = new URL('../node_modules/@mediapipe/tasks-vision/', import.meta.url);
await cp(new URL('wasm/', source), new URL('wasm/', directory), { recursive: true });
await cp(new URL('vision_bundle.js', source), new URL('vision_bundle.js', directory));
const model = new URL('gesture_recognizer.task', directory);
const url = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';
const expectedHash = '97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
let bytes;
try { bytes = await readFile(model); } catch { /* First setup downloads the versioned model. */ }
if (bytes && hash(bytes) !== expectedHash) bytes = undefined;
if (!bytes) {
  console.log('Downloading MediaPipe Gesture Recognizer model v1…');
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`Model download failed: ${response.status}`);
  bytes = Buffer.from(await response.arrayBuffer());
  if (hash(bytes) !== expectedHash) throw new Error('MediaPipe model checksum mismatch');
  await writeFile(new URL('gesture_recognizer.task.tmp', directory), bytes);
  await rename(new URL('gesture_recognizer.task.tmp', directory), model);
}
console.log(`Gesture assets ready (${bytes.length} bytes; SHA256 ${hash(bytes)}).`);
