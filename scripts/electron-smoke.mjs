import { spawn } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const packagedExecutable = process.argv[2];
const executable = packagedExecutable
  ? path.resolve(root, packagedExecutable)
  : path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const args = packagedExecutable ? [] : ['.'];
const environment = { ...process.env, ELECTRON_SMOKE_TEST: '1' };
delete environment.ELECTRON_RUN_AS_NODE;

const child = spawn(executable, args, {
  cwd: root,
  env: environment,
  stdio: 'inherit',
});

const timer = setTimeout(() => {
  child.kill();
  console.error('Electron smoke test timed out');
  process.exitCode = 1;
}, 20000);

child.on('exit', (code) => {
  clearTimeout(timer);
  if (process.exitCode !== 1) process.exitCode = code || 0;
});
