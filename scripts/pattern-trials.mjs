// Generate the separate offline pattern lab. The main catalog remains M4 + R9.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { families } from '../lib/pattern-catalog.ts';
import {
  planDesign,
  projectFromOption,
  designQuality,
  continueDesign,
} from '../lib/pattern-design.ts';
import { designCategories, resolveParts } from '../lib/primitive-model.ts';
import { parseDocument } from '../lib/primitive-library.ts';
import { profiles } from '../lib/design-study.ts';
import { drive, changedParts } from '../lib/design-drivers.ts';
import { driversFor } from '../lib/modeling-plan.ts';

const out = resolve(process.argv[2] || 'outputs/patterns/lab');
const projects = join(out, 'projects');
await mkdir(projects, { recursive: true });
const rows = [
  [
    '编号',
    '分类',
    '自然语言输入',
    '方案',
    '素体',
    '群组',
    '创建步骤',
    '调参项',
    '有关联的部件',
    '有公式的部件',
    '验证参数',
    '原值',
    '试调值',
    '联动变化数',
    '导出重读',
    '创建过程',
    '调参校验',
  ],
];
const manifest = [];
for (const [i, category] of designCategories.entries()) {
  const items = families.filter((f) => f.category === category);
  assert.ok(items.length >= 2);
  for (const [j, family] of items.entries()) {
    const id = String(i + 1).padStart(2, '0') + String.fromCharCode(65 + j);
    const plan = planDesign(family.prompt, undefined, category);
    const modified = continueDesign(plan, 0, '最后加装铭牌');
    assert.equal(modified.options[0].steps.at(-1).name, '铭牌');
    const paths = [];
    for (const [k, choice] of plan.options.entries()) {
      const project = projectFromOption(plan, k);
      const filename =
        id +
        '-' +
        (k + 1) +
        '-' +
        family.name +
        '-' +
        choice.title +
        '.adify.json';
      const bytes = JSON.stringify({ project });
      const doc = parseDocument(JSON.parse(bytes));
      const model = doc.project.snapshots.at(-1).model;
      const stats = designQuality(model);
      assert.ok(stats.complete);
      assert.equal(doc.project.snapshots.length, stats.steps + 1);
      const drivers = driversFor(model);
      const main = drivers[0];
      const value = main.value !== main.min ? main.min : main.max;
      const next = drive(model, main, value);
      const changes = changedParts(
        resolveParts(model.parts),
        resolveParts(next.parts),
      ).size;
      assert.ok(changes > 0);
      assert.equal(
        driversFor(next).find((d) => d.id === main.id)?.value,
        value,
      );
      await writeFile(join(projects, filename), bytes);
      paths.push(filename);
      rows.push([
        id + '-' + (k + 1),
        profiles[category].title,
        plan.brief,
        choice.title,
        stats.parts,
        stats.groups,
        stats.steps,
        drivers.length,
        stats.linked,
        stats.calculated,
        main.label,
        main.value,
        value,
        changes,
        '通过',
        '通过',
        '通过',
      ]);
    }
    manifest.push({ id, family: family.id, brief: plan.brief, paths });
    console.log(
      id,
      family.id,
      plan.options.map((o) => o.model.parts.length).join('/'),
    );
  }
}
const portable = await readFile('dist-product/portable/Adify.html', 'utf8');
const lab = portable
  .replace('<body data-starter="pump">', '<body data-starter="patterns">')
  .replace(/<title>.*?<\/title>/, '<title>Adify · 九类模式设计测试库</title>');
assert.ok(lab.includes('data-starter="patterns"'));
await writeFile(join(out, 'Adify-Patterns.html'), lab);
await writeFile(
  join(out, '模式校验.csv'),
  '\ufeff' +
    rows
      .map((r) =>
        r.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(','),
      )
      .join('\r\n') +
    '\r\n',
);
await writeFile(join(out, 'index.json'), JSON.stringify(manifest, null, 2));
await writeFile(
  join(out, '使用说明.txt'),
  '\ufeff' +
    [
      'Adify · 九类模式设计测试库',
      '双击 Adify-Patterns.html 可离线使用。测试库与日常工作台分开保存。每种输入有三个同一物品的构造方案。选一项可旋转预览，点击“创建过程”检查步骤，切换“参数”修改数值。',
      '新设计：输入“设计一个五层书架，宽 1200 毫米，高 1800 毫米”。改流程：输入“先安装背板，再安装侧板，层数改为七层，最后加装铭牌”。切换方案后可继续修改。依赖冲突会解释原因，不会删除原工程。',
      '点击“确认并生成新设计”，左侧可调参、查看创建过程和生成记录。选“创建过程 → 改流程 · 同类方案”再次派生。导出可编辑 JSON 后可以换设备重开。',
      'projects 中为各方案的独立工程，可通过“建模案例与工程 → 导入工程”打开。模式校验.csv 记录创建流程、序列化恢复和主参数试调结果。',
      '本地库支持列出的对象和具体组件，不能识别的描述需要澄清。Windows 版可在模式设计里用 GPT 自定义扩展物品。模型用于方案研究，不代表已验证真实工艺或载荷。',
    ].join('\r\n'),
);
console.log(
  'PASS:',
  manifest.length,
  'briefs,',
  rows.length - 1,
  'round-tripped designs',
);
