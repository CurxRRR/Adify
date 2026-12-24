import * as THREE from 'three';
import { previewShape, previewShapeKey } from '@/lib/primitive-geometry';
import type { Part } from '@/lib/primitive-model';

export const paper = '#f4f3ed';
export const viewDirection = new THREE.Vector3(1.25, 0.88, 1.75).normalize();
const unitBox = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
const defaultBox = new THREE.Box3(new THREE.Vector3(-1, -0.3, -1), new THREE.Vector3(1, 1.7, 1));
const { degToRad } = THREE.MathUtils;

export function placePart(object: THREE.Object3D, part: Part) {
  object.position.fromArray(part.position);
  object.scale.fromArray(part.size);
  object.rotation.set(degToRad(part.rotation[0]), degToRad(part.rotation[1]), degToRad(part.rotation[2]));
  object.updateMatrixWorld();
}

export function partBounds(matrix: THREE.Matrix4) {
  return unitBox.clone().applyMatrix4(matrix);
}

export function assemblyBounds(parts: Part[]) {
  if (!parts.length) return defaultBox.clone();
  const bounds = new THREE.Box3();
  const object = new THREE.Object3D();
  for (const part of parts) {
    placePart(object, part);
    bounds.union(partBounds(object.matrixWorld));
  }
  return bounds;
}

export function fitInspectionCamera(camera: THREE.OrthographicCamera, bounds: THREE.Box3, aspect: number, margin = 1.22, direction = viewDirection) {
  const center = bounds.getCenter(new THREE.Vector3());
  const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const distance = Math.max(half.length(), 0.001) * 5;
  camera.position.copy(center).addScaledVector(direction, distance);
  camera.lookAt(center);
  camera.updateMatrixWorld();
  const spanAlong = (axis: number) => {
    const direction = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, axis);
    return Math.abs(direction.x) * half.x + Math.abs(direction.y) * half.y + Math.abs(direction.z) * half.z;
  };
  const height = Math.max(0.001, spanAlong(1), spanAlong(0) / aspect) * margin;
  camera.left = -height * aspect;
  camera.right = height * aspect;
  camera.top = height;
  camera.bottom = -height;
  camera.near = distance / 1000;
  camera.far = distance * 12;
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  return center;
}

const previewGeometries = new Map<string, THREE.BufferGeometry>();
const sunlight = new THREE.Vector3(-0.5, 0.85, 0.65).normalize();
type Polygon = { a: number; b: number; c: number; color: number };
type CpuMesh = { points: THREE.Vector3[]; polygons: Polygon[] };

/** The fallback and timeline use the same solids and pose as WebGL; only tessellation changes. */
export function prepareCpuMeshes(parts: Part[]): CpuMesh[] {
  return parts.map(part => {
    const key = previewShapeKey(part);
    let geometry = previewGeometries.get(key);
    if (!geometry) {
      geometry = previewShape(part);
      if(previewGeometries.size >= 96) previewGeometries.clear();
      previewGeometries.set(key, geometry);
    }
    const object = new THREE.Object3D();
    placePart(object, part);
    const positions = geometry.getAttribute('position');
    const points = Array.from({ length: positions.count }, (_, index) =>
      new THREE.Vector3().fromBufferAttribute(positions, index).applyMatrix4(object.matrixWorld));
    const polygons: Polygon[] = [];
    const indices = geometry.index;
    const normal = new THREE.Vector3();
    const edge = new THREE.Vector3();
    const base = new THREE.Color(part.color);
    const color = new THREE.Color();
    for (let i = 0; i < (indices?.count ?? positions.count); i += 3) {
      const a = indices?.getX(i) ?? i;
      const b = indices?.getX(i + 1) ?? i + 1;
      const c = indices?.getX(i + 2) ?? i + 2;
      normal.subVectors(points[b], points[a]).cross(edge.subVectors(points[c], points[a])).normalize();
      const light = 0.48 + 0.57 * Math.max(0, normal.dot(sunlight)) + 0.12 * Math.max(0, normal.y);
      polygons.push({ a, b, c, color: color.copy(base).multiplyScalar(light).getHex() });
    }
    return { points, polygons };
  });
}

export function screenPoint(point: THREE.Vector3, camera: THREE.Camera, width: number, height: number) {
  const p = point.clone().project(camera);
  p.x = (p.x + 1) * width / 2;
  p.y = (1 - p.y) * height / 2;
  return p;
}

export function gridStep(span: number) {
  const raw = Math.max(0.0001, span / 10);
  const decade = 10 ** Math.floor(Math.log10(raw));
  const ratio = raw / decade;
  return (ratio < 2 ? 1 : ratio < 5 ? 2 : 5) * decade;
}

/** Depth-buffered orthographic rasterization, including interpenetrating solids, without WebGL. */
export function paintCpuScene(ctx: CanvasRenderingContext2D, meshes: CpuMesh[], camera: THREE.Camera, bounds: THREE.Box3, width: number, height: number, grid: boolean) {
  const project = (p: THREE.Vector3) => screenPoint(p, camera, width, height);
  ctx.clearRect(0, 0, width, height);
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const span = Math.max(size.x, size.y, size.z, 0.001);
  const floorY = bounds.min.y - span * 0.003;
  if (grid) {
    const step = gridStep(span);
    const originX = Math.floor(center.x / step) * step;
    const originZ = Math.floor(center.z / step) * step;
    const fade = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.hypot(width, height) / 1.8);
    fade.addColorStop(0, 'rgba(106,103,84,.23)');
    fade.addColorStop(1, 'rgba(106,103,84,0)');
    ctx.strokeStyle = fade;
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    for (let i = -36; i <= 36; i++) {
      for (const transpose of [false, true]) {
        const p = (j: number) => project(new THREE.Vector3(originX + (transpose ? i : j) * step, floorY, originZ + (transpose ? j : i) * step));
        const start = p(-36), end = p(36);
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
      }
    }
    ctx.stroke();
  }
  if (meshes.length) {
    const base = new THREE.Vector3(center.x, floorY, center.z);
    const o = project(base);
    const u = project(base.clone().add(new THREE.Vector3(Math.max(span * 0.09, size.x * 0.78), 0, 0))).sub(o);
    const v = project(base.clone().add(new THREE.Vector3(0, 0, Math.max(span * 0.09, size.z * 0.78)))).sub(o);
    ctx.save();
    ctx.transform(u.x, u.y, v.x, v.y, o.x, o.y);
    const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    shade.addColorStop(0, 'rgba(39,35,30,.23)');
    shade.addColorStop(0.65, 'rgba(39,35,30,.08)');
    shade.addColorStop(1, 'rgba(39,35,30,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  if (!meshes.length) return;
  const rasterWidth = ctx.canvas.width, rasterHeight = ctx.canvas.height;
  const frame = ctx.getImageData(0, 0, rasterWidth, rasterHeight);
  const depths = new Float32Array(rasterWidth * rasterHeight).fill(Infinity);
  const dpiX = rasterWidth / width, dpiY = rasterHeight / height;
  for (const mesh of meshes) {
    const points = mesh.points.map(point => {
      const p = project(point); p.x *= dpiX; p.y *= dpiY; return p;
    });
    for (const polygon of mesh.polygons) {
      const a = points[polygon.a], b = points[polygon.b], c = points[polygon.c];
      const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (area >= -1e-9) continue;
      const left = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
      const top = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
      const right = Math.min(rasterWidth - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
      const bottom = Math.min(rasterHeight - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
      const red = polygon.color >> 16, green = (polygon.color >> 8) & 255, blue = polygon.color & 255;
      const du = (b.y - c.y) / area, dv = (c.y - a.y) / area;
      for (let y = top; y <= bottom; y++) {
        let u = du * (left + 0.5 - c.x) + (c.x - b.x) * (y + 0.5 - c.y) / area;
        let v = dv * (left + 0.5 - c.x) + (a.x - c.x) * (y + 0.5 - c.y) / area;
        for (let x = left; x <= right; x++, u += du, v += dv) {
          const w = 1 - u - v;
          if (u < -1e-7 || v < -1e-7 || w < -1e-7) continue;
          const index = y * rasterWidth + x, z = u * a.z + v * b.z + w * c.z;
          if (z < -1 || z > 1 || z >= depths[index]) continue;
          depths[index] = z;
          const offset = index * 4;
          frame.data[offset] = red;
          frame.data[offset + 1] = green;
          frame.data[offset + 2] = blue;
          frame.data[offset + 3] = 255;
        }
      }
    }
  }
  ctx.putImageData(frame, 0, 0);
}
