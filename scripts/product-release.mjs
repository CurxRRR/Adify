// npm run product:win. Build a self-contained desktop package without traversing
// a shared worktree node_modules junction or copying the source tree/config.
import { execFileSync } from 'node:child_process';
import {
  copyFile,
  cp,
  mkdtemp,
  mkdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { resolve, join } from 'node:path';

const readJson = async (name) => JSON.parse(await readFile(name, 'utf8'));
const [pkg, lock] = await Promise.all([
  readJson('package.json'),
  readJson('package-lock.json'),
]);
const version = pkg.devDependencies.electron;
const runtime = ['@modelcontextprotocol/sdk', 'rhino3dm'];
pkg.dependencies = Object.fromEntries(
  runtime.map((name) => [name, pkg.dependencies[name]]),
);
delete pkg.devDependencies;
delete pkg.scripts;
lock.packages[''].dependencies = pkg.dependencies;
delete lock.packages[''].devDependencies;
pkg.build.electronVersion = version;
pkg.build.electronDist = resolve('node_modules/electron/dist');
pkg.build.files.push('!bridge/*.test.mjs', '!electron/*.test.mjs');

await mkdir('outputs', { recursive: true });
const stage = await mkdtemp(resolve('outputs', 'product-release-'));
const run = (script, args, cwd = process.cwd()) =>
  execFileSync(process.execPath, [script, ...args], {
    cwd,
    stdio: 'inherit',
    windowsHide: true,
  });
try {
  await Promise.all([
    writeFile(join(stage, 'package.json'), JSON.stringify(pkg)),
    writeFile(join(stage, 'package-lock.json'), JSON.stringify(lock)),
    ...[
      'dist-electron/renderer',
      'bridge',
      'electron',
      'LICENSE',
      'licenses',
      'rhinomcp/LICENSE',
      'THIRD_PARTY.md',
    ].map((file) => cp(file, join(stage, file), { recursive: true })),
  ]);
  run(
    process.env.npm_execpath,
    [
      'install',
      '--prefer-offline',
      '--omit=dev',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
    ],
    stage,
  );
  run(resolve('node_modules/electron-builder/cli.js'), [
    '--projectDir',
    stage,
    '--win',
    'nsis',
    '--x64',
  ]);
  await copyFile(
    join(stage, 'release', 'Adify-' + pkg.version + '-x64.exe'),
    resolve('dist-product', 'adify', 'Adify-Windows-x64.exe'),
  );
  console.log('Product ready: dist-product/adify/');
} finally {
  await rm(stage, { recursive: true, force: true });
}
