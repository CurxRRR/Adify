import {
  profiles,
  envelope,
  expandFrame,
  num,
  type Frame,
  type Ring,
} from './design-study.ts';
import type { Model, Part, DesignCategory } from './primitive-model';

export type StudyStep = { name: string; detail: string; ids: string[] };
export type StudyProcess = 'formation' | 'make' | 'production' | 'packing';
export const processTitle = {
  formation: '约束推演',
  make: '制造流程',
  production: '生产装配',
  packing: '打包流程',
};
const names = (list: Part[]) =>
  list
    .slice(0, 2)
    .map((p) => p.name)
    .join('、') + (list.length > 2 ? '等' : '');
const idOf = (p: Part) => p.id;

// Ordered by functional role. Parent edges override every heuristic, even with
// out-of-order imports and assemblies spanning several overlapping named groups.
const roles: Record<DesignCategory, RegExp[]> = {
  machine: [
    /基座|机座|箱体|机匣|底盘|曲轴箱|底座|撬座|阀体|安装板|底板|支座/,
    /轴|气缸|缸筒|泵壳|叶轮|传动|阀杆|散热片|齿轮|滑块|联轴/,
    /管|线|阀|电机|附件|仪表|罩|盖|法兰|接头/,
  ],
  transport: [
    /骨架|底盘|基板|车架/,
    /悬架|车轮|转轴|肢|腿|翼|轮毂|桥/,
    /外壳|面罩|镜|相机|传感|摄像|仪器|天线/,
  ],
  architecture: [
    /基础|台基|地面|平台|踏步|地基/,
    /柱|梁|支|框架/,
    /墙|顶|檐|屋|玻璃|格栅|背屏/,
  ],
  furniture: [
    /板|座面|台面|桌面|框/,
    /支腿|脚|方腿|凳腿|支撑/,
    /横档|牙板|榫|楔|连杆/,
  ],
  electronics: [
    /底座|机壳|脚垫|底盘|底板|灯柱/,
    /扬声器|线圈|灯头|灯泡|镜头|镜片|屏幕|电路|芯片/,
    /罩|盖|面板|边缘|肋|握把|提手/,
  ],
  wearable: [
    /内圈|框|底壳|基带|内衬/,
    /带|支撑|臂|架|外壳/,
    /扣|轴|卡|铰|关节/,
  ],
  vessel: [/底|基座/, /瓶身|壁|罐体|杯身|盒身|侧板/, /口|盖|密封|把|手柄/],
  creative: [/核心|主体|躯干|基座/, /手|脚|支架|身体|头/, /衣|面|装饰|尾|耳/],
  general: [/基准|基座|底|主体/, /支承|支撑|连接|框/, /附|罩|板/],
};
function role(category: DesignCategory, p: Part) {
  if (
    /螺钉|螺帽|螺栓|垫圈|铭文|铭牌|紧固|铆钉|刻线|端子|装饰|锁片/.test(p.name)
  )
    return 3;
  const i = roles[category].findIndex((re) => re.test(p.name));
  return i >= 0 ? i : !p.relation ? 0 : p.relation.type === 'attach' ? 2 : 1;
}
function dependencyOrder(parts: Part[]) {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const result: Part[] = [],
    seen = new Set<string>();
  for (const p of parts) {
    const chain: Part[] = [];
    let cursor: Part | undefined = p;
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      chain.push(cursor);
      cursor = cursor.relation ? byId.get(cursor.relation.parentId) : undefined;
    }
    for (const part of chain.reverse()) result.push(part);
  }
  return result;
}
function explain(list: Part[], model: Model) {
  const groupIds = new Set(list.map(idOf));
  const groups = (model.groups ?? []).filter((g) =>
    g.partIds.some((id) => groupIds.has(id)),
  );
  const prefix = groups.length
    ? groups
        .slice(0, 2)
        .map((g) => g.name.replace(/^\d+\s*[/·]\s*/, ''))
        .join('、') + (groups.length > 2 ? '等' : '')
    : names(list);
  return prefix + ' · ' + list.length + ' 件';
}
function operation(p: Part, category: DesignCategory) {
  if (p.surface?.sweep || /弯管|管段|线缆|软管/.test(p.name))
    return p.surface?.finish === 'rubber' || /线缆|软管|引线/.test(p.name)
      ? '柔性件与布线'
      : '管件与弯制';
  if (
    p.surface?.hex ||
    /螺栓|螺母|螺钉|螺帽|紧固|垫片|垫圈|铆钉|密封圈/.test(p.name)
  )
    return '标准件与密封件';
  if (category === 'furniture' && p.kind === 'box')
    return /腿|榫|楔|横档|牙板/.test(p.name) ? '支撑与榫接加工' : '板件开料';
  if (category === 'architecture' && /梁|柱|木格|框/.test(p.name))
    return '型材定尺与节点';
  if (
    category === 'electronics' &&
    /电路|控制|按键|旋钮|开关|镜头|灯头|灯泡/.test(p.name)
  )
    return '功能件选配';
  if (/壳|铸|缸体|机匣|泵体/.test(p.name)) return '壳体制备';
  if (['cylinder', 'torus', 'cone'].includes(p.kind))
    return category === 'architecture' ? '圆形构件预制' : '回转件与圆形轮廓';
  if (p.kind === 'sphere') return '曲面件成形';
  if (
    /板|罩|格栅|片|肋/.test(p.name) &&
    Math.min(...p.size) < Math.max(...p.size) * 0.18
  )
    return '薄板与片材';
  return profiles[category].forming;
}
const methods: Record<string, string> = {
  回转件与圆形轮廓: '按外径、轴向长度归并，核对同轴基准与端面。',
  管件与弯制: '依中心线核对弯曲半径、端点和接口。分段素体不是独立采购件。',
  柔性件与布线: '沿路径检查弯折、夹持点和端接余量。',
  标准件与密封件: '按接口位置复核规格，采购前确认标准件型号。',
  支撑与榫接加工: '核对斜切角、榫孔方向与配对关系。',
  板件开料: '按板宽、板厚和纹理方向排料。',
  型材定尺与节点: '按构件跨度分组，复核标高和拼接端点。',
  薄板与片材: '核对板厚、成形方向与折边位置。',
  功能件选配: '检查开口、安装面和操作间隙。',
  壳体制备: '先定义分型与安装基准，再核对开口和接触面。',
  曲面件成形: '复核曲率变化和分界面。',
};
const routes: Record<string, string> = {
  回转件与圆形轮廓: '选坯 → 建立回转基准 → 轮廓成形 → 同轴复核',
  管件与弯制: '提取中心线 → 核对弯曲段 → 弯制 → 端口对位',
  柔性件与布线: '量取路径 → 预留弯折量 → 端接 → 固定复核',
  标准件与密封件: '识别规格 → 选配 → 来料检查',
  支撑与榫接加工: '定尺 → 配对划线 → 榫接成形 → 试装',
  板件开料: '核对板厚 → 排料 → 下料 → 修边',
  型材定尺与节点: '放样 → 构件定尺 → 节点处理 → 拼接检查',
  薄板与片材: '核对展开 → 裁切 → 成形 → 边缘检查',
  功能件选配: '核对接口 → 选件 → 试配 → 功能复核',
  壳体制备: '确定分型 → 制备毛坯 → 修整接口 → 验形',
  曲面件成形: '截面放样 → 曲面成形 → 轮廓复核',
};
export function makeSteps(model: Model, category: DesignCategory): StudyStep[] {
  const batches = new Map<string, Part[]>();
  for (const p of model.parts) {
    const key = operation(p, category);
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key)!.push(p);
  }
  return Array.from(batches, ([name, list]) => ({
    name,
    ids: list.map(idOf),
    detail:
      (routes[name] ?? '备料 → ' + name + ' → 检视') +
      '。' +
      (methods[name] ?? profiles[category].finish + '。') +
      ' ' +
      names(list),
  }));
}
export function assemblySteps(
  model: Model,
  category: DesignCategory,
  design = false,
  pattern?: Ring,
): StudyStep[] {
  const sorted = dependencyOrder(model.parts);
  const order = new Map<string, number>();
  const depths = new Map<string, number>();
  let maxDepth = 0;
  const siblings = new Map<string, number>();
  function family(p: Part) {
    return (
      p.kind +
      '|' +
      p.name.replace(/[\d\s.-]+/g, '') +
      '|' +
      (p.relation?.parentId ?? '')
    );
  }
  for (const p of sorted) {
    const depth = p.relation ? (depths.get(p.relation.parentId) ?? 0) + 1 : 0;
    depths.set(p.id, depth);
    maxDepth = Math.max(maxDepth, depth);
    const origin = family(p);
    siblings.set(origin, (siblings.get(origin) ?? 0) + 1);
  }
  const buckets = new Map<number, Part[]>();
  const ringIds = new Set(pattern?.members.map(idOf));
  const prototype = pattern?.members[0];
  const ringDepth = prototype ? depths.get(prototype.id)! : -1;
  const byId = new Map(model.parts.map((p) => [p.id, p]));
  for (const p of sorted) {
    const parent = p.relation ? (order.get(p.relation.parentId) ?? 0) : 0;
    const level = depths.get(p.id)!;
    // Keep the reference level separate. Show the seed before the rest of a
    // detected radial array. All of its descendants wait for the complete ring.
    let stage = Math.max(parent, role(category, p));
    if (design && maxDepth > 0) {
      const rank =
        level === 0
          ? 0
          : 1 + Math.floor(((level - 1) * 7) / Math.max(7, maxDepth));
      stage = rank * 4;
      if (pattern && level >= ringDepth) {
        if (level > ringDepth) stage += 3;
        else if (ringIds.has(p.id)) stage += p.id === prototype?.id ? 1 : 2;
      }
      stage = Math.max(parent, stage);
    }
    order.set(p.id, stage);
    if (!buckets.has(stage)) buckets.set(stage, []);
    buckets.get(stage)!.push(p);
  }
  const steps = Array.from(buckets)
    .sort(([a], [b]) => a - b)
    .map(([i, items]) => {
      const parent = items.find((p) => p.relation);
      const stacked = items.filter((p) => p.relation?.type === 'stack').length;
      const side = items.filter((p) => p.relation?.type === 'side').length;
      const repeats = items.filter(
        (p) => (siblings.get(family(p)) ?? 0) >= 3,
      ).length;
      const calculated = items.filter((p) =>
        Object.values(p.formulas ?? {}).some((f) => f?.includes('parent')),
      ).length;
      const seed = items[0].id === prototype?.id;
      const array = !!pattern && !seed && items.every((p) => ringIds.has(p.id));
      const prominent = items.reduce((a, b) =>
        a.size.reduce((v, t) => v * t, 1) >= b.size.reduce((v, t) => v * t, 1)
          ? a
          : b,
      );
      const subject = prominent.name
        .replace(/^气缸\s*\d+\s*·\s*/, '')
        .replace(/\s+\d+$/, '')
        .slice(0, 12);
      const action = !i
        ? '基准'
        : Object.values(prominent.formulas ?? {}).some((v) =>
              v.includes('parent'),
            )
          ? '定尺'
          : (siblings.get(family(prominent)) ?? 0) >= 3
            ? '重复'
            : prominent.relation?.type === 'stack'
              ? '上叠'
              : prominent.relation?.type === 'side'
                ? '侧接'
                : '随附';
      const title =
        design && maxDepth > 0
          ? seed
            ? '建立阵列母件'
            : array
              ? '等分排布 × ' + pattern.members.length
              : action + ' · ' + subject
          : profiles[category].sequence[i];
      const counts = [
        stacked && '上叠 ' + stacked,
        side && '侧接 ' + side,
        calculated && '父尺寸公式 ' + calculated,
        repeats && '重复件 ' + repeats,
      ]
        .filter(Boolean)
        .join(' · ');
      const calculatedPart = items.find(
        (p) =>
          p.relation &&
          Object.values(p.formulas ?? {}).some((v) => v.includes('parent')),
      );
      const example = calculatedPart ?? parent;
      const formula = Object.entries(calculatedPart?.formulas ?? {}).find(
        ([, s]) => s?.includes('parent'),
      );
      const driver = example?.relation
        ? byId.get(example.relation.parentId)
        : undefined;
      const evidence =
        driver && example
          ? ' ' +
            driver.name +
            ' → ' +
            example.name +
            (formula
              ? '：' + formula[0].toUpperCase() + ' = ' + formula[1]
              : '') +
            '。'
          : '';
      const operation = design
        ? !parent
          ? profiles[category].principle
          : array
            ? '共享轴心，360° ÷ ' +
              pattern.members.length +
              ' = ' +
              num(360 / pattern.members.length) +
              '°。'
            : (counts || '按父件姿态传递相对偏移') + '。' + evidence
        : i === 3
          ? profiles[category].finish + '。'
          : '按连接顺序定位，复核部件接口。';
      return {
        name: title,
        ids: items.map(idOf),
        detail: explain(items, model) + '。' + operation,
      };
    });
  if (steps.length > 1 || sorted.length < 2) return steps;
  // Imported loose objects may have neither parents nor descriptive names.
  // Use real groups or progressive batches instead of inventing support links.
  const n = Math.ceil(sorted.length / 4);
  return Array.from({ length: Math.ceil(sorted.length / n) }, (_, i) => {
    const batch = sorted.slice(i * n, (i + 1) * n);
    return {
      name: '分批展开 ' + (i + 1),
      ids: batch.map(idOf),
      detail: explain(batch, model) + '。按现有构成顺序显示，未推定物理接触。',
    };
  });
}

export type PackageUnit = {
  name: string;
  ids: string[];
  inside: Frame;
  buffer: Frame;
  outside: Frame;
  volume: number;
};
export function packages(
  model: Model,
  world: Part[],
  split: boolean,
  pad: number,
  wall: number,
): PackageUnit[] {
  if (![pad, wall].every((v) => Number.isFinite(v) && v >= 0))
    throw new Error('缓冲与壁厚必须为非负数。');
  const remaining = new Map(world.map((p) => [p.id, p])),
    result: PackageUnit[] = [];
  function pack(name: string, ids: string[]) {
    const batch: Part[] = [];
    for (const id of ids) {
      const part = remaining.get(id);
      if (part) {
        batch.push(part);
        remaining.delete(id);
      }
    }
    if (!batch.length) return;
    const inside = envelope(batch),
      buffer = expandFrame(inside, pad),
      outside = expandFrame(buffer, wall);
    result.push({
      name,
      ids: batch.map(idOf),
      inside,
      buffer,
      outside,
      volume: outside.size.reduce((a, b) => a * b, 1),
    });
  }
  if (split)
    for (const group of model.groups ?? []) pack(group.name, group.partIds);
  pack(result.length ? '未分组部件' : model.name, [...remaining.keys()]);
  return result;
}
export function packingSteps(
  box: PackageUnit,
  category: DesignCategory,
): StudyStep[] {
  return [
    {
      name: '核对净尺寸',
      detail: box.name + ' · 保持当前朝向，检查外廓和突出部件。',
      ids: box.ids,
    },
    { name: '加入缓冲层', detail: profiles[category].packaging, ids: box.ids },
    {
      name: '封箱与核量',
      detail:
        '各向外尺寸 = 净尺寸 + 2 ×（单侧缓冲 + 壁厚）。按外箱体积核对运输空间。',
      ids: box.ids,
    },
  ];
}
function escapeCsv(value: string | number) {
  const text = String(value);
  return (
    '"' +
    (/^[\s]*[=+@-]/.test(text) ? "'" : '') +
    text.replaceAll('"', '""') +
    '"'
  );
}
export function studyTable(
  model: Model,
  world: Part[],
  category: DesignCategory,
  mode: StudyProcess,
  steps: StudyStep[],
  boxes: PackageUnit[],
  quantity: number,
  mm?: number,
) {
  const rows: (string | number)[][] = [];
  const units = mm ? 'mm' : 'u';
  const head = (
    mode === 'packing'
      ? ['外箱宽 X', '外箱高 Y', '外箱深 Z']
      : ['零件局部宽', '零件局部高', '零件局部深']
  ).map((s) => s + ' (' + units + ')');
  const format = (v: number) => num(v * (mm ?? 1));
  if (mode === 'packing') {
    rows.push([
      '箱组',
      '素体数',
      '箱数',
      ...head,
      '体积 (' + units + '³/箱)',
      '说明',
    ]);
    for (const b of boxes)
      rows.push([
        b.name,
        b.ids.length,
        quantity,
        ...b.outside.size.map(format),
        num(b.volume * (mm ?? 1) ** 3),
        profiles[category].packaging,
      ]);
  } else {
    const byId = new Map(world.map((p) => [p.id, p]));
    const groupNames = new Map<string, string[]>();
    for (const g of model.groups ?? [])
      for (const id of g.partIds)
        groupNames.set(id, [...(groupNames.get(id) ?? []), g.name]);
    rows.push([
      '阶段',
      '任务',
      '素体 ID',
      '名称',
      '所属组',
      '形体',
      '表面',
      '数量',
      ...head,
      '连接',
      '父部件',
      '说明（示意，非工艺定额）',
    ]);
    steps.forEach((step, i) =>
      step.ids.forEach((id) => {
        const p = byId.get(id)!;
        rows.push([
          i + 1,
          step.name,
          id,
          p.name,
          groupNames.get(id)?.join(' / ') || '',
          p.kind,
          p.surface?.finish ?? '',
          quantity,
          ...p.size.map(format),
          p.relation?.type ?? '',
          p.relation?.parentId ?? '',
          step.detail,
        ]);
      }),
    );
  }
  return (
    '\ufeff' + rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n')
  );
}
