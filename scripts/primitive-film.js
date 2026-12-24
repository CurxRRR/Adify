import * as THREE from 'three';
import { primitiveCases } from '../lib/primitive-cases';
import { resolveParts } from '../lib/primitive-model';
import { createPrimitiveGeometry } from '../lib/primitive-geometry';
import { StudioLight, studioGeometry } from '../lib/primitive-studio';

// The film uses exactly the same dimensions, formulas, geometry and world transforms as the editor.
const W = 1280, H = 720, STAGE = 874;
const palettes = {
  r9: { ground: '#141618', ink: '#181c1f', accent: '#ceef36', angle: 0.12, pitch: 0.075 },
  pump: { ground: '#000000', ink: '#151c21', accent: '#9aefdd', angle: 0.46, pitch: 0.275 },
};
// Record only the assemblies touched in each step, rather than listing the entire model.
const stepGroups = new Map(primitiveCases.map(({ id, project }) => {
  const snapshots = new Map(project.snapshots.map(snapshot => [snapshot.id, snapshot]));
  const names = project.snapshots.map(({ parentId, model }) => {
    const previous = snapshots.get(parentId)?.model.parts ?? [];
    const before = new Map(previous.map(part => [part.id, JSON.stringify(part)]));
    const changed = new Set(model.parts.filter(part => before.get(part.id) !== JSON.stringify(part)).map(part => part.id));
    return (model.groups ?? []).filter(group => group.partIds.some(partId => changed.has(partId))).map(group => group.name);
  });
  return [id, names];
}));
const canvas = document.createElement('canvas');
const output = document.createElement('canvas');
const ctx = output.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 130);
const content = new THREE.Group();
const ambient = new THREE.HemisphereLight(0xfff6e3, 0xc7c7c2, 1.8);
scene.add(content, ambient);
let studio;
let shapes = new Map();
const key = new THREE.DirectionalLight(0xfff2da, 2.25);
key.position.set(-5, 9, 6);
key.castShadow = true;
Object.assign(key.shadow.camera, { left: -6.8, right: 6.8, top: 6.8, bottom: -6.8, near: 0.2, far: 33 });
key.shadow.camera.updateProjectionMatrix();
key.shadow.mapSize.set(2048, 2048);
key.shadow.normalBias = 0.009;
key.shadow.bias = -0.00016;
const fill = new THREE.DirectionalLight(0xe4edf4, 0.60);
fill.position.set(4, 3, -5);
scene.add(key, fill);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.MeshStandardMaterial({ roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const geometries = new Map();
const getGeometry = kind => {
  if (!geometries.has(kind)) geometries.set(kind, createPrimitiveGeometry(kind));
  return geometries.get(kind);
};
let selected, palette, snapshots, resolved, meshes, center, finalSize, step, cover, openCovers;
const studyImages = new Map();
const toQuaternion = rotation => new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation.map(THREE.MathUtils.degToRad)));
const font = (px, bold = false) => (bold ? '600 ' : '') + px + 'px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

async function prepare(id, asCover) {
  selected = primitiveCases.find(item => item.id === id);
  palette = palettes[id];
  cover = asCover;
  snapshots = selected.project.snapshots;
  for (const [snapshotId, reference] of Object.entries(selected.references ?? {})) {
    if (studyImages.has(snapshotId)) continue;
    const image = new Image();
    image.src = reference.thumbnail;
    await image.decode();
    studyImages.set(snapshotId, image);
  }
  resolved = snapshots.map(snapshot => resolveParts(snapshot.model.parts));
  for (const material of new Set(content.children.map(mesh => mesh.material))) material.dispose();
  for (const geometry of new Set(shapes.values())) geometry.dispose();
  content.clear();
  step = -1;
  meshes = new Map();
  const bounds = new THREE.Box3();
  const lit = resolved.at(-1).some(part => part.surface);
  if (lit) studio ??= new StudioLight();
  shapes = lit ? studioGeometry(resolved.at(-1)) : new Map();
  ground.visible = !lit;
  scene.environment = lit ? studio.environment : null;
  scene.background = lit ? studio.background : new THREE.Color(palette.ground);
  ambient.intensity = lit ? 0.33 : 1.8;
  fill.intensity = lit ? 1.5 : 0.60;
  key.intensity = lit ? 2.7 : 2.25;
  renderer.toneMapping = lit ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  renderer.toneMappingExposure = lit ? 1.08 : 1;
  const finishes = new Map();
  for (const part of resolved.at(-1)) {
    const key = part.color + ':' + part.surface?.finish;
    if (!finishes.has(key)) finishes.set(key, lit ? studio.material(part) : new THREE.MeshStandardMaterial({ color: part.color, roughness: 0.66, metalness: 0.05 }));
    const mesh = new THREE.Mesh(shapes.get(part.id) ?? getGeometry(part.kind), finishes.get(key));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.set(...part.position);
    mesh.scale.set(...part.size);
    mesh.quaternion.copy(toQuaternion(part.rotation));
    content.add(mesh);
    meshes.set(part.id, mesh);
    mesh.updateMatrixWorld();
    bounds.expandByObject(mesh);
  }
  finalSize = bounds.getSize(new THREE.Vector3());
  center = bounds.getCenter(new THREE.Vector3());
  ground.position.y = bounds.min.y - 0.008;
  ground.material.color.set(palette.ground);
  const width = cover ? 960 : STAGE, height = cover ? 660 : H;
  renderer.setSize(width, height, false);
  output.width = cover ? width : W;
  output.height = height;
}

function configureStep(index) {
  step = index;
  const current = resolved[index === 0 ? resolved.length - 1 : index];
  const previous = new Map((resolved[index - 1] ?? []).map(item => [item.id, item]));
  for (const mesh of content.children) mesh.visible = false;
  current.forEach(part => {
    const mesh = meshes.get(part.id);
    mesh.visible = !(openCovers && part.surface?.cover);
    mesh.material.color.set(part.color);
    mesh.userData = { part, before: previous.get(part.id), end: toQuaternion(part.rotation) };
  });
}

function drawScene(index, progress) {
  const inspect = selected.id === 'pump' && !cover &&
    ((index === 3 || index === 6 || index === 7) && progress < .72 || index === 0 && progress > .54);
  if (step !== index || inspect !== openCovers) {
    openCovers = inspect;
    configureStep(index);
  }
  const transition = THREE.MathUtils.smoothstep(progress, 0, 0.30);
  for (const mesh of content.children) {
    if (!mesh.visible) continue;
    const { part, before, end } = mesh.userData;
    mesh.position.set(...part.position);
    mesh.scale.set(...part.size);
    mesh.quaternion.copy(end);
    if (index > 0 && !cover && transition < 1) {
      if (before) {
        mesh.position.lerp(new THREE.Vector3(...before.position), 1 - transition);
        mesh.scale.lerp(new THREE.Vector3(...before.size), 1 - transition);
        mesh.quaternion.slerp(toQuaternion(before.rotation), 1 - transition);
      } else {
        mesh.position.y += finalSize.y * 0.12 * (1 - transition);
        mesh.scale.multiplyScalar(0.68 + transition * 0.32);
      }
    }
  }
  const time = cover ? 0.52 : (index + progress) / snapshots.length;
  const angle = palette.angle + (time - 0.5) * 0.67;
  const pitch = palette.pitch + (cover ? 0 : Math.cos(time * 2 * Math.PI) * 0.035);
  camera.position.copy(center).addScaledVector(new THREE.Vector3(
    Math.sin(angle) * Math.cos(pitch), Math.sin(pitch), Math.cos(angle) * Math.cos(pitch)), 17);
  camera.lookAt(center);
  const aspect = canvas.width / canvas.height;
  const horizontalSpan = Math.cos(angle) * finalSize.x + Math.sin(angle) * finalSize.z;
  const verticalSpan = finalSize.y * Math.cos(pitch) + Math.sin(pitch) * (finalSize.x * Math.sin(angle) + finalSize.z * Math.cos(angle));
  const half = selected.id === 'r9' ? finalSize.y * (cover ? .55 : .57) : Math.max(horizontalSpan / aspect, verticalSpan) * (cover ? 0.58 : 0.61);
  Object.assign(camera, { left: -half * aspect, right: half * aspect, top: half, bottom: -half });
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  ctx.drawImage(canvas, 0, 0);
}

function line(text, x, y, px, color, bold) {
  ctx.fillStyle = color;
  ctx.font = font(px, bold);
  ctx.fillText(text, x, y);
}

function paragraph(text, x, y, width) {
  ctx.font = font(19);
  let current = '';
  for (const char of text) {
    if (ctx.measureText(current + char).width > width && current) {
      line(current, x, y, 19, '#efede7');
      y += 34;
      current = '';
    }
    current += char;
  }
  line(current, x, y, 19, '#efede7');
  return y + 34;
}

function describe(index, progress) {
  const snap = snapshots[index], left = STAGE + 35, width = W - left - 35;
  const max = snapshots.length - 1;
  ctx.fillStyle = palette.ink;
  ctx.fillRect(STAGE, 0, W - STAGE, H);
  line('ADIFY   /   素体建模案例', left, 60, 18, palette.accent, true);
  line(selected.category + (openCovers ? '   /   内构' : ''), left, 142, 21, '#e2dfd7');
  line(selected.name.split(' / ')[0], left, 208, selected.id === 'pump' ? 25 : 31, '#fffdf6', true);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(left, 249, width, 1);
  const heading = index ? '步骤  ' + String(index).padStart(2, '0') + '  /  ' + String(max).padStart(2, '0') : '成品预览';
  line(heading, left, 307, 18, palette.accent, true);
  line(index ? snap.title : '从空画布开始', left, 364, 30, '#fffdf6', true);
  paragraph(index ? snap.description : selected.subtitle, left, 416, width);
  const referenceImage = studyImages.get(snap.id);
  if (referenceImage) {
    ctx.drawImage(referenceImage, left, 515, 88, 55);
    line('参考样板', left + 104, 548, 16, palette.accent);
  }
  if (index) {
    const count = snap.model.parts.length;
    const previous = snapshots[index - 1].model.parts.length;
    line('素体  ' + String(count).padStart(2, '0') + (count > previous ? '    /    新增 ' + (count - previous) : '    /    形态调整'),
      left, 590, 17, palette.accent);
    const groups = stepGroups.get(selected.id)[index];
    if (groups.length) {
      const label = groups.map(g => g.replace(/^\d+ · /, '')).join(' / ');
      ctx.font = font(16);
      line('涉及群组  ' + (ctx.measureText(label).width > width - 78 ? groups.length + ' 个群组' : label), left, 624, 16, '#efede7');
    }
  }
  const gap = 6, unit = (width - (snapshots.length - 1) * gap) / snapshots.length;
  for (let i = 0; i < snapshots.length; i++) {
    const x = left + i * (unit + gap);
    ctx.fillStyle = 'rgba(255,255,255,0.26)';
    ctx.fillRect(x, 656, unit, 4);
    ctx.fillStyle = '#f8e7c9';
    ctx.fillRect(x, 656, unit * (i < index ? 1 : i === index ? progress : 0), 4);
  }
}

export function frame(index, progress) {
  drawScene(index, progress);
  if (!cover) describe(index, progress);
  return output.toDataURL('image/jpeg', cover ? 0.94 : 0.90).split(',')[1];
}

export { prepare };
export const cases = primitiveCases.map(({ id, subtitle, secondsPerStep, project }) => ({
  id, subtitle, secondsPerStep, count: project.snapshots.length, stepGroups: stepGroups.get(id),
}));
export function documentFor(id) {
  const { project, references } = primitiveCases.find(item => item.id === id);
  return { project, caseId: id, references };
}
