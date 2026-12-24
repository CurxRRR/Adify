import {
  commitSnapshot,
  createProject,
  removeModelParts,
  resolveParts,
  validateModel,
  type Model,
  type Part,
  type BuildControl,
  type BuildRecord,
  type Project,
} from './primitive-model.ts';
import { categoryOf, radialArray } from './design-study.ts';
import { assemblySteps } from './design-process.ts';
import {
  designDrivers,
  drive,
  unitFor,
  type Driver,
} from './design-drivers.ts';

export const levels = {
  outline: {
    name: '轮廓',
    note: '保留各组主体，省略装饰和紧固细节',
    aiLimit: 6,
  },
  structure: { name: '结构', note: '保留承托、接口和主要构件', aiLimit: 14 },
  detail: { name: '精细', note: '包含可用细节、表面与紧固件', aiLimit: 28 },
} as const;
export type Depth = keyof typeof levels;
export const intentions = {
  form: {
    name: '外形推敲',
    hint: '先看体块与比例',
    depth: 'outline',
    panels: ['measure'],
  },
  assembly: {
    name: '装配研究',
    hint: '检查连接和装配顺序',
    depth: 'structure',
    panels: ['measure', 'production'],
  },
  process: {
    name: '工艺预演',
    hint: '检查细节及装箱空间',
    depth: 'detail',
    panels: ['measure', 'make', 'production', 'packing'],
  },
} as const;
export type Goal = keyof typeof intentions;
export const extras = {
  measure: '尺寸标注',
  make: '制造流程',
  production: '生产装配',
  packing: '打包估算',
} as const;
export type PlanPanel = keyof typeof extras;
export type PlanOptions = {
  source: string;
  name: string;
  goal: Goal;
  scope: string;
  depth: Depth;
  limit: number;
  linked: boolean;
  byConstraint?: boolean;
  panels: PlanPanel[];
  answers?: BuildRecord['answers'];
};
export type Dial = { id: string; min: number; max: number; value: number };
export type Selection =
  | { kind: 'whole' }
  | { kind: 'parts' | 'groups'; ids: string[] };
export function scopeSet(model: Model, scope: Selection) {
  if (scope.kind === 'whole') return new Set(model.parts.map((p) => p.id));
  const ids = new Set(scope.ids);
  if (scope.kind === 'groups')
    return new Set(
      model.groups?.filter((g) => ids.has(g.id)).flatMap((g) => g.partIds) ??
        [],
    );
  return new Set(model.parts.filter((p) => ids.has(p.id)).map((p) => p.id));
}

const fine =
  /螺(丝|母|帽|钉|栓)|垫圈|垫片|铆钉|锁片|刻线|刻度|铭牌|铭文|指示线|徽标|装饰|散热片|散热筋|横肋|压印|紧固件|screw|bolt|washer|fastener|decal/i;
const main =
  /基座|底座|主梁|支撑|立柱|机匣|机壳|缸筒|泵壳|管体|阀体|座板|平台|屋盖|灯柱|灯罩|底盘|骨架|frame|base|housing/i;
type Bundle = { members: Part[]; rank: number; volume: number; key: string };
// A swept pipe is one visual feature, not a collection of unrelated short stubs.
// Rank the solids from the solved geometry, not unevaluated base dimensions.
export function planScope(model: Model, scope: Selection, depth: Depth) {
  const allowed = scopeSet(model, scope);
  if (!allowed.size) throw new Error('请至少选择一个群组或部件。');
  const world = resolveParts(model.parts);
  const roots = new Set(
    model.parts.flatMap((p) => (p.relation ? [p.relation.parentId] : [])),
  );
  const bundles = new Map<string, Bundle>();
  const owner = new Map<string, string>();
  for (const group of model.groups ?? [])
    for (const id of group.partIds) if (!owner.has(id)) owner.set(id, group.id);
  for (const p of world) {
    if (!allowed.has(p.id)) continue;
    const key = p.surface?.sweep ? 'run:' + p.surface.sweep : 'item:' + p.id;
    const volume = p.size[0] * p.size[1] * p.size[2];
    const rank = fine.test(p.name)
      ? 0
      : !p.relation || !allowed.has(p.relation.parentId)
        ? 4
        : main.test(p.name) || roots.has(p.id)
          ? 3
          : p.surface?.sweep
            ? 2
            : 1;
    const bundle = bundles.get(key) ?? { members: [], rank, volume: 0, key };
    bundle.members.push(p);
    bundle.rank = Math.max(bundle.rank, rank);
    bundle.volume += volume;
    bundles.set(key, bundle);
  }
  const sorted = [...bundles.values()].sort(
    (a, b) => b.rank - a.rank || b.volume - a.volume,
  );
  const leading = new Set<string>(),
    seen = new Set<string>();
  for (const bundle of sorted) {
    const group = owner.get(bundle.members[0].id) ?? '';
    if (!seen.has(group)) {
      leading.add(bundle.key);
      seen.add(group);
    }
  }
  // Prioritise a representative in every requested module before filling the budget.
  sorted.sort(
    (a, b) => Number(leading.has(b.key)) - Number(leading.has(a.key)),
  );
  const largest = Math.max(0, ...sorted.map((s) => s.volume));
  const eligible = sorted.filter(
    (b) =>
      depth === 'detail' ||
      leading.has(b.key) ||
      (depth === 'structure'
        ? b.rank > 0 && (b.rank >= 2 || b.volume >= largest * 0.0004)
        : b.rank >= 3 && b.volume >= largest * 0.065),
  );
  const capacity = eligible.reduce((n, b) => n + b.members.length, 0);
  const minimum = Math.min(...eligible.map((b) => b.members.length));
  return { eligible, capacity, minimum, total: allowed.size };
}

export function prepareScope(
  model: Model,
  plan: ReturnType<typeof planScope>,
  limit: number,
  linked: boolean,
) {
  if (
    !Number.isSafeInteger(limit) ||
    limit < plan.minimum ||
    limit > plan.capacity
  )
    throw new Error('部件上限超出所选范围。');
  const keep = new Set<string>();
  for (const b of plan.eligible)
    if (keep.size + b.members.length <= limit)
      for (const p of b.members) keep.add(p.id);
  const deleted = model.parts.filter((p) => !keep.has(p.id)).map((p) => p.id);
  // Only the copy is affected. Cutting an incoming edge bakes its resolved
  // world transform and any formula that would refer to the excluded parent.
  const subset = deleted.length ? removeModelParts(model, deleted) : model;
  const parts = linked
    ? subset.parts
    : resolveParts(subset.parts).map((p) => ({
        ...p,
        relation: null,
        formulas: undefined,
        parametric: false,
      }));
  const out = {
    ...subset,
    parts,
    design: {
      ...model.design,
      category: categoryOf(model),
      ...(!linked || deleted.length
        ? { recipe: undefined, sequence: undefined }
        : {}),
    },
  };
  validateModel(out);
  return out;
}

export function driversFor(model: Model) {
  const solved = resolveParts(model.parts);
  return designDrivers(
    model,
    solved,
    categoryOf(model),
    radialArray(solved),
    [],
  );
}
export function defaultDial(d: Driver): Dial {
  const round = (v: number) => Number(v.toPrecision(12));
  return { id: d.id, min: round(d.min), max: round(d.max), value: d.value };
}
export function controlFor(driver: Driver, dial: Dial): BuildControl {
  if (
    driver.id !== dial.id ||
    ![dial.value, dial.min, dial.max].every(Number.isFinite) ||
    dial.min < driver.min - 1e-8 ||
    dial.max > driver.max + 1e-8 ||
    dial.min >= dial.max ||
    dial.value < dial.min ||
    dial.value > dial.max ||
    (driver.repeat && ![dial.min, dial.max, dial.value].every(Number.isInteger))
  )
    throw new Error('请在可用范围内设置下限、初值和上限，下限需小于上限。');
  return {
    id: dial.id,
    label: driver.label,
    target: driver.targets[0],
    value: dial.value,
    min: dial.min,
    max: dial.max,
    unit: unitFor(driver),
  };
}
export function boundedDrivers(drivers: Driver[], control?: BuildControl) {
  if (!control) return drivers;
  const i = drivers.findIndex(
    (d) => d.id === control.id && d.targets[0] === control.target,
  );
  if (i < 0) return drivers;
  // A percentage around today's value is a suggestion, not a new constraint.
  // Keep the confirmed interval stable across edits; intersect only physical limits.
  const chosen = drivers[i];
  const min = Math.max(chosen.constraints?.min ?? -Infinity, control.min);
  const max = Math.min(chosen.constraints?.max ?? Infinity, control.max);
  if (min >= max || chosen.value < min - 1e-8 || chosen.value > max + 1e-8)
    return drivers;
  return [{ ...chosen, min, max }, ...drivers.filter((d) => d !== chosen)];
}
export function previewPlan(
  source: Model,
  driver: Driver | undefined,
  dial: Dial | undefined,
  cap: number,
  byConstraint = true,
) {
  const control = driver && dial ? controlFor(driver, dial) : undefined;
  const model =
    driver && control ? drive(source, driver, control.value) : source;
  if (!model.parts.length || model.parts.length > cap)
    throw new Error('当前方案超出部件上限，请提高上限或减少重复数量。');
  validateModel(model);
  const world = resolveParts(model.parts);
  return {
    model,
    control,
    steps: assemblySteps(
      model,
      categoryOf(model),
      byConstraint,
      radialArray(world),
    ),
  };
}

export function buildGuidedProject(
  preview: ReturnType<typeof previewPlan>,
  options: PlanOptions,
): Project {
  const { model, control, steps } = preview;
  const name = options.name.trim() || model.name;
  if (
    !steps.length ||
    !Number.isSafeInteger(options.limit) ||
    options.limit < model.parts.length
  )
    throw new Error('生成结果超过已确认的范围。');
  let project = createProject(name);
  const present = new Set<string>();
  for (const step of steps) {
    step.ids.forEach((id) => present.add(id));
    const groups = model.groups
      ?.map((g) => ({
        ...g,
        partIds: g.partIds.filter((id) => present.has(id)),
      }))
      .filter((g) => g.partIds.length);
    const stage = {
      ...model,
      ...(model.design?.recipe && present.size !== model.parts.length
        ? { design: { ...model.design, recipe: undefined } }
        : {}),
      name,
      parts: model.parts.filter((p) => present.has(p.id)),
      groups,
    };
    project = commitSnapshot(
      project,
      project.snapshots.at(-1)!.id,
      stage,
      step.name,
      step.detail,
    );
  }
  if (present.size !== model.parts.length)
    throw new Error('创建过程未覆盖所有部件。');
  const policy = options.linked ? '保留参数与连接' : '固定姿态，独立编辑';
  const answers = [
    { question: '从哪里开始？', answer: options.source },
    { question: '本次建模的目的？', answer: intentions[options.goal].name },
    { question: '如何处理部件关系？', answer: policy },
    {
      question: '希望怎样回看创建过程？',
      answer: options.byConstraint === false ? '按装配阶段' : '按设计约束',
    },
    ...(options.answers ?? []),
    { question: '哪些部分参与生成？', answer: options.scope },
    {
      question: '生成到什么程度？',
      answer: levels[options.depth].name + ' · 上限 ' + options.limit + ' 件',
    },
  ];
  return {
    ...project,
    build: {
      source: options.source,
      goal: intentions[options.goal].name,
      scope: options.scope,
      depth: levels[options.depth].name,
      count: model.parts.length,
      limit: options.limit,
      policy,
      panels: options.panels,
      answers,
      control,
      lastStep: project.snapshots.at(-1)!.id,
    },
  };
}
export function aiScopePrompt(options: PlanOptions, modules: string[]) {
  return [
    '建模目标：' +
      intentions[options.goal].name +
      '。深度：' +
      levels[options.depth].name +
      '，' +
      levels[options.depth].note +
      '。',
    '硬上限 ' +
      options.limit +
      ' 个素体，优先确保完整 JSON，不得超出上限。' +
      (options.linked
        ? '支撑关系采用 stack/side/attach；能联动的尺寸用 parametric:true 及 formulas 对象引用 parentW、parentH、parentD。'
        : '不建立父子关系，全部使用世界坐标。'),
    modules.length
      ? '只允许以下群组，名字逐字相同，不能漏组或加组，每件必须分组：' +
        JSON.stringify(modules)
      : '按功能创建有名字的群组。',
    '每个部件保留简短唯一 ID，数值简洁。条件仍不明时只提一个简短问题，不能改变已确认的范围。',
  ].join('\n');
}
export function verifyAiScope(model: Model, modules: string[], limit: number) {
  validateModel(model);
  if (!model.parts.length || model.parts.length > limit)
    throw new Error('模型返回的部件数超过确认上限，没有写入工程。');
  if (!modules.length) return;
  const names = new Set(model.groups?.map((g) => g.name));
  const members = new Set(model.groups?.flatMap((g) => g.partIds));
  if (
    names.size !== modules.length ||
    model.groups?.length !== modules.length ||
    modules.some((s) => !names.has(s)) ||
    model.parts.some((p) => !members.has(p.id))
  )
    throw new Error(
      '模型返回的组件不符合确认范围，没有写入工程。请调整要求后重试。',
    );
}
