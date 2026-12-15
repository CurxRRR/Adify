import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type GestureCommand = { kind: 'rotate'; dx: number; dy: number } | { kind: 'zoom'; amount: number };
export type HandSample = { name: string; score: number; x: number; y: number };

// Require a stable gesture; losing the hand immediately clears movement history.
export function createGestureController() {
  let previous: HandSample | undefined;
  let since = 0;
  let lastTime = 0;
  return (sample: HandSample | undefined, now: number): GestureCommand | undefined => {
    const dt = Math.min(Math.max(now - lastTime, 0), 100) / 1000;
    lastTime = now;
    if (!sample || sample.score < 0.7 || !Number.isFinite(sample.x) || !Number.isFinite(sample.y)) { previous = undefined; return; }
    const old = previous;
    previous = sample;
    if (!old || old.name !== sample.name) { since = now; return; }
    if (now - since < 250) return;
    if (sample.name === 'Open_Palm') {
      const dx = old.x - sample.x, dy = sample.y - old.y;
      if (Math.abs(dx) > 0.12 || Math.abs(dy) > 0.12) return;
      return { kind: 'rotate', dx: Math.abs(dx) > 0.002 ? dx : 0, dy: Math.abs(dy) > 0.002 ? dy : 0 };
    }
    if (sample.name === 'Thumb_Up' || sample.name === 'Thumb_Down') return { kind: 'zoom', amount: (sample.name === 'Thumb_Up' ? -1 : 1) * dt * 0.8 };
  };
}

export function emitGestureCommand(command: GestureCommand) {
  window.dispatchEvent(new CustomEvent('adify:gesture', { detail: command }));
}

export function bindGestureControls(camera: THREE.PerspectiveCamera, controls: OrbitControls) {
  const receive = (event: Event) => {
    if (!controls.enabled) return;
    const command = (event as CustomEvent<GestureCommand>).detail;
    const offset = camera.position.clone().sub(controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    if (command.kind === 'rotate') {
      spherical.theta -= command.dx * Math.PI * 2;
      spherical.phi += command.dy * Math.PI * 2;
      spherical.makeSafe();
    } else {
      spherical.radius = THREE.MathUtils.clamp(spherical.radius * Math.exp(command.amount), Math.max(controls.minDistance, camera.near * 2), Math.min(controls.maxDistance, camera.far * 0.4));
    }
    camera.position.copy(controls.target).add(offset.setFromSpherical(spherical));
    controls.update();
  };
  window.addEventListener('adify:gesture', receive);
  return () => window.removeEventListener('adify:gesture', receive);
}
