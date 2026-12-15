import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runBrepAgent } from './brep-agent.mjs';
import { brepTools, resolveBrepFile, readBrepPreview } from './brep-session.mjs';
import { createJob, getJobs, cancelJob } from './server.mjs';

const config = { apiKey: 'offline-test', model: 'test', apiBaseUrl: 'https://example.test/v1' };
const response = value => new Response(JSON.stringify({ status: 'completed', ...value }), { headers: { 'content-type': 'application/json' } });
const call = (name, args, id) => ({ type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) });
const result = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });

await test('BRep agent executes real tool contract and requires final saved geometry', async () => {
  const calls = [];
  let turn = 0;
  const job = await runBrepAgent({ prompt: 'Create a box', safeMode: true }, {
    config, request: async () => response({ output: turn++ === 0 ? [call('create_object', { type: 'BOX', name: 'box', origin: [0, 0, 0], dimensions: [10, 20, 30] }, 'create-1')] : [{ type: 'message', content: [{ type: 'output_text', text: 'Created box' }] }] }),
    connect: async () => ({ tools: brepTools, call: async name => { calls.push(name); return result(name === 'create_object' ? { id: 'box', success: true } : name === 'save_document' ? { saved: true, object_count: 1 } : { object_count: 0, objects: [] }); }, close: async () => {} }),
  });
  assert.equal(job.status, 'executed');
  assert.equal(job.objectCount, 1);
  assert.deepEqual(calls, ['get_document_summary', 'create_object', 'save_document']);
});

await test('BRep bridge publishes project progress, continuation, cancellation and rejects concurrent jobs', async () => {
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  const pending = createJob({ prompt: 'Continue box', targets: ['brep'], brepModelFile: 'existing.adbrep' }, {
    prepareBrep: async input => { assert.equal(input.brepModelFile, 'existing.adbrep'); return { modelFile: 'existing.adbrep', continued: true }; },
    brepAgent: async (input, { signal, emit }) => {
      assert.equal(input.continueEditing, true);
      emit({ phase: 'result', text: 'BRep geometry saved' });
      started();
      await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
      return { status: 'executed' };
    },
  });
  await ready;
  const job = getJobs().find(job => job.targets.includes('brep') && job.status === 'running');
  assert.equal(job.modelFile, 'existing.adbrep');
  assert.ok(job.events.length > 0);
  await assert.rejects(createJob({ prompt: 'Another box', targets: ['brep'] }, { prepareBrep: async () => ({}) }), /其他任务/);
  cancelJob(job.id);
  await assert.rejects(pending, /停止/);
  assert.equal(job.status, 'cancelled');
  assert.ok(job.finishedAt);
});

await test('BRep project paths stay in library and unchanged preview revisions avoid full geometry responses', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'adify-brep-test-'));
  try {
    await assert.rejects(resolveBrepFile(directory, '../escape.adbrep', false), /无效/);
    await assert.rejects(resolveBrepFile(directory, 'C:\\escape.adbrep', false), /无效/);
    await assert.rejects(resolveBrepFile(directory, 'box.py', false), /无效/);
    await writeFile(path.join(directory, 'box.adbrep'), JSON.stringify({ format: 'adify-brep', version: 1, units: 'Millimeters', revision: '1', objects: [{ id: 'box', name: 'Box', color: [100, 200, 50], preview: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] } }] }));
    const preview = await readBrepPreview(directory, 'box.adbrep');
    assert.equal(preview.vertexCount, 3);
    assert.equal(preview.objects[0].kind, 'mesh');
    assert.deepEqual(await readBrepPreview(directory, 'box.adbrep', '1'), { unchanged: true, revision: '1' });
  } finally { await rm(directory, { recursive: true, force: true }); }
});
