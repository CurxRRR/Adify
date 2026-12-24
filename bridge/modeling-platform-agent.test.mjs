import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendModelingPlatforms, validatePlatformRecommendation } from './modeling-platform-agent.mjs';

const statuses = [
  { id: 'rhino', state: 'offline', detail: '可由桌面版启动' },
  { id: 'blender', state: 'connected', detail: '已连接' },
  { id: 'autocad', state: 'setup', detail: '等待适配器' },
];

await test('platform recommendations validate multiple ordered handoffs', () => {
  const result = validatePlatformRecommendation({
    summary: '先精确建模，再渲染',
    recommendations: [
      { id: 'rhino', role: '曲面建模', reason: '需要 NURBS' },
      { id: 'blender', role: '材质渲染', reason: '需要渲染' },
    ],
    workflow: [
      { platformId: 'rhino', action: '建立曲面', handoff: '导出几何' },
      { platformId: 'blender', action: '设置材质', handoff: '' },
    ],
  }, statuses);
  assert.deepEqual(result.recommendations.map(item => item.id), ['rhino', 'blender']);
  assert.equal(result.recommendations[0].executionMode, 'live');
  assert.equal(result.workflow[1].order, 2);
  assert.equal(result.requiresConfirmation, true);
});

await test('platform recommendation rejects duplicates and unknown workflow targets', () => {
  assert.throws(() => validatePlatformRecommendation({ recommendations: [{ id: 'rhino' }, { id: 'rhino' }] }, statuses), /无效或重复/);
  assert.throws(() => validatePlatformRecommendation({ recommendations: [{ id: 'rhino' }], workflow: [{ platformId: 'blender', action: '渲染' }] }, statuses), /工作流引用无效/);
});

await test('platform agent sends task and availability to the configured model', async () => {
  let payload;
  const request = async (_url, options) => {
    payload = JSON.parse(options.body);
    return { ok: true, json: async () => ({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify({ recommendations: [{ id: 'blender', role: '角色动画', reason: '需要骨骼动画' }] }) }] }] }) };
  };
  const result = await recommendModelingPlatforms({ prompt: '创建角色并制作走路动画', designMode: 'character', referenceCount: 2 }, {
    config: { apiKey: 'test', baseUrl: 'https://example.test/v1', model: 'router-model', maxRetries: 0 }, request, statuses,
  });
  assert.equal(payload.model, 'router-model');
  assert.match(payload.input, /创建角色并制作走路动画/);
  assert.match(payload.input, /Blender/);
  assert.doesNotMatch(payload.input, /autocad|solidworks/i);
  assert.deepEqual(result.recommendations.map(item => item.id), ['blender']);
});

await test('plan-only adapters cannot enter a confirmed modeling workflow', () => {
  for (const id of ['autocad', 'solidworks']) {
    assert.throws(() => validatePlatformRecommendation({ recommendations: [{ id: 'brep' }, { id }] }, statuses), /无效或重复/);
  }
});
