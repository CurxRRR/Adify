import { app, BrowserWindow, dialog, ipcMain, screen } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { access, readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJob, getJobs, getStatuses, cancelJob } from '../bridge/server.mjs';
import { getRhinoSnapshot, closeRhinoSnapshot } from '../bridge/rhino-snapshot.mjs';
import { prepareBlenderSession, resumeBlenderSession, readBlenderPreview, resolveBlendFile } from '../bridge/blender-session.mjs';
import { deleteLibraryModel, importLibraryModel } from './model-library.mjs';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const previousUserData = path.join(app.getPath('appData'), '阿笛');
if (existsSync(previousUserData) && !existsSync(app.getPath('userData'))) {
  app.setPath('userData', previousUserData);
}
const projectRoot = path.resolve(currentDir, '..');
const executableDirectory = path.dirname(process.execPath);
const workspaceRoot = app.isPackaged
  ? path.basename(executableDirectory) === 'win-unpacked'
    ? path.resolve(executableDirectory, '../../..')
    : executableDirectory
  : path.resolve(projectRoot, '..');
process.env.MODELING_CONFIG_FILE ||= path.join(workspaceRoot, '.env.local');
const modelDirectory = process.env.MODELING_MODEL_DIRECTORY
  ? path.resolve(process.env.MODELING_MODEL_DIRECTORY)
  : path.join(workspaceRoot, 'models');
const developmentUrl = process.env.ELECTRON_RENDERER_URL;
const smokeTest = process.env.ELECTRON_SMOKE_TEST === '1';
ipcMain.handle('modeling:rhino-snapshot', (_event, revision) => getRhinoSnapshot(revision));
ipcMain.handle('modeling:blender-snapshot', (_event, file, revision) => readBlenderPreview(modelDirectory, file, revision));
app.on('before-quit', () => { void closeRhinoSnapshot().catch(() => undefined); });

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
        entry.isFile() && ['.3dm', '.blend'].includes(path.extname(entry.name).toLowerCase()),
    )
    .sort((left, right) => left.name.localeCompare(right.name, 'en'));

  return Promise.all(
    modelFiles.map(async (entry) => {
      const metadata = catalog.find((item) => item.file === entry.name) ?? {};
      const fileStats = await stat(path.join(modelDirectory, entry.name));
      const blender = entry.name.toLowerCase().endsWith('.blend');
      let preview;
      if (blender) { try { preview = await readBlenderPreview(modelDirectory, entry.name); } catch { /* No preview yet. */ } }
      return {
        id: metadata.id || path.parse(entry.name).name.toLowerCase(),
        name: metadata.name || path.parse(entry.name).name,
        nameZh: metadata.nameZh || metadata.name || path.parse(entry.name).name,
        file: entry.name,
        format: blender ? 'Blender' : 'Rhino 3DM',
        objectCount: preview?.objects.length ?? metadata.objects,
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

async function launchModelingApplication(appId, modelFile, mcp = false) {
  const executable = await findModelingApplication(appId);
  if (!executable) {
    throw new Error(
      appId === 'rhino'
        ? '未找到 Rhino，请在设置中配置 RHINO_EXE'
        : '未找到 Blender，请在设置中配置 BLENDER_EXE',
    );
  }
  const openedModel =
    modelFile ? (appId === 'rhino' ? resolveModelFile(modelFile) : resolveBlendFile(modelDirectory, modelFile)) : undefined;
  await new Promise((resolve, reject) => {
    const child = spawn(executable, mcp ? ['/nosplash', '/runscript=_mcpstart'] : openedModel ? [openedModel] : [], {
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

async function prepareRhinoMcp(signal) {
  const ready = async () => (await getStatuses()).some((status) => status.id === 'rhino' && status.state === 'connected');
  if (await ready()) return;
  await launchModelingApplication('rhino', undefined, true);
  for (let attempt = 0; attempt < 90; attempt += 1) {
    if (signal.aborted) throw new Error('已停止等待 Rhino 启动');
    if (await ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('RhinoMCP 尚未启动，请在 Rhino 中输入 mcpstart；若有许可提示，请先处理。');
}

const blenderSessions = new Map();

function validBlenderSessionKey(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : '';
}

async function ensureManagedBlenderSession({ jobId, signal, blenderSession, blenderModelFile }) {
  const key = validBlenderSessionKey(blenderSession);
  const requestedFile = typeof blenderModelFile === 'string' ? blenderModelFile : undefined;
  if (requestedFile) resolveBlendFile(modelDirectory, requestedFile);
  const modelFile = requestedFile || (key ? blenderSessions.get(key) : undefined);
  if (modelFile) {
    const resumed = resumeBlenderSession(modelFile);
    if (resumed) {
      if (key) blenderSessions.set(key, modelFile);
      return { ...resumed, continued: true, reused: true };
    }
    const reopened = await prepareBlenderSession({
      executable: await findModelingApplication('blender'), directory: modelDirectory,
      modelFile, signal,
    });
    if (key) blenderSessions.set(key, reopened.modelFile);
    void tileBlenderBesideAdify(reopened.pid);
    return { ...reopened, continued: true, reused: false };
  }
  const session = await prepareBlenderSession({ executable: await findModelingApplication('blender'), directory: modelDirectory, jobId, signal });
  if (key) blenderSessions.set(key, session.modelFile);
  void tileBlenderBesideAdify(session.pid);
  return { ...session, reused: false };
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
  mode: 'rhino-mcp-loop',
  apps: await getStatuses(),
}));
ipcMain.handle('modeling:create-job', (_event, input) => {
  if (smokeTest) {
    // Test completion recovery when the submission reply never arrives. The
    // synthetic agent only emits progress; it cannot touch modeling software.
    const smokeAgent = async (_, { emit }) => {
      emit({ phase: 'result', text: 'Smoke test operation' });
      await new Promise(resolve => setTimeout(resolve, 100));
      return { status: 'executed', executedCount: 1, message: 'Smoke pipeline completed' };
    };
    void createJob(input, {
      rhinoAgent: smokeAgent,
      blenderAgent: smokeAgent,
      prepareBlender: async () => ({ modelFile: 'smoke-output.blend', continued: false }),
    }).catch(() => undefined);
    return new Promise(() => {});
  }
  return createJob(input, {
  prepareRhino: prepareRhinoMcp,
  prepareBlender: ensureManagedBlenderSession,
  });
});
ipcMain.handle('modeling:cancel-job', (_event, id) => cancelJob(id));
ipcMain.handle('modeling:get-jobs', (_event, query) => ({ jobs: getJobs(query) }));
ipcMain.handle('modeling:get-models', async () => ({
  directory: modelDirectory,
  models: await listModels(),
}));
ipcMain.handle('modeling:import-model', async (event) => {
  const window = senderWindow(event);
  const options = {
    title: '导入模型到 Adify',
    properties: ['openFile'],
    filters: [{ name: '3D 模型', extensions: ['blend', '3dm'] }, { name: 'Blender', extensions: ['blend'] }, { name: 'Rhino', extensions: ['3dm'] }],
  };
  const selection = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  if (selection.canceled || selection.filePaths.length !== 1) return { cancelled: true };
  return { cancelled: false, ...await importLibraryModel(modelDirectory, selection.filePaths[0]) };
});
ipcMain.handle('modeling:load-blender-model', async (_event, blenderSession, modelFile) => {
  if (!validBlenderSessionKey(blenderSession)) throw new Error('无效的 Blender 会话');
  if (smokeTest) {
    return { ok: true, modelFile, pid: process.pid, reused: false };
  }
  const session = await ensureManagedBlenderSession({ blenderSession, blenderModelFile: modelFile });
  return { ok: true, modelFile: session.modelFile, pid: session.pid, reused: session.reused };
});
ipcMain.handle('modeling:read-model', async (_event, fileName) => {
  const file = await readFile(resolveModelFile(fileName));
  return Uint8Array.from(file).buffer;
});
ipcMain.handle('modeling:delete-model', async (_event, fileName) => {
  if (getJobs().some(job => job.modelFile === fileName && ['planning', 'running'].includes(job.status))) {
    throw new Error('模型正在生成，请停止任务后再删除');
  }
  if (fileName?.toLowerCase().endsWith('.blend') && resumeBlenderSession(fileName)) {
    throw new Error('模型正在 Blender 会话中打开，请关闭对应 Blender 窗口后再删除');
  }
  return deleteLibraryModel(modelDirectory, fileName);
});
ipcMain.handle('modeling:launch-app', async (_event, appId, modelFile) => {
  if (appId === 'blender' && modelFile) {
    const managed = resumeBlenderSession(modelFile);
    if (managed) {
      void tileBlenderBesideAdify(managed.pid);
      return { ok: true, appId, executable: await findModelingApplication('blender'), openedModel: resolveBlendFile(modelDirectory, modelFile), reused: true };
    }
  }
  return launchModelingApplication(appId, modelFile);
});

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

let mainWindow;

function moveForeignWindow(pid, bounds) {
  const script = [
    'Add-Type -Namespace Adify -Name Win32 -MemberDefinition',
    '\'[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hwnd, int cmd);',
    '[DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr hwnd, int x, int y, int w, int hgt, bool repaint);\'',
    `for ($i = 0; $i -lt 20; $i++) {`,
    `  $p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue`,
    '  if ($p -and $p.MainWindowHandle -ne 0) {',
    '    [Adify.Win32]::ShowWindow($p.MainWindowHandle, 9) | Out-Null',
    `    [Adify.Win32]::MoveWindow($p.MainWindowHandle, ${bounds.x}, ${bounds.y}, ${bounds.width}, ${bounds.height}, $true) | Out-Null`,
    '    exit 0',
    '  }',
    '  Start-Sleep -Milliseconds 500',
    '}',
    'exit 1',
  ].join(' ');
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true }, (error) => {
      resolve(!error);
    });
  });
}

async function tileBlenderBesideAdify(pid) {
  const window = mainWindow;
  if (!window || window.isDestroyed()) return;
  const area = screen.getDisplayMatching(window.getBounds()).workArea;
  const half = Math.floor(area.width / 2);
  if (window.isMaximized()) window.unmaximize();
  window.setBounds({ x: area.x, y: area.y, width: half, height: area.height });
  await moveForeignWindow(pid, { x: area.x + half, y: area.y, width: area.width - half, height: area.height });
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 680,
    backgroundColor: '#070a0d',
    title: 'Adify',
    icon: path.join(currentDir, 'adify.ico'),
    frame: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#202020', symbolColor: '#ededed', height: 28 },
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
  window.on('page-title-updated', (event) => {
    if (developmentUrl) {
      event.preventDefault();
      window.setTitle('Adify · 开发版');
    }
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
        await wait(300);
        const targetsReady = ['选择 Rhino', '选择 Blender', '选择 AutoCAD', '选择 SolidWorks'].every((label) => document.querySelector('[aria-label="' + label + '"]'));
      const promptReady = Boolean(document.querySelector('textarea[placeholder="描述你希望的……"]'));
        const viewModesReady = ['左视图', '顶视图', '正视图'].every((label) => [...document.querySelectorAll('button[aria-label^="切换到视角"]')].some((button) => button.textContent?.includes(label)));
        const blenderPreview = document.querySelectorAll('[data-live-source="blender"]').length === 4;
        const cameraModelsReady = blenderPreview || document.querySelectorAll('.camera-model').length === 3;
        const cameraFitReady = blenderPreview || document.querySelectorAll('[data-model-framing="fit-all"]').length === 3;
        const cameraButtons = [...document.querySelectorAll('button[aria-label^="切换到视角"]')];
        const cameraLabelsReady = ['壹', '贰', '叁'].every((label, index) => cameraButtons[index]?.textContent?.includes(label));
        const indicatorReady = !Boolean(document.querySelector('[aria-label="任务阶段指示灯"]'));
        const modelRotationReady = blenderPreview || Boolean(document.querySelector('[data-interactive-model]'));
        const spatialTabsReady = Boolean(document.querySelector('[aria-label="模型列表"]')) && !findButton('02 构件') && !findButton('03 空间');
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
        const submitReady = Boolean(findButton('Submit command'));
        const catalog = await window.modelingDesktop.getModels();
        const blend = catalog.models.find(model => model.file.endsWith('.blend'));
        let blenderReady = typeof window.modelingDesktop.getBlenderSnapshot === 'function';
        let sessionModelsReady = false;
        let modelDeletionReady = false;
        let singleClickReady = false;
        const emptyWorkspace = () => Boolean(document.querySelector('[data-empty-model]')) &&
          !document.querySelector('[data-live-source="blender"]') &&
          [...document.querySelectorAll('[data-model-source]')].every(view => !view.dataset.modelSource && !view.querySelector('svg'));
        const initialEmptyReady = emptyWorkspace();
        if (blend) {
          const modelButton = [...document.querySelectorAll('[aria-label="Model library"] button')].find(button => button.textContent.includes(blend.file));
          modelButton?.click();
          await wait(300);
          const preview = await window.modelingDesktop.getBlenderSnapshot(blend.file);
          blenderReady = blenderReady && document.querySelectorAll('[data-live-source="blender"]').length === 4 && Number(document.querySelector('[data-live-source="blender"]').dataset.objectCount) === preview.objects.length;
          singleClickReady = blenderReady && modelButton.getAttribute('aria-pressed') === 'true';
          const originalSession = document.querySelector('select')?.value;
          findButton('+ New chat')?.click();
          await wait(200);
          sessionModelsReady = emptyWorkspace() && document.querySelector('textarea').value === '';
          const sessionSelect = [...document.querySelectorAll('select')].find(select => [...select.options].some(option => option.value === originalSession));
          if (sessionSelect) {
            sessionSelect.value = originalSession;
            sessionSelect.dispatchEvent(new Event('change', { bubbles: true }));
            await wait(200);
            sessionModelsReady = sessionModelsReady && document.querySelectorAll('[data-live-source="blender"]').length === 4;
          } else {
            sessionModelsReady = false;
          }
          let deletedCount = 0;
          for (const emptyModel of catalog.models.filter(model => model.file.endsWith('.blend'))) {
            document.querySelector('[aria-label="Delete model ' + emptyModel.name + '"]')?.click();
            await wait(40);
            [...document.querySelectorAll('[role="alertdialog"] button')].find(button => button.textContent.trim() === 'Delete')?.click();
            await wait(200);
            if (!(await window.modelingDesktop.getModels()).models.some(model => model.file === emptyModel.file)) deletedCount++;
          }
          modelDeletionReady = deletedCount === 2 && emptyWorkspace();
          const rhino = catalog.models.find(model => model.file.endsWith('.3dm'));
          [...document.querySelectorAll('[aria-label="Model library"] button')].find(button => button.textContent.includes(rhino.file))?.click();
          await wait(100);
          singleClickReady = singleClickReady && [...document.querySelectorAll('[data-model-source]')].every(view => view.dataset.modelSource === rhino.file);
        }
        const promptInput = document.querySelector('textarea');
        if (promptInput) {
          promptInput.value = 'Smoke pipeline request';
          promptInput._valueTracker?.setValue('');
          promptInput.dispatchEvent(new Event('input', { bubbles: true }));
          promptInput.dispatchEvent(new Event('change', { bubbles: true }));
        }
        await wait(40);
        const submitButton = findButton('Submit command');
        submitButton?.click();
        submitButton?.click();
        for (let attempt = 0; attempt < 30; attempt++) {
          if (document.body.textContent.includes('Smoke pipeline completed') && findButton('Submit command')) break;
          await wait(100);
        }
        const submittedJobs = (await window.modelingDesktop.getJobs()).jobs.filter(job => job.prompt === 'Smoke pipeline request');
        const pipelineRecoveryReady = submittedJobs.length === 1 && submittedJobs[0].status === 'executed' &&
          document.body.textContent.includes('Smoke pipeline completed') && Boolean(findButton('Submit command')) && promptInput?.value === '';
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
          submitReady,
          blenderReady,
          initialEmptyReady,
          singleClickReady,
          sessionModelsReady,
          modelDeletionReady,
          pipelineRecoveryReady,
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
  mainWindow = createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
