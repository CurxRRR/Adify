import { findModelingApplication } from '../bridge/platform.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { copyFile, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { prepareBlenderSession, readBlenderPreview } from '../bridge/blender-session.mjs';
import { mcpFailure, mcpText } from '../bridge/rhino-mcp.mjs';

const source = path.resolve('..', 'models-examples', 'stylized-female-unrigged.blend');
const directory = path.resolve('outputs', `blender-existing-live-${Date.now()}`);
const modelFile = 'stylized-female-unrigged.blend';
const executable = await findModelingApplication('blender');
if (!executable) throw new Error('未找到 Blender，请安装 Blender 或在 .env.local 配置 BLENDER_EXE');
let child, originalNames;

async function verifySavedBlend(file, names) {
  const expression = [
    'import bpy',
    'body = bpy.data.objects["RigTest_Body"]',
    'rig = bpy.data.objects["验证续编骨架"]',
    `assert set(o.name for o in bpy.context.scene.objects) == set(${JSON.stringify([...names, '验证续编骨架'])})`,
    'assert body.parent == rig',
    'assert any(modifier.type == "ARMATURE" for modifier in body.modifiers)',
    'assert rig.animation_data and rig.animation_data.action',
    'print("ADIFY_EXISTING_SESSION_OK")',
  ].join('; ');
  await new Promise((resolve, reject) => {
    const reader = spawn(executable, ['--background', '--disable-autoexec', file, '--python-expr', expression], { windowsHide: true });
    let output = '';
    reader.stdout.on('data', chunk => { output += chunk; });
    reader.stderr.on('data', chunk => { output += chunk; });
    const timer = setTimeout(() => { reader.kill(); reject(new Error('Existing model verification timed out')); }, 60000);
    reader.once('error', error => { clearTimeout(timer); reject(error); });
    reader.once('exit', code => {
      clearTimeout(timer);
      if (code === 0 && output.includes('ADIFY_EXISTING_SESSION_OK')) resolve();
      else reject(new Error(`Existing model verification failed: ${output.slice(-4000)}`));
    });
  });
}

try {
  await mkdir(directory, { recursive: true });
  await copyFile(source, path.join(directory, modelFile));
  const session = await prepareBlenderSession({
    executable, directory, modelFile,
    launch: (...args) => { child = spawn(...args); return child; },
  });
  assert.equal(session.continued, true);
  const initial = await readBlenderPreview(directory, modelFile);
  assert.deepEqual(initial.objects.map(object => object.name).sort((left, right) => left.localeCompare(right)), ['RigTest_Body', 'RigTest_Eye.L', 'RigTest_Eye.R']);
  const mcp = await session.connect();
  const call = async (name, args) => {
    const result = await mcp.call(name, args);
    if (mcpFailure(result)) throw new Error(`${name}: ${mcpText(result)}`);
    return JSON.parse(mcpText(result));
  };
  try {
    const summary = await call('get_document_summary', {});
    originalNames = summary.objects.map(object => object.name);
    assert.equal(originalNames.includes('验证续编骨架'), false);
    const initialAnimationCount = summary.objects.filter(object => object.animation).length;
    const body = summary.objects.find(object => object.name === 'RigTest_Body');
    assert.ok(body);
    const rig = await call('create_armature', { name: '验证续编骨架', display: 'STICK', bones: [
      { name: 'root', head: [0, 0, 0], tail: [0, 0, 0.82] },
      { name: 'spine', head: [0, 0, 0.82], tail: [0, 0, 1.38], parent: 'root', connected: true },
    ] });
    await call('bind_to_armature', { armatureId: rig.id, meshIds: [body.id], method: 'AUTOMATIC' });
    await call('set_keyframes', { targetId: rig.id, frameStart: 1, frameEnd: 12, keyframes: [
      { frame: 1, bone: 'spine', rotation: [0, 0, -6] },
      { frame: 6, bone: 'spine', rotation: [0, 0, 6] },
      { frame: 12, bone: 'spine', rotation: [0, 0, -6] },
    ] });
    const saved = await call('save_document', {});
    assert.equal(saved.object_count, summary.object_count + 1);
    assert.equal(saved.animation_count, initialAnimationCount + 1);
  } finally {
    await mcp.close();
  }
  await verifySavedBlend(path.join(directory, modelFile), originalNames);
  console.log(JSON.stringify({ passed: true, modelFile: path.join(directory, modelFile), preservedObjects: originalNames.length, reusedProject: true }));
} finally {
  child?.kill();
}
