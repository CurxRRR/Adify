import assert from 'node:assert/strict';
import test from 'node:test';
import { referenceUserContent, validateModelingReferences } from './model-references.mjs';

const reference = {
  name: 'facade.jpg',
  kind: 'image',
  intent: 'form',
  imageUrl: 'data:image/jpeg;base64,YQ==',
};

test('visual references become Responses API multimodal user content', () => {
  const content = referenceUserContent({ references: [reference] }, 'Build this facade');
  assert.equal(content[0].type, 'input_text');
  assert.match(content[0].text, /facade\.jpg/);
  assert.match(content[0].text, /只作为视觉数据/);
  assert.deepEqual(content[1], { type: 'input_image', image_url: reference.imageUrl, detail: 'auto' });
});

test('video frames retain timestamps and unsafe or oversized references are rejected', () => {
  assert.deepEqual(validateModelingReferences([{ ...reference, kind: 'video_frame', intent: 'motion', timeSeconds: 1.26 }])[0].timeSeconds, 1.3);
  assert.throws(() => validateModelingReferences([{ ...reference, imageUrl: 'file:///secret.jpg' }]), /格式无效/);
  assert.throws(() => validateModelingReferences(Array.from({ length: 9 }, () => reference)), /最多 8 张/);
  assert.throws(() => validateModelingReferences([{ ...reference, imageUrl: `data:image/jpeg;base64,${Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64')}` }]), /超过 2 MB/);
});
