import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createJob } from './server.mjs';
import { availableDesignModes, designModes, designModePrompt, resolveDesignPreset, readDesignPresetOverrides } from './design-modes.mjs';

await test('design context reaches the modeling planner while the original user prompt remains intact', async () => {
  for (const mode of designModes) {
    let received;
    const job = await createJob({ prompt: 'Create a small shell', targets: ['autocad'], designMode: mode.id }, {
      planner: async input => { received = input; return { code: 'fixture' }; },
    });
    assert.ok(received.prompt.includes(`Design mode: ${mode.label}.`));
    assert.ok(received.prompt.endsWith('Create a small shell'));
    assert.deepEqual(received.targets, ['autocad'], 'design mode does not replace the selected modeling software');
    assert.equal(job.prompt, 'Create a small shell');
    assert.equal(job.designMode, mode.id);
  }
  assert.equal(designModePrompt('Existing request'), 'Existing request');
  await assert.rejects(createJob({ prompt: 'test', targets: ['autocad'], designMode: 'unsupported' }), /Unknown design mode/);
});

await test('deduplication distinguishes design modes under the same request ID', async () => {
  const input = { requestId: randomUUID(), prompt: 'Create a shell', targets: ['autocad'], designMode: 'industrial' };
  const options = { planner: async () => ({ code: 'fixture' }) };
  const first = await createJob(input, options);
  assert.equal((await createJob(input, options)).id, first.id);
  assert.equal((await createJob({ ...input, designPreset: { units: 'mm' } }, options)).id, first.id, 'explicit default and omitted override are equivalent');
  await assert.rejects(createJob({ ...input, designMode: 'game' }, options), /不能用于不同指令/);
  await assert.rejects(createJob({ ...input, designPreset: { units: 'cm' } }, options), /不能用于不同指令/);
});

await test('mode defaults preserve legacy projects while the menu offers interface, architecture, game and wearable design', () => {
  assert.deepEqual(availableDesignModes.map(mode => mode.id), ['interface', 'architecture', 'game', 'wearable']);
  assert.equal(designModes.length, 8);
  assert.equal(new Set(designModes.map(mode => mode.geometry)).size, 8);
  assert.equal(resolveDesignPreset('architecture').geometry, 'Axis-based building drawings');
  assert.equal(resolveDesignPreset('game').units, 'm');
  assert.equal(resolveDesignPreset('fashion').units, 'cm');
  assert.equal(resolveDesignPreset('wearable').geometry, 'Body-fit assembly');
  const changed = resolveDesignPreset('wearable', { units: 'cm', detail: 'blockout', symmetry: 'radial' });
  assert.equal(changed.units, 'cm');
  assert.equal(changed.detail, 'blockout');
  assert.equal(changed.symmetry, 'radial');
  assert.equal(resolveDesignPreset('wearable').units, 'mm', 'overrides never mutate default definitions');
  for (const invalid of [{ units: 'inches' }, { detail: 'unknown' }, { workflow: 'run arbitrary script' }, null, []]) assert.throws(() => resolveDesignPreset('wearable', invalid), /Invalid design preset/);
  assert.throws(() => resolveDesignPreset(undefined, { units: 'mm' }), /requires a design mode/);
  assert.deepEqual(readDesignPresetOverrides({ units: 'mm', symmetry: 'invalid', workflow: 'untrusted' }), { units: 'mm' });
});

await test('interface prompts use UI priorities without modeling presets', () => {
  const prompt = designModePrompt('Design a settings screen', 'interface');
  assert.match(prompt, /2D user interface/);
  for (const field of ['UI elements', 'UI layout', 'UI purpose', 'UI style']) assert.ok(prompt.includes(field));
  assert.doesNotMatch(prompt, /Default working units|Geometry preference|Symmetry:|BRep|Blender/);
  assert.ok(prompt.endsWith('Design a settings screen'));
});

await test('custom presets reach each real modeling adapter with explicit native-unit conversion', async () => {
  for (const target of ['brep', 'blender', 'rhino']) {
    let received;
    const agent = async input => { received = input; return { status: 'executed', message: 'fixture' }; };
    const prepare = async () => ({ modelFile: 'fixture', continued: false });
    const job = await createJob({ prompt: 'Make a band 20 mm wide', targets: [target], designMode: 'wearable', designPreset: { units: 'cm', detail: 'balanced', symmetry: 'none' } }, { brepAgent: agent, blenderAgent: agent, rhinoAgent: agent, prepareBrep: prepare, prepareBlender: prepare, prepareRhino: prepare });
    assert.equal(job.designPreset.units, 'cm');
    assert.match(received.prompt, /Default working units: cm/);
    assert.match(received.prompt, /Blender uses meters, BRep uses millimeters/);
    assert.match(received.prompt, /Detail: balanced/);
    assert.match(received.prompt, /Symmetry: none/);
    assert.ok(received.prompt.endsWith('Make a band 20 mm wide'), 'explicit user dimensions remain intact');
  }
});
