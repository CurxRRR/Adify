import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSpatialPlan, planSpatialLayout } from './spatial-plan.mjs';
import { createJob, getJobs, cancelJob } from './server.mjs';

const fixture = () => ({
  title: 'L形住宅', summary: '概念空间，单位米',
  floors: [{ id: 'f1', name: '一层', elevation: 0, height: 3, footprint: [{ x: 0, y: 0, width: 8, depth: 4 }, { x: 0, y: 4, width: 4, depth: 4 }] }],
  blocks: [
    { id: 'a', name: '客厅', function: 'living', floorId: 'f1', x: 0, y: 0, width: 4, depth: 8 },
    { id: 'b', name: '厨房', function: 'service', floorId: 'f1', x: 4, y: 0, width: 4, depth: 4 },
  ],
  relations: [{ from: 'a', to: 'b', kind: 'adjacent', label: '客厅与厨房相邻' }],
  constraints: ['保留L形内院'],
});

await test('validates concave footprint unions and rejects voids, overlap and invalid relationships', () => {
  assert.deepEqual(validateSpatialPlan(fixture()), fixture());
  const invalid = mutate => { const value = fixture(); mutate(value); assert.throws(() => validateSpatialPlan(value), /几何关系方案无效/); };
  invalid(p => { p.blocks[0].width = 8; }); // Bounding box fits but the courtyard does not.
  invalid(p => { p.blocks[1].x = 3; });
  invalid(p => { p.blocks[1].width = NaN; });
  invalid(p => { p.blocks[1].id = 'a'; });
  invalid(p => { p.relations[0].to = 'missing'; });
  invalid(p => { p.relations[0].kind = 'vertical'; });
  invalid(p => { p.blocks[1].x = 5; p.blocks[1].width = 3; });
  invalid(p => { p.floors[0].height = 0; });
});

await test('plan request includes references and previous plan, rejects incomplete output', async () => {
  let payload;
  const request = async (_url, options) => {
    payload = JSON.parse(options.body);
    return new Response(JSON.stringify({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify({ applicable: true, plan: fixture() }) }] }] }));
  };
  const config = { apiKey: 'test', model: 'test', baseUrl: 'https://example.test/v1', maxRetries: 0 };
  const reference = { name: 'house.jpg', kind: 'image', intent: 'form', imageUrl: 'data:image/jpeg;base64,YQ==' };
  assert.deepEqual(await planSpatialLayout({ prompt: '修改厨房', previousSpatialPlan: fixture(), references: [reference] }, { config, request }), fixture());
  assert.match(JSON.stringify(payload.input), /previousPlan/);
  assert.match(JSON.stringify(payload.input), /input_image/);
  await assert.rejects(planSpatialLayout({ prompt: '房屋' }, { config, request: async () => new Response(JSON.stringify({ status: 'incomplete', output: [] })) }), /几何关系方案无效/);
});

await test('models first, then publishes the spatial plan without changing the completed model', async () => {
  const plan = fixture();
  const sequence = [];
  const job = await createJob({ prompt: '建L形房屋', targets: ['rhino'], spatialDiagram: true, previousSpatialPlan: plan }, {
    spatialPlanner: async (input) => {
      sequence.push('spatial');
      assert.deepEqual(input.previousSpatialPlan, plan);
      const finalizing = getJobs().find(j => j.prompt === '建L形房屋');
      assert.equal(finalizing.status, 'finalizing');
      assert.equal(finalizing.spatial.status, 'planning');
      return plan;
    },
    rhinoAgent: async input => {
      sequence.push('model');
      const running = getJobs().find(j => j.prompt === '建L形房屋');
      assert.equal(running.spatial.status, 'pending');
      assert.equal(input.prompt, '建L形房屋');
      return { status: 'executed', executedCount: 1, message: '完成' };
    },
  });
  assert.deepEqual(sequence, ['model', 'spatial']);
  assert.equal(job.status, 'executed');
  assert.deepEqual(job.spatial.plan, plan);
});

await test('invalid or cancelled post-model planning preserves the completed model', async () => {
  let modeled = false;
  const invalid = await createJob({ prompt: '无效房屋', targets: ['rhino'], spatialDiagram: true }, {
    spatialPlanner: async () => ({}), rhinoAgent: async () => { modeled = true; return { status: 'executed', executedCount: 1, message: '模型完成' }; },
  });
  assert.equal(modeled, true);
  assert.equal(invalid.status, 'executed');
  assert.equal(invalid.spatial.status, 'error');
  let ready;
  const started = new Promise(resolve => { ready = resolve; });
  const promise = createJob({ prompt: '停止空间规划', targets: ['rhino'], spatialDiagram: true }, {
    spatialPlanner: async (_input, { signal }) => { ready(); await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('已停止')), { once: true })); },
    rhinoAgent: async () => ({ status: 'executed', executedCount: 1, message: '模型完成' }),
  });
  await started;
  const job = getJobs().find(j => j.prompt === '停止空间规划');
  cancelJob(job.id);
  await promise;
  assert.equal(job.status, 'executed');
  assert.equal(job.spatial.status, 'error');
  assert.match(job.spatial.message, /模型已保留/);
});

await test('non-architectural tasks continue without a fabricated diagram', async () => {
  const sequence = [];
  const job = await createJob({ prompt: '杯子', targets: ['autocad'], spatialDiagram: true }, {
    spatialPlanner: async () => { sequence.push('spatial'); return null; },
    planner: async input => { sequence.push('model'); assert.equal(input.prompt, '杯子'); return { code: 'model code' }; },
  });
  assert.deepEqual(sequence, ['model', 'spatial']);
  assert.equal(job.spatial.status, 'not-applicable');
  assert.equal(job.status, 'planned');
});
