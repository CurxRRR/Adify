import {
  designCategories,
  primitiveKinds,
  type DesignCategory,
  type Vec3,
  type Model,
} from './primitive-model.ts';
import { PatternKit } from './pattern-geometry.ts';
import {
  featureNames,
  patternOption,
  type PatternOption,
  type PatternResult,
} from './pattern-design.ts';
import { unitFor } from './design-drivers.ts';

export function patternEditRequest(item: PatternOption, request: string) {
  const scale = item.model.design?.mmPerUnit;
  return {
    prompt:
      '把设计修改要求翻译成可执行的中文步骤指令，严格返回纯 JSON {"command":"..."}。允许命令：“把第3步移到第2步之前”“在第3步后加装加强筋”“加装铭牌”“删除第6步”“把铭牌换成提手”“参数名改为目标值和单位”。可用逗号连接多条指令。步骤从1开始，参数格式为[名称,当前值,单位,下限,上限]。加装仅限：' +
      featureNames.join('、') +
      '。严禁更改未提及参数，不得伪造未提供的步骤。不能精确表达时请返回 {"question":"具体问题"}。',
    sourceText: JSON.stringify({
      request,
      steps: item.steps.map((s) => s.name),
      mmPerUnit: scale,
      parameters: item.drivers.map((d) => [
        d.label,
        d.value,
        unitFor(d),
        d.min,
        d.max,
      ]),
    }),
  };
}

export const patternInstruction = [
  '你是 Adify 参数化设计师。根据目标设计同一个产品的三种结构选项。只返回逐行数据，不用 Markdown、不写代码；若缺少必要条件，只答 问题|简短问题。',
  '第一行：设计|分类代号|具体物品名。接着输出三行：方案|1|方案名|结构特点 （另外两行同格式，编号2和3）。',
  '余下每行一条构件原型，严格九列，用半角竖线分隔：方案号|功能组名|部件名|形体|宽,高,深|中心X,Y,Z|旋转X,Y,Z|#rrggbb|个数,步距X,步距Y,步距Z 。',
  '示例：0|安装基础|承重底板|box|4,0.2,3|0,0.1,0|0,0,0|#245975|1,0,0,0',
  '示例：0|安装基础|纵向支撑|box|0.15,0.3,3|-1.85,0.35,0|0,0,0|#374652|2,3.7,0,0',
  '方案号0为共用部分，按依赖顺序给出至少5个命名清晰的功能组、线性阵列展开后至少24件。每组先放主件，再写附属件。其后分别给方案1、2、3增加各自独有的功能组件。每个方案都是共用部分加该方案独有部分的完整模型，不是三个不同物品，禁止只改颜色。尽量使用阵列，所有方案合计控制在18至26个原型，避免冗长。形体仅用 box/cylinder/torus/cone/sphere，世界坐标 Y 向上、Z 朝前，圆柱轴为本地Y，旋转为XYZ度数。保持尺度一致，部件要接触。数字列不得用算式。最后一行写 END。',
  '分类代号：machine机械、transport交通机器人、architecture建筑、furniture家具、electronics灯具电子、wearable穿戴、vessel包装、creative造型、general通用。',
].join('\n');
const fail = () => {
  throw Error(
    '描述生成返回的结构不完整。请补充功能组件、连接方式或尺寸，再生成。',
  );
};
function label(v: unknown) {
  return typeof v === 'string' && v.trim() && v.length <= 180
    ? v.trim()
    : fail();
}
function vector(v: unknown, positive = false): Vec3 {
  if (
    !Array.isArray(v) ||
    v.length !== 3 ||
    !v.every(
      (n) => Number.isFinite(n) && Math.abs(n) <= 1e5 && (!positive || n > 0),
    )
  )
    return fail();
  return [...v] as Vec3;
}
export function parsePatternResponse(
  text: string,
  brief: string,
  category?: DesignCategory,
): PatternResult {
  const lines = text
    .trim()
    .replace(/^```[^\n]*\n|\s*```$/g, '')
    .split(/\r?\n/)
    .filter((s) => s.trim())
    .map((s) => s.split('|').map((f) => f.trim()));
  if (lines[0]?.[0] === '问题') throw Error(label(lines[0][1]));
  if (
    lines[0]?.[0] !== '设计' ||
    lines.at(-1)?.[0] !== 'END' ||
    lines.length > 100
  )
    return fail();
  const grouped = Array.from({ length: 4 }, () => new Map<string, unknown[]>());
  const choices = new Map<string, string[]>();
  const tuple = (s: string) =>
    s.split(',').map((v) => (v.trim() ? Number(v) : NaN));
  for (const row of lines.slice(1, -1)) {
    if (row[0] === '方案' && row.length === 4) {
      choices.set(row[1], row);
      continue;
    }
    if (row.length !== 9 || !/^[0-3]$/.test(row[0])) return fail();
    const [i, g, n, k, size, pos, rotation, color, repeat] = row;
    const map = grouped[Number(i)];
    if (!map.has(g)) map.set(g, []);
    map
      .get(g)!
      .push([
        n,
        k,
        tuple(size),
        tuple(pos),
        color,
        tuple(rotation),
        tuple(repeat),
      ]);
  }
  const data = {
    name: lines[0][2],
    category: lines[0][1] as DesignCategory,
    common: [...grouped[0]],
    options: [1, 2, 3].map((i) => [
      choices.get(String(i))?.[2],
      choices.get(String(i))?.[3],
      [...grouped[i]],
    ]),
  };

  if (
    !data ||
    !designCategories.includes(data.category) ||
    !Array.isArray(data.common) ||
    data.common.length < 5 ||
    !Array.isArray(data.options) ||
    data.options.length !== 3
  )
    return fail();
  if (category && category !== data.category)
    throw Error('生成的类别与选择不同，未写入工程。请补充对象和用途。');
  const seen = new Set<string>();
  const options = data.options.map((choice: unknown) => {
    if (
      !Array.isArray(choice) ||
      !Array.isArray(choice[2]) ||
      !choice[2].length
    )
      return fail();
    const title = label(choice[0]),
      detail = label(choice[1]);
    const b = new PatternKit('custom');
    const groups = [...data.common, ...choice[2]];
    const names = new Set<string>();
    if (groups.length > 32) return fail();
    for (const [index, group] of groups.entries()) {
      if (!Array.isArray(group) || !Array.isArray(group[1]) || !group[1].length)
        return fail();
      const name = label(group[0]);
      if (names.has(name)) return fail();
      names.add(name);
      b.group(String(index), name);
      let anchor: string | undefined;
      for (const row of group[1]) {
        if (
          !Array.isArray(row) ||
          !primitiveKinds.includes(row[1]) ||
          !/^#[\da-f]{6}$/i.test(row[4])
        )
          return fail();
        const pos = vector(row[3]),
          size = vector(row[2], true),
          rotation = vector(row[5] ?? [0, 0, 0]);
        const [count, ...values] = row[6] ?? [1, 0, 0, 0],
          step = vector(values);
        if (
          !Number.isSafeInteger(count) ||
          count < 1 ||
          count > 80 ||
          b.parts.length + count > 700 ||
          (count > 1 && !step.some(Boolean))
        )
          return fail();
        for (let i = 0; i < count; i++) {
          const part = b.add(
            row[1],
            label(row[0]) + (count > 1 ? ' ' + (i + 1) : ''),
            size,
            pos.map((p, k) => p + step[k] * i) as Vec3,
            row[4],
            anchor,
            rotation,
          );
          anchor ??= part;
        }
      }
    }
    const signature = JSON.stringify(
      b.parts.map((p) => [p.kind, p.position, p.size, p.rotation]),
    );
    if (seen.has(signature))
      throw Error('三个方案需要有不同的几何构造，当前结果重复。');
    seen.add(signature);
    const model: Model = {
      name: label(data.name) + ' · ' + title,
      parts: b.parts,
      groups: b.groups,
      design: { category: data.category },
    };
    return patternOption(model, title, detail, [detail]);
  });
  return {
    brief,
    history: [brief],
    source: 'GPT-6.3 Astra · 自定义模式',
    category: data.category,
    options,
  };
}
