import { spawn } from 'node:child_process';
import { mkdir, readFile, realpath, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readLocalEnvironment } from './llm-config.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtime = fileURLToPath(new URL('./brep-runtime.py', import.meta.url)).replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
const vec = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };
const tool = (name, description, properties, required = []) => ({ name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false } });
export const brepTools = [
  tool('get_document_summary', 'Read saved exact BRep scene. All lengths in millimeters.', {}),
  tool('get_object_info', 'Read object bounds, solid validity and current edge count. Edge indices are zero-based.', { id: { type: 'string' } }, ['id']),
  tool('create_object', 'Create a precise solid. BOX origin is minimum corner; SPHERE/TORUS origin is center; CYLINDER/CONE origin is base center, axis +Z. All dimensions mm; colors 0–255.', {
    type: { type: 'string', enum: ['BOX', 'SPHERE', 'CYLINDER', 'CONE', 'TORUS'] }, name: { type: 'string' }, origin: vec, dimensions: vec,
    radius: { type: 'number' }, height: { type: 'number' }, topRadius: { type: 'number' }, minorRadius: { type: 'number' }, color: vec,
  }, ['type', 'name', 'origin']),
  tool('modify_object', 'Modify a saved solid. Boolean toolId must reference another object; removeTool defaults true. Fillet edges omitted means all current edges. Rotate angle in degrees; scale about origin. Every successful change is saved.', {
    id: { type: 'string' }, operation: { type: 'string', enum: ['translate', 'rotate', 'scale', 'union', 'difference', 'intersection', 'fillet', 'appearance'] },
    translation: vec, axis: vec, origin: vec, angle: { type: 'number' }, scale: vec, toolId: { type: 'string' }, removeTool: { type: 'boolean' }, radius: { type: 'number' }, edges: { type: 'array', items: { type: 'integer', minimum: 0 } }, color: vec, name: { type: 'string' },
  }, ['id', 'operation']),
  tool('save_document', 'Verify saved project and publish a standard USD mesh alongside the editable .adbrep project.', {}),
];

export function brepPython() {
  const env = readLocalEnvironment();
  const local = path.join(projectRoot, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  return env.BREP_PYTHON || (existsSync(local) ? local : process.platform === 'win32' ? 'python' : 'python3');
}

export function runBrepWorker(input, { signal, python = brepPython(), timeout = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('BRep 任务已停止')); return; }
    const child = spawn(python, [runtime], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let stdout = '', stderr = '', stopped = false;
    const abort = () => { stopped = true; child.kill(); };
    const timer = setTimeout(abort, timeout);
    signal?.addEventListener('abort', abort, { once: true });
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); };
    child.on('error', error => { cleanup(); reject(new Error(`BRep 运行时无法启动：${error.message}。请配置 BREP_PYTHON。`, { cause: error })); });
    child.stdout.on('data', data => { stdout += data; if (stdout.length > 2 * 1024 * 1024) abort(); });
    child.stderr.on('data', data => { stderr = (stderr + data).slice(-4000); });
    child.stdin.on('error', () => {});
    child.on('close', code => {
      cleanup();
      if (stopped) { reject(new Error(signal?.aborted ? 'BRep 任务已停止，已保存模型保留' : 'BRep 运算超时，已保存模型保留')); return; }
      const line = stdout.split(/\r?\n/).findLast(value => value.startsWith('ADIFY_RESULT='));
      if (code !== 0 || !line) { reject(new Error(`BRep 进程未正常完成 (${code})：${stderr || stdout.slice(-1000)}`)); return; }
      try { resolve(JSON.parse(line.slice('ADIFY_RESULT='.length))); } catch { reject(new Error('BRep 返回了无效结果')); }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

let probeCache;
export async function getBrepStatus() {
  if (!probeCache || Date.now() - probeCache.time > 30000) {
    probeCache = { time: Date.now(), promise: runBrepWorker({ command: 'probe' }, { timeout: 15000 }).then(result => ({ id: 'brep', name: 'BRep', state: result.ok ? 'connected' : 'setup', detail: result.ok ? 'USD BRep · 精确几何内核已就绪' : '请安装 USD BRep 并配置 BREP_PYTHON' })).catch(() => ({ id: 'brep', name: 'BRep', state: 'setup', detail: '需要 Python 3.12 与 usd-brep' })) };
  }
  return probeCache.promise;
}

export async function resolveBrepFile(directory, file, mustExist = true) {
  if (typeof file !== 'string' || !file || file.includes('/') || file.includes('\\') || file.includes(':') || path.extname(file).toLowerCase() !== '.adbrep') throw new Error('无效的 BRep 工程文件');
  const base = await realpath(directory);
  const resolved = path.join(base, file);
  try {
    const actual = await realpath(resolved);
    if (path.dirname(actual).toLowerCase() !== base.toLowerCase()) throw new Error('BRep 工程必须位于模型库');
  } catch (error) { if (mustExist || error.code !== 'ENOENT') throw error; }
  return resolved;
}

export async function readBrepPreview(directory, file, revision) {
  const resolved = await resolveBrepFile(directory, file);
  if ((await stat(resolved)).size > 64 * 1024 * 1024) throw new Error('BRep 文件超过预览容量');
  const project = JSON.parse(await readFile(resolved, 'utf8'));
  if (project.format !== 'adify-brep' || project.version !== 1 || !Array.isArray(project.objects)) throw new Error('无效的 Adify BRep 文件');
  if (revision && project.revision === revision) return { unchanged: true, revision };
  if (project.objects.length > 100 || typeof project.revision !== 'string') throw new Error('无效的 BRep 模型数据');
  const objects = project.objects.map(item => {
    const { positions, indices, normals } = item.preview || {};
    if (typeof item.id !== 'string' || !Array.isArray(positions) || positions.length > 600000 || positions.length % 3 || !positions.every(Number.isFinite) || !Array.isArray(indices) || indices.length > 1200000 || indices.length % 3 || !indices.every(i => Number.isInteger(i) && i >= 0 && i < positions.length / 3) || !Array.isArray(item.color) || item.color.length !== 3 || !item.color.every(c => Number.isFinite(c) && c >= 0 && c <= 255)) throw new Error('BRep 预览几何无效');
    if (normals && (!Array.isArray(normals) || normals.length !== indices.length * 3 || !normals.every(Number.isFinite))) throw new Error('BRep 预览法线无效');
    return { id: item.id, name: item.name, revision: project.revision, kind: 'mesh', color: item.color, positions, indices, normals };
  });
  return { documentId: file, name: file, units: project.units, revision: project.revision, objects, skipped: [], vertexCount: objects.reduce((count, item) => count + item.positions.length / 3, 0) };
}

export async function prepareBrepSession({ directory, jobId, brepModelFile, signal, worker = runBrepWorker }) {
  await mkdir(directory, { recursive: true });
  const modelFile = brepModelFile || `BRep-${jobId}.adbrep`;
  const file = await resolveBrepFile(directory, modelFile, Boolean(brepModelFile));
  const result = await worker({ command: 'init', file }, { signal });
  if (!result.ok) throw new Error(`BRep 未就绪：${result.error}。请安装 usd-brep 并设置 BREP_PYTHON。`);
  return { modelFile, continued: Boolean(brepModelFile), connect: async () => ({
    tools: brepTools,
    call: async (name, args, options) => {
      if (!brepTools.some(tool => tool.name === name)) throw new Error('未知 BRep 工具');
      const response = await worker({ command: name, file, arguments: args }, { signal: options?.signal || signal });
      return { isError: !response.ok, content: [{ type: 'text', text: response.ok ? JSON.stringify(response.result) : response.error }] };
    },
    close: async () => {},
  }) };
}
