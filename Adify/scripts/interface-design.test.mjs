import test from 'node:test';
import assert from 'node:assert/strict';
import { createInterfaceOutputs, createInterfaceTemplate, createInterfaceTask, createInterfaceTaskOutput, interfaceBrief, interfaceCardRect, interfaceTargets, interfaceTasks, isInterfaceStarterCard, migrateInterfaceLayout, migrateInterfaceTemplate, readInterfaceSettings, scrollGameExample } from '../lib/interface-design.ts';
import { readCanvasContent } from '../lib/canvas-content.ts';
import { DEFAULT_CANVAS, readCanvasLayout } from '../lib/workflow-canvas.ts';

await test('UI selection produces page-specific prompts and independent snapshots of the shared specification', () => {
  const settings = readInterfaceSettings({ elements: ['buttons', 'hud'], device: 'mobile', width: 412, height: 915, purpose: 'Find quests', styleNotes: 'Soft neon', variants: 3 });
  const brief = interfaceBrief(settings);
  assert.match(brief, /Buttons.*Game HUD/);
  assert.doesNotMatch(brief, /Navigation|Charts|Cards/);
  assert.match(brief, /Mobile.*412 × 915 px/);
  assert.match(brief, /Find quests/);
  assert.match(brief, /Soft neon/);
  let id = 0;
  const cards = createInterfaceOutputs(settings, 'zh', () => `output-${++id}`);
  assert.equal(cards.length, 3);
  assert.equal(new Set(cards.map(card => card.prompt)).size, 3);
  assert.ok(cards.every(card => card.prompt.includes('412 × 915')));
  settings.purpose = 'Changed after generation';
  assert.equal(cards[0].interfaceSnapshot.purpose, 'Find quests');
  cards[0].interfaceSnapshot.elements.push('charts');
  assert.deepEqual(cards[1].interfaceSnapshot.elements, ['buttons', 'hud']);
  const suite = readInterfaceSettings({ mode: 'key-screens', screens: ['home', 'login', 'game-start', 'main-ui'] });
  assert.deepEqual(interfaceTargets(suite, 'en').map(target => target.id), ['home', 'login', 'game-start', 'main-ui']);
  assert.equal(interfaceTargets({ ...suite, screens: [] }, 'zh').length, 0);
  assert.deepEqual(interfaceTargets({ ...suite, mode: 'single', screen: 'login' }, 'zh').map(target => target.id), ['login']);
});

await test('legacy UI template migration preserves written content and its image without repeating the migration', () => {
  const defaults = createInterfaceTemplate('zh');
  const legacy = defaults.filter(card => card.templateRole).map(card => card.templateRole === 'preview' ? { ...card, interfaceWorkflowVersion: undefined, interfaceSettings: undefined, kind: 'image', imageUrl: 'data:image/png;base64,aGVsbG8=' } : { ...card, text: `Saved ${card.templateRole}` });
  const migrated = migrateInterfaceTemplate(legacy, defaults);
  const spec = migrated.find(card => card.interfaceSettings).interfaceSettings;
  assert.equal(spec.elementNotes, 'Saved elements');
  assert.equal(spec.layoutNotes, 'Saved layout');
  assert.equal(spec.purpose, 'Saved purpose');
  assert.equal(spec.styleNotes, 'Saved style');
  assert.equal(migrated.filter(card => card.imageUrl).length, 1);
  assert.deepEqual(migrateInterfaceTemplate(migrated, defaults), migrated);
  const full = [...legacy, ...Array.from({ length: 55 }, (_, index) => ({ id: `saved-${index}`, kind: 'text', title: 'Saved note', prompt: '', text: 'Keep this note', sourceIds: [] }))];
  assert.equal(readCanvasContent(migrateInterfaceTemplate(full, defaults)).length, 61, 'Migrating a full canvas never drops the last existing card');
  const right = interfaceCardRect(defaults[0]);
  const fields = defaults.filter(card => card.templateRole && card.templateRole !== 'preview').map(interfaceCardRect);
  assert.ok(fields.every(field => field.x + field.width < right.x));
  assert.ok(fields.every((field, index) => !index || field.y > fields[index - 1].y + fields[index - 1].height));
});

await test('reordering a saved UI template keeps manual offsets, results and viewport while reversing its connections', () => {
  const link = JSON.stringify(['interface-elements', 'interface-preview']);
  const otherLink = JSON.stringify(['custom-task', 'existing-result']);
  const saved = { ...DEFAULT_CANVAS, positions: { 'interface-preview': { x: 20, y: 50 }, 'interface-elements': { x: 464, y: 30 }, 'existing-result': { x: 2000, y: 600 } }, anchors: { [link]: { source: { side: 'left', offset: .3 }, target: { side: 'right', offset: .7 } }, [otherLink]: { source: { side: 'bottom', offset: .25 } } }, viewport: { x: -100, y: 120, zoom: .6 } };
  const before = structuredClone(saved);
  const migrated = migrateInterfaceLayout(saved);
  assert.deepEqual(migrated.positions['interface-preview'], { x: 524, y: 50 });
  assert.deepEqual(migrated.positions['interface-elements'], { x: 16, y: 30 });
  assert.deepEqual(migrated.anchors[link], { source: { side: 'right', offset: .3 }, target: { side: 'left', offset: .7 } });
  assert.deepEqual(migrated.positions['existing-result'], saved.positions['existing-result']);
  assert.deepEqual(migrated.anchors[otherLink], saved.anchors[otherLink]);
  assert.deepEqual(migrated.viewport, saved.viewport);
  assert.deepEqual(saved, before, 'Migration leaves the original layout untouched');
  assert.deepEqual(readCanvasLayout(JSON.stringify(migrated)), migrated, 'The new saved layout restores without another migration');
});

await test('scroll-game sample connects all four inputs and supplies reusable generation and revision cards', () => {
  const defaults = createInterfaceTemplate('zh');
  const spec = defaults.find(card => card.interfaceSettings);
  assert.deepEqual(spec.sourceIds, ['interface-elements', 'interface-layout', 'interface-purpose', 'interface-style']);
  assert.equal(spec.interfaceSettings.name, '山河入卷');
  assert.match(interfaceBrief(spec.interfaceSettings), /1920 × 1080/);
  assert.match(spec.interfaceSettings.styleNotes, /大气、国画、唯美/);
  assert.equal(interfaceTasks.length, 12);
  assert.equal(defaults.filter(card => card.interfaceTask).length, 0, 'Creative cards are added on demand from the radial menu');
  const oldBlank = [{ ...spec, interfaceWorkflowVersion: undefined, interfaceSettings: readInterfaceSettings() }];
  assert.equal(migrateInterfaceTemplate(oldBlank, defaults)[0].interfaceSettings.name, '山河入卷');
  const custom = [{ ...spec, interfaceWorkflowVersion: undefined, interfaceSettings: readInterfaceSettings({ purpose: 'Keep this project' }) }];
  const migrated = migrateInterfaceTemplate(custom, defaults);
  assert.equal(migrated[0].interfaceSettings.purpose, 'Keep this project');
  const savedTasks = interfaceTasks.map(task => createInterfaceTask(task.id, 'zh', `saved-${task.id}`));
  const removed = [...migrated, ...savedTasks].filter(card => card.interfaceTask !== 'icons');
  assert.deepEqual(migrateInterfaceTemplate(removed, defaults), removed, 'Deleted workflow cards do not respawn on reload');
});

await test('deleted specification cards stay deleted while remaining and creative cards survive', () => {
  const defaults = createInterfaceTemplate('zh');
  const saved = [...defaults, createInterfaceTask('screen', 'zh', 'kept-task')];
  const restored = migrateInterfaceTemplate(saved.filter(card => card.templateRole !== 'layout'), defaults);
  assert.ok(!restored.some(card => card.templateRole === 'layout'), 'A deleted field card does not respawn on reload');
  assert.ok(restored.some(card => card.templateRole === 'elements'), 'Remaining specification cards are kept');
  const blank = migrateInterfaceTemplate(saved.filter(card => !card.templateRole), defaults);
  assert.ok(!blank.some(card => card.templateRole), 'Deleting the whole suite keeps the canvas without specifications');
  assert.ok(blank.some(card => card.interfaceTask), 'Creative cards survive without the suite');
});

await test('legacy starter cards stay saved but hidden, while user-added tasks and existing results remain visible', () => {
  const defaults = createInterfaceTemplate('zh');
  const starters = interfaceTasks.map(task => createInterfaceTask(task.id, 'zh', `interface-task-${task.id}`));
  starters[0].prompt = 'Keep my edited recipe';
  const added = createInterfaceTask('screen', 'zh', 'added-screen');
  const result = createInterfaceTaskOutput(starters[0], scrollGameExample(), [], 'zh', 'existing-result');
  const saved = [...defaults, ...starters, added, result];
  const restored = migrateInterfaceTemplate(saved, defaults);
  assert.deepEqual(restored, saved, 'Hiding does not remove saved instructions or result history');
  assert.deepEqual(restored.filter(card => !isInterfaceStarterCard(card)), [...defaults, added, result]);
  assert.deepEqual(result.sourceIds, ['interface-task-screen', 'interface-preview']);
});

await test('creative tasks require an original for revisions, keep originals, and freeze the current specification per output', () => {
  const settings = scrollGameExample();
  const original = { id: 'original', title: '首页', kind: 'image', prompt: '', imageUrl: 'data:image/png;base64,aGVsbG8=', sourceIds: [] };
  for (const definition of interfaceTasks) {
    const card = createInterfaceTask(definition.id, 'zh', `task-${definition.id}`);
    const before = structuredClone(card);
    if (definition.group === 'modify') assert.throws(() => createInterfaceTaskOutput(card, settings, [original], 'zh', 'result'), /原图/);
    card.sourceIds.push(original.id);
    const output = createInterfaceTaskOutput(card, settings, [original], 'zh', `result-${definition.id}`);
    assert.equal(output.operation, definition.output);
    assert.deepEqual(output.sourceIds, [card.id, 'interface-preview', original.id]);
    assert.equal(output.interfaceSnapshot.name, settings.name);
    assert.notEqual(output.interfaceSnapshot, settings);
    assert.equal(card.prompt, before.prompt);
    assert.equal(original.imageUrl, 'data:image/png;base64,aGVsbG8=');
    if (['components', 'icons', 'background', 'states'].includes(definition.id)) assert.match(output.prompt, /not a complete screen/);
    if (definition.group === 'modify') assert.match(output.prompt, /Preserve unspecified content/);
  }
  const task = createInterfaceTask('screen', 'zh', 'task');
  const output = createInterfaceTaskOutput(task, settings, [], 'zh', 'new');
  settings.purpose = 'Later change';
  assert.notEqual(output.interfaceSnapshot.purpose, settings.purpose);
  assert.throws(() => createInterfaceTaskOutput({ ...task, prompt: ' ' }, settings, [], 'zh', 'empty'), /创作指令/);
});

await test('persisted specification input bounds dimensions, filters invalid choices and only restores local style images', () => {
  const reference = { id: 'style-1', name: 'UI style', kind: 'image', intent: 'all', imageUrl: 'data:image/png;base64,aGVsbG8=' };
  const restored = readInterfaceSettings({ device: 'unknown', width: -5, height: 999999, variants: 500, elements: ['buttons', 'untrusted', 'buttons'], screens: ['login', 'unknown'], accent: 'url(https://example.invalid)', styleReferences: [{ ...reference, imageUrl: 'https://example.invalid/secret.png' }, reference] });
  assert.equal(restored.device, 'desktop');
  assert.equal(restored.width, 240);
  assert.equal(restored.height, 7680);
  assert.equal(restored.variants, 6);
  assert.deepEqual(restored.elements, ['buttons']);
  assert.deepEqual(restored.screens, ['login']);
  assert.equal(restored.accent, '#cef20d');
  assert.deepEqual(restored.styleReferences, [{ ...reference, intent: 'material' }]);
});
