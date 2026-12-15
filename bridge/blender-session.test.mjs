import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prepareBlenderSession, resumeBlenderSession, hasBlenderSession } from './blender-session.mjs';

await test('a prepared Blender session can be resumed by its model file', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'adify-session-'));
  try {
    await writeFile(path.join(directory, 'Blender-JOB-ABCD1234.blend.ready.json'), JSON.stringify({ port: 8123 }));
    const child = { pid: 4242, unref() {}, once() {} };
    const session = await prepareBlenderSession({ executable: 'blender.exe', directory, jobId: 'JOB-ABCD1234', launch: () => {
      writeFileSync(path.join(directory, 'Blender-JOB-ABCD1234.blend.ready.json'), JSON.stringify({ port: 8123 }));
      return child;
    } });
    assert.equal(session.modelFile, 'Blender-JOB-ABCD1234.blend');
    assert.equal(session.pid, 4242);
    assert.equal(typeof session.connect, 'function');
    assert.ok(hasBlenderSession());
    const resumed = resumeBlenderSession('Blender-JOB-ABCD1234.blend');
    assert.equal(resumed.modelFile, 'Blender-JOB-ABCD1234.blend');
    assert.equal(resumed.pid, 4242);
    assert.equal(typeof resumed.connect, 'function');
    assert.equal(resumeBlenderSession('other.blend'), null);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test('resuming is refused after the Blender process exits', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'adify-session-'));
  try {
    const modelFile = 'Blender-JOB-EF5678AB.blend';
    await writeFile(path.join(directory, `${modelFile}.ready.json`), JSON.stringify({ port: 8124 }));
    const listeners = {};
    const child = { pid: 5151, unref() {}, once(event, handler) { listeners[event] = handler; } };
    await prepareBlenderSession({ executable: 'blender.exe', directory, jobId: 'JOB-EF5678AB', launch: () => {
      writeFileSync(path.join(directory, `${modelFile}.ready.json`), JSON.stringify({ port: 8124 }));
      return child;
    } });
    assert.ok(resumeBlenderSession(modelFile));
    listeners.exit();
    assert.equal(resumeBlenderSession(modelFile), null);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test('an existing blend file is opened in place and preserved as a continued session', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'adify-existing-session-'));
  try {
    const modelFile = '人物模型.blend';
    await writeFile(path.join(directory, modelFile), 'fixture blend');
    await writeFile(path.join(directory, `${modelFile}.ready.json`), JSON.stringify({ port: 8125 }));
    let launched;
    const child = { pid: 6262, unref() {}, once() {} };
    const session = await prepareBlenderSession({
      executable: 'blender.exe', directory, modelFile,
      launch: (executable, args, options) => {
        launched = { executable, args, options };
        writeFileSync(path.join(directory, `${modelFile}.ready.json`), JSON.stringify({ port: 8125 }));
        return child;
      },
    });
    assert.equal(session.modelFile, modelFile);
    assert.equal(session.continued, true);
    assert.equal(launched.executable, 'blender.exe');
    assert.ok(launched.args.includes(path.join(directory, modelFile)));
    assert.ok(!launched.args.includes('--factory-startup'));
    assert.equal(launched.options.env.ADIFY_BLENDER_EXISTING, '1');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
