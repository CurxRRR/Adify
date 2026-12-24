import test from 'node:test';
import assert from 'node:assert/strict';
import { example } from './fixtures/constraint-models.mjs';
import {
  makePart,
  parseProject,
  resolveParts,
  commitSnapshot,
  getLineage,
  validateModel,
} from '../lib/primitive-model.ts';
import { drive } from '../lib/design-drivers.ts';
import {
  aiScopePrompt,
  boundedDrivers,
  buildGuidedProject,
  controlFor,
  defaultDial,
  driversFor,
  planScope,
  prepareScope,
  previewPlan,
  verifyAiScope,
} from '../lib/modeling-plan.ts';

const whole = { kind: 'whole' };
const options = (m) => ({
  source: '当前快照',
  name: '研究方案',
  goal: 'process',
  scope: '整体模型',
  depth: 'detail',
  limit: m.parts.length,
  linked: true,
  panels: ['measure', 'packing'],
});
const dial = { id: 'stem', min: 1.2, value: 1.9, max: 2.2 };
const preview = (m, byConstraint = true) =>
  previewPlan(
    m,
    driversFor(m).find((d) => d.id === dial.id),
    dial,
    m.parts.length,
    byConstraint,
  );
const geometry = (m) =>
  new Map(
    resolveParts(m.parts).map((p) => [
      p.id,
      [...p.size, ...p.position, ...p.rotation],
    ]),
  );

await test('scope deduplicates overlapping groups and bakes the severed parent pose without editing the source', () => {
  const m = example();
  m.groups.push({ id: 'second', name: '局部', partIds: ['shade', 'rib-0'] });
  const source = structuredClone(m);
  const scope = { kind: 'groups', ids: ['second', 'shade-assembly'] };
  const plan = planScope(m, scope, 'detail');
  assert.equal(plan.total, m.groups[1].partIds.length);
  const copy = prepareScope(m, plan, plan.capacity, true);
  const shade = copy.parts.find((p) => p.id === 'shade');
  assert.equal(shade.relation, null);
  assert.equal(
    copy.parts.find((p) => p.id === 'rib-0').relation.parentId,
    'shade',
  );
  assert.deepEqual(
    copy.groups.map((g) => g.id),
    ['shade-assembly', 'second'],
  );
  const original = geometry(m);
  for (const [id, vector] of geometry(copy))
    vector.forEach((x, i) =>
      assert.ok(Math.abs(x - original.get(id)[i]) < 1e-7),
    );
  assert.deepEqual(m, source);
  assert.throws(
    () => planScope(m, { kind: 'parts', ids: ['absent'] }, 'detail'),
    /选择/,
  );
});

await test('every detail level has real geometry, valid groups, and a hard adjustable ceiling', () => {
  for (const id of ['lamp', 'stool', 'pump', 'r9', 'pavilion']) {
    const model = example(id);
    let previous = new Set();
    for (const depth of ['outline', 'structure', 'detail']) {
      const plan = planScope(model, whole, depth);
      const result = prepareScope(model, plan, plan.capacity, true);
      validateModel(result);
      const current = new Set(result.parts.map((p) => p.id));
      assert.ok([...previous].every((key) => current.has(key)));
      previous = current;
      const limit = Math.max(plan.minimum, Math.floor(plan.capacity / 2));
      assert.ok(prepareScope(model, plan, limit, true).parts.length <= limit);
      assert.throws(
        () => prepareScope(model, plan, plan.capacity + 1, true),
        /上限/,
      );
      assert.throws(() => prepareScope(model, plan, 0, true), /上限/);
    }
    assert.equal(previous.size, model.parts.length);
  }
});

await test('independent editing retains world poses but no formulas, anchors or unselected parts', () => {
  const m = example(),
    ids = ['neck', 'shade', 'rib-0'];
  const plan = planScope(m, { kind: 'parts', ids }, 'detail');
  const copy = prepareScope(m, plan, ids.length, false);
  assert.deepEqual(
    copy.parts.map((p) => p.id),
    ids,
  );
  assert.ok(
    copy.parts.every((p) => !p.relation && !p.parametric && !p.formulas),
  );
  const before = geometry(m);
  for (const [id, vector] of geometry(copy))
    vector.forEach((x, i) => assert.ok(Math.abs(x - before.get(id)[i]) < 1e-7));
});

await test('pipe bundles are not cut merely to use up a budget', () => {
  const m = {
    name: '管',
    parts: [0, 1, 2].map((i) =>
      makePart('cylinder', {
        id: 'p' + i,
        surface: { finish: 'cast', sweep: 'run' },
      }),
    ),
  };
  const plan = planScope(m, whole, 'detail');
  assert.equal(plan.minimum, 3);
  assert.throws(() => prepareScope(m, plan, 2, true));
  assert.equal(prepareScope(m, plan, 3, true).parts.length, 3);
});

await test('the selected driving parameter changes the generated model and reloads with its confirmed range', () => {
  const m = example();
  const p = preview(m);
  assert.equal(p.model.parts.find((s) => s.id === 'stem').size[1], 1.9);
  assert.notEqual(
    geometry(p.model).get('shade')[4],
    geometry(m).get('shade')[4],
  );
  const [d] = boundedDrivers(driversFor(p.model), p.control);
  assert.equal(d.id, 'stem');
  assert.equal(d.min, 1.2);
  assert.equal(d.max, 2.2);
  const atMinimum = drive(p.model, d, d.min);
  const [afterEdit] = boundedDrivers(driversFor(atMinimum), p.control);
  assert.equal(
    afterEdit.max,
    2.2,
    'a second edit cannot silently shrink the confirmed interval',
  );
  assert.equal(
    drive(atMinimum, afterEdit, d.max).parts.find((s) => s.id === 'stem')
      .size[1],
    d.max,
  );
  assert.throws(() => drive(p.model, d, 2.21));
  assert.throws(() => controlFor(d, { ...dial, min: 2.0 }));
  assert.throws(() => controlFor(d, { ...dial, value: NaN }));
  const repeat = driversFor(m).find((d) => d.repeat);
  assert.throws(
    () =>
      previewPlan(
        m,
        repeat,
        { ...defaultDial(repeat), value: 21 },
        m.parts.length,
      ),
    /上限/,
  );
  assert.throws(() =>
    controlFor(repeat, { ...defaultDial(repeat), value: 9.5 }),
  );
});

await test('replay order follows the chosen strategy, and is immutable across later branches and export', () => {
  const m = example();
  const p = preview(m);
  const alternative = preview(m, false);
  assert.notDeepEqual(alternative.steps, p.steps);
  for (const plan of [p, alternative]) {
    const project = buildGuidedProject(plan, {
      ...options(m),
      byConstraint: plan === p,
    });
    let count = 0;
    for (const s of project.snapshots.slice(1)) {
      validateModel(s.model);
      assert.ok(s.model.parts.length > count);
      count = s.model.parts.length;
    }
    assert.equal(count, m.parts.length);
    assert.equal(project.snapshots.length, plan.steps.length + 1);
    const s = project.snapshots[1];
    const branch = commitSnapshot(
      project,
      s.id,
      { ...s.model, name: '第二条路径' },
      '分支',
      '修改早期步骤',
    );
    const imported = parseProject(JSON.parse(JSON.stringify(branch)));
    assert.deepEqual(imported.build, project.build);
    assert.equal(
      getLineage(imported, imported.build.lastStep).length,
      project.snapshots.length,
    );
    assert.equal(imported.snapshots.at(-1).model.name, '第二条路径');
    assert.deepEqual(imported.build.panels, ['measure', 'packing']);
    assert.equal(imported.build.count, m.parts.length);
  }
});

await test('refuse inconsistent generation records and over-budget results before saving', () => {
  const m = example(),
    plan = preview(m);
  assert.throws(() => buildGuidedProject(plan, { ...options(m), limit: 2 }));
  const project = buildGuidedProject(plan, options(m));
  for (const invalid of [
    { count: 2 },
    { limit: 1 },
    { lastStep: 'absent' },
    { control: { ...plan.control, min: 3 } },
    { control: { ...plan.control, target: 'missing' } },
  ]) {
    assert.throws(() =>
      parseProject({ ...project, build: { ...project.build, ...invalid } }),
    );
  }
});

await test('text generation enforces exact module names, membership and part ceiling on every answer', () => {
  const m = example(),
    modules = m.groups.map((g) => g.name);
  const prompt = aiScopePrompt(options(m), modules);
  assert.match(prompt, /硬上限 10/);
  assert.ok(modules.every((name) => prompt.includes(name)));
  verifyAiScope(m, modules, m.parts.length);
  assert.throws(() => verifyAiScope(m, modules, m.parts.length - 1), /上限/);
  assert.throws(
    () => verifyAiScope(m, modules.slice(1), m.parts.length),
    /范围/,
  );
  m.groups[0].partIds.pop();
  assert.throws(() => verifyAiScope(m, modules, m.parts.length), /范围/);
});
