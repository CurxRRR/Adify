import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { studioGeometry } from '../lib/primitive-studio.ts';
import {
  commitSnapshot, createProject, dissolveGroup, getLineage, makePart, parseProject, removeModelParts,
  removeParts, resolveParts, saveGroup, setRelation, translateGroup, validateModel,
} from '../lib/primitive-model.ts';

const close = (actual, expected) => expected.forEach((value, i) => {
  assert.ok(Math.abs(actual[i] - value) < 1e-8, `expected ${expected}, got ${actual}`);
});

await test('studio preserves editable tube sections and never bridges a gap after an edit', () => {
  const surface = { finish: 'oxide', sweep: 'manifold' };
  const pieces = [0, 1].map(i => makePart('cylinder', {
    surface, position:[0, i, 0], size:[.4, 1, .4],
  }));
  const before = JSON.stringify(pieces);
  const geometry = studioGeometry(pieces);
  assert.equal(geometry.size, 2);
  for (const part of pieces) {
    const tube = geometry.get(part.id);
    assert.equal(tube.type, 'BufferGeometry');
    tube.computeBoundingBox();
    assert.ok(Math.abs(tube.boundingBox.min.y + .5) < 1e-5);
    assert.ok(Math.abs(tube.boundingBox.max.y - .5) < 1e-5);
    tube.dispose();
  }
  assert.equal(JSON.stringify(pieces), before);
  pieces[1].position[0] = 4;
  const separated = studioGeometry(pieces);
  assert.equal(separated.get(pieces[0].id).type, 'LatheGeometry');
  for (const shape of new Set(separated.values())) shape.dispose();
  const project = createProject('Tube');
  const next = commitSnapshot(project, project.snapshots[0].id, {name:'Tube',parts:pieces},'Assembly','Two sections');
  assert.deepEqual(parseProject(next).snapshots.at(-1).model.parts[0].surface, surface);
  for (const invalid of [{finish:'unknown'}, {finish:'cast', bevel:-1}, {finish:'enamel', sweep:2}]) {
    assert.throws(() => validateModel({name:'Invalid',parts:[{...pieces[0],surface:invalid}]}), /渲染参数/);
  }
});

await test('M4 industrial case: replay, assembly references and independently movable gauge', () => {
  const doc = JSON.parse(readFileSync(new URL('../public/primitive-cases/pump.adify.json', import.meta.url), 'utf8'));
  const project = parseProject(doc.project);
  const last = project.snapshots.at(-1);
  const steps = getLineage(project, last.id);
  assert.equal(steps.length, 11);
  for (const {model} of steps) {
    assert.deepEqual(model.groups?.flatMap(g => g.partIds) ?? [], model.parts.map(p => p.id));
    resolveParts(model.parts);
  }
  const world = resolveParts(last.model.parts);
  assert.equal(world.length, 2160);
  assert.equal(last.model.groups.length, 34);
  const meter = new Set(last.model.groups.find(g => g.id === 'meter').partIds);
  const moved = resolveParts(translateGroup(last.model, 'meter', [0, .25, 0]).parts);
  moved.forEach(({ id, position }, index) => {
    const [x, y, z] = world[index].position;
    close(position, [x, y + (meter.has(id) ? .25 : 0), z]);
  });
});
const start = makePart('box', { id: 'base', size: [8, 2, 4], position: [10, 1, 0] });
const column = makePart('cylinder', {
  id: 'column', size: [2, 4, 2], position: [0, 0, 0], relation: { type: 'stack', parentId: start.id },
});
const lamp = makePart('sphere', {
  id: 'lamp', size: [1, 1, 1], position: [0, 0, 0], relation: { type: 'side', parentId: column.id },
});

await test('group edits preserve prior revisions and prune only deleted members', () => {
  const root = createProject('台灯','demo','root');
  const model = { name:'台灯', parts:[start,column,lamp] };
  const grouped = saveGroup(model,{ id:'body', name:' Body ', partIds:['base','column'] });
  const revised = saveGroup(grouped,{ id:'body', name:'灯具上部', partIds:['column','lamp'] });
  const p = commitSnapshot(root, 'root', grouped, '分组', '底座连接组。', 'one');
  const q = commitSnapshot(p, 'one', revised, '编辑群组', '选择上部。', 'two');
  assert.deepEqual(removeModelParts(revised,['column','lamp']).groups, []);
  assert.deepEqual(dissolveGroup(revised,'body').parts, model.parts);
  assert.deepEqual(grouped.groups[0],{ id:'body', name:'Body', partIds:['base','column'] });
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(q))), q);
  assert.equal(parseProject(root).snapshots[0].model.groups, undefined);
  const third = commitSnapshot(q, 'two', { ...revised, parts:removeParts(revised.parts,['column']) }, '移除', '删除灯柱。');
  assert.deepEqual(third.snapshots.at(-1).model.groups[0].partIds,['lamp']);
  assert.deepEqual(q.snapshots.at(-1).model.groups[0].partIds,['column','lamp']);
  for (const partIds of [[], ['missing'], ['base','base']]) assert.throws(() => saveGroup(model,{ id:'x', name:'错误', partIds }));
  assert.throws(() => validateModel({ ...model, groups:[grouped.groups[0],grouped.groups[0]] }));
});

await test('group translation in world axes inherits unselected intermediates without applying nested motion twice', () => {
  const base = { ...start, rotation:[27,-15,65] };
  const ring = makePart('torus',{ id:'ring', position:[1,2,3], relation:{ type:'attach', parentId:'lamp' } });
  const model = saveGroup({ name:'Lamp', parts:[ring,lamp,column,base] },{ id:'optics', name:'光学总成', partIds:['column','ring'] });
  const before = resolveParts(model.parts);
  const after = translateGroup(model,'optics',[3,-2,1]);
  const solved = resolveParts(after.parts);
  before.forEach((part,i) => {
    const delta = part.id === 'base' ? [0,0,0] : [3,-2,1];
    close(solved[i].position,part.position.map((n,j) => n + delta[j]));
    close(solved[i].rotation,part.rotation);
    assert.deepEqual(solved[i].relation,part.relation);
  });
  assert.deepEqual(after.parts[0].position,ring.position);
  assert.throws(() => translateGroup(model,'optics',[0,NaN,0]));
});

await test('positions follow a chain of anchors in parent space, independent of array order', () => {
  const parts = [lamp, column, start];
  close(resolveParts(parts)[0].position, [11.5, 4, 0]);
  const rotated = { ...start, rotation: [0, 0, 90] };
  const world = resolveParts([lamp, column, rotated]);
  close(world[0].position, [7, 2.5, 0]);
  close(world[1].rotation, [0, 0, 90]);
  assert.deepEqual(column.position, [0, 0, 0]);
});

await test('dimensions recalculate from evaluated parent dimensions and move both ends of a stack', () => {
  const plate = { ...start, parametric: true, formulas: { w: 'baseW * 1.25', h: 'baseH * 2' } };
  const support = { ...column, parametric: true, formulas: { h: '(parentW - baseW) / 2 + -.5', d: 'baseD * +1e-1' } };
  const cap = { ...lamp, parametric: true, formulas: { w: 'parentH / 7' } };
  const world = resolveParts([cap, support, plate]);
  close(world[1].size, [2, 3.5, .2]);
  close(world[1].position, [10, 4.75, 0]);
  close(world[0].size, [.5, 1, 1]);
  close(world[0].position, [11.25, 4.75, 0]);
  const wider = resolveParts([cap, support, { ...plate, size: [16, 2, 4] }]);
  close(wider[1].size, [2, 8.5, .2]);
  assert.deepEqual(support.size, [2, 4, 2]);
});

await test('a rotated solid uses its actual supporting extent rather than its unrotated height', () => {
  const horizontal = { ...column, rotation: [0, 0, 90], size: [2, 10, 2] };
  const world = resolveParts([start, horizontal]);
  close(world[1].position, [10, 3, 0]); // top of base at 2, plus cylinder radius 1
  const original = { ...horizontal, relation: null, position: [7, 8, 9] };
  const linked = setRelation([start, original], original.id, { type: 'stack', parentId: start.id }, true);
  close(resolveParts(linked)[1].position, original.position);
});

await test('reparenting can snap or retain world pose; cycles and missing targets fail atomically', () => {
  const parts = [start, column, lamp, makePart('box', { id: 'other', position: [-3, 4, 0], rotation: [17, -20, 41] })];
  const relation = { type: 'attach', parentId: 'other' };
  const linked = setRelation(parts, 'column', relation, true);
  const world = resolveParts(linked);
  close(world[1].position, [10, 4, 0]);
  close(world[1].rotation, [0, 0, 0]);
  close(world[2].position, [11.5, 4, 0]);
  close(resolveParts(setRelation(parts, 'column', relation))[1].position, [-3, 4, 0]);
  assert.throws(() => setRelation(parts, 'base', { type: 'side', parentId: 'lamp' }), /下级/);
  assert.throws(() => setRelation(parts, 'base', { type: 'side', parentId: 'missing' }), /不存在/);
  assert.equal(parts[0].relation, null);
});

await test('unlink/delete preserves surviving geometry, baking expressions that require a removed parent', () => {
  const parts = [start, { ...column, parametric: true, formulas: { h: 'parentW + 2' } }, lamp];
  const expected = resolveParts(parts);
  for (const result of [setRelation(parts, 'column', null), removeParts(parts, ['base'])]) {
    validateModel({ name: '台灯', parts: result });
    const solved = resolveParts(result);
    for (const id of ['column', 'lamp']) {
      const wanted = expected.find(part => part.id === id);
      const actual = solved.find(part => part.id === id);
      close(actual.position, wanted.position);
      close(actual.size, wanted.size);
    }
    assert.equal(result.find(part => part.id === 'column').formulas, undefined);
  }
});

await test('reject malformed, invalid or unbound expressions rather than creating a broken snapshot', () => {
  for (const w of ['parentW', 'basew', '1/0', '1 - 2', '1 2', '(2+3', '2 +', 'Math.max(2, 3)', 'baseW.toString()', 'constructor']) {
    const malformed = { ...start, parametric: true, formulas: { w } };
    assert.throws(() => validateModel({ name: '台灯', parts: [malformed] }), undefined, w);
  }
  assert.throws(() => validateModel({ name: '台灯', parts: [{ ...start, formulas: { w: '2' } }] }), /参数化/);
});

await test('a revision captures its own geometry and explanation, and a new branch does not truncate any earlier step', () => {
  const project = createProject('台灯', 'lamp-project', 'root');
  const edited = { name: '台灯', parts: [structuredClone(start)] };
  const first = commitSnapshot(project, 'root', edited, '制作底座', '以方体作为承载底座。', 'a');
  edited.parts[0].size[0] = 25;
  const second = commitSnapshot(first, 'a', edited, '加宽', '修改底座宽度。', 'b');
  const fork = commitSnapshot(second, 'a', { name: '分支台灯', parts: [start, column] }, '加入灯杆', '在原始底座上叠放灯杆。', 'c');
  assert.equal(project.snapshots.length, 1);
  assert.equal(first.snapshots[1].model.parts[0].size[0], 8);
  assert.equal(second.snapshots[2].model.parts[0].size[0], 25);
  assert.deepEqual(getLineage(fork, 'c').map(step => step.id), ['root', 'a', 'c']);
  assert.deepEqual(getLineage(fork, 'b').map(step => step.id), ['root', 'a', 'b']);
  const serialized = JSON.parse(JSON.stringify(fork));
  assert.deepEqual(parseProject(serialized), fork);
  serialized.snapshots[1].parentId = 'c';
  assert.throws(() => parseProject(serialized), /演进|派生/);
  assert.throws(() => commitSnapshot(fork, 'not-found', edited, '修改', '说明'), /不存在/);
  assert.throws(() => commitSnapshot(fork, 'a', edited, '修改', '说明', 'a'), /重复/);
});
