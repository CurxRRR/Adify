import { ASTRA_MODEL } from './llm-config.mjs';

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const REQUEST_TIMEOUT_MS = 180000;
const TOTAL_TIMEOUT_MS = 240000;
const MAX_TIMEOUT_MS = 600000;
const FALLBACK_MESSAGE = 'AI 请求失败或超时；已创建的对象保留，可查看最后成功的步骤。';

function boundedNumber(value, fallback, minimum, maximum) {
  const number = typeof value === 'number' ? value : Number(value);
  return value !== null && value !== '' && Number.isFinite(number)
    ? Math.min(maximum, Math.max(minimum, Math.floor(number))) : fallback;
}

function checkStopped(signal) {
  if (signal?.aborted) throw new Error('已停止');
}

function sleep(ms, signal) {
  checkStopped(signal);
  return new Promise((resolve, reject) => {
    const finish = (error) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve();
    };
    const abort = () => finish(new Error('已停止'));
    const timer = setTimeout(finish, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

// A fetch adapter or body reader may not implement cancellation itself.
function untilAborted(operation, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const finish = (callback, value) => {
      signal.removeEventListener('abort', abort);
      callback(value);
    };
    const abort = () => finish(reject, signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(() => {
      if (signal.aborted) throw signal.reason;
      return operation();
    }).then(value => finish(resolve, value), error => finish(reject, error));
  });
}

function discardBody(response) {
  // Release failed HTTP responses so the connection can be reused. Do not wait
  // for a broken stream's cancellation acknowledgement.
  try { Promise.resolve(response?.body?.cancel()).catch(() => {}); } catch { /* Already consumed or locked. */ }
}

function retryAfterMs(response) {
  const value = response.headers?.get?.('retry-after')?.trim();
  if (!value) return 0;
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0;
}

class HttpError extends Error {
  constructor(status) {
    super(`AI 接口返回 HTTP ${status}`);
    this.retryable = RETRYABLE_STATUS.has(status);
  }
}

async function requestLlm(options, parseJson) {
  const { config, fetchImpl = fetch, signal, emit = () => {}, payload,
    fallbackMessage = FALLBACK_MESSAGE, random = Math.random } = options;
  const retries = boundedNumber(options.retries ?? config.maxRetries, 2, 0, 5);
  const timeoutMs = boundedNumber(options.timeoutMs ?? config.requestTimeoutMs, REQUEST_TIMEOUT_MS, 1, MAX_TIMEOUT_MS);
  const totalTimeoutMs = boundedNumber(options.totalTimeoutMs ?? config.totalTimeoutMs, Math.max(timeoutMs, TOTAL_TIMEOUT_MS), 1, MAX_TIMEOUT_MS);
  const backoffMs = boundedNumber(options.backoffMs, 1000, 0, 30000);
  checkStopped(signal);
  // Reuse the exact payload on retries; tool execution happens only after a
  // complete JSON response reaches the agent.
  const body = JSON.stringify(payload);
  const deadline = performance.now() + totalTimeoutMs;
  let lastError;
  let retryDelay = 0;
  const failure = () => lastError instanceof HttpError ? lastError : new Error(fallbackMessage);
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    checkStopped(signal);
    if (attempt > 0) {
      if (retryDelay >= deadline - performance.now()) throw failure();
      emit({ phase: 'retrying', attempt, delayMs: retryDelay, text: `AI 接口请求失败，${Math.round(retryDelay / 100) / 10} 秒后进行第 ${attempt} 次重试…` });
      await sleep(retryDelay, signal);
    }
    checkStopped(signal);
    const remainingMs = Math.floor(deadline - performance.now());
    if (remainingMs <= 0) throw failure();
    const controller = new AbortController();
    const attemptSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const timer = setTimeout(() => controller.abort(new Error('AI 请求超时')), Math.min(timeoutMs, remainingMs));
    let response;
    let keepBodyDeadline = false;
    let retryAfter = 0;
    try {
      response = await untilAborted(async () => {
        const result = await fetchImpl(`${config.baseUrl}/responses`, {
          method: 'POST', redirect: 'error',
          headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
          body, signal: attemptSignal,
        });
        if (attemptSignal.aborted) { discardBody(result); throw attemptSignal.reason; }
        return result;
      }, attemptSignal);
      if (!response.ok) {
        retryAfter = retryAfterMs(response);
        throw new HttpError(response.status);
      }
      if (!parseJson) {
        // Preserve the legacy native Response API and its body deadline. New
        // modeling consumers should use requestLlmJson for body-level retries.
        keepBodyDeadline = true;
        timer.unref?.();
        return response;
      }
      const result = await untilAborted(() => response.json(), attemptSignal);
      checkStopped(signal);
      return result;
    } catch (error) {
      discardBody(response);
      checkStopped(signal);
      if (error instanceof HttpError && !error.retryable) throw error;
      lastError = error;
      const jitter = Math.min(1, Math.max(0, Number(random()) || 0));
      retryDelay = Math.max(retryAfter, Math.round(Math.min(backoffMs * 2 ** attempt, 8000) * (0.8 + jitter * 0.4)));
    } finally {
      if (!keepBodyDeadline) {
        clearTimeout(timer);
        controller.abort();
      }
    }
  }
  throw failure();
}

export function requestLlmResponse(options) {
  return requestLlm(options, false);
}

// Read and parse inside the retry boundary, so interrupted bodies and malformed
// JSON cannot strand a modeling job after HTTP headers have already arrived.
export async function requestLlmJson(options) {
  const result = await requestLlm(options, true);
  // Verify before any returned tool call reaches a modeling application.
  if (options.payload.model === ASTRA_MODEL && result?.model !== ASTRA_MODEL) {
    throw Object.assign(new Error('接口未确认 GPT-6.3 Astra，已停止处理。'), { code: 'MODEL_MISMATCH' });
  }
  return result;
}
