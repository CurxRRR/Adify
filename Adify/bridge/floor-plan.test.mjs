import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateFloorPlanParameters } from './design-agent.mjs';
import { compileFloorPlan } from './floor-plan-geometry.mjs';
import { floorPlanFixture } from './fixtures/floor-plan.mjs';

const validate = value => validateFloorPlanParameters(value, { requireEvidence: true, referenceCount: 1 });
const drawing = value => compileFloorPlan(validate(value));

await test('the old photographed-plan draft cannot silently bypass the new evidence gate', async () => {
  const file = new URL('../../test-sample/室内平面图人工复核参数.json', import.meta.url);
  let old;
  try { old = JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; old = { version: 1 }; }
  assert.throws(() => validate(old.plan || old), /旧版参数/);
});

await test('source regression: 13350 total, 12950 visible segments and evidenced end faces, never an extra 600', () => {
  const plan = floorPlanFixture();
  plan.scale.overallWidth = 13.35;
  plan.dimensions[0].value = 13.35;
  plan.dimensions[0].end = [13.35, 0];
  plan.evidence.find(e => e.id === 'E_DX').text = '13350';
  plan.evidence.find(e => e.id === 'E_DX').printedValue = 13350;
  let cursor = 0.2;
  const values = [1.8, 0.2, 4.05, 1.15, 3.35, 0.2, 1.6, 0.6];
  const ids = values.map((value, i) => {
    const id = `S${i}`;
    plan.evidence.push({ id: `E_${id}`, imageIndex: 0, bounds: [0.1, 0.8, 0.9, 0.95], kind: 'printed-dimension', printedValue: value * 1000, text: String(value * 1000) });
    plan.dimensions.push({ ...plan.dimensions[0], id, kind: 'segment', start: [cursor, 0], end: [cursor + value, 0], value, evidenceIds: [`E_${id}`] });
    cursor += value;
    return id;
  });
  plan.dimensionChains = [{ id: 'BOTTOM', overallId: 'DX', segmentIds: ids, endOffsets: [] }];
  assert.throws(() => validate(plan), /12950.0 mm.*13350.0 mm/);
  plan.dimensionChains[0].endOffsets = [{ value: 0.2, evidenceIds: ['E_W'] }, { value: 0.2, evidenceIds: ['E_E'] }];
  assert.equal(validate(plan).dimensions[0].value, 13.35);
  plan.scale.overallWidth = 13.55;
  assert.throws(() => validate(plan), /overallWidth.*不符/);
  plan.scale.overallWidth = 13.35;
  plan.dimensionChains[0].segmentIds.push(ids.at(-1));
  assert.throws(() => validate(plan), /重复使用分段/);
});

await test('correct sums still fail if dimension extension lines overlap or drift', () => {
  const plan = floorPlanFixture();
  plan.dimensions.push(
    { ...plan.dimensions[0], id: 'A', kind: 'segment', value: 2, end: [2, 0] },
    { ...plan.dimensions[0], id: 'B', kind: 'segment', value: 2, start: [1.9, 0], end: [3.9, 0] },
  );
  plan.dimensionChains.push({ id: 'C', overallId: 'DX', segmentIds: ['A', 'B'], endOffsets: [] });
  assert.throws(() => validate(plan), /间隙或重叠/);
});

await test('overhead and handwritten evidence cannot be converted into confirmed walls/windows', () => {
  const plan = floorPlanFixture();
  plan.walls[0].evidenceIds = ['E_B1'];
  assert.throws(() => validate(plan), /印刷构件证据/);
  plan.walls[0].evidenceIds = ['E_S'];
  plan.evidence.find(item => item.id === 'E_D1').kind = 'handwritten';
  assert.throws(() => validate(plan), /印刷构件证据/);
  plan.openings[0].confidence = 'review';
  assert.equal(validate(plan).openings[0].confidence, 'review');
});

await test('evidence must point inside the actual reference and regions must retain real boundaries', () => {
  const plan = floorPlanFixture();
  plan.evidence[0].imageIndex = 1;
  assert.throws(() => validate(plan), /不存在的参考图/);
  plan.evidence[0].imageIndex = 0;
  plan.evidence[0].bounds = [0.3, 0.1, 0.2, 0.4];
  assert.throws(() => validate(plan), /证据位置/);
  plan.evidence[0].bounds = [0.1, 0.1, 0.2, 0.4];
  plan.regions[0].boundaryIds = ['missing-balcony-boundary'];
  assert.throws(() => validate(plan), /阳台与入户/);
});

await test('confirmed openings cannot overlap or cut beyond the wall', () => {
  const plan = floorPlanFixture();
  plan.openings.push({ ...plan.openings[0], id: 'D2', offsetFromWallStart: 1.2 });
  assert.throws(() => validate(plan), /洞口重叠/);
  plan.openings[1].offsetFromWallStart = 3.5;
  assert.throws(() => validate(plan), /超出宿主墙体/);
});

const horizontalAt = (geometry, y) => geometry.lines.filter(line => line.name.startsWith('WALL_') && Math.abs(line.start[1] - y) < 1e-7 && Math.abs(line.end[1] - y) < 1e-7);
const coversX = (lines, x) => lines.some(line => Math.min(line.start[0], line.end[0]) < x && Math.max(line.start[0], line.end[0]) > x);

await test('review or estimated openings preserve wall faces; only confirmed openings create gaps', () => {
  const plan = floorPlanFixture();
  assert.equal(coversX(horizontalAt(drawing(plan), 0), 1.5), false);
  for (const confidence of ['review', 'estimated']) {
    plan.openings[0].confidence = confidence;
    const result = drawing(plan);
    assert.equal(coversX(horizontalAt(result, 0), 1.5), true);
    assert.equal(result.arcs.length, 0);
    assert.ok(result.lines.some(line => line.name === 'REVIEW_OPENING_D1'));
  }
});

await test('hinge side and swing are honoured in all four combinations; unknown swing has no arc', () => {
  const plan = floorPlanFixture();
  for (const hingeAt of ['start', 'end']) for (const opensTo of ['left', 'right']) {
    Object.assign(plan.openings[0], { hingeAt, opensTo });
    const result = drawing(plan);
    const leaf = result.lines.find(line => line.name === 'DOOR_D1_LEAF');
    assert.equal(leaf.start[0], hingeAt === 'start' ? 1.1 : 1.9);
    assert.ok(Math.abs(leaf.end[1] - (opensTo === 'left' ? 0.9 : -0.7)) < 1e-8);
    assert.equal(result.arcs.length, 1);
  }
  plan.openings[0].hingeAt = 'unknown';
  const result = drawing(plan);
  assert.equal(result.arcs.length, 0);
  assert.equal(coversX(horizontalAt(result, 0), 1.5), false);
});

await test('wall junction union removes internal seams and duplicate curves without bridging passages', () => {
  const plan = floorPlanFixture();
  plan.openings = [];
  const result = drawing(plan);
  assert.deepEqual(result.bounds, { min: [0, 0], max: [4, 3] });
  const wallLines = result.lines.filter(line => line.name.startsWith('WALL_'));
  const keys = wallLines.map(line => JSON.stringify([line.start, line.end].sort((a, b) => a[0] - b[0] || a[1] - b[1])));
  assert.equal(new Set(keys).size, keys.length);
  // No short endpoint caps across the joined bottom-left corner.
  assert.equal(wallLines.some(line => line.start[0] === 0.1 && line.end[0] === 0.1), false);
  assert.ok(result.lines.some(line => line.name.startsWith('OVERHEAD_B1_')));
  assert.equal(wallLines.some(line => line.start[0] === 2 && line.end[0] === 2), false);
});

await test('dimensions use explicit wall-face endpoints, with independent top/right baselines', () => {
  const plan = floorPlanFixture();
  plan.evidence.push({ ...plan.evidence.find(e => e.id === 'E_DY'), id: 'E_RIGHT', printedValue: 3100, text: '3100' });
  plan.dimensions.push({ ...plan.dimensions[1], id: 'RIGHT', side: 'right', value: 3.1, start: [4, 0], end: [4, 3.1], evidenceIds: ['E_RIGHT'] });
  const result = drawing(plan);
  assert.equal(result.dimensions.find(d => d.name === 'DIM_DX').value, 4);
  assert.deepEqual(result.dimensions.find(d => d.name === 'DIM_DX').start, [0, 0]);
  assert.equal(result.dimensions.find(d => d.name === 'DIM_RIGHT').value, 3.1);
  assert.equal(result.dimensions.find(d => d.name === 'DIM_DY').value, 3);
});

await test('matching fabricated endpoints cannot override a different printed reading', () => {
  const plan = floorPlanFixture();
  plan.dimensions[0].end = [4.2, 0];
  plan.dimensions[0].value = 4.2;
  plan.scale.overallWidth = 4.2;
  assert.throws(() => validate(plan), /printedValue 不符/);
});

await test('using outer-face dimensions as centerline spans is rejected before drawing', () => {
  const plan = floorPlanFixture();
  for (const wall of plan.walls) for (const p of [wall.start, wall.end]) if (p[0] === 3.9) p[0] = 4.1;
  assert.throws(() => drawing(plan), /墙外边线范围 4200.0 mm.*中心线和半墙厚/);
});
