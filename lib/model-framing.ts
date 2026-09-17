import * as THREE from 'three';

/** Fit the complete bounding sphere through both horizontal and vertical fields of view. */
export function fitModelCamera(camera: THREE.PerspectiveCamera, box: THREE.Box3, direction: THREE.Vector3, padding = 1.2) {
  if (box.isEmpty()) return null;
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.01);
  const verticalHalfFov = THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2;
  const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * Math.max(camera.aspect, 0.0001));
  const distance = radius * padding / Math.sin(Math.min(verticalHalfFov, horizontalHalfFov));
  const offset = direction.lengthSq() > 0 ? direction.clone().normalize() : new THREE.Vector3(1, 1, 1).normalize();
  camera.position.copy(center).addScaledVector(offset, distance);
  camera.near = Math.max((distance - radius) / 100, 0.00001);
  camera.far = distance + radius * 4;
  camera.lookAt(center);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return { center, radius, distance };
}
