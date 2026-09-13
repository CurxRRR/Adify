import { app, BrowserWindow, ipcMain } from 'electron';
import { spawn } from 'node:child_process';
import { access, readFile, readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJob, getJobs, getStatuses } from '../bridge/server.mjs';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(currentDir, '..');
const modelDirectory = process.env.MODELING_MODEL_DIRECTORY
  ? path.resolve(process.env.MODELING_MODEL_DIRECTORY)
  : path.resolve(projectRoot, '..', 'models');
const developmentUrl = process.env.ELECTRON_RENDERER_URL;
const smokeTest = process.env.ELECTRON_SMOKE_TEST === '1';

async function readModelCatalog() {
  try {
    const contents = await readFile(
      path.join(modelDirectory, 'catalog.json'),
      'utf8',
    );
    const catalog = JSON.parse(contents);
    return Array.isArray(catalog.models) ? catalog.models : [];
  } catch {
    return [];
  }
}

async function listModels() {
  const [entries, catalog] = await Promise.all([
    readdir(modelDirectory, { withFileTypes: true }),
    readModelCatalog(),
  ]);
  const modelFiles = entries
    .filter(
      (entry) =>
        entry.isFile() && path.extname(entry.name).toLowerCase() === '.3dm',
    )
    .sort((left, right) => left.name.localeCompare(right.name, 'en'));

  return Promise.all(
    modelFiles.map(async (entry) => {
      const metadata = catalog.find((item) => item.file === entry.name) ?? {};
      const fileStats = await stat(path.join(modelDirectory, entry.name));
      return {
        id: metadata.id || path.parse(entry.name).name.toLowerCase(),
        name: metadata.name || path.parse(entry.name).name,
        nameZh: metadata.nameZh || metadata.name || path.parse(entry.name).name,
        file: entry.name,
        format: 'Rhino 3DM',
        objectCount: metadata.objects,
        layerCount: metadata.layers,
        sizeBytes: fileStats.size,
        directory: modelDirectory,
      };
    }),
  );
}

function resolveModelFile(fileName) {
  if (
    typeof fileName !== 'string' ||
    path.basename(fileName) !== fileName ||
    path.extname(fileName).toLowerCase() !== '.3dm'
  ) {
    throw new Error('Invalid model file name');
  }
  return path.join(modelDirectory, fileName);
}

async function firstExistingFile(candidates) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Continue looking through known installation locations.
    }
  }
  return null;
}

async function findBlenderExecutables() {
  const root = path.join(
    process.env.ProgramFiles || 'C:\\Program Files',
    'Blender Foundation',
  );
  try {
    const entries = await readdir(root, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .sort((left, right) =>
        right.name.localeCompare(left.name, 'en', { numeric: true }),
      )
      .map((entry) => path.join(root, entry.name, 'blender.exe'));
  } catch {
    return [];
  }
}

async function findModelingApplication(appId) {
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  if (appId === 'rhino') {
    return firstExistingFile([
      process.env.RHINO_EXE,
      path.join(programFiles, 'Rhino 9', 'System', 'Rhino.exe'),
      path.join(programFiles, 'Rhino 8', 'System', 'Rhino.exe'),
      path.join(programFiles, 'Rhino 7', 'System', 'Rhino.exe'),
      path.join(programFiles, 'Rhino 6', 'System', 'Rhino.exe'),
    ]);
  }
  if (appId === 'blender') {
    return firstExistingFile([
      process.env.BLENDER_EXE,
      ...(await findBlenderExecutables()),
    ]);
  }
  throw new Error('Only Rhino and Blender can be launched');
}

async function launchModelingApplication(appId, modelFile) {
  const executable = await findModelingApplication(appId);
  if (!executable) {
    throw new Error(
      appId === 'rhino'
        ? '未找到 Rhino，请在设置中配置 RHINO_EXE'
        : '未找到 Blender，请在设置中配置 BLENDER_EXE',
    );
  }
  const openedModel =
    appId === 'rhino' && modelFile ? resolveModelFile(modelFile) : undefined;
  await new Promise((resolve, reject) => {
    const child = spawn(executable, openedModel ? [openedModel] : [], {
      detached: true,
      stdio: 'ignore',
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
  return { ok: true, appId, executable, openedModel };
}

if (smokeTest) {
  app.setPath(
    'userData',
    path.join(os.tmpdir(), `modeling-console-smoke-${process.pid}`),
  );
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-software-rasterizer');
  app.commandLine.appendSwitch('in-process-gpu');
  app.commandLine.appendSwitch('use-gl', 'disabled');
}

ipcMain.handle('modeling:get-status', async () => ({
  bridge: 'electron',
  mode: 'staging-only',
  apps: await getStatuses(),
}));
ipcMain.handle('modeling:create-job', (_event, input) => createJob(input));
ipcMain.handle('modeling:get-jobs', () => ({ jobs: getJobs() }));
ipcMain.handle('modeling:get-models', async () => ({
  directory: modelDirectory,
  models: await listModels(),
}));
ipcMain.handle('modeling:read-model', async (_event, fileName) => {
  const file = await readFile(resolveModelFile(fileName));
  return Uint8Array.from(file).buffer;
});
ipcMain.handle('modeling:launch-app', (_event, appId, modelFile) =>
  launchModelingApplication(appId, modelFile),
);

function senderWindow(event) {
  return BrowserWindow.fromWebContents(event.sender);
}

ipcMain.on('window:minimize', (event) => senderWindow(event)?.minimize());
ipcMain.on('window:toggle-maximize', (event) => {
  const window = senderWindow(event);
  if (!window) return;
  if (window.isMaximized()) window.unmaximize();
  else window.maximize();
});
ipcMain.on('window:close', (event) => senderWindow(event)?.close());

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 680,
    backgroundColor: '#070a0d',
    title: '阿迪',
    frame: true,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(currentDir, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: Boolean(developmentUrl),
    },
  });

  window.once('ready-to-show', () => {
    if (!smokeTest) window.show();
  });
  window.webContents.once('did-fail-load', (_event, code, description) => {
    console.error(`Electron renderer failed: ${code} ${description}`);
    if (smokeTest) app.exit(1);
  });
  window.webContents.once('did-finish-load', async () => {
    if (!smokeTest) return;
    try {
      const result = await window.webContents.executeJavaScript(`(async () => {
        const findButton = (label) => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === label);
        const wait = (duration) => new Promise((resolve) => setTimeout(resolve, duration));
        const targetsReady = ['选择 Rhino', '选择 Blender', '选择 AutoCAD', '选择 SolidWorks'].every((label) => document.querySelector('[aria-label="' + label + '"]'));
      const promptReady = Boolean(document.querySelector('textarea[placeholder="描述你希望创建或修改的模型……"]'));
        const viewModesReady = ['左视图', '顶视图', '正视图'].every((label) => [...document.querySelectorAll('button[aria-label^="切换到视角"]')].some((button) => button.textContent?.includes(label)));
        const cameraModelsReady = document.querySelectorAll('.camera-model').length === 3;
        const cameraFitReady = document.querySelectorAll('[data-model-framing="fit-all"]').length === 3;
        const cameraButtons = [...document.querySelectorAll('button[aria-label^="切换到视角"]')];
        const cameraLabelsReady = ['壹', '贰', '叁'].every((label, index) => cameraButtons[index]?.textContent?.includes(label));
        const indicatorReady = Boolean(document.querySelector('[aria-label="任务阶段指示灯"]'));
        const modelRotationReady = Boolean(document.querySelector('[data-interactive-model]'));
        const spatialTabsReady = ['01 模型', '02 构件', '03 空间'].every((label) => findButton(label));
        const settingsButton = document.querySelector('[aria-label="打开设置"]');
        const darkThemeReady = Boolean(document.querySelector('main.theme-dark'));
        cameraButtons[1]?.click();
        await wait(40);
        const cameraViewChanged = Boolean(document.querySelector('[data-camera-view="top"]'));
        settingsButton?.click();
        await wait(40);
        const settingsReady = Boolean(findButton('英文') && findButton('白色'));
        findButton('白色')?.click();
        await wait(40);
        const lightThemeReady = Boolean(document.querySelector('main.theme-light'));
        findButton('英文')?.click();
        await wait(40);
        const englishReady = document.body.textContent.includes('Adify') && document.body.textContent.includes('Settings');
        const submit = findButton('Submit command');
        submit?.click();
        await wait(80);
        const taskQueued = document.body.textContent.includes('added to the safe queue') || document.body.textContent.includes('Validating model command');
        return {
          title: document.title,
          desktopApi: typeof window.modelingDesktop?.getStatus === 'function',
          windowControls: typeof window.modelingDesktop?.minimizeWindow === 'function',
          rootReady: Boolean(document.querySelector('#root > *')),
          targetsReady,
          promptReady,
          viewModesReady,
          cameraModelsReady,
          cameraFitReady,
          cameraLabelsReady,
          indicatorReady,
          modelRotationReady,
          spatialTabsReady,
          darkThemeReady,
          settingsReady,
          lightThemeReady,
          englishReady,
          cameraViewChanged,
          taskQueued,
        };
      })()`);
      console.log(`ELECTRON_SMOKE_RESULT=${JSON.stringify(result)}`);
      app.exit(Object.values(result).every(Boolean) ? 0 : 1);
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (developmentUrl) {
      if (!url.startsWith(developmentUrl)) event.preventDefault();
      return;
    }
    if (!url.startsWith('file:')) event.preventDefault();
  });

  if (developmentUrl) {
    void window.loadURL(developmentUrl);
  } else {
    void window.loadFile(
      path.join(projectRoot, 'dist-electron', 'renderer', 'index.html'),
    );
  }
}

void app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
