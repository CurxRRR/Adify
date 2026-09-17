import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { deleteLibraryModel, resolveLibraryModel } from './model-library.mjs';

void test('delete two empty Blender models, previews and metadata without affecting other models', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'adify-delete-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = ['empty-a.blend', 'empty-b.blend', 'keep.blend', 'keep.3dm'];
  for (const file of files) {
    await writeFile(path.join(directory, file), 'fixture');
    if (file.endsWith('.blend')) {
      await writeFile(path.join(directory, file + '.preview.json'), JSON.stringify({ objects: [] }));
      await writeFile(path.join(directory, file + '.ready.json'), '{}');
    }
  }
  await writeFile(path.join(directory, 'catalog.json'), JSON.stringify({ title: 'Library', models: files.map(file => ({ file, objects: 0 })) }));
  for (const file of files.slice(0, 2)) assert.deepEqual(await deleteLibraryModel(directory, file), { ok: true });
  const remaining = await readdir(directory);
  assert.ok(remaining.every(file => !file.startsWith('empty-')));
  assert.ok(remaining.includes('keep.blend.preview.json'));
  const catalog = JSON.parse(await readFile(path.join(directory, 'catalog.json'), 'utf8'));
  assert.equal(catalog.title, 'Library');
  assert.deepEqual(catalog.models.map(model => model.file), files.slice(2));
  await deleteLibraryModel(directory, 'keep.3dm');
  await deleteLibraryModel(directory, 'empty-a.blend');
  assert.ok(!(await readdir(directory)).includes('keep.3dm'));
});

void test('model deletion rejects paths and unsupported files', () => {
  for (const file of ['../escape.blend', '..\\escape.3dm', 'C:\\escape.blend', 'file.blend:stream', 'catalog.json', '', null]) {
    assert.throws(() => resolveLibraryModel(os.tmpdir(), file), /Invalid model/);
  }
  assert.equal(resolveLibraryModel(os.tmpdir(), '模型.BLEND'), path.join(os.tmpdir(), '模型.BLEND'));
});
