import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export const ASTRA_MODEL = 'gpt-6.3-astra';

let sessionModel;

// Desktop only. Bind the successful test to this exact provider and credential;
// changing the config file must never route an old key to a new endpoint.
export function useVerifiedModel(model, config) {
  sessionModel = { model, baseUrl: config.baseUrl, apiKey: config.apiKey };
}

function provider(values) {
  return {
    apiKey: values.LLM_API_KEY || values.OPENAI_API_KEY || '',
    baseUrl: (values.LLM_BASE_URL || values.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
  };
}

function timeoutValue(value, fallback) {
  const number = Number(value);
  return value !== undefined && String(value).trim() !== '' && Number.isFinite(number) && number > 0
    ? Math.min(600000, Math.max(1000, Math.floor(number))) : fallback;
}

// Read only in the Node bridge. Never import credentials into the renderer.
export function readLocalEnvironment(environment = process.env) {
  const values = {};
  // Read one workspace only. A sibling application's credentials must not leak in.
  const file = environment.MODELING_CONFIG_FILE || new URL('../.env.local', import.meta.url);
  try {
    Object.assign(values, parseEnv(readFileSync(file, 'utf8')));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('无法读取本地 AI 配置');
  }
  Object.assign(values, environment);
  if (environment === process.env && sessionModel) {
    const { baseUrl, apiKey } = provider(values);
    if (sessionModel.baseUrl === baseUrl && sessionModel.apiKey === apiKey) {
      values.LLM_MODEL_AGENT = values.TEXT_MODEL = sessionModel.model;
      values.TEXT_API_PROTOCOL = 'responses';
      values.TEXT_BASE_URL = baseUrl;
      values.TEXT_API_KEY = apiKey;
      values.TEXT_CHAT_COMPLETIONS_URL = '';
    } else sessionModel = undefined;
  }
  return values;
}

export function readLlmConfig(environment = process.env) {
  const values = readLocalEnvironment(environment);
  const { apiKey, baseUrl } = provider(values);
  let url;
  try { url = new URL(baseUrl); }
  catch { throw new Error('AI 接口地址必须是无内嵌凭据的 HTTPS 地址'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('AI 接口地址必须是无内嵌凭据的 HTTPS 地址');
  }
  // 'off' keeps the proven 'low' effort for tool-calling agents; 'minimal' produced empty responses.
  const effort = (values.LLM_REASONING_EFFORT || '').trim().toLowerCase() || 'low';
  const parsedRetries = Number(values.LLM_MAX_RETRIES ?? NaN);
  const requestTimeoutMs = timeoutValue(values.LLM_REQUEST_TIMEOUT_MS, 180000);
  return {
    apiKey,
    baseUrl,
    // Modeling agents require the Responses API tool-calling contract. Keep
    // their model independent from the general text/multimodal canvas model.
    model: values.LLM_MODEL_AGENT?.trim() || values.LLM_MODEL_GENERAL?.trim() || ASTRA_MODEL,
    reasoningEffort: effort === 'off' ? 'low' : effort,
    maxRetries: String(values.LLM_MAX_RETRIES ?? '').trim() !== '' && Number.isFinite(parsedRetries) && parsedRetries >= 0 ? Math.min(Math.floor(parsedRetries), 5) : 2,
    requestTimeoutMs,
    totalTimeoutMs: timeoutValue(values.LLM_TOTAL_TIMEOUT_MS, Math.max(requestTimeoutMs, 240000)),
  };
}

export function describeLlmConfig(config = readLlmConfig()) {
  return { configured: Boolean(config.apiKey), baseUrl: config.baseUrl, model: config.model };
}
