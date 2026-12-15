import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeSnapshot } from './rhino-snapshot.mjs';
import { createSharedConnector } from './rhino-mcp.mjs';

const object = { id: 'one', name: 'wall', kind: 'mesh', color: [255, 255, 255], positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] };
function decode(objects, documentId = '1') {
  return decodeSnapshot({ content: [{ type: 'text', text: JSON.stringify({ success: true, output: JSON.stringify({ documentId, objects, skipped: [], units: 'Meters' }) }) }] });
}
void test('duplicate Rhino console records still decode the final valid snapshot', () => {
  const payload = JSON.stringify({ documentId: '1', objects: [object], skipped: [], units: 'Meters' });
  const result = decodeSnapshot({ content: [{ type: 'text', text: JSON.stringify({ success: true, output: `${payload}\n${payload}\n` }) }] });
  assert.equal(result.objects.length, 1);
  assert.equal(result.documentId, '1');
});
void test('geometry edits, deletions, and document changes produce new revisions; unchanged geometry is stable', () => {
  const first = decode([object]);
  assert.equal(first.revision, decode([object]).revision);
  assert.notEqual(first.revision, decode([{ ...object, positions: [0, 0, 0, 2, 0, 0, 0, 1, 0] }]).revision);
  assert.notEqual(first.revision, decode([]).revision);
  assert.notEqual(first.revision, decode([object], '2').revision);
});
void test('failed MCP reads and invalid geometry cannot appear as a successfully synchronized empty scene', () => {
  assert.throws(() => decodeSnapshot({ content: [{ type: 'text', text: JSON.stringify({ success: false, message: 'offline' }) }] }), /offline/);
  assert.throws(() => decode([{ ...object, indices: [0, 1, 99] }]), /无效几何/);
});
void test('viewport and planner serialize calls and one closing lease cannot close the other', async () => {
  let running = 0, maximum = 0, connections = 0, closes = 0;
  const calls = [];
  const connect = createSharedConnector(async () => {
    connections++;
    return { tools: [], async call(name) {
      running++; maximum = Math.max(maximum, running); calls.push(name);
      await new Promise(resolve => setTimeout(resolve, 5)); running--; return name;
    }, async close() { closes++; } };
  });
  const [viewer, planner] = await Promise.all([connect(), connect()]);
  assert.equal(connections, 1);
  await Promise.all([viewer.call('snapshot'), planner.call('create_object')]);
  assert.deepEqual(calls, ['snapshot', 'create_object']); assert.equal(maximum, 1);
  await viewer.close(); assert.equal(closes, 0);
  await planner.call('get_object_info'); await planner.close(); assert.equal(closes, 1);
  const next = await connect(); assert.equal(connections, 2); await next.close();
});
