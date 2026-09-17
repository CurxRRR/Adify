import { spawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import electronExecutable from 'electron';
import { createServer } from 'vite';

const root = process.cwd();

export async function startDevelopmentRenderer(port = 5173) {
  const renderer = await createServer({
    configFile: path.join(root, 'vite.electron.config.ts'),
    server: { host: '127.0.0.1', port, strictPort: false },
  });
  try {
    await renderer.listen();
    return renderer;
  } catch (error) {
    await renderer.close();
    throw error;
  }
}

async function main() {
  let renderer;
  let desktop;
  let closing = false;
  const close = async (code = 0) => {
    if (closing) return;
    closing = true;
    process.exitCode = code;
    desktop?.kill();
    await renderer?.close();
  };
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());

  try {
    renderer = await startDevelopmentRenderer();
    if (closing) { await renderer.close(); return; }
    const rendererUrl = renderer.resolvedUrls?.local[0];
    if (!rendererUrl) throw new Error('无法获取桌面渲染服务地址');
    renderer.printUrls();
    const environment = { ...process.env, ELECTRON_RENDERER_URL: rendererUrl };
    delete environment.ELECTRON_RUN_AS_NODE;
    desktop = spawn(electronExecutable, ['.'], { cwd: root, stdio: 'inherit', env: environment });
    desktop.once('exit', code => void close(code ?? 1));
    desktop.once('error', error => { console.error(error.message); void close(1); });
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    await close(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
