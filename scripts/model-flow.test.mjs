import test from 'node:test';
import assert from 'node:assert/strict';
import { scenarios, runScenario } from './fixtures/flow-scenarios.mjs';
import { categoryOf, profiles } from '../lib/design-study.ts';
import { parseDocument } from '../lib/primitive-library.ts';
import {
  createProject,
  makePart,
  commitSnapshot,
  resolveParts,
  validateModel,
} from '../lib/primitive-model.ts';
import {
  connect,
  ordered,
  patchNode,
  evaluateFlow,
  replayFlow,
  resultSnapshot,
  startFlow,
  expandHistory,
  withoutNode,
  parseFlow,
} from '../lib/model-flow.ts';
import { arrayModel, fuse, stretch, translate } from '../lib/flow-geometry.ts';
import { assemblySteps, packages, makeSteps } from '../lib/design-process.ts';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b);
const project = createProject('空白');
const root = project.snapshots[0];
const scenario = (id) => scenarios.find((s) => s.id === id);
const clean = (m) => JSON.parse(JSON.stringify(m));
await test('two independently driven professional assemblies per design category', () => {
  for (const c of Object.keys(profiles))
    assert.equal(scenarios.filter((s) => s.category === c).length, 2);
  assert.equal(new Set(scenarios.map((s) => s.title)).size, 18);
});
for (const s of scenarios) {
  await test(s.id + ' · ' + s.title + ' — ' + s.check, () => {
    const prior = JSON.stringify(s.graph);
    const { document, after } = runScenario(s);
    assert.equal(JSON.stringify(s.graph), prior);
    const doc = parseDocument(clean(document));
    const final = doc.project.snapshots.at(-1).model;
    assert.equal(categoryOf(final), s.category);
    assert.deepEqual(final.parts, clean(after.model.parts));
    const restored = evaluateFlow(doc.flow, doc.project);
    assert.deepEqual(
      clean(restored.get(doc.flow.output).model.parts),
      final.parts,
    );
    const world = resolveParts(final.parts);
    const all = world.map((p) => p.id).sort();
    for (const route of [
      makeSteps(final, s.category),
      assemblySteps(final, s.category),
      assemblySteps(final, s.category, true),
      packages(final, world, true, 0.06, 0.04),
    ]) {
      assert.deepEqual(route.flatMap((step) => step.ids).sort(), all);
    }
    const reversed = evaluateFlow(
      { ...doc.flow, nodes: [...doc.flow.nodes].reverse() },
      doc.project,
    );
    assert.deepEqual(clean(reversed.get('out').model.parts), final.parts);
    const changed = patchNode(doc.flow, 'v', { fields: { value: s.base } });
    const next = evaluateFlow(changed, doc.project);
    s.verify({
      v: s.base,
      model: next.get('out').model,
      world: resolveParts(next.get('out').model.parts),
      frame: next.get('out').frame,
      values: next,
    });
  });
}
await test('cycles through geometry or numeric ports are rejected before mutation; bad inputs only block descendants', () => {
  const g = scenario('03A').graph;
  assert.throws(() => connect(g, 'grid', 'a', 'out'), /循环/);
  assert.throws(() => connect(g, 'v', 'value', 'roof', 'width'), /循环/);
  assert.throws(() => connect(g, 'grid', 'a', 'v'), /模型/);
  assert.throws(() => connect(g, 'v', 'value', 'truss', 'gap'), /数值/);
  const unlinked = connect(g, 'grid', 'a');
  const broken = evaluateFlow(unlinked, project);
  assert.match(broken.get('grid').error, /模型输入/);
  assert.match(broken.get('out').error, /上游/);
  assert.ok(broken.get('truss').model);
  assert.ok(
    !evaluateFlow(connect(unlinked, 'grid', 'a', 'truss'), project).get('out')
      .error,
  );
  assert.throws(() => ordered([...g.nodes, g.nodes[0]]), /重复/);
  const malformed = clean(g);
  malformed.nodes[0].fields.value = {
    from: 'grid',
    metric: 'width',
    gain: Infinity,
    offset: 0,
  };
  assert.throws(() => parseFlow(malformed, project), /参数/);
  const invalid = clean(g);
  invalid.nodes[0].kind = 'bad';
  assert.throws(() => parseFlow(invalid, project), /类型/);
  assert.throws(() => parseFlow({ ...g, output: 'ghost' }, project), /结果/);
});
await test('deleting a source leaves a repairable graph and numeric zero cannot be used as a divisor', () => {
  const g = patchNode(scenario('04A').graph, 'v', { range: undefined });
  const result = evaluateFlow(
    patchNode(g, 'v', { fields: { value: 0 } }),
    project,
  );
  assert.match(result.get('shelves').error, /除数/);
  assert.throws(
    () =>
      resultSnapshot(
        patchNode(g, 'v', { fields: { value: 0 } }),
        project,
        root,
      ),
    /上游/,
  );
  const deleted = withoutNode(g, 'plank');
  assert.match(
    evaluateFlow(parseFlow(deleted, project), project).get('shelves').error,
    /模型输入/,
  );
});
await test('fan-out keeps unaffected branches cached and changing just a node position never recomputes geometry', () => {
  const g = scenario('07B').graph;
  const a = evaluateFlow(g, project),
    c = evaluateFlow(
      { ...g, positions: { ...g.positions, out: { x: 217, y: 92 } } },
      project,
    );
  const b = evaluateFlow(patchNode(g, 'v', { fields: { value: 4 } }), project);
  assert.equal(a.get('bottle'), b.get('bottle'));
  assert.notEqual(a.get('lot'), b.get('lot'));
  assert.notEqual(a.get('pan'), b.get('pan'));
  assert.equal(c.get('out'), a.get('out'));
});
await test('array copies cannot collide with existing IDs, parent edges, group IDs or swept pipe labels', () => {
  const base = {
    name: '管套',
    parts: [
      makePart('cylinder', {
        id: 'base',
        surface: { sweep: 'line', finish: 'cast' },
      }),
      makePart('box', {
        id: 'collar',
        relation: { type: 'attach', parentId: 'base' },
      }),
    ],
    groups: [{ id: 'kit', name: '管套', partIds: ['base', 'collar'] }],
  };
  const m = fuse(base, base, 'stack', 0, 0.3, [0, 0, 0], 0, 'sample');
  const copies = arrayModel(m, 2, 3, 2, false, 'sample');
  validateModel(copies);
  assert.equal(
    new Set(copies.parts.filter((p) => p.surface).map((p) => p.surface.sweep))
      .size,
    6,
  );
  assert.equal(
    new Set(
      copies.parts.filter((p) => p.relation).map((p) => p.relation.parentId),
    ).size,
    6,
  );
  assert.throws(() => arrayModel(copies, 0, 513, 1, false, 'count'), /整数/);
  assert.throws(
    () =>
      fuse(
        base,
        { ...base, design: { mmPerUnit: 100 } },
        'overlay',
        0,
        0,
        [0, 0, 0],
        0,
        'units',
      ),
    /标定/,
  );
  assert.throws(
    () =>
      fuse(
        base,
        { ...base, parts: base.parts.slice(0, 1) },
        'blend',
        0,
        0,
        [0, 0, 0],
        0.5,
        'mix',
      ),
    /数量/,
  );
});
await test('root transform and retained formulas are not applied twice to descendants', () => {
  const p = makePart('box', {
    id: 'a',
    rotation: [0, 0, 90],
    size: [1, 1, 1],
    position: [0, 0, 0],
  });
  const child = makePart('box', {
    id: 'b',
    position: [0, 0, 0],
    relation: { type: 'stack', parentId: 'a' },
    parametric: true,
    formulas: { w: 'parentH/2' },
  });
  const m = {
    name: '杆',
    parts: [p, child],
    groups: [{ id: 'both', name: '杆', partIds: ['a', 'b'] }],
  };
  const edited = translate(stretch(m, 1, 3, 'p:a'), [5, 0, 0], 'g:both');
  const [a, b] = resolveParts(edited.parts);
  near(a.position[0], 4);
  near(b.position[0], 2);
  near(b.size[0], 1.5);
  assert.throws(() => stretch(m, 0, 3, 'p:b'), /公式/);
});
await test('commit pins live sources: revisions do not feed through the same modifier twice; new branches replay separately', () => {
  const m = { name: '测试件', parts: [makePart('box', { id: 'p' })] };
  const original = commitSnapshot(project, root.id, m, '建立', '建立基准件');
  const g = startFlow(original.snapshots.at(-1));
  const altered = patchNode(g, 'modifier', { fields: { value: 1.3 } });
  const saved = resultSnapshot(altered, original, original.snapshots.at(-1));
  assert.equal(saved.project.snapshots.length, 3);
  assert.equal(saved.flow.nodes[0].snapshot, original.snapshots.at(-1).id);
  assert.deepEqual(
    evaluateFlow(saved.flow, saved.project).get('result').model,
    saved.project.snapshots.at(-1).model,
  );
  const expanded = expandHistory(saved.flow, saved.project);
  assert.equal(expanded.nodes.filter((n) => n.snapshot).length, 2);
  assert.equal(
    expandHistory(expanded, saved.project).nodes.length,
    expanded.nodes.length,
  );
  const branch = replayFlow(
    expanded,
    saved.project,
    saved.project.snapshots.at(-1),
  );
  assert.equal(branch.flow.nodes.length, 3);
  assert.ok(!branch.flow.nodes.some((n) => n.snapshot));
  assert.equal(branch.project.snapshots.at(-1).model.parts[0].size[0], 1.3);
  assert.equal(m.parts[0].size[0], 1);
});
