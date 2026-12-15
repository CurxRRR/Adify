import { spawn } from 'node:child_process';
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
const child = spawn((await import('electron')).default, ['scripts/canvas-smoke-main.mjs'], { env: environment, windowsHide: true, stdio: 'inherit' });
let timedOut = false;
const timeout = setTimeout(() => { timedOut = true; child.kill(); process.exitCode = 1; }, 180000);
child.on('error', error => { clearTimeout(timeout); console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { clearTimeout(timeout); process.exitCode = timedOut ? 1 : code ?? 1; });
