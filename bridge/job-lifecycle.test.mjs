import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createJob, getJobs, cancelJob } from './server.mjs';

await test('duplicate requests share one execution and completed result', async () => {
  let finish;
  let calls = 0;
  const gate = new Promise(resolve => { finish = resolve; });
  const input = { requestId: randomUUID(), prompt: '创建墙', targets: ['rhino'] };
  const options = { rhinoAgent: async (_, { emit }) => {
    calls++;
    emit({ phase: 'result', text: '墙已创建' });
    await gate;
    return { status: 'executed', executedCount: 1, message: '完成' };
  } };
  const first = createJob(input, options);
  const second = createJob(input, options);
  assert.equal(calls, 1);
  await assert.rejects(createJob({ ...input, prompt: '其他指令' }, options), /不同指令/);
  const progress = getJobs({ requestId: input.requestId, afterSequence: 1 });
  assert.equal(progress.length, 1);
  assert.deepEqual(progress[0].events.map(event => event.sequence), [2]);
  finish();
  assert.equal(await first, await second);
  const result = await createJob(input, options);
  assert.equal(calls, 1);
  assert.equal(result.status, 'executed');
  assert.ok(result.durationMs >= 0);
  assert.equal(getJobs({ requestId: input.requestId, afterSequence: 3 })[0].events.length, 0);
  assert.equal(getJobs({ requestId: input.requestId, afterSequence: 3 })[0].code, undefined);
  assert.equal(getJobs({ requestId: randomUUID() }).length, 0);
});

await test('cancellation during startup prevents launching the agent', async () => {
  let finishStartup;
  let calls = 0;
  const input = { requestId: randomUUID(), prompt: '启动时停止', targets: ['blender'] };
  const task = createJob(input, {
    prepareBlender: () => new Promise(resolve => { finishStartup = resolve; }),
    blenderAgent: async () => { calls++; return { status: 'executed' }; },
  });
  const job = getJobs({ requestId: input.requestId })[0];
  assert.equal(cancelJob(job.id).cancelled, true);
  finishStartup({ modelFile: 'partial.blend', connect: () => {} });
  await assert.rejects(task, /已停止/);
  assert.equal(calls, 0);
  const cancelled = getJobs({ requestId: input.requestId })[0];
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.modelFile, 'partial.blend');
  await assert.rejects(createJob(input), /已停止/);
});

await test('planning receives cancellation and cannot report late completion', async () => {
  let release;
  let observedSignal;
  const input = { requestId: randomUUID(), prompt: '停止方案', targets: ['autocad'] };
  const task = createJob(input, { planner: async (_, { signal }) => {
    observedSignal = signal;
    await new Promise(resolve => { release = resolve; });
    return { code: 'late output' };
  } });
  const job = getJobs({ requestId: input.requestId })[0];
  cancelJob(job.id);
  assert.equal(observedSignal.aborted, true);
  release();
  await assert.rejects(task, /已停止/);
  assert.equal(getJobs({ requestId: input.requestId })[0].status, 'cancelled');
});
