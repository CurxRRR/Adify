import { stat } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

async function fileVersion(file) {
  try {
    const value = await stat(file);
    return value.size > 0 ? `${value.ino}:${value.size}:${value.mtimeMs}:${value.ctimeMs}` : '';
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

// macOS RunScript can return before the queued file command has finished.
export async function waitForRhinoState(check, { signal, timeout = 30000, interval = 100 } = {}) {
  const deadline = Date.now() + timeout;
  do {
    signal?.throwIfAborted();
    if (await check()) return;
    await delay(interval, undefined, { signal });
  } while (Date.now() < deadline);
  throw new Error('等待 Rhino 文件操作完成超时；请检查 Rhino 命令栏');
}

export async function saveRhinoFile(file, run, options = {}) {
  const before = await fileVersion(file);
  options.signal?.throwIfAborted();
  await run();
  let previous = '';
  let stableSince = Date.now();
  await waitForRhinoState(async () => {
    const current = await fileVersion(file);
    if (!current || current === before || current !== previous) {
      previous = current;
      stableSince = Date.now();
      return false;
    }
    return Date.now() - stableSince >= (options.stableFor ?? 750);
  }, options);
}

export const isRhinoDocumentUnavailable = error => /Error getting document summary:.*Object reference not set to an instance of an object/.test(error.message);

export async function waitForRhinoDocument(check, options) {
  await waitForRhinoState(async () => {
    try { return await check(); }
    catch (error) {
      // Rhino for Mac briefly has no ActiveDoc while changing native windows.
      // Older RhinoMCP plugins report that state as a null-reference error.
      if (isRhinoDocumentUnavailable(error)) return false;
      throw error;
    }
  }, options);
}
