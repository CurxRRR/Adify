import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';

const root = process.cwd();
const packagedExecutable = process.argv[2];
const executable = packagedExecutable
  ? path.resolve(root, packagedExecutable)
  : path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const args = packagedExecutable ? [] : ['.'];
const environment = { ...process.env, ELECTRON_SMOKE_TEST: '1' };
const fixtureDirectory = await mkdtemp(path.join(os.tmpdir(), 'adify-smoke-models-'));
environment.MODELING_MODEL_DIRECTORY = fixtureDirectory;
for (const file of ['smoke.3dm', 'empty-a.blend', 'empty-b.blend']) {
  await writeFile(path.join(fixtureDirectory, file), 'smoke fixture');
  if (file.endsWith('.blend')) {
    await writeFile(path.join(fixtureDirectory, file + '.preview.json'), JSON.stringify({
      documentId: file, name: file, units: 'Meters', revision: file,
      objects: [], skipped: [], vertexCount: 0,
    }));
  }
}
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

child.on('exit', async (code) => {
  clearTimeout(timer);
  await rm(fixtureDirectory, { recursive: true, force: true });
  if (process.exitCode !== 1) process.exitCode = code || 0;
});
