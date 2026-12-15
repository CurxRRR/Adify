import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function verifyCanvasPorts(window, output) {
  const execute = script => window.webContents.executeJavaScript(`(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const check = (ok, message) => { if (!ok) throw new Error(message); };
    const host = document.querySelector('[data-testid="workflow-canvas"]');
    const blank = (dx = 0, dy = 0) => {
      const r = host.getBoundingClientRect();
      for (let y = r.bottom - 90; y > r.top + 160; y -= 35) for (let x = r.left + 35; x < r.right - 35; x += 35) {
        if (x + dx < r.left + 20 || x + dx > r.right - 20 || y + dy < r.top + 110 || y + dy > r.bottom - 55) continue;
        if (document.elementFromPoint(x, y) === host) return { x: Math.round(x), y: Math.round(y) };
      }
      throw new Error('No blank canvas area for pointer test');
    };
    ${script}
  })()`);
  const pointer = async (from, dx = 0, dy = 0) => {
    window.webContents.sendInputEvent({ type: 'mouseMove', ...from });
    window.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...from });
    if (dx || dy) window.webContents.sendInputEvent({ type: 'mouseMove', x: from.x + dx, y: from.y + dy });
    window.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x: from.x + dx, y: from.y + dy });
    await execute('await wait(80);');
  };
  const exit = async () => { await pointer(await execute('return blank();')); };
  const focus = async selector => {
    for (let i = 0; i < 30; i++) {
      const pan = await execute(`
        const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(), h = host.getBoundingClientRect();
        const dx = Math.round(Math.max(-200, Math.min(200, h.left + h.width / 2 - (r.left + r.width / 2))));
        const dy = Math.round(Math.max(-160, Math.min(160, h.top + 180 + Math.min(r.height / 2, 180) - (r.top + r.height / 2))));
        return Math.abs(dx) < 4 && Math.abs(dy) < 4 ? null : { start: blank(dx, dy), dx, dy };
      `);
      if (!pan) return;
      await pointer(pan.start, pan.dx, pan.dy);
    }
    throw new Error('Could not bring card into view: ' + selector);
  };
  const point = selector => execute(`const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };`);
  const imageSelector = '[data-canvas-card="image"]';
  const menuLabels = () => execute(`return [...document.querySelectorAll('.canvas-wire-menu button')].map(button => button.textContent.trim());`);

  await execute(`check(document.querySelector(${JSON.stringify(imageSelector)})?.dataset.contentId, 'An image card exists for the port test'); window.__portImageId = document.querySelector(${JSON.stringify(imageSelector)}).dataset.contentId;`);
  const portSelector = `[data-canvas-port="${await execute('return window.__portImageId;')}"]`;
  await exit();
  await execute(`check(getComputedStyle(document.querySelector(${JSON.stringify(portSelector)})).opacity === '0', 'Port is hidden while the pointer is away');`);
  await focus(imageSelector);
  const hover = await point(imageSelector);
  window.webContents.sendInputEvent({ type: 'mouseMove', ...hover });
  await execute('await wait(250);');
  await execute(`check(getComputedStyle(document.querySelector(${JSON.stringify(portSelector)})).opacity === '1', 'Hovering the image reveals its left port');`);

  // A plain click on the port still opens the menu, without adding any card.
  const portPoint = await point(portSelector);
  await pointer(portPoint);
  await execute(`
    await wait(60);
    check(document.querySelector('.canvas-wire-menu'), 'Clicking the port opens the generation menu');
    const before = document.querySelectorAll('[data-content-id]').length;
    window.__portCountBefore = before;
  `);
  const labels = await menuLabels();
  if (labels.length !== 3 || !labels.some(text => /生成文字|Generate text/.test(text)) || !labels.some(text => /生成图片|Generate image/.test(text)) || !labels.some(text => /生成模型|Generate model/.test(text))) throw new Error('Port menu must offer text, image and model generation: ' + JSON.stringify(labels));
  await exit();
  await execute(`
    await wait(60);
    check(!document.querySelector('.canvas-wire-menu'), 'Clicking the background dismisses the port menu');
    check(document.querySelectorAll('[data-content-id]').length === window.__portCountBefore, 'Dismissing without choosing adds no card');
  `);

  // Dragging the port draws a wire; releasing opens the menu at the pointer.
  await focus(imageSelector);
  window.webContents.sendInputEvent({ type: 'mouseMove', ...(await point(imageSelector)) });
  await execute('await wait(250);');
  const start = await point(portSelector);
  window.webContents.sendInputEvent({ type: 'mouseMove', ...start });
  window.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...start });
  window.webContents.sendInputEvent({ type: 'mouseMove', x: start.x + 130, y: start.y + 45 });
  await execute('await wait(50);');
  await execute(`
    const wire = document.querySelector('.canvas-wire path');
    check(wire, 'Dragging the port draws a wire');
    check(wire.closest('.canvas-world'), 'Wire renders inside the canvas world');
  `);
  const end = { x: start.x + 230, y: start.y + 85 };
  window.webContents.sendInputEvent({ type: 'mouseMove', ...end });
  window.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...end });
  await execute(`
    await wait(80);
    check(!document.querySelector('.canvas-wire'), 'Releasing clears the wire');
    check(document.querySelector('.canvas-wire-menu'), 'Releasing opens the menu at the pointer');
    check(document.querySelector('[data-canvas-card="image"]').dataset.cardMode === 'move', 'Port dragging does not enter card editing');
  `);
  await writeFile(path.join(output, 'canvas-port-menu.png'), (await window.webContents.capturePage()).toPNG());
  const modelButton = await execute(`const button = [...document.querySelectorAll('.canvas-wire-menu button')].find(item => /生成模型|Generate model/.test(item.textContent)); const r = button.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };`);
  await pointer(modelButton);
  await execute(`
    await wait(150);
    check(!document.querySelector('.canvas-wire-menu'), 'Choosing an option closes the menu');
    const card = [...document.querySelectorAll('[data-canvas-card="text"]')].find(item => item.querySelector('.canvas-model-target'));
    check(card, 'Choosing model generation creates a model card');
    const imageId = document.querySelector(${JSON.stringify(imageSelector)}).dataset.contentId;
    const modelId = card.dataset.contentId;
    check([...document.querySelectorAll('.canvas-endpoint')].some(endpoint => endpoint.dataset.connectionId === JSON.stringify([imageId, modelId])), 'Model card connects to the source image');
    const bounds = card.getBoundingClientRect();
    check(Math.abs(bounds.left - ${end.x}) < 2 && Math.abs(bounds.top - ${end.y}) < 2, 'Model card starts at the release point');
    window.__portModelCardId = modelId;
  `);

  // Run the model card through the real jobs pipeline.
  await execute(`
    const card = [...document.querySelectorAll('[data-canvas-card="text"]')].find(item => item.dataset.contentId === window.__portModelCardId);
    card.querySelector('.canvas-card-move-surface').click(); await wait(40);
    check(card.querySelector('.canvas-model-target')?.value === 'brep', 'BRep is the default modeling target');
    check(/模型生成|Model generation/.test(card.querySelector('.canvas-card-header span')?.textContent || ''), 'Model card carries its own title');
    const input = card.querySelector('textarea');
    input.value = '基于参考图创建一个圆角外壳'; input._valueTracker?.setValue(''); input.dispatchEvent(new Event('input', { bubbles: true })); await wait(50);
    card.querySelector('.canvas-run').click();
  `);
  let finished = false;
  for (let i = 0; i < 200; i++) {
    finished = await execute(`return Boolean([...document.querySelectorAll('[data-canvas-card="text"]')].find(item => item.dataset.contentId === window.__portModelCardId)?.querySelector('.canvas-generated-text'));`);
    if (finished) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  await execute(`
    const card = [...document.querySelectorAll('[data-canvas-card="text"]')].find(item => item.dataset.contentId === window.__portModelCardId);
    check(card.querySelector('.canvas-generated-text')?.textContent.trim().length > 0, 'Model card shows the pipeline result');
    check(!card.querySelector('[role="alert"]'), 'Model card reports no error');
    check(/(模型管线|Model pipeline|[.](adbrep|brep|3dm|blend))/.test(card.querySelector('.canvas-card-footer')?.textContent || ''), 'Model card footer shows the modeling pipeline');
    check(document.querySelectorAll('[data-canvas-card="model"] [data-live-source="brep"][data-object-count="1"]').length === 5, 'Canvas model result reaches all five views');
  `);
  const executed = await execute(`return window.modelingDesktop.getJobs({}).then(result => result.jobs.filter(job => job.status === 'executed'));`);
  const canvasJob = executed.find(job => job.prompt === '基于参考图创建一个圆角外壳');
  if (!canvasJob || canvasJob.targets.join() !== 'brep' || !(canvasJob.referenceCount >= 1)) throw new Error('Canvas model job did not run through the BRep pipeline with references: ' + JSON.stringify(executed.map(job => ({ prompt: job.prompt, targets: job.targets, referenceCount: job.referenceCount, status: job.status }))));
  await writeFile(path.join(output, 'canvas-port-model.png'), (await window.webContents.capturePage()).toPNG());

  // The model card and its result survive a full reload.
  await execute('await wait(500);');
  await window.loadFile(path.join(root, 'dist-electron/renderer/index.html'));
  await execute(`
    await wait(700);
    document.querySelector('button[aria-label="切换生成方式"], button[aria-label="Switch generation method"]').click(); await wait(50);
    document.querySelector('button[aria-label="生成方式 BRep"], button[aria-label="Generation method BRep"]').click(); await wait(200);
    document.querySelector('button[aria-label="切换创作画布"], button[aria-label="Toggle creation canvas"]').click(); await wait(300);
    const card = [...document.querySelectorAll('[data-canvas-card="text"]')].find(item => item.querySelector('.canvas-model-target'));
    check(card, 'Model card survives reload');
    check(card.querySelector('.canvas-generated-text')?.textContent.trim().length > 0, 'Model result survives reload');
    check(card.querySelector('.canvas-model-target')?.value === 'brep', 'Model target survives reload');
    const imageId = document.querySelector(${JSON.stringify(imageSelector)}).dataset.contentId;
    check([...document.querySelectorAll('.canvas-endpoint')].some(endpoint => endpoint.dataset.connectionId === JSON.stringify([imageId, card.dataset.contentId])), 'Port connection survives reload');
  `);
  return ['hover reveals the image port', 'port click opens menu without adding cards', 'background click dismisses the menu', 'port drag draws a wire and releases into the menu', 'menu offers text, image and model generation', 'model generation creates a connected card at the release point', 'model card runs the real BRep pipeline with the image reference', 'model result reaches the five views and survives reload'];
}
