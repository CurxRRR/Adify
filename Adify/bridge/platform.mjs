import { access, readdir, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readLocalEnvironment } from './llm-config.mjs';

export function pythonExecutable(server, platform = process.platform) {
  return path.join(server, '.venv', ...(platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));
}

export function electronRuntimeRelativePath(platform = process.platform) {
  if (platform === 'darwin') return 'Electron.app/Contents/MacOS/Electron';
  return platform === 'win32' ? 'electron.exe' : 'electron';
}

export function desktopDirectories({ projectRoot, isPackaged, executable = process.execPath, userData, platform = process.platform, environment = process.env }) {
  const executableDirectory = path.dirname(executable);
  // A signed /Applications/*.app and mounted DMG are not writable workspaces.
  const workspace = !isPackaged ? path.resolve(projectRoot, '..')
    : platform === 'darwin' ? userData
      : path.basename(executableDirectory) === 'win-unpacked' ? path.resolve(executableDirectory, '../../..') : executableDirectory;
  return {
    workspace,
    configFile: environment.MODELING_CONFIG_FILE ? path.resolve(environment.MODELING_CONFIG_FILE) : path.join(workspace, '.env.local'),
    modelDirectory: environment.MODELING_MODEL_DIRECTORY ? path.resolve(environment.MODELING_MODEL_DIRECTORY) : path.join(workspace, 'models'),
  };
}

async function directories(root) {
  try {
    return (await readdir(root, { withFileTypes: true }))
      .filter(entry => entry.isDirectory() || entry.isSymbolicLink())
      .map(entry => entry.name).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) return [];
    throw error;
  }
}

export async function findModelingApplication(appId, { platform = process.platform, environment = readLocalEnvironment(), home = os.homedir(), applicationDirectories = ['/Applications', path.join(home, 'Applications')] } = {}) {
  if (!['blender', 'rhino'].includes(appId)) throw new Error('Only Rhino and Blender can be launched');
  const variable = appId === 'blender' ? 'BLENDER_EXE' : 'RHINO_EXE';
  const bundleExecutable = appId === 'blender' ? 'blender' : 'Rhinoceros';
  const normalize = value => {
    const expanded = value.startsWith('~/') ? path.join(home, value.slice(2)) : value;
    return platform === 'darwin' && expanded.replace(/[\\/]+$/, '').endsWith('.app')
      ? path.join(expanded, 'Contents', 'MacOS', bundleExecutable) : expanded;
  };
  const usable = async candidate => {
    try {
      if (!(await stat(candidate)).isFile()) return false;
      await access(candidate, platform === 'win32' ? constants.F_OK : constants.X_OK);
      return true;
    } catch { return false; }
  };
  // A bad explicit override should not silently launch a different installation.
  if (environment[variable]?.trim()) {
    const executable = normalize(environment[variable].trim());
    if (await usable(executable)) return executable;
    throw new Error(`${variable} 指向的程序不存在或不可执行，请检查 .env.local 中的路径`);
  }
  const candidates = [];
  if (platform === 'darwin') {
    for (const root of applicationDirectories) {
      const entries = await directories(root);
      const matching = entries.filter(name => appId === 'blender' ? /^blender.*\.app$/i.test(name) : /^(rhino(?:ceros)?)(?:[ .-].*)?\.app$/i.test(name));
      // Prefer a stable Rhino release over RhinoWIP.
      const preferred = appId === 'blender' ? ['Blender.app'] : ['Rhino 9.app', 'Rhino 8.app', 'Rhinoceros.app'];
      for (const name of new Set([...preferred, ...matching])) candidates.push(normalize(path.join(root, name)));
      if (appId === 'blender') {
        for (const name of entries.filter(name => /^blender/i.test(name) && !name.endsWith('.app'))) {
          candidates.push(normalize(path.join(root, name, 'Blender.app')));
        }
      }
    }
  } else if (platform === 'win32') {
    const root = environment.ProgramFiles || 'C:\\Program Files';
    if (appId === 'blender') {
      const foundation = path.join(root, 'Blender Foundation');
      for (const name of await directories(foundation)) candidates.push(path.join(foundation, name, 'blender.exe'));
    } else {
      for (const version of [9, 8, 7, 6]) candidates.push(path.join(root, `Rhino ${version}`, 'System', 'Rhino.exe'));
    }
  }
  if (appId === 'blender') {
    for (const root of (environment.PATH || '').split(platform === 'win32' ? ';' : ':').filter(Boolean)) {
      candidates.push(path.join(root, platform === 'win32' ? 'blender.exe' : 'blender'));
    }
  }
  for (const candidate of candidates) if (await usable(candidate)) return candidate;
  return null;
}

export function modelingLaunchCommand(appId, executable, { modelFile, mcp = false, platform = process.platform } = {}) {
  const files = modelFile ? [modelFile] : [];
  if (appId === 'rhino' && platform === 'darwin') {
    const marker = '.app/Contents/MacOS/';
    const index = executable.lastIndexOf(marker);
    const flags = mcp ? ['-nosplash', '-runscript', '_mcpstart'] : [];
    if (index !== -1) {
      return { command: '/usr/bin/open', args: ['-a', executable.slice(0, index + 4), ...files, ...(flags.length ? ['--args', ...flags] : [])], waitForExit: true };
    }
    return { command: executable, args: [...files, ...flags], waitForExit: false };
  }
  return { command: executable, args: appId === 'rhino' && mcp ? ['/nosplash', ...files, '/runscript=_mcpstart'] : files, waitForExit: false };
}
