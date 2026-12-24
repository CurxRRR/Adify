import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canvasCapabilities, createCanvasService, generateCanvasContent } from '../bridge/canvas-ai.mjs';

const filename = fileURLToPath(import.meta.url);
if (!process.versions.electron) {
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const child = spawn((await import('electron')).default, [filename], { env: environment, windowsHide: true, stdio: 'inherit' });
  const timer = setTimeout(() => { child.kill(); process.exitCode = 1; }, 60000);
  child.on('error', error => { clearTimeout(timer); console.error(error); process.exitCode = 1; });
  child.on('exit', code => { clearTimeout(timer); process.exitCode = code ?? 1; });
} else {
  const { app, BrowserWindow, ipcMain } = await import('electron');
  const root = path.resolve(path.dirname(filename), '..');
  const output = path.join(root, 'outputs', `interface-check-${Date.now()}`);
  await mkdir(output, { recursive: true });
  app.setPath('userData', path.join(output, 'user-data'));
  const environment = { LLM_BASE_URL: 'https://example.invalid/v1', LLM_API_KEY: 'offline-fixture', LLM_MODEL_GENERAL: 'test-writer', VISION_MODEL: 'test-vision', IMAGE_MODEL: 'test-image' };
  const requests = [];
  const canvasInputs = [];
  let modelingRequests = 0;
  let fixtureImage;
  const service = createCanvasService((input, options) => generateCanvasContent(input, { ...options, environment, request: async (_url, request) => {
    const body = JSON.parse(request.body);
    requests.push(body);
    const prompt = body.prompt || body.messages[1].content[0].text;
    if (body.model === 'test-image' && prompt.includes('[fail]')) return new Response('', { status: 503 });
    if (body.model === 'test-image' && prompt.includes('[slow]')) await new Promise((_, reject) => request.signal.addEventListener('abort', () => reject(new Error('Stopped')), { once: true }));
    return body.model === 'test-image' ? Response.json({ data: [{ b64_json: fixtureImage.split(',')[1] }] }) : Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'UI RESPONSE: clear navigation and a primary action.' } }] });
  } }));
  ipcMain.handle('canvas:capabilities', () => canvasCapabilities(environment));
  ipcMain.handle('canvas:generate', (_, input) => { canvasInputs.push(input); return service.generate(input); });
  ipcMain.handle('canvas:cancel', (_, id) => service.cancel(id));
  ipcMain.handle('modeling:get-status', () => ({ bridge: 'electron', mode: 'rhino-mcp-loop', apps: [] }));
  ipcMain.handle('modeling:get-models', () => ({ directory: output, models: [] }));
  ipcMain.handle('modeling:get-jobs', () => ({ jobs: [] }));
  ipcMain.handle('modeling:create-job', () => { modelingRequests++; throw new Error('Interface design must not submit geometry jobs'); });
  console.log('Interface verification: starting desktop renderer');
  void app.whenReady().then(async () => {
  const window = new BrowserWindow({ width: 1440, height: 1000, show: false, webPreferences: { preload: path.join(root, 'electron/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, offscreen: true } });
  const errors = [];
  window.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
  const execute = script => window.webContents.executeJavaScript(`(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const check = (condition, message) => { if (!condition) throw new Error(message); };
    const mode = id => { const select = document.querySelector('select[aria-label="Design mode"]'); select.value = id; select.dispatchEvent(new Event('change', { bubbles: true })); };
    const edit = async role => { document.querySelector('[data-canvas-card="interface-' + role + '"] .canvas-card-move-surface')?.click(); await wait(30); };
    const type = (input, value) => { input.value = value; input._valueTracker?.setValue(''); input.dispatchEvent(new Event('input', { bubbles: true })); };
    const checkTemplateConnections = () => {
      const spec = document.querySelector('[data-content-id="interface-preview"]').getBoundingClientRect();
      for (const role of ['elements', 'layout', 'purpose', 'style']) {
        const id = JSON.stringify(['interface-' + role, 'interface-preview']);
        const field = document.querySelector('[data-content-id="interface-' + role + '"]').getBoundingClientRect();
        check(field.right < spec.left, 'Inputs stay to the left of the suite');
        const ends = [...document.querySelectorAll('.canvas-endpoint')].filter(button => button.dataset.connectionId === id);
        check(ends.length === 2, 'Every specification field connects to the suite');
        for (const end of ends) {
          const source = end.dataset.endpoint === 'source', rect = end.getBoundingClientRect();
          check(end.dataset.anchorSide === (source ? 'right' : 'left'), 'Connections face the gap between input and suite cards');
          check(Math.abs(rect.left + rect.width / 2 - (source ? field.right : spec.left)) < 1.5, 'Connection follows the card edge after movement or zoom');
        }
      }
    };
    const openCreativeMenu = async (target, at) => {
      const canvas = document.querySelector('.workflow-canvas'), bounds = canvas.getBoundingClientRect();
      const x = at?.x ?? bounds.left + bounds.width / 2, y = at?.y ?? bounds.top + bounds.height / 2;
      window.lastMenuPoint = { x, y };
      const cancelled = !(target || canvas).dispatchEvent(new PointerEvent('pointerdown', { pointerId: 91, button: 1, buttons: 4, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      check(cancelled, 'Middle button suppresses native scrolling and card dragging');
      await wait(40);
      check(document.querySelector('.canvas-radial-menu'), 'Middle button opens radial menu');
    };
    const checkPlacement = (card, point, transform) => {
      const bounds = card.getBoundingClientRect();
      check(Math.abs(bounds.left - point.x) < 1.5 && Math.abs(bounds.top - point.y) < 1.5, 'Card starts at the menu invocation point: ' + JSON.stringify({ actual: { x: bounds.left, y: bounds.top }, point }));
      check(document.querySelector('.canvas-world').style.transform === transform, 'Adding a card preserves zoom and pan');
    };
    const chooseMenu = async (category, action, target, at) => {
      const before = new Set([...document.querySelectorAll('[data-content-id]')].map(card => card.dataset.contentId));
      const transform = document.querySelector('.canvas-world').style.transform;
      await openCreativeMenu(target, at);
      document.querySelector('[data-menu-category="' + category + '"]').click(); await wait(25);
      const option = document.querySelector('[data-menu-action="' + action + '"]');
      check(option && !option.disabled, 'Menu action is available: ' + action);
      option.click(); await wait(50);
      check(!document.querySelector('.canvas-radial-menu'), 'Choosing a specific action closes the menu');
      if (action.startsWith('task:') || action.startsWith('draft:') || action === 'understand') {
        const added = [...document.querySelectorAll('[data-content-id]')].filter(card => !before.has(card.dataset.contentId));
        check(added.length === 1, 'Menu adds exactly one card');
        checkPlacement(added[0], window.lastMenuPoint, transform);
      }
    };
    ${script}
  })()`);
  const capture = async name => writeFile(path.join(output, name), (await window.webContents.capturePage()).toPNG());
  const wheelOver = async (selector, deltaY = -48) => {
    const point = await execute(`
      const element = document.querySelector(${JSON.stringify(selector)});
      check(element, 'Wheel target exists');
      const bounds = element.getBoundingClientRect(), canvas = document.querySelector('.workflow-canvas').getBoundingClientRect();
      const point = { x: Math.round(bounds.left + bounds.width / 2), y: Math.round(bounds.top + bounds.height / 2) };
      const hit = document.elementFromPoint(point.x, point.y);
      check(hit === element || element.contains(hit), 'Native wheel reaches the intended hover target: ' + ${JSON.stringify(selector)});
      if (element.matches('input,textarea,select')) element.focus({ preventScroll: true });
      const matrix = new DOMMatrix(getComputedStyle(document.querySelector('.canvas-world')).transform);
      window.wheelProbe = { element, value: element.value, scroll: element.scrollTop, zoom: matrix.a, point: { x: point.x - canvas.left, y: point.y - canvas.top }, world: { x: (point.x - canvas.left - matrix.e) / matrix.a, y: (point.y - canvas.top - matrix.f) / matrix.d } };
      return point;
    `);
    window.webContents.sendInputEvent({ type: 'mouseMove', ...point });
    window.webContents.sendInputEvent({ type: 'mouseWheel', ...point, deltaY, deltaX: 0 });
    await execute(`
      await wait(100);
      const before = window.wheelProbe, matrix = new DOMMatrix(getComputedStyle(document.querySelector('.canvas-world')).transform);
      check(Math.abs(matrix.a - before.zoom) > 0.001, 'Native wheel zooms while hovering ' + ${JSON.stringify(selector)});
      check(Math.abs(before.world.x * matrix.a + matrix.e - before.point.x) < 0.02 && Math.abs(before.world.y * matrix.d + matrix.f - before.point.y) < 0.02, 'Zoom remains anchored to the pointer');
      check(before.element.value === before.value && before.element.scrollTop === before.scroll, 'Wheel does not change field values or scroll nested content');
    `);
  };
  try {
    await window.loadFile(path.join(root, 'dist-electron/renderer/index.html'));
    fixtureImage = await execute(`
      await wait(700);
      const modes = [...document.querySelector('select[aria-label="Design mode"]').options].filter(option => option.value).map(option => option.value);
      check(JSON.stringify(modes) === JSON.stringify(['interface','architecture','game','wearable']), 'Only requested modes are offered');
      mode('interface'); await wait(400);
      check(document.querySelector('[data-design-mode="interface"]'), 'Interface opens the creation canvas');
      check(!document.querySelector('.model-view-layout,[data-canvas-card="model"],[data-canvas-card="spatial"],[data-active-method]'), 'No model views, geometry cards or modeling selector');
      check(!document.querySelector('button[aria-label="Design presets"],button[aria-label="切换创作画布"]'), 'No 3D presets or viewport switch');
      const spec = document.querySelector('[data-canvas-card="interface-preview"]').getBoundingClientRect();
      const canvas = document.querySelector('.workflow-canvas').getBoundingClientRect();
      let bottom = spec.top - 1;
      for (const role of ['elements','layout','purpose','style']) {
        const bounds = document.querySelector('[data-canvas-card="interface-'+role+'"]').getBoundingClientRect();
        check(bounds.right < spec.left && bounds.top > bottom && bounds.bottom < canvas.bottom, 'Vertical fields sit to the left of suite specifications');
        bottom = bounds.bottom;
      }
      check(document.querySelectorAll('[aria-label="选择 UI 要素"] input[type="checkbox"]').length === 12, 'Elements use checkboxes');
      check(document.querySelector('input[aria-label="UI 项目名称"]').value === '山河入卷', 'Scroll-game example is prefilled');
      check(document.querySelector('textarea[aria-label="UI 目的"]').value.includes('国风卷轴探索页游'), 'Example purpose remains manually editable');
      for (const role of ['elements', 'layout', 'purpose', 'style']) {
        const id = JSON.stringify(['interface-' + role, 'interface-preview']);
        check([...document.querySelectorAll('.canvas-connections g')].some(link => link.dataset.connectionId === id), 'Every specification field connects to the suite');
      }
      checkTemplateConnections();
      check(document.querySelectorAll('[data-ui-task]').length === 0, 'Creative cards are added on demand');
      check(!document.querySelector('.canvas-add-toolbar,select[aria-label="添加创作卡"]'), 'Interface creation entries are consolidated in the middle-button menu');
      const image = document.createElement('canvas'); image.width = 960; image.height = 540;
      const ctx = image.getContext('2d'); ctx.fillStyle = '#eef1ed'; ctx.fillRect(0,0,960,540);
      ctx.fillStyle = '#161b19'; ctx.fillRect(0,0,960,64); ctx.fillRect(0,64,175,476);
      ctx.fillStyle = '#cbea67'; ctx.font = '20px sans-serif'; ctx.fillText('INTERFACE / TEST',24,40);
      ctx.fillStyle = '#242b26'; ctx.font = '32px sans-serif'; ctx.fillText('Your workspace',215,135);
      ctx.fillStyle = '#d8dfd1'; for(let i=0;i<3;i++) ctx.fillRect(215+i*235,185,210,155);
      ctx.fillStyle = '#b9d95d'; ctx.fillRect(215,385,210,52);
      return image.toDataURL('image/png');
    `);
    await capture('interface-template-dark.png');
    for (const selector of ['[data-canvas-card="interface-preview"] .canvas-card-header', '[aria-label="UI 项目名称"]', '[aria-label="屏幕宽度"]', '[aria-label="屏幕尺寸"]', '[aria-label="UI 风格补充"]', '.interface-generate', '.canvas-toolbar', '.canvas-zoom']) {
      await execute(`await chooseMenu('spec', 'view:template');`);
      await wheelOver(selector);
    }
    await execute(`await chooseMenu('spec', 'view:template'); await openCreativeMenu();`);
    await wheelOver('[data-menu-category="generate"] > span');
    await execute(`document.querySelector('[data-menu-category="generate"]').click(); await wait(40);`);
    await wheelOver('[data-menu-action="task:screen"]', 48);
    await execute(`
      const transform = document.querySelector('.canvas-world').style.transform;
      document.querySelector('[data-menu-action="task:screen"]').click(); await wait(50);
      const card = document.querySelector('[data-ui-task="screen"]').closest('[data-content-id]');
      checkPlacement(card, window.lastMenuPoint, transform);
      card.querySelector('button[aria-label="删除创作卡"]').click(); await wait(30);
      await chooseMenu('spec', 'view:template');
    `);
    await execute(`
      await wait(300);
      mode('game'); await wait(150);
      const db = await new Promise((resolve, reject) => { const request = indexedDB.open('adify-canvas', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      await new Promise((resolve, reject) => {
        const transaction = db.transaction('documents', 'readwrite');
        const store = transaction.objectStore('documents');
        const request = store.openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          if (String(cursor.key).endsWith('.interface')) {
            const starters = ['screen','components','icons','background','copy','flow','layout','restyle','detail','responsive','states','review'].map(type => ({ id: 'interface-task-' + type, interfaceTask: type, kind: 'text', title: 'Legacy ' + type, prompt: 'Saved starter instruction: ' + type, sourceIds: ['interface-preview'], createdAt: new Date().toISOString() }));
            cursor.update([...cursor.value, ...starters]);
          }
          cursor.continue();
        };
        transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
      });
      db.close();
      const key = Object.keys(localStorage).find(key => key.startsWith('adify.canvas.interface.v3.'));
      const old = JSON.parse(localStorage.getItem(key));
      old.positions['interface-preview'] = { x: 0, y: 0 };
      for (const [index, role] of ['elements', 'layout', 'purpose', 'style'].entries()) {
        old.positions['interface-' + role] = { x: 448, y: [0, 232, 456, 632][index] };
        old.anchors[JSON.stringify(['interface-' + role, 'interface-preview'])] = { source: { side: 'left', offset: .5 }, target: { side: 'right', offset: (index + 1) / 5 } };
      }
      localStorage.setItem(key.replace('.v3.', '.v2.'), JSON.stringify(old)); localStorage.removeItem(key);
      mode('interface'); await wait(350);
      check(document.querySelector('[data-content-id="interface-preview"]').style.left === '504px', 'Saved suite card moves to the right');
      check(document.querySelector('[data-content-id="interface-elements"]').style.left === '0px', 'Saved input cards move to the left');
      checkTemplateConnections();
    `);
    await window.loadFile(path.join(root, 'dist-electron/renderer/index.html'));
    await execute(`
      await wait(700);
      checkTemplateConnections();
      check(document.querySelectorAll('[data-ui-task]').length === 0, 'All twelve saved starter cards are hidden');
      check(![...document.querySelectorAll('[data-connection-id]')].some(link => link.dataset.connectionId.includes('interface-task-')), 'Hidden starter links are also hidden');
      await chooseMenu('spec', 'view:template');
      const transform = document.querySelector('.canvas-world').style.transform;
      await chooseMenu('view', 'view:all');
      check(document.querySelector('.canvas-world').style.transform === transform, 'Hidden starters do not change fit-all bounds');
      await openCreativeMenu(); document.querySelector('[data-menu-category="view"]').click(); await wait(30);
      check(document.querySelector('[data-menu-action="view:generate"]').disabled && document.querySelector('[data-menu-action="view:modify"]').disabled, 'Hidden starters do not enable empty view categories');
      document.querySelector('.canvas-radial-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(30);
    `);
    const nativePoint = await execute(`const bounds = document.querySelector('.workflow-canvas').getBoundingClientRect(); window.initialCanvasTransform = document.querySelector('.canvas-world').style.transform; return { x: Math.round(bounds.left + bounds.width / 2), y: Math.round(bounds.top + bounds.height / 2) };`);
    window.webContents.sendInputEvent({ type: 'mouseDown', ...nativePoint, button: 'middle', clickCount: 1 });
    window.webContents.sendInputEvent({ type: 'mouseMove', x: nativePoint.x + 30, y: nativePoint.y + 20 });
    window.webContents.sendInputEvent({ type: 'mouseUp', x: nativePoint.x + 30, y: nativePoint.y + 20, button: 'middle', clickCount: 1 });
    const categoryPoint = await execute(`
      await wait(100);
      check(document.querySelectorAll('[data-menu-category]').length === 5, 'Native middle click opens five categories');
      check(!document.querySelector('.canvas-radial-list'), 'Specific list only opens after selecting a category');
      check(document.querySelector('.canvas-world').style.transform === window.initialCanvasTransform, 'Middle dragging does not pan the canvas');
      const bounds = document.querySelector('[data-menu-category="generate"] > span').getBoundingClientRect();
      return { x: Math.round(bounds.left + bounds.width / 2), y: Math.round(bounds.top + bounds.height / 2) };
    `);
    await capture('interface-category-ring.png');
    window.webContents.sendInputEvent({ type: 'mouseDown', ...categoryPoint, button: 'left', clickCount: 1 });
    window.webContents.sendInputEvent({ type: 'mouseUp', ...categoryPoint, button: 'left', clickCount: 1 });
    const actionPoint = await execute(`
      await wait(70); check(document.querySelectorAll('[data-menu-action^="task:"]').length === 6, 'Native click on the ring opens six creative types');
      const bounds = document.querySelector('[data-menu-action="task:screen"]').getBoundingClientRect();
      return { x: Math.round(bounds.left + bounds.width / 2), y: Math.round(bounds.top + bounds.height / 2) };
    `);
    await capture('interface-radial-dark.png');
    window.webContents.sendInputEvent({ type: 'mouseDown', ...actionPoint, button: 'left', clickCount: 1 });
    window.webContents.sendInputEvent({ type: 'mouseUp', ...actionPoint, button: 'left', clickCount: 1 });
    await execute(`
      await wait(70); check(document.querySelectorAll('[data-ui-task="screen"]').length === 1, 'Native list selection creates exactly one card');
      check(!document.querySelector('.canvas-radial-menu'), 'Native selection dismisses the menu');
      checkPlacement(document.querySelector('[data-ui-task="screen"]').closest('[data-content-id]'), ${JSON.stringify(nativePoint)}, window.initialCanvasTransform);
    `);
    await wheelOver('[data-ui-task="screen"] textarea');
    await wheelOver('[data-ui-task="screen"] .interface-task-run', 48);
    await execute(`
      document.querySelector('[data-ui-task="screen"] button[aria-label="删除创作卡"]').click(); await wait(30);
      await chooseMenu('spec', 'view:template');
      await openCreativeMenu();
    `);
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    const blankPoint = await execute(`
      await wait(40); check(!document.querySelector('.canvas-radial-menu'), 'Escape dismisses menu');
      const bounds = document.querySelector('.workflow-canvas').getBoundingClientRect();
      window.beforePan = document.querySelector('.canvas-world').style.transform;
      return { x: Math.round(bounds.left + 10), y: Math.round(bounds.bottom - 70) };
    `);
    window.webContents.sendInputEvent({ type: 'mouseDown', ...blankPoint, button: 'left', clickCount: 1 });
    window.webContents.sendInputEvent({ type: 'mouseMove', x: blankPoint.x + 24, y: blankPoint.y - 18, button: 'left' });
    window.webContents.sendInputEvent({ type: 'mouseUp', x: blankPoint.x + 24, y: blankPoint.y - 18, button: 'left', clickCount: 1 });
    await execute(`await wait(50); check(document.querySelector('.canvas-world').style.transform !== window.beforePan, 'Left background drag still pans'); window.beforeWheel = document.querySelector('.canvas-world').style.transform;`);
    window.webContents.sendInputEvent({ type: 'mouseWheel', ...blankPoint, deltaY: -80, deltaX: 0 });
    await execute(`
      await wait(60); check(document.querySelector('.canvas-world').style.transform !== window.beforeWheel, 'Wheel still zooms');
      const canvas = document.querySelector('.workflow-canvas');
      canvas.focus(); canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true })); await wait(40);
      check(document.activeElement?.dataset.menuCategory === 'generate', 'Keyboard opening focuses the first category');
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      check(document.activeElement?.dataset.menuCategory === 'modify', 'Arrow navigation selects the next category');
      document.activeElement.click(); await wait(40);
      check(document.activeElement?.dataset.menuAction === 'task:layout', 'Selecting category focuses the first action');
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })); await wait(40);
      check(!document.querySelector('.canvas-radial-list'), 'Back returns to the ring');
      document.querySelector('.canvas-radial-menu').dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true })); await wait(40);
      check(!document.querySelector('.canvas-radial-menu'), 'Outside click dismisses menu');
      for (const corner of ['top-left', 'bottom-right']) {
        const bounds = canvas.getBoundingClientRect();
        await openCreativeMenu(canvas, { x: corner === 'top-left' ? bounds.left + 2 : bounds.right - 2, y: corner === 'top-left' ? bounds.top + 2 : bounds.bottom - 2 });
        document.querySelector('[data-menu-category="spec"]').click(); await wait(40);
        for (const selector of ['.canvas-radial-ring', '.canvas-radial-list']) {
          const rect = document.querySelector(selector).getBoundingClientRect();
          check(rect.left >= bounds.left && rect.top >= bounds.top && rect.right <= bounds.right && rect.bottom <= bounds.bottom, 'Menu stays inside canvas at ' + corner);
        }
        document.querySelector('.canvas-radial-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(30);
        await chooseMenu('generate', 'task:screen', canvas, { x: corner === 'top-left' ? bounds.left + 2 : bounds.right - 2, y: corner === 'top-left' ? bounds.top + 2 : bounds.bottom - 2 });
        document.querySelector('[data-ui-task="screen"] button[aria-label="删除创作卡"]').click(); await wait(30);
      }
      await chooseMenu('generate', 'draft:text');
      const draft = [...document.querySelectorAll('[data-content-id]')].find(card => !card.dataset.contentId.startsWith('interface-'));
      draft.querySelector('button[aria-label="删除内容卡片"]').click(); await wait(30);
      const mediaInput = document.querySelector('[data-testid="canvas-media-input"]');
      mediaInput.click = () => {};
      const importTransform = document.querySelector('.canvas-world').style.transform;
      await chooseMenu('media', 'import');
      const importPoint = window.lastMenuPoint;
      const transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob(${JSON.stringify(fixtureImage.split(',')[1])}), char => char.charCodeAt(0))], 'cursor-import.png', { type: 'image/png' }));
      mediaInput.files = transfer.files; mediaInput.dispatchEvent(new Event('change', { bubbles: true })); await wait(300);
      const imported = document.querySelector('.canvas-image-original').closest('[data-content-id]');
      checkPlacement(imported, importPoint, importTransform);
      imported.querySelector('button[aria-label="删除内容卡片"]').click(); await wait(30);
      delete mediaInput.click;
      await chooseMenu('spec', 'example');
      const generations = ['screen','components','icons','background','copy','flow'];
      const revisions = ['layout','restyle','detail','responsive','states','review'];
      for (const type of generations) await chooseMenu('generate', 'task:' + type);
      for (const type of revisions) await chooseMenu('modify', 'task:' + type);
      check(document.querySelectorAll('[data-ui-task]').length === 12, 'Every creative card type can be added from its category');
      check(document.querySelector('[data-ui-task="layout"] .interface-task-run').disabled, 'Revision requires choosing an original');
      await chooseMenu('spec', 'view:template');
    `);
    await execute(`
      const field = document.querySelector('[aria-label="选择 UI 要素"]');
      [...field.querySelectorAll('label')].find(label => label.textContent === '侧边菜单').querySelector('input').click(); await wait(30);
      [...field.querySelectorAll('label')].find(label => label.textContent === '内容卡片').querySelector('input').click(); await wait(30);
      [...document.querySelectorAll('.interface-device button')].find(button => button.textContent === '手机屏幕').click(); await wait(30);
      const size = document.querySelector('select[aria-label="屏幕尺寸"]');
      check(size.value === '390x844', 'Mobile sets a mobile dimension preset');
      size.value = '430x932'; size.dispatchEvent(new Event('change', { bubbles: true })); await wait(30);
      const width = document.querySelector('input[aria-label="屏幕宽度"]'); type(width, '412'); await wait(30); width.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); await wait(30);
      check(document.querySelector('input[aria-label="屏幕宽度"]').value === '412', 'Custom dimensions are editable');
      check(document.querySelector('.interface-spec-summary').textContent.includes('412'), 'Custom dimensions reach the shared specification');
      type(document.querySelector('input[aria-label="UI 项目名称"]'), 'Orbit');
      type(document.querySelector('textarea[aria-label="UI 目的"]'), 'Find quests and join a party.');
      type(document.querySelector('textarea[aria-label="UI 风格补充"]'), 'Soft neon');
      const count = document.querySelector('select[aria-label="首页方案数量"]'); count.value = '2'; count.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(50);
      document.querySelector('[data-move-card="interface-elements"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await wait(50);
      check(document.querySelector('[data-canvas-card="interface-elements"]').style.left === '16px', 'Template headers retain movement');
      checkTemplateConnections();
      mode('game'); await wait(150);
      check(document.querySelector('[data-empty-model]') && document.querySelector('[aria-label="Design presets"]'), 'An empty game project offers its presets before a model exists');
      document.querySelector('[aria-label="切换创作画布"]').click(); await wait(200);
      check(document.querySelector('[data-empty-canvas]') && !document.querySelector('.model-view-layout, [data-canvas-card]'), 'No empty model or fake command card before a model is loaded');
      document.querySelector('[aria-label="切换创作画布"]').click(); await wait(100);
      mode(''); await wait(100);
      check(!document.querySelector('[aria-label="Design presets"]') && document.querySelector('[data-active-method]'), 'General modeling can be restored without losing the current conversation');
      mode('interface'); await wait(350);
      check(document.querySelector('textarea[aria-label="UI 目的"]').value === 'Find quests and join a party.', 'Switching modes preserves manual purpose');
      check(document.querySelector('[data-canvas-card="interface-elements"]').style.left === '16px', 'Vertical layout remains independently movable');
      checkTemplateConnections();
      const bytes = Uint8Array.from(atob(${JSON.stringify(fixtureImage.split(',')[1])}), char => char.charCodeAt(0));
      const transfer = new DataTransfer(); transfer.items.add(new File([bytes], 'style.png', { type: 'image/png' })); transfer.items.add(new File([bytes], 'second-style.png', { type: 'image/png' }));
      const input = document.querySelector('[data-testid="interface-style-input"]'); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(300); check(document.querySelectorAll('.interface-style-images img').length === 2, 'Multiple style images appear in the style field');
      document.querySelector('button[aria-label="移除风格参考 second-style.png"]').click(); await wait(50);
      check(document.querySelectorAll('.interface-style-images img').length === 1, 'Style references can be removed');
      document.querySelector('.interface-generate').click();
      for(let i=0;i<100 && !document.querySelector('.interface-spec-footer output')?.textContent.includes('生成完成');i++) await wait(50);
      check(document.querySelector('.interface-spec-footer output')?.textContent.includes('2/2'), 'Home alternatives finish as separate jobs');
      check(document.querySelectorAll('.canvas-image-original').length === 2, 'Two home alternatives render as separate image cards');
    `);
    await execute(`await chooseMenu('view', 'view:results');`);
    await wheelOver('.canvas-image-node');
    await execute(`await chooseMenu('spec', 'view:template');`);
    const homeRequests = requests.filter(request => request.model === 'test-image');
    if (homeRequests.length !== 2 || homeRequests[0].prompt === homeRequests[1].prompt) throw new Error('Home alternatives require distinct page prompts');
    for (const request of homeRequests) {
      for (const token of ['Sidebar', '412 × 932', 'Find quests and join a party.', 'Soft neon', 'Shared design system']) if (!request.prompt.includes(token)) throw new Error('Missing prompt field: ' + token);
      const elements = request.prompt.split('UI elements (selected):')[1].split('\n')[0];
      if (elements.includes('Cards') || elements.includes('Charts')) throw new Error('Unchecked elements reached the prompt');
      if (/Default working units|Geometry preference|Symmetry:/.test(request.prompt)) throw new Error('3D presets leaked into the prompt');
    }
    if (!requests.some(request => request.model === 'test-vision' && request.messages[1].content.some(part => part.type === 'image_url'))) throw new Error('Style images must reach visual understanding');
    await execute(`
      [...document.querySelectorAll('.interface-mode-list button')].find(button => button.textContent === '全部重要画面').click(); await wait(50);
      check(document.querySelector('.interface-generate').textContent.includes('4'), 'Key-screen mode shows the real output count');
      document.querySelector('.interface-generate').click();
      for(let i=0;i<100 && document.querySelector('.interface-spec-footer output')?.textContent !== '生成完成 · 4/4';i++) await wait(50);
      check(document.querySelectorAll('.canvas-image-original').length === 6, 'Home, login, game opening and main UI each have their own result');
      [...document.querySelectorAll('.interface-mode-list button')].find(button => button.textContent === '指定页面').click(); await wait(30);
      const screen = document.querySelector('select[aria-label="指定 UI 页面"]'); screen.value = 'login'; screen.dispatchEvent(new Event('change', { bubbles: true })); await wait(30);
      document.querySelector('.interface-generate').click();
      for(let i=0;i<100 && !document.querySelector('.interface-spec-footer output')?.textContent.includes('1/1');i++) await wait(50);
      check(document.querySelectorAll('.canvas-image-original').length === 7, 'Single-page mode adds exactly one result');
      const chat = document.querySelector('[aria-label="Adify对话侧栏"] textarea'); type(chat, 'Review this interface'); await wait(50);
      [...document.querySelectorAll('aside button')].find(button => button.textContent.trim() === '发送界面需求').click();
      for(let i=0;i<50 && !document.querySelector('[aria-label="Adify对话侧栏"]').textContent.includes('UI RESPONSE');i++) await wait(50);
      check(document.querySelector('[aria-label="Adify对话侧栏"]').textContent.includes('UI RESPONSE'), 'Chat uses the updated UI specification');
      type(document.querySelector('textarea[aria-label="UI 风格补充"]'), '[fail]'); await wait(50); document.querySelector('.interface-generate').click(); await wait(300);
      check(document.querySelector('.interface-batch-error')?.textContent.includes('0/1'), 'Batch failure reports an incomplete result');
      check(document.querySelector('.canvas-content-error')?.textContent.includes('503'), 'The failed card exposes its error');
      [...document.querySelectorAll('.interface-mode-list button')].find(button => button.textContent === '首页多方案').click(); await wait(30);
      type(document.querySelector('textarea[aria-label="UI 风格补充"]'), '[slow]'); await wait(50); document.querySelector('.interface-generate').click(); await wait(150);
      check(document.querySelector('textarea[aria-label="UI 目的"]').matches(':disabled'), 'Specifications are locked during the batch');
      await openCreativeMenu(); document.querySelector('[data-menu-category="generate"]').click(); await wait(30);
      check(document.querySelector('[data-menu-action="task:components"]').disabled, 'Creation actions are disabled while a batch runs');
      document.querySelector('.canvas-radial-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(30);
      document.querySelector('.interface-generate').click(); await wait(200);
      check(document.querySelector('.interface-spec-footer output')?.textContent.includes('已停止'), 'Stopping cancels the active request and queue');
      check(document.querySelectorAll('.canvas-image-original').length === 7, 'Stopping preserves all completed images');
      type(document.querySelector('textarea[aria-label="UI 风格补充"]'), 'Soft neon'); await wait(300);
    `);
    const imageRequests = requests.filter(request => request.model === 'test-image');
    if (imageRequests.length !== 9) throw new Error('Cancelled batch started a queued image request: ' + imageRequests.length);
    if (!imageRequests[2].prompt.includes('(home)') || !imageRequests[3].prompt.includes('(login)') || !imageRequests[4].prompt.includes('(game-start)') || !imageRequests[5].prompt.includes('(main-ui)')) throw new Error('Key-screen generation did not create separate page-specific requests');
    await execute(`
      const runTask = async type => {
        const card = document.querySelector('[data-ui-task="' + type + '"]');
        card.querySelector('.interface-task-run').click();
        for (let i = 0; i < 100 && !card.querySelector('output')?.textContent.includes('已生成新卡片'); i++) await wait(50);
        check(card.querySelector('output')?.textContent.includes('已生成新卡片'), 'Creative task completes: ' + type);
      };
      await chooseMenu('view', 'view:generate');
      const components = document.querySelector('[data-ui-task="components"]');
      type(components.querySelector('textarea'), 'Generate a scroll component kit with four button states. [component-test]'); await wait(30);
      await runTask('components');
      await runTask('background');
      await runTask('copy');
      check(document.querySelectorAll('.canvas-image-original').length === 9, 'Component kit and background each save a new result');
      check(document.querySelectorAll('[data-ui-task]').length === 12, 'Creative cards remain reusable after generation');
      const original = document.querySelector('.canvas-image-original');
      const originalId = original.closest('[data-content-id]').dataset.contentId;
      const originalSrc = original.src;
      const layout = document.querySelector('[data-ui-task="layout"]');
      check(layout.querySelector('.interface-task-run').disabled, 'Existing images still require an explicit choice');
      const select = layout.querySelector('select'); select.value = originalId; select.dispatchEvent(new Event('change', { bubbles: true })); await wait(30);
      type(layout.querySelector('textarea'), 'Move the quest panel to the right; preserve the scene. [revision-test]'); await wait(30);
      await runTask('layout');
      check(document.querySelectorAll('.canvas-image-original').length === 10, 'Revision creates a separate result');
      check(document.querySelector('[data-content-id="' + originalId + '"] .canvas-image-original').src === originalSrc, 'Original remains intact');
      const review = document.querySelector('[data-ui-task="review"]');
      const reviewSource = review.querySelector('select'); reviewSource.value = originalId; reviewSource.dispatchEvent(new Event('change', { bubbles: true })); await wait(30);
      await runTask('review');
      check(document.querySelectorAll('.canvas-generated-text').length >= 2, 'Copy and review create independent text outputs');
      document.querySelector('[data-ui-task="icons"] button[aria-label="删除创作卡"]').click(); await wait(30);
      await chooseMenu('modify', 'task:detail', original);
      check(document.querySelectorAll('[data-ui-task="detail"]').length === 2, 'Creative card library supports adding another task');
      check([...document.querySelectorAll('[data-ui-task="detail"]')].at(-1).querySelector('select').value === originalId, 'Middle-clicking an image connects it as the new revision original');
      [...document.querySelectorAll('[data-ui-task="detail"]')].at(-1).querySelector('button[aria-label="删除创作卡"]').click(); await wait(300);
      await chooseMenu('view', 'view:generate');
    `);
    await capture('interface-generation-cards.png');
    const revision = canvasInputs.find(input => input.prompt.includes('[revision-test]'));
    if (!revision || revision.references.filter(reference => reference.intent === 'all').length !== 1 || revision.references.filter(reference => reference.intent === 'material').length !== 1 || !revision.sourceText.includes('412 × 932') || !revision.sourceText.includes('Soft neon')) throw new Error('Revision must inherit the current suite, its style reference and the explicitly selected original');
    const component = canvasInputs.find(input => input.prompt.includes('[component-test]'));
    if (!component?.prompt.includes('not a complete screen') || !component.sourceText.includes('Find quests and join a party.')) throw new Error('Component tasks must retain suite context with their own composition');
    await execute(`
      await chooseMenu('view', 'view:modify');
    `);
    await capture('interface-revision-cards.png');
    await execute(`await chooseMenu('view', 'view:results'); await wait(250);`);
    await execute(`
      const h = document.querySelector('.workflow-canvas').getBoundingClientRect();
      const seed = [...document.querySelectorAll('.canvas-image-node')].find(node => {
        const r = node.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        return cx > h.left + 140 && cx < h.right - 140 && cy > h.top + 130 && cy < h.bottom - 130;
      });
      check(seed, 'A result image sits near the canvas center for zooming');
      const r = seed.getBoundingClientRect();
      window.__zoomAnchor = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      for (let i = 0; i < 3; i++) {
        document.querySelector('.workflow-canvas').dispatchEvent(new WheelEvent('wheel', { deltaY: -80, clientX: window.__zoomAnchor.x, clientY: window.__zoomAnchor.y, bubbles: true, cancelable: true }));
        await wait(60);
      }
      await wait(150);
    `);
    await execute(`
      let target = null;
      for (const node of document.querySelectorAll('.canvas-image-node')) {
        const r = node.getBoundingClientRect(), h = document.querySelector('.workflow-canvas').getBoundingClientRect();
        if (r.width < 120 || r.left < h.left + 30 || r.right > h.right - 30 || r.top < h.top + 60 || r.bottom > h.bottom - 60) continue;
        const center = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
        const hit = document.elementFromPoint(center.x, center.y);
        if (hit && (hit === node || node.contains(hit))) { target = center; break; }
      }
      check(target, 'A visible result image is available for the port test ' + JSON.stringify({ zoom: document.querySelector('.canvas-zoom span')?.textContent, nodes: [...document.querySelectorAll('.canvas-image-node')].map(node => { const r = node.getBoundingClientRect(); return { id: node.dataset.contentId, left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; }), host: (() => { const r = document.querySelector('.workflow-canvas').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })() }));
      window.__portImageCenter = target;
    `);
    const zoomPoint = await execute('return window.__portImageCenter;');
    window.webContents.sendInputEvent({ type: 'mouseMove', ...zoomPoint });
    await execute(`
      await wait(250);
      const node = document.elementFromPoint(window.__portImageCenter.x, window.__portImageCenter.y)?.closest('.canvas-image-node');
      window.__portImageId = node?.closest('[data-content-id]')?.dataset.contentId;
      const port = window.__portImageId ? document.querySelector('[data-canvas-port="' + window.__portImageId + '"]') : null;
      check(port && getComputedStyle(port).opacity === '1', 'Interface image reveals its port on hover');
      window.__portSelector = port;
    `);
    const start = await execute(`const r = window.__portSelector.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };`);
    window.webContents.sendInputEvent({ type: 'mouseMove', ...start });
    window.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...start });
    window.webContents.sendInputEvent({ type: 'mouseMove', x: start.x + 140, y: start.y + 60 });
    await execute('await wait(40); check(document.querySelector(".canvas-wire"), "Interface port drag draws a wire");');
    window.webContents.sendInputEvent({ type: 'mouseMove', x: start.x + 240, y: start.y + 90 });
    window.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x: start.x + 240, y: start.y + 90 });
    await execute(`
      await wait(80);
      const menu = document.querySelector('.canvas-wire-menu');
      check(menu, 'Interface port release opens the menu');
      const labels = [...menu.querySelectorAll('button')].map(button => button.textContent.trim());
      check(labels.length === 2, 'Interface menu hides model generation: ' + JSON.stringify(labels));
      check(!labels.some(text => /生成模型|Generate model/.test(text)), 'Interface port menu has no model option');
      check(labels.some(text => /生成文字|Generate text/.test(text)) && labels.some(text => /生成图片|Generate image/.test(text)), 'Interface port menu keeps text and image options');
    `);
    await capture('interface-port-menu.png');
    await execute(`
      const before = new Set([...document.querySelectorAll('[data-content-id]')].map(card => card.dataset.contentId));
      const button = [...document.querySelectorAll('.canvas-wire-menu button')].find(item => /生成文字|Generate text/.test(item.textContent));
      button.click(); await wait(150);
      check(!document.querySelector('.canvas-wire-menu'), 'Choosing text closes the port menu');
      const added = [...document.querySelectorAll('[data-content-id]')].filter(card => !before.has(card.dataset.contentId));
      check(added.length === 1, 'Port menu adds exactly one card');
      const card = added[0];
      check(!card.querySelector('.canvas-model-target'), 'Interface draft is a plain text card');
      check([...document.querySelectorAll('.canvas-endpoint')].some(endpoint => endpoint.dataset.connectionId === JSON.stringify([window.__portImageId, card.dataset.contentId])), 'Interface draft connects to the source image');
      const sourceLabel = [...card.querySelectorAll('button')].find(item => /使用已选参考|Use selection/.test(item.textContent))?.textContent || '';
      const sourceCount = sourceLabel.match(/[0-9]+$/)?.[0];
      check(sourceCount === '2', 'Interface draft also inherits the suite specification ' + JSON.stringify({ sourceLabel, imageId: window.__portImageId, buttons: [...card.querySelectorAll('button')].map(button => button.textContent.trim()) }));
      card.querySelector('button[aria-label="删除内容卡片"]').click(); await wait(100);
      check(!document.querySelector('[data-content-id="' + card.dataset.contentId + '"]'), 'Draft can be deleted');
    `);
    if (modelingRequests) throw new Error('Interface mode submitted geometry');
    await window.loadFile(path.join(root, 'dist-electron/renderer/index.html'));
    await execute(`
      await wait(700);
      check(document.querySelector('select[aria-label="Design mode"]').value === 'interface', 'Mode persists on reload');
      check(document.querySelector('textarea[aria-label="UI 目的"]').value === 'Find quests and join a party.', 'Manual purpose persists');
      check(document.querySelectorAll('.interface-style-images img').length === 1, 'Style references persist');
      check(document.querySelector('input[aria-label="屏幕宽度"]').value === '412', 'Custom dimensions persist');
      check(document.querySelectorAll('.canvas-image-original').length === 10, 'Generated screens and creative results persist');
      check(document.querySelectorAll('[data-ui-task]').length === 11 && !document.querySelector('[data-ui-task="icons"]'), 'Deleted creative cards stay deleted after reload');
      check(document.querySelector('[data-ui-task="components"] textarea').value.includes('[component-test]'), 'Creative instructions persist');
      check(document.querySelector('[data-ui-task="layout"] select').value, 'Revision original selection persists');
      const db = await new Promise(resolve => { const request = indexedDB.open('adify-canvas', 1); request.onsuccess = () => resolve(request.result); });
      const documents = await new Promise(resolve => { const request = db.transaction('documents').objectStore('documents').getAll(); request.onsuccess = () => resolve(request.result); });
      const starters = documents.flat().filter(card => card.id.startsWith('interface-task-'));
      check(starters.length === 12 && starters.every(card => card.prompt === 'Saved starter instruction: ' + card.interfaceTask), 'Hidden starter instructions remain saved after editing and reload');
      db.close();
      await chooseMenu('spec', 'view:template');
      document.querySelector('button[aria-label="打开设置"]').click(); await wait(50);
      [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '白色').click();
      [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '英文').click(); await wait(100);
      document.querySelector('button[aria-label="Open settings"]').click(); await wait(100);
      check(document.querySelector('textarea[aria-label="UI purpose"]'), 'English labels work');
      document.querySelector('button[aria-label="Delete specification card · UI style"]').click(); await wait(100);
      check(!document.querySelector('[data-canvas-card="interface-style"]') && document.querySelector('.interface-spec'), 'A single specification card can be deleted');
      document.querySelector('button[aria-label="Delete UI suite specifications"]').click(); await wait(100);
      check(!document.querySelector('.interface-spec') && !document.querySelector('[data-canvas-card="interface-elements"]'), 'The whole suite deletes together');
      await openCreativeMenu(); document.querySelector('[data-menu-category="spec"]').click(); await wait(50);
      check(!document.querySelector('[data-menu-action="add:template"]').disabled, 'Re-add entry unlocks when the suite is gone');
      document.querySelector('[data-menu-action="add:template"]').click(); await wait(200);
      check(document.querySelector('.interface-spec') && ['elements', 'layout', 'purpose', 'style'].every(key => document.querySelector('[data-canvas-card="interface-' + key + '"]')), 'Suite can be re-added with all four specification cards');
      document.querySelector('button[aria-label="Delete specification card · UI layout"]').click(); await wait(400);
      check(!document.querySelector('[data-canvas-card="interface-layout"]'), 'Re-added specification cards remain individually deletable');
    `);
    await window.loadFile(path.join(root, 'dist-electron/renderer/index.html'));
    await execute(`
      await wait(700);
      check(document.querySelector('select[aria-label="Design mode"]').value === 'interface', 'Mode persists after specification deletion');
      check(document.querySelector('.interface-spec') && !document.querySelector('[data-canvas-card="interface-layout"]'), 'Deleted specification card stays deleted after reload');
      document.querySelector('button[aria-label="打开设置"]').click(); await wait(50);
      [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '英文').click(); await wait(100);
      document.querySelector('button[aria-label="Open settings"]').click(); await wait(100);
    `);
    await capture('interface-light.png');
    await execute(`await openCreativeMenu(); document.querySelector('[data-menu-category="modify"]').click(); await wait(50); check(document.querySelector('.canvas-radial-list-heading').textContent.includes('Modify'), 'Radial menu is localized');`);
    await capture('interface-radial-light.png');
    if (errors.length) throw new Error(errors.join('\n'));
    const report = { ok: true, output, checks: ['suite specification on the right with four inputs vertically on the left', 'saved template positions and connection sides migrate together once', 'connections follow card movement and remain attached after reload', 'native wheel zooms over cards, images, focused fields, toolbars and radial actions', 'wheel preserves input values, nested scroll positions and cursor anchor', 'card placement stays at invocation point after zooming an open menu', 'saved starter cards hidden without losing instructions', 'hidden cards excluded from connections and fit bounds', 'new cards anchored at invocation point after zoom and pan', 'overlapping and corner placements preserve viewport', 'imported media keeps menu position', 'native middle mouse opens category ring without panning', 'category selection opens a concrete action list', 'all twelve card types added through the menu', 'middle-click image supplies revision original', 'keyboard categories, back, Escape and outside dismissal', 'menu remains inside screen corners', 'busy actions disabled', 'consolidated creation toolbar', 'four input cards connected to suite specifications', 'prefilled ink-scroll game example', 'component and background generation with shared suite', 'copy and visual review outputs', 'explicit original required for revision', 'revision creates a new result and preserves original', 'creative card library and persistent deletion', 'checkbox elements enter prompts', 'desktop/mobile presets and custom dimensions', 'style images → vision → generation', 'separate home alternatives', 'all key screens with page-specific prompts', 'single page generation', 'error and cancellation without queued requests', 'UI chat', 'mode switching and reload persistence', 'specification card deletion, suite deletion and menu re-add', 'English and light theme'] };
    await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    app.exit(0);
  } catch (error) {
    await capture('failure.png'); console.error(error, output); app.exit(1);
  }
  }).catch(error => { console.error(error); app.exit(1); });
}
