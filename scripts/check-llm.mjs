import { readLlmConfig, describeLlmConfig } from '../bridge/llm-config.mjs';

const config = readLlmConfig();
console.log(JSON.stringify(describeLlmConfig(config)));
// A plain invocation inspects configuration without sending credentials.
if (process.argv.includes('--request')) {
  if (!config.apiKey) throw new Error('未配置 LLM_API_KEY 或 OPENAI_API_KEY');
  try {
    const response = await fetch(`${config.baseUrl}/responses`, {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: config.model, input: 'Reply with exactly OK.', max_output_tokens: 128, store: false }),
      signal: AbortSignal.timeout(60000),
    });
    const result = await response.json();
    const output = (result.output || []).flatMap((item) => item.content || []).filter((item) => item.type === 'output_text').map((item) => item.text).join('');
    console.log(JSON.stringify({ httpStatus: response.status, status: result.status, model: result.model, hasOutput: Boolean(output.trim()) }));
    if (!response.ok || result.status !== 'completed' || !output.trim()) process.exitCode = 1;
  } catch (error) {
    console.error(JSON.stringify({ error: error.name, message: 'AI 连接测试失败，未输出服务端原文或认证信息' }));
    process.exitCode = 1;
  }
}
