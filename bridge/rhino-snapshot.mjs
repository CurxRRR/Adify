import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { connectRhinoMcp, mcpText, mcpFailure } from './rhino-mcp.mjs';

const script = readFile(new URL('./rhino-snapshot.py', import.meta.url), 'utf8');
let connection;
let pending;
let idle;

function parseSnapshotOutput(output) {
  const records = output.trim().split(/\r?\n/).filter(Boolean);
  for (let index = records.length - 1; index >= 0; index--) {
    try {
      const value = JSON.parse(records[index]);
      if (Array.isArray(value?.objects) && Array.isArray(value?.skipped)) return value;
    } catch { /* Rhino may include non-JSON console output before the result. */ }
  }
  throw new Error('Rhino 返回了无效场景');
}

export function decodeSnapshot(result) {
  if (mcpFailure(result)) throw new Error(mcpText(result));
  const envelope = JSON.parse(mcpText(result));
  const response = envelope.result ?? envelope;
  if (!response.success) throw new Error(response.message || 'Rhino 几何读取失败');
  const snapshot = parseSnapshotOutput(response.output);
  if (!Array.isArray(snapshot.objects) || !Array.isArray(snapshot.skipped) || !snapshot.documentId) throw new Error('Rhino 返回了无效场景');
  for (const obj of snapshot.objects) {
    if (!Array.isArray(obj.color) || obj.color.length !== 3 || !obj.color.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) throw new Error('Rhino 返回了无效颜色');
    if (!obj.id || !['mesh', 'curve', 'point'].includes(obj.kind) || !Array.isArray(obj.positions) || obj.positions.length % 3 || !obj.positions.every(Number.isFinite) || !Array.isArray(obj.indices) || !obj.indices.every(i => Number.isInteger(i) && i >= 0 && i < obj.positions.length / 3)) throw new Error('Rhino 返回了无效几何');
    obj.revision = createHash('sha256').update(JSON.stringify(obj)).digest('hex');
  }
  snapshot.revision = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
  return snapshot;
}

export async function closeRhinoSnapshot() {
  clearTimeout(idle);
  const lease = connection;
  connection = undefined;
  if (lease) await (await lease).close();
}

export async function getRhinoSnapshot(revision) {
  clearTimeout(idle);
  pending ||= (async () => {
    connection ||= connectRhinoMcp();
    const client = await connection;
    return decodeSnapshot(await client.call('execute_rhinoscript_python_code', { code: await script }));
  })();
  try {
    const snapshot = await pending;
    return snapshot.revision === revision ? { unchanged: true, revision } : snapshot;
  } catch (error) {
    await closeRhinoSnapshot().catch(() => undefined);
    throw error;
  } finally {
    pending = undefined;
    clearTimeout(idle);
    idle = setTimeout(() => { void closeRhinoSnapshot().catch(() => undefined); }, 10000);
    idle.unref();
  }
}
