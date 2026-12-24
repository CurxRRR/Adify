// After electron:renderer, pass a local .blend with its real .blend.preview.json.
// Choose an assembly with a named mesh resting on another to exercise group inference.
// The source is read only; the desktop asset catalog operates on a scratch copy.
import { app, BrowserWindow, ipcMain } from 'electron';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBlenderPreview } from '../bridge/blender-session.mjs';
import { listLibraryModels } from '../electron/model-library.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const scratch = await mkdtemp(path.join(tmpdir(), 'adify-generation-'));
app.setPath('userData', scratch);
app.on('window-all-closed', () => {
  /* The next scenario uses a fresh session partition. */
});

async function exercise(mode) {
  const check = (ok, label) => {
    if (!ok) throw Error(label);
  };
  const one = (selector) => document.querySelector(selector);
  const wait = async (read, label) => {
    const end = performance.now() + 14000;
    while (!read()) {
      if (performance.now() > end)
        throw Error(label + ' | ' + document.body.innerText.slice(-1500));
      await new Promise((resolve) => setTimeout(resolve, 45));
    }
    return read();
  };
  const action = (name, container = document) =>
    [...container.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === name && !b.disabled,
    );
  const change = (field, value) => {
    const kind =
      field.tagName === 'SELECT'
        ? HTMLSelectElement
        : field.tagName === 'TEXTAREA'
          ? HTMLTextAreaElement
          : HTMLInputElement;
    Object.getOwnPropertyDescriptor(kind.prototype, 'value').set.call(
      field,
      value,
    );
    field.dispatchEvent(
      new Event(kind === HTMLSelectElement ? 'change' : 'input', {
        bubbles: true,
      }),
    );
  };
  await wait(() => one('[aria-label="切换创作画布"]'), 'Original workbench');
  if (mode === 'source') {
    one('[aria-label="展开资产管理器"]')?.click();
    const row = await wait(
      () => one('.asset-preview:not(:disabled)'),
      'Existing model in desktop catalog',
    );
    row.click();
    await wait(
      () => !one('[data-empty-model]') && one('[aria-label="切换创作画布"]'),
      'Source model preview',
    );
  }
  one('[aria-label="切换创作画布"]').click();
  await wait(() => one('.workflow-canvas'), 'Original creation canvas');
  if (mode === 'text')
    check(
      !one('[data-canvas-card="model"]'),
      'Expected empty canvas before generation',
    );
  else {
    const surface = await wait(
      () => one('[data-canvas-card="model"] .canvas-card-move-surface'),
      'Enter original model card',
    );
    surface.click();
  }
  (await wait(() => action('生成素体'), 'Open primitive generator')).click();
  const form = await wait(() => one('.mw-form'), 'Generator');
  if (mode === 'text') {
    change(form.querySelector('select'), 'text');
    change(
      await wait(() => form.querySelector('textarea'), 'Description field'),
      '设计一盏壁灯，含支撑组件和灯头。',
    );
  } else {
    check(
      form.querySelector('select').value === 'source',
      'Real source is the default path',
    );
  }
  action('设置范围', form).click();
  await wait(() => action('查看确认单', form), 'Scope and depth');
  if (mode === 'text') {
    change(one('[aria-label=限定组件]'), '支撑组件、灯头组件');
    change(one('[aria-label=素体上限]'), '3');
  }
  action('查看确认单', form).click();
  (await wait(() => action('确认并生成', form), 'Confirm once')).click();
  if (mode === 'text') {
    const answer = await wait(
      () => one('[aria-label=补充回答]'),
      'Question response field',
    );
    check(
      answer.parentElement.textContent.includes('灯罩'),
      'Question from configured text service',
    );
    change(answer, '锥形罩');
    action('提交回答并继续', form).click();
  }
  await wait(
    () => !one('.mw-form') && one('[data-canvas-card="model"]'),
    'Confirmation creates a model card',
  );
  if (!one('.pc-editor')) {
    one('[data-canvas-card="model"] .canvas-card-move-surface')?.click();
    if (!one('.pc-editor'))
      (await wait(() => action('编辑素体'), 'Enter card editor')).click();
  }
  await wait(() => one('.pc-editor'), 'Embedded model editor');
  one('.pc-editor [aria-label="部件组"]').click();
  await wait(() => one('.pg-item'), 'Persisted named groups');
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('adify-primitive-studio');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const docs = await new Promise((resolve, reject) => {
    const req = db.transaction('documents').objectStore('documents').getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  check(docs.length === 1, 'Exactly one editable working copy in this session');
  const history = docs[0].project.snapshots,
    model = history.at(-1).model;
  const record = docs[0].project.build;
  check(
    record.count === model.parts.length &&
      record.lastStep === history.at(-1).id,
    'Creation steps saved',
  );
  if (mode === 'text')
    check(
      record.limit === 3 && record.answers.some((a) => a.answer === '锥形罩'),
      'Confirmed scope and answer saved',
    );
  check(
    history.length >= 2 && !!model.parts?.length && model.groups?.length,
    'Saved assembly and evolution',
  );
  const ids = new Set(model.parts.map((p) => p.id));
  check(
    model.groups.every(
      (g) => g.name && g.partIds.length && g.partIds.every((id) => ids.has(id)),
    ),
    'Group membership names real parts',
  );
  if (mode === 'text') {
    one('[data-group-id=head] .pg-select').click();
    one('.pc-history-head > button').click();
    (
      await wait(() => action('只看此群组的变化'), 'Begin group history filter')
    ).click();
    one('.pc-editor [aria-label="模型构成"]').click();
    (
      await wait(() => one('.ps-tree [data-part-id=plate]'), 'Parent plate')
    ).click();
    const inspector = await wait(
      () => one('.ps-inspector-form'),
      'Part inspector',
    );
    const height = inspector.querySelector('[name="位置偏移1"]');
    change(height, String(Number(height.value) + 1.75));
    inspector.requestSubmit();
    await wait(
      () =>
        one('.pc-history-notes')?.textContent.includes('随父件联动：世界中心'),
      'Indirect pose changes in group history',
    );
    one('.pc-editor [aria-label="部件组"]').click();
    (
      await wait(
        () => one('[data-group-id=head] .pg-select'),
        'Select group again',
      )
    ).click();
    (
      await wait(
        () => action('编辑群组', one('[data-group-id=head]')),
        'Group edit',
      )
    ).click();
    (
      await wait(() => one('.pg-form [value=arm]'), 'Add arm to head group')
    ).click();
    one('.pg-form').requestSubmit();
    await wait(
      () => one('.pc-history-notes')?.textContent.includes('加入：横臂'),
      'Group membership history',
    );
    one('.pc-track button').click();
    await wait(
      () => one('.pc-history-filter')?.textContent.includes('灯头组件'),
      'Pinned group filter after jumping backward',
    );
    action('显示全部快照').click();
    one('.pc-editor [aria-label="模型构成"]').click();
    (
      await wait(() => one('.ps-tree [data-part-id=arm]'), 'Select arm')
    ).click();
    (
      await wait(() => action('只看此部件的变化'), 'Begin part history filter')
    ).click();
    await wait(
      () => one('.pc-history-filter')?.textContent.includes('横臂'),
      'Arm change cards appear',
    );
    const targetSteps = [...document.querySelectorAll('.pc-track button')];
    check(
      targetSteps.some((b) => b.title.includes('加入群组「灯头组件」')),
      'Part history tracks new membership',
    );
    check(
      targetSteps.some((b) => b.title.includes('随父件联动：世界中心')),
      'Part history tracks indirect transforms',
    );
    action('显示全部快照').click();
    await wait(
      () =>
        document.querySelectorAll('.pc-track button').length ===
        history.length + 2,
      'Creation and subsequent edits remain navigable',
    );
  }
  return {
    name: model.name,
    names: model.parts.map((p) => p.name),
    groups: model.groups.map((g) => g.name),
    versions: history.map((s) => s.title),
  };
}

app
  .whenReady()
  .then(async () => {
    const input = process.argv[2];
    if (!input || !/\.blend$/i.test(input))
      throw Error(
        'Pass the path of a local Blender model with its saved .preview.json',
      );
    const file = path.basename(input),
      models = path.join(scratch, 'models');
    const inputPath = path.resolve(input),
      preview = inputPath + '.preview.json';
    const hash = async (p) =>
      createHash('sha256')
        .update(await readFile(p))
        .digest('hex');
    const before = await Promise.all([hash(inputPath), hash(preview)]);
    await mkdir(models);
    await Promise.all([
      copyFile(inputPath, path.join(models, file)),
      copyFile(preview, path.join(models, file + '.preview.json')),
    ]);
    const mesh = await readBlenderPreview(models, file);
    const desc = '设计一盏壁灯，含支撑组件和灯头。',
      question = '灯罩需要哪种形态？';
    const calls = [];
    ipcMain.handle('modeling:get-models', async () => ({
      directory: models,
      models: await listLibraryModels(models),
    }));
    ipcMain.handle('modeling:get-status', () => ({
      bridge: 'electron',
      apps: [],
    }));
    ipcMain.handle('modeling:get-jobs', () => ({ jobs: [] }));
    ipcMain.handle('canvas:capabilities', () => ({ text: true, image: false }));
    ipcMain.handle('modeling:blender-snapshot', (_, f, revision) =>
      readBlenderPreview(models, f, revision),
    );
    ipcMain.handle('canvas:generate', (_, payload) => {
      assert.equal(payload.kind, 'text');
      calls.push(payload);
      assert.ok(payload.sourceText.includes(desc));
      assert.ok(
        payload.prompt.includes('硬上限 3') &&
          payload.prompt.includes('灯头组件'),
      );
      if (calls.length === 2) {
        assert.ok(payload.sourceText.includes(question));
        assert.ok(payload.sourceText.includes('锥形罩'));
      }
      const form = {
        name: '烟测壁灯',
        parts: [
          { id: 'plate', name: '壁板', kind: 'box', size: [0.4, 1.5, 0.2] },
          {
            id: 'arm',
            name: '横臂',
            kind: 'cylinder',
            size: [0.13, 1.7, 0.13],
            relation: { type: 'attach', parentId: 'plate' },
          },
          {
            id: 'shade',
            name: '锥形灯罩',
            kind: 'cone',
            size: [1.1, 0.7, 1.1],
            relation: { type: 'stack', parentId: 'arm' },
          },
        ],
        groups: [
          { id: 'mount', name: '支撑组件', partIds: ['plate', 'arm'] },
          { id: 'head', name: '灯头组件', partIds: ['shade'] },
        ],
      };
      return {
        kind: 'text',
        model: 'local-test-text-provider',
        text: JSON.stringify(calls.length === 1 ? { question } : form),
      };
    });
    for (const mode of ['text', 'source']) {
      const win = new BrowserWindow({
        show: false,
        width: 1440,
        height: 920,
        webPreferences: {
          preload: path.join(root, 'electron/preload.cjs'),
          partition: 'primitive-generation-' + mode,
          sandbox: true,
          backgroundThrottling: false,
        },
      });
      try {
        await win.loadFile(
          process.env.ADIFY_TEST_RENDERER ||
            path.join(root, 'dist-electron/renderer/index.html'),
        );
        const result = await win.webContents.executeJavaScript(
          '(' + exercise.toString() + ')(' + JSON.stringify(mode) + ')',
        );
        if (mode === 'text') {
          assert.equal(calls.length, 2);
          assert.deepEqual(result.groups, ['支撑组件', '灯头组件']);
        } else {
          assert.equal(calls.length, 2);
          assert.ok(
            result.names.some((n) => mesh.objects.some((o) => o.name === n)),
          );
        }
        console.log(
          mode +
            ': ' +
            result.name +
            '; ' +
            result.names.length +
            ' parts, ' +
            result.groups.length +
            ' groups, ' +
            result.versions.join(' → '),
        );
      } finally {
        win.destroy();
      }
    }
    assert.deepEqual(
      await Promise.all([hash(inputPath), hash(preview)]),
      before,
    );
    assert.deepEqual(
      await Promise.all([
        hash(path.join(models, file)),
        hash(path.join(models, file + '.preview.json')),
      ]),
      before,
    );
    console.log(
      'The original .blend, the imported copy and both mesh previews retain the same SHA-256.',
    );
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => app.exit(process.exitCode || 0));
