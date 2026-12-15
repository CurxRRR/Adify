import test from 'node:test';
import assert from 'node:assert/strict';
import { runBlenderAgent } from './blender-agent.mjs';
import { runRhinoAgent } from './rhino-agent.mjs';
import { serializeToolResult, toolPayload } from './agent-loop.mjs';

const final = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '已完成' }] };
const action = (id, name = 'create_object', args = { type: 'BOX', name: id }) => ({ type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) });
const text = (payload) => ({ content: [{ type: 'text', text: JSON.stringify(payload) }] });
function fixture(outputs, override = {}) {
  const calls = [], requests = [], events = [];
  let activeCalls = 0, maxActive = 0, closed = false;
  return { calls, requests, events, maxActive: () => maxActive, closed: () => closed, options: {
    config: { apiKey: 'test', baseUrl: 'https://example.invalid', model: 'test' },
    emit: event => events.push(event),
    connect: async (options) => {
      override.connect?.(options);
      return {
        tools: ['get_document_summary', 'get_object_info', 'create_object', 'modify_object', 'save_document'].map(name => ({ name, inputSchema: { type: 'object', properties: {} } })),
        close: async () => { closed = true; },
        call: async (name, args, options) => {
          calls.push({ name, args, options });
          maxActive = Math.max(maxActive, ++activeCalls);
          try {
            await Promise.resolve();
            return override.call ? await override.call(name, args, options) : text(name === 'create_object' ? { success: true, id: args.name } : { saved: true, object_count: 4 });
          } finally { activeCalls--; }
        },
      };
    },
    request: async (_, options) => {
      requests.push(JSON.parse(options.body));
      const output = outputs.shift();
      return Response.json(Array.isArray(output) ? { status: 'completed', output } : output || { status: 'completed', output: [final] });
    },
  } };
}

for (const { target, run } of [{ target: 'Rhino', run: runRhinoAgent }, { target: 'Blender', run: runBlenderAgent }]) {
  void test(`${target}: four independent creates use two API turns instead of five, with strictly serial writes`, async () => {
    const actions = ['one', 'two', 'three', 'four'].map(id => action(id));
    const batched = fixture([actions, [final]]);
    const single = fixture(actions.map(item => [item]).concat([[final]]));
    const batchedResult = await run({ prompt: '创建四个独立立方体' }, batched.options);
    const singleResult = await run({ prompt: '创建四个独立立方体' }, single.options);
    assert.equal(batched.requests.length, 2);
    assert.equal(single.requests.length, 5);
    assert.equal(batched.maxActive(), 1);
    assert.equal(batchedResult.executedCount, 4);
    assert.deepEqual(batchedResult.objectIds, singleResult.objectIds);
    assert.deepEqual(batched.calls.filter(call => call.name === 'create_object').map(call => call.args.name), ['one', 'two', 'three', 'four']);
    assert.equal(batched.requests[1].input.filter(item => item.type === 'function_call_output').length, 4);
    assert.ok(batched.closed());
  });

  void test(`${target}: invalid later arguments prevent every write in the batch and can be corrected`, async () => {
    const f = fixture([[action('unused'), action('invalid', 'create_object', null)], [action('repaired')], [final]]);
    const result = await run({ prompt: '创建' }, f.options);
    assert.equal(result.executedCount, 1);
    assert.deepEqual(f.calls.filter(call => call.name === 'create_object').map(call => call.args.name), ['repaired']);
    assert.equal(f.requests[1].input.filter(item => item.type === 'function_call_output').length, 2);
    assert.match(f.requests[1].input.find(item => item.call_id === 'unused' && item.type === 'function_call_output').output, /未执行/);
  });

  void test(`${target}: a failed batch operation skips the remainder and only corrected calls are executed`, async () => {
    const f = fixture([[action('first'), action('bad'), action('skipped')], [action('remaining')], [final]], {
      call: (name, args) => name === 'create_object' && args.name === 'bad'
        ? { isError: true, content: [{ type: 'text', text: 'Invalid dimensions; no object created' }] }
        : text(name === 'create_object' ? { success: true, id: args.name } : { saved: true, object_count: 2 }),
    });
    const result = await run({ prompt: '创建' }, f.options);
    assert.equal(result.executedCount, 2);
    assert.deepEqual(f.calls.filter(call => call.name === 'create_object').map(call => call.args.name), ['first', 'bad', 'remaining']);
    const skipped = f.requests[1].input.find(item => item.type === 'function_call_output' && item.call_id === 'skipped');
    assert.match(skipped.output, /未执行/);
  });

  void test(`${target}: a completed write followed by failed or skipped steps cannot be reported as complete`, async () => {
    const call = (name, args) => name === 'modify_object'
      ? { isError: true, content: [{ type: 'text', text: 'Invalid dimensions; nothing changed' }] }
      : text(name === 'create_object' ? { id: args.name } : { saved: true, object_count: 1 });
    const failed = action('failed-edit', 'modify_object', { id: 'one' });
    const f = fixture([[action('one')], [failed], [final], [final]], { call });
    await assert.rejects(run({ prompt: '创建' }, f.options), /失败或未执行/);
    assert.equal(f.requests.length, 4);
    assert.ok(f.closed());
    const recovered = fixture([[action('one')], [failed], [final], [action('replacement')], [final]], { call });
    const result = await run({ prompt: '创建' }, recovered.options);
    assert.equal(result.executedCount, 2);
    assert.equal(recovered.calls.filter(item => item.name === 'modify_object').length, 1);
  });

  void test(`${target}: unknown outcome in a batch stops all remaining writes without retries`, async () => {
    const f = fixture([[action('first'), action('uncertain'), action('never')]], {
      call: (name, args) => {
        if (args.name === 'uncertain') throw new Error('socket closed');
        return text(name === 'create_object' ? { id: args.name } : { object_count: 0 });
      },
    });
    await assert.rejects(run({ prompt: '创建' }, f.options), /未确认执行结果/);
    assert.deepEqual(f.calls.filter(call => call.name === 'create_object').map(call => call.args.name), ['first', 'uncertain']);
    assert.equal(f.requests.length, 1);
    assert.ok(f.closed());
  });

  void test(`${target}: explicit unsuccessful mutation payloads cannot be counted as a success or retried`, async () => {
    const f = fixture([[action('one')], [action('edit', 'modify_object', { id: 'one' })], [final]], {
      call: (name, args) => text(name === 'modify_object' ? { success: false, message: 'partial operator failure' } : name === 'create_object' ? { id: args.name } : { object_count: 0 }),
    });
    await assert.rejects(run({ prompt: '创建' }, f.options), /建模操作失败/);
    assert.equal(f.calls.filter(call => call.name === 'modify_object').length, 1);
    assert.equal(f.requests.length, 2);
    assert.ok(f.closed());
  });

  void test(`${target}: repeated call IDs across turns never repeat a mutation`, async () => {
    const f = fixture([[action('one')], [action('one')]]);
    await assert.rejects(run({ prompt: '创建' }, f.options), /重复的工具调用ID/);
    assert.equal(f.calls.filter(call => call.name === 'create_object').length, 1);
    assert.ok(f.closed());
  });

  void test(`${target}: missing and duplicate IDs fail before writing any part of a batch`, async () => {
    for (const output of [[action('one'), action('one')], [{ ...action('one'), call_id: '' }]]) {
      const f = fixture([output]);
      await assert.rejects(run({ prompt: '创建' }, f.options), /工具调用ID/);
      assert.equal(f.calls.filter(call => call.name === 'create_object').length, 0);
    }
  });

  void test(`${target}: incomplete output is repaired without executing the partial response`, async () => {
    const partial = { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [action('partial')] };
    const f = fixture([partial, [action('complete')], [final]]);
    const result = await run({ prompt: '创建' }, f.options);
    assert.equal(result.executedCount, 1);
    assert.deepEqual(result.objectIds, ['complete']);
    assert.equal(f.requests[1].max_output_tokens, 4400);
    assert.ok(!f.requests[1].input.some(item => item.call_id === 'partial'));
    assert.ok(f.events.some(event => event.phase === 'retrying'));
  });

  void test(`${target}: repeated truncation has a bounded recovery budget and preserves earlier writes`, async () => {
    const partial = { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [action('never')] };
    const f = fixture([[action('one')], partial, partial, partial]);
    await assert.rejects(run({ prompt: '创建' }, f.options), /响应不完整/);
    assert.equal(f.requests.length, 4);
    assert.deepEqual(f.requests.map(request => request.max_output_tokens), [2200, 2200, 4400, 8800]);
    assert.equal(f.calls.filter(call => call.name === 'create_object').length, 1);
    assert.ok(f.closed());
  });

  void test(`${target}: a batch cannot create objects before a later unsafe edit is rejected`, async () => {
    const f = fixture([[action('blocked-create'), action('foreign-edit', 'modify_object', { id: 'foreign' })], [action('allowed')], [final]]);
    const result = await run({ prompt: '创建', safeMode: true }, f.options);
    assert.deepEqual(result.objectIds, ['allowed']);
    assert.equal(f.calls.filter(call => call.name === 'modify_object').length, 0);
  });

  void test(`${target}: an incomplete function item is rejected even when the response says completed`, async () => {
    const f = fixture([[{ ...action('partial'), status: 'incomplete' }]]);
    await assert.rejects(run({ prompt: '创建' }, f.options), /响应不完整/);
    assert.equal(f.calls.filter(call => call.name === 'create_object').length, 0);
  });

  void test(`${target}: empty responses after a write do not claim completion and recovery never replays writes`, async () => {
    const f = fixture([[action('one')], [], [action('two')], [final]]);
    const result = await run({ prompt: '创建' }, f.options);
    assert.equal(result.executedCount, 2);
    assert.equal(f.requests.length, 4);
    const stuck = fixture([[action('one')], [], [], []]);
    await assert.rejects(run({ prompt: '创建' }, stuck.options), /连续返回空响应/);
    assert.equal(stuck.calls.filter(call => call.name === 'create_object').length, 1);
    assert.equal(stuck.requests.length, 4);
  });

  void test(`${target}: cancellation propagates into connect and calls and prevents later batch writes`, async () => {
    const controller = new AbortController();
    const f = fixture([[action('one'), action('two')]], {
      connect: options => assert.equal(options.signal, controller.signal),
      call: (name, args, options) => {
        assert.equal(options.signal, controller.signal);
        if (name === 'create_object') controller.abort();
        return text({ id: args.name });
      },
    });
    await assert.rejects(run({ prompt: '创建' }, { ...f.options, signal: controller.signal }), /已停止/);
    assert.equal(f.calls.filter(call => call.name === 'create_object').length, 1);
    assert.ok(f.closed());
  });

  void test(`${target}: operation cap still bounds scene calls when batches are enabled`, async () => {
    const f = fixture([['one', 'two', 'three', 'four'].map(id => action(id)), [action('five'), action('six')]]);
    await assert.rejects(run({ prompt: '创建' }, { ...f.options, maxTurns: 5 }), /5 步执行上限/);
    assert.equal(f.calls.filter(call => call.name === 'create_object').length, 4);
  });
}

void test('MCP output keeps all geometry while removing duplicate text and structured payloads', () => {
  const geometry = { id: 'new-object', bounds: { min: [0, 0, 0], max: [1, 1, 1] }, units: 'meters' };
  for (const structuredContent of [geometry, { result: geometry }, { result: JSON.stringify(geometry) }]) {
    const original = { ...text(geometry), structuredContent };
    const compact = serializeToolResult(original);
    assert.deepEqual(JSON.parse(compact).result, geometry);
    assert.deepEqual(toolPayload(original), geometry);
    assert.ok(compact.length < JSON.stringify(original).length / 2);
  }
  const mismatched = { ...text(geometry), structuredContent: { audit: 'additional content' } };
  assert.deepEqual(JSON.parse(serializeToolResult(mismatched)), mismatched);
  const error = { isError: true, content: [{ type: 'text', text: 'Error: failed' }] };
  assert.deepEqual(JSON.parse(serializeToolResult(error)), error);
});

void test('Blender final verification rejects missing object count instead of reporting success', async () => {
  const f = fixture([[action('one')], [final]], { call: (name, args) => text(name === 'create_object' ? { id: args.name } : { saved: true }) });
  await assert.rejects(runBlenderAgent({ prompt: '创建' }, f.options), /not saved/);
});
