import test from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { Mesh, Raycaster, Vector3 } from 'three';
import { studioGeometry } from '../lib/primitive-studio.ts';
import { readFileSync, readdirSync } from 'node:fs';
import {
  primitiveCases,
  pumpCase,
  radialCase,
} from '../lib/primitive-cases.ts';
import {
  resolveParts,
  validateModel,
  parseProject,
  commitSnapshot,
  makePart,
} from '../lib/primitive-model.ts';
import { drive, unitFor } from '../lib/design-drivers.ts';
import {
  driversFor,
  defaultDial,
  previewPlan,
  prepareScope,
  planScope,
} from '../lib/modeling-plan.ts';
import {
  liveDrivers,
  solveParameters,
  updateEdits,
} from '../lib/parameter-set.ts';

const head = (project) => project.snapshots.at(-1).model;
const pump = head(pumpCase.project);
const r9 = head(radialCase.project);
const find = (parts, name) => parts.find((p) => p.name === name);
const param = (m, id) => driversFor(m).find((d) => d.id === id);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' != ' + b);
function change(m, values, scope = [], control) {
  const base = resolveParts(m.parts);
  let edits = [];
  const available = liveDrivers(m, base, 'machine', scope, control);
  for (const [id, value] of Object.entries(values)) {
    const driver = available.find((d) => d.id === id);
    assert.ok(driver, 'Missing ' + id);
    edits = updateEdits(edits, driver, scope, String(value), 1);
  }
  return solveParameters(m, base, 'machine', edits, control);
}
function edit(m, values, scope) {
  const output = change(m, values, scope);
  assert.equal(output.error, '');
  validateModel(output.model);
  return output;
}

await test('the shipped library, projects and replays contain only M4 and R9', () => {
  const base = new URL('../public/primitive-cases/', import.meta.url);
  assert.deepEqual(
    primitiveCases.map((c) => c.id),
    ['pump', 'r9'],
  );
  assert.deepEqual(
    readdirSync(base).sort(),
    ['pump', 'r9'].flatMap((id) =>
      ['adify.json', 'jpg', 'mp4', 'vtt'].map((ext) => id + '.' + ext),
    ),
  );
  for (const c of primitiveCases) {
    const data = JSON.parse(
      readFileSync(new URL(c.id + '.adify.json', base), 'utf8'),
    );
    // Avoid generating a multi-megabyte diff if the shipped film is stale.
    assert.ok(
      isDeepStrictEqual(data.project, JSON.parse(JSON.stringify(c.project))),
      c.id + ' replay must match its generator',
    );
    const cues = readFileSync(new URL(c.id + '.vtt', base), 'utf8').match(
      / --> /g,
    );
    assert.equal(cues.length, c.project.snapshots.length);
  }
  assert.deepEqual(
    [pump.parts.length, r9.parts.length, pump.groups.length, r9.groups.length],
    [2160, 1483, 34, 26],
  );
});

await test('all dedicated controls solve at both bounds, keep IDs and reject out-of-range values', () => {
  for (const [m, total] of [
    [pump, 23],
    [r9, 14],
  ]) {
    const before = JSON.stringify(m),
      ds = driversFor(m);
    assert.equal(new Set(ds.map((d) => d.id)).size, ds.length);
    assert.equal(ds.filter((d) => d.section).length, total);
    for (const d of ds.filter((d) => d.section)) {
      assert.throws(() => drive(m, d, d.max + 1));
      if (d.repeat) assert.throws(() => drive(m, d, d.min + 0.5));
      for (const value of [d.min, d.max]) {
        const next = drive(m, d, value);
        validateModel(next);
        const read = param(next, d.id);
        assert.ok(read, d.id);
        near(read.value, value);
        assert.equal(read.targets[0], d.targets[0]);
        assert.equal(
          next.groups.flatMap((g) => g.partIds).length,
          next.parts.length,
        );
      }
    }
    assert.equal(JSON.stringify(m), before);
  }
});

await test('pump stage count and pitch extend the train, skid and ties, without translating the inlet', () => {
  const before = resolveParts(pump.parts);
  const values = {
    'stage-length': 0.62,
    'stage-count': 6,
    'motor-length': 3.68,
    'bed-width': 3.9,
  };
  const { model, world } = edit(pump, values);
  const dx = 6 * 0.62 - 4 * 0.58;
  const x = (w, n) => find(w, n).position[0];
  near(x(world, '吸入段铸壳'), x(before, '吸入段铸壳'));
  near(x(world, '压出段铸壳') - x(before, '压出段铸壳'), dx);
  near(x(world, '驱动端止口') - x(before, '驱动端止口'), dx);
  near(x(world, '风扇防护筒') - x(before, '风扇防护筒'), dx + 0.43);
  near(find(world, '穿心拉杆 01').size[1], 4.6 + dx);
  near(find(world, '通长安装板').size[0], 13.2 + dx + 0.43);
  near(x(world, '通长安装板') - find(world, '通长安装板').size[0] / 2, -6.6);
  near(find(world, '电机左垫铁').size[2], 3.9 - 0.44);
  for (let i = 2; i <= 6; i++)
    near(
      x(world, '第' + i + '级中段泵壳') -
        x(world, '第' + (i - 1) + '级中段泵壳'),
      0.62,
    );
  assert.match(model.name, /六级/);
  assert.equal(model.parts.length, 2422);
  assert.equal(model.groups.find((g) => g.id === 'stages').partIds.length, 30);
  const reduced = edit(model, { 'stage-count': 2 });
  assert.equal(reduced.model.parts.length, 1898);
  assert.equal(
    find(reduced.world, '压出段铸壳').relation.parentId,
    find(reduced.world, '第2级中段泵壳').id,
  );
  assert.equal(unitFor(param(reduced.model, 'stage-count')), '级');
  const exported = commitSnapshot(
    pumpCase.project,
    pumpCase.project.snapshots.at(-1).id,
    model,
    '组合调节',
    '六级',
  );
  const doc = parseProject(JSON.parse(JSON.stringify(exported)));
  assert.equal(param(head(doc), 'stage-count').value, 6);
  assert.equal(pumpCase.project.snapshots.length, 11);
});

await test('paired flange patterns, cooling ribs and the pressure dial follow their actual local axes', () => {
  const { model, world } = edit(pump, {
    'inlet-diameter': 1.08,
    'inlet-bolts': 12,
    'inlet-pcd': 1.49,
    'inlet-flange': 0.26,
    'outlet-bolts': 6,
    'motor-fins': 40,
    'motor-rib-height': 0.25,
    'gauge-height': 0.9,
    'gauge-diameter': 1.02,
    'needle-angle': -50,
  });
  near(find(world, '吸入法兰').size[0], 1.74);
  near(
    find(world, '吸入突面').position[2] -
      find(resolveParts(pump.parts), '吸入突面').position[2],
    0.065,
  );
  const washers = world.filter((p) => p.name.startsWith('吸入法兰垫圈'));
  assert.equal(washers.length, 12);
  const flange = find(world, '吸入法兰');
  for (const p of washers) {
    near(
      Math.hypot(
        p.position[0] - flange.position[0],
        p.position[1] - flange.position[1],
      ),
      0.745,
    );
    const bolt = world.find((s) => s.relation?.parentId === p.id);
    assert.match(bolt.name, /吸入法兰螺栓/);
    near(bolt.position[0], p.position[0]);
    near(bolt.position[1], p.position[1]);
  }
  assert.equal(
    model.groups.find((g) => g.id === 'discharge').partIds.length,
    19,
  );
  assert.equal(model.groups.find((g) => g.id === 'suction').partIds.length, 31);
  assert.equal(world.filter((p) => p.name.startsWith('轴向散热筋')).length, 40);
  const gauge = find(world, '压力表壳'),
    pointer = find(world, '指针');
  near(gauge.position[1], 4.559 + 0.9 - 0.573 + (1.02 - 0.814) / 2);
  near(
    (Math.atan2(
      pointer.position[0] - gauge.position[0],
      pointer.position[1] - gauge.position[1],
    ) *
      180) /
      Math.PI,
    -50,
  );
  assert.ok(change(pump, { 'inlet-pcd': 1.3, 'inlet-diameter': 1.22 }).error);
});

await test('M4 has actual open inlet and discharge rings at every driven seal face', () => {
  const { world } = edit(pump, {
    'inlet-diameter': 1.11,
    'outlet-diameter': 0.91,
    'outlet-flange': 0.28,
  });
  for (const [side, diameter] of [
    ['吸入', 1.11],
    ['压出', 0.91],
  ]) {
    const run = [
      '接管',
      '根部圆台',
      '管颈箍',
      '法兰',
      '突面',
      '内孔衬圈',
      '流道唇口',
    ].map((name) => find(world, side + name));
    const geometries = studioGeometry(run);
    for (const part of run) {
      near(part.size[0] * part.surface.bore, diameter - 0.233);
      const mesh = new Mesh(geometries.get(part.id));
      const ray = (x) =>
        new Raycaster(
          new Vector3(x, 2, 0),
          new Vector3(0, -1, 0),
        ).intersectObject(mesh);
      assert.equal(ray(0).length, 0, part.name + ' bore must be clear');
      assert.ok(
        ray((1 + part.surface.bore) / 4).length,
        part.name + ' needs a solid rim',
      );
      mesh.material.dispose();
    }
    for (const g of new Set(geometries.values())) g.dispose();
  }
});

await test('M4 clones complete hydraulic subassemblies and maintains concentric bearings and phase', () => {
  const { model, world } = edit(pump, {
    'stage-count': 8,
    'stage-length': 0.66,
    'impeller-angle': 32,
    'impeller-diameter': 1.29,
    'winding-diameter': 0.063,
    'fan-pitch': 33,
  });
  assert.equal(model.groups.length, 38);
  for (let i = 1; i <= 8; i++) {
    const group = model.groups.find((g) => g.id === 'hydraulic-' + i);
    assert.equal(group.partIds.length, 126);
    const stage = find(world, '第' + i + '级中段泵壳');
    const local = world.filter((p) => group.partIds.includes(p.id));
    assert.equal(local.filter((p) => p.name.includes('后弯叶片')).length, 49);
    assert.equal(local.filter((p) => p.name.includes('扩压导叶')).length, 55);
    assert.ok(
      local.every(
        (p) =>
          group.partIds.includes(p.relation.parentId) ||
          p.relation.parentId === stage.id,
      ),
    );
    const shaft = find(local, '第' + i + '级泵轴段');
    near(shaft.size[1], 0.66);
    shaft.position.forEach((v, j) => near(v, stage.position[j]));
    near(find(local, '第' + i + '级叶轮前盖板').size[0], 1.29);
    near(find(model.parts, '第' + i + '级叶轮轮毂').rotation[1], 32);
  }
  assert.equal(
    world.filter((p) => p.name.includes('端绕组 ') && p.size[0] === 0.063)
      .length,
    288,
  );
  const again = edit(edit(model, { 'stage-count': 2 }).model, {
    'stage-count': 4,
  }).model;
  assert.equal(again.parts.length, pump.parts.length);
  assert.equal(again.groups.length, pump.groups.length);
  assert.equal(
    new Set(again.groups.flatMap((g) => g.partIds)).size,
    again.parts.length,
  );
  const group = again.groups.find((g) => g.id === 'hydraulic-2');
  const single = edit(again, { 'impeller-angle': -45 }, group.partIds).model;
  near(find(single.parts, '第2级叶轮轮毂').rotation[1], -45);
  near(find(single.parts, '第1级叶轮轮毂').rotation[1], 32);
});

await test('refuse to delete custom dependent components when resizing existing patterns', () => {
  for (const [name, id] of [
    ['第4级中段泵壳', 'stage-count'],
    ['第4级后弯叶片 01 · 05', 'stage-count'],
    ['压出法兰螺栓 02', 'outlet-bolts'],
    ['轴向散热筋 01', 'motor-fins'],
  ]) {
    const p = find(pump.parts, name);
    const extra = makePart('box', {
      relation: { parentId: p.id, type: 'attach' },
    });
    assert.equal(
      param({ ...pump, parts: [...pump.parts, extra] }, id),
      undefined,
    );
  }
});

await test('R9 resamples both fin shoulders, mirrors covers and keeps the pipe centreline fixed', () => {
  const settings = {
    'fin-thickness': 0.026,
    pitch: 0.072,
    'fin-extension': 0.084,
    bore: 1.2,
    repeat: 12,
    'rocker-angle': 23,
    'duct-diameter': 0.5,
    'ignition-diameter': 0.075,
  };
  const { model, world } = edit(r9, settings);
  assert.equal(model.parts.length, 1429);
  for (let i = 1; i <= 9; i++) {
    const row = model.parts.filter((p) =>
      p.name.startsWith('气缸 ' + i + ' · 散热片 '),
    );
    assert.equal(row.length, 12);
    near(row.at(-1).position[1] - row[0].position[1], 11 * 0.072);
    near(find(world, row[0].name).size[0], 1.368);
    near(find(world, row.at(-1).name).size[0], 1.618);
    near(find(model.parts, '气缸 ' + i + ' · 左摇臂罩').rotation[2], 23);
    near(find(model.parts, '气缸 ' + i + ' · 右摇臂罩').rotation[2], -23);
  }
  const before = resolveParts(r9.parts);
  for (const p of world.filter((p) => p.surface?.sweep === 'path-0')) {
    near(p.size[0], 0.5);
    assert.deepEqual(p.position, find(before, p.name).position);
  }
  near(find(world, '弯管 1 · 管箍 1').size[0], 0.533);
  near(find(world, '点火引线 1 · 管段 1').size[0], 0.075);
  assert.ok(change(r9, { repeat: 30, pitch: 0.054 }).error);
  const reversed = edit(
    r9,
    Object.fromEntries(Object.entries(settings).reverse()),
  );
  assert.deepEqual(reversed.model, model);
});

await test('isolated groups and a one-cylinder copy keep local drivers without touching other cylinders', () => {
  const g = r9.groups.find((g) => g.id === 'c0');
  const { model } = edit(r9, { bore: 1.2, 'rocker-angle': 25 }, g.partIds);
  assert.deepEqual(
    model.parts.filter((p) => !g.partIds.includes(p.id)),
    r9.parts.filter((p) => !g.partIds.includes(p.id)),
  );
  const plan = planScope(r9, { kind: 'groups', ids: [g.id] }, 'detail');
  const copy = prepareScope(r9, plan, 85, true);
  assert.equal(param(copy, 'repeat').value, 18);
  const count = param(copy, 'repeat');
  assert.throws(
    () => previewPlan(copy, count, { ...defaultDial(count), value: 20 }, 85),
    /上限/,
  );
  assert.equal(
    previewPlan(copy, count, { ...defaultDial(count), value: 20 }, 87).model
      .parts.length,
    87,
  );
  const control = previewPlan(
    copy,
    param(copy, 'pitch'),
    { id: 'pitch', value: 0.0542, min: 0.05, max: 0.057 },
    85,
  ).control;
  assert.match(change(copy, { repeat: 12 }, [], control).error, /超出确认范围/);
});

await test('drafts use the recorded unit, support per-property undo and cannot override the same driver silently', () => {
  const base = resolveParts(pump.parts);
  const pitch = param(pump, 'stage-length'),
    count = param(pump, 'stage-count');
  let inputs = updateEdits([], pitch, [], '62', 100);
  inputs = updateEdits(inputs, count, [], '5', 1);
  const preview = solveParameters(pump, base, 'machine', inputs);
  assert.equal(preview.error, '');
  near(param(preview.model, 'stage-length').value, 0.62);
  inputs = updateEdits(inputs, count, [], null, 1);
  const undo = solveParameters(pump, base, 'machine', inputs);
  assert.equal(param(undo.model, 'stage-count').value, 4);
  assert.equal(param(undo.model, 'stage-length').value, 0.62);
  assert.ok(change(pump, { 'motor-length': 3.5, axis1: 3.36 }).error);
});
