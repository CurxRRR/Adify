import { spawn } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const rendererUrl = 'http://127.0.0.1:5173';
const viteCli = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const electronCli = path.join(root, 'node_modules', 'electron', 'cli.js');
const children = [];
let closing = false;

function start(command, args, options = {}) {
  const child = spawn(command, args, { cwd: root, stdio: 'inherit', ...options });
  children.push(child);
  return child;
}

async function waitForRenderer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(rendererUrl);
      if (response.ok) return;
    } catch {
      // The renderer is still compiling.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('桌面渲染服务启动超时');
}

function close(code = 0) {
  if (closing) return;
  closing = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}

const renderer = start(process.execPath, [viteCli, '--config', 'vite.electron.config.ts', '--host', '127.0.0.1', '--port', '5173', '--strictPort']);
renderer.on('exit', (code) => {
  if (!closing) close(code || 1);
});

try {
  await waitForRenderer();
  const environment = { ...process.env, ELECTRON_RENDERER_URL: rendererUrl };
  delete environment.ELECTRON_RUN_AS_NODE;
  const desktop = start(process.execPath, [electronCli, '.'], { env: environment });
  desktop.on('exit', (code) => close(code || 0));
} catch (error) {
  console.error(error);
  close(1);
}

process.on('SIGINT', () => close());
process.on('SIGTERM', () => close());
