import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

function timeoutValue(value, fallback) {
  const number = Number(value);
  return value !== undefined && String(value).trim() !== '' && Number.isFinite(number) && number > 0
    ? Math.min(600000, Math.max(1000, Math.floor(number))) : fallback;
}

// Read only in the Node bridge. Never import credentials into the renderer.
export function readLocalEnvironment(environment = process.env) {
  const values = {};
  const files = [new URL('../../.env.local', import.meta.url), new URL('../.env.local', import.meta.url)];
  if (environment.MODELING_CONFIG_FILE) files.push(environment.MODELING_CONFIG_FILE);
  for (const file of files) {
    try {
      Object.assign(values, parseEnv(readFileSync(file, 'utf8')));
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('无法读取本地 AI 配置');
    }
  }
  Object.assign(values, environment);
  return values;
}

export function readLlmConfig(environment = process.env) {
  const values = readLocalEnvironment(environment);
  const apiKey = values.LLM_API_KEY || values.OPENAI_API_KEY || '';
  const baseUrl = (values.LLM_BASE_URL || values.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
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
    model: values.LLM_MODEL_AGENT?.trim() || values.LLM_MODEL_GENERAL?.trim() || 'gpt-6-astra',
    reasoningEffort: effort === 'off' ? 'low' : effort,
    maxRetries: String(values.LLM_MAX_RETRIES ?? '').trim() !== '' && Number.isFinite(parsedRetries) && parsedRetries >= 0 ? Math.min(Math.floor(parsedRetries), 5) : 2,
    requestTimeoutMs,
    totalTimeoutMs: timeoutValue(values.LLM_TOTAL_TIMEOUT_MS, Math.max(requestTimeoutMs, 240000)),
  };
}

export function describeLlmConfig(config = readLlmConfig()) {
  return { configured: Boolean(config.apiKey), baseUrl: config.baseUrl, model: config.model };
}
