import { readLlmConfig } from './llm-config.mjs';
import { requestLlmJson } from './llm-request.mjs';
import { validateGeometry } from './rhino-model.mjs';
import { referenceUserContent } from './model-references.mjs';

const rhinoInstructions = `你是Adify建筑建模助手。输出一个纯 JSON 对象，不要 Markdown：{"summary":"中文方案概述，明确单位米与设计假设","objects":[{"type":"box","name":"构件名","layer":"图层名","origin":[0,0,0],"size":[1,1,1],"color":[240,240,240]}]}。
这是新建概念模型，不是修改已有模型。只支持 box、sphere、cylinder。box 的 origin 是最小角点，size 为正的长宽高；sphere 的 origin 是中心，size[0] 是半径；cylinder 的 origin 是底面中心，size[0] 是半径，size[2] 是沿 Z 轴的高度。所有数值有限、绝对值小于1000、单位米。图层名只使用汉字字母数字空格下划线短横线。
根据用户描述自行作合理设计假设。建筑应包含真实分开的外墙、楼板、屋顶、窗玻璃、细窗框、入口和台阶；不要用实心大块填满室内或堵住窗洞。现代别墅采用两层错动体块、平屋顶、大窗、露台、栏杆、入口雨棚、泳池和简单景观，35至55个有命名的构件，最多180个。玻璃用浅蓝色薄板表示，墙体白灰、框架深灰、木饰面棕色，树木用圆柱树干和球形树冠。门窗应位于墙体预留的间隙。不输出任何代码、路径或系统操作。不声称已经施工或满足建筑规范。`;

export async function planModel(input, { config = readLlmConfig(), request = fetch, emit = () => {}, signal } = {}) {
  if (!config.apiKey) throw new Error('请在 .env.local 中配置 LLM_API_KEY');
  let result;
  try {
    result = await requestLlmJson({
      config, fetchImpl: request, emit, signal,
      fallbackMessage: 'AI 请求连接失败或超时，请检查接口配置后重试',
      payload: {
        model: config.model,
        store: false,
        reasoning: { effort: config.reasoningEffort ?? 'low' },
        instructions: input.targets.length === 1 && input.targets[0] === 'rhino' ? rhinoInstructions : '你是Adify CAD 助手。为目标软件生成新建模型方案和代码。只新增对象，不删除场景，不读写文件，不运行系统命令。不声称代码已经执行。',
        input: [{ role: 'user', content: referenceUserContent(input, JSON.stringify({ prompt: input.prompt, targets: input.targets })) }],
        max_output_tokens: 14000,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('AI 接口返回 HTTP')) {
      throw new Error(`${error.message}，请检查模型权限、额度与接口配置`);
    }
    throw error;
  }
  if (!result || !Array.isArray(result.output)) throw new Error('AI 未返回完整建模方案，请重试');
  const code = (result.output || []).flatMap((item) => item.content || []).filter((item) => item.type === 'output_text').map((item) => item.text).join('\n');
  if (result.status !== 'completed' || !code.trim()) throw new Error('AI 未返回完整建模方案，请重试');
  if (input.targets.length === 1 && input.targets[0] === 'rhino') {
    let geometry;
    try { geometry = validateGeometry(JSON.parse(code.replace(/^```(?:json)?\s*|\s*```$/g, ''))); }
    catch { throw new Error('AI 返回的 Rhino 构件数据无效，请重新生成'); }
    return { code: JSON.stringify(geometry, null, 2), geometry, model: result.model || config.model };
  }
  return { code, model: result.model || config.model };
}
