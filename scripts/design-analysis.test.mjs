import test from 'node:test';
import assert from 'node:assert/strict';
import { example } from './fixtures/constraint-models.mjs';
import {
  makePart,
  parseProject,
  validateModel,
  resolveParts,
  commitSnapshot,
  createProject,
} from '../lib/primitive-model.ts';
import {
  categoryOf,
  inferCategory,
  envelope,
  radialArray,
  angleFor,
  circleFor,
} from '../lib/design-study.ts';
import { drive, changedParts, designDrivers } from '../lib/design-drivers.ts';
import {
  assemblySteps,
  makeSteps,
  packages,
  studyTable,
} from '../lib/design-process.ts';
const approx = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, x + ' != ' + y);
const controls = (m) => {
  const w = resolveParts(m.parts);
  return designDrivers(m, w, categoryOf(m), radialArray(w), []);
};
const motor = () => {
  const root = makePart('cylinder', {
    id: 'root',
    name: '轴',
    size: [2, 0.8, 2],
    position: [0, 0, 0],
  });
  const parts = [root],
    groups = [];
  for (let i = 0; i < 9; i++) {
    const id = 'p' + i;
    const group = { id, name: '气缸 ' + (i + 1), partIds: [id] };
    groups.push(group);
    const theta = (i * Math.PI * 2) / 9;
    parts.push(
      makePart('cylinder', {
        id,
        name: '气缸 ' + i + ' · 缸筒',
        size: [1, 1.2, 1],
        position: [2 * Math.cos(theta), 0, 2 * Math.sin(theta)],
        relation: { type: 'attach', parentId: 'root' },
      }),
    );
    for (let j = 0; j < 4; j++) {
      const ref = id + '-fin' + j;
      group.partIds.push(ref);
      parts.push(
        makePart('cylinder', {
          id: ref,
          name: '散热片 ' + (j + 1),
          position: [0, -0.4 + 0.2 * j, 0],
          size: [1.2, 0.03, 1.2],
          parametric: true,
          formulas: { w: 'parentW+0.2', d: 'parentD+0.2' },
          relation: { type: 'attach', parentId: id },
        }),
      );
    }
  }
  return { name: '测试发动机', parts, groups };
};
await test('classified purposes cover original cases, open imports and saved overrides', () => {
  for (const [k, v] of Object.entries({
    pump: 'machine',
    r9: 'machine',
    stool: 'furniture',
    pavilion: 'architecture',
    lamp: 'electronics',
  }))
    assert.equal(inferCategory(example(k)), v);
  for (const [name, cat] of Object.entries({
    巡检机器人: 'transport',
    腕带: 'wearable',
    包装盒: 'vessel',
    游戏道具: 'creative',
    unknown: 'general',
  }))
    assert.equal(inferCategory({ name, parts: [] }), cat);
  const p = createProject('座椅');
  const model = {
    ...example('stool'),
    design: { category: 'creative', mmPerUnit: 150 },
  };
  const restored = parseProject(
    JSON.parse(
      JSON.stringify(
        commitSnapshot(p, p.snapshots[0].id, model, '标定', '标定后'),
      ),
    ),
  ).snapshots.at(-1).model;
  assert.equal(categoryOf(restored), 'creative');
  assert.equal(restored.design.mmPerUnit, 150);
  for (const design of [
    { mmPerUnit: 0 },
    { mmPerUnit: Infinity },
    { category: 'misc' },
  ])
    assert.throws(() => validateModel({ ...model, design }));
});
await test('analytic envelope respects rotated curved solids, not their corner boxes', () => {
  const cylinder = makePart('cylinder', {
    size: [2, 3, 2],
    rotation: [0, 45, 0],
  });
  const sphere = makePart('sphere', {
    size: [2, 2, 2],
    rotation: [34, 61, 47],
  });
  const box = makePart('box', { size: [2, 4, 3], rotation: [0, 0, 90] });
  for (const [p, values] of [
    [sphere, [2, 2, 2]],
    [cylinder, [2, 3, 2]],
    [box, [4, 2, 3]],
  ])
    envelope([p]).size.forEach((n, i) => approx(n, values[i]));
  const circle = circleFor([cylinder], [cylinder], 135, false);
  approx(circle.radius, 1);
  approx(circle.radians, Math.PI * 0.75);
  assert.equal(circleFor([box], [box], 90, true), undefined);
  approx(angleFor([cylinder, box], undefined, 'auto').radians, Math.PI / 2);
});
await test('three-point arc fit, collinear fallback and equal pitch detection', () => {
  const curve = [0, Math.PI / 4, Math.PI / 2].map((t) =>
    makePart('cylinder', {
      surface: { sweep: 'turn', finish: 'oxide' },
      position: [3 * Math.cos(t) + 7, 3 * Math.sin(t) - 1, 4],
    }),
  );
  const arc = circleFor(curve, curve, 30, true);
  assert.equal(arc.estimate, true);
  approx(arc.radius, 3);
  approx(arc.radians, Math.PI / 2);
  curve.forEach((p, i) => (p.position = [i, 0, 0]));
  assert.ok(!circleFor(curve, curve, 20, true).estimate);
  const m = motor(),
    ring = radialArray(resolveParts(m.parts));
  assert.equal(ring.members.length, 9);
  approx(ring.mark.radians, (Math.PI * 2) / 9);
  m.parts[1].position[0] += 1;
  assert.equal(radialArray(resolveParts(m.parts)), undefined);
});
await test('single parameter propagates to all fins; count preserves span and group references', () => {
  const m = motor(),
    before = JSON.stringify(m);
  const bore = controls(m).find((d) => d.id === 'bore');
  const next = drive(m, bore, 1.15);
  const solved = resolveParts(next.parts);
  approx(solved[2].size[0], 1.35);
  assert.equal(changedParts(resolveParts(m.parts), solved).size, 45);
  assert.throws(() => drive(m, bore, bore.max + 1));
  const repeat = controls(m).find((d) => d.id === 'repeat');
  assert.throws(() => drive(m, repeat, 4.5));
  const expanded = drive(m, repeat, 7);
  validateModel(expanded);
  assert.equal(expanded.parts.length, 1 + 9 * 8);
  assert.ok(expanded.groups.every((g) => g.partIds.length === 8));
  const reduced = drive(
    expanded,
    controls(expanded).find((d) => d.id === 'repeat'),
    3,
  );
  validateModel(reduced);
  const layer = reduced.parts.filter((p) => p.relation?.parentId === 'p0');
  assert.equal(layer.length, 3);
  approx(layer[0].position[1], -0.4);
  approx(layer[2].position[1], 0.2);
  assert.equal(JSON.stringify(m), before);
});
await test('category rules: keep feet planted, lift roof, lengthen pump stages and rebuild a lampshade', () => {
  const byName = (parts, name) => parts.find((p) => p.name === name);
  for (const [key, driverId] of [
    ['stool', 'legs'],
    ['pavilion', 'posts'],
    ['lamp', 'stem'],
    ['pump', 'stage-length'],
  ]) {
    const m = example(key),
      d = controls(m)[0];
    assert.equal(d.id, driverId);
    const updated = drive(m, d, d.value + 0.05);
    validateModel(updated);
    const a = resolveParts(m.parts),
      b = resolveParts(updated.parts);
    if (key === 'stool') approx(envelope(a).min[1], envelope(b).min[1]);
    if (key === 'pavilion')
      approx(
        byName(b, '薄板屋盖').position[1] - byName(a, '薄板屋盖').position[1],
        0.05,
      );
    if (key === 'lamp')
      approx(
        byName(b, '测试灯罩').position[1] - byName(a, '测试灯罩').position[1],
        0.05,
      );
    if (key === 'pump')
      for (const name of ['压出段铸壳', '电机定子外壳'])
        approx(byName(b, name).position[0] - byName(a, name).position[0], 0.2);
  }
  const lamp = example('lamp'),
    rib = controls(lamp).find((d) => d.repeat),
    more = drive(lamp, rib, 32);
  validateModel(more);
  approx(
    radialArray(resolveParts(more.parts)).mark.radians,
    (2 * Math.PI) / 32,
  );
  const gazebo = example('pavilion'),
    screens = drive(
      gazebo,
      controls(gazebo).find((d) => d.repeat),
      10,
    );
  validateModel(screens);
  assert.equal(
    screens.parts.filter((p) => p.name.includes('背屏木格')).length,
    10,
  );
});
await test('derived steps are parent-safe for out-of-order models and contain each element once', () => {
  for (const m of [
    motor(),
    ...['lamp', 'stool', 'pavilion', 'pump', 'r9'].map(example),
  ]) {
    m.parts.reverse();
    const category = categoryOf(m),
      ring = radialArray(resolveParts(m.parts));
    for (const design of [true, false]) {
      const steps = assemblySteps(m, category, design, ring),
        seen = new Set();
      assert.ok(steps.length > 1);
      for (const step of steps) {
        step.ids.forEach((id) => {
          assert.ok(!seen.has(id));
          seen.add(id);
        });
        validateModel({
          name: m.name,
          parts: m.parts.filter((p) => seen.has(p.id)),
        });
      }
      assert.equal(seen.size, m.parts.length);
    }
    assert.equal(
      new Set(makeSteps(m, category).flatMap((s) => s.ids)).size,
      m.parts.length,
    );
  }
});
await test('packing deduplicates memberships, includes loose objects and applies padding on both sides', () => {
  const m = motor();
  m.groups.push({
    id: 'duplicate',
    name: 'overlap',
    partIds: m.groups[0].partIds,
  });
  const w = resolveParts(m.parts),
    sets = packages(m, w, true, 0.2, 0.05);
  assert.equal(sets.length, 10);
  assert.equal(sets.flatMap((s) => s.ids).length, m.parts.length);
  const whole = packages(m, w, false, 0.2, 0.05)[0];
  whole.inside.size.forEach((v, i) => approx(v + 0.5, whole.outside.size[i]));
  assert.throws(() => packages(m, w, true, -2, 1));
  const csv = studyTable(m, w, 'machine', 'packing', [], sets, 5, 100);
  assert.equal(csv.split('\r\n').length, sets.length + 1);
  assert.ok(csv.includes('(mm)'));
});
