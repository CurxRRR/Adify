import { requestLlmJson } from './llm-request.mjs';
import { referenceUserContent } from './model-references.mjs';

const instructions = `你是建筑空间规划师。为建模生成可共享的几何与功能约束。只输出 JSON，不输出代码。
非建筑/空间任务且没有上轮建筑方案时返回 {"applicable":false}。
建筑任务返回 {"applicable":true,"plan":{"title":"方案名称","summary":"形态概述与设计假设","floors":[{"id":"f1","name":"一层","elevation":0,"height":3.3,"footprint":[{"x":0,"y":0,"width":12,"depth":10}]}],"blocks":[{"id":"living","floorId":"f1","name":"客厅","function":"living","x":0,"y":0,"width":6,"depth":5}],"relations":[{"from":"块id","to":"另一块id","kind":"adjacent","label":"相邻"}],"constraints":["明确形态、尺寸、退台、采光与功能关系约束"]}}。
统一单位米、Z向上，平面X向右、Y向上。每层 footprint 是1至12个轴对齐矩形的并集，用来表达矩形、L形、U形或错动轮廓，包含该层露台等室外空间；不得把所有房子都简化成同一矩形。1至8层，1至80个功能块。功能块为互不重叠的矩形，必须完全位于所属层轮廓内。功能为 living/sleeping/service/circulation/outdoor。房间、楼梯、走廊、露台均可独立成块，概念空间不包含墙厚，不要用实体填满室内。relations 最多120条，adjacent 必须同层共边且非仅角点接触，connected 为同层通行意图，vertical 为跨层联系。引用实际块id，无自引用。所有尺寸大于0且小于1000，坐标绝对值小于1000。名称简短，constraints最多20条。
优先满足用户明确的形态、尺寸和功能要求；缺失信息可合理假设并在summary注明。参考图也用于约束形态。若给出上轮方案，保留未要求改变的部分；修改命令只调整相关部分。方案不代表已验证建筑规范。`;

const fail = () => { throw new Error('几何关系方案无效，请重试或调整空间要求'); };
const finite = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1000;
const label = (value, max = 240) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const rect = value => value && [value.x, value.y, value.width, value.depth].every(finite) && value.width > 0 && value.depth > 0;
const overlap = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1e-6 && Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y) > 1e-6;

// Split at footprint edges so containment works for concave unions as well as rectangles.
function contained(block, footprint) {
  const xs = [...new Set([block.x, block.x + block.width, ...footprint.flatMap(r => [r.x, r.x + r.width]).filter(x => x > block.x && x < block.x + block.width)])].sort((a, b) => a - b);
  const ys = [...new Set([block.y, block.y + block.depth, ...footprint.flatMap(r => [r.y, r.y + r.depth]).filter(y => y > block.y && y < block.y + block.depth)])].sort((a, b) => a - b);
  return xs.slice(1).every((x, i) => ys.slice(1).every((y, j) => footprint.some(r => (xs[i] + x) / 2 >= r.x && (xs[i] + x) / 2 <= r.x + r.width && (ys[j] + y) / 2 >= r.y && (ys[j] + y) / 2 <= r.y + r.depth)));
}

export function validateSpatialPlan(value) {
  if (!value || !label(value.title) || !label(value.summary, 1600) || !Array.isArray(value.floors) || !value.floors.length || value.floors.length > 8 || !Array.isArray(value.blocks) || !value.blocks.length || value.blocks.length > 80 || !Array.isArray(value.relations) || value.relations.length > 120 || !Array.isArray(value.constraints) || value.constraints.length > 20 || value.constraints.some(c => !label(c, 500))) fail();
  const floors = new Map();
  for (const floor of value.floors) {
    if (!floor || !label(floor.id, 60) || floors.has(floor.id) || !label(floor.name) || !finite(floor.elevation) || !finite(floor.height) || floor.height <= 0 || !Array.isArray(floor.footprint) || !floor.footprint.length || floor.footprint.length > 12 || !floor.footprint.every(rect)) fail();
    floors.set(floor.id, floor);
  }
  const blocks = new Map();
  for (const block of value.blocks) {
    if (!rect(block) || !label(block.id, 60) || blocks.has(block.id) || !label(block.name) || !['living', 'sleeping', 'service', 'circulation', 'outdoor'].includes(block.function) || !floors.has(block.floorId) || !contained(block, floors.get(block.floorId).footprint)) fail();
    if ([...blocks.values()].some(other => other.floorId === block.floorId && overlap(block, other))) fail();
    blocks.set(block.id, block);
  }
  for (const relation of value.relations) {
    if (!relation || !blocks.has(relation.from) || !blocks.has(relation.to) || relation.from === relation.to || !['adjacent', 'connected', 'vertical'].includes(relation.kind) || !label(relation.label)) fail();
    const a = blocks.get(relation.from), b = blocks.get(relation.to);
    if ((relation.kind === 'vertical') === (a.floorId === b.floorId)) fail();
    if (relation.kind === 'adjacent') {
      const dx = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const dy = Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y);
      if (!((Math.abs(dx) < 1e-6 && dy > 1e-6) || (Math.abs(dy) < 1e-6 && dx > 1e-6))) fail();
    }
  }
  // Rebuild known fields: neither prompt context nor stored plans carry arbitrary model output.
  const rectangle = ({ x, y, width, depth }) => ({ x, y, width, depth });
  return {
    title: value.title, summary: value.summary,
    floors: value.floors.map(f => ({ id: f.id, name: f.name, elevation: f.elevation, height: f.height, footprint: f.footprint.map(rectangle) })),
    blocks: value.blocks.map(b => ({ ...rectangle(b), id: b.id, floorId: b.floorId, name: b.name, function: b.function })),
    relations: value.relations.map(r => ({ from: r.from, to: r.to, kind: r.kind, label: r.label })),
    constraints: [...value.constraints],
  };
}

export async function planSpatialLayout(input, { config, signal, request = fetch, emit } = {}) {
  const result = await requestLlmJson({ config, signal, fetchImpl: request, emit, payload: {
    model: config.model, store: false, reasoning: { effort: config.reasoningEffort ?? 'low' }, instructions,
    input: [{ role: 'user', content: referenceUserContent(input, JSON.stringify({ prompt: input.prompt, previousPlan: input.previousSpatialPlan })) }],
    max_output_tokens: 12000,
  } });
  if (result?.status !== 'completed' || !Array.isArray(result.output)) fail();
  const output = result.output.flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text).join('\n');
  let parsed;
  try { parsed = JSON.parse(output.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { fail(); }
  if (parsed?.applicable === false) return null;
  if (parsed?.applicable !== true) fail();
  return validateSpatialPlan(parsed.plan);
}

export function spatialModelPrompt(prompt, plan) {
  return `${prompt}\n\n以下是本次前端同步展示的建筑几何与功能方案（单位米），作为建模约束：\n${JSON.stringify(plan)}\n按楼层标高、高度、轮廓并集及功能块尺寸/位置构建房屋，保留功能邻接、通行及竖向关系。功能块表示空间范围，不要创建堵塞室内的实心块。先检查现有场景，继续编辑时只修改用户要求的部分，不要重复创建整栋房屋。如果实际场景与约束不符或无法实现，请明确报告偏差，不能声称已验证一致。`;
}
