import {
  primitiveKinds,
  designCategories,
  type DesignCategory,
  makePart,
  validateModel,
  commitSnapshot,
  createProject,
  resolveParts,
  type Model,
  type Project,
  type Vec3,
  type PrimitiveKind,
  type Snapshot,
  type BuildControl,
} from './primitive-model.ts';
import { envelope, categoryOf, num, type Frame } from './design-study.ts';
import { liveDrivers } from './parameter-set.ts';
import { drive, unitFor } from './design-drivers.ts';
import {
  arrayModel,
  extract,
  fuse,
  maxFlowParts,
  rotate,
  selection,
  stretch,
  translate,
  type Axis,
  type Fusion,
} from './flow-geometry.ts';

export const flowKinds = {
  source: '模型',
  solid: '素体',
  number: '参数',
  control: '参数修改',
  stretch: '拉伸',
  move: '平移',
  rotate: '旋转',
  array: '阵列',
  extract: '提取',
  merge: '融合',
  output: '结果',
} as const;
export type Kind = keyof typeof flowKinds;
export type Slot =
  | 'value'
  | 'count'
  | 'pitch'
  | 'x'
  | 'y'
  | 'z'
  | 'gap'
  | 'weight';
export type Port = 'a' | 'b' | Slot;
export const metrics = {
  width: '外廓宽 X',
  height: '外廓高 Y',
  depth: '外廓深 Z',
  parts: '素体数',
} as const;
export type Metric = keyof typeof metrics | Slot;
export type Binding = {
  from: string;
  metric: Metric;
  gain: number;
  offset: number;
  inverse?: boolean;
};
export type FlowNode = {
  id: string;
  kind: Kind;
  name: string;
  category?: DesignCategory;
  range?: { min: number; max: number; integer: boolean };
  a?: string;
  b?: string;
  fields?: Partial<Record<Slot, number | Binding>>;
  snapshot?: string;
  asset?: Model;
  axis?: Axis;
  scope?: string;
  driver?: string;
  target?: string;
  shape?: PrimitiveKind;
  color?: string;
  circular?: boolean;
  align?: Fusion;
  pin?: 'start' | 'center' | 'end';
};
export type XY = { x: number; y: number };
export type FlowGraph = {
  version: 1;
  nodes: FlowNode[];
  positions: Record<string, XY>;
  output: string;
};
export type FlowInput = { key: Slot; label: string; value: number };
export type Evaluation = {
  model?: Model;
  frame?: Frame;
  values: Partial<Record<Metric, number>>;
  error?: string;
  note: string;
};
export type Edge = { from: string; to: string; port: Port };
export const isModelPort = (port: Port) => port === 'a' || port === 'b';
export const hasInput = (kind: Kind) =>
  kind !== 'number' && kind !== 'source' && kind !== 'solid';
const isText = (s: unknown): s is string => typeof s === 'string' && !!s.trim();
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && !!v && !Array.isArray(v);
const own = (v: object, k: string) => Object.hasOwn(v, k);
export const axisLabel = (n: FlowNode) => 'XYZ'[n.axis ?? 1];
const sizeLabels = ['宽 X', '高 Y', '深 Z'];
const varKeys = ['x', 'y', 'z'] as const;
export function inputs(n: FlowNode): FlowInput[] {
  const number = (key: Slot, label: string, value = 0) => ({
    key,
    label,
    value,
  });
  const xyz = varKeys.map((k, i) =>
    number(
      k,
      n.kind === 'solid' ? sizeLabels[i] : '偏移 ' + k.toUpperCase(),
      n.kind === 'solid' ? 1 : 0,
    ),
  );
  switch (n.kind) {
    case 'number':
      return [number('value', '数值', 1)];
    case 'control':
      return [number('value', '目标值', 1)];
    case 'solid':
    case 'move':
      return xyz;
    case 'stretch':
      return [number('value', '目标长度', 1)];
    case 'rotate':
      return [number('value', '角度 °', 30)];
    case 'array':
      return [
        number('count', '数量', 3),
        number('pitch', n.circular ? '半径' : '中心距', 2),
      ];
    case 'merge':
      return n.align === 'blend'
        ? [number('weight', 'B 权重', 0.5)]
        : [...(n.align !== 'overlay' ? [number('gap', '间隙')] : []), ...xyz];
    default:
      return [];
  }
}
export function outputMetrics(n: FlowNode) {
  const entries: { key: Metric; label: string }[] = inputs(n).map(
    ({ key, label }) => ({ key, label }),
  );
  if (n.kind !== 'number')
    for (const key of Object.keys(metrics) as (keyof typeof metrics)[])
      entries.push({ key, label: metrics[key] });
  return entries;
}
export function edges(n: FlowNode): Edge[] {
  const all: Edge[] = [];
  if (n.a) all.push({ from: n.a, to: n.id, port: 'a' });
  if (n.b) all.push({ from: n.b, to: n.id, port: 'b' });
  for (const { key } of inputs(n)) {
    const v = n.fields?.[key];
    if (typeof v === 'object' && v)
      all.push({ from: v.from, to: n.id, port: key });
  }
  return all;
}
export function ordered(nodes: FlowNode[]) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  if (byId.size !== nodes.length) throw Error('存在重复的节点标识。');
  const out: FlowNode[] = [],
    done = new Set<string>(),
    path = new Set<string>();
  function visit(id: string) {
    if (done.has(id)) return;
    if (path.has(id)) throw Error('连线会形成循环，请改接其他上游节点。');
    const n = byId.get(id);
    if (!n) throw Error('引用的节点不存在。');
    path.add(id);
    for (const e of edges(n)) {
      visit(e.from);
      const src = byId.get(e.from)!;
      if (isModelPort(e.port)) {
        if (
          !hasInput(n.kind) ||
          (e.port === 'b' && n.kind !== 'merge') ||
          src.kind === 'number'
        )
          throw Error('模型端口只能连接模型输出。');
      } else {
        const binding = n.fields![e.port] as Binding;
        if (!outputMetrics(src).some((m) => m.key === binding.metric))
          throw Error('所选节点没有该数值输出。');
      }
    }
    done.add(id);
    path.delete(id);
    out.push(n);
  }
  nodes.forEach((n) => visit(n.id));
  return out;
}
export function parseFlow(raw: unknown, project: Project): FlowGraph {
  if (
    !isRecord(raw) ||
    raw.version !== 1 ||
    !Array.isArray(raw.nodes) ||
    !raw.nodes.length ||
    raw.nodes.length > 256 ||
    !isRecord(raw.positions) ||
    !isText(raw.output)
  )
    throw Error('建模链路格式无效。');
  const positions = raw.positions;
  if (Object.keys(positions).length !== raw.nodes.length)
    throw Error('节点与位置数量不一致。');
  for (const n of raw.nodes) {
    if (
      !isRecord(n) ||
      !isText(n.id) ||
      !isText(n.name) ||
      !isText(n.kind) ||
      !own(flowKinds, n.kind) ||
      !own(positions, n.id)
    )
      throw Error('链路节点缺少名称、类型或位置。');
    const pos = positions[n.id];
    if (
      !isRecord(pos) ||
      ![pos.x, pos.y].every(
        (v) => Number.isFinite(v) && Math.abs(Number(v)) <= 1e6,
      )
    )
      throw Error('节点坐标无效。');
    if (n.kind === 'source') {
      if (n.asset !== undefined) validateModel(n.asset);
      if (
        n.snapshot !== undefined &&
        (!isText(n.snapshot) ||
          n.asset !== undefined ||
          !project.snapshots.some((s) => s.id === n.snapshot))
      )
        throw Error('引用的模型快照不存在。');
    } else if (n.asset !== undefined || n.snapshot !== undefined)
      throw Error('修改器不能内嵌模型。');
    const optional = (k: string, values: (string | number)[]) =>
      n[k] === undefined || values.includes(n[k] as string);
    if (
      !optional('axis', [0, 1, 2]) ||
      !optional('category', [...designCategories]) ||
      !optional('align', ['stack', 'overlay', 'blend']) ||
      !optional('pin', ['start', 'center', 'end']) ||
      !optional('shape', [...primitiveKinds]) ||
      (n.circular !== undefined && typeof n.circular !== 'boolean') ||
      ['a', 'b', 'scope', 'driver', 'target', 'color'].some(
        (k) => n[k] !== undefined && !isText(n[k]),
      )
    )
      throw Error('链路节点配置无效。');
    if (
      n.range !== undefined &&
      (n.kind !== 'number' ||
        !isRecord(n.range) ||
        !Number.isFinite(n.range.min) ||
        !Number.isFinite(n.range.max) ||
        typeof n.range.integer !== 'boolean')
    )
      throw Error('数值节点的调节范围无效。');
    if (n.fields !== undefined) {
      if (!isRecord(n.fields)) throw Error('节点参数无效。');
      for (const [key, v] of Object.entries(n.fields)) {
        if (!inputs(n as FlowNode).some((f) => f.key === key))
          throw Error('修改器中有未声明的参数。');
        if (
          !Number.isFinite(v) &&
          !(
            isRecord(v) &&
            isText(v.from) &&
            isText(v.metric) &&
            Number.isFinite(v.gain) &&
            (v.inverse === undefined || typeof v.inverse === 'boolean') &&
            Number.isFinite(v.offset)
          )
        )
          throw Error('跨节点参数无效。');
      }
    }
  }
  const sorted = ordered(raw.nodes as FlowNode[]);
  if (!sorted.some((n) => n.id === raw.output)) throw Error('缺少结果节点。');
  return structuredClone(raw) as FlowGraph;
}

export function patchNode(
  graph: FlowGraph,
  id: string,
  patch: Partial<FlowNode>,
) {
  const nodes = graph.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n));
  ordered(nodes);
  return { ...graph, nodes };
}
export function connect(
  graph: FlowGraph,
  id: string,
  port: Port,
  from?: string,
  metric?: Metric,
) {
  const n = graph.nodes.find((a) => a.id === id);
  if (!n) throw Error('找不到目标节点。');
  if (isModelPort(port)) return patchNode(graph, id, { [port]: from });
  const source = graph.nodes.find((s) => s.id === from);
  const field = inputs(n).find((k) => k.key === port);
  if (!field) throw Error('找不到输入参数。');
  if (from && !source) throw Error('找不到参数来源。');
  const value: Binding | number = source
    ? {
        from: source.id,
        metric: metric ?? outputMetrics(source)[0].key,
        gain: 1,
        offset: 0,
      }
    : field.value;
  return patchNode(graph, id, { fields: { ...n.fields, [port]: value } });
}
export function withoutNode(
  graph: FlowGraph,
  id: string,
  results?: Map<string, Evaluation>,
) {
  if (graph.nodes.length === 1) throw Error('请至少保留一个节点。');
  const nodes = graph.nodes
    .filter((n) => n.id !== id)
    .map((n) => {
      if (!edges(n).some((e) => e.from === id)) return n;
      const fields = { ...n.fields };
      for (const key of Object.keys(fields) as Slot[])
        if ((fields[key] as Binding)?.from === id) {
          const last = results?.get(n.id)?.values[key];
          if (last !== undefined) fields[key] = last;
          else delete fields[key];
        }
      return {
        ...n,
        a: n.a === id ? undefined : n.a,
        b: n.b === id ? undefined : n.b,
        fields,
      };
    });
  const positions = { ...graph.positions };
  delete positions[id];
  return {
    ...graph,
    nodes,
    positions,
    output: graph.output === id ? nodes.at(-1)!.id : graph.output,
  };
}

export function controls(m: Model, scope?: string, control?: BuildControl) {
  return liveDrivers(
    m,
    resolveParts(m.parts),
    categoryOf(m),
    scope ? selection(m, scope) : [],
    control,
  );
}
export function newNode(
  kind: Kind,
  source?: FlowNode,
  model?: Model,
  id: string = crypto.randomUUID(),
): FlowNode {
  const n: FlowNode = { id, kind, name: flowKinds[kind] };
  if (hasInput(kind) && source?.kind !== 'number') n.a = source?.id;
  if (kind === 'solid') {
    n.shape = 'box';
    n.color = '#779aaf';
  }
  if (kind === 'control' && model) {
    const d = controls(model)[0];
    if (d) {
      n.driver = d.id;
      n.target = d.targets[0];
      n.fields = { value: d.value };
      n.name = d.label;
    }
  }
  if (kind === 'array') {
    n.axis = 0;
    n.fields = {
      count: 2,
      pitch: model ? envelope(resolveParts(model.parts)).size[0] * 1.1 : 2,
    };
  }
  if (kind === 'stretch' && model?.parts.length) {
    const p =
      model.parts.find((part) => !part.relation && !part.formulas?.h) ??
      model.parts[0];
    n.scope = 'p:' + p.id;
    n.fields = { value: p.size[1] * 1.2 };
  }
  if (kind === 'extract' && model?.parts.length)
    n.scope = model.groups?.length
      ? 'g:' + model.groups[0].id
      : 'p:' + model.parts[0].id;
  if (kind === 'move') n.fields = { x: 1 };
  return n;
}
export function startFlow(current: Snapshot): FlowGraph {
  const src: FlowNode = { id: 'source', name: '当前快照', kind: 'source' };
  const edit = current.model.parts.length
    ? newNode('control', src, current.model, 'modifier')
    : newNode('solid', undefined, undefined, 'seed');
  const out = newNode('output', edit, undefined, 'result');
  return {
    version: 1,
    nodes: [src, edit, out],
    output: out.id,
    positions: {
      [src.id]: { x: 0, y: 0 },
      [edit.id]: { x: 264, y: 0 },
      [out.id]: { x: 528, y: 0 },
    },
  };
}
export function expandHistory(graph: FlowGraph, project: Project) {
  const nodes = [...graph.nodes],
    positions = { ...graph.positions };
  const existing = new Set(
    nodes.flatMap((n) => (n.snapshot ? [n.snapshot] : [])),
  );
  const y = Math.max(...Object.values(positions).map((p) => p.y)) + 270;
  let i = 0;
  for (const [k, s] of project.snapshots.entries()) {
    if (!s.model.parts.length || existing.has(s.id)) continue;
    if (nodes.length >= 256) throw Error('此链路已满，请按需选择快照。');
    const id = crypto.randomUUID();
    nodes.push({
      id,
      kind: 'source',
      snapshot: s.id,
      name: 'V' + String(k).padStart(2, '0') + ' · ' + s.title,
    });
    positions[id] = { x: (i % 4) * 264, y: y + Math.floor(i / 4) * 236 };
    i++;
  }
  return { ...graph, nodes, positions };
}

type Cache = {
  deps: Evaluation[];
  seed?: Model;
  bound?: BuildControl;
  result: Evaluation;
};
const cache = new WeakMap<FlowNode, Cache>();
function runNode(
  n: FlowNode,
  read: Map<string, Evaluation>,
  seed: Model | undefined,
  bound: BuildControl | undefined,
): Evaluation {
  const values: Evaluation['values'] = {};
  const requireModel = (id?: string, port = 'A') => {
    const m = id && read.get(id)?.model;
    if (!m || !m.parts.length) throw Error('请连接模型输入 ' + port + '。');
    return m;
  };
  const description: string[] = [];
  for (const k of inputs(n)) {
    const v = n.fields?.[k.key] ?? k.value;
    let x: number;
    if (typeof v === 'number') x = v;
    else {
      const upstream = read.get(v.from)?.values[v.metric];
      if (upstream === undefined) throw Error('上游参数不可用。');
      if (v.inverse && upstream === 0)
        throw Error('上游数值为零，无法作为除数。');
      x = (v.inverse ? v.gain / upstream : upstream * v.gain) + v.offset;
    }
    if (!Number.isFinite(x) || Math.abs(x) > 1e9)
      throw Error(k.label + ' 超出数值范围。');
    values[k.key] = x;
    description.push(k.label + ' ' + num(x));
  }
  const axis = n.axis ?? 1;
  let model: Model;
  const xyz = (): Vec3 => [values.x!, values.y!, values.z!];
  switch (n.kind) {
    case 'source':
      if (!seed) throw Error('找不到来源快照。');
      model = seed;
      description.push(
        n.asset ? '独立模型' : n.snapshot ? '固定版本' : '跟随当前模型',
      );
      break;
    case 'solid':
      model = {
        name: n.name,
        parts: [
          makePart(n.shape ?? 'box', {
            id: n.id + '/solid',
            name: n.name,
            position: [0, values.y! * 0.5, 0],
            size: xyz(),
            color: n.color ?? '#779aaf',
          }),
        ],
      };
      break;
    case 'number':
      if (n.range) {
        const { min, max, integer } = n.range;
        if (!(min < max)) throw Error('滑杆下限必须小于上限。');
        if (integer && ![min, max, values.value].every(Number.isInteger))
          throw Error('该参数的上下限和数值必须是整数。');
        if (values.value! < min - 1e-8 || values.value! > max + 1e-8)
          throw Error('参数超出调节范围 ' + num(min) + ' – ' + num(max) + '。');
      }
      return { values, note: description.join(' · ') };
    case 'control': {
      const current = requireModel(n.a);
      const d = controls(current, n.scope, bound).find(
        (d) => d.id === n.driver && (!n.target || d.targets[0] === n.target),
      );
      if (!d) throw Error('请为上游模型指定一个有效的驱动参数。');
      model = drive(current, d, values.value!);
      description[0] = d.label + ' ' + num(values.value!) + ' ' + unitFor(d);
      break;
    }
    case 'extract':
      model = extract(requireModel(n.a), n.scope);
      description.push('保留选定几何及内部连接');
      break;
    case 'stretch':
      model = stretch(requireModel(n.a), axis, values.value!, n.scope, n.pin);
      description.unshift(axisLabel(n) + ' 轴');
      break;
    case 'move':
      model = translate(requireModel(n.a), xyz(), n.scope);
      break;
    case 'rotate':
      model = rotate(requireModel(n.a), axis, values.value!);
      description.unshift(axisLabel(n) + ' 轴');
      break;
    case 'array':
      model = arrayModel(
        requireModel(n.a),
        axis,
        values.count!,
        values.pitch!,
        !!n.circular,
        n.id,
      );
      description.unshift(n.circular ? '环形' : '线性');
      break;
    case 'merge':
      model = fuse(
        requireModel(n.a),
        requireModel(n.b, 'B'),
        n.align ?? 'stack',
        axis,
        values.gap ?? 0,
        n.align === 'blend' ? [0, 0, 0] : xyz(),
        values.weight ?? 0,
        n.id,
      );
      description.unshift(
        n.align === 'blend'
          ? '形态插值'
          : n.align === 'overlay'
            ? '原位叠合'
            : axisLabel(n) + ' 轴拼接',
      );
      break;
    case 'output':
      model = requireModel(n.a);
      if (n.category || n.name !== '结果')
        model = {
          ...model,
          name: n.name === '结果' ? model.name : n.name,
          design: {
            ...model.design,
            category: n.category ?? categoryOf(model),
          },
        };
      description.push('可编辑结果');
      break;
  }
  if (model.parts.length > maxFlowParts)
    throw Error('当前节点生成的素体过多。');
  if (n.kind !== 'source' && n.kind !== 'output') validateModel(model);
  const frame = envelope(resolveParts(model.parts));
  if (frame.size.some((v) => !Number.isFinite(v)))
    throw Error('无法计算外廓。');
  const [width, height, depth] = frame.size;
  return {
    model,
    frame,
    values: { ...values, width, height, depth, parts: model.parts.length },
    note: description.join(' · '),
  };
}
export function evaluateFlow(
  graph: FlowGraph,
  project: Project,
  current = project.snapshots.at(-1)!,
) {
  const results = new Map<string, Evaluation>(),
    snapshots = new Map(project.snapshots.map((s) => [s.id, s.model]));
  const orderedNodes = ordered(graph.nodes);
  let cost = 0;
  for (const n of orderedNodes) {
    const seed =
      n.kind === 'source'
        ? (n.asset ?? (n.snapshot ? snapshots.get(n.snapshot) : current.model))
        : undefined;
    const deps = edges(n).map((e) => results.get(e.from)!);
    const bound = project.build?.control;
    const prev = cache.get(n);
    let result: Evaluation;
    if (
      prev &&
      prev.seed === seed &&
      prev.bound === bound &&
      prev.deps.length === deps.length &&
      deps.every((d, i) => d === prev.deps[i])
    )
      result = prev.result;
    else {
      try {
        if (deps.some((d) => d.error))
          throw Error('上游未就绪，请先修复输入。');
        result = runNode(n, results, seed, bound);
      } catch (error) {
        result = {
          values: {},
          note: '暂停计算',
          error: error instanceof Error ? error.message : '几何求解失败。',
        };
      }
      cache.set(n, { deps, seed, bound, result });
    }
    cost += result.model?.parts.length ?? 0;
    if (cost > 180000)
      result = {
        values: {},
        note: '暂停计算',
        error: '链路累计几何量过大，请分支另存或减少阵列数量。',
      };
    results.set(n.id, result);
  }
  return results;
}
export function lineage(graph: FlowGraph, id: string) {
  const upstream = new Set([id]),
    nodes = ordered(graph.nodes);
  for (const node of [...nodes].reverse())
    if (upstream.has(node.id))
      for (const e of edges(node)) upstream.add(e.from);
  return nodes.filter((n) => upstream.has(n.id));
}
export function resultSnapshot(
  graph: FlowGraph,
  project: Project,
  current: Snapshot,
  output = graph.output,
) {
  const results = evaluateFlow(graph, project, current),
    node = graph.nodes.find((n) => n.id === output);
  const value = results.get(output);
  if (!node || !value?.model?.parts.length || value.error)
    throw Error(value?.error ?? '请选择一个可用的模型结果。');
  const path = lineage(graph, output);
  const steps = path.map((n) => n.name + '：' + results.get(n.id)!.note);
  // Pin this run to its input. Otherwise appending the result would recursively
  // feed it through its own array/transform a second time.
  const frozen: FlowGraph = {
    ...graph,
    output,
    nodes: graph.nodes.map((n) =>
      n.kind === 'source' && !n.snapshot && !n.asset
        ? {
            ...n,
            snapshot: current.id,
            name: n.name === '当前快照' ? current.title : n.name,
          }
        : n,
    ),
  };
  const next = commitSnapshot(
    project,
    current.id,
    value.model,
    '链路 · ' + node.name,
    steps.join(' → '),
  );
  return { project: next, flow: frozen };
}
// A replay is a separate project. Pins become independent embedded inputs,
// so the replay remains complete even when the original project is closed.
export function replayFlow(
  graph: FlowGraph,
  project: Project,
  current: Snapshot,
  output = graph.output,
) {
  const results = evaluateFlow(graph, project, current),
    final = results.get(output);
  if (!final?.model?.parts.length || final.error)
    throw Error(final?.error ?? '请选择一个可用的模型节点。');
  const steps = lineage(graph, output);
  const name =
    steps.at(-1)!.name === '结果'
      ? final.model.name + ' · 链路回放'
      : steps.at(-1)!.name;
  let result = createProject(name);
  const nodes: FlowNode[] = [],
    positions: Record<string, XY> = {};
  for (const n of steps) {
    const value = results.get(n.id)!;
    positions[n.id] = graph.positions[n.id];
    nodes.push(
      n.kind === 'source'
        ? { ...n, snapshot: undefined, asset: value.model }
        : n,
    );
    if (!value.model || n.kind === 'output') continue;
    const sources = edges(n).map(
      (e) => steps.find((s) => s.id === e.from)!.name,
    );
    result = commitSnapshot(
      result,
      result.snapshots.at(-1)!.id,
      {
        ...value.model,
        name,
        design: { ...value.model.design, category: categoryOf(final.model) },
      },
      n.name,
      (sources.length ? '输入：' + sources.join('、') + '。' : '') +
        value.note +
        ' · ' +
        value.model.parts.length +
        ' 件',
    );
  }
  return {
    project: result,
    flow: { version: 1 as const, nodes, positions, output },
  };
}
