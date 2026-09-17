import test from 'node:test';
import assert from 'node:assert/strict';
import { createJob, getJobs, cancelJob } from './server.mjs';

await test('Rhino submissions use the live agent and retain ordered events', async () => {
  const job = await createJob({ prompt: '逐步创建', targets: ['rhino'] }, { planner: async () => { throw new Error('Offline planner must not run'); }, rhinoAgent: async (_, { emit }) => {
    emit({ phase: 'calling', tool: 'create_object', arguments: { name: 'wall' }, text: '创建墙' });
    emit({ phase: 'result', tool: 'create_object', result: '{"id":"wall-id"}', text: '已创建墙' });
    return { status: 'executed', executedCount: 1, objectIds: ['wall-id'], message: '完成' };
  } });
  assert.equal(job.status, 'executed');
  assert.equal(job.modelFile, undefined);
  assert.deepEqual(job.events.map((event) => event.sequence), [1, 2, 3, 4]);
  assert.match(job.code, /wall-id/);
});

await test('cancel stops a live job and another Rhino task is rejected while busy', async () => {
  let started;
  const ready = new Promise((resolve) => { started = resolve; });
  const promise = createJob({ prompt: '取消测试', targets: ['rhino'] }, { rhinoAgent: async (_, { signal }) => {
    started();
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('已停止')), { once: true }));
  } });
  await ready;
  await assert.rejects(createJob({ prompt: '冲突任务', targets: ['rhino'] }), /正在执行其他任务/);
  const job = getJobs().find((item) => item.prompt === '取消测试');
  assert.equal(cancelJob(job.id).cancelled, true);
  await assert.rejects(promise, /已停止/);
  assert.equal(job.status, 'cancelled');
});
