import { readLlmConfig } from '../bridge/llm-config.mjs';
import { requestLlmJson } from '../bridge/llm-request.mjs';

// Explicit opt-in: checks the configured API using synthetic parameters only.
// No Rhino/Blender connection is made and no modeling tools are executed.
if (!process.argv.includes('--request')) {
  console.log('Use --request to validate a small batch of tool calls against the configured AI API.');
} else {
  const config = readLlmConfig();
  if (!config.apiKey) throw new Error('未配置 LLM_API_KEY');
  const started = performance.now();
  try {
    const result = await requestLlmJson({
      config, retries: 0, timeoutMs: 60000, totalTimeoutMs: 60000,
      payload: {
        model: config.model, store: false, reasoning: { effort: config.reasoningEffort }, max_output_tokens: 2200,
        instructions: '这是工具调用兼容性测试。一次返回四个相互独立的 check_component 调用，name 分别为 A、B、C、D。只调用工具。',
        input: '检查 A、B、C、D。',
        parallel_tool_calls: true,
        tool_choice: 'required',
        tools: [{ type: 'function', name: 'check_component', description: '检查测试构件参数', strict: false,
          parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false } }],
      },
    });
    const calls = Array.isArray(result.output) ? result.output.filter(item => item?.type === 'function_call') : [];
    const names = calls.map(call => {
      if (call.name !== 'check_component') throw new Error('Unexpected tool');
      return JSON.parse(call.arguments).name;
    }).sort();
    const valid = result.status === 'completed' && JSON.stringify(names) === JSON.stringify(['A', 'B', 'C', 'D']) &&
      calls.every(call => typeof call.call_id === 'string' && call.call_id.length > 0) && new Set(calls.map(call => call.call_id)).size === 4;
    console.log(JSON.stringify({ passed: valid, status: result.status, toolCalls: calls.length, elapsedMs: Math.round(performance.now() - started) }));
    if (!valid) process.exitCode = 1;
  } catch {
    console.error(JSON.stringify({ passed: false, elapsedMs: Math.round(performance.now() - started), message: 'API 工具调用验证失败；未输出凭据或服务端原文。' }));
    process.exitCode = 1;
  }
}
