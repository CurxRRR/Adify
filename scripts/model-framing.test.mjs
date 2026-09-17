import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fitModelCamera } from '../lib/model-framing.ts';

await test('all model corners remain in frame for narrow, wide and resized views, including moved and shrinking models', () => {
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
  const directions = [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0.001), new THREE.Vector3(0, 0, 1)];
  const boxes = [
    new THREE.Box3(new THREE.Vector3(-50, -1, -2), new THREE.Vector3(50, 1, 2)),
    new THREE.Box3(new THREE.Vector3(1000, -200, 40), new THREE.Vector3(1001, 500, 90)),
    new THREE.Box3(new THREE.Vector3(1, 2, 3), new THREE.Vector3(1.01, 2.01, 3.01)),
  ];
  for (const box of boxes) for (const direction of directions) for (const aspect of [0.15, 0.64, 1, 4]) {
    camera.aspect = aspect;
    const framing = fitModelCamera(camera, box, direction, 1.35);
    const center = framing.center.clone().project(camera);
    assert.ok(Math.abs(center.x) < 1e-7 && Math.abs(center.y) < 1e-7, 'model center must be at viewport center');
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const projected = new THREE.Vector3(x, y, z).project(camera);
      assert.ok(Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1 && Math.abs(projected.z) < 1, 'every corner must be visible and unclipped');
    }
  }
});

await test('empty models leave the camera unchanged', () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(5, 6, 7);
  assert.equal(fitModelCamera(camera, new THREE.Box3(), new THREE.Vector3(1, 0, 0)), null);
  assert.deepEqual(camera.position.toArray(), [5, 6, 7]);
});
