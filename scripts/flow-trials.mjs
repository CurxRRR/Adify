// Offline verification workbench. The normal app catalogue remains M4 and R9.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import { scenarios, runScenario } from './fixtures/flow-scenarios.mjs';
import { profiles, categoryOf, num } from '../lib/design-study.ts';
import { parseDocument } from '../lib/primitive-library.ts';
import { evaluateFlow } from '../lib/model-flow.ts';
import { resolveParts } from '../lib/primitive-model.ts';
import { assemblySteps, makeSteps, packages } from '../lib/design-process.ts';

const output = resolve(process.argv[2] || 'outputs/flow/lab');
await mkdir(join(output, 'projects'), { recursive: true });
const trials = [];
const rows = [
  [
    '编号',
    '大类',
    '场景',
    '主参数',
    '修改前',
    '修改后',
    '修改前素体',
    '修改后素体',
    '结果外廓 X/Y/Z (u)',
    '节点数',
    '创建步骤',
    '制造分组',
    '装配阶段',
    '包装组',
    '几何检查',
    '测试状态',
  ],
];
for (const s of scenarios) {
  const { document, before, after } = runScenario(s);
  const doc = parseDocument(JSON.parse(JSON.stringify(document)));
  const restored = evaluateFlow(doc.flow, doc.project).get(doc.flow.output);
  assert.deepEqual(
    JSON.parse(JSON.stringify(restored.model.parts)),
    JSON.parse(JSON.stringify(after.model.parts)),
  );
  const m = doc.project.snapshots.at(-1).model;
  assert.equal(categoryOf(m), s.category);
  const world = resolveParts(m.parts);
  const assembly = assemblySteps(m, s.category),
    make = makeSteps(m, s.category);
  const packed = packages(m, world, profiles[s.category].split, 0.05, 0.02);
  for (const groups of [assembly, make, packed]) {
    const members = groups.flatMap((g) => g.ids);
    assert.equal(members.length, world.length);
    assert.equal(new Set(members).size, world.length);
  }
  const category = profiles[s.category].title,
    knob = s.graph.nodes.find((n) => n.id === 'v').name;
  const trial = {
    id: s.id,
    title: s.title,
    category,
    knob,
    check: s.check,
    base: s.base,
    target: s.target,
    doc,
  };
  trials.push(trial);
  await writeFile(
    join(output, 'projects', s.id + '-' + s.title + '.adify.json'),
    JSON.stringify(doc),
  );
  rows.push([
    s.id,
    category,
    s.title,
    knob,
    s.base,
    s.target,
    before.model.parts.length,
    world.length,
    after.frame.size.map(num).join(' × '),
    doc.flow.nodes.length,
    doc.project.snapshots.length - 1,
    make.length,
    assembly.length,
    packed.length,
    s.check,
    '通过',
  ]);
  console.log(s.id, category, s.title, world.length);
}
for (const { title } of Object.values(profiles))
  assert.equal(trials.filter((t) => t.category === title).length, 2);
const base = await readFile('dist-product/portable/Adify.html', 'utf8');
const inline = JSON.stringify(trials).replaceAll('<', '\\u003c');
const lab = base
  .replace(/<title>.*?<\/title>/, '<title>Adify · 九类专业场景验证</title>')
  .replace(
    '<body data-starter="pump">',
    () =>
      '<body data-starter="lab"><script id="flow-trials" type="application/json">' +
      inline +
      '</script>',
  );
assert.ok(lab.includes('id="flow-trials"'));
await writeFile(join(output, 'Adify-Flow-Lab.html'), lab);
const csv = rows
  .map((r) =>
    r.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(','),
  )
  .join('\r\n');
await writeFile(join(output, '场景验证.csv'), '\ufeff' + csv + '\r\n');
await writeFile(
  join(output, '使用说明.txt'),
  '\ufeff' +
    [
      'Adify · 参数化建模链路 / 9 类，18 个专业场景',
      '打开 Adify-Flow-Lab.html，在顶部选择场景。测试台独立运行，不需要网络，正式案例库仍只有 M4 和 R9。',
      '每个场景已设为测试后的目标值。点蓝色参数节点，在属性栏把数值改回顶部的起始值，再恢复目标值，对比两个状态。右侧可以旋转结果，双击模型节点可定位。',
      '绿色为模型线；蓝色虚线传递参数，可取外廓、数量或具体输入值。拖动端口改接，或者在节点属性中选输入来源。灰色虚线只说明历史派生，不参与运算。',
      '右下角保存的是指定输出，不是临时选中的节点。保存后点「返回视窗」，用底部时间轴回放。从导出菜单可另存完整链路，或只导出上游分支的回放工程。',
      '选别的测试场景前，请导出需要带走的改动。projects 里的工程可从标准工作台「建模案例与工程 → 导入工程」打开，再点「创作画布」。',
      '场景验证.csv 记录基准/目标值、外廓、节点、几何断言和工序覆盖；测试只验证几何与依赖关系，不验证承载、气动、散热、人体工学或真实工艺性能。',
    ].join('\r\n'),
);
