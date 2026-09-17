import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, copyFile, access, unlink, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectBlenderMcp } from './blender-mcp.mjs';

const sessions = new Map();
const previews = new Map();
export function hasBlenderSession() { return sessions.size > 0; }

export function resumeBlenderSession(modelFile) {
  const session = sessions.get(modelFile);
  if (!session) return null;
  return { modelFile, pid: session.child.pid, connect: () => connectBlenderMcp(session.endpoint) };
}

export function resolveBlendFile(directory, file) {
  if (typeof file !== 'string' || path.basename(file) !== file || !file.toLowerCase().endsWith('.blend')) throw new Error('Invalid Blender model file');
  return path.join(directory, file);
}

export async function readBlenderPreview(directory, file, revision) {
  const previewFile = resolveBlendFile(directory, file) + '.preview.json';
  let fileStat;
  try { fileStat = await stat(previewFile, { bigint: true }); }
  catch (error) { previews.delete(previewFile); throw error; }
  const signature = `${fileStat.mtimeNs}:${fileStat.ctimeNs}:${fileStat.size}`;
  let cached = previews.get(previewFile);
  if (!cached || cached.signature !== signature) {
    cached = { signature, promise: readFile(previewFile, 'utf8').then(contents => {
      const data = JSON.parse(contents);
      if (!data.documentId || !Array.isArray(data.objects) || !Array.isArray(data.skipped)) throw new Error('Invalid Blender preview');
      return data;
    }) };
    previews.set(previewFile, cached);
    if (previews.size > 8) previews.delete(previews.keys().next().value);
  }
  let data;
  try { data = await cached.promise; }
  catch (error) {
    if (previews.get(previewFile) === cached) previews.delete(previewFile);
    throw error;
  }
  return data.revision === revision ? { unchanged: true, revision } : data;
}

export async function prepareBlenderSession({ executable, directory, jobId, signal, launch = spawn }) {
  if (!executable) throw new Error('未找到 Blender，请安装 Blender 或配置 BLENDER_EXE');
  if (!/^JOB-[A-F0-9]+$/.test(jobId)) throw new Error('Invalid Blender task ID');
  if (signal?.aborted) throw new Error('已停止等待 Blender 启动');
  await mkdir(directory, { recursive: true });
  const modelFile = `Blender-${jobId}.blend`;
  const file = resolveBlendFile(directory, modelFile);
  try { await access(file); throw new Error('任务文件已存在，不能覆盖'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  // Blender cannot execute a Python file inside Electron's asar archive.
  const runtime = path.join(directory, '.adify-blender-runtime.py');
  await copyFile(fileURLToPath(new URL('./blender-runtime.py', import.meta.url)), runtime);
  const token = randomBytes(32).toString('hex');
  if (signal?.aborted) throw new Error('已停止等待 Blender 启动');
  const child = launch(executable, ['--factory-startup', '--disable-autoexec', '--python', runtime], {
    detached: true, stdio: 'ignore', windowsHide: false,
    env: { ...process.env, ADIFY_BLENDER_FILE: file, ADIFY_BLENDER_TOKEN: token },
  });
  let launchError, exited = false;
  child.once('error', error => { launchError = error; });
  child.once('exit', () => { exited = true; sessions.delete(modelFile); void unlink(file + '.ready.json').catch(() => undefined); });
  child.unref();
  for (let attempt = 0; attempt < 120; attempt++) {
    if (signal?.aborted) throw new Error('已停止等待 Blender；独立窗口和已保存文件会保留');
    if (launchError || exited) throw new Error('Blender 启动失败，请检查安装和启动提示');
    let ready;
    try { ready = JSON.parse(await readFile(file + '.ready.json', 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (ready) {
      if (!Number.isInteger(ready.port) || ready.port < 1 || ready.port > 65535) throw new Error('Invalid Blender endpoint');
      const endpoint = { port: ready.port, token };
      sessions.set(modelFile, { child, endpoint });
      return { modelFile, pid: child.pid, connect: (options) => connectBlenderMcp(endpoint, { signal: options?.signal ?? signal }) };
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('Blender 启动超时，请检查 Blender 窗口；未执行建模操作');
}
