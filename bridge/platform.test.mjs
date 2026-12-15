import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { desktopDirectories, electronRuntimeRelativePath, findModelingApplication, modelingLaunchCommand, pythonExecutable } from './platform.mjs';
import { readLocalEnvironment } from './llm-config.mjs';

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'adify-platform-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function executable(file) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, '#!/bin/sh\nexit 0\n');
  await chmod(file, 0o755);
  return file;
}

void test('Mac discovers app bundles in system and user Applications, including paths with spaces', async t => {
  const root = await fixture(t);
  const system = path.join(root, 'Applications');
  const user = path.join(root, '用户 Applications');
  const blender = await executable(path.join(user, 'Blender 4.5.app', 'Contents', 'MacOS', 'blender'));
  const rhino = await executable(path.join(system, 'Rhino 8.app', 'Contents', 'MacOS', 'Rhinoceros'));
  const options = { platform: 'darwin', environment: {}, applicationDirectories: [system, user] };
  assert.equal(await findModelingApplication('blender', options), blender);
  assert.equal(await findModelingApplication('rhino', options), rhino);
});

void test('Mac supports explicit .app paths, nested Blender installs, and PATH executables', async t => {
  const root = await fixture(t);
  const bundle = path.join(root, 'Blender custom.app');
  const blender = await executable(path.join(bundle, 'Contents', 'MacOS', 'blender'));
  const options = { platform: 'darwin', home: root, applicationDirectories: [], environment: { BLENDER_EXE: '~/Blender custom.app/' } };
  assert.equal(await findModelingApplication('blender', options), blender);
  await rm(bundle, { recursive: true });
  const nested = await executable(path.join(root, 'Blender 5.2', 'Blender.app', 'Contents', 'MacOS', 'blender'));
  assert.equal(await findModelingApplication('blender', { ...options, environment: {}, applicationDirectories: [root] }), nested);
  const onPath = await executable(path.join(root, 'bin', 'blender'));
  // A Windows drive colon is not a valid entry in the simulated POSIX PATH.
  const searchDirectory = process.platform === 'win32' ? path.relative(process.cwd(), path.dirname(onPath)) : path.dirname(onPath);
  assert.equal(path.resolve(await findModelingApplication('blender', { ...options, environment: { PATH: searchDirectory } })), onPath);
});

void test('Windows Blender discovery reads installation folders and picks the newest version', async t => {
  const root = await fixture(t);
  await executable(path.join(root, 'Blender Foundation', 'Blender 4.9', 'blender.exe'));
  const latest = await executable(path.join(root, 'Blender Foundation', 'Blender 4.10', 'blender.exe'));
  assert.equal(await findModelingApplication('blender', { platform: 'win32', environment: { ProgramFiles: root } }), latest);
});

void test('Missing or non-executable overrides fail explicitly instead of selecting another application', async t => {
  const root = await fixture(t);
  const options = { platform: 'darwin', environment: { BLENDER_EXE: root }, applicationDirectories: [] };
  await assert.rejects(findModelingApplication('blender', options), /BLENDER_EXE/);
  const file = path.join(root, 'not-executable');
  await writeFile(file, 'data');
  // Windows has no POSIX executable bit; this check applies to Unix hosts.
  if (process.platform !== 'win32') {
    await assert.rejects(findModelingApplication('blender', { ...options, environment: { BLENDER_EXE: file } }), /不可执行/);
  }
  assert.equal(await findModelingApplication('blender', { ...options, environment: {} }), null);
});

void test('Rhino uses LaunchServices and Mac flags while preserving filenames as single arguments', () => {
  const modelFile = '/Users/test/模型 库/part.3dm';
  assert.deepEqual(modelingLaunchCommand('rhino', '/Applications/Rhino 8.app/Contents/MacOS/Rhinoceros', { platform: 'darwin', modelFile, mcp: true }), {
    command: '/usr/bin/open', args: ['-a', '/Applications/Rhino 8.app', modelFile, '--args', '-nosplash', '-runscript', '_mcpstart'], waitForExit: true,
  });
  assert.deepEqual(modelingLaunchCommand('rhino', 'Rhino.exe', { platform: 'win32', modelFile, mcp: true }).args, ['/nosplash', modelFile, '/runscript=_mcpstart']);
  assert.deepEqual(modelingLaunchCommand('blender', '/Applications/Blender.app/Contents/MacOS/blender', { platform: 'darwin', modelFile }).args, [modelFile]);
});

void test('Packaged Mac config and models live outside the application bundle; development retains workspace paths', () => {
  const options = { projectRoot: '/Applications/Adify.app/Contents/Resources/app.asar', executable: '/Applications/Adify.app/Contents/MacOS/Adify', userData: '/Users/test/Library/Application Support/Adify', platform: 'darwin', isPackaged: true, environment: {} };
  const result = desktopDirectories(options);
  assert.equal(result.configFile, path.join(options.userData, '.env.local'));
  assert.equal(result.modelDirectory, path.join(options.userData, 'models'));
  const development = desktopDirectories({ ...options, projectRoot: '/workspace/Adify', isPackaged: false });
  assert.equal(development.workspace, path.resolve('/workspace/Adify'));
  assert.equal(development.modelDirectory, path.resolve('/workspace/Adify/models'));
  assert.equal(development.configFile, path.resolve('/workspace/Adify/.env.local'));
  const unpacked = desktopDirectories({ ...options, platform: 'win32', executable: '/workspace/Adify/release/win-unpacked/Adify.exe' });
  assert.equal(unpacked.workspace, development.workspace);
  const overrides = desktopDirectories({ ...options, environment: { MODELING_CONFIG_FILE: '/custom/config', MODELING_MODEL_DIRECTORY: '/custom/models' } });
  assert.equal(overrides.configFile, path.resolve('/custom/config'));
  assert.equal(overrides.modelDirectory, path.resolve('/custom/models'));
});

void test('Python and Electron runtime paths follow the host platform', () => {
  assert.equal(pythonExecutable('/server', 'darwin'), path.join('/server', '.venv', 'bin', 'python'));
  assert.equal(pythonExecutable('/server', 'win32'), path.join('/server', '.venv', 'Scripts', 'python.exe'));
  assert.equal(electronRuntimeRelativePath('darwin'), 'Electron.app/Contents/MacOS/Electron');
  assert.equal(electronRuntimeRelativePath('win32'), 'electron.exe');
});

void test('Runtime settings read the configured env file and process overrides take precedence', async t => {
  const root = await fixture(t);
  const config = path.join(root, '.env.local');
  await writeFile(config, 'BLENDER_EXE="/Applications/Blender custom.app"\nRHINO_MCP_PORT=2999\n');
  assert.equal(readLocalEnvironment({ MODELING_CONFIG_FILE: config }).BLENDER_EXE, '/Applications/Blender custom.app');
  assert.equal(readLocalEnvironment({ MODELING_CONFIG_FILE: config, RHINO_MCP_PORT: '3999' }).RHINO_MCP_PORT, '3999');
});
