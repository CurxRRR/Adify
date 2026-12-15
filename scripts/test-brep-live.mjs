import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { prepareBrepSession, readBrepPreview } from '../bridge/brep-session.mjs';

// Real kernel + save/reopen + USD publication. No AI requests or user models.
const directory = path.resolve('outputs', `brep-check-${Date.now()}`);
await mkdir(directory, { recursive: true });
const session = await prepareBrepSession({ directory, jobId: 'CHECK' });
const connection = await session.connect();
const call = async (name, args = {}) => {
  const response = await connection.call(name, args);
  assert.equal(response.isError, false, response.content[0].text);
  return JSON.parse(response.content[0].text);
};
const box = await call('create_object', { type: 'BOX', name: 'Rounded plate', origin: [0, 0, 0], dimensions: [100, 60, 20], color: [180, 205, 120] });
assert.equal(box.faces, 6);
assert.ok(box.bounds[0].every(value => Math.abs(value) < 0.001));
assert.ok(box.bounds[1].every((value, index) => Math.abs(value - [100, 60, 20][index]) < 0.001));
await call('modify_object', { id: box.id, operation: 'fillet', radius: 2 });
const cutter = await call('create_object', { type: 'CYLINDER', name: 'Hole cutter', origin: [50, 30, -5], radius: 8, height: 30 });
await call('modify_object', { id: box.id, operation: 'difference', toolId: cutter.id });
const saved = await call('save_document');
assert.equal(saved.object_count, 1);
const preview = await readBrepPreview(directory, session.modelFile);
assert.ok(preview.vertexCount > 30);
assert.equal(preview.objects.length, 1);
assert.ok(preview.objects[0].indices.length > 0);
const before = await readFile(path.join(directory, session.modelFile), 'utf8');
const failed = await connection.call('modify_object', { id: box.id, operation: 'scale', scale: [0, 1, 1] });
assert.equal(failed.isError, true);
assert.equal(await readFile(path.join(directory, session.modelFile), 'utf8'), before, 'failed changes do not overwrite saved geometry');
const reopened = await prepareBrepSession({ directory, jobId: 'REOPEN', brepModelFile: session.modelFile });
assert.equal(reopened.continued, true);
const reopenedConnection = await reopened.connect();
const move = await reopenedConnection.call('modify_object', { id: box.id, operation: 'translate', translation: [10, 0, 0] });
assert.equal(move.isError, false, move.content[0].text);
const updated = await readBrepPreview(directory, session.modelFile);
assert.notEqual(updated.revision, preview.revision);
await call('save_document');
const usd = await readFile(path.join(directory, saved.export_file), 'utf8');
assert.match(usd, /def Mesh/);
assert.match(usd, /metersPerUnit = 0.001/);
assert.doesNotMatch(usd, /BrepArray/);
for (const [type, dimensions] of [['SPHERE', { radius: 5 }], ['CONE', { radius: 5, topRadius: 2, height: 12 }], ['TORUS', { radius: 10, minorRadius: 2 }]]) {
  const primitive = await call('create_object', { type, name: type, origin: [200, 0, 0], ...dimensions });
  assert.equal(primitive.solid, true);
}
const transform = await call('create_object', { type: 'BOX', name: 'Transform check', origin: [0, 0, 0], dimensions: [10, 20, 30] });
await call('modify_object', { id: transform.id, operation: 'scale', scale: [2, 1, 1] });
const rotated = await call('modify_object', { id: transform.id, operation: 'rotate', axis: [0, 0, 1], angle: 90 });
assert.ok(Math.abs(rotated.bounds[0][0] + 20) < 0.001 && Math.abs(rotated.bounds[1][1] - 20) < 0.001, 'rotation is in degrees and scaling updates the exact body');
const appearance = await call('modify_object', { id: transform.id, operation: 'appearance', color: [40, 100, 200], name: 'Updated' });
assert.deepEqual(appearance.color, [40, 100, 200]);
assert.equal(appearance.name, 'Updated');
for (const operation of ['union', 'intersection']) {
  const a = await call('create_object', { type: 'BOX', name: 'A', origin: [300, 0, 0], dimensions: [20, 20, 20] });
  const b = await call('create_object', { type: 'BOX', name: 'B', origin: [310, 0, 0], dimensions: [20, 20, 20] });
  const combined = await call('modify_object', { id: a.id, operation, toolId: b.id });
  assert.equal(combined.solid, true);
  assert.ok(Math.abs(combined.bounds[1][0] - combined.bounds[0][0] - (operation === 'union' ? 30 : 10)) < 0.001);
}
await call('save_document');
const report = { ok: true, directory, file: session.modelFile, vertices: updated.vertexCount, checks: ['all five primitives', 'fillet', 'boolean difference/union/intersection', 'preview', 'save/reopen', 'translate/rotate/scale', 'appearance', 'invalid operation rollback', 'USD mesh publication'] };
await writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
