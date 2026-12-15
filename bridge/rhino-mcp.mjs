import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { access } from 'node:fs/promises';
import { pythonExecutable } from './platform.mjs';
import { readLocalEnvironment } from './llm-config.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';

export function mcpText(result) {
  return (result.content || []).filter((item) => item.type === 'text').map((item) => item.text).join('\n');
}

export function mcpFailure(result) {
  return Boolean(result.isError || /^(Error\b|Command failed:)/i.test(mcpText(result).trim()));
}

export function rhinoRuntimePaths(environment = readLocalEnvironment()) {
  const server = environment.RHINO_MCP_SERVER_DIRECTORY
    ? path.resolve(environment.RHINO_MCP_SERVER_DIRECTORY)
    : fileURLToPath(new URL('../rhinomcp/server', import.meta.url));
  return { server, python: environment.RHINO_MCP_PYTHON || pythonExecutable(server) };
}

async function createConnection() {
  const environment = readLocalEnvironment();
  const { server, python } = rhinoRuntimePaths(environment);
  try { await access(python); } catch { throw new Error('RhinoMCP 环境未安装，请在 rhinomcp/server 运行 uv sync --frozen --extra validation，或检查 RHINO_MCP_SERVER_DIRECTORY / RHINO_MCP_PYTHON'); }
  const transport = new StdioClientTransport({ command: python, args: ['-c', 'from rhinomcp.server import main; main()'], cwd: server, stderr: 'pipe', env: {
    ...getDefaultEnvironment(), PYTHONUNBUFFERED: '1', RHINO_MCP_HOST: '127.0.0.1', RHINO_MCP_PORT: environment.RHINO_MCP_PORT || '1999',
    RHINO_MCP_VALIDATE: 'strict', RHINO_MCP_PERCEPTION: '1',
  } });
  transport.stderr?.on('data', () => {});
  const client = new Client({ name: 'adify-rhino', version: '1.0.0' });
  try {
    await client.connect(transport, { timeout: 20000 });
    const { tools } = await client.listTools({}, { timeout: 10000 });
    return { tools, call: (name, args, options = {}) => client.callTool({ name, arguments: args }, undefined, { timeout: 45000, ...options }), close: () => client.close() };
  } catch (cause) {
    await transport.close().catch(() => undefined);
    throw new Error('RhinoMCP 服务连接失败，请检查 Python 环境以及 Rhino 中的 mcpstart', { cause });
  }
}

function waitForConnection(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const finish = (callback, value) => { signal.removeEventListener('abort', onAbort); callback(value); };
    const onAbort = () => finish(reject, signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(value => finish(resolve, value), error => finish(reject, error));
  });
}

// The planner and viewport share one ordered connection to Rhino.
export function createSharedConnector(create) {
  let session;
  let closing = Promise.resolve();
  const release = current => {
    current.references--;
    if (current.references !== 0) return Promise.resolve();
    if (session === current) session = undefined;
    // Cancellation during startup still owns the eventual connection cleanup.
    closing = current.promise.then(async connection => {
      await current.queue;
      await connection.close();
    }).catch(() => undefined);
    return closing;
  };
  return async function connect({ signal } = {}) {
    // A lease may close between starting this wait and resuming its microtask.
    // Observe the latest close before creating another subprocess.
    for (;;) {
      const pendingClose = closing;
      await waitForConnection(pendingClose, signal);
      if (pendingClose === closing) break;
    }
    signal?.throwIfAborted();
    session ||= { promise: Promise.resolve().then(create), references: 0, queue: Promise.resolve() };
    const current = session;
    current.references++;
    let connection;
    try {
      connection = await waitForConnection(current.promise, signal);
      signal?.throwIfAborted();
    }
    catch (error) {
      void release(current);
      throw error;
    }
    let closed = false;
    return {
      tools: connection.tools,
      call(name, args, options = {}) {
        if (closed) return Promise.reject(new Error('MCP connection closed'));
        const { signal } = options;
        if (signal?.aborted) return Promise.reject(signal.reason);
        // The SDK retains request-signal listeners. A per-call signal keeps those
        // listeners off the long-lived agent signal, including after 80 turns.
        const controller = signal ? new AbortController() : undefined;
        let dispatched = false;
        let onAbort;
        const aborted = signal && new Promise((_, reject) => {
          onAbort = () => {
            if (dispatched) current.failure = new Error('MCP command cancelled; previous command outcome unknown');
            controller.abort(signal.reason);
            reject(signal.reason);
          };
          signal.addEventListener('abort', onAbort, { once: true });
        });
        const next = current.queue.then(async () => {
          controller?.signal.throwIfAborted();
          if (current.failure) throw current.failure;
          try {
            dispatched = true;
            const result = await connection.call(name, args, { ...options, signal: controller?.signal });
            // An unknown result must stop queued commands too, even if a caller
            // accidentally submitted more work before reading this response.
            if (result?.isError) {
              let payload;
              try { payload = JSON.parse(mcpText(result)); } catch { /* Ordinary tool errors may be plain text. */ }
              if (payload?.outcomeUnknown) current.failure = new Error('MCP command outcome unknown; reconnect before continuing');
            }
            return result;
          } catch (cause) {
            current.failure = new Error('MCP connection interrupted; previous command outcome unknown', { cause });
            throw cause;
          }
        });
        current.queue = next.catch(() => undefined);
        return (aborted ? Promise.race([next, aborted]) : next).finally(() => {
          if (onAbort) signal.removeEventListener('abort', onAbort);
        });
      },
      async close() {
        if (closed) return;
        closed = true;
        await release(current);
      },
    };
  };
}
export const connectRhinoMcp = createSharedConnector(createConnection);
