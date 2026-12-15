import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import os from 'node:os';
import path from 'node:path';
import { saveRhinoFile, waitForRhinoState, waitForRhinoDocument } from './rhino-files.mjs';

await test('save waits for an asynchronous replacement instead of returning the old file', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'adify-save-'));
  const file = path.join(directory, 'model.3dm');
  let writer = Promise.resolve();
  try {
    await writeFile(file, 'old model');
    await saveRhinoFile(file, () => {
      writer = delay(30).then(() => writeFile(file, 'new saved model'));
    }, { interval: 5, stableFor: 20, timeout: 1000 });
    assert.equal(await readFile(file, 'utf8'), 'new saved model');
    await assert.rejects(saveRhinoFile(file, () => {}, { interval: 5, timeout: 20 }), /超时/);
  } finally {
    await writer;
    await rm(directory, { recursive: true, force: true });
  }
});

await test('pending document activation is awaited and cancellation is propagated', async () => {
  let checks = 0;
  await waitForRhinoState(() => ++checks >= 3, { interval: 1 });
  assert.equal(checks, 3);
  const controller = new AbortController();
  await assert.rejects(waitForRhinoState(() => {
    controller.abort();
    return false;
  }, { signal: controller.signal }), { name: 'AbortError' });
});

await test('Mac document transitions tolerate a temporarily null ActiveDoc without swallowing other errors', async () => {
  let checks = 0;
  await waitForRhinoDocument(() => {
    if (++checks === 1) throw new Error('Error getting document summary: Communication error with Rhino: Object reference not set to an instance of an object.');
    return true;
  }, { interval: 1 });
  assert.equal(checks, 2);
  await assert.rejects(waitForRhinoDocument(() => { throw new Error('Connection lost'); }), /Connection lost/);
});
