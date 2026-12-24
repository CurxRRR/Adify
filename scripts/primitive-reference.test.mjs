import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzePixels, transferFeatures } from '../lib/primitive-reference.ts';
import { makePart } from '../lib/primitive-model.ts';

await test('reference features measure the foreground, not the enclosing image', () => {
  const width = 60,
    height = 40;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 5; y < 35; y++) {
    for (let x = 18; x < 42; x++)
      pixels.set([170, 100, 80, 255], (y * width + x) * 4);
  }
  const features = analyzePixels(pixels, width, height);
  assert.equal(features.aspect, 24 / 30);
  assert.equal(features.color, '#aa6450');
  assert.equal(features.silhouette, 'box');
  assert.equal(features.orientation, null);
  assert.throws(
    () => analyzePixels(new Uint8ClampedArray(16), 2, 2),
    /可见像素/,
  );
});

await test('a proportion transfer changes the evaluated width without breaking other bindings or the source snapshot', () => {
  const part = makePart('cylinder', {
    size: [1, 2, 1],
    parametric: true,
    color: '#000000',
    formulas: { w: 'baseW * 4', d: 'baseD' },
  });
  const result = transferFeatures(
    part,
    { ...part, size: [4, 2, 1] },
    { color: '#ffffff', aspect: 1, silhouette: 'sphere' },
    ['color', 'proportion', 'shape'],
    0.5,
  );
  assert.deepEqual(result.size, [3, 2, 1]);
  assert.equal(result.color, '#808080');
  assert.equal(result.kind, 'sphere');
  assert.deepEqual(result.formulas, { d: 'baseD' });
  assert.equal(part.formulas.w, 'baseW * 4');
});
