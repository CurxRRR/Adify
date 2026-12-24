import { app, BrowserWindow, dialog, ipcMain, Menu, screen, shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, readFile, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopDirectories, findModelingApplication, modelingLaunchCommand } from '../bridge/platform.mjs';
import { ASTRA_MODEL, readLlmConfig, readLocalEnvironment, useVerifiedModel } from '../bridge/llm-config.mjs';
import { probeGpt63 } from '../bridge/gpt63.mjs';
import { canvasCapabilities, canvasService } from '../bridge/canvas-ai.mjs';
import { getRhinoSnapshot, closeRhinoSnapshot } from '../bridge/rhino-snapshot.mjs';
import { connectRhinoMcp, mcpFailure, mcpText } from '../bridge/rhino-mcp.mjs';
import { writeEmptyRhinoModel } from '../bridge/rhino-model.mjs';
import { saveRhinoFile, waitForRhinoDocument, isRhinoDocumentUnavailable } from '../bridge/rhino-files.mjs';
import { prepareBlenderSession, resumeBlenderSession, readBlenderPreview, resolveBlendFile } from '../bridge/blender-session.mjs';
import { prepareBrepSession, readBrepPreview, resolveBrepFile } from '../bridge/brep-session.mjs';
import { deleteLibraryAsset, importLibraryModel, listLibraryModels, updateLibraryModel } from './model-library.mjs';

app.setName('Adify');
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const userData = path.join(app.getPath('appData'), 'Adify Workspace');
app.setPath('userData', process.env.ELECTRON_SMOKE_TEST === '1'
  ? process.env.ELECTRON_SMOKE_USER_DATA || path.join(os.tmpdir(), `adify-smoke-${process.pid}`)
  : userData);
const projectRoot = path.resolve(currentDir, '..');
const directories = desktopDirectories({ projectRoot, isPackaged: app.isPackaged, userData: app.getPath('userData') });
process.env.MODELING_CONFIG_FILE ||= directories.configFile;
const environment = readLocalEnvironment();
const { createJob, getJobs, getStatuses, cancelJob, recommendPlatforms } = await import('../bridge/server.mjs');
const modelDirectory = environment.MODELING_MODEL_DIRECTORY
  ? path.resolve(environment.MODELING_MODEL_DIRECTORY)
  : directories.modelDirectory;
const developmentUrl = process.env.ELECTRON_RENDERER_URL;
const smokeTest = process.env.ELECTRON_SMOKE_TEST === '1';
ipcMain.handle('canvas:capabilities', () => canvasCapabilities());
ipcMain.handle('modeling:connect-gpt63', async () => {
  const values = readLocalEnvironment();
  const result = await probeGpt63({environment: values});
  if (result.ok) useVerifiedModel(result.model, readLlmConfig(values));
  return result;
});
ipcMain.handle('modeling:locate-config', async () => {
  const file = directories.configFile;
  try {
    await writeFile(file, `LLM_BASE_URL=https://api.openai.com/v1\nLLM_API_KEY=\nLLM_MODEL_GENERAL=${ASTRA_MODEL}\nLLM_API_PROTOCOL=responses\nLLM_TIMEOUT_MS=180000\n`, {flag:'wx', mode:0o600});
  } catch (error) {
    if (error.code !== 'EEXIST') return false;
  }
  shell.showItemInFolder(file);
  return true;
});
ipcMain.handle('canvas:generate', (_event, input) => canvasService.generate(input));
ipcMain.handle('canvas:cancel', (_event, id) => canvasService.cancel(id));
ipcMain.handle('modeling:rhino-snapshot', (_event, revision) => getRhinoSnapshot(revision));
ipcMain.handle('modeling:blender-snapshot', (_event, file, revision) => readBlenderPreview(modelDirectory, file, revision));
ipcMain.handle('modeling:brep-snapshot', (_event, file, revision) => readBrepPreview(modelDirectory, file, revision));
app.on('before-quit', () => { void closeRhinoSnapshot().catch(() => undefined); });

async function listModels() {
  const models = await listLibraryModels(modelDirectory);
  return Promise.all(models.map(async model => {
      const blender = model.file.toLowerCase().endsWith('.blend');
      let preview;
      if (blender && model.available) { try { preview = await readBlenderPreview(modelDirectory, model.file); } catch { /* No preview yet. */ } }
      return {
        ...model,
        objectCount: preview?.objects.length ?? model.objectCount,
      };
    }));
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

async function launchModelingApplication(appId, modelFile, mcp = false) {
  const executable = await findModelingApplication(appId);
  if (!executable) {
    throw new Error(
      appId === 'rhino'
        ? '未找到 Rhino，请在 .env.local 中配置 RHINO_EXE'
        : '未找到 Blender，请在 .env.local 中配置 BLENDER_EXE',
    );
  }
  const openedModel =
    modelFile ? (appId === 'rhino' ? resolveModelFile(modelFile) : resolveBlendFile(modelDirectory, modelFile)) : undefined;
  const launch = modelingLaunchCommand(appId, executable, { modelFile: openedModel, mcp });
  await new Promise((resolve, reject) => {
    const child = spawn(launch.command, launch.args, {
      detached: true,
      stdio: 'ignore',
    });
    child.once('error', reject);
    if (launch.waitForExit) {
      child.once('exit', code => code === 0 ? resolve() : reject(new Error(`启动 ${appId} 失败（退出码 ${code}）`)));
    } else {
      child.once('spawn', () => { child.unref(); resolve(); });
    }
  });
  return { ok: true, appId, executable, openedModel };
}

async function prepareRhinoMcp(signal) {
  const ready = async () => (await getStatuses()).some((status) => status.id === 'rhino' && status.state === 'connected');
  if (signal?.aborted) throw new Error('已停止等待 Rhino 启动');
  if (await ready()) return true;
  await launchModelingApplication('rhino', undefined, true);
  for (let attempt = 0; attempt < 90; attempt += 1) {
    if (signal?.aborted) throw new Error('已停止等待 Rhino 启动');
    if (await ready()) return false;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('RhinoMCP 尚未启动，请在 Rhino 中输入 mcpstart；若有许可提示，请先处理。');
}

const rhinoSessions = new Map();
let activeRhinoSession = '';

function validSessionKey(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : '';
}

function parseMcpPayload(result) {
  let payload = result?.structuredContent?.result;
  if (payload === undefined) payload = mcpText(result);
  if (typeof payload === 'string') {
    try { return JSON.parse(payload); } catch { return payload; }
  }
  return payload;
}

async function callRhino(name, args, signal) {
  const client = await connectRhinoMcp({ signal });
  try {
    const result = await client.call(name, args, { signal });
    if (mcpFailure(result)) throw new Error(mcpText(result) || `Rhino ${name} 失败`);
    return parseMcpPayload(result);
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function activeRhinoPath(signal) {
  try {
    const summary = await callRhino('get_document_summary', {}, signal);
    return typeof summary?.meta_data?.path === 'string' ? summary.meta_data.path : '';
  } catch (error) {
    if (isRhinoDocumentUnavailable(error)) return '';
    throw error;
  }
}

const sameFile = (left, right) => Boolean(left && right && path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase());
const rhinoMacroPath = file => `"${file}"`;

async function runRhinoFileCommand(command, signal) {
  await callRhino('run_command', { command, echo: false }, signal);
}

async function preserveActiveRhinoSession({ currentSession, currentModelFile, signal }) {
  const key = validSessionKey(currentSession);
  if (!key) return undefined;
  const mapped = currentModelFile || rhinoSessions.get(key);
  const activePath = await activeRhinoPath(signal);
  if (mapped) {
    const file = resolveModelFile(mapped);
    rhinoSessions.set(key, mapped);
    if (sameFile(activePath, file)) await saveRhinoFile(file, () => runRhinoFileCommand('_-Save\n_Enter\n', signal), { signal });
    return mapped;
  }
  const adopted = await writeEmptyRhinoModel(modelDirectory, randomUUID());
  const adoptedPath = resolveModelFile(adopted.modelFile);
  // Reserve a validated unique name, then let Rhino create the real project.
  await unlink(adoptedPath);
  await saveRhinoFile(adoptedPath, () => runRhinoFileCommand(`_-SaveAs\n${rhinoMacroPath(adoptedPath)}\n_Enter\n`, signal), { signal });
  rhinoSessions.set(key, adopted.modelFile);
  return adopted.modelFile;
}

async function openRhinoProject(modelFile, signal) {
  const file = resolveModelFile(modelFile);
  if (sameFile(await activeRhinoPath(signal), file)) return;
  // On Mac, _Open does not reliably activate an already-open document window.
  if (process.platform === 'darwin') await launchModelingApplication('rhino', modelFile);
  else await runRhinoFileCommand(`_-Open\n${rhinoMacroPath(file)}\n`, signal);
  await waitForRhinoDocument(async () => sameFile(await activeRhinoPath(signal), file), { signal });
}

async function ensureManagedRhinoSession({ rhinoSession, rhinoModelFile, currentRhinoSession, currentRhinoModelFile, signal, createIfMissing = false }) {
  const key = validSessionKey(rhinoSession);
  if (!key) {
    await prepareRhinoMcp(signal);
    return { continued: true };
  }
  let modelFile = typeof rhinoModelFile === 'string' ? rhinoModelFile : rhinoSessions.get(key);
  if (modelFile) {
    const file = resolveModelFile(modelFile);
    await access(file);
  } else if (createIfMissing) {
    modelFile = (await writeEmptyRhinoModel(modelDirectory, randomUUID())).modelFile;
  } else {
    await prepareRhinoMcp(signal);
    return { continued: true };
  }
  const wasConnected = await prepareRhinoMcp(signal);
  let previousModelFile;
  if (wasConnected && activeRhinoSession && activeRhinoSession !== key) {
    const preserved = await preserveActiveRhinoSession({ currentSession: currentRhinoSession || activeRhinoSession, currentModelFile: currentRhinoModelFile, signal });
    previousModelFile = typeof preserved === 'string' ? preserved : preserved?.modelFile;
  } else if (wasConnected && currentRhinoSession && currentRhinoSession !== key) {
    const preserved = await preserveActiveRhinoSession({ currentSession: currentRhinoSession, currentModelFile: currentRhinoModelFile, signal });
    previousModelFile = typeof preserved === 'string' ? preserved : preserved?.modelFile;
  }
  await openRhinoProject(modelFile, signal);
  rhinoSessions.set(key, modelFile);
  activeRhinoSession = key;
  return { modelFile, previousModelFile, continued: Boolean(rhinoModelFile), reused: false };
}

async function saveManagedRhinoSession({ rhinoSession, rhinoModelFile, signal }) {
  const key = validSessionKey(rhinoSession);
  const modelFile = rhinoModelFile || (key ? rhinoSessions.get(key) : undefined);
  if (!modelFile) return;
  const file = resolveModelFile(modelFile);
  if (!sameFile(await activeRhinoPath(signal), file)) throw new Error('Rhino 活动文档已改变，拒绝保存到当前会话文件');
  await saveRhinoFile(file, () => runRhinoFileCommand('_-Save\n_Enter\n', signal), { signal });
}

const blenderSessions = new Map();

function validBlenderSessionKey(value) {
  return validSessionKey(value);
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
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-software-rasterizer');
  app.commandLine.appendSwitch('in-process-gpu');
  app.commandLine.appendSwitch('use-gl', 'disabled');
  app.commandLine.appendSwitch('no-sandbox');
}

ipcMain.handle('modeling:get-status', async () => ({
  bridge: 'electron',
  mode: 'rhino-mcp-loop',
  apps: await getStatuses(),
}));
ipcMain.handle('modeling:recommend-platforms', (_event, input) => recommendPlatforms(input));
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
      brepAgent: smokeAgent,
      spatialPlanner: async () => null,
      prepareBlender: async () => ({ modelFile: 'smoke-output.blend', continued: false }),
      prepareBrep: async () => ({ modelFile: 'smoke-output.adbrep', continued: false }),
    }).catch(() => undefined);
    return new Promise(() => {});
  }
  return createJob(input, {
  prepareRhino: (options) => ensureManagedRhinoSession({ ...options, createIfMissing: true }),
  saveRhino: saveManagedRhinoSession,
  prepareBlender: ensureManagedBlenderSession,
  prepareBrep: options => prepareBrepSession({ ...options, directory: modelDirectory }),
  });
});
ipcMain.handle('modeling:cancel-job', (_event, id) => cancelJob(id));
ipcMain.handle('modeling:get-jobs', (_event, query) => ({ jobs: getJobs(query) }));
ipcMain.handle('modeling:get-models', async () => ({
  directory: modelDirectory,
  models: await listModels(),
}));
ipcMain.handle('modeling:import-model', async (event, targetModelId) => {
  const window = senderWindow(event);
  const options = {
    title: '导入模型到 Adify',
    properties: ['openFile'],
    filters: [{ name: '3D 模型', extensions: ['blend', '3dm', 'adbrep'] }, { name: 'Blender', extensions: ['blend'] }, { name: 'Rhino', extensions: ['3dm'] }, { name: 'Adify BRep', extensions: ['adbrep'] }],
  };
  const selection = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  if (selection.canceled || selection.filePaths.length !== 1) return { cancelled: true };
  return { cancelled: false, ...await importLibraryModel(modelDirectory, selection.filePaths[0], targetModelId) };
});
ipcMain.handle('modeling:update-model', async (_event, modelId, patch) => {
  if (typeof modelId !== 'string' || !patch || typeof patch !== 'object') throw new Error('无效的模型元数据');
  return updateLibraryModel(modelDirectory, modelId, patch);
});
ipcMain.handle('modeling:load-blender-model', async (_event, blenderSession, modelFile) => {
  if (!validBlenderSessionKey(blenderSession)) throw new Error('无效的 Blender 会话');
  if (smokeTest) {
    return { ok: true, modelFile, pid: process.pid, reused: false };
  }
  const session = await ensureManagedBlenderSession({ blenderSession, blenderModelFile: modelFile });
  return { ok: true, modelFile: session.modelFile, pid: session.pid, reused: session.reused };
});
ipcMain.handle('modeling:activate-session-project', async (_event, input) => {
  const software = input?.software;
  const sessionId = validSessionKey(input?.sessionId);
  if (!sessionId || !['blender', 'rhino', 'brep'].includes(software) || typeof input.modelFile !== 'string') throw new Error('无效的会话工程文件');
  if (software === 'brep') {
    await resolveBrepFile(modelDirectory, input.modelFile);
    await readBrepPreview(modelDirectory, input.modelFile);
    return { ok: true, modelFile: input.modelFile, reused: true };
  }
  if (smokeTest) return { ok: true, modelFile: input.modelFile, reused: true };
  const controller = new AbortController();
  if (software === 'blender') {
    const session = await ensureManagedBlenderSession({ blenderSession: sessionId, blenderModelFile: input.modelFile, signal: controller.signal });
    return { ok: true, modelFile: session.modelFile, reused: session.reused };
  }
  const session = await ensureManagedRhinoSession({
    rhinoSession: sessionId,
    rhinoModelFile: input.modelFile,
    currentRhinoSession: input.currentSessionId,
    currentRhinoModelFile: input.currentModelFile,
    signal: controller.signal,
  });
  return { ok: true, modelFile: session.modelFile, previousModelFile: session.previousModelFile, reused: session.reused };
});
ipcMain.handle('modeling:read-model', async (_event, fileName) => {
  const file = await readFile(resolveModelFile(fileName));
  return Uint8Array.from(file).buffer;
});
ipcMain.handle('modeling:delete-model', async (_event, modelId) => {
  const model = (await listLibraryModels(modelDirectory)).find(item => item.id === modelId);
  if (!model) throw new Error('要删除的模型不存在');
  const files = model.representations.map(item => item.file);
  if (getJobs().some(job => files.includes(job.modelFile) && ['planning', 'running'].includes(job.status))) {
    throw new Error('模型正在生成，请停止任务后再删除');
  }
  if (files.some(fileName => fileName.toLowerCase().endsWith('.blend') && resumeBlenderSession(fileName))) {
    throw new Error('模型正在 Blender 会话中打开，请关闭对应 Blender 窗口后再删除');
  }
  return deleteLibraryAsset(modelDirectory, modelId);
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
  // macOS manages application windows natively; do not invoke PowerShell or require Accessibility access.
  if (process.platform !== 'win32') return Promise.resolve(false);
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
  // Never resize or move Adify: session/project changes must not disturb its layout.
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
    icon: path.join(currentDir, process.platform === 'darwin' ? 'adify.png' : 'adify.ico'),
    frame: true,
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 12, y: 7 } }
      : { titleBarOverlay: { color: '#202020', symbolColor: '#ededed', height: 28 } }),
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
      let videoScreenshot = Promise.resolve();
      window.webContents.on('console-message', event => {
        if (event.message.startsWith('VIDEO_REFERENCE_CHECK=')) console.log(event.message);
        if (event.message === 'ADIFY_VIDEO_PICKER_READY' && process.env.ELECTRON_SMOKE_VIDEO_SCREENSHOT) {
          videoScreenshot = window.webContents.capturePage().then(picture => writeFile(process.env.ELECTRON_SMOKE_VIDEO_SCREENSHOT, picture.toPNG()));
        }
      });
      const sampleClip = await readFile(process.env.ELECTRON_SMOKE_REFERENCE_CLIP || path.join(app.getAppPath(), 'scripts', 'fixtures', 'reference-motion.webm'));
      const result = await window.webContents.executeJavaScript(`(async () => {
        const findButton = (label) => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === label);
        const wait = (duration) => new Promise((resolve) => setTimeout(resolve, duration));
        await wait(300);
        const titlebar = document.querySelector('.adify-titlebar');
        const platformReady = document.documentElement.dataset.platform === window.modelingDesktop.platform;
        const nativeControlsReady = window.modelingDesktop.platform !== 'darwin' || Number.parseFloat(getComputedStyle(titlebar).paddingLeft) >= 80;
        const designMode = document.querySelector('select[aria-label="Design mode"]');
        const offered = [...(designMode?.options || [])].filter(option => option.value).map(option => option.text);
        const targetsReady = JSON.stringify(offered) === JSON.stringify(['Interface Design', 'Architecture Design', 'Game Design', 'Wearable Design']) && Boolean(document.querySelector('[data-active-method="blender"]')) && !document.querySelector('[aria-label="视窗软件连接角标"]');
        const promptReady = Boolean(document.querySelector('textarea[placeholder="描述模型的形状、尺寸和材质…"]'));
        const indicatorReady = !Boolean(document.querySelector('[aria-label="任务阶段指示灯"]'));
        const spatialTabsReady = Boolean(document.querySelector('[aria-label="模型列表"]')) && !findButton('02 构件') && !findButton('03 空间');
        const settingsButton = document.querySelector('[aria-label="打开设置"]');
        const darkThemeReady = Boolean(document.querySelector('main.theme-dark'));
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
        let fixedLayoutReady = Math.abs(document.querySelector('main')?.getBoundingClientRect().height - window.innerHeight) < 1;
        let sessionLimitReady = false;
        let modelDeletionReady = false;
        let singleClickReady = false;
        let previewOnlyReady = false;
        let continueEditingReady = false;
        let conversationResumeReady = false;
        let visualReferenceReady = false;
        let videoReferenceReady = false;
        const layoutSignature = () => [...document.querySelectorAll('main > div > section, main > div > aside')]
          .map(element => {
            const rect = element.getBoundingClientRect();
            return [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)].join(':');
          }).join('|');
        const emptyWorkspace = () => Boolean(document.querySelector('[data-empty-model]')) &&
          !document.querySelector('[data-live-source="blender"]') &&
          [...document.querySelectorAll('[data-model-source]')].every(view => !view.dataset.modelSource && !view.querySelector('svg'));
        const initialEmptyReady = emptyWorkspace() && !document.querySelector('.model-view-layout, .asset-continue, [aria-label="Design presets"]');
        settingsButton.click();
        await wait(100);
        findButton('Open canvas')?.click();
        await wait(250);
        const emptyCanvasReady = Boolean(document.querySelector('[data-empty-canvas]')) && !document.querySelector('[data-canvas-card]');
        const sample3dm = catalog.models.find(model => model.file.endsWith('.3dm'));
        [...document.querySelectorAll('.asset-preview')].find(button => button.textContent.includes(sample3dm.file))?.click();
        await wait(200);
        const cameraDirections = [...document.querySelectorAll('.model-view-direction select')];
        const viewModesReady = ['top', 'front', 'left', 'right'].every(direction => cameraDirections.some(select => select.value === direction));
        const blenderPreview = document.querySelectorAll('[data-live-source="blender"]').length === 5;
        const cameraModelsReady = blenderPreview || document.querySelectorAll('.camera-model').length === 4;
        const cameraFitReady = blenderPreview || document.querySelectorAll('[data-model-framing="fit-all"]').length === 4;
        const cameraLabelsReady = ['01', '02', '03', '04'].every((label, index) => cameraDirections[index]?.parentElement.textContent?.includes(label));
        const modelRotationReady = blenderPreview || Boolean(document.querySelector('[data-interactive-model]'));
        if (cameraDirections[1]) { cameraDirections[1].value = 'bottom'; cameraDirections[1].dispatchEvent(new Event('change', { bubbles: true })); }
        await wait(40);
        const cameraViewChanged = Boolean(document.querySelector('[data-view-cell="1"][data-view-direction="bottom"]')) && Boolean(document.querySelector('[data-model-orbit]'));
        document.querySelector('[aria-label="Toggle creation canvas"]')?.click();
        await wait(200);
        if (blend) {
          const modelButton = [...document.querySelectorAll('[aria-label="Model library"] button')].find(button => button.textContent.includes(blend.file));
          modelButton?.click();
          await wait(300);
          const preview = await window.modelingDesktop.getBlenderSnapshot(blend.file);
          blenderReady = blenderReady && document.querySelectorAll('[data-live-source="blender"]').length === 5 && Number(document.querySelector('[data-live-source="blender"]').dataset.objectCount) === preview.objects.length;
          singleClickReady = blenderReady && modelButton.getAttribute('aria-pressed') === 'true';
          previewOnlyReady = document.body.textContent.includes('Read-only Preview') && document.querySelector('textarea')?.disabled === true;
          findButton('Continue Editing')?.click();
          await wait(40);
          [...document.querySelectorAll('[role="alertdialog"] button')].find(button => button.textContent.trim() === 'Continue editing')?.click();
          await wait(200);
          continueEditingReady = document.querySelector('textarea')?.disabled === false && document.querySelectorAll('[data-live-source="blender"]').length === 5;
          [...document.querySelectorAll('[aria-label="Model library"] button')].find(button => button.textContent.includes(blend.file))?.click();
          await wait(100);
          findButton('Continue Editing')?.click();
          await wait(40);
          const resumeDialogButtons = [...document.querySelectorAll('[role="alertdialog"] button')];
          conversationResumeReady = resumeDialogButtons.some(button => button.textContent.trim() === 'Return to Original') &&
            resumeDialogButtons.some(button => button.textContent.trim() === 'Create Continuation');
          resumeDialogButtons.find(button => button.textContent.trim() === 'Return to Original')?.click();
          await wait(200);
          conversationResumeReady = conversationResumeReady && document.querySelector('textarea')?.disabled === false;
          const originalSession = document.querySelector('select[aria-label="Switch conversation"]')?.value;
          const layoutBeforeNewSession = layoutSignature();
          findButton('+ New chat')?.click();
          await wait(200);
          fixedLayoutReady = fixedLayoutReady && layoutSignature() === layoutBeforeNewSession;
          sessionLimitReady = document.body.textContent.includes('0/20');
          sessionModelsReady = emptyWorkspace() && document.querySelector('textarea').value === '';
          const sessionSelect = document.querySelector('select[aria-label="Switch conversation"]');
          if (sessionSelect) {
            sessionSelect.value = originalSession;
            sessionSelect.dispatchEvent(new Event('change', { bubbles: true }));
            await wait(200);
            sessionModelsReady = sessionModelsReady && document.querySelectorAll('[data-live-source="blender"]').length === 5;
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
          previewOnlyReady = previewOnlyReady && document.querySelector('textarea')?.disabled === true;
          findButton('+ New chat')?.click();
          await wait(200);
          continueEditingReady = continueEditingReady && document.querySelector('textarea')?.disabled === false;
        }
        const referenceInput = document.querySelector('input[type="file"][accept*="video/mp4"]');
        if (referenceInput) {
          const referenceButtonReady = Boolean(document.querySelector('button[aria-label="Add image or video reference"]')) && referenceInput.multiple;
          const canvas = document.createElement('canvas');
          canvas.width = 2;
          canvas.height = 2;
          canvas.getContext('2d').fillRect(0, 0, 2, 2);
          const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
          if (blob) {
            const transfer = new DataTransfer();
            transfer.items.add(new File([blob], 'smoke-reference.png', { type: 'image/png' }));
            referenceInput.files = transfer.files;
            referenceInput.dispatchEvent(new Event('change', { bubbles: true }));
            for (let attempt = 0; attempt < 20; attempt++) {
              if (document.body.textContent.includes('smoke-reference.png')) break;
              await wait(50);
            }
          }
          visualReferenceReady = referenceButtonReady && document.body.textContent.includes('smoke-reference.png');
        }
        // Exercise real browser decoding, selection, manual timestamps and cancellation.
        if (referenceInput) {
          // A fixed live-style WebM (no duration header) keeps decoding and frame selection real
          // without depending on the frame rate of a hidden browser window.
          const clip = Uint8Array.from(atob(${JSON.stringify(sampleClip.toString('base64'))}), char => char.charCodeAt(0));
          const file = new File([clip], 'smoke-video.webm', { type: 'video/webm' });
          const chooseFile = () => {
            const transfer = new DataTransfer(); transfer.items.add(file);
            referenceInput.files = transfer.files; referenceInput.dispatchEvent(new Event('change', { bubbles: true }));
          };
          chooseFile();
          for (let i = 0; i < 200 && !document.querySelector('[aria-label="Candidate frames"]'); i++) await wait(50);
          const picker = document.querySelector('dialog[open]');
          const frames = [...document.querySelectorAll('[aria-label="Candidate frames"] button')];
          const initiallySelected = frames.filter(button => button.getAttribute('aria-pressed') === 'true').length;
          const times = frames.map(button => Number(button.getAttribute('aria-label').slice(6, -1))).sort((a,b) => a-b);
          // Samples within 30 ms are reused. Allow an additional 5 ms for rounded display times.
          const manualTime = times.slice(1).map((time,i) => Number(((times[i] + time) / 2).toFixed(2)))
            .find(time => times.every(sample => Math.abs(sample - time) > 0.0351));
          const timeInput = document.querySelector('[aria-label="Frame time (seconds)"]');
          const preview = picker?.querySelector('video');
          const manualSelected = () => manualTime !== undefined && [...document.querySelectorAll('[aria-label="Candidate frames"] button')]
            .some(button => button.getAttribute('aria-label') === 'Frame ' + manualTime.toFixed(2) + 's' && button.getAttribute('aria-pressed') === 'true');
          if (timeInput && preview && manualTime !== undefined) {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(timeInput, String(manualTime));
            timeInput.dispatchEvent(new Event('input', { bubbles: true }));
            for (let i = 0; i < 100 && (preview.seeking || Math.abs(preview.currentTime - manualTime) > 0.005); i++) await wait(50);
            findButton('Add current frame')?.click();
            for (let i = 0; i < 100 && !manualSelected(); i++) await wait(50);
          }
          const manualReady = manualSelected() && document.querySelectorAll('[aria-label="Candidate frames"] button').length === frames.length + 1;
          const noOverflow = picker && picker.scrollWidth <= picker.clientWidth + 2;
          console.log('ADIFY_VIDEO_PICKER_READY');
          await wait(500);
          const add = [...(picker?.querySelectorAll('button') || [])].find(button => /^Add [0-9]+ reference frames$/.test(button.textContent.trim()));
          add?.click();
          for (let i = 0; i < 200 && document.querySelector('dialog[open]'); i++) await wait(50);
          const imported = [...document.querySelectorAll('select[aria-label="Reference purpose smoke-video.webm"]')];
          videoReferenceReady = frames.length > 12 && initiallySelected >= 8 && initiallySelected <= 12 && manualReady && noOverflow && imported.length === initiallySelected + 1 && imported.length <= 15;
          chooseFile();
          for (let i = 0; i < 40 && !document.querySelector('dialog[open]'); i++) await wait(25);
          document.querySelector('dialog[open] button')?.click();
          await wait(200);
          videoReferenceReady = videoReferenceReady && !document.querySelector('dialog[open]') && document.querySelectorAll('select[aria-label="Reference purpose smoke-video.webm"]').length === imported.length;
          console.log('VIDEO_REFERENCE_CHECK=' + JSON.stringify({ candidates: frames.length, initiallySelected, manualTime, manualReady, noOverflow, imported: imported.length, videoReferenceReady }));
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
          platformReady,
          nativeControlsReady,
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
          emptyCanvasReady,
          singleClickReady,
          previewOnlyReady,
          continueEditingReady,
          conversationResumeReady,
          visualReferenceReady,
          videoReferenceReady,
          sessionModelsReady,
          fixedLayoutReady,
          sessionLimitReady,
          modelDeletionReady,
          pipelineRecoveryReady,
        };
      })()`);
      console.log(`ELECTRON_SMOKE_RESULT=${JSON.stringify(result)}`);
      await videoScreenshot;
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
  return window;
}

void app.whenReady().then(() => {
  if (process.platform === 'darwin') {
    app.dock.setIcon(path.join(currentDir, 'adify.png'));
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu', label: 'Adify' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
    ]));
  }
  mainWindow = createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
