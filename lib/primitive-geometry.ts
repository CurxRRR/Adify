import * as THREE from 'three';
import type { Part, PrimitiveKind } from './primitive-model';
import { bevelCylinder } from './primitive-studio';

export function previewShapeKey(p: Part) {
  const s = p.surface;
  return p.kind === 'cylinder' && (s?.bore || s?.hex || s?.half)
    ? [p.kind, s.bore, s.hex, s.half].join('/')
    : p.kind;
}

export function previewShape(p: Part) {
  return previewShapeKey(p) !== p.kind
    ? bevelCylinder(
        { ...p, size: [1, 1, 1], surface: { ...p.surface!, bevel: 0.012 } },
        true,
      )
    : createPrimitiveGeometry(p.kind, true);
}

/** Centered, unit-size solids. Scale in local axes, then rotate (XYZ) and translate. */
export function createPrimitiveGeometry(
  kind: PrimitiveKind,
  preview = false,
): THREE.BufferGeometry {
  const segments = preview ? 20 : 64;
  switch (kind) {
    case 'box':
      return new THREE.BoxGeometry(1, 1, 1);
    case 'sphere':
      return new THREE.SphereGeometry(0.5, segments, preview ? 12 : 32);
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, segments);
    case 'cone':
      return new THREE.ConeGeometry(0.5, 1, segments);
    case 'torus': {
      const geometry = new THREE.TorusGeometry(
        0.39,
        0.11,
        preview ? 8 : 24,
        segments,
      );
      geometry.rotateX(Math.PI / 2);
      return geometry.scale(1, 1 / 0.22, 1);
    }
  }
}
