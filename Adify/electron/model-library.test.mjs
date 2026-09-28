import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  deleteLibraryAsset,
  deleteLibraryModel,
  importLibraryModel,
  listLibraryModels,
  resolveLibraryModel,
  updateLibraryModel,
} from './model-library.mjs';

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
  assert.equal(catalog.schemaVersion, 2);
  assert.deepEqual(catalog.models.map(model => model.representations[0].file), files.slice(2));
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

void test('import copies external models without overwriting an existing library file', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'adify-import-'));
  const sourceDirectory = path.join(root, 'source');
  const library = path.join(root, 'library');
  await Promise.all([mkdir(sourceDirectory), mkdir(library)]);
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(sourceDirectory, '人物.blend');
  await writeFile(source, 'first');
  const first = await importLibraryModel(library, source);
  assert.equal(first.ok, true);
  assert.equal(first.file, '人物.blend');
  assert.equal(first.imported, true);
  assert.match(first.id, /^mdl_/);
  await writeFile(source, 'second');
  const second = await importLibraryModel(library, source);
  assert.equal(second.file, '人物 (2).blend');
  assert.equal(second.imported, true);
  assert.notEqual(second.id, first.id);
  assert.equal(await readFile(path.join(library, '人物.blend'), 'utf8'), 'first');
  assert.equal(await readFile(path.join(library, '人物 (2).blend'), 'utf8'), 'second');
  assert.deepEqual(await importLibraryModel(library, path.join(library, '人物.blend')), { ok: true, file: '人物.blend', imported: false, id: first.id });
  await assert.rejects(importLibraryModel(library, path.join(sourceDirectory, 'bad.obj')), /请选择/);
});

void test('logical assets keep stable ids, editable facets and multiple source representations', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'adify-assets-'));
  const sourceDirectory = path.join(root, 'source');
  const library = path.join(root, 'library');
  await Promise.all([mkdir(sourceDirectory), mkdir(library)]);
  t.after(() => rm(root, { recursive: true, force: true }));
  const blendSource = path.join(sourceDirectory, 'assembly.blend');
  const rhinoSource = path.join(sourceDirectory, 'assembly.3dm');
  await Promise.all([writeFile(blendSource, 'blend'), writeFile(rhinoSource, 'rhino')]);
  const imported = await importLibraryModel(library, blendSource);
  const attached = await importLibraryModel(library, rhinoSource, imported.id);
  assert.equal(attached.id, imported.id);
  assert.equal((await listLibraryModels(library)).length, 1);
  let [model] = await listLibraryModels(library);
  assert.equal(model.representations.length, 2);
  assert.equal(model.id, imported.id);
  const rhino = model.representations.find(item => item.format === '3dm');
  await updateLibraryModel(library, model.id, {
    nameZh: '装配体', domain: 'mechanical', kind: 'assembly', tags: ['客户 A', '已确认'],
    primaryRepresentationId: rhino.id,
  });
  [model] = await listLibraryModels(library);
  assert.equal(model.nameZh, '装配体');
  assert.equal(model.domain, 'mechanical');
  assert.deepEqual(model.tags, ['客户 A', '已确认']);
  assert.equal(model.file, 'assembly.3dm');
  assert.deepEqual(await deleteLibraryAsset(library, model.id), { ok: true, files: ['assembly.blend', 'assembly.3dm'] });
  assert.deepEqual(await listLibraryModels(library), []);
});
