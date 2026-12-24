import {
  ASTRA_MODEL,
  readLlmConfig,
  readLocalEnvironment,
} from './llm-config.mjs';
import { requestLlmJson } from './llm-request.mjs';

// A text echo alone does not prove the model can drive an Adify tool.
// This probe has no files, no project context and no executable side effects.
export async function probeGpt63({
  environment = readLocalEnvironment(),
  fetchImpl,
} = {}) {
  const config = readLlmConfig(environment);
  const model = ASTRA_MODEL;
  if (!config.apiKey) return { ok: false, reason: 'key' };
  try {
    const result = await requestLlmJson({
      config,
      fetchImpl,
      retries: 0,
      payload: {
        model,
        store: false,
        stream: false,
        max_output_tokens: 1024,
        reasoning: { effort: config.reasoningEffort },
        input: [
          {
            role: 'user',
            content: [
              {
                type: 'input_text',
                text: 'Call set_pump_stages once with stages equal to four. No other output.',
              },
            ],
          },
        ],
        tools: [
          {
            type: 'function',
            name: 'set_pump_stages',
            description: 'Report the number of pump stages.',
            strict: true,
            parameters: {
              type: 'object',
              properties: { stages: { type: 'integer' } },
              required: ['stages'],
              additionalProperties: false,
            },
          },
        ],
        tool_choice: { type: 'function', name: 'set_pump_stages' },
      },
    });
    const calls = Array.isArray(result.output)
      ? result.output.filter((x) => x.type === 'function_call')
      : [];
    if (
      result.status !== 'completed' ||
      calls.length !== 1 ||
      calls[0].name !== 'set_pump_stages'
    ) {
      return { ok: false, reason: 'tool' };
    }
    let stages;
    try {
      stages = JSON.parse(calls[0].arguments)?.stages;
    } catch {
      /* Not a valid tool call. */
    }
    if (stages !== 4) return { ok: false, reason: 'tool' };
    return { ok: true, model, reported: result.model };
  } catch (err) {
    if (err.code === 'MODEL_MISMATCH') return { ok: false, reason: 'model' };
    // The renderer receives only the status, never the key, endpoint or upstream body.
    const status = /HTTP (\d{3})$/.exec(err.message)?.[1];
    return {
      ok: false,
      reason: status ? 'http' : 'network',
      status: status ? Number(status) : undefined,
    };
  }
}
