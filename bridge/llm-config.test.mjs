import test from 'node:test';
import assert from 'node:assert/strict';
import { describeLlmConfig, readLlmConfig } from './llm-config.mjs';

// Explicit values prevent a developer's local provider settings affecting tests.
const environment = {
  LLM_API_KEY: 'test-secret', LLM_BASE_URL: 'https://example.invalid/v1/',
  LLM_MODEL_AGENT: '', LLM_MODEL_GENERAL: 'test-model', LLM_REASONING_EFFORT: 'low',
  LLM_MAX_RETRIES: '', LLM_REQUEST_TIMEOUT_MS: '', LLM_TOTAL_TIMEOUT_MS: '',
};

void test('defaults retain the healthy request timeout and bound all retries to four minutes', () => {
  const config = readLlmConfig(environment);
  assert.equal(config.requestTimeoutMs, 180000);
  assert.equal(config.totalTimeoutMs, 240000);
  assert.equal(config.maxRetries, 2);
  assert.deepEqual(describeLlmConfig(config), { configured: true, baseUrl: 'https://example.invalid/v1', model: 'test-model' });
});

void test('the Responses tool-calling agent model is independent from the general canvas model', () => {
  const config = readLlmConfig({ ...environment, LLM_MODEL_AGENT: 'tool-agent-model' });
  assert.equal(config.model, 'tool-agent-model');
});

void test('retry and timeout settings reject malformed values and clamp large budgets', () => {
  const invalid = readLlmConfig({ ...environment, LLM_MAX_RETRIES: '3bad', LLM_REQUEST_TIMEOUT_MS: 'Infinity', LLM_TOTAL_TIMEOUT_MS: '-1' });
  assert.equal(invalid.maxRetries, 2);
  assert.equal(invalid.requestTimeoutMs, 180000);
  assert.equal(invalid.totalTimeoutMs, 240000);
  const bounded = readLlmConfig({ ...environment, LLM_MAX_RETRIES: '999', LLM_REQUEST_TIMEOUT_MS: '900000', LLM_TOTAL_TIMEOUT_MS: '1' });
  assert.equal(bounded.maxRetries, 5);
  assert.equal(bounded.requestTimeoutMs, 600000);
  assert.equal(bounded.totalTimeoutMs, 1000);
  assert.equal(readLlmConfig({ ...environment, LLM_MAX_RETRIES: '0' }).maxRetries, 0);
});

void test('custom request timeout raises the default total budget to accommodate a healthy response', () => {
  const config = readLlmConfig({ ...environment, LLM_REQUEST_TIMEOUT_MS: '300000' });
  assert.equal(config.requestTimeoutMs, 300000);
  assert.equal(config.totalTimeoutMs, 300000);
});

void test('malformed endpoint errors cannot expose embedded credentials', () => {
  for (const baseUrl of ['https://test-secret@', 'https://test-secret@example.invalid/v1', 'not-a-url-test-secret']) {
    assert.throws(() => readLlmConfig({ ...environment, LLM_BASE_URL: baseUrl }), error =>
      error.message.includes('HTTPS') && !error.message.includes('test-secret'));
  }
});
