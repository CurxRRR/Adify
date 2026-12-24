import { app, BrowserWindow, ipcMain } from 'electron';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJob, getJobs, cancelJob } from '../bridge/server.mjs';
import { prepareBrepSession, readBrepPreview } from '../bridge/brep-session.mjs';
import { runBrepAgent } from '../bridge/brep-agent.mjs';
import { listLibraryModels } from '../electron/model-library.mjs';
import { installCanvasAiFixtures, verifyCanvasMedia } from './canvas-media-smoke.mjs';
import { verifyModelViews } from './model-views-smoke.mjs';
import { spatialFixture, verifySpatialCanvas } from './spatial-canvas-smoke.mjs';
import { verifyCanvasCardModes } from './canvas-card-modes-smoke.mjs';
import { verifyCanvasPorts } from './canvas-port-smoke.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'outputs', `canvas-check-${Date.now()}`);
const models = path.join(output, 'models');
await mkdir(models, { recursive: true });
app.setPath('userData', path.join(output, 'user-data'));
const config = { apiKey: 'offline-canvas-check', baseUrl: 'https://example.invalid', model: 'fixture' };
let fixtureRevision = 0;
const cubePreview = (origin, dimensions) => {
  const [x, y, z] = origin, [width, depth, height] = dimensions;
  return {
    positions: [x, y, z, x + width, y, z, x + width, y + depth, z, x, y + depth, z, x, y, z + height, x + width, y, z + height, x + width, y + depth, z + height, x, y + depth, z + height],
    indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
  };
};
const fixtureBrepWorker = async input => {
  try {
    const nextRevision = () => `fixture-${++fixtureRevision}`;
    if (input.command === 'init') {
      try { JSON.parse(await readFile(input.file, 'utf8')); }
      catch { await writeFile(input.file, JSON.stringify({ format: 'adify-brep', version: 1, units: 'Millimeters', revision: nextRevision(), objects: [], history: [] })); }
      return { ok: true, result: { ready: true } };
    }
    const project = JSON.parse(await readFile(input.file, 'utf8'));
    const args = input.arguments || {};
    if (input.command === 'get_document_summary') return { ok: true, result: { object_count: project.objects.length, units: project.units, objects: project.objects.map(({ id, name, color }) => ({ id, name, color, solid: true })) } };
    if (input.command === 'get_object_info') return { ok: true, result: project.objects.find(item => item.id === args.id) };
    if (input.command === 'save_document') return { ok: true, result: { saved: true, object_count: project.objects.length, export_file: `${path.basename(input.file)}.usda` } };
    let item;
    if (input.command === 'create_object') {
      const origin = args.type === 'CYLINDER' ? [args.origin[0] - args.radius, args.origin[1] - args.radius, args.origin[2]] : args.origin;
      const dimensions = args.type === 'CYLINDER' ? [args.radius * 2, args.radius * 2, args.height] : args.dimensions;
      item = { id: `fixture-object-${project.objects.length + 1}`, name: args.name || args.type, color: args.color || [190, 205, 180], solid: true, preview: cubePreview(origin, dimensions) };
      project.objects.push(item);
    } else if (input.command === 'modify_object') {
      item = project.objects.find(object => object.id === args.id);
      if (!item) throw new Error('Fixture object does not exist');
      if (args.operation === 'translate') item.preview.positions = item.preview.positions.map((value, index) => value + args.translation[index % 3]);
      if (args.operation === 'difference' && args.removeTool !== false) project.objects = project.objects.filter(object => object.id !== args.toolId);
      if (args.color) item.color = args.color;
    } else throw new Error(`Unsupported fixture command ${input.command}`);
    project.revision = nextRevision();
    await writeFile(input.file, JSON.stringify(project));
    return { ok: true, result: { success: true, id: item.id, name: item.name, color: item.color, solid: true, object_count: project.objects.length } };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
};
const status = async () => ({ bridge: 'electron', mode: 'rhino-mcp-loop', apps: ['blender', 'rhino', 'brep', 'autocad', 'solidworks'].map(id => ({ id, state: id === 'brep' ? 'connected' : 'offline', detail: id === 'brep' ? 'USD BRep' : 'Offline test' })) });
ipcMain.handle('modeling:get-status', status);
ipcMain.handle('modeling:get-models', async () => ({ directory: models, models: await listLibraryModels(models) }));
ipcMain.handle('modeling:get-jobs', (_, query) => ({ jobs: getJobs(query) }));
ipcMain.handle('modeling:cancel-job', (_, id) => cancelJob(id));
ipcMain.handle('modeling:brep-snapshot', (_, file, revision) => readBrepPreview(models, file, revision));
ipcMain.handle('modeling:recommend-platforms', async () => ({
  version: 1,
  summary: 'BRep is the precise solid-modeling fixture for this task.',
  recommendations: [{ id: 'brep', name: 'BRep', priority: 1, role: 'Primary modeling', reason: 'Creates and verifies the requested solid geometry.', executionMode: 'live', state: 'connected', detail: 'USD BRep' }],
  workflow: [{ order: 1, platformId: 'brep', action: 'Create the precise solid', handoff: '' }],
  requiresConfirmation: true,
}));
const submissions = [];
installCanvasAiFixtures();
ipcMain.handle('modeling:create-job', async (_, input) => {
  submissions.push(input);
  const existingId = input.brepModelFile ? (await readBrepPreview(models, input.brepModelFile)).objects[0].id : undefined;
  let turn = 0;
  return createJob(input, {
    prepareBrep: options => prepareBrepSession({ ...options, directory: models, worker: fixtureBrepWorker }),
    spatialPlanner: async () => structuredClone(spatialFixture),
    brepAgent: (task, options) => runBrepAgent(task, { ...options, config, request: async (_url, request) => {
      const history = JSON.parse(request.body).input;
      const outputs = history.filter(item => item.type === 'function_call_output').map(item => JSON.parse(item.output));
      const objectId = outputs.find(item => item.result?.id)?.result.id || existingId;
      const cutterId = outputs.find(item => item.result?.name === '孔工具')?.result.id;
      const operations = existingId ? [{ name: 'modify_object', arguments: { id: existingId, operation: 'translate', translation: [10, 0, 0] } }] : [
        { name: 'create_object', arguments: { type: 'BOX', name: '圆角外壳', origin: [0, 0, 0], dimensions: [100, 60, 20], color: [190, 210, 120] } },
        { name: 'modify_object', arguments: { id: objectId, operation: 'fillet', radius: 3 } },
        { name: 'create_object', arguments: { type: 'CYLINDER', name: '孔工具', origin: [50, 30, -5], radius: 12, height: 30 } },
        { name: 'modify_object', arguments: { id: objectId, operation: 'difference', toolId: cutterId } },
      ];
      const operation = operations[turn++];
      return Response.json({ status: 'completed', output: operation ? [{ type: 'function_call', call_id: `fixture-${turn}`, name: operation.name, arguments: JSON.stringify(operation.arguments) }] : [{ type: 'message', content: [{ type: 'output_text', text: '已创建带通孔的圆角实体，并保存到模型库。' }] }] });
    } }),
  });
});

app.whenReady().then(async () => {
console.log('Canvas verification: loading desktop renderer');
const window = new BrowserWindow({ width: 1440, height: 900, show: false, webPreferences: { preload: path.join(root, 'electron/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, offscreen: true } });
const rendererErrors = [];
window.webContents.on('console-message', event => { if (event.level === 'error') rendererErrors.push(event.message); });
await window.loadFile(path.join(root, 'dist-electron/renderer/index.html'));
const execute = script => window.webContents.executeJavaScript(`(async () => { const wait = ms => new Promise(resolve => setTimeout(resolve, ms)); const check = (condition, message) => { if (!condition) throw new Error(message); }; ${script} })()`);
try {
  await execute('await wait(700);');
  await writeFile(path.join(output, 'workspace-start.png'), (await window.webContents.capturePage()).toPNG());
  await execute(`
    check(document.querySelector('[data-empty-model]') && !document.querySelector('.model-view-layout, .asset-search, [aria-label="生成几何关系与功能块"]'), 'New sessions start without five empty views or unused controls');
    const chat = document.querySelector('[aria-label="Adify对话侧栏"]');
    const library = document.querySelector('[data-testid="asset-manager"]');
    check(library.classList.contains('asset-manager-collapsed'), 'Empty library starts collapsed');
    const workspace = library.nextElementSibling;
    check(library.getBoundingClientRect().left === 0 && library.getBoundingClientRect().right <= workspace.getBoundingClientRect().left + 1 && workspace.getBoundingClientRect().right <= chat.getBoundingClientRect().left + 1, 'Asset manager is leftmost, canvas in the middle and chat on the right');
    const settings = document.querySelector('[aria-label="打开设置"], [aria-label="Open settings"]');
    settings.click(); await wait(100);
    const spatialToggle = document.querySelector('[aria-label="生成几何关系与功能块"]');
    check(spatialToggle?.hasAttribute('data-unchecked') && !document.querySelector('[data-spatial-presentation="panel"]'), 'Spatial generation is off by default and no docked panel is shown');
    spatialToggle.click(); await wait(50);
    check(spatialToggle.hasAttribute('data-checked'), 'Spatial generation requires an explicit user choice');
    settings.click(); await wait(100);
    const method = document.querySelector('[data-active-method="blender"]');
    check(method && Math.abs(method.getBoundingClientRect().width - chat.getBoundingClientRect().width) < 2, 'Active generation method occupies full chat width');
    check(!document.querySelector('#other-generation-methods'), 'Other methods start collapsed');
    method.click(); await wait(50);
    check(document.querySelectorAll('#other-generation-methods button[aria-label^="生成方式 "]').length === 2 && !/AutoCAD|SolidWorks/.test(document.querySelector('#other-generation-methods').textContent), 'Only executable platforms are offered');
    document.querySelector('button[aria-label="生成方式 BRep"]').click(); await wait(100);
    check(document.querySelector('[data-active-method="brep"]') && !document.querySelector('#other-generation-methods'), 'Selection promotes BRep and collapses other methods');
    const mode = document.querySelector('select[aria-label="Design mode"]');
    check(JSON.stringify([...mode.options].filter(option => option.value).map(option => option.text)) === JSON.stringify(['Interface Design', 'Architecture Design', 'Game Design', 'Wearable Design']), 'Available design modes use English labels and hide deferred modes');
    check(!document.querySelector('button[aria-label="选择 BRep"]'), 'Canvas toolbar no longer selects modeling software');
    mode.value = 'wearable'; mode.dispatchEvent(new Event('change', { bubbles: true })); await wait(50);
    document.querySelector('button[aria-label="Design presets"]').click(); await wait(100);
    check(document.querySelector('[data-preset-geometry]').textContent === 'Body-fit assembly', 'Wearable has its own geometry strategy');
    check(document.querySelector('select[aria-label="Working units"]').value === 'mm' && document.querySelector('select[aria-label="Symmetry"]').value === 'bilateral', 'Wearable defaults are visible');
    const units = document.querySelector('select[aria-label="Working units"]'); units.value = 'cm'; units.dispatchEvent(new Event('change', { bubbles: true })); await wait(50);
    const detail = document.querySelector('select[aria-label="Detail level"]'); detail.value = 'balanced'; detail.dispatchEvent(new Event('change', { bubbles: true })); await wait(50);
    [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Reset to defaults').click(); await wait(50);
    check(units.value === 'mm' && detail.value === 'detailed', 'Reset restores this mode defaults');
    units.value = 'cm'; units.dispatchEvent(new Event('change', { bubbles: true })); await wait(50);
    document.querySelector('button[aria-label="Design presets"]').click(); await wait(100);
    const chooseMode = id => { const select = document.querySelector('select[aria-label="Design mode"]'); select.value = id; select.dispatchEvent(new Event('change', { bubbles: true })); };
    chooseMode('game'); await wait(50); document.querySelector('button[aria-label="Design presets"]').click(); await wait(100);
    check(document.querySelector('select[aria-label="Working units"]').value === 'm' && document.querySelector('select[aria-label="Detail level"]').value === 'blockout', 'Game mode uses different defaults');
    document.querySelector('button[aria-label="Design presets"]').click(); await wait(100);
    chooseMode('wearable'); await wait(50); document.querySelector('button[aria-label="Design presets"]').click(); await wait(100);
    check(document.querySelector('select[aria-label="Working units"]').value === 'cm', 'Mode switching retains custom wearable preferences');
    document.querySelector('button[aria-label="Design presets"]').click(); await wait(100);
    await wait(100);
    document.querySelector('button[aria-label="切换创作画布"]').click();
    await wait(200);
    check(document.querySelector('[data-testid="workflow-canvas"]'), 'Canvas opens');
    const input = document.querySelector('textarea');
    input.value = '创建一个 100 × 60 × 20 mm 的外壳，所有边倒圆 3 mm，中心开直径 24 mm 的通孔。';
    input._valueTracker?.setValue('');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(100);
    [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '提交空间指令').click();
    for (let i = 0; i < 100 && !document.querySelector('[aria-label="确认建模平台"]'); i++) await wait(50);
    check(document.querySelectorAll('[aria-label="确认建模平台"] input[type=checkbox]').length === 3, 'Platform confirmation only offers live adapters');
    document.querySelector('[aria-label="确认建模平台"] button:last-of-type').click();
    for (let i = 0; i < 400 && !document.querySelector('[data-canvas-card="model"] [data-object-count="1"]'); i++) await wait(100);
    check(document.querySelectorAll('[data-canvas-card="model"] [data-live-source="brep"][data-object-count="1"]').length === 5, 'Actual BRep geometry reaches the free view and four fixed views');
    for (let i = 0; i < 200 && !(await window.modelingDesktop.getJobs()).jobs.some(job => job.status === 'executed'); i++) await wait(100);
    const job = (await window.modelingDesktop.getJobs()).jobs[0];
    check(job.status === 'executed', 'Real geometry task completes: ' + job.message);
    check(document.querySelector('[data-asset-group="domain:uncategorized"] [data-asset-id] .asset-source'), 'Asset hierarchy contains source files');
    check(!document.querySelector('select[aria-label="资产组织方式"]'), 'Organizing and sorting stay out of the way by default');
    document.querySelector('button[aria-label="过滤条件"]').click(); await wait(50);
    const organization = document.querySelector('select[aria-label="资产组织方式"]');
    organization.value = 'application'; organization.dispatchEvent(new Event('change', { bubbles: true })); await wait(50);
    check(document.querySelector('[data-asset-group="application:brep"]'), 'Organizer groups by generation method');
    const format = document.querySelector('select[aria-label="文件格式"]');
    format.value = 'adbrep'; format.dispatchEvent(new Event('change', { bubbles: true })); await wait(50);
    const search = document.querySelector('input[aria-label="搜索模型"]');
    search.value = 'no-matching-asset'; search._valueTracker?.setValue(''); search.dispatchEvent(new Event('input', { bubbles: true })); await wait(50);
    check(document.querySelector('[data-testid="asset-result-count"]').textContent.trim() === '0 / 1', 'Keywords and conditions combine');
    document.querySelector('button[aria-label="清除关键词"]').click(); await wait(50);
    check(document.querySelector('[data-testid="asset-result-count"]').textContent.trim() === '1 / 1' && format.value === 'adbrep', 'Clearing keyword retains conditions');
    document.querySelector('button[aria-label="过滤条件"]').click(); await wait(50);
    check(document.querySelector('.asset-filter-chips') && !document.querySelector('#asset-filter-conditions'), 'Active conditions remain visible when collapsed');
    document.querySelector('[data-asset-group="application:brep"] .asset-group').click(); await wait(50);
    check(!document.querySelector('[data-asset-id]'), 'Asset groups collapse');
    document.querySelector('[data-asset-group="application:brep"] .asset-group').click(); await wait(50);
    check(document.querySelectorAll('[data-canvas-card="command"]').length === 1, 'Submitted command appears above model');
    const command = document.querySelector('[data-canvas-card="command"]');
    const model = document.querySelector('[data-canvas-card="model"]');
    check(command.getBoundingClientRect().bottom < model.getBoundingClientRect().top, 'Command sits above model');
    check(document.querySelector('.canvas-connections path').getAttribute('d').includes(' L'), 'Straight connections are default');
    const header = model.querySelector('[data-move-card="model"]');
    check(header.closest('.canvas-model-caption') && !model.querySelector(':scope > .canvas-card-header'), 'Model description appears only in the bottom caption');
    const before = model.style.left;
    header.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await wait(50);
    check(model.style.left !== before, 'Cards can be repositioned with keyboard');
    const links = document.querySelector('select[aria-label="卡片连线"]');
    links.value = 'hidden'; links.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(50); check(!document.querySelector('.canvas-connections'), 'Connections can be hidden');
    links.value = 'elbow'; links.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(50); check(document.querySelector('.canvas-connections path').getAttribute('d').includes(' H'), 'Elbow connections work');
    links.value = 'straight'; links.dispatchEvent(new Event('change', { bubbles: true }));
    const initialZoom = document.querySelector('.canvas-zoom span').textContent;
    document.querySelector('button[aria-label="放大画布"]').click();
    await wait(50); check(document.querySelector('.canvas-zoom span').textContent !== initialZoom, 'Zoom changes');
    document.querySelector('button[aria-label="适应画布"]').click();
    await wait(300);
    document.querySelector('button[aria-label="展开模型视图"]').click();
    await wait(100); check(!document.querySelector('[data-testid="workflow-canvas"]'), 'Expand returns to viewport');
    document.querySelector('button[aria-label="切换创作画布"]').click();
    await wait(100); check(document.querySelector('[data-canvas-card="model"]').style.left === '16px', 'Canvas restores moved card position');
  `);
  const headerBounds = await execute(`const rect = document.querySelector('[data-move-card="model"]').getBoundingClientRect(); return { x: Math.round(rect.left + 50), y: Math.round(rect.top + rect.height / 2) };`);
  window.webContents.sendInputEvent({ type: 'mouseMove', ...headerBounds });
  window.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...headerBounds });
  window.webContents.sendInputEvent({ type: 'mouseMove', x: headerBounds.x + 30, y: headerBounds.y + 20 });
  window.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x: headerBounds.x + 30, y: headerBounds.y + 20 });
  await execute(`await wait(100); check(parseFloat(document.querySelector('[data-canvas-card="model"]').style.left) > 16, 'Pointer dragging moves card');`);
  const background = await execute(`const rect = document.querySelector('[data-testid="workflow-canvas"]').getBoundingClientRect(); return { x: Math.round(rect.right - 35), y: Math.round(rect.top + 140), transform: document.querySelector('.canvas-world').style.transform };`);
  window.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, x: background.x, y: background.y });
  window.webContents.sendInputEvent({ type: 'mouseMove', x: background.x - 30, y: background.y + 25 });
  window.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x: background.x - 30, y: background.y + 25 });
  await execute(`await wait(100); check(document.querySelector('.canvas-world').style.transform !== ${JSON.stringify(background.transform)}, 'Background dragging pans canvas'); document.querySelector('button[aria-label="适应画布"]').click(); await wait(300);`);
  await execute('await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));');
  await writeFile(path.join(output, 'canvas-dark.png'), (await window.webContents.capturePage()).toPNG());
  await execute(`document.querySelector('button[aria-label="Design presets"]').click(); await wait(150);`);
  await writeFile(path.join(output, 'design-presets-dark.png'), (await window.webContents.capturePage()).toPNG());
  await execute(`document.querySelector('button[aria-label="Design presets"]').click(); await wait(100);`);
  await execute(`
    document.querySelector('button[aria-label="过滤条件"]').click();
    document.querySelector('button[aria-label="切换生成方式"]').click(); await wait(150);
  `);
  await writeFile(path.join(output, 'asset-controls.png'), (await window.webContents.capturePage()).toPNG());
  await execute(`
    document.querySelector('button[aria-label="过滤条件"]').click();
    document.querySelector('button[aria-label="切换生成方式"]').click();
    document.querySelector('button[aria-label="收起资产管理器"]').click(); await wait(100);
    const collapsed = document.querySelector('[data-testid="asset-manager"]').getBoundingClientRect();
    check(collapsed.left === 0 && collapsed.width === 28, 'Asset manager collapses on the left');
    document.querySelector('button[aria-label="展开资产管理器"]').click(); await wait(100);
    check(document.querySelector('[data-asset-group="application:brep"] .asset-source'), 'Collapsing keeps organization and filters');
    const source = document.querySelector('.asset-source'); source.click(); await wait(200);
    check(document.querySelector('textarea').disabled, 'Source file opens as read-only preview');
    [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '返回当前会话').click(); await wait(150);
    check(!document.querySelector('textarea').disabled, 'Returning from source preview restores the editing conversation');
  `);
  await execute(`
    document.querySelector('button[aria-label="打开设置"]').click(); await wait(100);
    [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '白色').click();
    [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '英文').click(); await wait(100);
    check(document.querySelector('main.theme-light'), 'Light theme works');
    check(document.querySelector('select[aria-label="Card connections"]'), 'English canvas labels work');
    check(document.querySelector('select[aria-label="Design mode"]').selectedOptions[0].text === 'Wearable Design', 'Mode remains English across language changes');
    document.querySelector('button[aria-label="Open settings"]')?.click(); await wait(200);
  `);
  await writeFile(path.join(output, 'canvas-light.png'), (await window.webContents.capturePage()).toPNG());
  await execute(`document.querySelector('button[aria-label="Design presets"]').click(); await wait(150);`);
  await writeFile(path.join(output, 'design-presets-light.png'), (await window.webContents.capturePage()).toPNG());
  await execute(`document.querySelector('button[aria-label="Design presets"]').click(); await wait(100);`);
  // Simulate opening an older project with both a supported session and a plan-only draft.
  await execute(`
    window.addEventListener('pagehide', () => {
      const key = 'adify.chat-sessions.v1';
      const saved = JSON.parse(localStorage.getItem(key));
      saved.sessions.push({ id: 'legacy-cad', software: 'autocad', title: 'Earlier plan' });
      saved.activeSessions.autocad = 'legacy-cad';
      saved.drafts['legacy-cad'] = 'Saved CAD draft';
      localStorage.setItem(key, JSON.stringify(saved));
    }, { once: true });
  `);
  const savedLeft = await execute(`return document.querySelector('[data-canvas-card="model"]').style.left;`);
  await window.loadFile(path.join(root, 'dist-electron/renderer/index.html'));
  await execute(`
    await wait(700);
    const restored = JSON.parse(localStorage.getItem('adify.chat-sessions.v1'));
    check(restored.sessions.some(session => session.id === 'legacy-cad') && restored.activeSessions.autocad === 'legacy-cad' && restored.drafts['legacy-cad'] === 'Saved CAD draft', 'Plan-only sessions and drafts survive saving a mixed workspace');
    document.querySelector('button[aria-label="切换生成方式"], button[aria-label="Switch generation method"]').click(); await wait(50);
    document.querySelector('button[aria-label="生成方式 BRep"], button[aria-label="Generation method BRep"]').click(); await wait(200);
    check(document.querySelector('select[aria-label="Design mode"]').value === 'wearable', 'Design mode restored with conversation');
    document.querySelector('button[aria-label="Design presets"]').click(); await wait(100);
    check(document.querySelector('select[aria-label="Working units"]').value === 'cm', 'Custom preset survives reload');
    document.querySelector('button[aria-label="Design presets"]').click(); await wait(100);
    document.querySelector('button[aria-label="切换创作画布"], button[aria-label="Toggle creation canvas"]').click(); await wait(300);
    const settings = document.querySelector('[aria-label="打开设置"], [aria-label="Open settings"]');
    settings.click(); await wait(100);
    const spatialToggle = document.querySelector('[aria-label="生成几何关系与功能块"], [aria-label="Generate geometry relationships and functional blocks"]');
    check(spatialToggle?.hasAttribute('data-unchecked') && !document.querySelector('[data-canvas-card="spatial"]'), 'Spatial choice resets to off after reload');
    spatialToggle.click(); await wait(100);
    check(spatialToggle.hasAttribute('data-checked') && document.querySelector('[data-canvas-card="spatial"]'), 'Reloaded canvas shows spatial content only after another explicit choice');
    settings.click(); await wait(100);
    check(document.querySelector('[data-canvas-card="model"]').style.left === ${JSON.stringify(savedLeft)}, 'Moved card position survives reload');
    check(document.querySelectorAll('[data-canvas-card="command"]').length === 1, 'Conversation restored after reload');
    const input = document.querySelector('textarea');
    input.value = '把现有实体沿 X 方向移动 10 mm'; input._valueTracker?.setValue(''); input.dispatchEvent(new Event('input', { bubbles: true })); await wait(100);
    const submit = [...document.querySelectorAll('button')].find(button => ['提交空间指令', 'Submit command'].includes(button.textContent.trim()));
    check(submit, 'Continuation submit button exists'); submit.click();
    for (let i = 0; i < 100 && !document.querySelector('[aria-label="确认建模平台"], [aria-label="Confirm modeling platforms"]'); i++) await wait(50);
    document.querySelector('[aria-label="确认建模平台"] button:last-of-type, [aria-label="Confirm modeling platforms"] button:last-of-type').click();
    for (let i = 0; i < 400 && (await window.modelingDesktop.getJobs()).jobs.filter(job => job.status === 'executed').length < 2; i++) await wait(100);
    check((await window.modelingDesktop.getJobs()).jobs.filter(job => job.status === 'executed').length === 2, 'Reopened model continues through UI');
    check(document.querySelectorAll('[data-canvas-card="command"]').length === 2, 'History is represented by connected command cards');
  `);
  if (!submissions[1]?.brepModelFile) throw new Error('Continuation did not target the saved BRep project');
  if (submissions.some(input => input.designMode !== 'wearable' || input.designPreset?.units !== 'cm')) throw new Error('Selected design mode and custom preset were not sent with modeling requests');
  const continued = await readBrepPreview(models, submissions[1].brepModelFile);
  if (continued.objects.length !== 1 || Math.min(...continued.objects[0].positions.filter((_, index) => index % 3 === 0)) < 9.99) throw new Error('Continuation did not modify the existing body');
  const spatialChecks = await verifySpatialCanvas(window, output);
  const viewChecks = [...spatialChecks, ...await verifyModelViews(window, output)];
  const mediaChecks = [...await verifyCanvasMedia(window, output), ...await verifyCanvasCardModes(window, output), ...await verifyCanvasPorts(window, output)];
  if (rendererErrors.length) throw new Error('Renderer reported errors');
  const report = { ok: true, output, checks: ['asset manager leftmost', 'full-width active generation method and collapsible alternatives', 'asset hierarchy and source files', 'organization independent of keyword/condition filters', 'available design modes and persistent custom presets', 'UI submission → job → BRep fixture → project → five views', 'legacy plan-only drafts survive reload without active menu entries', 'command above model', 'straight/elbow/hidden links', 'keyboard and pointer card movement', 'background pan', 'zoom/fit', 'view toggle', 'layout persistence across reload', 'continue editing saved BRep through UI', 'light/dark + Chinese/English', ...viewChecks, ...mediaChecks], rendererErrors };
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  app.exit(0);
} catch (error) {
  await writeFile(path.join(output, 'failure.png'), (await window.webContents.capturePage()).toPNG());
  console.error(error.message, output, rendererErrors);
  app.exit(1);
}
}).catch(error => { console.error(error); app.exit(1); });
