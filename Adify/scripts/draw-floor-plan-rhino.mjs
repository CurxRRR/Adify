import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import rhino3dm from 'rhino3dm';
import { prepareDesignAgent, validateFloorPlanParameters } from '../bridge/design-agent.mjs';
import { runRhinoFloorPlan } from '../bridge/floor-plan-rhino.mjs';
import { readLlmConfig } from '../bridge/llm-config.mjs';
import { connectRhinoMcp, mcpFailure, mcpText } from '../bridge/rhino-mcp.mjs';
import { findModelingApplication, modelingLaunchCommand } from '../bridge/platform.mjs';

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sampleDirectory = path.join(workspace, 'test-sample');
const imageArgument = process.argv.indexOf('--image');
if (imageArgument >= 0 && !process.argv[imageArgument + 1]) throw new Error('--image 需要原始图片路径');
const sourceImage = imageArgument >= 0 ? path.resolve(process.argv[imageArgument + 1]) : path.join(sampleDirectory, '室内平面图样例.jpg');
const recognitionImage = sourceImage;
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/[.].*$/, '').replace('T', '-');
const planOnly = process.argv.includes('--plan-only');
const planArgument = process.argv.indexOf('--plan');
const modelArgument = process.argv.indexOf('--model');

function resultPayload(result) {
  if (mcpFailure(result)) throw new Error(mcpText(result));
  const structured = result?.structuredContent?.result;
  if (structured !== undefined) {
    if (typeof structured !== 'string') return structured;
    try { return JSON.parse(structured); } catch { return structured; }
  }
  const source = mcpText(result);
  try { return JSON.parse(source); } catch { return source; }
}

async function createPlan() {
  const image = await readFile(recognitionImage);
  const mime = /[.]png$/i.test(sourceImage) ? 'png' : /[.]webp$/i.test(sourceImage) ? 'webp' : 'jpeg';
  const reference = { name: path.basename(recognitionImage), kind: 'image', intent: 'form', imageUrl: `data:image/${mime};base64,${image.toString('base64')}` };
  const events = [];
  const prepared = await prepareDesignAgent({
    prompt: '根据原始照片准确复原室内二维 CAD 平面图。独立识别方向与四边尺寸，保留阳台、入户和过渡空间。分别绘制墙体、门窗、虚线构件与尺寸，不画家具或三维构件。无法确认的部分保留待核标记。',
    originalPrompt: '根据参考户型图绘制室内二维 CAD 平面图，包括尺寸标注，不需要图框。',
    designMode: 'architecture',
    references: [reference],
  }, { config: readLlmConfig(), emit: event => events.push(event) });
  const plan = validateFloorPlanParameters(prepared.agent.plan, { requireEvidence: true });
  const planFile = path.join(sampleDirectory, `室内平面图识别参数-${stamp}.json`);
  await writeFile(planFile, JSON.stringify({ sourceImage, recognitionImage, generatedAt: new Date().toISOString(), events, plan }, null, 2), { flag: 'wx' });
  return { plan, planFile };
}

async function readPlan(file) {
  const source = JSON.parse(await readFile(path.resolve(file), 'utf8'));
  return { plan: validateFloorPlanParameters(source.plan || source, { requireEvidence: true }), planFile: path.resolve(file) };
}

async function writeEmptyModel(file) {
  const rhino = await rhino3dm();
  const document = new rhino.File3dm();
  try {
    document.settings().modelUnitSystem = rhino.UnitSystem.Meters;
    await writeFile(file, document.toByteArray(), { flag: 'wx' });
  } finally {
    document.delete();
  }
}

async function waitForRhino(file) {
  const executable = await findModelingApplication('rhino');
  if (!executable) throw new Error('未找到 Rhino，请配置 RHINO_EXE');
  const launch = modelingLaunchCommand('rhino', executable, { modelFile: file, mcp: true });
  await promisify(execFile)(launch.command, launch.args);
  let lastError;
  for (let attempt = 0; attempt < 90; attempt += 1) {
    let client;
    try {
      client = await connectRhinoMcp();
      const summary = resultPayload(await client.call('get_document_summary', {}));
      const activePath = summary?.meta_data?.path || '';
      if (path.resolve(activePath) === file || summary?.meta_data?.name === path.basename(file)) return client;
      await client.close();
    } catch (error) {
      lastError = error;
      await client?.close().catch(() => undefined);
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error(`Rhino 未能打开目标文档并启动 MCP：${lastError?.message || '等待超时'}`);
}

if (planArgument >= 0 && !process.argv[planArgument + 1]) throw new Error('--plan 需要参数文件路径');
if (modelArgument >= 0 && !process.argv[modelArgument + 1]) throw new Error('--model 需要 3DM 文件路径');
await mkdir(sampleDirectory, { recursive: true });
const planned = planArgument >= 0 ? await readPlan(process.argv[planArgument + 1]) : await createPlan();
console.log(JSON.stringify({ phase: 'planned', planFile: planned.planFile, axes: planned.plan.axes.x.length + planned.plan.axes.y.length, walls: planned.plan.walls.length, openings: planned.plan.openings.length, reviewItems: planned.plan.reviewItems }));
if (planOnly) process.exit(0);

const modelFile = modelArgument >= 0 ? path.resolve(process.argv[modelArgument + 1]) : path.join(sampleDirectory, `室内平面图初稿-${stamp}-${randomUUID().slice(0, 8)}.3dm`);
const previewFile = modelFile.replace(/[.]3dm$/i, '-预览.png');
if (modelArgument < 0) await writeEmptyModel(modelFile);
const client = await waitForRhino(modelFile);
try {
  const executed = await runRhinoFloorPlan({ floorPlan: planned.plan }, {
    connect: async () => ({ ...client, close: async () => {} }),
    emit: event => console.log(JSON.stringify(event)),
  });
  const saved = resultPayload(await client.call('run_command', { command: '_-Save\n_Enter\n', echo: false }));
  if (saved?.success === false) throw new Error(saved.output || 'Rhino 保存失败');
  const summary = resultPayload(await client.call('get_document_summary', {}));
  const capture = await client.call('capture_viewport', { viewport: 'top', width: 1800, height: 1400, show_grid: false, show_axes: false, show_cplane_axes: false, zoom_to_fit: true });
  const image = capture.content?.find(item => item.type === 'image');
  if (image?.data) await writeFile(previewFile, Buffer.from(image.data, 'base64'), { flag: 'wx' });
  console.log(JSON.stringify({ phase: 'complete', modelFile, previewFile: image?.data ? previewFile : undefined, verification: executed.verification, reviewItems: executed.reviewItems, objectCount: summary?.object_count, objectTypes: summary?.object_types, layers: summary?.layers }));
} finally {
  await client.close().catch(() => undefined);
}
