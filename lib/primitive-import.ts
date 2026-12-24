import { Box3, Color, Line, Matrix4, Mesh, Points, Vector3, type Object3D } from 'three';
import { createProject, commitSnapshot, makePart, setRelation, type Part, type PartGroup, type PrimitiveKind, type Vec3 } from './primitive-model';
import type { RhinoSnapshot } from '../components/rhino-live-view';

type Surface = {
  name: string;
  color: string;
  count: number;
  point: (i: number, target: Vector3) => Vector3;
  indexCount: number;
  index: (i: number) => number;
};
type Fitted = { part: Part; bounds: Box3 };
type Source = { items: Fitted[]; skipped: string[]; warnings: string[] };
const yUp = new Matrix4().makeRotationX(-Math.PI / 2);

// Compare sampled surface points to analytic solids in normalized bounds. Include
// triangle interiors: a cylinder's rim vertices alone also lie on a box's caps.
function classify(samples: Vector3[]) {
  let best: { kind: PrimitiveKind; axis: number; flip: boolean; score: number } = {
    kind: 'box', axis: 1, flip: false,
    score: samples.reduce((sum, p) => sum + 1 - Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)), 0) / samples.length,
  };
  function consider(kind: PrimitiveKind, axis: number, flip: boolean, error: (p: Vector3) => number) {
    const score = samples.reduce((sum, p) => sum + error(p), 0) / samples.length;
    if (score < 0.09 && score + 0.004 < best.score) best = { kind, axis, flip, score };
  }
  consider('sphere', 1, false, p => Math.abs(p.length() - 1));
  for (const axis of [1, 0, 2]) {
    const height = (p: Vector3) => p.getComponent(axis);
    const radius = (p: Vector3) => Math.hypot(p.getComponent((axis + 1) % 3), p.getComponent((axis + 2) % 3));
    consider('cylinder', axis, false, p => {
      const r = radius(p) - 1;
      return r > 0 ? r : Math.min(-r, 1 - Math.abs(height(p)));
    });
    for (const flip of [false, true]) consider('cone', axis, flip, p => {
      const h = height(p) * (flip ? -1 : 1);
      const side = (radius(p) - (1 - h) / 2) / Math.sqrt(1.25);
      return side > 0 ? side : Math.min(-side, h + 1);
    });
    consider('torus', axis, false, p => Math.abs(Math.hypot((radius(p) - .78) / .22, height(p)) - 1) * .5);
  }
  return best;
}

function fit(surface: Surface): Fitted | null {
  if (surface.count < 3 || surface.indexCount < 3) return null;
  const bounds = new Box3();
  const point = new Vector3();
  for (let i = 0; i < surface.count; i++) {
    surface.point(i, point);
    if (![point.x, point.y, point.z].every(Number.isFinite)) return null;
    bounds.expandByPoint(point);
  }
  const size = bounds.getSize(new Vector3());
  if (Math.min(size.x, size.y, size.z) <= size.length() * 1e-7) return null;
  const center = bounds.getCenter(new Vector3());
  const samples: Vector3[] = [];
  const add = (v: Vector3) => samples.push(v.clone().sub(center).divide(size).multiplyScalar(2));
  for (let i = 0; i < surface.count; i += Math.ceil(surface.count / 160)) add(surface.point(i, point));
  const indices = Math.floor(surface.indexCount / 3);
  const centroid = new Vector3();
  for (let i = 0; i < indices; i += Math.ceil(indices / 160)) {
    centroid.set(0, 0, 0);
    for (let j = 0; j < 3; j++) {
      const id = surface.index(i * 3 + j);
      if (!Number.isInteger(id) || id < 0 || id >= surface.count) return null;
      centroid.add(surface.point(id, point));
    }
    add(centroid.multiplyScalar(1 / 3));
  }
  const { kind, axis, flip } = classify(samples);
  const sign = flip ? -1 : 1;
  const rotation: Vec3 = axis === 0 ? [0, 0, -90 * sign] : axis === 2 ? [90 * sign, 0, 0] : [flip ? 180 : 0, 0, 0];
  const localSize: Vec3 = axis === 0 ? [size.y, size.x, size.z] : axis === 2 ? [size.x, size.z, size.y] : size.toArray();
  return { part: makePart(kind, { name: surface.name, color: surface.color, size: localSize, position: center.toArray(), rotation }), bounds };
}

function addSurface(source: Source, surface: Surface) {
  const fitted = fit(surface);
  if (fitted) source.items.push(fitted);
  else source.skipped.push(surface.name + '（无有效体积或网格）');
}

function linkSupports(items: Fitted[]) {
  const parts: Part[] = [];
  // Only infer a support when the lower top face meets a substantial area of
  // the upper footprint. Proximity alone does not imply the objects are linked.
  const byHeight = [...items].sort((a, b) => a.bounds.max.y - b.bounds.max.y);
  for (const { part, bounds } of items) {
    const tolerance = Math.max(Number.EPSILON, (bounds.max.y - bounds.min.y) * .025);
    let left = 0, right = byHeight.length;
    while (left < right) {
      const mid = (left + right) >>> 1;
      if (byHeight[mid].bounds.max.y < bounds.min.y - tolerance) left = mid + 1;
      else right = mid;
    }
    let best: Fitted | undefined, bestScore = 0;
    for (let i = left; i < byHeight.length && byHeight[i].bounds.max.y <= bounds.min.y + tolerance; i++) {
      const candidate = byHeight[i], other = candidate.bounds;
      if (candidate.part.id === part.id || other.min.y >= bounds.min.y) continue;
      const x = Math.min(bounds.max.x, other.max.x) - Math.max(bounds.min.x, other.min.x);
      const z = Math.min(bounds.max.z, other.max.z) - Math.max(bounds.min.z, other.min.z);
      if (x <= 0 || z <= 0) continue;
      const area = (b: Box3) => (b.max.x - b.min.x) * (b.max.z - b.min.z);
      if (x * z < Math.min(area(bounds), area(other)) * .35) continue;
      const score = x * z / (1 + Math.abs(other.max.y - bounds.min.y) / tolerance);
      if (score > bestScore) { best = candidate; bestScore = score; }
    }
    if (best) {
      const type = best.part.rotation.some(n => n !== 0) ? 'attach' : 'stack';
      // Both original fit poses are world-space. Compute just this local edge;
      // no need to solve the entire assembly for every inferred support.
      parts.push(setRelation([best.part, part], part.id, { parentId: best.part.id, type }, true)[1]);
    } else parts.push(part);
  }
  return parts;
}

function finalize(name: string, source: Source) {
  if (!source.items.length) throw new Error('没有可提取的立体网格。' + source.skipped.slice(0, 4).join('、'));
  const initial = createProject(name + ' · 素体');
  const model = { name: initial.snapshots[0].model.name, parts: source.items.map(item => item.part) };
  const description = '从「' + name + '」按网格拟合 ' + model.parts.length + ' 个具名素体。自由曲面以包围方体近似；此副本不改变原文件。'
    + (source.skipped.length ? ' 跳过 ' + source.skipped.length + ' 项：' + source.skipped.join('、') + '。' : '')
    + (source.warnings.length ? ' 读取提示：' + source.warnings.join('；') : '');
  let project = commitSnapshot(initial, initial.snapshots[0].id, model, '提取几何素体', description);
  const parts = linkSupports(source.items);
  const links = parts.filter(p => p.relation).length;
  const groups = inferSupportGroups(parts);
  if (links) {
    project = commitSnapshot(project, project.snapshots[1].id, { ...model, parts }, '推断承托关系',
      '根据高度接触和水平投影重合，推测 ' + links + ' 条承托关系。保留各素体原始姿态，可在构成面板校正。');
    project = commitSnapshot(project, project.snapshots[2].id, { ...model, parts, groups }, '归纳承托群组',
      '每个支座与其直接承托的部件组成一个可校正的群组，共 ' + groups.length + ' 组；没有接触证据的独立部件不自动分组。');
  }
  return { project, links, groups: groups.length, count: parts.length, skipped: source.skipped, warnings: source.warnings };
}

function inferSupportGroups(parts: Part[]): PartGroup[] {
  const dependents = new Map<string, string[]>();
  for (const part of parts) {
    if (!part.relation) continue;
    const id = part.relation.parentId;
    const children = dependents.get(id);
    if (children) children.push(part.id); else dependents.set(id, [part.id]);
  }
  const counts = new Map<string, number>();
  return parts.flatMap(parent => {
    const children = dependents.get(parent.id);
    if (!children) return [];
    const count = (counts.get(parent.name) ?? 0) + 1;
    counts.set(parent.name, count);
    const name = parent.name + '承托组' + (count > 1 ? ' ' + count : '');
    return [{ id:'support-' + parent.id, name, partIds:[parent.id, ...children] }];
  });
}

export function fromLiveSnapshot(snapshot: RhinoSnapshot, name = snapshot.name) {
  const source: Source = { items: [], skipped: snapshot.skipped.map(s => s.id + '（' + s.reason + '）'), warnings: [] };
  for (const [i, object] of snapshot.objects.entries()) {
    const label = object.name || '网格 ' + (i + 1);
    if (object.kind !== 'mesh') { source.skipped.push(label + '（曲线或点）'); continue; }
    const xyz = object.positions;
    const color = '#' + new Color().setRGB(object.color[0] / 255, object.color[1] / 255, object.color[2] / 255, 'srgb').getHexString();
    addSurface(source, { name: label, color, count: Math.floor(xyz.length / 3),
      point: (n, target) => target.set(xyz[n * 3], xyz[n * 3 + 2], -xyz[n * 3 + 1]),
      indexCount: object.indices.length, index: n => object.indices[n],
    });
  }
  return finalize(name || '当前文档', source);
}

/** Parse the original cached 3DM scene, not a normalized wireframe preview clone. */
export function fromRhinoScene(root: Object3D, name: string) {
  const warnings: unknown = root.userData.warnings;
  const source: Source = { items: [], skipped: [], warnings: Array.isArray(warnings)
    ? [...new Set(warnings.map(w => String(w?.message ?? w)))] : [] };
  root.updateWorldMatrix(true, true);
  root.traverse(object => {
    const label = object.name || '对象 ' + (source.items.length + source.skipped.length + 1);
    if (!(object instanceof Mesh)) {
      if (object instanceof Line || object instanceof Points || object.userData.objectType && !object.children.length) source.skipped.push(label + '（非网格）');
      return;
    }
    const position = object.geometry.getAttribute('position');
    if (!position) { source.skipped.push(label + '（没有顶点）'); return; }
    const { index } = object.geometry;
    const mat = Array.isArray(object.material) ? object.material[0] : object.material;
    const color = mat?.color instanceof Color ? '#' + mat.color.getHexString() : '#a6bbb6';
    const transform = yUp.clone().multiply(object.matrixWorld);
    addSurface(source, { name: label, color, count: position.count,
      point: (i, target) => target.fromBufferAttribute(position, i).applyMatrix4(transform),
      indexCount: index?.count ?? position.count, index: i => index ? index.getX(i) : i,
    });
  });
  return finalize(name, source);
}
