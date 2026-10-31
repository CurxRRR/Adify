import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const python = path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const run = args => new Promise((resolve, reject) => {
  const child = spawn('uv', args, { cwd: root, stdio: 'inherit', windowsHide: true });
  child.on('error', reject);
  child.on('exit', code => code === 0 ? resolve() : reject(new Error(`uv exited with code ${code}`)));
});
try {
  if (!existsSync(python)) await run(['venv', '--python', '3.12', '.venv']);
  const embedded = existsSync(path.join(path.dirname(python), 'python312._pth'));
  await run(['pip', 'install', '--python', python, ...(embedded ? ['--target', path.join(path.dirname(python), 'Lib', 'site-packages')] : []), '-r', 'bridge/brep-requirements.txt']);
  console.log(`BRep runtime ready: ${python}\nRun npm run brep:check to verify real geometry. Packaged apps: set BREP_PYTHON to this interpreter.`);
} catch (error) {
  console.error(`BRep setup failed: ${error.message}. Install uv and use Python 3.12 on Windows/Linux, or configure BREP_PYTHON for a source-built runtime.`);
  process.exitCode = 1;
}
