import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';

const root = process.cwd();
let packagedExecutable = process.argv[2];
if (packagedExecutable === '--packaged') {
  packagedExecutable = process.platform === 'darwin'
    ? `release/${process.arch === 'x64' ? 'mac' : `mac-${process.arch}`}/Adify.app/Contents/MacOS/Adify`
    : 'release/win-unpacked/Adify.exe';
} else if (packagedExecutable?.endsWith('.app')) {
  packagedExecutable = path.join(packagedExecutable, 'Contents', 'MacOS', 'Adify');
}
const executable = packagedExecutable ? path.resolve(root, packagedExecutable) : (await import('electron')).default;
const fixtureDirectory = await mkdtemp(path.join(os.tmpdir(), 'adify-smoke-'));
const environment = {
  ...process.env, ELECTRON_SMOKE_TEST: '1',
  ELECTRON_SMOKE_USER_DATA: path.join(fixtureDirectory, 'user-data'),
  ELECTRON_SMOKE_REFERENCE_CLIP: path.join(root, 'scripts', 'fixtures', 'reference-motion.webm'),
  MODELING_MODEL_DIRECTORY: path.join(fixtureDirectory, 'models'),
  MODELING_CONFIG_FILE: path.join(fixtureDirectory, '.env.local'),
};
delete environment.ELECTRON_RUN_AS_NODE;

try {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(environment.MODELING_MODEL_DIRECTORY);
  await writeFile(environment.MODELING_CONFIG_FILE, '');
  for (const file of ['smoke.3dm', 'empty-a.blend', 'empty-b.blend']) {
    await writeFile(path.join(environment.MODELING_MODEL_DIRECTORY, file), 'smoke fixture');
    if (file.endsWith('.blend')) {
      await writeFile(path.join(environment.MODELING_MODEL_DIRECTORY, file + '.preview.json'), JSON.stringify({
        documentId: file, name: file, units: 'Meters', revision: file,
        objects: [], skipped: [], vertexCount: 0,
      }));
    }
  }
  await new Promise((resolve, reject) => {
    const child = spawn(executable, packagedExecutable ? [] : ['.'], { cwd: root, env: environment, stdio: 'inherit' });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Electron smoke test timed out'));
    }, 60000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`Electron smoke test failed (${signal || code})`));
    });
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await rm(fixtureDirectory, { recursive: true, force: true });
}
