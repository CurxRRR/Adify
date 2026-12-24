import { writeFile } from 'node:fs/promises';
import path from 'node:path';

// Offline plan fixture exercises the real planner validation, job polling and UI.
export const spatialFixture = {
  title: 'Courtyard study', summary: 'Two-floor spatial UI fixture, dimensions in metres.',
  floors: [
    { id: 'f1', name: 'Ground', elevation: 0, height: 3, footprint: [{ x: 0, y: 0, width: 8, depth: 4 }, { x: 0, y: 4, width: 4, depth: 4 }] },
    { id: 'f2', name: 'Upper', elevation: 3, height: 3, footprint: [{ x: 0, y: 0, width: 4, depth: 8 }] },
  ],
  blocks: [
    { id: 'living', name: 'Living', function: 'living', floorId: 'f1', x: 0, y: 0, width: 4, depth: 8 },
    { id: 'kitchen', name: 'Kitchen', function: 'service', floorId: 'f1', x: 4, y: 0, width: 4, depth: 4 },
    { id: 'bedroom', name: 'Bedroom', function: 'sleeping', floorId: 'f2', x: 0, y: 0, width: 4, depth: 8 },
  ],
  relations: [
    { from: 'living', to: 'kitchen', kind: 'adjacent', label: 'Shared edge' },
    { from: 'living', to: 'bedroom', kind: 'vertical', label: 'Cross-floor relationship' },
  ],
  constraints: ['Keep the courtyard open'],
};

export async function verifySpatialCanvas(window, output) {
  const execute = script => window.webContents.executeJavaScript(`(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const check = (ok, message) => { if (!ok) throw new Error(message); };
    const card = document.querySelector('[data-canvas-card="spatial"]');
    ${script}
  })()`);
  await execute(`
    document.querySelector('[aria-label="Open settings"],[aria-label="打开设置"]').click(); await wait(50);
    [...document.querySelectorAll('button')].find(button => ['Light', '白色'].includes(button.textContent.trim())).click();
    [...document.querySelectorAll('button')].find(button => ['English', '英文'].includes(button.textContent.trim())).click(); await wait(50);
    document.querySelector('[aria-label="Open settings"]').click(); await wait(100);
  `);
  await execute(`
    check(card && document.querySelectorAll('[data-spatial-presentation]').length === 1 && card.querySelector('[data-spatial-presentation="card"]'), 'Spatial diagram is one canvas card, without the docked panel');
    card.querySelector('.canvas-card-move-surface').click(); await wait(50);
    check(card.textContent.includes('Courtyard study'), 'Validated plan reaches the spatial card via job polling');
    const floor = card.querySelector('select');
    check(floor.options.length === 2 && card.querySelectorAll('svg g[role="button"]').length === 2, 'Floor selector and functional blocks are retained');
    card.querySelector('svg g[role="button"]').dispatchEvent(new MouseEvent('click', { bubbles: true })); await wait(50);
    check(card.querySelector('svg g[aria-pressed="true"]') && card.textContent.includes('Cross-floor relationship'), 'Block selection shows its relationships');
    floor.value = 'f2'; floor.dispatchEvent(new Event('change', { bubbles: true })); await wait(50);
    check(card.querySelectorAll('svg g[role="button"]').length === 1 && card.querySelector('svg g[role="button"]').getAttribute('aria-label').includes('Bedroom'), 'Changing floor changes the functional plan');
    floor.value = 'f1'; floor.dispatchEvent(new Event('change', { bubbles: true })); await wait(50);
    const toggle = card.querySelector('input[type="checkbox"]');
    check(toggle.checked && !toggle.disabled, 'Generation constraints are available in the card');
    toggle.click(); await wait(50); check(!toggle.checked, 'Constraints can be disabled');
    toggle.click(); await wait(50); check(toggle.checked, 'Constraints can be re-enabled');
    document.querySelector('[aria-label="Fit canvas"]').click(); await wait(100);
  `);
  const before = await execute(`const r = card.querySelector('[data-move-card="spatial"]').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), left: card.style.left, top: card.style.top };`);
  window.webContents.sendInputEvent({ type: 'mouseMove', x: before.x, y: before.y });
  window.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, x: before.x, y: before.y });
  window.webContents.sendInputEvent({ type: 'mouseMove', x: before.x + 60, y: before.y + 20 });
  window.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x: before.x + 60, y: before.y + 20 });
  const saved = await execute(`
    await wait(100);
    check(card.style.left !== ${JSON.stringify(before.left)} && card.style.top !== ${JSON.stringify(before.top)}, 'Spatial card moves by dragging its caption');
    const width = parseFloat(card.style.width), height = parseFloat(card.style.height), resize = card.querySelector('.canvas-spatial-resize');
    for (const key of ['ArrowRight', 'ArrowDown']) { resize.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); await wait(30); }
    check(parseFloat(card.style.width) === width + 16 && parseFloat(card.style.height) === height + 16, 'Spatial card resizes in both dimensions');
    const endpoint = [...document.querySelectorAll('.canvas-endpoint')].find(el => JSON.parse(el.dataset.connectionId)[0] === 'spatial' && el.dataset.endpoint === 'source');
    check(endpoint && endpoint.dataset.anchorSide === 'left', 'Spatial card is connected to the model');
    endpoint.click(); await wait(50);
    const edge = document.querySelector('[aria-label="Connection edge"]');
    edge.value = 'top'; edge.dispatchEvent(new Event('change', { bubbles: true })); await wait(50);
    check(endpoint.dataset.anchorSide === 'top', 'Spatial connection supports changing edge');
    document.querySelector('[aria-label="Close connection settings"]').click();
    document.querySelector('[aria-label="Fit canvas"]').click(); await wait(250);
    return { left: card.style.left, top: card.style.top, width: card.style.width, height: card.style.height };
  `);
  await writeFile(path.join(output, 'spatial-card-light.png'), (await window.webContents.capturePage()).toPNG());
  await execute(`
    document.querySelector('[aria-label="Toggle creation canvas"]').click(); await wait(100);
    check(!document.querySelector('[data-canvas-card="spatial"]') && !document.querySelector('[data-spatial-presentation="panel"]'), 'Viewport does not show a docked spatial panel');
    const view = [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Spatial diagram');
    check(view, 'Completed spatial results expose an explicit View action');
    view.click(); await wait(100);
    const dialog = document.querySelector('[aria-label="Geometry and functional blocks"]');
    check(dialog && dialog.querySelector('[data-spatial-presentation="card"]'), 'View opens the spatial result on demand');
    document.querySelector('[aria-label="Close spatial relationships"]').click(); await wait(50);
    document.querySelector('[aria-label="Toggle creation canvas"]').click(); await wait(150);
    const restored = document.querySelector('[data-canvas-card="spatial"]');
    check(JSON.stringify({ left: restored.style.left, top: restored.style.top, width: restored.style.width, height: restored.style.height }) === ${JSON.stringify(JSON.stringify(saved))}, 'Spatial position and size survive unmount/remount');
    check([...document.querySelectorAll('.canvas-endpoint')].some(el => JSON.parse(el.dataset.connectionId)[0] === 'spatial' && el.dataset.endpoint === 'source' && el.dataset.anchorSide === 'top'), 'Spatial connection edge survives remount');
  `);
  return ['validated spatial plan appears as a movable, resizable canvas card', 'functional block selection and floor switching', 'spatial constraints toggle and model connection', 'spatial layout persists and viewport opens it only on demand'];
}
