import { findModelingApplication } from '../bridge/platform.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { prepareBlenderSession, readBlenderPreview } from '../bridge/blender-session.mjs';
import { mcpFailure, mcpText } from '../bridge/rhino-mcp.mjs';

const directory = path.resolve('outputs', `blender-animation-live-${Date.now()}`);
const executable = await findModelingApplication('blender');
if (!executable) throw new Error('未找到 Blender，请安装 Blender 或在 .env.local 配置 BLENDER_EXE');
let child;

function skirtMesh(segments = 12, rings = 4) {
  const vertices = [];
  const faces = [];
  for (let ring = 0; ring < rings; ring++) {
    const t = ring / (rings - 1);
    const radius = 0.48 + t * 0.28;
    const z = 0.75 - t * 1.1;
    for (let segment = 0; segment < segments; segment++) {
      const angle = segment / segments * Math.PI * 2;
      vertices.push([Math.cos(angle) * radius, Math.sin(angle) * radius, z]);
    }
  }
  for (let ring = 0; ring < rings - 1; ring++) {
    for (let segment = 0; segment < segments; segment++) {
      const next = (segment + 1) % segments;
      const a = ring * segments + segment;
      const b = ring * segments + next;
      const c = (ring + 1) * segments + next;
      const d = (ring + 1) * segments + segment;
      faces.push([a, b, c, d]);
    }
  }
  return { vertices, faces, pinVertices: Array.from({ length: segments }, (_, index) => index) };
}

async function verifySavedBlend(file) {
  const expression = [
    'import bpy',
    'rig = bpy.data.objects["验证舞蹈骨架"]',
    'body = bpy.data.objects["验证身体"]',
    'skirt = bpy.data.objects["验证布料裙摆"]',
    'cloth = next(m for m in skirt.modifiers if m.type == "CLOTH")',
    'action = rig.animation_data.action',
    'curves = list(action.fcurves) if hasattr(action, "fcurves") else [curve for layer in action.layers for strip in layer.strips if strip.type == "KEYFRAME" for bag in strip.channelbags for curve in bag.fcurves]',
    'assert rig.type == "ARMATURE" and "root" in rig.data.bones and "hip" in rig.data.bones',
    'assert rig.animation_data and rig.animation_data.action',
    'assert curves and all(point.interpolation == "LINEAR" for curve in curves for point in curve.keyframe_points)',
    'assert body.parent == rig and skirt.parent == rig',
    'assert any(m.type == "ARMATURE" for m in body.modifiers) and any(m.type == "ARMATURE" for m in skirt.modifiers)',
    'assert body.vertex_groups.get("root") and skirt.vertex_groups.get("hip")',
    'assert cloth.point_cache.is_baked',
    'assert bpy.context.scene.frame_start == 1 and bpy.context.scene.frame_end == 12',
    'print("ADIFY_ANIMATION_CLOTH_OK")',
  ].join('; ');
  await new Promise((resolve, reject) => {
    const reader = spawn(executable, ['--background', '--disable-autoexec', file, '--python-expr', expression], { windowsHide: true });
    let output = '';
    reader.stdout.on('data', chunk => { output += chunk; });
    reader.stderr.on('data', chunk => { output += chunk; });
    const timer = setTimeout(() => { reader.kill(); reject(new Error('Saved animation verification timed out')); }, 60000);
    reader.once('error', error => { clearTimeout(timer); reject(error); });
    reader.once('exit', code => {
      clearTimeout(timer);
      if (code === 0 && output.includes('ADIFY_ANIMATION_CLOTH_OK')) resolve();
      else reject(new Error(`Saved animation verification failed: ${output.slice(-4000)}`));
    });
  });
}

try {
  const session = await prepareBlenderSession({
    executable,
    directory,
    jobId: 'JOB-A11C10A',
    launch: (...args) => { child = spawn(...args); return child; },
  });
  const mcp = await session.connect();
  const call = async (name, args) => {
    const result = await mcp.call(name, args);
    if (mcpFailure(result)) throw new Error(`${name}: ${mcpText(result)}`);
    return JSON.parse(mcpText(result));
  };
  try {
    const body = await call('create_object', { name: '验证身体', type: 'BOX', location: [0, 0, 0.65], dimensions: [0.65, 0.45, 2.1], color: [0.55, 0.42, 0.32] });
    const skirtGeometry = skirtMesh();
    const skirt = await call('create_object', { name: '验证布料裙摆', type: 'MESH', vertices: skirtGeometry.vertices, faces: skirtGeometry.faces, color: [0.7, 0.1, 0.2], smooth: true });
    const rig = await call('create_armature', { name: '验证舞蹈骨架', display: 'STICK', bones: [
      { name: 'root', head: [0, 0, -0.5], tail: [0, 0, 0.5] },
      { name: 'hip', head: [0, 0, 0.5], tail: [0, 0, 1.25], parent: 'root', connected: true },
    ] });
    await call('bind_to_armature', { armatureId: rig.id, meshIds: [body.id, skirt.id], method: 'AUTOMATIC' });
    await call('set_keyframes', { targetId: rig.id, interpolation: 'LINEAR', fps: 24, frameStart: 1, frameEnd: 12, previewFrame: 1, keyframes: [
      { frame: 1, bone: 'hip', rotation: [0, -8, -10] },
      { frame: 6, bone: 'hip', rotation: [0, 8, 10] },
      { frame: 12, bone: 'hip', rotation: [0, -8, -10] },
    ] });
    await call('configure_cloth', { id: skirt.id, pinVertices: skirtGeometry.pinVertices, collisionIds: [body.id], quality: 3, mass: 0.3, airDamping: 1, tensionStiffness: 15, compressionStiffness: 15, shearStiffness: 8, bendingStiffness: 0.5, damping: 5, selfCollision: false, frameStart: 1, frameEnd: 12 });
    const baked = await call('bake_cloth', { id: skirt.id, frameStart: 1, frameEnd: 12, previewFrame: 12 });
    assert.equal(baked.baked, true);
    const saved = await call('save_document', {});
    assert.equal(saved.animation_count, 1);
    assert.equal(saved.cloth_count, 1);
    assert.equal(saved.baked_cloth_count, 1);
    const summary = await call('get_document_summary', {});
    assert.equal(summary.objects.find(obj => obj.id === rig.id).animation.keyframes, 3);
    assert.equal(summary.objects.find(obj => obj.id === skirt.id).cloth.baked, true);
    const preview = await readBlenderPreview(directory, session.modelFile);
    assert.ok(preview.objects.some(obj => obj.name === '验证布料裙摆'));
  } finally {
    await mcp.close();
  }
  const file = path.join(directory, session.modelFile);
  await verifySavedBlend(file);
  console.log(JSON.stringify({ passed: true, modelFile: file, animationFrames: 12, clothBaked: true }));
} finally {
  child?.kill();
}
