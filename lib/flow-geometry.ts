import { Euler, MathUtils, Quaternion, Vector3, Color } from 'three';
import { axisVector, envelope, orientation, point } from './design-study.ts';
import {
  removeModelParts,
  resolveParts,
  translateGroup,
  type Model,
  type Part,
  type Vec3,
} from './primitive-model.ts';

export type Axis = 0 | 1 | 2;
export const maxFlowParts = 24000;
const angles = (q: Quaternion): Vec3 => {
  const { x, y, z } = new Euler().setFromQuaternion(q);
  return [x, y, z].map(MathUtils.radToDeg) as Vec3;
};
const move = (p: Part, offset: Vec3): Part => ({
  ...p,
  position: point(p)
    .add(new Vector3(...offset))
    .toArray(),
});
export function selection(m: Model, scope?: string) {
  if (!scope) return m.parts.map((p) => p.id);
  const group = scope.startsWith('g:')
    ? m.groups?.find((g) => g.id === scope.slice(2))
    : undefined;
  if (group) return group.partIds;
  const part = m.parts.find((p) => 'p:' + p.id === scope);
  if (!part) throw Error('目标部件或群组在上游已不存在，请重新指定。');
  return [part.id];
}
export function extract(m: Model, scope?: string) {
  if (!scope) throw Error('请选择要提取的群组或部件。');
  const keep = new Set(selection(m, scope));
  return removeModelParts(
    m,
    m.parts.filter((p) => !keep.has(p.id)).map((p) => p.id),
  );
}
export function translate(m: Model, delta: Vec3, scope?: string) {
  const targets = selection(m, scope);
  if (!delta.some(Boolean)) return m;
  if (!scope)
    return {
      ...m,
      parts: m.parts.map((p) => (p.relation ? p : move(p, delta))),
    };
  const selected = { id: 'scope', name: '本次选区', partIds: targets };
  const moved = translateGroup(
    { ...m, groups: [selected] },
    selected.id,
    delta,
  );
  return { ...m, parts: moved.parts };
}
// Set the actual length on the editable local axis. Keep stacking contacts
// under the engine's existing support solver, not a second anchoring offset.
export function stretch(
  m: Model,
  axis: Axis,
  v: number,
  scope: string | undefined,
  pin: 'start' | 'center' | 'end' = 'start',
) {
  if (!scope) throw Error('请选择拉伸目标。');
  if (!(v > 0)) throw Error('拉伸长度必须为正数。');
  const targets = new Set(selection(m, scope));
  const key = (['w', 'h', 'd'] as const)[axis];
  return {
    ...m,
    parts: m.parts.map((p) => {
      if (!targets.has(p.id)) return p;
      const formula = p.formulas?.[key]?.trim();
      if (formula && formula !== ['baseW', 'baseH', 'baseD'][axis])
        throw Error(p.name + ' 的这个尺寸受公式驱动，请改父件或换轴。');
      const size: Vec3 = [...p.size];
      size[axis] = v;
      const delta =
        pin === 'center' || (p.relation && p.relation.type !== 'attach')
          ? 0
          : (v - p.size[axis]) * (pin === 'end' ? -0.5 : 0.5);
      const offset = axisVector(axis)
        .applyQuaternion(orientation(p))
        .multiplyScalar(delta);
      return { ...p, size, position: point(p).add(offset).toArray() };
    }),
  };
}
export function rotate(m: Model, axis: Axis, degrees: number, pivot?: Vec3) {
  const origin = new Vector3(
    ...(pivot ?? envelope(resolveParts(m.parts)).center),
  );
  const q = new Quaternion().setFromAxisAngle(
    axisVector(axis),
    MathUtils.degToRad(degrees),
  );
  return {
    ...m,
    parts: m.parts.map((p) =>
      p.relation
        ? p
        : {
            ...p,
            position: point(p)
              .sub(origin)
              .applyQuaternion(q)
              .add(origin)
              .toArray(),
            rotation: angles(q.clone().multiply(orientation(p))),
          },
    ),
  };
}
function unique(used: Set<string>, base: string) {
  let id = base,
    i = 0;
  while (used.has(id)) id = base + '~' + ++i;
  used.add(id);
  return id;
}
// Remap every ID, including swept-path IDs, rather than flattening assemblies.
// No two copies can share a parent edge or accidentally become a single pipe.
function assembly(first: Model) {
  const parts = [...first.parts],
    groups = [...(first.groups ?? [])];
  const partIds = new Set(parts.map((p) => p.id)),
    groupIds = new Set(groups.map((g) => g.id));
  const runs = new Set(
    parts.flatMap((p) => (p.surface?.sweep ? [p.surface.sweep] : [])),
  );
  function append(other: Model, prefix: string, label: string) {
    const map = new Map(
      other.parts.map((p) => [p.id, unique(partIds, prefix + '/' + p.id)]),
    );
    const paths = new Map<string, string>();
    for (const p of other.parts) {
      const name = p.surface?.sweep;
      if (name && !paths.has(name))
        paths.set(name, unique(runs, prefix + '/' + name));
      parts.push({
        ...p,
        id: map.get(p.id)!,
        name: label + ' · ' + p.name,
        relation: p.relation
          ? { ...p.relation, parentId: map.get(p.relation.parentId)! }
          : null,
        ...(name
          ? { surface: { ...p.surface!, sweep: paths.get(name)! } }
          : {}),
      });
    }
    groups.push({
      id: unique(groupIds, prefix),
      name: label,
      partIds: [...map.values()],
    });
    for (const g of other.groups ?? [])
      groups.push({
        id: unique(groupIds, prefix + '/' + g.id),
        name: label + ' / ' + g.name,
        partIds: g.partIds.map((id) => map.get(id)!),
      });
  }
  return { model: { ...first, parts, groups }, append };
}
export function arrayModel(
  m: Model,
  axis: Axis,
  n: number,
  step: number,
  circular: boolean,
  key: string,
) {
  if (!Number.isInteger(n) || n < 1 || n > 512)
    throw Error('阵列数量需要 1–512 的整数。');
  if (m.parts.length * n > maxFlowParts)
    throw Error('阵列结果过大，请减少数量或先提取组件。');
  if (step <= 0 && n > 1) throw Error('节距或半径必须大于零。');
  const center = envelope(resolveParts(m.parts)).center;
  const delta = axisVector(circular ? (axis + 2) % 3 : axis).multiplyScalar(
    step,
  );
  const seed = circular ? translate(m, delta.toArray()) : m;
  const result = assembly(seed);
  for (let i = 1; i < n; i++) {
    const copy = circular
      ? rotate(seed, axis, (360 * i) / n, center)
      : translate(m, delta.clone().multiplyScalar(i).toArray());
    result.append(copy, key + ':' + (i + 1), '阵列 ' + (i + 1));
  }
  return result.model;
}
export type Fusion = 'stack' | 'overlay' | 'blend';
export function fuse(
  a: Model,
  b: Model,
  kind: Fusion,
  axis: Axis,
  gap: number,
  offset: Vec3,
  weight: number,
  key: string,
) {
  const aUnit = a.design?.mmPerUnit,
    bUnit = b.design?.mmPerUnit;
  if (aUnit !== bUnit) throw Error('两侧标定比例不同，请先统一单位比例。');
  if (kind === 'blend') {
    if (weight < 0 || weight > 1) throw Error('融合权重范围是 0–1。');
    const second = new Map(b.parts.map((p) => [p.id, p]));
    if (a.parts.length !== b.parts.length)
      throw Error('形态插值要求相同部件数量；不同模型请使用拼接或原位叠合。');
    const mix = (left: Vec3, right: Vec3) =>
      new Vector3(...left).lerp(new Vector3(...right), weight).toArray();
    return {
      ...a,
      parts: a.parts.map((p) => {
        const q = second.get(p.id);
        if (
          !q ||
          p.kind !== q.kind ||
          p.relation?.parentId !== q.relation?.parentId ||
          p.relation?.type !== q.relation?.type ||
          ['w', 'h', 'd'].some(
            (k) =>
              p.formulas?.[k as 'w' | 'h' | 'd'] !==
              q.formulas?.[k as 'w' | 'h' | 'd'],
          )
        )
          throw Error(
            '形态插值需要部件标识、类型、连接和公式一致，请改用拼接。',
          );
        return {
          ...p,
          position: mix(p.position, q.position),
          size: mix(p.size, q.size),
          rotation: angles(orientation(p).slerp(orientation(q), weight)),
          color:
            '#' +
            new Color(p.color).lerp(new Color(q.color), weight).getHexString(),
        };
      }),
    };
  }
  if (a.parts.length + b.parts.length > maxFlowParts)
    throw Error('合并结果过大，请先提取局部。');
  const shift: Vec3 = [...offset];
  if (kind === 'stack') {
    const left = envelope(resolveParts(a.parts)),
      right = envelope(resolveParts(b.parts));
    for (const k of [0, 1, 2])
      shift[k] +=
        k === axis
          ? left.max[k] + gap - right.min[k]
          : left.center[k] - right.center[k];
  }
  const out = assembly(a);
  out.append(translate(b, shift), key + ':B', b.name);
  return out.model;
}
