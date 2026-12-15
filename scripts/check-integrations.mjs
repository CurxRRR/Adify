// Discover tools and check local runtimes without loading a user model or requesting AI.
import { existsSync } from 'node:fs';
import { connectBlenderMcp } from '../bridge/blender-mcp.mjs';
import { runBrepWorker } from '../bridge/brep-session.mjs';
import { findModelingApplication } from '../bridge/platform.mjs';
import { connectRhinoMcp, rhinoRuntimePaths } from '../bridge/rhino-mcp.mjs';

const strict = process.argv.includes('--strict');
function missing(message) {
  console.log('[可选组件未就绪]', message);
  if (strict) process.exitCode = 1;
}

async function check(label, run) {
  try { await run(); }
  catch (error) {
    console.error('[检查失败]', label, error.message);
    process.exitCode = 1;
  }
}

async function discover(connect, required) {
  const client = await connect();
  try {
    const tools = new Set(client.tools.map(tool => tool.name));
    for (const name of required) if (!tools.has(name)) throw new Error('缺少 ' + name);
    return tools.size;
  } finally { await client.close(); }
}

await check('Blender MCP', async () => {
  const count = await discover(() => connectBlenderMcp(), ['get_scene_info', 'get_document_summary', 'create_object', 'save_document']);
  console.log('[通过] Blender MCP 发现 %d 个工具', count);
  if (await findModelingApplication('blender')) console.log('[通过] 已找到 Blender');
  else missing('未找到 Blender。安装后可用 BLENDER_EXE 指定路径。');
});

await check('RhinoMCP', async () => {
  const { python } = rhinoRuntimePaths();
  if (!existsSync(python)) missing('运行 npm run rhino:setup 安装 RhinoMCP 服务。');
  else {
    const count = await discover(connectRhinoMcp, ['get_document_summary', 'create_object', 'get_rhinoscript_docs', 'execute_rhinoscript_python_code']);
    console.log('[通过] RhinoMCP 服务发现 %d 个工具', count);
  }
  if (await findModelingApplication('rhino')) console.log('[通过] 已找到 Rhino，未检查插件是否已加载。');
  else missing('未找到 Rhino。安装后可用 RHINO_EXE 指定路径。');
});

await check('USD BRep', async () => {
  const hint = '运行 npm run brep:setup 安装 USD BRep，或设置 BREP_PYTHON。';
  let result;
  try {
    result = await runBrepWorker({ command: 'probe' }, { timeout: 15000 });
  } catch (error) {
    if (error.cause?.code === 'ENOENT') return missing(hint);
    throw error;
  }
  if (!result.ok && result.error?.includes('No module named')) return missing(hint);
  if (!result.ok || !result.result?.ready) throw new Error(result.error || '无法验证建模内核');
  console.log('[通过]', result.result.kernel);
});
