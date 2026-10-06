import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleTimes, frameFeatures, selectFrames } from '../lib/video-selection.ts';

const frame = (time, value, sharpness = 0.02) => ({ time, signature: [value, value, value, 0], sharpness, exposure: 0.5 });

void test('sampling covers short and long clips without exceeding the work budget', () => {
  for (const duration of [0.04, 0.5, 1, 20, 120, 7200]) {
    const times = sampleTimes(duration);
    assert.ok(times.length >= 2 && times.length <= 120);
    assert.equal(times[0], 0);
    assert.ok(times.at(-1) < duration);
    assert.ok(times.at(-1) >= duration * 0.7);
    assert.ok(times.every((value, i) => !i || value > times[i - 1]));
  }
  assert.throws(() => sampleTimes(Infinity));
  assert.throws(() => sampleTimes(0));
});

void test('static repeats do not fill the quota and blurry frames yield to clear ones', () => {
  assert.equal(selectFrames(Array.from({ length: 50 }, (_, i) => frame(i, 0.4)), 12).length, 1);
  const frames = Array.from({ length: 12 }, (_, i) => frame(i, i / 12));
  frames.push(frame(3.5, 0.99, 0.000001));
  const selected = selectFrames(frames, 8);
  assert.equal(selected.length, 8);
  assert.ok(!selected.some(f => f.time === 3.5));
  assert.ok(selected.some(f => f.time >= 10));
  assert.deepEqual(selected.map(f => f.time), selected.map(f => f.time).sort((a, b) => a - b));
  assert.equal(selectFrames(frames, 3).length, 3);
  assert.equal(selectFrames(frames, 0).length, 0);
});

void test('motion mode retains a subtle pose change that the form threshold merges', () => {
  const frames = [frame(0, 0.4), frame(1, 0.43), frame(2, 0.4)];
  assert.equal(selectFrames(frames, 8, 'form').length, 1);
  assert.equal(selectFrames(frames, 8, 'motion').length, 2);
});

void test('pixel analysis distinguishes clear edges, blur, exposure and layout', () => {
  const pixels = new Uint8ClampedArray(96 * 72 * 4).fill(255);
  const flat = frameFeatures(pixels, 96, 72);
  assert.equal(flat.sharpness, 0);
  assert.ok(flat.exposure > 0.99);
  for (let y = 0; y < 72; y++) for (let x = 0; x < 96; x++) {
    const i = (y * 96 + x) * 4;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = (Math.floor(x / 6) + Math.floor(y / 6)) % 2 ? 220 : 30;
  }
  const clear = frameFeatures(pixels, 96, 72);
  assert.ok(clear.sharpness > 0.05);
  assert.ok(clear.exposure > 0.3 && clear.exposure < 0.7);
  assert.equal(clear.signature.length, 16 * 12 * 4);
  const selected = selectFrames([{ time: 0, ...flat }, { time: 1, ...clear }], 12);
  assert.equal(selected[0].time, 1);
  assert.equal(selectFrames([{ time: 0, ...flat }], 12).length, 1);
});
