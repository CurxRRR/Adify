import test from 'node:test';
import assert from 'node:assert/strict';
import { createJob, getJobs, cancelJob, recommendPlatforms } from './server.mjs';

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

await test('architecture floor-plan specialization runs after recognition and before the Rhino modeling agent', async () => {
  const reference = { name: 'floor-plan.jpg', kind: 'image', intent: 'form', imageUrl: 'data:image/jpeg;base64,YQ==' };
  const calls = [];
  let received;
  const job = await createJob({ prompt: '按户型图画平面图', targets: ['rhino'], designMode: 'architecture', references: [reference] }, {
    referenceAnalyzer: async () => ({ text: '识别到外墙和 13550 总尺寸', models: ['vision'] }),
    designAgent: async (input) => {
      calls.push(input);
      return { prompt: `${input.prompt}\nAXIS PLAN READY`, agent: { id: 'architecture-floor-plan', plan: { axes: {} } } };
    },
    rhinoAgent: async input => { received = input; return { status: 'executed', executedCount: 1, message: '完成' }; },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].referenceAnalysis, '识别到外墙和 13550 总尺寸');
  assert.deepEqual(calls[0].references, [reference]);
  assert.match(received.prompt, /AXIS PLAN READY/);
  assert.deepEqual(received.floorPlan, { axes: {} });
  assert.equal(job.agent.id, 'architecture-floor-plan');
  assert.equal(Object.hasOwn(job, 'references'), false);
});

await test('multi-platform jobs run in confirmed order and retain a result for each platform', async () => {
  const calls = [];
  const job = await createJob({ prompt: '先建曲面再渲染', targets: ['rhino', 'blender'], platformPlan: { summary: '分工', workflow: [
    { platformId: 'rhino', action: '建立精确曲面', handoff: '交给渲染阶段' },
    { platformId: 'blender', action: '完成材质渲染' },
  ] } }, {
    prepareRhino: async () => { calls.push('prepare-rhino'); return { modelFile: 'surface.3dm' }; },
    saveRhino: async () => calls.push('save-rhino'),
    rhinoAgent: async input => { calls.push(`agent-${input.targets[0]}`); assert.match(input.prompt, /建立精确曲面/); return { status: 'executed', executedCount: 2, objectIds: ['r1'], message: '曲面完成' }; },
    prepareBlender: async () => { calls.push('prepare-blender'); return { modelFile: 'render.blend', continued: false, connect: async () => {} }; },
    blenderAgent: async input => { calls.push(`agent-${input.targets[0]}`); assert.match(input.prompt, /完成材质渲染/); return { status: 'executed', executedCount: 3, objectIds: ['b1'], message: '渲染完成' }; },
  });
  assert.deepEqual(calls, ['prepare-rhino', 'agent-rhino', 'save-rhino', 'prepare-blender', 'agent-blender']);
  assert.equal(job.status, 'executed');
  assert.equal(job.executedCount, 5);
  assert.deepEqual(job.modelFiles, ['surface.3dm', 'render.blend']);
  assert.deepEqual(job.platformResults.map(result => result.target), ['rhino', 'blender']);
  assert.match(job.message, /Rhino、Blender/);
});

await test('platform recommendation waits for confirmation data and preserves availability', async () => {
  let received;
  const result = await recommendPlatforms({ prompt: '制作机械零件', preferredTargets: ['blender'] }, {
    config: { apiKey: 'fixture' },
    statuses: [{ id: 'brep', state: 'connected', detail: 'ready' }],
    router: async (input, options) => {
      received = { input, statuses: options.statuses };
      return { requiresConfirmation: true, recommendations: [{ id: 'brep' }] };
    },
  });
  assert.equal(received.input.prompt, '制作机械零件');
  assert.equal(received.statuses[0].id, 'brep');
  assert.equal(result.requiresConfirmation, true);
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
