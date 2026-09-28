import test from 'node:test';
import assert from 'node:assert/strict';
import { runRhinoAgent } from './rhino-agent.mjs';

const config = { apiKey: 'test', baseUrl: 'https://example.invalid', model: 'gpt-6-astra' };
const textResult = (value) => ({ structuredContent: { result: value }, content: [{ type: 'text', text: JSON.stringify(value) }] });
const functionCall = (name, args, id) => ({ type: 'function_call', name, arguments: JSON.stringify(args), call_id: id, id });
const final = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '已完成' }] };
function fixture(outputs, overrides = {}) {
  const calls = [], requests = [], events = [];
  let closed = false;
  return { calls, requests, events, closed: () => closed, options: {
    config, emit: (event) => events.push(event),
    connect: async () => ({ tools: (overrides.tools || ['get_document_summary', 'create_object', 'get_object_info', 'modify_object']).map((name) => ({ name, inputSchema: { type: 'object', properties: {} } })),
      call: async (name, args) => { calls.push({ name, args }); return overrides.call ? overrides.call(name, args) : textResult(name === 'create_object' ? { success: true, id: 'created-id' } : { object_count: 1 }); },
      close: async () => { closed = true; },
    }),
    request: async (_, options) => { requests.push(JSON.parse(options.body)); return Response.json({ status: 'completed', output: outputs.shift() || [final] }); },
  } };
}
void test('the next model turn receives the real tool result before deciding another operation', async () => {
  const f = fixture([[functionCall('create_object', { type: 'BOX' }, 'call1')], [functionCall('get_object_info', { id: 'created-id' }, 'call2')], [final]]);
  const result = await runRhinoAgent({ prompt: '创建', safeMode: true }, f.options);
  assert.equal(result.status, 'executed');
  assert.equal(result.executedCount, 1);
  assert.equal(f.calls[1].name, 'create_object');
  assert.equal(f.calls[2].args.id, 'created-id');
  assert.match(f.requests[1].input.find((item) => item.type === 'function_call_output').output, /created-id/);
  assert.ok(f.events.find((item) => item.phase === 'calling' && item.tool === 'create_object'));
  assert.ok(f.closed());
});
void test('unknown write outcomes are never retried', async () => {
  const f = fixture([[functionCall('create_object', {}, 'call1')]], { call: async (name) => { if (name === 'create_object') throw new Error('timeout'); return textResult({ object_count: 0 }); } });
  await assert.rejects(runRhinoAgent({ prompt: '创建' }, f.options), /未确认执行结果/);
  assert.equal(f.calls.filter((item) => item.name === 'create_object').length, 1);
  assert.ok(f.closed());
});
void test('safe mode blocks edits to preexisting objects', async () => {
  const f = fixture([[functionCall('modify_object', { id: 'existing-id' }, 'call1')], [final]]);
  await assert.rejects(runRhinoAgent({ prompt: '创建', safeMode: true }, f.options), /没有执行任何/);
  assert.equal(f.calls.filter((item) => item.name === 'modify_object').length, 0);
});
void test('cancel after one write stops subsequent tool calls and closes the MCP session', async () => {
  const controller = new AbortController();
  const f = fixture([[functionCall('create_object', {}, 'call1')]], { call: async (name) => { if (name === 'create_object') controller.abort(); return textResult({ id: 'created-id', success: true }); } });
  await assert.rejects(runRhinoAgent({ prompt: '创建' }, { ...f.options, signal: controller.signal }), /已停止/);
  assert.equal(f.requests.length, 1);
  assert.ok(f.closed());
});
void test('oversized batches cannot write any objects into the scene', async () => {
  const f = fixture([Array.from({ length: 5 }, (_, index) => functionCall('create_object', {}, `call${index}`))]);
  await assert.rejects(runRhinoAgent({ prompt: '创建' }, f.options), /每轮 4 个上限/);
  assert.equal(f.calls.filter((item) => item.name === 'create_object').length, 0);
});

const ghToolNames = [
  'gh_build_graph', 'gh_search_components', 'gh_batch_search_components', 'gh_list_component_categories', 'gh_get_available_components',
  'gh_get_component_type_info', 'gh_batch_get_component_type_info', 'gh_list_components', 'gh_get_component_info', 'gh_add_component',
  'gh_layout_components', 'gh_delete_component', 'gh_update_component', 'gh_clear_canvas', 'gh_connect_components', 'gh_disconnect_components',
  'gh_create_document', 'gh_get_document_info', 'gh_get_canvas_state', 'gh_get_graph', 'gh_clear_graph', 'gh_mutate_graph',
  'gh_set_parameter_value', 'gh_get_parameter_value', 'gh_capture_preview', 'gh_run_solution', 'gh_expire_solution',
];
const ghTools = ['get_document_summary', 'create_object', ...ghToolNames];

void test('Rhino agent exposes Grasshopper tools and tracks components created by batched graph operations', async () => {
  const build = functionCall('gh_build_graph', { components: [{ alias: 'slider', component_name: 'Number Slider' }] }, 'build');
  const mutate = functionCall('gh_mutate_graph', { operations: [
    { op: 'update', target: 'slider-id', new_nickname: 'Input' },
    { op: 'create', alias: 'panel', component_name: 'Panel' },
    { op: 'connect', source: 'slider-id', target: 'panel' },
  ] }, 'mutate');
  const remove = functionCall('gh_delete_component', { instance_id: 'panel-id' }, 'remove');
  const f = fixture([[build], [mutate], [remove], [final]], {
    tools: ghTools,
    call: (name) => {
      if (name === 'get_document_summary') return textResult({ object_count: 0 });
      if (name === 'gh_get_document_info') return textResult({ has_document: true, object_count: 1 });
      if (name === 'gh_build_graph') return textResult({ success: true, graph_id: 'generated-graph', aliases: { slider: 'slider-id' }, groups: [] });
      if (name === 'gh_mutate_graph') return textResult({ success: true, graph_id: 'generated-edit', operations: [{ op: 'update', target_id: 'slider-id' }, { op: 'create', instance_id: 'panel-id' }, { op: 'connect', source_id: 'slider-id', target_id: 'panel-id' }], groups: [] });
      if (name === 'gh_delete_component') return textResult({ deleted_id: 'panel-id' });
      return textResult({});
    },
  });
  const result = await runRhinoAgent({ prompt: '创建并调整 GH 定义', safeMode: true }, f.options);
  const advertised = new Set(f.requests[0].tools.map((tool) => tool.name));
  const byName = (left, right) => left.localeCompare(right);
  assert.deepEqual([...advertised].filter((name) => name.startsWith('gh_')).sort(byName), [...ghToolNames].sort(byName));
  assert.equal(result.executedCount, 3);
  assert.deepEqual(result.objectIds, ['slider-id']);
});

void test('Grasshopper safe mode blocks deleting, clearing, and modifying preexisting canvas content', async () => {
  const unsafeActions = [
    functionCall('gh_delete_component', { instance_id: 'existing-id' }, 'delete'),
    functionCall('gh_clear_canvas', {}, 'clear'),
    functionCall('gh_update_component', { instance_id: 'existing-id', new_nickname: 'Changed' }, 'update'),
    functionCall('gh_mutate_graph', { operations: [{ op: 'delete', target: 'existing-id' }] }, 'mutate'),
    functionCall('gh_layout_components', { component_ids: ['existing-id'] }, 'layout'),
    functionCall('gh_set_parameter_value', { instance_id: 'existing-id', value: 2 }, 'set'),
    functionCall('gh_connect_components', { source_instance_id: 'existing-id', target_instance_id: 'existing-id' }, 'connect'),
    functionCall('gh_expire_solution', { component_ids: ['existing-id'], expire_downstream: false }, 'expire'),
    functionCall('gh_clear_graph', { graph_id: 'existing-graph' }, 'clear-graph'),
  ];
  for (const unsafeAction of unsafeActions) {
    const f = fixture([[unsafeAction], [final], [final]], {
      tools: ghTools,
      call: (name) => textResult(name === 'gh_get_document_info' ? { has_document: true, object_count: 4 } : { object_count: 0 }),
    });
    await assert.rejects(runRhinoAgent({ prompt: '修改现有 GH 文档', safeMode: true }, f.options), /没有执行任何|失败或未执行/);
    assert.equal(f.calls.filter((call) => call.name === unsafeAction.name).length, 0);
  }
});

void test('Grasshopper safe mode permits clearing only a document created by this task', async () => {
  const create = functionCall('gh_create_document', { new_if_missing: true }, 'create-doc');
  const clear = functionCall('gh_clear_canvas', {}, 'clear-new-doc');
  const f = fixture([[create], [clear], [final]], {
    tools: ghTools,
    call: (name) => {
      if (name === 'get_document_summary') return textResult({ object_count: 0 });
      if (name === 'gh_get_document_info') return textResult({ has_document: f.calls.some((call) => call.name === 'gh_create_document'), object_count: 0 });
      if (name === 'gh_create_document') return textResult({ has_document: true, created: true });
      if (name === 'gh_clear_canvas') return textResult({ deleted_count: 0 });
      return textResult({});
    },
  });
  const result = await runRhinoAgent({ prompt: '新建并清空 GH 文档', safeMode: true }, f.options);
  assert.equal(result.executedCount, 2);
  assert.equal(f.calls.filter((call) => call.name === 'gh_clear_canvas').length, 1);
});

void test('Grasshopper edits to existing documents remain available when safe mode is disabled', async () => {
  const update = functionCall('gh_update_component', { instance_id: 'existing-id', new_nickname: 'Changed' }, 'update');
  const f = fixture([[update], [final]], {
    tools: ghTools,
    call: (name) => textResult(name === 'gh_get_document_info' ? { has_document: true, object_count: 1 } : { object_count: 0 }),
  });
  const result = await runRhinoAgent({ prompt: '修改现有 GH 组件', safeMode: false }, f.options);
  assert.equal(result.executedCount, 1);
  assert.equal(f.calls.filter((call) => call.name === 'gh_update_component').length, 1);
});
