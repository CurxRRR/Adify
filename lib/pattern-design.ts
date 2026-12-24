import {
  familyFor,
  recognizeFamily,
  recipeFor,
  normalizeQuantities,
  type Family,
} from './pattern-catalog.ts';
import {
  buildPattern,
  rebuildPattern,
  PatternKit,
  steel,
  graphite,
  signal,
  rubber,
} from './pattern-geometry.ts';
import { categoryOf, envelope, profiles } from './design-study.ts';
import {
  resolveParts,
  removeModelParts,
  setRelation,
  validateModel,
  type Model,
  type DesignCategory,
  type Vec3,
  type BuildRecord,
} from './primitive-model.ts';
import { pumpCase, radialCase } from './primitive-cases.ts';
import { drive, unitFor, type Driver } from './design-drivers.ts';
import { buildGuidedProject, driversFor } from './modeling-plan.ts';
import { localReply } from './workbench-commands.ts';
import type { StudyStep } from './design-process.ts';

export type PatternStage = StudyStep & { key: string };
export type PatternOption = {
  title: string;
  detail: string;
  model: Model;
  steps: PatternStage[];
  drivers: Driver[];
  changes: string[];
  quality: ReturnType<typeof designQuality>;
};
export type PatternResult = {
  brief: string;
  source: string;
  category: DesignCategory;
  options: PatternOption[];
  history: string[];
};
export const featureNames = [
  '加强筋',
  '铭牌',
  '防滑脚垫',
  '护栏',
  '提手',
  '背板',
  '防护罩',
  '散热片',
] as const;
const colors: Record<string, string> = {
  红色: '#b34b3c',
  绿色: '#347768',
  蓝色: '#356ea0',
  黑色: '#272d32',
  白色: '#dedfd7',
  橙色: '#ea8b36',
  银色: '#acb8ba',
  胡桃木: '#80513c',
  橡木: '#b88956',
  金色: '#c89645',
  深蓝: '#274868',
};
const productCase = (model: Model) =>
  model.parts.some((p) => p.id === 'skid-01' && p.name === '通长安装板')
    ? pumpCase
    : model.parts.some((p) => p.id === 'c0-001' && p.name.includes('气缸'))
      ? radialCase
      : undefined;
export const sourceFamily = (model: Model) =>
  familyFor(model.design?.recipe?.family ?? productCase(model)?.id ?? '');
export function usesCurrentModel(text: string) {
  const s = text.trim();
  return (
    !!s &&
    !/^(?:请|帮我|模式设计[：:]?|重新|我想|给我)*(设计|制作|新建|建立|生成|做|构建|创建一个|搭建|建一个)/.test(
      s,
    ) &&
    /同类|替代|备选|方案|流程|第.{1,3}步|^先|^(?:请|再|帮我|在|将|给|把)*(?:加|装|补|添|插|增|移|去|删|取|拆|换|改)|移到|放到|替换|改成|改为|调到/.test(
      s,
    )
  );
}
export function isPatternRequest(text: string, active = false) {
  const s = text.trim();
  if (
    !s ||
    /^(参数列表|选中了什么|模型信息|查看参数)/.test(s) ||
    /blender|rhino|grasshopper|brep/i.test(s)
  )
    return false;
  if (
    active &&
    /(?:建立|新建|创建|删除|移动|重命名|解散|调整|修改).*(?:对照组|群组|选中|组成员|部件组|选区|此部件)/.test(
      s,
    ) &&
    !/流程|方案|第.{1,3}步/.test(s)
  )
    return false;
  if (
    /模式设计|同类方案|替代方案|备选方案|其他方案|换个方案|切换方案|创建流程|设计流程|建模流程|第.{1,3}步|^先.+再|(?:移到|放到|挪到|调到).+(?:前|后)|^给.+加装/.test(
      s,
    )
  )
    return true;
  if (
    active &&
    /(?:^|[,，；;])(?:请|再|帮我|把|将|给|在|为|最后)*(新增|增加|装上|去掉|移除|删除|取消|加装|加上|插入|补上|换成|改用)|替换成|替换为/.test(
      s,
    )
  )
    return true;
  if (
    /^(请|帮我|想要|我想|给我|需要|重新|新建|请你|为我)*(设计|制作|新建|建立|生成|做|构建|创建|建模|搭建|建一个)/.test(
      s,
    )
  )
    return true;
  return (
    !!recognizeFamily(s) &&
    !/改成|改为|调整|设为|调到|变成|改到|范围|多少|参数|加大|减小/.test(s)
  );
}
const compact = (s: string) =>
  normalizeQuantities(s)
    .replace(/\s*\n+\s*/g, '，')
    .replace(/\s+/g, '')
    .replace(/[。？！!]+$/, '');
const number = '([+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+))';
const units =
  '(毫米|厘米|mm|cm|米|m|u|度|°|个|只|组|级|层|条|颗|根|轮|榀|列|节|片|枚)?';
const action =
  '(?:的|设为|设成|调为|调成|为|调整到|调整为|改成|改为|改到|调到|设置为|约|加至|是|=|：|:)*';
const measures: Record<string, number> = {
  米: 1000,
  m: 1000,
  厘米: 10,
  cm: 10,
  毫米: 1,
  mm: 1,
};
function inputs(f: Family, text: string) {
  const s = compact(text);
  const values = new Map<number, number>();
  f.fields.forEach(([label, , lo, hi, unit, aliases], i) => {
    const names = [label, ...(aliases?.split('|') ?? [])]
      .sort((a, b) => b.length - a.length)
      .join('|');
    const match = s.match(
      new RegExp('(?:' + names + ')' + action + number + units, 'i'),
    );
    let raw = match?.[1],
      suffix = match?.[2]?.toLowerCase();
    if (!raw && i === 0) {
      const quantity =
        s.match(
          new RegExp(number + '(?:个|只|枚|根|组|颗|条|片)?(?:' + names + ')'),
        ) ?? (unit !== '个' ? s.match(new RegExp(number + unit)) : null);
      if (quantity) {
        raw = quantity[1];
        suffix = unit;
      }
    }
    if (!raw && unit === '°') {
      const angle = s.match(new RegExp(number + '(?:度|°)'));
      if (angle) {
        raw = angle[1];
        suffix = '°';
      }
    }
    if (!raw) return;
    let value = Number(raw);
    if (unit === 'u') {
      if (suffix && measures[suffix]) {
        if (!f.mm) throw Error(label + ' 没有实物标定，请用 u 输入。');
        value = (value * measures[suffix]) / f.mm;
      } else if (suffix && suffix !== 'u')
        throw Error(label + ' 需要长度单位。');
      else if (!suffix && f.mm && value > hi && value / f.mm >= lo)
        value /= f.mm;
    } else if (
      suffix &&
      !(unit === '°' ? ['度', '°'] : [unit, '个', '只', '件', '组']).includes(
        suffix,
      )
    )
      throw Error(label + ' 的单位应为 ' + unit + '。');
    if (value < lo || value > hi || (i === 0 && !Number.isInteger(value)))
      throw Error(
        label +
          ' 可输入 ' +
          lo +
          '–' +
          hi +
          ' ' +
          unit +
          (unit === 'u' && f.mm
            ? '（' +
              Math.round(lo * f.mm) +
              '–' +
              Math.round(hi * f.mm) +
              ' mm）'
            : '') +
          '。',
      );
    values.set(i, value);
  });
  return values;
}

function rework(m: Model, id: string, v: number) {
  const d = driversFor(m).find((k) => k.id === id);
  if (!d) throw Error('当前构造不支持这项参数：' + id);
  return drive(m, d, v);
}
function industrial(
  f: Family,
  variant: number,
  params: Map<number, number>,
  base?: Model,
) {
  const pump = f.id === 'pump',
    item = pump ? pumpCase : radialCase;
  let m = base ?? item.project.snapshots.at(-1)!.model;
  const keys = pump
    ? ['stage-count', 'stage-length', 'motor-fins']
    : ['repeat', 'bore', 'rocker-angle'];
  for (const [index, value] of params) m = rework(m, keys[index], value);
  const adjustments: [string, number][][] = pump
    ? [
        [],
        [
          ['motor-fins', 44],
          ['fan-pitch', 32],
          ['inlet-bolts', 12],
        ],
        [
          ['motor-length', 3.94],
          ['inlet-diameter', 1.08],
          ['gauge-height', 0.88],
        ],
      ]
    : [
        [],
        [
          ['bore', 1.23],
          ['rocker-angle', 23],
          ['hub-count', 12],
        ],
        [
          ['duct-diameter', 0.373],
          ['rear-count', 18],
          ['fin-extension', 0.083],
        ],
      ];
  for (const [key, v] of adjustments[variant])
    if (!params.has(keys.indexOf(key))) m = rework(m, key, v);
  return { ...m, name: m.name.split(' ｜ ')[0] + ' ｜ ' + f.variants[variant] };
}

function stepsFor(m: Model): PatternStage[] {
  // Industrial groups may be cyclic as modules (the end housing sits on the
  // last stage); a part-level topological pass splits those boundaries safely.
  const original = productCase(m);
  const batches = new Map<string, { label: string; detail: string }>();
  const stageOf = new Map<string, string>();
  if (original) {
    for (const snap of original.project.snapshots.slice(1)) {
      const stages = m.parts.filter((p) =>
        /^第\d+级中段泵壳$/.test(p.name),
      ).length;
      batches.set(snap.id, {
        label: stages
          ? snap.title.replace('四级', '零一二三四五六七八'[stages] + '级')
          : snap.title,
        detail: snap.description,
      });
      for (const g of snap.model.groups ?? [])
        if (!stageOf.has(g.id)) stageOf.set(g.id, snap.id);
    }
  }
  const member = new Map<string, string>();
  for (const group of m.groups ?? []) {
    const id =
      stageOf.get(group.id) ??
      (group.id.startsWith('hydraulic-') ? stageOf.get('stages') : null) ??
      group.id;
    if (!batches.has(id))
      batches.set(id, {
        label: group.name.replace(/^\d+\s*[·/]\s*/, ''),
        detail: '',
      });
    for (const part of group.partIds)
      if (!member.has(part)) member.set(part, id);
  }
  for (const p of m.parts)
    if (!member.has(p.id)) {
      const key = 'other:' + p.kind;
      member.set(p.id, key);
      batches.set(key, { label: '独立构件 · ' + p.name, detail: '' });
    }
  if (original) {
    // The final pump attaches the discharge end to the last stage. Delay only
    // dependent parts to that stage instead of replaying four partial modules.
    const keys = [...batches.keys()],
      rank = new Map(keys.map((key, i) => [key, i]));
    const done = new Set<string>(),
      parts = new Map(m.parts.map((p) => [p.id, p]));
    for (const part of m.parts) {
      const chain = [];
      let p: typeof part | undefined = part;
      while (p && !done.has(p.id)) {
        chain.push(p);
        done.add(p.id);
        p = p.relation ? parts.get(p.relation.parentId) : undefined;
      }
      for (const child of chain.reverse())
        if (child.relation) {
          const parentKey = member.get(child.relation.parentId)!;
          if (rank.get(parentKey)! > rank.get(member.get(child.id)!)!)
            member.set(child.id, parentKey);
        }
    }
  }
  const result: PatternStage[] = [];
  const placed = new Set<string>();
  const remaining = new Map(m.parts.map((p) => [p.id, p]));
  while (remaining.size) {
    const before = remaining.size;
    for (const [key, group] of batches) {
      const ids: string[] = [];
      let changed = true;
      while (changed) {
        changed = false;
        for (const [id, p] of remaining)
          if (
            member.get(id) === key &&
            (!p.relation || placed.has(p.relation.parentId))
          ) {
            ids.push(id);
            placed.add(id);
            remaining.delete(id);
            changed = true;
          }
      }
      if (!ids.length) continue;
      const prior = result.filter(
        (s) => s.key === key || s.key.startsWith(key + '#'),
      ).length;
      const examples = ids
        .slice(0, 3)
        .map((id) => m.parts.find((p) => p.id === id)!.name);
      const links = m.parts.filter(
        (p) => ids.includes(p.id) && p.relation,
      ).length;
      result.push({
        key: prior ? key + '#' + prior : key,
        name: group.label + (prior ? ' · 续装' : ''),
        ids,
        detail:
          '安装 ' +
          examples.join('、') +
          (ids.length > 3 ? ' 等' : '') +
          '，共 ' +
          ids.length +
          ' 件。' +
          (links ? links + ' 件跟随父件定位。' : '建立定位基准。'),
      });
    }
    if (before === remaining.size)
      throw Error('无法排定创建过程，请检查父子连接。');
  }
  const order = m.design?.sequence;
  if (order?.length) {
    const ranks = new Map(order.map((id, i) => [id, i]));
    result.sort(
      (a, b) => (ranks.get(a.key) ?? Infinity) - (ranks.get(b.key) ?? Infinity),
    );
  }
  verifyOrder(m, result);
  return result;
}
function verifyOrder(m: Model, steps: PatternStage[]) {
  const rank = new Map(
    steps.flatMap((s, i) => s.ids.map((id) => [id, i] as const)),
  );
  if (rank.size !== m.parts.length) throw Error('创建步骤未覆盖全部部件。');
  for (const p of m.parts)
    if (p.relation) {
      const parent = rank.get(p.relation.parentId)!,
        own = rank.get(p.id)!;
      if (parent > own)
        throw Error(
          '顺序冲突：「' +
            steps[own].name +
            '」依赖「' +
            steps[parent].name +
            '」。请先安装支撑件。',
        );
    }
}
function stageIndex(s: PatternStage[], word: string) {
  const target = word
    .replace(
      /^(将|先|再|后|把|第一个|安装|组装|处理|添加|创建|搭建|做|放置|完成|制作|装配|装|建|做|的|「|“)+/,
      '',
    )
    .replace(/[」”]$/, '');
  const numbered = target.match(/^第?(\d+)步$/);
  if (numbered && s[Number(numbered[1]) - 1]) return Number(numbered[1]) - 1;
  const exact = s.findIndex((g) => g.name === target);
  if (exact >= 0) return exact;
  const possible = s.flatMap((g, i) =>
    target && g.name.includes(target) ? [i] : [],
  );
  if (possible.length !== 1)
    throw Error(
      '请用步骤名或序号指明「' +
        target +
        '」的位置，例如“把第 3 步移到第 2 步之前”。',
    );
  return possible[0];
}
function resequence(m: Model, text: string, changes: string[]) {
  const s = compact(text).replace(
    /^(请|帮我|修改创建流程[：:]?|修改设计流程[：:]?|请将|再|然后|把|将)+/,
    '',
  );
  const pair = s.match(/^先(.+?)[，,、]?(?:然后|再)(.+)$/);
  const relative = s.match(
    /^(.+?)(?:移到|放到|挪到|安排在|移至|放在|提前到|调到|排在)(.+?)(之前|之后|前面|后面|前|后)$/,
  );
  const absolute = s.match(/^(.+?)(?:移到|调到|提前到|放到)第?(\d+)步$/);
  const last = s.match(
    /^(?:最后|最先)(?!加装|增加|新增|添加|删除|去掉|移除)(?:安装|装|做|处理)?(.+)$/,
  );
  if (!pair && !relative && !absolute && !last) return;
  const steps = stepsFor(m);
  const from = stageIndex(steps, (pair ?? relative ?? absolute ?? last)![1]);
  const moving = steps[from];
  const rest = steps.filter((a) => a !== moving);
  let to: number;
  if (last) to = s.startsWith('最后') ? rest.length : 0;
  else if (absolute) to = Number(absolute[2]) - 1;
  else {
    const anchor = steps[stageIndex(steps, (pair ?? relative)![2])];
    if (anchor === moving) throw Error('请选择两个不同的步骤。');
    to =
      rest.indexOf(anchor) + (relative && relative[3].includes('后') ? 1 : 0);
  }
  if (to < 0 || to > rest.length)
    throw Error('当前流程只有 ' + steps.length + ' 步。');
  rest.splice(to, 0, moving);
  verifyOrder(m, rest);
  changes.push(
    moving.name + '：第 ' + (from + 1) + ' 步 → 第 ' + (to + 1) + ' 步',
  );
  return { ...m, design: { ...m.design, sequence: rest.map((g) => g.key) } };
}

function feature(m: Model, word: string, changes: string[]) {
  const kind =
    featureNames.find((x) => word.includes(x)) ??
    (/脚垫|底脚/.test(word)
      ? '防滑脚垫'
      : /扶手|围栏/.test(word)
        ? '护栏'
        : /加强|支撑筋/.test(word)
          ? '加强筋'
          : /把手/.test(word)
            ? '提手'
            : undefined);
  if (!kind)
    throw Error(
      '暂时不能定位「' + word + '」。可加装：' + featureNames.join('、') + '。',
    );
  const base = resolveParts(m.parts);
  const frame = envelope(base),
    [w, h, d] = frame.size,
    [x, , z] = frame.center,
    [, bottom] = frame.min,
    [, top, front] = frame.max;
  const k = Math.min(w, h, d) * 0.034;
  let anchor = base.find((p) => !p.relation)!;
  const kit = new PatternKit('feature');
  let id = 1;
  while (
    m.groups?.some((g) => g.id === 'feature-' + id) ||
    m.parts.some((p) => p.id.startsWith('feature-' + id + '-'))
  )
    id++;
  kit.group(String(id), kind);
  const { box, bolt, disc } = kit;
  switch (kind) {
    case '铭牌': {
      const seat = base
        .filter(
          (p) =>
            p.kind === 'box' &&
            p.size[0] >= w * 0.39 &&
            p.size[1] >= k * 1.5 &&
            p.rotation.every((a) => Math.abs(a) < 1e-5),
        )
        .sort(
          (l, r) =>
            r.position[2] + r.size[2] / 2 - l.position[2] - l.size[2] / 2,
        )[0];
      if (seat) anchor = seat;
      const px = seat?.position[0] ?? x,
        py = seat?.position[1] ?? bottom + h * 0.58,
        pz = seat ? seat.position[2] + seat.size[2] / 2 : front;
      const width = Math.min(w * 0.23, (seat?.size[0] ?? w) * 0.54),
        height = Math.min(width * 0.32, h * 0.12, (seat?.size[1] ?? h) * 0.82),
        t = Math.min(k, height * 0.22);
      const p = box(
        '识别铭牌',
        [width, height, t],
        [px, py, pz + t / 2],
        steel,
      );
      for (const i of [-1, 0, 1])
        box(
          '刻线 ' + i,
          [width * 0.64, height * 0.044, t * 0.2],
          [px, py + height * i * 0.223, pz + 1.05 * t],
          graphite,
          p,
        );
      for (const a of [-1, 1])
        bolt(
          '铭牌定位 ' + a,
          t * 0.65,
          [px + width * 0.41 * a, py, pz + 1.1 * t],
          p,
          'z',
        );
      break;
    }
    case '防滑脚垫':
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          const point: Vec3 = [
            x + a * w * 0.385,
            bottom - k * 0.5,
            z + b * d * 0.388,
          ];
          const p = disc('调平垫圈', k * 2.55, k, point, steel);
          disc(
            '防滑橡胶',
            k * 2.78,
            k,
            [point[0], bottom - 1.5 * k, point[2]],
            rubber,
            p,
          );
        }
      break;
    case '提手':
      box('提梁', [0.42 * w, k * 1.16, k * 1.4], [x, top + k * 4, z], graphite);
      for (const s of [-1, 1]) {
        const p = box(
          '把手立柱',
          [k * 1.12, 4 * k, k * 1.22],
          [x + s * (w * 0.21 - 0.52 * k), top + k * 2, z],
          steel,
        );
        bolt(
          '压紧',
          k * 0.68,
          [x + s * (w * 0.21 - 0.52 * k), top + 4.66 * k, z],
          p,
        );
      }
      break;
    case '背板':
      box(
        '防尘背板',
        [w, h, k],
        [x, bottom + h / 2, z - d / 2 - k * 0.5],
        graphite,
      );
      for (const s of [-1, 1])
        box(
          '板边型材',
          [k, h, k],
          [x + s * (w * 0.5 - k), bottom + h / 2, z - d / 2 - k],
          steel,
        );
      break;
    case '加强筋':
      for (const s of [-1, 1]) {
        const p = box(
          '背面横档',
          [w, k * 1.6, k],
          [x, bottom + h * (0.5 + s * 0.414), z - d / 2 - k * 0.5],
          steel,
        );
        kit.beam(
          '斜向加强筋',
          [x - s * w * 0.485, bottom + 0.087 * h, z - d / 2 - k * 1.55],
          [x + s * w * 0.485, top - 0.087 * h, z - d / 2 - k * 1.55],
          k * 1.14,
          graphite,
          p,
        );
      }
      break;
    case '散热片':
      {
        const p = box(
          '散热基座',
          [w * 0.862, k, d * 0.682],
          [x, top + k * 0.5, z],
          graphite,
        );
        for (let i = 0; i < 12; i++)
          box(
            '散热片 ' + (i + 1),
            [Math.min(k * 0.69, w * 0.031), k * 3, d * 0.613],
            [x + (i - 5.5) * w * 0.071, top + k * 2.5, z],
            steel,
            p,
          );
      }
      break;
    case '护栏':
    case '防护罩':
      for (const a of [-1, 1]) {
        const p = box(
          '上护栏',
          [w, k, k],
          [x, top + k * 4, z + a * d * 0.44],
          signal,
        );
        for (const b of [-1, 1])
          box(
            '撑柱',
            [k, 4 * k, k],
            [x + b * w * 0.46, top + k * 2, z + a * d * 0.44],
            steel,
            p,
          );
      }
      if (kind === '防护罩')
        box('上盖', [w + k, k, d], [x, top + k * 5, z], graphite);
      break;
  }
  const extra = kit.parts;
  const parts = setRelation(
    [...m.parts, ...extra],
    extra[0].id,
    { parentId: anchor.id, type: 'attach' },
    true,
  );
  changes.push('新增「' + kind + '」· ' + extra.length + ' 件');
  return { ...m, parts, groups: [...(m.groups ?? []), ...kit.groups] };
}
function remove(m: Model, word: string, changes: string[]) {
  const steps = stepsFor(m),
    stage =
      word === '最后一步' ? steps.at(-1)! : steps[stageIndex(steps, word)];
  const ids = new Set(stage.ids);
  const dependent = m.parts.find(
    (p) => !ids.has(p.id) && p.relation && ids.has(p.relation.parentId),
  );
  if (dependent)
    throw Error(
      '「' +
        dependent.name +
        '」仍依赖这个步骤，不能直接移除。请先处理它的下游构件。',
    );
  const result = removeModelParts(m, stage.ids);
  if (result.design?.sequence)
    result.design = {
      ...result.design,
      sequence: result.design.sequence.filter((k) => k !== stage.key),
    };
  if (!result.parts.length) throw Error('不能移除全部部件。');
  const recipe = m.design?.recipe;
  if (recipe && stage.key.startsWith(recipe.family + '-')) {
    result.design = {
      ...result.design,
      recipe: { ...recipe, omitted: [...(recipe.omitted ?? []), stage.key] },
    };
  }
  changes.push('移除「' + stage.name + '」· ' + ids.size + ' 件');
  return result;
}

const revise =
  /^(?:请|再|然后|帮我|把|将|最后|给当前模型|在最后)*(加装|添加|增加|插入|新增|加上|装上|补上|移除|去掉|删除|取消|拆掉)(.+)$/;
const alternatives =
  /同类方案|替代方案|备选方案|其他方案|不同方案|换个方案|切换方案|换一[种个]|换个设计|换一种设计/;
export function designQuality(model: Model, steps = stepsFor(model)) {
  const groups = model.groups ?? [],
    members = new Set(groups.flatMap((g) => g.partIds));
  const linked = model.parts.filter((p) => p.relation).length;
  const calculated = model.parts.filter(
    (p) => p.parametric && Object.keys(p.formulas ?? {}).length,
  ).length;
  const poses = resolveParts(model.parts);
  const distinct = new Set(
    poses.map((p) => JSON.stringify([p.kind, p.position, p.size, p.rotation])),
  );
  return {
    groups: groups.length,
    parts: model.parts.length,
    steps: steps.length,
    linked,
    calculated,
    complete:
      steps.length >= 5 &&
      distinct.size >= 24 &&
      groups.length >= 5 &&
      model.parts.every((p) => members.has(p.id)) &&
      linked >= model.parts.length * 0.65 &&
      calculated >= 2,
  };
}
export function patternOption(
  m: Model,
  title: string,
  detail: string,
  changes: string[],
): PatternOption {
  validateModel(m);
  const steps = stepsFor(m);
  const drivers = driversFor(m);
  const quality = designQuality(m, steps);
  if (!quality.complete || drivers.length < 2)
    throw Error(
      '当前构造不足以输出完整流程。请保留主体、连接和至少五个功能组，或补充结构要求。',
    );
  return { model: m, title, detail, steps, drivers, changes, quality };
}
function rotateVariants(n: number) {
  return [n, (n + 1) % 3, (n + 2) % 3];
}
function variantIndex(f: Family, s: string) {
  const pick = f.variants.findIndex((v) => s.includes(v));
  if (pick !== -1) return pick;
  if (
    /双门|带门|斜撑|遮光筒|带围栏|工具背架|带雨棚|运动侧护|防撞型|双层防撞/.test(
      s,
    )
  )
    return 2;
  if (
    /中柱|双柱门架|双层内胆|双风道|双圈|履带|双臂|方屏|滚筒|平屋面|扶手椅|四脚/.test(
      s,
    )
  )
    return 1;
  return 0;
}
function familyOptions(f: Family, s: string) {
  const params = inputs(f, s);
  const color = Object.keys(colors).find((k) => s.includes(k));
  return rotateVariants(variantIndex(f, s)).map((v) => {
    const recipe = recipeFor(f, v);
    for (const [i, val] of params) recipe.values[i] = val;
    if (color) recipe.color = colors[color];
    const m = f.mm ? buildPattern(f, recipe) : industrial(f, v, params);
    if (color && !f.mm) {
      const main =
        m.parts.find(
          (p) => p.name === '吸入段铸壳' || p.name.includes('曲轴箱'),
        ) ?? m.parts[0];
      m.parts = m.parts.map((p) =>
        p.color === main.color ? { ...p, color: colors[color] } : p,
      );
    }
    const changes = [...params].map(([i, v]) => {
      const [label, , , , unit] = f.fields[i];
      return (
        label +
        ' ' +
        (unit === 'u' && f.mm
          ? Number((v * f.mm).toPrecision(6)) + ' mm'
          : Number(v.toPrecision(6)) + ' ' + unit)
      );
    });
    if (color) changes.push(color);
    return {
      model: m,
      title: f.variants[v],
      detail: f.name + ' · ' + f.variants[v],
      changes,
    };
  });
}
function alternativesFor(m: Model, changes: string[]) {
  const f = sourceFamily(m),
    r = m.design?.recipe;
  const out = [
    {
      model: m,
      title: r && f ? f.variants[r.variant] : '当前构造',
      detail: '沿用当前快照的参数与构件',
      changes,
    },
  ];
  if (r && f) {
    for (const variant of rotateVariants(r.variant).slice(1)) {
      try {
        const next = rebuildPattern(m, { ...r, variant });
        out.push({
          model: next,
          title: f.variants[variant],
          detail: '沿用主参数，改为' + f.variants[variant],
          changes: [...changes, '更换构造：' + f.variants[variant]],
        });
      } catch {
        /* A manual override must not be overwritten by a variant switch. */
      }
    }
  } else if (f && !f.mm) {
    for (const v of [1, 2]) {
      try {
        const next = industrial(f, v, new Map(), m);
        if (
          out.some(
            (o) => JSON.stringify(next.parts) === JSON.stringify(o.model.parts),
          )
        )
          continue;
        out.push({
          model: next,
          title: f.variants[v],
          detail: '按现有装配参数派生',
          changes: [...changes, '调整为' + f.variants[v]],
        });
      } catch {
        /* Old partial projects may not contain a required control. */
      }
    }
  }
  for (const name of ['加强筋', '防滑脚垫', '铭牌', '护栏']) {
    if (out.length >= 3) break;
    if (m.groups?.some((g) => g.name === name)) continue;
    const log = [...changes],
      next = feature(m, name, log);
    out.push({
      model: { ...next, name: m.name + ' · ' + name + '型' },
      title: name + '型',
      detail: '保留原主体，追加' + name,
      changes: log,
    });
  }
  return out;
}

// Each input is an atomic edit: a failed clause never publishes the successful prefix.
export function planDesign(
  brief: string,
  current?: Model,
  category?: DesignCategory,
): PatternResult {
  const clean = brief.trim();
  if (!clean) throw Error('请描述要设计的物体、主要尺寸或希望更改的步骤。');
  const text = compact(clean),
    family = recognizeFamily(text);
  if (!current && !family)
    throw Error(
      '还不能确定物体。请说明具体对象和主要功能，例如“做一个五层书架，宽 1200 毫米”，或在九类测试库选择相近结构。',
    );
  if (!current && family && category && category !== family.category)
    throw Error(
      '描述与所选分类不符。请切换为「' +
        profiles[family.category].title +
        '」或使用自动识别。',
    );
  if (
    !current &&
    family?.id === 'r9' &&
    /\d+缸/.test(text) &&
    !/(?:^|[^\d])9缸/.test(text)
  )
    throw Error('本地星形发动机采用九缸结构，请指定每缸片数或改用自定义设计。');
  const clauses = text
    .replace(/(先[^，,；;]+)[，,](再|然后)/g, '$1$2')
    .split(/[，,；;。\n]|并且|同时/)
    .filter(Boolean);
  const candidates = current
    ? [
        {
          model: current,
          title: '当前快照',
          detail: '',
          changes: [] as string[],
        },
      ]
    : familyOptions(family!, text);
  const source = current
    ? '当前快照 · ' + current.name
    : '模式设计 · ' + family!.name;
  const processed = candidates.map(({ model, title, detail, changes }) => {
    let m = model;
    for (const clause of clauses) {
      if (
        alternatives.test(clause) &&
        !revise.test(clause) &&
        !/[0-9]+(?:步|层|片|级|条|列|榀|度|mm|u)/i.test(clause)
      )
        continue;
      const insert = clause.match(
        /^(?:请|帮我)?在(.+?)(之前|之后|前面|后面|前|后)(?:插入|添加|增加|加装|补上|新增|加上)(.+)$/,
      );
      if (insert) {
        const prior = stepsFor(m),
          anchor = prior[stageIndex(prior, insert[1])];
        const withExtra = feature(m, insert[3], changes),
          newSteps = stepsFor(withExtra);
        const target = newSteps.findIndex((s) => s.key === anchor.key) + 1;
        m = resequence(
          withExtra,
          '把第' + newSteps.length + '步移到第' + target + '步' + insert[2],
          changes,
        )!;
        continue;
      }
      const sorted = resequence(m, clause, changes);
      if (sorted) {
        m = sorted;
        continue;
      }
      const recipe = m.design?.recipe;
      if (current && recipe && /换成|改成|改用|替换为|切换到/.test(clause)) {
        const family = familyFor(recipe.family);
        const requested = clause.split(/换成|改成|改用|替换为|切换到/).at(-1)!;
        if (family && requested.length >= 2) {
          const choice = family.variants.findIndex(
            (v) => v.includes(requested) || requested.includes(v),
          );
          if (choice >= 0) {
            m = rebuildPattern(m, { ...recipe, variant: choice });
            changes.push('更换构造：' + family.variants[choice]);
            continue;
          }
        }
      }
      const replace = clause.match(
        /^(?:请|将|把)?(?:第)?(.+?)(?:替换为|替换成|换成)(.+)$/,
      );
      if (replace) {
        const pos = stageIndex(stepsFor(m), replace[1]);
        m = remove(m, replace[1], changes);
        m = feature(m, replace[2], changes);
        const steps = stepsFor(m);
        if (pos !== steps.length - 1)
          m = resequence(
            m,
            '把第' + steps.length + '步移到第' + (pos + 1) + '步',
            changes,
          )!;
        continue;
      }
      const edit = clause.match(revise);
      if (edit && !/\d+(?:条|片|个|根|颗|层|榀)/.test(edit[2])) {
        m = /移除|去掉|删除|取消|拆掉/.test(edit[1])
          ? remove(m, edit[2], changes)
          : feature(m, edit[2], changes);
        continue;
      }
      if (!current) {
        if (
          /(?:步之|改流程|增加|删除|移除|换成|调换)/.test(clause) &&
          !family?.match.test(clause)
        )
          throw Error('未能应用「' + clause + '」，请检查步骤名、数量或参数。');
        const add = clause.match(
          /(?:并加装|并增加|并添加|并加上|带有|配有|带)(加强筋|铭牌|防滑脚垫|护栏|提手|防护罩|把手)/,
        );
        if (add) m = feature(m, add[1], changes);
        continue;
      }
      const f = sourceFamily(m);
      const params = f ? inputs(f, clause) : new Map<number, number>();
      if (f && params.size) {
        for (const [i, value] of params) {
          const key =
            f.id === 'pump'
              ? ['stage-count', 'stage-length', 'motor-fins']
              : ['repeat', 'bore', 'rocker-angle'];
          m = rework(m, f.mm ? 'pattern-' + i : key[i], value);
          changes.push(f.fields[i][0] + ' → ' + value + ' ' + f.fields[i][4]);
        }
        continue;
      }
      const color = Object.keys(colors).find((k) => clause.includes(k));
      if (color) {
        const old = m.design?.recipe;
        if (old) m = rebuildPattern(m, { ...old, color: colors[color] });
        else {
          const target = m.parts[0].color;
          m = {
            ...m,
            parts: m.parts.map((p) =>
              p.color === target ? { ...p, color: colors[color] } : p,
            ),
          };
        }
        changes.push('主体颜色 → ' + color);
        continue;
      }
      const local = localReply({ model: m, ids: [] }, clause);
      if (local.type !== 'proposal')
        throw Error(
          '无法应用「' +
            clause +
            '」。可输入“把第 3 步移到第 2 步之前”“加装铭牌”或参数名与目标值。',
        );
      m = local.model;
      changes.push(local.summary ?? local.title);
    }
    return { model: m, title, detail, changes };
  });
  const choices = current
    ? alternativesFor(processed[0].model, processed[0].changes)
    : processed;
  const options = choices.map((c) =>
    patternOption(c.model, c.title, c.detail, c.changes),
  );
  return {
    source,
    brief: clean,
    history: [clean],
    options,
    category: categoryOf(options[0].model),
  };
}
export function adjustOption(
  candidate: PatternOption,
  id: string,
  value: number,
) {
  const d = candidate.drivers.find((t) => t.id === id);
  if (!d) throw Error('参数不在当前方案中。');
  const updated = drive(candidate.model, d, value);
  if (updated === candidate.model) return candidate;
  return patternOption(updated, candidate.title, candidate.detail, [
    ...candidate.changes,
    d.label + '：' + d.value + ' → ' + value + ' ' + unitFor(d),
  ]);
}
export function projectFromOption(
  plan: PatternResult,
  index: number,
  limit?: number,
  name?: string,
) {
  const selected = plan.options[index];
  if (!selected) throw Error('请先选择一个同类方案。');
  const { model, steps, changes, drivers } = selected;
  verifyOrder(model, steps);
  const main = drivers[0],
    cap = limit ?? model.parts.length;
  if (!Number.isSafeInteger(cap) || cap < model.parts.length)
    throw Error(
      '当前方案需要 ' + model.parts.length + ' 件，请提高上限或修改参数。',
    );
  const preview = {
    model,
    steps,
    control: {
      id: main.id,
      target: main.targets[0],
      label: main.label,
      min: main.min,
      max: main.max,
      value: main.value,
      unit: unitFor(main),
    },
  };
  const project = buildGuidedProject(preview, {
    source: plan.source,
    goal: 'process',
    scope: '整体 · ' + profiles[plan.category].title,
    depth: 'detail',
    limit: cap,
    name: name?.trim() || model.name,
    linked: true,
    panels: ['measure', 'make', 'production', 'packing'],
    answers: [
      ...plan.history.map((s, i) => ({
        question: i ? '流程修改 ' + i : '设计需求',
        answer: s,
      })),
      { question: '选用方案', answer: selected.title },
      {
        question: '同类备选',
        answer: plan.options
          .filter((_, j) => j !== index)
          .map((c) => c.title)
          .join(' / '),
      },
      ...(changes.length
        ? [{ question: '构造与参数变化', answer: changes.join('；') }]
        : []),
    ],
  });
  if (plan.source.startsWith('GPT-') && project.build) {
    project.build.alternatives = plan.options
      .filter((_, j) => j !== index)
      .map(({ model, title, detail }) => ({ model, title, detail }));
  }
  return project;
}
export function resumeDesign(
  m: Model,
  record: BuildRecord | undefined,
  command: string,
): PatternResult {
  if (!record?.alternatives) return planDesign(command, m);
  const current = patternOption(
    m,
    record.answers.find((a) => a.question === '选用方案')?.answer ?? m.name,
    '保留当前编辑',
    [],
  );
  const others = record.alternatives.map((o) =>
    patternOption(o.model, o.title, o.detail, []),
  );
  const plan: PatternResult = {
    source: record.source,
    category: categoryOf(m),
    brief: command,
    history: [command],
    options: [current, ...others],
  };
  return alternatives.test(command) && !/[，,；;]/.test(command)
    ? plan
    : continueDesign(plan, 0, command);
}
export function continueDesign(
  plan: PatternResult,
  index: number,
  command: string,
) {
  const pick = command
    .trim()
    .match(
      /^(?:请|切换到|使用|选用|选择|采用|改用|换成|用)*(?:方案)?\s*([ABC])(?:方案)?[，,、；;\s]*(?:再|然后)?/i,
    );
  const at = pick ? 'ABC'.indexOf(pick[1].toUpperCase()) : index;
  const selected = plan.options[at],
    edit = pick ? command.trim().slice(pick[0].length) : command;
  const history = [...plan.history, command.trim()];
  if (pick && !edit)
    return {
      ...plan,
      history,
      options: [selected, ...plan.options.filter((_, i) => i !== at)],
    };
  const next = planDesign(edit, selected.model);
  const options = next.options.map((c) => ({
    ...c,
    changes: [...selected.changes, ...c.changes],
  }));
  // Custom objects have no built-in family to regenerate. Keep the actual
  // structural alternatives, replaying the same edit on each compatible one.
  if (plan.source.startsWith('GPT-') && plan.options.length === 3) {
    const others = plan.options.filter((_, i) => i !== at);
    const alternatives = others.map((o) => {
      const updated = planDesign(edit, o.model).options[0];
      return {
        ...updated,
        title: o.title,
        detail: o.detail,
        changes: [...o.changes, ...updated.changes],
      };
    });
    return {
      ...next,
      source: plan.source,
      history,
      options: [
        { ...options[0], title: selected.title, detail: selected.detail },
        ...alternatives,
      ],
    };
  }
  return { ...next, source: plan.source, history, options };
}
