export async function verifyCanvasConnections(window) {
  const execute = script => window.webContents.executeJavaScript(`(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const check = (ok, message) => { if (!ok) throw new Error(message); };
    const link = document.querySelector('[data-content-link]');
    const id = link.dataset.connectionId;
    const ids = JSON.parse(id);
    const handle = endpoint => [...document.querySelectorAll('.canvas-endpoint')].find(button => button.dataset.connectionId === id && button.dataset.endpoint === endpoint);
    const card = endpoint => document.querySelector('[data-content-id="' + ids[endpoint === 'source' ? 0 : 1] + '"]');
    const onEdge = endpoint => {
      const button = handle(endpoint), r = card(endpoint).getBoundingClientRect(), p = button.getBoundingClientRect();
      const offset = Number(button.dataset.anchorOffset), side = button.dataset.anchorSide;
      const x = r.left + (side === 'left' ? 0 : side === 'right' ? r.width : r.width * offset);
      const y = r.top + (side === 'top' ? 0 : side === 'bottom' ? r.height : r.height * offset);
      check(Math.abs(p.left + p.width / 2 - x) < 1.5 && Math.abs(p.top + p.height / 2 - y) < 1.5, 'Endpoint stays on the actual card outline: ' + endpoint);
    };
    ${script}
  })()`);
  const drag = async (from, to) => {
    window.webContents.sendInputEvent({ type: 'mouseMove', ...from });
    window.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...from });
    for (let i = 1; i <= 6; i++) {
      window.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(from.x + (to.x - from.x) * i / 6), y: Math.round(from.y + (to.y - from.y) * i / 6) });
      await execute('await wait(25);');
    }
    window.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...to });
    await execute('await wait(100);');
  };
  await execute(`document.querySelector('[aria-label="Fit canvas"],[aria-label="适应画布"]').click(); await wait(150); window.__beforeAnchorMove = { transform: document.querySelector('.canvas-world').style.transform, left: card('source').style.left, top: card('source').style.top };`);
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const positions = await execute(`
      const h = handle('source').getBoundingClientRect(), r = card('source').getBoundingClientRect();
      const side = ${JSON.stringify(side)};
      return { from: { x: Math.round(h.left + h.width / 2), y: Math.round(h.top + h.height / 2) }, to: { x: Math.round(r.left + (side === 'left' ? 0 : side === 'right' ? r.width : r.width * .3)), y: Math.round(r.top + (side === 'top' ? 0 : side === 'bottom' ? r.height : r.height * .3)) } };
    `);
    await drag(positions.from, positions.to);
    await execute(`
      check(handle('source').dataset.anchorSide === ${JSON.stringify(side)}, 'Pointer can move a connection point to ${side}'); onEdge('source');
      check(window.__beforeAnchorMove.transform === document.querySelector('.canvas-world').style.transform && window.__beforeAnchorMove.left === card('source').style.left && window.__beforeAnchorMove.top === card('source').style.top, 'Moving connection endpoints does not pan or move the card');
    `);
  }
  await execute(`
    handle('target').click(); await wait(50);
    const side = document.querySelector('[aria-label="Connection edge"],[aria-label="连线点所在边"]');
    side.value = 'right'; side.dispatchEvent(new Event('change', { bubbles: true })); await wait(50);
    const position = document.querySelector('[aria-label="Connection position"],[aria-label="连线点位置"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(position, '72'); position.dispatchEvent(new Event('input', { bubbles: true })); await wait(80);
    check(handle('target').dataset.anchorSide === 'right' && handle('target').dataset.anchorOffset === '0.72', 'Target endpoint has independent precise edge and percentage controls'); onEdge('target');
    handle('source').click(); await wait(40);
    [...document.querySelectorAll('.canvas-anchor-settings button')].find(button => ['Reset','重置'].includes(button.textContent.trim())).click(); await wait(50);
    check(handle('source').dataset.anchorSide === 'right' && handle('target').dataset.anchorOffset === '0.72', 'Reset affects only the chosen endpoint');
    const sourceSide = document.querySelector('[aria-label="Connection edge"],[aria-label="连线点所在边"]'); sourceSide.value = 'left'; sourceSide.dispatchEvent(new Event('change', { bubbles: true })); await wait(40);
    const before = Number(handle('source').dataset.anchorOffset);
    handle('source').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await wait(60);
    check(Math.abs(Number(handle('source').dataset.anchorOffset) - before - .02) < .001, 'Keyboard adjusts connection point position');
    document.querySelector('[aria-label="Close connection settings"],[aria-label="关闭连线设置"]').click(); await wait(50);
    window.__lineBeforeImageMove = link.querySelector('path').getAttribute('d');
  `);
  const move = await execute(`const r = card('source').getBoundingClientRect(); const from = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; return { from, to: { x: from.x + 20, y: from.y + 12 } };`);
  await drag(move.from, move.to);
  await execute(`
    onEdge('source'); onEdge('target'); check(link.querySelector('path').getAttribute('d') !== window.__lineBeforeImageMove, 'Connection follows a moved image');
    card('source').querySelector('.canvas-card-move-surface')?.click(); await wait(50);
    card('source').querySelector('[aria-label="Image settings"],[aria-label="图片设置"]').click(); await wait(80);
    const width = card('source').querySelector('input[type="range"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(width, '620'); width.dispatchEvent(new Event('input', { bubbles: true })); await wait(100); onEdge('source');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(width, '540'); width.dispatchEvent(new Event('input', { bubbles: true })); await wait(100);
    card('source').querySelector('[aria-label="Image settings"],[aria-label="图片设置"]').click(); await wait(50);
    const style = document.querySelector('[aria-label="Card connections"],[aria-label="卡片连线"]');
    style.value = 'elbow'; style.dispatchEvent(new Event('change', { bubbles: true })); await wait(80);
    check(link.querySelector('path').getAttribute('d').includes(' H') || link.querySelector('path').getAttribute('d').includes(' V'), 'Elbow routing follows customized endpoints'); onEdge('source'); onEdge('target');
    style.value = 'hidden'; style.dispatchEvent(new Event('change', { bubbles: true })); await wait(60);
    check(!document.querySelector('.canvas-connections') && !document.querySelector('.canvas-endpoint'), 'Hiding lines also hides handles');
    style.value = 'straight'; style.dispatchEvent(new Event('change', { bubbles: true })); await wait(250);
    onEdge('source'); onEdge('target');
    document.querySelector('[aria-label="Fit canvas"],[aria-label="适应画布"]').click(); await wait(100);
  `);
  return execute(`return { id, source: { side: handle('source').dataset.anchorSide, offset: handle('source').dataset.anchorOffset }, target: { side: handle('target').dataset.anchorSide, offset: handle('target').dataset.anchorOffset } };`);
}
