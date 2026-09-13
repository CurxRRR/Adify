import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const HOST = '127.0.0.1';
const DEFAULT_PORT = Number(process.env.MODELING_BRIDGE_PORT || 8765);
const allowedOrigins = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

const software = [
  { id: 'rhino', name: 'Rhino', port: Number(process.env.RHINO_MCP_PORT || 1999), adapter: 'RhinoMCP' },
  { id: 'blender', name: 'Blender', port: Number(process.env.BLENDER_MCP_PORT || 9876), adapter: 'Blender MCP' },
  { id: 'autocad', name: 'AutoCAD', port: null, adapter: null },
  { id: 'solidworks', name: 'SolidWorks', port: null, adapter: null },
];
const jobs = [];

function probePort(port) {
  if (!port) return Promise.resolve(false);
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: HOST, port });
    const done = (connected) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(connected);
    };
    socket.setTimeout(700);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

export async function getStatuses() {
  return Promise.all(
    software.map(async (app) => {
      if (!app.adapter) {
        return { ...app, state: 'setup', detail: '等待安装本机适配器' };
      }
      const connected = await probePort(app.port);
      return {
        ...app,
        state: connected ? 'connected' : 'offline',
        detail: connected ? `${app.adapter} · 端口 ${app.port}` : `${app.adapter} 未启动 · 端口 ${app.port}`,
      };
    }),
  );
}

export function createJob(input) {
  const targets = Array.isArray(input?.targets) ? [...new Set(input.targets)] : [];
  const prompt = typeof input?.prompt === 'string' ? input.prompt.trim() : '';
  const allowedTargets = new Set(software.map((app) => app.id));

  if (!prompt || prompt.length > 8000) {
    throw new Error('建模指令不能为空且不能超过 8000 字符');
  }
  if (!targets.length || targets.some((target) => !allowedTargets.has(target))) {
    throw new Error('请选择有效的目标软件');
  }

  const job = {
    id: `JOB-${randomUUID().slice(0, 8).toUpperCase()}`,
    prompt,
    targets,
    safeMode: input.safeMode !== false,
    status: 'staged',
    createdAt: new Date().toISOString(),
    message: '任务已进入本地安全队列；需要接入 AI 规划器后才能向建模软件执行。',
  };
  jobs.push(job);
  if (jobs.length > 50) jobs.shift();
  return job;
}

export function getJobs() {
  return jobs.slice(-20).reverse();
}

function corsHeaders(origin) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (origin && allowedOrigins.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers.Vary = 'Origin';
  }
  return headers;
}

function send(res, status, value, origin) {
  res.writeHead(status, corsHeaders(origin));
  res.end(JSON.stringify(value));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    let settled = false;
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      if (settled) return;
      body += chunk;
      if (body.length > 64 * 1024) {
        settled = true;
        reject(new Error('请求内容过大'));
      }
    });
    req.on('end', () => {
      if (settled) return;
      try {
        settled = true;
        resolve(JSON.parse(body || '{}'));
      } catch {
        settled = true;
        reject(new Error('JSON 格式无效'));
      }
    });
    req.on('error', (error) => {
      if (!settled) reject(error);
    });
  });
}

export function createBridgeServer() {
  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin)) {
      send(res, 403, { error: '不允许的页面来源' }, origin);
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...corsHeaders(origin),
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }
    if (req.method === 'GET' && req.url === '/api/status') {
      send(res, 200, { bridge: 'online', mode: 'staging-only', apps: await getStatuses() }, origin);
      return;
    }
    if (req.method === 'GET' && req.url === '/api/jobs') {
      send(res, 200, { jobs: getJobs() }, origin);
      return;
    }
    if (req.method === 'POST' && req.url === '/api/jobs') {
      try {
        send(res, 202, createJob(await readJson(req)), origin);
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : '请求无效' }, origin);
      }
      return;
    }
    send(res, 404, { error: '接口不存在' }, origin);
  });
}

export function startBridge({ port = DEFAULT_PORT } = {}) {
  const server = createBridgeServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      server.removeListener('error', reject);
      console.log(`Modeling bridge listening on http://${HOST}:${port}`);
      resolve(server);
    });
  });
}

const entryPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (entryPath === import.meta.url) {
  startBridge().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
