import test from 'node:test';
import assert from 'node:assert/strict';
import { createGestureController } from '../lib/gesture-control.ts';

const hand = (name = 'Open_Palm', x = 0.5, score = 0.95) => ({ name, x, y: 0.5, score });
void test('gestures require dwell time and suppress jumps or low confidence', () => {
  const step = createGestureController();
  assert.equal(step(hand(), 0), undefined);
  assert.equal(step(hand(), 100), undefined);
  assert.deepEqual(step(hand('Open_Palm', 0.48), 300), { kind: 'rotate', dx: 0.020000000000000018, dy: 0 });
  assert.equal(step(hand('Open_Palm', 0.9), 380), undefined);
  assert.equal(step(hand('Open_Palm', 0.89, 0.3), 460), undefined);
  assert.equal(step(hand(), 540), undefined);
});
void test('hand loss and fist stop movement; zoom is bounded after long gaps', () => {
  const step = createGestureController();
  step(hand('Thumb_Up'), 0);
  assert.ok(step(hand('Thumb_Up'), 300).amount < 0);
  assert.equal(step(undefined, 400), undefined);
  assert.equal(step(hand('Thumb_Up'), 500), undefined);
  assert.equal(step(hand('Closed_Fist'), 600), undefined);
  assert.equal(step(hand('Closed_Fist'), 1000), undefined);
  step(hand('Thumb_Down'), 1100);
  assert.ok(step(hand('Thumb_Down'), 10000).amount <= 0.081);
});
