// Offline workflow smoke for the shipping desktop renderer. Build it first.
import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';
import { reloadRenderer } from './reload-renderer.mjs';

const renderer = fileURLToPath(
  new URL('../dist-electron/renderer/index.html', import.meta.url),
);
const scratch = await mkdtemp(path.join(os.tmpdir(), 'adify-card-check-'));
app.setPath('userData', scratch);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function uiDriver() {
  const one = (selector, host = document) => {
    const el = host.querySelector(selector);
    if (!el) throw Error('Missing control: ' + selector);
    return el;
  };
  const check = (condition, message) => {
    if (!condition) throw Error(message);
  };
  const wait = async (condition, message) => {
    const until = performance.now() + 10000;
    while (!condition()) {
      if (performance.now() >= until)
        throw Error(
          message +
            ' / ' +
            (document.querySelector('[role=alert]')?.textContent || 'no alert'),
        );
      await new Promise((r) => setTimeout(r, 35));
    }
  };
  const button = (text, host = document) => {
    const el = [...host.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === text,
    );
    if (!el || el.disabled) throw Error('Button unavailable: ' + text);
    return el;
  };
  const input = (selector, value) => {
    const el = one(selector);
    const proto =
      el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? 'change' : 'input', {
        bubbles: true,
      }),
    );
  };
  const click = (selector) => one(selector).click();
  const tool = (label) =>
    click('[data-primitive-card-editor] button[aria-label="' + label + '"]');
  const version = () => document.querySelector('.pc-top-version')?.textContent;
  const waitVersion = (v) =>
    wait(() => version() === v, 'Expected ' + v + ', current ' + version());
  const pick = async (name) => {
    tool('模型构成');
    await wait(() => document.querySelector('.ps-tree-part'), 'Open part tree');
    click('.ps-tree-part[title^="' + name + ' ·"]');
    await wait(
      () => document.querySelector('.ps-part-heading h3')?.textContent === name,
      'Select ' + name,
    );
  };
  const openEditor = async () => {
    if (document.querySelector('[data-primitive-card-editor]')) return;
    const model = one('[data-canvas-node=model]');
    model.querySelector('.canvas-card-move-surface')?.click();
    await wait(() => model.dataset.cardMode === 'edit', 'Enter model card');
    if (!document.querySelector('[data-primitive-card-editor]'))
      button('编辑素体', model).click();
    await wait(
      () => document.querySelector('[data-primitive-card-editor]'),
      'Open primitive controls',
    );
  };
  return {
    one,
    check,
    wait,
    button,
    input,
    click,
    tool,
    version,
    waitVersion,
    pick,
    openEditor,
  };
}

async function verify(window) {
  const c = window.webContents;
  const run = (action, arg = null) =>
    c.executeJavaScript(
      '(' +
        action.toString() +
        ')((' +
        uiDriver.toString() +
        ')(),' +
        JSON.stringify(arg) +
        ')',
      true,
    );
  const name = '验证 · 阅读灯';
  const enterCanvas = () =>
    run(async ({ wait, click }) => {
      await wait(
        () => document.querySelector('[aria-label="切换创作画布"]'),
        'Original workbench entry',
      );
      click('[aria-label="切换创作画布"]');
      await wait(
        () => document.querySelector('[data-testid=workflow-canvas]'),
        'Open creation canvas',
      );
    });
  await enterCanvas();
  await run(async ({ one, wait, button, input, check }, name) => {
    await wait(
      () =>
        [...document.querySelectorAll('button')].some(
          (b) => b.textContent.trim() === '添加图片 / 视频' && !b.disabled,
        ),
      'Canvas file storage ready',
    );
    const canvas = document.createElement('canvas');
    canvas.width = 80;
    canvas.height = 60;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 80, 60);
    ctx.fillStyle = '#287878';
    ctx.fillRect(10, 15, 60, 30);
    const png = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const data = new DataTransfer();
    data.items.add(new File([png], '青色参考.png', { type: 'image/png' }));
    const picker = one('[data-testid=canvas-media-input]');
    picker.files = data.files;
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(
      () => document.querySelector('[data-canvas-card=image]'),
      'Import canvas image',
    );
    const image = one('[data-canvas-card=image]');
    image.querySelector('.canvas-card-move-surface')?.click();
    await wait(() => image.dataset.cardMode === 'edit', 'Enter image card');
    const ref = image.querySelector('input[type=checkbox]');
    check(ref, 'Image can be a modeling reference');
    if (!ref.checked) ref.click();
    await wait(() => ref.checked, 'Image selected as source');
    button('生成素体').click();
    await wait(
      () => document.querySelector('dialog input[name=modelName]'),
      'Choose basic primitive',
    );
    input('dialog input[name=modelName]', name);
    input('dialog input[name=partName]', '底座');
    button('设置范围', one('dialog')).click();
    await wait(
      () => document.querySelector('.mw-form [aria-label=素体上限]'),
      'Select scope before adding',
    );
    button('查看确认单', one('dialog')).click();
    await wait(
      () => document.querySelector('.mw-summary'),
      'Review before adding',
    );
    check(
      one('.mw-preview').textContent.includes('底座') &&
        !document.querySelector('[data-canvas-node=model]'),
      'Preview names first component',
    );
    button('确认并生成', one('dialog')).click();
    await wait(
      () =>
        !document.querySelector('dialog[open]') &&
        document
          .querySelector('[data-canvas-node=model] .canvas-model-title')
          ?.textContent.includes(name),
      'Attach named candidate',
    );
  }, name);
  await run(
    async ({
      one,
      click,
      tool,
      wait,
      button,
      input,
      openEditor,
      pick,
      waitVersion,
      check,
    }) => {
      await openEditor();
      await waitVersion('V01');
      check(
        !!one('.mw-panel-head'),
        'Show generated controls and creation history',
      );
      await pick('底座');
      tool('添加素体');
      await wait(
        () => document.querySelector('.pc-form input[name=w]'),
        'Add form',
      );
      check(
        one('.pc-form p').textContent.includes('底座'),
        'Assistant asks how to connect to parent',
      );
      input('.pc-form input[name=name]', '灯杆');
      input('.pc-form select', 'cylinder');
      input('.pc-form input[name=h]', '2');
      button('添加并存快照').click();
      await waitVersion('V02');
      await wait(
        () => document.querySelector('.ps-param-button'),
        'Inspect newly added part',
      );
      check(
        one('[aria-label=连接方式]').value === 'stack',
        'Added relative to the selected parent',
      );
      click('.ps-param-button');
      await waitVersion('V03');
      input('[aria-label="公式 w"]', '1/0');
      button('应用修改并存快照').click();
      await wait(
        () =>
          document.querySelector('.pc-error')?.textContent.includes('除以零'),
        'Invalid equation is rejected',
      );
      await waitVersion('V03');
      input('[aria-label="公式 w"]', 'parentW / 2');
      button('应用修改并存快照').click();
      await waitVersion('V04');
      await pick('底座');
      await wait(
        () =>
          document.querySelector('.ps-part-heading h3')?.textContent === '底座',
        'Inspect parent',
      );
      input('[aria-label=基础尺寸宽]', '4');
      button('应用修改并存快照').click();
      await waitVersion('V05');
      await pick('灯杆');
      await wait(
        () =>
          document.querySelector('.ps-formulas output')?.textContent === '2',
        'Child formula recalculates when parent changes',
      );
      tool('部件组');
      await wait(() => document.querySelector('.pg-panel'), 'Open group tools');
      button('新建群组').click();
      await wait(
        () => document.querySelector('dialog.pg-form, dialog .pg-form'),
        'Create group dialog',
      );
      input('dialog input[name=name]', '整灯');
      for (const box of document.querySelectorAll('dialog input[name=member]'))
        if (!box.checked) box.click();
      button('保存群组快照', one('dialog')).click();
      await waitVersion('V06');
      await wait(
        () => document.querySelector('.pg-select[aria-pressed=true]'),
        'Named group selected',
      );
      check(
        document.querySelectorAll('.pg-members li').length === 2,
        'Group membership tree',
      );
      button('整体平移').click();
      await wait(
        () => document.querySelector('dialog input[name=x]'),
        'Translate dialog',
      );
      input('dialog input[name=x]', '3');
      button('保存群组快照', one('dialog')).click();
      await waitVersion('V07');
      tool('参考融合');
      await wait(
        () => document.querySelector('.pc-linked button'),
        'Canvas reference connection reaches model card',
      );
      one('.pc-linked button').click();
      await wait(
        () => document.querySelector('.ps-drop img'),
        'Read linked image',
      );
      const swatch = one('.ps-reference-panel .ps-check b').textContent.trim();
      const channel = (i) =>
        Number.parseInt(swatch.slice(1 + 2 * i, 3 + 2 * i), 16);
      check(
        /^#[a-f0-9]{6}$/i.test(swatch) &&
          [40, 120, 120].every((v, i) => Math.abs(channel(i) - v) < 5),
        'Canvas previews use lossy compression; the measured color should still be teal: ' +
          swatch,
      );
      button('融合到选中部件').click();
      await waitVersion('V08');
    },
  );
  await run(
    async ({ one, click, tool, wait, button, input, check, waitVersion }) => {
      if (!document.querySelector('.pc-track')) click('button[title=演进快照]');
      await wait(
        () => document.querySelectorAll('.pc-track button').length === 9,
        'Full history with explanations',
      );
      const steps = [...document.querySelectorAll('.pc-track button')];
      check(
        steps.every((b) => b.title.trim()),
        'Every step explains its change',
      );
      steps[2].click();
      await waitVersion('V02');
      tool('重命名模型');
      await wait(
        () => document.querySelector('.pc-form input[name=name]'),
        'Rename branch',
      );
      input('.pc-form input[name=name]', '矮灯分支');
      button('保存名称').click();
      await waitVersion('V03');
      await wait(
        () =>
          document.querySelector('[aria-label=演进分支]')?.options.length === 2,
        'Retained sibling branch',
      );
      const select = one('[aria-label=演进分支]');
      input(
        '[aria-label=演进分支]',
        [...select.options].find((o) => !o.selected).value,
      );
      await waitVersion('V08');
    },
  );
  const exportFile = path.join(scratch, 'roundtrip.adify.json');
  const download = new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(Error('Download timed out')),
      10000,
    );
    c.session.once('will-download', (_, item) => {
      item.setSavePath(exportFile);
      item.once('done', (_, state) => {
        clearTimeout(timeout);
        if (state === 'completed') resolve();
        else reject(Error(state));
      });
    });
  });
  await run(async ({ one, tool, wait, button }) => {
    tool('模型文件与影片');
    await wait(() => document.querySelector('.pc-menu'), 'Export menu');
    button('导出可编辑工程 · JSON', one('.pc-menu')).click();
  });
  await download;
  const doc = JSON.parse(await readFile(exportFile, 'utf8'));
  assert.equal(doc.project.snapshots.length, 10);
  const fused = doc.project.snapshots.find((s) => s.title === '融合参考特征');
  assert.equal(fused.model.groups[0].partIds.length, 2);
  assert.equal(fused.model.parts[0].position[0], 3);
  assert.equal(fused.model.parts[1].position[0], 0);
  assert.equal(doc.references[fused.id].name, '青色参考.png');
  assert.ok(
    fused.model.parts.every(
      (p) => p.color !== '#9ba989' && p.color !== '#a6bbb6',
    ),
  );
  await reloadRenderer(window);
  await enterCanvas();
  await run(async ({ wait, openEditor, one, check }) => {
    await wait(
      () =>
        document
          .querySelector('[data-canvas-node=model] .canvas-model-title')
          ?.textContent.includes('矮灯分支'),
      'Model binding and latest branch survive reload',
    );
    await openEditor();
    check(
      one('.pc-name b').textContent === '矮灯分支',
      'Reopens editable model',
    );
  });
  const library = async () =>
    run(async ({ button, wait }) => {
      if (!document.querySelector('.ps-gallery')) {
        button('建模案例').click();
        await wait(
          () => document.querySelector('.ps-gallery'),
          'Open case library',
        );
      }
    });
  const importFile = async (file) => {
    await library();
    const cdp = c.debugger;
    cdp.attach('1.3');
    try {
      await cdp.sendCommand('Page.enable');
      await cdp.sendCommand('Page.setInterceptFileChooserDialog', {
        enabled: true,
      });
      const chosen = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          cdp.off('message', handler);
          reject(Error('File chooser missing'));
        }, 8000);
        const handler = (_, method, params) => {
          if (method === 'Page.fileChooserOpened') {
            clearTimeout(timer);
            cdp.off('message', handler);
            resolve(params.backendNodeId);
          }
        };
        cdp.on('message', handler);
      });
      await run(({ one, button }) =>
        button('导入工程', one('.ps-gallery')).click(),
      );
      await cdp.sendCommand('DOM.setFileInputFiles', {
        files: [file],
        backendNodeId: await chosen,
      });
    } finally {
      cdp.detach();
    }
  };
  const bad = path.join(scratch, 'bad.json');
  await writeFile(bad, '{"version":0}');
  await importFile(bad);
  await run(async ({ wait }) =>
    wait(
      () =>
        document
          .querySelector('.ps-gallery [role=alert]')
          ?.textContent.includes('导入失败'),
      'Report invalid file and keep previous model',
    ),
  );
  await importFile(exportFile);
  await run(async ({ wait, one, button, tool, input }) => {
    await wait(
      () =>
        !document.querySelector('.ps-gallery') &&
        document.querySelector('.pc-name b')?.textContent === '矮灯分支',
      'Import independent, editable model card',
    );
    tool('重命名模型');
    await wait(
      () => document.querySelector('.pc-form input[name=name]'),
      'Rename imported model',
    );
    input('.pc-form input[name=name]', '导入工程副本');
    button('保存名称').click();
    await wait(
      () => one('.pc-name b').textContent === '导入工程副本',
      'Edit imported file',
    );
  });
  for (const i of [1, 0]) {
    await library();
    const movie = await run(async ({ one, button, wait, check, click }, i) => {
      const cards = [...document.querySelectorAll('.ps-gallery-grid article')];
      check(
        cards.length === 2 &&
          cards[0].textContent.includes('离心泵') &&
          cards[1].textContent.includes('星形发动机'),
        'Only the two industrial cases',
      );
      const card = cards[i],
        name = one('h4', card).textContent;
      button('播放影片', card).click();
      await wait(
        () => document.querySelector('video')?.readyState >= 2,
        'Decode bundled video ' + name,
      );
      const video = one('video');
      await video.play();
      await wait(() => video.currentTime > 0.12, 'Video time progresses');
      const result = {
        name,
        width: video.videoWidth,
        duration: video.duration,
      };
      button('返回案例').click();
      await wait(
        () => document.querySelector('.ps-gallery-grid'),
        'Return to library',
      );
      button(
        '打开案例',
        document.querySelectorAll('.ps-gallery-grid article')[i],
      ).click();
      await wait(
        () => document.querySelector('.pc-name b')?.textContent === name,
        'Case loaded into editable canvas card',
      );
      click('[aria-label=播放建模过程]');
      await wait(
        () => document.querySelector('.pc-top-version')?.textContent === 'V00',
        'Replay begins at root',
      );
      await wait(
        () => document.querySelector('.pc-top-version')?.textContent === 'V01',
        'Automatic step playback',
      );
      click('[aria-label=暂停回放]');
      return result;
    }, i);
    assert.ok(movie.duration > 3 && movie.width >= 640);
    console.log(movie);
  }
  await run(
    async ({ one, click, wait, button, tool, input, check, waitVersion }) => {
      const last = [...document.querySelectorAll('.pc-track button')].at(-1);
      last.click();
      await waitVersion('V10');
      tool('内构');
      await wait(
        () => one('.pc-selection').textContent.includes('内构'),
        'Reveal the hydraulic train without creating a snapshot',
      );
      await waitVersion('V10');
      tool('内构');
      await wait(
        () => !one('.pc-selection').textContent.includes('内构'),
        'Restore the casings',
      );
      tool('设计分析');
      await wait(
        () => document.querySelector('.ds-metrics'),
        'View projected measurements',
      );
      check(
        one('[aria-label=模型大类]').selectedOptions[0].textContent.includes(
          '机械',
        ),
        'Pump classified',
      );
      button('参数', one('.ds-tabs')).click();
      await wait(
        () => document.querySelector('[aria-label=主参数数值]'),
        'Read driver',
      );
      input('[aria-label=主参数数值]', '0.63');
      await wait(
        () =>
          document
            .querySelector('.ds-save button:last-child')
            ?.textContent.includes('存快照'),
        'Preview variation',
      );
      await waitVersion('V10');
      click('.ds-save button:last-child');
      await waitVersion('V11');
      button('推演', one('.ds-tabs')).click();
      await wait(
        () => document.querySelectorAll('.ds-steps button').length > 1,
        'Design steps derived',
      );
      button('打包', one('.ds-tabs')).click();
      await wait(
        () => document.querySelector('[data-design-mode=packing]'),
        'Packing workflow',
      );
      button('群组分箱').click();
      await wait(
        () =>
          document.querySelector('[aria-label=查看箱组]')?.options.length ===
          34,
        '34 pump groups in separate boxes',
      );
      button('建模链路').click();
      await wait(
        () => document.querySelector('[aria-label=链路主参数]'),
        'Model graph is ready',
      );
      input('[aria-label=链路主参数]', 'stage-count');
      await wait(
        () =>
          document.querySelector('.mf-inspector [aria-label=目标值]')?.value ===
          '4',
        'Read original stage count',
      );
      click('[aria-label="提为参数 目标值"]');
      await wait(
        () => document.querySelector('.mf-inspector [aria-label=数值]'),
        'Independent numeric node',
      );
      input('.mf-inspector [aria-label=数值]', '6');
      await wait(
        () =>
          document.querySelector('.mf-dest')?.textContent.includes('2422 件'),
        'Two additional stages in preview',
      );
      check(
        document.querySelectorAll('.mf-wires path.is-data').length === 1,
        'One live parameter binding',
      );
      for (const name of ['chat', 'inspector']) {
        const separator = one('.studio-divider[data-pane="' + name + '"]');
        const pane = document.getElementById(
          separator.getAttribute('aria-controls'),
        );
        const width = pane.offsetWidth;
        const key = (key) =>
          separator.dispatchEvent(
            new KeyboardEvent('keydown', { key, bubbles: true }),
          );
        key('ArrowLeft');
        check(
          pane.offsetWidth === width + 10,
          'Grow ' + name + ' without unloading the node',
        );
        key('Enter');
        check(pane.offsetWidth === width, 'Reset ' + name);
      }
      check(
        one('.mf-inspector [aria-label=数值]').value === '6' &&
          one('.mf-dest').textContent.includes('2422 件'),
        'Resizing preserves the active input and unsaved graph result',
      );
      button('存结果快照').click();
      await wait(
        () =>
          document
            .querySelector('.mf-status output')
            ?.textContent.includes('V12'),
        'Commit graph once',
      );
      click('[aria-label=返回卡片画布]');
      await waitVersion('V12');
      check(
        one('.pc-selection').textContent.includes('2422'),
        'Result returned to the original canvas',
      );
      button('建模链路').click();
      await wait(
        () =>
          document.querySelector('.mf-dest')?.textContent.includes('2422 件'),
        'Reopening does not apply the graph twice',
      );
      button('快照', one('.mf-bar')).click();
      await wait(
        () => document.querySelector('.mf-menu-snapshots'),
        'Snapshot tools',
      );
      button('展开全部模型快照').click();
      await wait(
        () =>
          document.querySelectorAll('[data-flow-kind=source]').length === 12,
        'Twelve separately addressable snapshot cards',
      );
    },
  );
}

async function main() {
  await access(renderer);
  await app.whenReady();
  const window = new BrowserWindow({
    show: false,
    width: 1440,
    height: 960,
    webPreferences: {
      sandbox: true,
      backgroundThrottling: false,
      partition: 'card-smoke',
    },
  });
  await window.loadFile(renderer);
  await verify(window);
  window.destroy();
  console.log(
    'Adify canvas: primitive generation, named groups, reference wire, branches, import and 2 case replays passed.',
  );
  app.exit(0);
}
main().catch((e) => {
  console.error(e);
  app.exit(1);
});
