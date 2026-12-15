import test from 'node:test';
import assert from 'node:assert/strict';
import { planModel } from './planner.mjs';
import { describeLlmConfig } from './llm-config.mjs';

const config = { apiKey: 'test-secret', baseUrl: 'https://example.invalid/v1', model: 'gpt-6-astra' };
const input = { prompt: '创建一个杯子', targets: ['blender'] };

await test('planner sends the exact model and collects all text output', async () => {
  const result = await planModel(input, { config, request: async (url, options) => {
    assert.equal(url, `${config.baseUrl}/responses`);
    assert.equal(options.redirect, 'error');
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'gpt-6-astra');
    assert.equal(body.store, false);
    assert.equal(body.input.includes(config.apiKey), false);
    return Response.json({ status: 'completed', model: config.model, output: [{ type: 'reasoning' }, { content: [{ type: 'output_text', text: '方案' }, { type: 'output_text', text: '代码' }] }] });
  } });
  assert.equal(result.code, '方案\n代码');
  assert.equal(JSON.stringify(describeLlmConfig(config)).includes(config.apiKey), false);
});

await test('planner rejects provider errors without disclosing response bodies', async () => {
  await assert.rejects(planModel(input, { config, request: async () => new Response('test-secret', { status: 401 }) }), /HTTP 401/);
});

await test('planner rejects incomplete output', async () => {
  await assert.rejects(planModel(input, { config, request: async () => Response.json({ status: 'incomplete', output: [] }) }), /未返回完整/);
});

await test('Rhino planning validates geometry before execution', async () => {
  const rhinoInput = { ...input, targets: ['rhino'] };
  await assert.rejects(planModel(rhinoInput, { config, request: async () => Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: '{"objects":[{"type":"execute_code"}]}' }] }] }) }), /构件数据无效/);
  const geometry = { summary: '测试墙体', objects: [{ type: 'box', name: '墙', layer: 'Walls', origin: [0, 0, 0], size: [2, 0.2, 3], color: [255, 255, 255] }] };
  const result = await planModel(rhinoInput, { config, request: async () => Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(geometry) }] }] }) });
  assert.deepEqual(result.geometry, geometry);
});
