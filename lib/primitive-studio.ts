import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Part, Surface } from './primitive-model';

export const finishes = {
  satin: [0.46, 0.39],
  polished: [0.83, 0.285],
  cast: [0.7, 0.43],
  oxide: [0.74, 0.43],
  rubber: [0.06, 0.58],
  enamel: [0.34, 0.28],
  brass: [0.88, 0.25],
} satisfies Record<Surface['finish'], [number, number]>;

// Softboxes described in directions, rather than camera space, so the reflection
// travels across the model as the user moves. No network or HDR file dependency.
function softboxes() {
  const w = 512,
    h = w / 2;
  const data = new Uint16Array(w * h * 4);
  const panels = [
    [-0.75, 0.93, 0.62, 0.66, 0.29, 5.6, 5.3, 4.95],
    [0.84, 0.45, -0.31, 0.21, 0.61, 3.8, 4.28, 4.85],
    [-0.36, 0.66, -0.78, 0.53, 0.17, 7.2, 6.25, 5.1],
    [-1, 0.12, 0.26, 0.18, 0.48, 2.75, 3, 3.45],
    [0.48, -0.29, 0.98, 0.44, 0.14, 1.18, 1.2, 1.24],
    [-0.1, -0.93, -0.18, 0.51, 0.18, 0.87, 0.81, 0.8],
    [0.87, -0.39, 0.31, 0.12, 0.3, 2.9, 2.28, 1.7],
  ].map(([x, y, z, w, h, r, g, b]) => {
    const normal = new THREE.Vector3(x, y, z).normalize();
    const right = new THREE.Vector3(normal.z, 0, -normal.x).normalize();
    const up = normal.clone().cross(right);
    return { normal, right, up, w, h, r, g, b };
  });
  const dir = new THREE.Vector3();
  for (let y = 0; y < h; y++) {
    const phi = Math.PI * ((y + 0.5) / h - 0.5);
    for (let x = 0; x < w; x++) {
      const theta = 2 * Math.PI * ((x + 0.5) / w - 0.5);
      dir.set(
        Math.cos(phi) * Math.cos(theta),
        Math.sin(phi),
        Math.cos(phi) * Math.sin(theta),
      );
      const base = 0.045 + 0.09 * (dir.y + 1);
      let red = base * 0.93,
        green = base,
        blue = base * 1.12;
      for (const p of panels) {
        const depth = dir.dot(p.normal);
        if (depth <= 0) continue;
        const u = Math.abs(dir.dot(p.right)) / (depth * p.w);
        const v = Math.abs(dir.dot(p.up)) / (depth * p.h);
        const power =
          1 - THREE.MathUtils.smoothstep(Math.max(u, v), 0.75, 1.18);
        red += p.r * power;
        green += p.g * power;
        blue += p.b * power;
      }
      const i = (y * w + x) * 4;
      data[i] = THREE.DataUtils.toHalfFloat(red);
      data[i + 1] = THREE.DataUtils.toHalfFloat(green);
      data[i + 2] = THREE.DataUtils.toHalfFloat(blue);
      data[i + 3] = 0x3c00;
    }
  }
  const texture = new THREE.DataTexture(
    data,
    w,
    h,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Deterministic, tileable grain and pitting at two scales. The same small texture
// serves every casting and tube regardless of how many pieces are in the assembly.
function patina() {
  const n = 512,
    bytes = new Uint8Array(n * n * 4);
  let seed = 32143;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const noise = Float32Array.from({ length: n * n }, random);
  const at = (x: number, y: number) => noise[(x & (n - 1)) + (y & (n - 1)) * n];
  const field = (x: number, y: number, step: number) => {
    const a = x - (x % step),
      b = y - (y % step);
    const u = THREE.MathUtils.smoothstep(x - a, 0, step),
      v = THREE.MathUtils.smoothstep(y - b, 0, step);
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(at(a, b), at(a + step, b), u),
      THREE.MathUtils.lerp(at(a, b + step), at(a + step, b + step), u),
      v,
    );
  };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const j = (x + n * y) * 4;
      bytes[j] = noise[j / 4] * 255;
      const grain =
        0.38 * field(x, y, 16) +
        0.24 * field(x, y, 8) +
        0.18 * field(x, y, 4) +
        0.2 * noise[j / 4];
      bytes[j + 1] = grain * 255;
      bytes[j + 2] = 255 * THREE.MathUtils.smoothstep(grain, 0.705, 0.82);
      bytes[j + 3] = 255;
    }
  const texture = new THREE.DataTexture(bytes, n, n);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export class StudioLight {
  readonly environment = softboxes();
  readonly background = new THREE.Color(0x000000);
  private readonly grain = patina();

  material(part: Part) {
    const finish = part.surface?.finish ?? 'satin';
    const [metalness, roughness] = finishes[finish];
    const mat = new THREE.MeshStandardMaterial({
      color: part.color,
      metalness,
      roughness,
    });
    if (finish === 'satin' || finish === 'rubber') return mat;
    const grain = this.grain;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.studioGrain = { value: grain };
      shader.vertexShader =
        'varying vec3 surfacePoint;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nsurfacePoint=(modelMatrix * vec4(transformed,1.)).xyz;',
        );
      shader.fragmentShader =
        'uniform sampler2D studioGrain; varying vec3 surfacePoint;\n' +
        shader.fragmentShader
          .replace(
            '#include <shadowmap_pars_fragment>',
            '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>',
          )
          .replace(
            '#include <aomap_fragment>',
            `#include <aomap_fragment>
          float studioLight = mix(0.44, 1.0, getShadowMask());
          reflectedLight.indirectDiffuse *= studioLight;
          reflectedLight.indirectSpecular *= studioLight;`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
          vec2 coord = surfacePoint.xy + surfacePoint.z * vec2(-0.514,0.791);
          vec3 finishNoise = texture2D(studioGrain, coord * 0.69).rgb;
          vec3 fleck = texture2D(studioGrain, coord * 0.42).rgb;
          float worn = max(finishNoise.b, fleck.b * 0.36);
          float deviation = finishNoise.r - 0.5;
          diffuseColor.rgb *= 0.72 + finishNoise.g*0.38 + fleck.g*0.18;
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.215,0.196,0.17),worn * 0.42);
          roughnessFactor = clamp(roughnessFactor + deviation * 0.18 + (fleck.g-0.5)*0.08 + worn * 0.08,0.15,0.8);`,
          )
          .replace(
            '#include <normal_fragment_maps>',
            `#include <normal_fragment_maps>
         normal = normalize(normal + vec3(deviation, finishNoise.g - .5, .0)*0.062);`,
          );
    };
    return mat;
  }

  dispose() {
    this.environment.dispose();
    this.grain.dispose();
  }
}

export function bevelCylinder(part: Part, preview = false) {
  const [w, h, d] = part.size;
  const r = Math.min(w, d) / 2;
  const inner = (part.surface?.bore ?? 0) * r;
  const b = Math.min(
    r * 0.15,
    (r - inner) * 0.35,
    h * 0.23,
    part.surface?.bevel ?? Math.min(r * 0.07, 0.019),
  );
  const profile = [new THREE.Vector2(inner ? inner + b : 0, -h * 0.5)];
  const steps = preview ? 1 : 3;
  for (const sign of [-1, 1]) {
    for (let i = 0; i <= steps; i++) {
      const a = (Math.PI / (2 * steps)) * (sign < 0 ? i - steps : i);
      profile.push(
        new THREE.Vector2(
          r - b + b * Math.cos(a),
          sign * (h * 0.5 - b) + b * Math.sin(a),
        ),
      );
    }
  }
  profile.push(new THREE.Vector2(inner ? inner + b : 0, h * 0.5));
  if (inner)
    profile.push(
      new THREE.Vector2(inner, h / 2 - b),
      new THREE.Vector2(inner, -h / 2 + b),
      profile[0].clone(),
    );
  const half = !!part.surface?.half;
  const divisions = part.surface?.hex ? 6 : preview ? 24 : 64;
  const shape = new THREE.LatheGeometry(
    profile,
    divisions,
    half ? Math.PI : 0,
    half ? Math.PI : Math.PI * 2,
  );
  if (half) {
    const n = profile.length;
    const tris = THREE.ShapeUtils.triangulateShape(
      profile.map((p) => p.clone()),
      [],
    );
    const index = Array.from(shape.index!.array);
    for (const [a, b, c] of tris)
      index.push(
        a,
        b,
        c,
        n * divisions + c,
        n * divisions + b,
        n * divisions + a,
      );
    shape.setIndex(index);
  }
  shape.scale(1 / (2 * r), 1 / h, 1 / (2 * r));
  if (!part.surface?.hex) return shape;
  // The six wrench flats must not interpolate their normals into a round stud.
  const faceted = shape.toNonIndexed();
  faceted.computeVertexNormals();
  shape.dispose();
  return faceted;
}

// Join only explicit, touching runs. Each slice stays in its own local frame so
// picking, grouping, and transforms keep their original per-part identities.
function joinRun(run: Part[], output: Map<string, THREE.BufferGeometry>) {
  const radial = 24,
    slices = 5;
  if (run.length < 2) return;
  const points: THREE.Vector3[] = [];
  const rotations: THREE.Quaternion[] = [];
  const diameter = run[0].size[0];
  for (const p of run) {
    if (p.size[0] !== diameter || p.size[2] !== diameter) return;
    const rotation = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(...p.rotation.map(THREE.MathUtils.degToRad)),
    );
    rotations.push(rotation);
    const center = new THREE.Vector3(...p.position);
    const offset = new THREE.Vector3(0, p.size[1] / 2, 0).applyQuaternion(
      rotation,
    );
    const start = center.clone().sub(offset);
    const previous = points.at(-1);
    if (previous) {
      if (
        previous.distanceTo(start) > diameter * 0.48 ||
        previous.distanceTo(center) < 1e-8
      )
        return;
      previous.lerp(start, 0.5);
    } else points.push(start);
    points.push(center.add(offset));
  }
  const tube = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(points),
    run.length * slices,
    diameter / 2,
    radial,
    false,
  );
  const count = (slices + 1) * (radial + 1);
  const indices = Array.from(tube.index!.array.slice(0, radial * 6 * slices));
  run.forEach((p, i) => {
    const geo = new THREE.BufferGeometry(),
      from = i * slices * (radial + 1);
    for (const key of ['position', 'normal', 'uv']) {
      const a = tube.getAttribute(key);
      geo.setAttribute(
        key,
        new THREE.BufferAttribute(
          a.array.slice(from * a.itemSize, (from + count) * a.itemSize),
          a.itemSize,
        ),
      );
    }
    geo.setIndex(indices);
    const pose = new THREE.Matrix4().compose(
      new THREE.Vector3(...p.position),
      rotations[i],
      new THREE.Vector3(...p.size),
    );
    geo.applyMatrix4(pose.invert());
    output.set(p.id, geo);
  });
  tube.dispose();
}

/** Presentation geometry is disposable and never replaces the parametric model. */
export function studioGeometry(parts: Part[]) {
  const result = new Map<string, THREE.BufferGeometry>();
  const shared = new Map<string, THREE.BufferGeometry>();
  const runs = new Map<string, Part[]>();
  for (const part of parts) {
    const tag = part.surface?.sweep;
    if (!tag || part.kind !== 'cylinder') continue;
    if (!runs.has(tag)) runs.set(tag, []);
    runs.get(tag)!.push(part);
  }
  for (const run of runs.values()) joinRun(run, result);
  for (const p of parts) {
    if (result.has(p.id) || !p.surface || !['box', 'cylinder'].includes(p.kind))
      continue;
    const [w, h, d] = p.size;
    const key = [
      p.kind,
      w,
      h,
      d,
      p.surface.bevel,
      p.surface.hex,
      p.surface.bore,
      p.surface.half,
    ].join('/');
    let geo = shared.get(key);
    if (!geo) {
      const radius = Math.min(
        p.surface.bevel ?? 0.018,
        Math.min(w, h, d) * 0.455,
      );
      geo =
        p.kind === 'box'
          ? new RoundedBoxGeometry(w, h, d, 3, radius).scale(
              1 / w,
              1 / h,
              1 / d,
            )
          : bevelCylinder(p);
      shared.set(key, geo);
    }
    result.set(p.id, geo);
  }
  return result;
}
