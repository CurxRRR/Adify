import test from 'node:test';
import assert from 'node:assert/strict';
import { probeGpt63 } from './gpt63.mjs';
import { readLlmConfig, useVerifiedModel } from './llm-config.mjs';
import {
  canvasCapabilities,
  generateCanvasContent,
  readCanvasConfig,
} from './canvas-ai.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const environment = {
  LLM_API_KEY: 'local-test-only',
  LLM_BASE_URL: 'https://example.invalid/v1',
};
const reply = (model = 'gpt-6.3-astra', stages = 4) => ({
  model,
  status: 'completed',
  output: [
    {
      type: 'function_call',
      name: 'set_pump_stages',
      arguments: JSON.stringify({ stages }),
    },
  ],
});

void test('Astra-only settings share one model, reject substitutions and disable image generation', async () => {
  const model = 'gpt-6.3-astra';
  const settings = {
    ...environment,
    LLM_MODEL_GENERAL: model,
    LLM_API_PROTOCOL: 'responses',
  };
  assert.equal(readLlmConfig(settings).model, model);
  for (const kind of ['text', 'vision', 'video']) {
    const config = readCanvasConfig(kind, settings);
    assert.equal(config.model, model);
    assert.equal(config.url, 'https://example.invalid/v1/responses');
  }
  assert.equal(canvasCapabilities(settings).image.configured, false);
  let count = 0;
  await assert.rejects(
    generateCanvasContent(
      { kind: 'text', prompt: 'assemble a valve' },
      {
        environment: settings,
        request: async (_, init) => {
          count++;
          assert.equal(JSON.parse(init.body).model, model);
          return Response.json({
            status: 'completed',
            model: 'unrequested',
            output: [],
          });
        },
      },
    ),
    /GPT-6.3 Astra/,
  );
  assert.equal(count, 1);
});

void test('connection probe verifies the response model and a typed, side-effect-free tool call', async () => {
  const result = await probeGpt63({
    environment,
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://example.invalid/v1/responses');
      assert.equal(options.redirect, 'error');
      const payload = JSON.parse(options.body);
      assert.equal(payload.model, 'gpt-6.3-astra');
      assert.equal(payload.store, false);
      assert.doesNotMatch(options.body, /local-test-only/);
      return Response.json(reply());
    },
  });
  assert.equal(result.ok, true);
  for (const [body, reason] of [
    [reply('gpt-6.1-sol'), 'model'],
    [reply('gpt-6.3'), 'model'],
    [reply('gpt-6.3-sol'), 'model'],
    [reply(undefined, 2), 'tool'],
    [{ ...reply(), status: 'incomplete' }, 'tool'],
    [{ ...reply(), output: [] }, 'tool'],
  ]) {
    const invalid = await probeGpt63({
      environment,
      fetchImpl: async () => Response.json(body),
    });
    assert.deepEqual(invalid, { ok: false, reason });
  }
});
void test('credential failure is not reported as a model failure or exposed to UI', async () => {
  const result = await probeGpt63({
    environment,
    fetchImpl: async () =>
      Response.json({ error: 'local-test-only' }, { status: 401 }),
  });
  assert.deepEqual(result, { ok: false, reason: 'http', status: 401 });
  assert.deepEqual(
    await probeGpt63({
      environment: { ...environment, LLM_API_KEY: '', OPENAI_API_KEY: '' },
    }),
    { ok: false, reason: 'key' },
  );
});

void test('session model applies only to verified modeling and text endpoints and resets on key rotation', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'adify-api-check-'));
  const file = path.join(directory, '.env.local');
  const original = process.env.MODELING_CONFIG_FILE;
  try {
    process.env.MODELING_CONFIG_FILE = file;
    const writeConfig = (key) =>
      writeFileSync(
        file,
        [
          'LLM_BASE_URL=https://example.invalid/v1',
          'LLM_API_KEY=' + key,
          'LLM_MODEL_AGENT=agent-default',
          'TEXT_MODEL=writing-default',
          'VISION_MODEL=vision-default',
          'TEXT_API_KEY=writer-key',
          'TEXT_CHAT_COMPLETIONS_URL=https://writer.invalid/v1/chat/completions',
        ].join('\n'),
      );
    writeConfig('local-test');
    useVerifiedModel('gpt-6.3-astra', readLlmConfig());
    assert.equal(readLlmConfig().model, 'gpt-6.3-astra');
    const config = readCanvasConfig('text');
    assert.equal(config.protocol, 'responses');
    assert.equal(config.url, 'https://example.invalid/v1/responses');
    assert.equal(config.model, 'gpt-6.3-astra');
    assert.equal(config.apiKey, 'local-test');
    assert.equal(readCanvasConfig('vision').model, 'vision-default');
    writeConfig('rotated-key');
    assert.equal(readLlmConfig().model, 'agent-default');
    assert.equal(readCanvasConfig('text').model, 'writing-default');
    assert.equal(readCanvasConfig('text').apiKey, 'writer-key');
  } finally {
    if (original === undefined) delete process.env.MODELING_CONFIG_FILE;
    else process.env.MODELING_CONFIG_FILE = original;
    rmSync(directory, { recursive: true, force: true });
  }
});
