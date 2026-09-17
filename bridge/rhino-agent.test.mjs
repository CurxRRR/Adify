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
    connect: async () => ({ tools: ['get_document_summary', 'create_object', 'get_object_info', 'modify_object'].map((name) => ({ name, inputSchema: { type: 'object', properties: {} } })),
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
