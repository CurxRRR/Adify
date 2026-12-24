import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  designCategories,
  parseProject,
  resolveParts,
  validateModel,
} from '../lib/primitive-model.ts';
import { families, recipeFor } from '../lib/pattern-catalog.ts';
import { buildPattern } from '../lib/pattern-geometry.ts';
import {
  planDesign,
  continueDesign,
  adjustOption,
  projectFromOption,
  designQuality,
  isPatternRequest,
  usesCurrentModel,
  resumeDesign,
} from '../lib/pattern-design.ts';
import { parsePatternResponse } from '../lib/pattern-proposal.ts';
import { drive, changedParts } from '../lib/design-drivers.ts';
import { driversFor } from '../lib/modeling-plan.ts';
import { localReply } from '../lib/workbench-commands.ts';
import { categoryOf } from '../lib/design-study.ts';
import { parseDocument } from '../lib/primitive-library.ts';
const head = (project) => project.snapshots.at(-1).model;
const shape = (m) =>
  JSON.stringify(
    resolveParts(m.parts).map((p) => [p.kind, p.size, p.position, p.rotation]),
  );
const expected = {
  pump: ['中段级数', 6, /泵轴段$/, 6],
  r9: ['每缸散热片数', 16, / · 散热片 /, 144],
  agv: ['轴距', 3.2, /橡胶轮 /, 4],
  scout: ['桅杆高度', 2.8, /镜片 /, 3],
  hall: ['排架榀数', 6, /钢柱 /, 12],
  louver: ['开启角', 35, /遮阳叶片 /, 12],
  shelf: ['层数', 5, /层板 \d+$/, 4],
  desk: ['抽屉数量', 3, /抽屉 /, 3],
  power: ['鳍片数量', 14, /鳍片 /, 14],
  ring: ['灯珠数量', 24, /透镜 /, 24],
  band: ['扣位个数', 9, /扣位衬圈 /, 9],
  optics: ['镜心距', 2.56, /镜圈 /, 2],
  jar: ['防滑筋数', 32, /防滑筋 /, 32],
  tray: ['瓶组列数', 5, /瓶体 /, 10],
  sculpt: ['螺旋层数', 18, /^悬片 \d+$/, 18],
  kinetic: ['叶片数量', 13, /放射叶片 /, 13],
  fixture: ['工位数量', 5, /工位滑座 /, 5],
  stand: ['基准高度', 3.2, /安装孔 .*六角栓/, 8],
  lamp: ['灯柱高度', 4.2, /散热筋 /, 24],
  chair: ['座面宽度', 2.3, /竖条 /, 6],
};
for (const category of designCategories)
  await test(
    'mode design · ' +
      category +
      ' · meaningful alternative shapes, constraint changes, complete replay and reload',
    () => {
      const tests = families.filter((f) => f.category === category);
      assert.ok(tests.length >= 2);
      for (const f of tests) {
        const plan = planDesign(f.prompt);
        assert.equal(plan.category, category);
        assert.equal(plan.options.length, 3);
        assert.equal(
          new Set(plan.options.map((o) => shape(o.model))).size,
          3,
          f.id,
        );
        const [label, value, pattern, count] = expected[f.id];
        for (const [index, o] of plan.options.entries()) {
          assert.equal(categoryOf(o.model), category);
          assert.ok(designQuality(o.model, o.steps).complete, f.id);
          assert.equal(
            o.drivers.find((d) => d.label === label)?.value,
            value,
            f.id,
          );
          assert.equal(
            o.model.parts.filter((p) => pattern.test(p.name)).length,
            count,
            f.id,
          );
          const project = projectFromOption(plan, index);
          const doc = parseDocument(JSON.parse(JSON.stringify({ project })));
          assert.equal(doc.project.snapshots.length, o.steps.length + 1);
          assert.equal(shape(head(doc.project)), shape(o.model));
          let last = 0;
          for (const snapshot of doc.project.snapshots.slice(1)) {
            assert.ok(snapshot.model.parts.length > last);
            validateModel(snapshot.model);
            last = snapshot.model.parts.length;
          }
          const m = head(doc.project),
            d = driversFor(m)[0];
          const changed = drive(m, d, d.value === d.min ? d.max : d.min);
          validateModel(changed);
          assert.ok(
            changedParts(resolveParts(m.parts), resolveParts(changed.parts))
              .size > 0,
            f.id,
          );
        }
        const old = shape(plan.options[0].model);
        const modified = continueDesign(plan, 0, '最后加装铭牌');
        assert.equal(modified.options[0].steps.at(-1).name, '铭牌');
        assert.equal(
          modified.options[0].steps.length,
          plan.options[0].steps.length + 1,
        );
        assert.equal(shape(plan.options[0].model), old);
        assert.equal(
          shape(
            continueDesign(
              modified,
              0,
              '移除第' + modified.options[0].steps.length + '步',
            ).options[0].model,
          ),
          old,
        );
      }
    },
  );
await test('NL process edits: reorder, change topology, insert, replace and preserve the new order after import', () => {
  const plan = planDesign('帮我设计一个宽 120 厘米，高1.8米，五层的蓝色书架');
  assert.deepEqual(plan.options[0].model.design.recipe.values, [5, 2.4, 3.6]);
  const newPlan = continueDesign(
    plan,
    1,
    '先安装背板，再安装侧板，层数改为七层，最后加装铭牌',
  );
  const o = newPlan.options[0];
  assert.match(o.steps[1].name, /背板/);
  assert.equal(o.model.design.recipe.values[0], 7);
  assert.equal(o.steps.length, 7);
  const project = projectFromOption(newPlan, 0);
  assert.match(project.snapshots[2].title, /背板/);
  const restored = parseProject(JSON.parse(JSON.stringify(project)));
  const more = planDesign('把铭牌换成加强筋', head(restored));
  assert.equal(more.options[0].steps.at(-1).name, '加强筋');
  assert.equal(
    more.options[0].model.groups.some((g) => g.name === '铭牌'),
    false,
  );
  const reparam = adjustOption(more.options[0], 'pattern-0', 6);
  assert.equal(
    reparam.model.groups.some((g) => g.name === '加强筋'),
    true,
  );
  assert.equal(
    reparam.model.parts.filter((p) => /^层板 \d+$/.test(p.name)).length,
    5,
  );
  assert.equal(reparam.steps[1].name, o.steps[1].name);
  assert.equal(plan.options[1].model.design.recipe.values[0], 5);
});
await test('unknown, inconsistent requirements, partial edits and out-of-order dependencies never write a partial design', () => {
  const plan = planDesign('五层书架'),
    before = JSON.stringify(plan.options[0].model);
  assert.throws(() => planDesign('做一个东西'), /具体对象/);
  assert.throws(
    () => planDesign('设计一台台式砂带机，包含底座、减振脚和工件托架'),
    /具体对象/,
  );
  assert.throws(
    () => planDesign('做一个五层书柜', undefined, 'machine'),
    /分类/,
  );
  assert.throws(() => planDesign('设计 29 层的书柜'), /层数/);
  assert.throws(
    () => continueDesign(plan, 0, '把第 2 步移到第 1 步前'),
    /依赖/,
  );
  assert.throws(
    () => continueDesign(plan, 0, '加装铭牌，然后删除底座'),
    /依赖/,
  );
  assert.throws(
    () => continueDesign(plan, 0, '加装铭牌，插入不存在的模块'),
    /暂时不能/,
  );
  assert.throws(() => projectFromOption(plan, 0, 2), /上限/);
  assert.equal(JSON.stringify(plan.options[0].model), before);
  assert.equal(isPatternRequest('帮我设计五层书架'), true);
  assert.equal(usesCurrentModel('帮我设计五层书架'), false);
  assert.equal(usesCurrentModel('把第 3 步移到第 2 步之前'), true);
  assert.equal(isPatternRequest('把泵改成六级，级距改为0.62 u', true), false);
  assert.equal(isPatternRequest('每缸散热片数改为 12 片', true), false);
  assert.equal(isPatternRequest('建立对照组', true), false);
  assert.equal(isPatternRequest('删除选中部件', true), false);
});
await test('parameter reruns preserve non-conflicting manual changes and protect extra attachments', () => {
  const model = buildPattern(
    families.find((f) => f.id === 'shelf'),
    recipeFor(families.find((f) => f.id === 'shelf')),
  );
  model.parts[0].color = '#ff0000';
  const edit = localReply(
    { model, ids: [] },
    '层数改为 7 层，柜体宽度改为 150 厘米',
  );
  assert.equal(edit.type, 'proposal');
  assert.equal(edit.model.parts[0].color, '#ff0000');
  assert.deepEqual(edit.model.design.recipe.values, [7, 3, 3.6]);
  const id = model.parts.find((p) => p.name === '层板 4').id;
  model.parts.push({
    ...model.parts[0],
    id: 'manual',
    name: '手工吊件',
    relation: { type: 'attach', parentId: id },
  });
  assert.throws(() => drive(model, driversFor(model)[0], 3));
});
await test('custom text geometry must be bounded, grouped, specific and have three different assemblies', () => {
  const shared = Array.from(
    { length: 5 },
    (_, i) =>
      '0|梁组' +
      i +
      '|横梁|box|0.3,0.2,2|0,' +
      i +
      ',0|0,0,0|#345567|5,0.35,0,0',
  );
  const rows = [
    '设计|architecture|展架',
    '方案|1|基本|一层',
    '方案|2|改良|两层',
    '方案|3|加高|三层',
    ...shared,
    ...[1, 2, 3].map(
      (i) => i + '|顶部|板|box|2,0.2,2|0,5,0|0,0,0|#314567|' + i + ',0,0.3,0',
    ),
    'END',
  ];
  const text = rows.join('\n'),
    plan = parsePatternResponse(text, '展架');
  assert.equal(plan.options.length, 3);
  assert.equal(plan.options[2].model.parts.length, 28);
  const saved = parseProject(
    JSON.parse(JSON.stringify(projectFromOption(plan, 1))),
  );
  const resumed = resumeDesign(head(saved), saved.build, '给我同类方案');
  assert.deepEqual(
    resumed.options.map((o) => o.title),
    ['改良', '基本', '加高'],
  );
  const changed = continueDesign(resumed, 0, '选择方案C，再加装加强筋');
  assert.deepEqual(
    changed.options.map((o) => o.model.parts.length),
    [32, 31, 30],
  );
  assert.throws(() => parsePatternResponse(text.slice(0, -3), '展架'));
  assert.throws(() =>
    parsePatternResponse(text.replace('5,0.35', '5000,0.35'), '展架'),
  );
  assert.throws(() =>
    parsePatternResponse(text.replace('3,0,0.3,0', '2,0,0.3,0'), '展架'),
  );
  assert.throws(() => parsePatternResponse('问题|请说明用途', 'x'), /用途/);
});
await test('mode commands insert, undo by omission, protect transitions and restore dimensional controls', () => {
  const original = planDesign('一个五层书架');
  const withFeet = continueDesign(original, 0, '在第2步后插入防滑脚垫');
  assert.equal(withFeet.options[0].steps[2].name, '防滑脚垫');
  const removed = continueDesign(withFeet, 0, '移除第3步');
  assert.equal(
    shape(original.options[0].model),
    shape(removed.options[0].model),
  );
  const cupboard = continueDesign(original, 0, '换成下柜双门');
  assert.equal(cupboard.options[0].model.design.recipe.variant, 2);
  const edit = localReply(
    { model: cupboard.options[0].model, ids: [] },
    '层数改为六层',
  );
  assert.equal(edit.type, 'proposal');
  assert.equal(edit.model.design.recipe.values[0], 6);
});
