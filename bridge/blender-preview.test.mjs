import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readBlenderPreview } from './blender-session.mjs';

await test('preview cache reuses unchanged geometry, refreshes edits and never resurrects deleted files', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'adify-preview-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = 'preview.blend';
  const target = path.join(directory, file + '.preview.json');
  const initial = { documentId: 'doc', revision: 'one', objects: [], skipped: [] };
  await writeFile(target, JSON.stringify(initial));
  const first = await readBlenderPreview(directory, file);
  const second = await readBlenderPreview(directory, file);
  assert.equal(first, second);
  assert.deepEqual(await readBlenderPreview(directory, file, 'one'), { unchanged: true, revision: 'one' });
  const changed = { ...initial, revision: 'second', objects: [{ id: 'created' }] };
  await writeFile(target, JSON.stringify(changed));
  assert.deepEqual(await readBlenderPreview(directory, file, 'one'), changed);
  await rm(target);
  await assert.rejects(readBlenderPreview(directory, file), { code: 'ENOENT' });
  await writeFile(target, '{invalid');
  await assert.rejects(readBlenderPreview(directory, file));
  await writeFile(target, JSON.stringify(initial));
  assert.deepEqual(await readBlenderPreview(directory, file), initial);
});
