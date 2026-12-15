import { findModelingApplication } from '../bridge/platform.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { prepareBlenderSession, readBlenderPreview } from '../bridge/blender-session.mjs';
import { runBlenderAgent } from '../bridge/blender-agent.mjs';
import { mcpText } from '../bridge/rhino-mcp.mjs';

const directory = path.resolve('outputs', `blender-live-${Date.now()}`);
const executable = await findModelingApplication('blender');
if (!executable) throw new Error('未找到 Blender，请安装 Blender 或在 .env.local 配置 BLENDER_EXE');
let child, session;
const previews = [];
let turn = 0;
try {
  session = await prepareBlenderSession({ executable, directory, jobId: 'JOB-B1E0DE12',
    launch: (...args) => { child = spawn(...args); return child; },
  });
  const initial = await readBlenderPreview(directory, session.modelFile);
  assert.equal(initial.objects.length, 0);
  assert.ok((await stat(path.join(directory, session.modelFile))).size > 0);
  const result = await runBlenderAgent({ prompt: 'Create a cube, a sphere and a custom pyramid, then bevel the cube.', safeMode: true }, {
    connect: session.connect, config: { apiKey: 'fixture', baseUrl: 'https://example.invalid', model: 'fixture' },
    emit: event => { if (['calling', 'result'].includes(event.phase)) console.log(event.text); },
    request: async () => {
      const preview = await readBlenderPreview(directory, session.modelFile);
      previews.push(preview);
      let action;
      switch (turn++) {
        case 0: action = ['create_object', { name: '验证立方体', type: 'BOX', dimensions: [2, 3, 4], color: [0.8, 0.2, 0.1] }]; break;
        case 1: action = ['create_object', { name: '验证球体', type: 'SPHERE', location: [4, 0, 1], dimensions: [2, 2, 2] }]; break;
        case 2: action = ['create_object', { name: '验证网格', type: 'MESH', location: [-4, 0, 0], vertices: [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [0, 0, 2]], faces: [[3, 2, 1, 0], [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]] }]; break;
        case 3: action = ['modify_object', { id: preview.objects.find(obj => obj.name === '验证立方体').id, modifier: { type: 'BEVEL', width: 0.1 } }]; break;
      }
      return Response.json({ status: 'completed', output: action ? [{ type: 'function_call', name: action[0], arguments: JSON.stringify(action[1]), call_id: `call-${turn}` }] : [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Verified model created.' }] }] });
    },
  });
  assert.equal(result.executedCount, 4);
  assert.equal(result.objectCount, 3);
  assert.deepEqual(previews.map(preview => preview.objects.length), [0, 1, 2, 3, 3]);
  assert.equal(new Set(previews.map(preview => preview.revision)).size, 5);
  const preview = await readBlenderPreview(directory, session.modelFile);
  assert.equal(preview.skipped.length, 0);
  assert.ok(preview.vertexCount > 100);
  assert.equal((await readBlenderPreview(directory, session.modelFile, preview.revision)).unchanged, true);
  const mcp = await session.connect();
  try {
    const scene = JSON.parse(mcpText(await mcp.call('get_document_summary', {})));
    assert.equal(scene.object_count, 3);
    assert.equal(scene.objects.find(obj => obj.name === '验证立方体').dimensions[2], 4);
  } finally { await mcp.close(); }
  // Reopen with Blender itself: recent Blender versions may use a compressed file header.
  await new Promise((resolve, reject) => {
    const reader = spawn(executable, ['--background', '--disable-autoexec', path.join(directory, session.modelFile), '--python-expr', 'import bpy; assert len(bpy.context.scene.objects) == 3; assert any(o.name == "验证立方体" and len(o.modifiers) == 1 for o in bpy.context.scene.objects); print("ADIFY_SAVED_MODEL_OK")'], { windowsHide: true });
    let output = '';
    reader.stdout.on('data', chunk => { output += chunk; });
    reader.stderr.on('data', chunk => { output += chunk; });
    const timer = setTimeout(() => { reader.kill(); reject(new Error('Saved model verification timed out')); }, 30000);
    reader.once('error', error => { clearTimeout(timer); reject(error); });
    reader.once('exit', code => {
      clearTimeout(timer);
      if (code === 0 && output.includes('ADIFY_SAVED_MODEL_OK')) resolve();
      else reject(new Error(`Saved model verification failed: ${output.slice(-2000)}`));
    });
  });
  console.log(JSON.stringify({ passed: true, modelFile: path.join(directory, session.modelFile), objectCount: result.objectCount, vertexCount: preview.vertexCount, previewUpdates: previews.length }));
} finally {
  child?.kill();
}
