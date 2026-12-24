import { writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function verifyCanvasCardModes(window, output) {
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
  await execute(`
    if (!document.querySelector('[data-canvas-card="spatial"]')) {
      const settings = document.querySelector('[aria-label="打开设置"], [aria-label="Open settings"]');
      settings.click(); await wait(100);
      const toggle = document.querySelector('[aria-label="生成几何关系与功能块"], [aria-label="Generate geometry relationships and functional blocks"]');
      check(toggle?.hasAttribute('data-unchecked'), 'Spatial card stays absent until explicitly enabled');
      toggle.click(); await wait(100); settings.click(); await wait(100);
      check(document.querySelector('[data-canvas-card="spatial"]'), 'Explicit spatial choice adds the canvas card');
    }
  `);
  await exit();
  for (const kind of ['command', 'model', 'spatial', 'image', 'text', 'video']) {
    const selector = `[data-canvas-card="${kind}"]`;
    await focus(selector);
    const before = await execute(`
      const card = document.querySelector(${JSON.stringify(selector)});
      check(card.dataset.cardMode === 'move' && card.querySelector('.canvas-card-interior').inert, 'Card starts movable with inactive contents: ${kind}');
      return { left: parseFloat(card.style.left), top: parseFloat(card.style.top), transform: document.querySelector('.canvas-world').style.transform };
    `);
    await pointer(await point(selector), 18, 12);
    await execute(`
      const card = document.querySelector(${JSON.stringify(selector)});
      check(parseFloat(card.style.left) > ${before.left} && parseFloat(card.style.top) > ${before.top}, 'Dragging the body moves the whole ${kind} card');
      check(card.dataset.cardMode === 'move' && host.dataset.canvasMode === 'move', 'Dragging does not enter edit mode: ${kind}');
      check(document.querySelector('.canvas-world').style.transform === ${JSON.stringify(before.transform)}, 'Card drag does not pan the canvas: ${kind}');
      window.__cardPosition = [card.style.left, card.style.top];
    `);
    // A tiny pointer jitter remains a click, with no movement or accidental control action.
    await pointer(await point(selector), 1, 1);
    await execute(`
      const card = document.querySelector(${JSON.stringify(selector)});
      check(card.dataset.cardMode === 'edit' && !card.querySelector('.canvas-card-interior').inert && !card.querySelector('.canvas-card-move-surface'), 'Single click enters editing: ${kind}');
      check(JSON.stringify([card.style.left, card.style.top]) === JSON.stringify(window.__cardPosition), 'Click jitter does not reposition the card: ${kind}');
      check(document.querySelectorAll('[data-card-mode="edit"]').length === 1, 'Only one card is edited');
    `);
    if (kind === 'text') {
      const prompt = selector + ' textarea';
      await pointer(await point(prompt));
      await execute(`check(document.activeElement === document.querySelector(${JSON.stringify(prompt)}), 'Text prompts accept focus after activation');`);
    }
    if (kind === 'spatial') {
      const toggle = selector + ' input[type="checkbox"]';
      const hasConstraintToggle = await execute(`return Boolean(document.querySelector(${JSON.stringify(selector)})?.querySelector('svg g[role="button"]') && document.querySelector(${JSON.stringify(toggle)}));`);
      if (hasConstraintToggle) {
        await exit();
        const checked = await execute(`return document.querySelector(${JSON.stringify(toggle)}).checked;`);
        await pointer(await point(toggle));
        await execute(`check(document.querySelector(${JSON.stringify(toggle)}).checked === ${checked}, 'First click only activates; it does not change generation constraints');`);
        await pointer(await point(toggle));
        await execute(`check(document.querySelector(${JSON.stringify(toggle)}).checked !== ${checked}, 'Checkbox works after activation');`);
        await pointer(await point(toggle));
      }
    }
    if (kind === 'image') {
      await pointer(await point(selector + ' .canvas-image-name'));
      await execute(`const input = document.querySelector(${JSON.stringify(selector + ' .canvas-image-caption input')}); check(document.activeElement === input, 'Image filename is editable after activation'); input.select();`);
      await window.webContents.insertText('canvas-mode-check.png');
    }
    await exit();
    await execute(`
      check(host.dataset.canvasMode === 'move' && !document.querySelector('[data-card-mode="edit"]'), 'Blank click returns every card to moving: ${kind}');
      if (${kind === 'image'}) check(document.querySelector(${JSON.stringify(selector + ' .canvas-image-name')}).textContent.includes('canvas-mode-check'), 'Blank click saves the active filename before exiting');
    `);
  }
  // Switching cards, keyboard access and reload defaults are part of the same interaction.
  await focus('[data-canvas-card="model"]');
  await pointer(await point('[data-canvas-card="model"]'));
  await execute(`
    const spatial = document.querySelector('[data-canvas-card="spatial"] .canvas-card-move-surface');
    spatial.focus(); spatial.click(); await wait(50);
    check(document.querySelector('[data-canvas-card="model"]').dataset.cardMode === 'move' && document.querySelector('[data-canvas-card="spatial"]').dataset.cardMode === 'edit', 'Editing another card releases the previous card');
    document.querySelector('[data-canvas-card="spatial"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(50);
    check(host.dataset.canvasMode === 'move', 'Escape exits editing');
    const mover = document.querySelector('[data-canvas-card="model"] .canvas-card-move-surface');
    mover.focus(); const left = document.querySelector('[data-canvas-card="model"]').style.left;
    mover.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await wait(50);
    check(document.querySelector('[data-canvas-card="model"]').style.left !== left, 'Move surface supports keyboard positioning');
  `);
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
  window.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
  await execute(`await wait(80); check(document.querySelector('[data-canvas-card="model"]').dataset.cardMode === 'edit', 'Enter activates the focused card');`);
  await execute('await wait(500);');
  await writeFile(path.join(output, 'card-edit-mode.png'), (await window.webContents.capturePage()).toPNG());
  await exit();
  await execute('await wait(500);');
  await writeFile(path.join(output, 'card-move-mode.png'), (await window.webContents.capturePage()).toPNG());
  return ['all six card kinds drag from their body by default', 'single click enters editing without accidental controls or jitter movement', 'blank click restores movement and commits the active filename', 'one active editor, Escape exit and keyboard move/edit'];
}
