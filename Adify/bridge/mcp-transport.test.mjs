import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { getEventListeners, once } from 'node:events';
import { createSharedConnector } from './rhino-mcp.mjs';
import { connectBlenderMcp, sendBlenderCommand } from './blender-mcp.mjs';

async function endpointFor(t, handler) {
  const sockets = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.once('close', () => sockets.delete(socket));
    handler(socket);
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
  } catch (error) {
    if (error?.code === 'EPERM' || error?.code === 'EACCES') {
      t.skip(`local TCP listeners are unavailable in this environment (${error.code})`);
      return null;
    }
    throw error;
  }
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => server.close(resolve));
  });
  return { port: server.address().port, token: 'test-token' };
}

void test('cancelled queued calls settle immediately and never reach the modeling connection', async () => {
  const active = Promise.withResolvers();
  const started = Promise.withResolvers();
  const calls = [];
  const connect = createSharedConnector(async () => ({ tools: [],
    call: async name => { calls.push(name); if (name === 'snapshot') { started.resolve(); await active.promise; } return name; },
    close: async () => {},
  }));
  const lease = await connect();
  const first = lease.call('snapshot', {});
  await started.promise;
  const controller = new AbortController();
  const queued = lease.call('create_object', {}, { signal: controller.signal });
  controller.abort(new Error('stop queued write'));
  await assert.rejects(queued, /stop queued write/);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  assert.deepEqual(calls, ['snapshot']);
  active.resolve();
  await first;
  assert.equal(await lease.call('get_object_info', {}), 'get_object_info');
  assert.deepEqual(calls, ['snapshot', 'get_object_info']);
  await lease.close();
});

void test('an interrupted active command blocks subsequent queued commands until reconnect', async () => {
  const started = Promise.withResolvers();
  const calls = [];
  let closes = 0;
  const connect = createSharedConnector(async () => ({ tools: [],
    call: async (name, _, { signal }) => {
      calls.push(name);
      if (name !== 'create_object') return name;
      started.resolve();
      await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    },
    close: async () => { closes++; },
  }));
  const lease = await connect();
  const controller = new AbortController();
  const active = lease.call('create_object', {}, { signal: controller.signal });
  await started.promise;
  const queued = lease.call('modify_object', {});
  controller.abort(new Error('stop active write'));
  await assert.rejects(active, /stop active write/);
  await assert.rejects(queued, /outcome unknown/);
  assert.deepEqual(calls, ['create_object']);
  await lease.close();
  assert.equal(closes, 1);
  const fresh = await connect();
  assert.equal(await fresh.call('get_document_summary', {}), 'get_document_summary');
  await fresh.close();
});

void test('per-call signals do not accumulate listeners on a long-lived agent signal', async () => {
  const controller = new AbortController();
  const signals = new Set();
  const connect = createSharedConnector(async () => ({ tools: [],
    call: async (_, args, { signal }) => {
      assert.notEqual(signal, controller.signal);
      signals.add(signal);
      signal.addEventListener('abort', () => {}); // Models the SDK listener lifetime.
      return args;
    }, close: async () => {},
  }));
  const lease = await connect();
  for (let step = 0; step < 80; step++) {
    assert.deepEqual(await lease.call('get_object_info', { step }, { signal: controller.signal }), { step });
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  }
  assert.equal(signals.size, 80);
  await lease.close();
});

void test('active cancellation blocks queued writes even when the underlying request settles later', async () => {
  const started = Promise.withResolvers();
  const response = Promise.withResolvers();
  const calls = [];
  const connect = createSharedConnector(async () => ({ tools: [],
    call: async name => { calls.push(name); started.resolve(); return response.promise; }, close: async () => {},
  }));
  const lease = await connect();
  const controller = new AbortController();
  const active = lease.call('create_object', {}, { signal: controller.signal });
  await started.promise;
  const queued = lease.call('modify_object', {});
  controller.abort(new Error('stop slow write'));
  await assert.rejects(active, /stop slow write/);
  assert.deepEqual(calls, ['create_object']);
  response.resolve({ content: [] });
  await assert.rejects(queued, /outcome unknown/);
  assert.deepEqual(calls, ['create_object']);
  await lease.close();
});

void test('cancelling a shared startup releases only its own lease', async () => {
  const startup = Promise.withResolvers();
  const started = Promise.withResolvers();
  let closes = 0;
  const connect = createSharedConnector(() => { started.resolve(); return startup.promise; });
  const controller = new AbortController();
  const cancelled = connect({ signal: controller.signal });
  const surviving = connect();
  await started.promise;
  controller.abort(new Error('stop connecting'));
  await assert.rejects(cancelled, /stop connecting/);
  assert.equal(closes, 0);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  startup.resolve({ tools: [], call: async () => 'ready', close: async () => { closes++; } });
  const lease = await surviving;
  assert.equal(await lease.call('read', {}), 'ready');
  await lease.close();
  assert.equal(closes, 1);
});

void test('sole cancelled startup closes its eventual connection before reconnecting', async () => {
  const startup = Promise.withResolvers();
  const started = Promise.withResolvers();
  let creates = 0, closes = 0;
  const connection = { tools: [], call: async () => 'ready', close: async () => { closes++; } };
  const connect = createSharedConnector(() => { creates++; started.resolve(); return creates === 1 ? startup.promise : connection; });
  const controller = new AbortController();
  const cancelled = connect({ signal: controller.signal });
  await started.promise;
  controller.abort(new Error('cancel startup'));
  await assert.rejects(cancelled, /cancel startup/);
  const next = connect();
  assert.equal(creates, 1);
  startup.resolve(connection);
  const lease = await next;
  assert.equal(creates, 2);
  assert.equal(closes, 1);
  await lease.close();
  assert.equal(closes, 2);
});

void test('a new lease observes a close that began in the same event-loop turn', async () => {
  const closing = Promise.withResolvers();
  let creates = 0;
  const connect = createSharedConnector(async () => {
    creates++;
    return { tools: [], call: async () => {}, close: () => closing.promise };
  });
  const lease = await connect();
  const next = connect();
  const closed = lease.close();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(creates, 1);
  closing.resolve();
  await closed;
  const fresh = await next;
  assert.equal(creates, 2);
  await fresh.close();
});

void test('an explicit unknown result stops the ordered connection without replaying commands', async () => {
  const calls = [];
  const unknown = { isError: true, content: [{ type: 'text', text: '{"outcomeUnknown":true}' }] };
  const connect = createSharedConnector(async () => ({ tools: [],
    call: async name => { calls.push(name); return unknown; }, close: async () => {},
  }));
  const lease = await connect();
  const first = lease.call('create_object', {});
  const next = lease.call('modify_object', {});
  assert.equal(await first, unknown);
  await assert.rejects(next, /outcome unknown/);
  assert.deepEqual(calls, ['create_object']);
  await lease.close();
});

void test('Blender handles fragmented UTF-8 responses and removes completed-call listeners', async t => {
  const controller = new AbortController();
  const endpoint = await endpointFor(t, socket => socket.once('data', bytes => {
    const command = JSON.parse(bytes.toString());
    assert.equal(command.token, 'test-token');
    assert.equal(command.name, 'get_document_summary');
    const response = Buffer.from(JSON.stringify({ result: { name: '模型', object_count: 1 } }) + '\n');
    const split = response.indexOf(Buffer.from('模')) + 1;
    socket.write(response.subarray(0, split));
    setImmediate(() => socket.end(response.subarray(split)));
  }));
  if (!endpoint) return;
  const result = await sendBlenderCommand(endpoint, 'get_document_summary', {}, { timeout: 2000, signal: controller.signal });
  assert.deepEqual(result, { result: { name: '模型', object_count: 1 } });
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});

void test('Blender cancellation closes an active socket and detaches its signal listener', { timeout: 5000 }, async t => {
  const received = Promise.withResolvers();
  const closed = Promise.withResolvers();
  const endpoint = await endpointFor(t, socket => {
    socket.once('data', () => received.resolve());
    socket.once('close', () => closed.resolve());
  });
  if (!endpoint) return;
  const controller = new AbortController();
  const call = sendBlenderCommand(endpoint, 'create_object', {}, { timeout: 2000, signal: controller.signal });
  await received.promise;
  controller.abort();
  await assert.rejects(call, /cancelled; outcome unknown/);
  await closed.promise;
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});

void test('Blender enforces a total deadline even while incomplete data keeps arriving', { timeout: 5000 }, async t => {
  let chunks = 0;
  const endpoint = await endpointFor(t, socket => socket.once('data', () => {
    socket.write('{');
    const timer = setInterval(() => { chunks++; socket.write(' '); }, 10);
    socket.once('close', () => clearInterval(timer));
  }));
  if (!endpoint) return;
  await assert.rejects(sendBlenderCommand(endpoint, 'get_document_summary', {}, 150), /timed out; outcome unknown/);
  assert.ok(chunks > 1, 'the peer sent data during the deadline');
});

void test('Blender rejects pre-cancelled and unserializable requests before connecting', async () => {
  const controller = new AbortController();
  controller.abort(new Error('already stopped'));
  await assert.rejects(sendBlenderCommand({ port: -1 }, 'create_object', {}, { signal: controller.signal }), /already stopped/);
  const circular = {};
  circular.self = circular;
  await assert.rejects(sendBlenderCommand({ port: -1 }, 'create_object', circular), /circular/i);
  await assert.rejects(connectBlenderMcp({ port: -1 }, { signal: controller.signal }), /already stopped/);
});

void test('Blender rejects invalid response envelopes instead of reporting empty success', async t => {
  const endpoint = await endpointFor(t, socket => socket.once('data', () => socket.end('null\n')));
  if (!endpoint) return;
  await assert.rejects(sendBlenderCommand(endpoint, 'get_document_summary', {}, 2000), /Invalid Blender response/);
});

void test('MCP cancellation reaches the Blender socket and prevents later queued writes', { timeout: 5000 }, async t => {
  const received = Promise.withResolvers();
  const closed = Promise.withResolvers();
  const commands = [];
  const endpoint = await endpointFor(t, socket => {
    socket.once('data', bytes => { commands.push(JSON.parse(bytes.toString()).name); received.resolve(); });
    socket.once('close', () => closed.resolve());
  });
  if (!endpoint) return;
  const controller = new AbortController();
  const mcp = await connectBlenderMcp(endpoint, { signal: controller.signal });
  t.after(() => mcp.close());
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  const active = mcp.call('create_object', { name: 'box', type: 'BOX' }, { signal: controller.signal });
  await received.promise;
  const queued = mcp.call('modify_object', { id: 'one' });
  controller.abort(new Error('stop modeling'));
  await assert.rejects(active, /stop modeling/);
  await assert.rejects(queued, /outcome unknown/);
  await closed.promise;
  assert.deepEqual(commands, ['create_object']);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});
