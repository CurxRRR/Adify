import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export async function verifyModelViews(window, output) {
  const execute = script => window.webContents.executeJavaScript(`(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const check = (ok, message) => { if (!ok) throw new Error(message); };
    const click = selector => { const button = document.querySelector(selector); check(button, 'Missing control: ' + selector); button.click(); };
    ${script}
  })()`);
  const settle = () => execute('await wait(350);');
  const capture = async name => { await settle(); await writeFile(path.join(output, name + '.png'), (await window.webContents.capturePage()).toPNG()); };
  const rect = selector => execute(`const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.floor(r.width), height: Math.floor(r.height) };`);
  const drag = async (selector, dx, dy, button = 'left', modifiers = []) => {
    const r = await rect(selector), x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2);
    window.webContents.sendInputEvent({ type: 'mouseMove', x, y });
    window.webContents.sendInputEvent({ type: 'mouseDown', button, modifiers, clickCount: 1, x, y });
    for (let i = 1; i <= 5; i++) {
      window.webContents.sendInputEvent({ type: 'mouseMove', button, modifiers, x: Math.round(x + dx * i / 5), y: Math.round(y + dy * i / 5) });
      await execute('await wait(25);');
    }
    window.webContents.sendInputEvent({ type: 'mouseUp', button, modifiers, clickCount: 1, x: x + dx, y: y + dy });
    await settle();
  };
  await execute(`
    click('[aria-label="Open settings"],[aria-label="打开设置"]'); await wait(50);
    [...document.querySelectorAll('button')].find(button => ['Light', '白色'].includes(button.textContent.trim())).click();
    [...document.querySelectorAll('button')].find(button => ['English', '英文'].includes(button.textContent.trim())).click(); await wait(50);
    click('[aria-label="Open settings"],[aria-label="打开设置"]'); await wait(100);
    click('[aria-label="Toggle creation canvas"],[aria-label="切换创作画布"]'); await wait(250);
    const free = document.querySelector('.model-free-pane').getBoundingClientRect();
    const multi = document.querySelector('.model-multi-pane').getBoundingClientRect();
    check(free.right < multi.left && Math.abs(free.width - multi.width) < 2, 'Free view on the left; multi-view on the right, initially balanced');
    const cells = [...document.querySelectorAll('.model-quad-cell')].map(el => el.getBoundingClientRect());
    check(cells.length === 4 && cells[0].top === cells[1].top && cells[2].top === cells[3].top && cells[0].left === cells[2].left && cells[1].left === cells[3].left && cells[0].bottom < cells[2].top, 'Multi-view is a two-by-two grid');
    check(document.querySelectorAll('[data-live-source="brep"][data-object-count="1"]').length === 5, 'All five views show the same real BRep object');
  `);
  await settle();
  const freeRect = await rect('[data-model-orbit] canvas');
  const fixedRect = await rect('.model-quad-grid');
  const orbitBefore = (await window.webContents.capturePage(freeRect)).toPNG();
  const fixedBefore = (await window.webContents.capturePage(fixedRect)).toPNG();
  await drag('[data-model-orbit] canvas', 70, 30);
  const orbitAfter = (await window.webContents.capturePage(freeRect)).toPNG();
  const fixedAfter = (await window.webContents.capturePage(fixedRect)).toPNG();
  if (orbitBefore.equals(orbitAfter) || !fixedBefore.equals(fixedAfter)) throw new Error('Orbit should change the free view while leaving all four fixed views unchanged');
  await drag('.model-view-divider', 80, 0);
  await execute(`
    check(Number(document.querySelector('.model-view-layout').dataset.viewRatio) > 55, 'Pointer drag changes pane proportions');
    const separator = document.querySelector('.model-view-divider');
    for (const key of ['Home', 'ArrowRight']) { separator.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); await wait(40); }
    check(separator.getAttribute('aria-valuenow') === '27', 'Separator supports keyboard and clamps its lower bound');
    separator.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); await wait(40);
    check(separator.getAttribute('aria-valuenow') === '75', 'Separator clamps its upper bound');
    separator.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await wait(100);
    check(separator.getAttribute('aria-valuenow') === '50', 'Double-click restores balanced panes');
    const direction = document.querySelector('[data-view-cell="1"] select');
    direction.value = 'bottom'; direction.dispatchEvent(new Event('change', { bubbles: true })); await wait(100);
    check(document.querySelector('[data-view-cell="1"][data-view-direction="bottom"] [data-camera-view="bottom"]'), 'Each grid view can change direction independently');
    check(document.querySelector('[data-model-orbit] [data-camera-view="perspective"]'), 'Free view stays independent of fixed directions');
  `);
  await execute(`check(document.querySelector('.theme-light') && document.querySelector('[aria-label="Collapse free view"]'), 'Split layout supports the light theme and English controls');`);
  await capture('model-views-light');
  await execute(`
    click('[aria-label="Open settings"],[aria-label="打开设置"]'); await wait(50);
    [...document.querySelectorAll('button')].find(button => ['Dark', '黑色'].includes(button.textContent.trim())).click(); await wait(50);
    click('[aria-label="Open settings"],[aria-label="打开设置"]'); await wait(100);
  `);
  await capture('model-views-dark');
  await execute(`
    click('[data-toggle-view="multi"]'); await wait(100);
    const layout = document.querySelector('.model-view-layout').getBoundingClientRect();
    const restore = document.querySelector('.restore-multi'), r = restore.getBoundingClientRect();
    check(!document.querySelector('.model-multi-pane') && document.querySelector('.model-free-pane').getBoundingClientRect().width === layout.width, 'Collapsing multi-view expands the free view');
    check(Math.abs(r.right - layout.right) < 1 && Math.abs(r.top - layout.top) < 1 && getComputedStyle(restore).backgroundColor !== 'rgba(0, 0, 0, 0)', 'Multi-view restores from a colored block at the top right');
  `);
  await capture('model-views-collapse-right');
  await execute(`
    click('[data-toggle-view="free"]'); await wait(100);
    const layout = document.querySelector('.model-view-layout').getBoundingClientRect();
    const restore = document.querySelector('.restore-free'), r = restore.getBoundingClientRect();
    check(!document.querySelector('.model-free-pane') && document.querySelector('.model-multi-pane').getBoundingClientRect().width === layout.width, 'Collapsing the remaining view swaps to the other pane, never hiding both');
    check(Math.abs(r.left - layout.left) < 1 && Math.abs(r.top - layout.top) < 1, 'Free view restores from a colored block at the top left');
  `);
  await capture('model-views-collapse-left');
  await execute(`
    click('[data-toggle-view="free"]'); await wait(100);
    click('[aria-label="Toggle creation canvas"],[aria-label="切换创作画布"]'); await wait(100);
    click('[aria-label="Fit canvas"],[aria-label="适应画布"]'); await wait(150);
    check(document.querySelector('[data-canvas-card="model"] .model-quad-grid'), 'Canvas model card shares the same split layout');
    document.querySelector('[data-canvas-card="model"] .canvas-card-move-surface').click(); await wait(100);
    check(document.querySelector('[data-canvas-card="model"]').dataset.cardMode === 'edit', 'Click enters model card editing');
  `);
  const originalSize = await rect('[data-canvas-card="model"]');
  // After a single activation, manipulate the inline camera without expanding.
  const inlineRect = await rect('[data-model-orbit] canvas');
  const inlineCrop = { x: inlineRect.x + 4, y: inlineRect.y + 25, width: inlineRect.width - 8, height: inlineRect.height - 60 };
  const inlineFixedRect = await rect('.model-quad-grid');
  const stableLayout = await execute(`const model = document.querySelector('[data-canvas-card="model"]'); return [model.style.left, model.style.top, document.querySelector('.canvas-world').style.transform];`);
  const cameraChanges = async (name, input) => {
    const before = (await window.webContents.capturePage(inlineCrop)).toPNG();
    const fixed = (await window.webContents.capturePage(inlineFixedRect)).toPNG();
    await input(); await settle();
    if (before.equals((await window.webContents.capturePage(inlineCrop)).toPNG())) throw new Error(name + ' must move the inline camera');
    if (!fixed.equals((await window.webContents.capturePage(inlineFixedRect)).toPNG())) throw new Error(name + ' must leave the four fixed cameras unchanged');
    await execute(`const model = document.querySelector('[data-canvas-card="model"]'); check(model && JSON.stringify([model.style.left, model.style.top, document.querySelector('.canvas-world').style.transform]) === ${JSON.stringify(JSON.stringify(stableLayout))}, 'Inline camera input must not move the card, pan/zoom the workspace or expand the viewport');`);
  };
  await cameraChanges('Direct orbit', () => drag('[data-model-orbit] canvas', 30, 15));
  await cameraChanges('Right drag pan', () => drag('[data-model-orbit] canvas', 12, 8, 'right'));
  await cameraChanges('Shift drag pan', () => drag('[data-model-orbit] canvas', -12, -8, 'left', ['shift']));
  await cameraChanges('Middle drag pan', () => drag('[data-model-orbit] canvas', 8, 4, 'middle'));
  await cameraChanges('Wheel zoom', async () => {
    window.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(inlineRect.x + inlineRect.width / 2), y: Math.round(inlineRect.y + inlineRect.height / 2), deltaY: -80, deltaX: 0 });
  });
  await drag('.canvas-model-resize', 45, 25);
  const resized = await rect('[data-canvas-card="model"]');
  if (resized.width < originalSize.width + 40 || resized.height < originalSize.height + 20) throw new Error('Canvas model card should resize in both dimensions at the current canvas zoom');
  await execute(`click('[aria-label="Fit canvas"],[aria-label="适应画布"]'); await wait(100);`);
  await drag('.model-view-divider', 25, 0);
  const expected = await execute(`
    const model = document.querySelector('[data-canvas-card="model"]');
    const link = [...document.querySelectorAll('.canvas-connections g')].find(group => { const [source, target] = JSON.parse(group.dataset.connectionId); return source.startsWith('command-') && target === 'model'; });
    const end = link.querySelector('circle:last-child');
    check(Math.abs(Number(end.getAttribute('cx')) - (parseFloat(model.style.left) + parseFloat(model.style.width) / 2)) < 1, 'Connection follows the resized model card center');
    const before = document.querySelector('.canvas-world').style.transform;
    document.querySelector('[data-model-orbit]').dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true })); await wait(100);
    check(document.querySelector('.canvas-world').style.transform === before, 'Wheel over free view does not zoom the canvas');
    click('[data-toggle-view="free"]'); await wait(250);
    return { ratio: document.querySelector('.model-view-layout').dataset.viewRatio, width: model.style.width, height: model.style.height };
  `);
  await window.loadFile(path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'dist-electron/renderer/index.html'));
  await execute(`
    await wait(700);
    click('[aria-label="Switch generation method"],[aria-label="切换生成方式"]'); await wait(50);
    click('[aria-label="Generation method BRep"],[aria-label="生成方式 BRep"]'); await wait(250);
    check(document.querySelector('.model-view-layout').dataset.collapsedView === 'free', 'Collapsed side survives reload and canvas-to-viewport switch');
    check(document.querySelector('.model-view-layout').dataset.viewRatio === ${JSON.stringify(expected.ratio)}, 'Split ratio survives reload');
    check(document.querySelector('[data-view-cell="1"] select').value === 'bottom', 'Grid directions survive reload');
    click('[aria-label="Toggle creation canvas"],[aria-label="切换创作画布"]'); await wait(200);
    const model = document.querySelector('[data-canvas-card="model"]');
    check(model.style.width === ${JSON.stringify(expected.width)} && model.style.height === ${JSON.stringify(expected.height)}, 'Card size survives reload');
    document.querySelector('[data-canvas-card="model"] .canvas-card-move-surface').click(); await wait(50);
    click('[data-toggle-view="free"]'); await wait(150);
    click('[aria-label="Fit canvas"],[aria-label="适应画布"]'); await wait(150);
  `);
  await capture('model-views-canvas');
  return ['free-view orbit leaves fixed views unchanged', '2×2 grid with individual directions', 'pointer and keyboard split resizing', 'colored left/right collapse blocks and always one visible pane', 'canvas model width/height resize and connection anchoring', 'inline orbit, right/middle/Shift pan and wheel zoom in editing mode without workspace movement', 'view proportions, collapse, directions and card size survive reload'];
}
