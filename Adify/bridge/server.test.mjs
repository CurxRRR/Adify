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

await test('Rhino session jobs activate and save their isolated 3DM file', async () => {
  const calls = [];
  const job = await createJob({
    prompt: '继续会话模型',
    targets: ['rhino'],
    rhinoSession: 'conversation-1',
    rhinoModelFile: 'Rhino-SESSION-ONE.3dm',
  }, {
    prepareRhino: async (input) => {
      calls.push(['prepare', input.rhinoSession, input.rhinoModelFile, input.signal.aborted]);
      return { modelFile: input.rhinoModelFile, continued: true };
    },
    saveRhino: async (input) => calls.push(['save', input.rhinoSession, input.rhinoModelFile, input.signal.aborted]),
    rhinoAgent: async () => ({ status: 'executed', executedCount: 1, message: '已修改' }),
  });
  assert.equal(job.modelFile, 'Rhino-SESSION-ONE.3dm');
  assert.deepEqual(calls, [
    ['prepare', 'conversation-1', 'Rhino-SESSION-ONE.3dm', false],
    ['save', 'conversation-1', 'Rhino-SESSION-ONE.3dm', false],
  ]);
});

await test('visual references reach the modeling agent without being stored in job history', async () => {
  const reference = { name: 'reference.jpg', kind: 'image', intent: 'form', imageUrl: 'data:image/jpeg;base64,YQ==' };
  let received;
  const job = await createJob({ prompt: '按参考图建模', targets: ['rhino'], references: [reference] }, {
    prepareRhino: async () => ({}),
    rhinoAgent: async (input) => {
      received = input.references;
      return { status: 'executed', executedCount: 1, message: '已完成' };
    },
  });
  assert.deepEqual(received, [reference]);
  assert.equal(job.referenceCount, 1);
  assert.equal(Object.hasOwn(job, 'references'), false);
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
