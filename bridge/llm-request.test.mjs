import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { requestLlmJson, requestLlmResponse } from './llm-request.mjs';

const config = { apiKey: 'test', baseUrl: 'https://example.invalid', model: 'test' };
const hanging = () => async (_url, init) => new Promise((_, reject) => {
  init.signal.addEventListener('abort', () => reject(init.signal.reason ?? new Error('Aborted')), { once: true });
});

await test('transient network failures retry with backoff and eventually succeed', async () => {
  let calls = 0;
  const events = [];
  const response = await requestLlmResponse({
    config, backoffMs: 5,
    emit: (event) => events.push(event),
    payload: { input: [] },
    fetchImpl: async () => {
      calls += 1;
      if (calls < 3) throw new TypeError('fetch failed');
      return Response.json({ status: 'completed' });
    },
  });
  assert.equal(calls, 3);
  assert.equal(response.status, 200);
  assert.ok(events.some((event) => event.phase === 'retrying' && event.text.includes('第 2 次重试')));
});

await test('non-retryable HTTP status fails immediately without retries', async () => {
  let calls = 0;
  await assert.rejects(requestLlmResponse({
    config, backoffMs: 5,
    payload: {},
    fetchImpl: async () => { calls += 1; return new Response('{}', { status: 400 }); },
  }), /AI 接口返回 HTTP 400/);
  assert.equal(calls, 1);
});

await test('retryable HTTP status exhausts retries then reports the status', async () => {
  let calls = 0;
  await assert.rejects(requestLlmResponse({
    config, retries: 1, backoffMs: 5,
    payload: {},
    fetchImpl: async () => { calls += 1; return new Response('{}', { status: 503 }); },
  }), /AI 接口返回 HTTP 503/);
  assert.equal(calls, 2);
});

await test('per-attempt timeouts fall back to the generic message', async () => {
  const keepAlive = setInterval(() => {}, 1000);
  try {
    await assert.rejects(requestLlmResponse({
      config, retries: 1, timeoutMs: 50, backoffMs: 5,
      payload: {},
      fetchImpl: hanging(),
    }), /AI 请求失败或超时；已创建的对象保留/);
  } finally {
    clearInterval(keepAlive);
  }
});

await test('a custom fallback message is used when provided', async () => {
  await assert.rejects(requestLlmResponse({
    config, retries: 0,
    fallbackMessage: 'AI 请求连接失败或超时，请检查接口配置后重试',
    payload: {},
    fetchImpl: async () => { throw new TypeError('fetch failed'); },
  }), /请检查接口配置后重试/);
});

await test('user abort during the backoff wait stops immediately', async () => {
  const controller = new AbortController();
  let calls = 0;
  const promise = requestLlmResponse({
    config,
    signal: controller.signal,
    payload: {},
    fetchImpl: async () => { calls += 1; throw new TypeError('fetch failed'); },
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  controller.abort();
  await assert.rejects(promise, /已停止/);
  assert.equal(calls, 1);
});

await test('user abort before the first attempt rejects without any retries', async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  await assert.rejects(requestLlmResponse({
    config, backoffMs: 5,
    signal: controller.signal,
    payload: {},
    fetchImpl: async () => { calls += 1; throw new TypeError('fetch failed'); },
  }), /已停止/);
  assert.equal(calls, 0);
});

await test('JSON body failures retry the identical serialized payload before returning a result', async () => {
  const sent = [];
  let serializations = 0;
  const result = await requestLlmJson({
    config, backoffMs: 0,
    payload: { toJSON() { serializations += 1; return { input: ['create a box'] }; } },
    fetchImpl: async (_, options) => {
      sent.push(options.body);
      return sent.length === 1 ? new Response('{"output":') : Response.json({ status: 'completed', output: [] });
    },
  });
  assert.equal(result.status, 'completed');
  assert.equal(sent.length, 2);
  assert.equal(sent[0], sent[1]);
  assert.equal(serializations, 1);
});

await test('a stalled body reader is timed out and retried even if it ignores the fetch signal', async () => {
  let calls = 0;
  const signals = [];
  const result = await requestLlmJson({
    config, retries: 1, timeoutMs: 20, backoffMs: 0, payload: {},
    fetchImpl: async (_, options) => {
      calls += 1;
      signals.push(options.signal);
      return calls === 1 ? { ok: true, json: () => new Promise(() => {}) } : Response.json({ output: [] });
    },
  });
  assert.deepEqual(result, { output: [] });
  assert.equal(calls, 2);
  assert.ok(signals[0].aborted);
});

await test('the total budget bounds all attempts, including a fetch adapter that ignores cancellation', async () => {
  let calls = 0;
  const signals = [];
  await assert.rejects(requestLlmJson({
    config, retries: 5, timeoutMs: 1000, totalTimeoutMs: 25, backoffMs: 0, payload: {},
    fetchImpl: (_, options) => { calls += 1; signals.push(options.signal); return new Promise(() => {}); },
  }), /AI 请求失败或超时/);
  assert.equal(calls, 1);
  assert.ok(signals.every(signal => signal.aborted));
});

await test('Retry-After seconds overrides local backoff and the failed body is released', async () => {
  let calls = 0;
  let cancelled = 0;
  const events = [];
  await requestLlmJson({
    config, payload: {}, backoffMs: 1, random: () => 0.5, emit: event => events.push(event),
    fetchImpl: async () => {
      if (++calls > 1) { assert.equal(cancelled, 1); return Response.json({ output: [] }); }
      return { ok: false, status: 429, headers: new Headers({ 'Retry-After': '0.02' }), body: { cancel() { cancelled += 1; } } };
    },
  });
  assert.equal(calls, 2);
  assert.equal(events[0].delayMs, 20);
});

await test('Retry-After HTTP dates are honored and can be cancelled before waiting', async () => {
  const controller = new AbortController();
  let calls = 0;
  let delay;
  const retryAt = new Date(Date.now() + 10000).toUTCString();
  await assert.rejects(requestLlmJson({
    config, payload: {}, signal: controller.signal, backoffMs: 0,
    emit: event => { delay = event.delayMs; controller.abort(); },
    fetchImpl: async () => { calls += 1; return new Response('', { status: 503, headers: { 'Retry-After': retryAt } }); },
  }), /已停止/);
  assert.ok(delay > 8000 && delay <= 10000);
  assert.equal(calls, 1);
});

await test('Retry-After beyond the total budget stops without retrying early', async () => {
  let calls = 0;
  await assert.rejects(requestLlmJson({
    config, payload: {}, totalTimeoutMs: 50, backoffMs: 0,
    fetchImpl: async () => { calls += 1; return new Response('private provider body', { status: 429, headers: { 'Retry-After': '60' } }); },
  }), error => error.message === 'AI 接口返回 HTTP 429');
  assert.equal(calls, 1);
});

await test('user cancellation while reading the body cannot return data or retry', async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(requestLlmJson({
    config, payload: {}, signal: controller.signal, backoffMs: 0,
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, json: () => { controller.abort(); return new Promise(() => {}); } };
    },
  }), /已停止/);
  assert.equal(calls, 1);
});

await test('finished backoffs remove their abort listeners', async () => {
  const controller = new AbortController();
  let calls = 0;
  await requestLlmJson({
    config, payload: {}, signal: controller.signal, backoffMs: 0,
    fetchImpl: async () => { if (++calls < 3) throw new TypeError('connection lost'); return Response.json({ output: [] }); },
  });
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});

await test('exhausted parser failures hide provider response bodies and credentials', async () => {
  const secret = 'test-private-credential';
  await assert.rejects(requestLlmJson({
    config: { ...config, apiKey: secret }, retries: 0, payload: {},
    fetchImpl: async () => new Response(secret),
  }), error => error.message.includes('AI 请求失败或超时') && !error.message.includes(secret));
});

await test('direct retry options are bounded and never cause infinite requests', async () => {
  for (const [retries, expected] of [[1000000, 6], [Infinity, 3], [-5, 1]]) {
    let calls = 0;
    await assert.rejects(requestLlmJson({
      config, payload: {}, retries, backoffMs: 0,
      fetchImpl: async () => { calls += 1; return new Response('', { status: 503 }); },
    }), /HTTP 503/);
    assert.equal(calls, expected);
  }
});
