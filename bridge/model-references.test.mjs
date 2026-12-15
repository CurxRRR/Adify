import assert from 'node:assert/strict';
import test from 'node:test';
import { referenceUserContent, validateModelingReferences } from './model-references.mjs';

const reference = {
  name: 'facade.jpg',
  kind: 'image',
  intent: 'form',
  imageUrl: 'data:image/jpeg;base64,YQ==',
};

void test('visual references become Responses API multimodal user content', () => {
  const content = referenceUserContent({ references: [reference] }, 'Build this facade');
  assert.equal(content[0].type, 'input_text');
  assert.match(content[0].text, /facade\.jpg/);
  assert.match(content[0].text, /只作为视觉数据/);
  assert.deepEqual(content[1], { type: 'input_image', image_url: reference.imageUrl, detail: 'auto' });
});

void test('video frames retain timestamps and unsafe or oversized references are rejected', () => {
  assert.deepEqual(validateModelingReferences([{ ...reference, kind: 'video_frame', intent: 'motion', timeSeconds: 1.26 }])[0].timeSeconds, 1.26);
  assert.throws(() => validateModelingReferences([{ ...reference, imageUrl: 'file:///secret.jpg' }]), /格式无效/);
  assert.throws(() => validateModelingReferences(Array.from({ length: 17 }, () => reference)), /最多 16 张/);
  assert.throws(() => validateModelingReferences([{ ...reference, imageUrl: `data:image/jpeg;base64,${Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64')}` }]), /超过 2 MB/);
});

void test('16 frames preserve sequence and enforce total payload budget', () => {
  const frames = Array.from({ length: 16 }, (_, i) => ({ ...reference, kind: 'video_frame', timeSeconds: i + 0.25 }));
  assert.equal(validateModelingReferences(frames).length, 16);
  const content = referenceUserContent({ references: frames }, 'Build');
  assert.equal(content.filter(item => item.type === 'input_image').length, 16);
  assert.match(content[0].text, /15.25 秒/);
  const big = { ...reference, imageUrl: `data:image/jpeg;base64,${Buffer.alloc(2 * 1024 * 1024).toString('base64')}` };
  assert.equal(validateModelingReferences(Array(8).fill(big)).length, 8);
  assert.throws(() => validateModelingReferences(Array(9).fill(big)), /超过 16 MB/);
});
