import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import rhino3dm from 'rhino3dm';
import { writeEmptyRhinoModel, writeRhinoModel, validateGeometry } from './rhino-model.mjs';

const object = { type: 'box', name: '墙体', layer: '建筑', origin: [0, 0, 0], size: [3, 0.2, 3], color: [240, 240, 240] };
await test('geometry bounds and types are checked before writing', () => {
  for (const update of [{ type: 'execute_code' }, { size: [-1, 2, 3] }, { origin: [NaN, 0, 0] }, { layer: '../../file' }]) {
    assert.throws(() => validateGeometry({ objects: [{ ...object, ...update }] }));
  }
});
await test('generated 3DM round-trips with named geometry and cannot overwrite files', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'adify-geometry-'));
  try {
    const plan = { objects: ['box', 'sphere', 'cylinder'].map((type) => ({ ...object, type })) };
    const result = await writeRhinoModel(plan, directory, 'JOB-12345678');
    assert.equal(result.objectCount, 3);
    const rhino = await rhino3dm();
    const doc = rhino.File3dm.fromByteArray(new Uint8Array(await readFile(path.join(directory, result.modelFile))));
    assert.equal(doc.objects().count, 3);
    assert.equal(doc.objects().get(0).attributes().name, '墙体');
    assert.equal(doc.objects().get(0).geometry().isValid, true);
    doc.delete();
    await assert.rejects(writeRhinoModel(plan, directory, 'JOB-12345678'), { code: 'EEXIST' });
  } finally {
    // Only remove this test's unique directory under the OS temporary root.
    assert.equal(path.dirname(directory), os.tmpdir());
    await rm(directory, { recursive: true, force: true });
  }
});

await test('empty Rhino session files are valid isolated metric projects', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'adify-empty-rhino-'));
  try {
    const result = await writeEmptyRhinoModel(directory, '12345678-ABCD');
    const rhino = await rhino3dm();
    const doc = rhino.File3dm.fromByteArray(new Uint8Array(await readFile(path.join(directory, result.modelFile))));
    try {
      assert.equal(result.modelFile, 'Rhino-SESSION-12345678-ABCD.3dm');
      assert.equal(doc.objects().count, 0);
      assert.equal(doc.settings().modelUnitSystem, rhino.UnitSystem.Meters);
    } finally {
      doc.delete();
    }
    await assert.rejects(writeEmptyRhinoModel(directory, '12345678-ABCD'), /EEXIST/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
