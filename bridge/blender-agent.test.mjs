import test from 'node:test';
import assert from 'node:assert/strict';
import { runBlenderAgent } from './blender-agent.mjs';
import { blenderTools } from './blender-mcp.mjs';
import { createJob, getJobs, cancelJob } from './server.mjs';
import { resolveBlendFile } from './blender-session.mjs';

const config = { apiKey: 'test', baseUrl: 'https://example.invalid', model: 'test' };
const text = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const action = (name, args) => ({ type: 'function_call', name, arguments: JSON.stringify(args), call_id: `call-${name}` });
const final = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Completed' }] };
function fixture(outputs, call) {
  const calls = [], requests = [];
  let closed = false;
  return { calls, requests, closed: () => closed, options: {
    config,
    connect: async () => ({ tools: blenderTools, close: async () => { closed = true; },
      call: async (name, args) => { calls.push({ name, args }); return call ? call(name, args) : text(name === 'save_document' ? { saved: true, object_count: 1 } : { success: true, id: 'new-id' }); },
    }),
    request: async (_, request) => { requests.push(JSON.parse(request.body)); return Response.json({ status: 'completed', output: outputs.shift() || [final] }); },
  } };
}

await test('Blender feeds real tool results into the next turn and verifies the saved file before success', async () => {
  const f = fixture([[action('create_object', { name: 'Cube', type: 'BOX' })], [action('modify_object', { id: 'new-id', color: [1, 0, 0] })], [final]]);
  const result = await runBlenderAgent({ prompt: 'Create a red cube' }, f.options);
  assert.equal(result.status, 'executed');
  assert.equal(result.objectCount, 1);
  assert.equal(result.executedCount, 2);
  assert.equal(f.calls.at(-1).name, 'save_document');
  assert.match(f.requests[1].input.find(item => item.type === 'function_call_output').output, /new-id/);
  assert.ok(f.closed());
});

await test('the compact Blender MCP scene summary is available without counting it as an edit', async () => {
  const f = fixture([[action('get_scene_info', {})], [action('create_object', { type: 'BOX', name: 'Cube' })], [final]],
    name => text(name === 'get_scene_info' ? { name: 'Studio', object_count: 12, objects: [], materials_count: 4 }
      : name === 'save_document' ? { saved: true, object_count: 13 } : { success: true, id: 'new-id' }));
  const result = await runBlenderAgent({ prompt: 'Inspect the scene and add a box' }, f.options);
  assert.ok(f.requests[0].tools.some(tool => tool.name === 'get_scene_info'));
  assert.ok(f.requests[1].input.some(item => item.type === 'function_call_output' && item.output.includes('Studio')));
  assert.equal(result.executedCount, 1);
});

await test('unknown mutation outcome stops without retrying', async () => {
  const f = fixture([[action('create_object', { type: 'BOX', name: 'Cube' })]], name => name === 'create_object' ? { ...text({ outcomeUnknown: true }), isError: true } : text({}));
  await assert.rejects(runBlenderAgent({ prompt: 'Create' }, f.options), /未确认执行结果/);
  assert.equal(f.calls.filter(call => call.name === 'create_object').length, 1);
  assert.ok(f.closed());
});

await test('a partially failed Blender operator stops instead of repeating a creation', async () => {
  const f = fixture([[action('create_object', { type: 'BOX', name: 'Cube' })]], name => name === 'create_object' ? { ...text({ mutationFailed: true, error: 'save failed' }), isError: true } : text({}));
  await assert.rejects(runBlenderAgent({ prompt: 'Create' }, f.options), /避免重复创建/);
  assert.equal(f.calls.filter(call => call.name === 'create_object').length, 1);
});

await test('cancellation preserves completed mutations and stops future calls', async () => {
  const controller = new AbortController();
  const f = fixture([[action('create_object', { type: 'BOX', name: 'Cube' })]], name => {
    if (name === 'create_object') controller.abort();
    return text({ success: true, id: 'new-id' });
  });
  await assert.rejects(runBlenderAgent({ prompt: 'Create' }, { ...f.options, signal: controller.signal }), /已停止/);
  assert.equal(f.requests.length, 1);
  assert.ok(f.closed());
});

await test('no tools or failed saving cannot be reported as a built model', async () => {
  await assert.rejects(runBlenderAgent({ prompt: 'Create' }, fixture([[final]]).options), /没有执行任何/);
  const f = fixture([[action('create_object', { type: 'BOX', name: 'Cube' })], [final]], name => text(name === 'save_document' ? { saved: false, object_count: 1 } : { success: true, id: 'new-id' }));
  await assert.rejects(runBlenderAgent({ prompt: 'Create' }, f.options), /not saved/);
});

await test('a first turn without tool calls gets one nudge to start modeling', async () => {
  const textOnly = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '好的，我来建这个模型。' }] };
  const f = fixture([[textOnly], [action('create_object', { name: 'Cube', type: 'BOX' })], [final]]);
  const result = await runBlenderAgent({ prompt: 'Create' }, f.options);
  assert.equal(result.status, 'executed');
  assert.equal(result.executedCount, 1);
  assert.equal(f.requests.length, 3);
  assert.ok(f.requests[1].input.some((item) => item.role === 'user' && item.content.includes('请立即调用 create_object')));
  assert.ok(f.closed());
});

await test('two text-only turns in a row still fail without creating objects', async () => {
  const textOnly = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '稍等' }] };
  const f = fixture([[textOnly], [textOnly]]);
  await assert.rejects(runBlenderAgent({ prompt: 'Create' }, f.options), /没有执行任何/);
  assert.equal(f.requests.length, 2);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].name, 'get_document_summary');
});

await test('safe mode rejects edits and boolean operands outside the task', async () => {
  const f = fixture([[action('create_object', { type: 'BOX', name: 'Cube' })], [action('modify_object', { id: 'new-id', modifier: { type: 'BOOLEAN', targetId: 'foreign' } })], [final]]);
  await assert.rejects(runBlenderAgent({ prompt: 'Create', safeMode: true }, f.options), /失败或未执行/);
  assert.equal(f.calls.filter(call => call.name === 'modify_object').length, 0);
});

await test('Blender exposes and executes armature, keyframe and cloth tools as verified mutations', async () => {
  const required = ['create_armature', 'bind_to_armature', 'set_keyframes', 'configure_cloth', 'bake_cloth'];
  assert.ok(required.every(name => blenderTools.some(tool => tool.name === name)));
  const outputs = [
    [action('create_object', { name: 'Skirt', type: 'MESH', vertices: [[0, 0, 1], [1, 0, 1], [1, 0, 0], [0, 0, 0]], faces: [[0, 1, 2, 3]] })],
    [action('create_armature', { name: 'Dance rig', bones: [{ name: 'root', head: [0, 0, 0], tail: [0, 0, 1] }] })],
    [action('bind_to_armature', { armatureId: 'rig-id', meshIds: ['mesh-id'], method: 'AUTOMATIC' })],
    [action('set_keyframes', { targetId: 'rig-id', frameStart: 1, frameEnd: 20, keyframes: [{ frame: 1, bone: 'root', rotation: [0, 0, 0] }, { frame: 20, bone: 'root', rotation: [0, 0, 20] }] })],
    [action('configure_cloth', { id: 'mesh-id', pinVertices: [0, 1], frameStart: 1, frameEnd: 20 })],
    [action('bake_cloth', { id: 'mesh-id', frameStart: 1, frameEnd: 20 })],
    [final],
  ];
  const f = fixture(outputs, (name) => {
    if (name === 'create_object') return text({ success: true, id: 'mesh-id' });
    if (name === 'create_armature') return text({ success: true, id: 'rig-id' });
    if (name === 'save_document') return text({ saved: true, object_count: 2, animation_count: 1, cloth_count: 1, baked_cloth_count: 1 });
    return text({ success: true });
  });
  const result = await runBlenderAgent({ prompt: 'Create a rigged dancer with a simulated skirt', safeMode: true }, f.options);
  assert.equal(result.executedCount, 6);
  assert.deepEqual(result.objectIds.sort((left, right) => left.localeCompare(right)), ['mesh-id', 'rig-id']);
  assert.deepEqual(f.calls.filter(call => required.includes(call.name)).map(call => call.name), required);
  assert.match(f.requests[0].instructions, /真实布料解算/);
});

await test('safe mode rejects foreign armatures, animation targets and cloth colliders before dispatch', async () => {
  for (const attempted of [
    action('bind_to_armature', { armatureId: 'foreign-rig', meshIds: ['mesh-id'] }),
    action('set_keyframes', { targetId: 'foreign-rig', keyframes: [{ frame: 1, rotation: [0, 0, 0] }] }),
    action('configure_cloth', { id: 'mesh-id', collisionIds: ['foreign-body'] }),
    action('bake_cloth', { id: 'foreign-skirt' }),
  ]) {
    const f = fixture([[action('create_object', { name: 'Mesh', type: 'BOX' })], [attempted], [final]], (name) => {
      if (name === 'create_object') return text({ success: true, id: 'mesh-id' });
      return text(name === 'save_document' ? { saved: true, object_count: 1 } : { success: true });
    });
    await assert.rejects(runBlenderAgent({ prompt: 'Animate safely', safeMode: true }, f.options), /失败或未执行/);
    assert.equal(f.calls.filter(call => call.name === attempted.name).length, 0);
  }
});

await test('job publishes the empty blend filename before modeling, locks concurrent work, and can be cancelled', async () => {
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  const jobPromise = createJob({ targets: ['blender'], prompt: 'Blender cancellation test' }, {
    prepareBlender: async () => ({ modelFile: 'new.blend', connect: async () => {} }),
    blenderAgent: async (_, { signal }) => { started(); await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })); },
  });
  await ready;
  const job = getJobs().find(job => job.prompt === 'Blender cancellation test');
  assert.equal(job.modelFile, 'new.blend');
  assert.equal(job.status, 'running');
  await assert.rejects(createJob({ targets: ['blender'], prompt: 'another' }), /正在执行其他任务/);
  cancelJob(job.id);
  await assert.rejects(jobPromise, /cancelled/);
  assert.equal(job.status, 'cancelled');
});

await test('browser-only Blender requests fail explicitly and file traversal is rejected', async () => {
  await assert.rejects(createJob({ targets: ['blender'], prompt: 'Create' }), /桌面版/);
  assert.throws(() => resolveBlendFile('models', '../other.blend'), /Invalid/);
  assert.throws(() => resolveBlendFile('models', 'other.3dm'), /Invalid/);
});

await test('continue editing mode instructs reviewing the existing scene and drops safe mode wording', async () => {
  const f = fixture([[action('create_object', { name: 'Extra', type: 'BOX' })], [final]]);
  const result = await runBlenderAgent({ prompt: 'Add a box', safeMode: true, continueEditing: true }, f.options);
  assert.equal(result.status, 'executed');
  const instructions = f.requests[0].instructions;
  assert.match(instructions, /继续编辑/);
  assert.match(instructions, /get_document_summary/);
  assert.doesNotMatch(instructions, /安全模式/);
});

await test('a loaded Blender model continues in the same conversation and relaxes safe mode', async () => {
  let received;
  const job = await createJob({ targets: ['blender'], prompt: '给人物绑定骨骼', safeMode: true, blenderSession: 'conversation-1', blenderModelFile: '人物模型.blend' }, {
    prepareBlender: async ({ blenderSession, blenderModelFile }) => {
      assert.equal(blenderSession, 'conversation-1');
      assert.equal(blenderModelFile, '人物模型.blend');
      return { modelFile: blenderModelFile, connect: async () => {}, continued: true };
    },
    blenderAgent: async (input) => {
      received = input;
      return { status: 'executed', executedCount: 2, message: '已修改' };
    },
  });
  assert.equal(job.modelFile, '人物模型.blend');
  assert.equal(received.continueEditing, true);
  assert.equal(received.safeMode, false);
  assert.ok(job.events.some((event) => event.text.includes('继续编辑')));
});

await test('a fresh Blender job stays in safe mode and creation wording', async () => {
  let received;
  await createJob({ targets: ['blender'], prompt: '建一个立方体', safeMode: true }, {
    prepareBlender: async () => ({ modelFile: 'Blender-JOB-NEWFILE.blend', connect: async () => {} }),
    blenderAgent: async (input) => {
      received = input;
      return { status: 'executed', executedCount: 1, message: '完成' };
    },
  });
  assert.equal(received.continueEditing, false);
  assert.equal(received.safeMode, true);
});
