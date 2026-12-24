import { Euler, MathUtils, Quaternion } from 'three';
import {
  resolveParts,
  type Model,
  type Part,
  type Snapshot,
  type Vec3,
} from './primitive-model';

export type HistoryTarget =
  | { kind: 'parts'; ids: string[]; name: string }
  | { kind: 'group'; id: string; name: string };

const sameNumber = (a: number, b: number) =>
  Math.abs(a - b) <
  1e-8 + Math.max(Math.abs(a), Math.abs(b)) * Number.EPSILON * 16;
const sameVector = (a: Vec3, b: Vec3) => a.every((n, i) => sameNumber(n, b[i]));
const short = (v: Vec3) => v.map((n) => Number(n.toPrecision(5))).join(', ');
function direction(v: Vec3) {
  return new Quaternion().setFromEuler(
    new Euler(...(v.map(MathUtils.degToRad) as Vec3)),
  );
}
function geometryDiff(oldPart: Part, part: Part) {
  const differences: string[] = [];
  if (!sameVector(oldPart.position, part.position))
    differences.push(
      '世界中心 (' +
        short(oldPart.position) +
        ') → (' +
        short(part.position) +
        ')',
    );
  if (!sameVector(oldPart.size, part.size))
    differences.push(
      '实际尺寸 (' + short(oldPart.size) + ') → (' + short(part.size) + ')',
    );
  if (
    1 - Math.abs(direction(oldPart.rotation).dot(direction(part.rotation))) >
    1e-12
  )
    differences.push(
      '世界转角 (' +
        short(oldPart.rotation) +
        ') → (' +
        short(part.rotation) +
        ')°',
    );
  return differences;
}

function inspect(model: Model) {
  return {
    parts: new Map(model.parts.map((p) => [p.id, p])),
    world: new Map(resolveParts(model.parts).map((p) => [p.id, p])),
    groups: new Map(model.groups?.map((g) => [g.id, g])),
  };
}

function definitionsDiffer(a: Part, b: Part) {
  return (
    a.name !== b.name ||
    a.kind !== b.kind ||
    a.color.toLowerCase() !== b.color.toLowerCase() ||
    a.parametric !== b.parametric ||
    !sameVector(a.position, b.position) ||
    !sameVector(a.rotation, b.rotation) ||
    !sameVector(a.size, b.size) ||
    a.relation?.parentId !== b.relation?.parentId ||
    a.relation?.type !== b.relation?.type ||
    (['w', 'h', 'd'] as const).some(
      (k) => (a.formulas?.[k] || '') !== (b.formulas?.[k] || ''),
    )
  );
}

/** Compare adjacent ancestors, not project insertion order. Members retain their
 * stable IDs across renames; inherited size/pose changes count even when the
 * child's own definition was not edited. Only called when the filter is active. */
export function inspectTargetHistory(
  lineage: Snapshot[],
  target: HistoryTarget,
) {
  const changed = new Map<string, string[]>();
  let before = inspect({ name: '', parts: [] });
  for (const step of lineage) {
    const after = inspect(step.model);
    const notes: string[] = [];
    let ids: string[];
    if (target.kind === 'group') {
      const a = before.groups.get(target.id),
        b = after.groups.get(target.id);
      if (!a && b) notes.push('建立群组「' + b.name + '」。');
      if (a && !b) notes.push('解散群组「' + a.name + '」。');
      if (a && b && a.name !== b.name)
        notes.push('群组「' + a.name + '」更名为「' + b.name + '」。');
      const prior = new Set(a?.partIds),
        current = new Set(b?.partIds);
      const joined = [...current]
        .filter((id) => !prior.has(id))
        .map((id) => after.parts.get(id)?.name || id);
      const left = [...prior]
        .filter((id) => !current.has(id))
        .map((id) => before.parts.get(id)?.name || id);
      if (joined.length) notes.push('加入：' + joined.join('、') + '。');
      if (left.length) notes.push('移出：' + left.join('、') + '。');
      ids = [...new Set([...prior, ...current])];
    } else {
      ids = target.ids;
      for (const key of new Set([
        ...before.groups.keys(),
        ...after.groups.keys(),
      ])) {
        const prior = before.groups.get(key),
          current = after.groups.get(key);
        const oldMembers = new Set(prior?.partIds),
          newMembers = new Set(current?.partIds);
        for (const id of ids) {
          const oldMember = oldMembers.has(id),
            newMember = newMembers.has(id);
          const name =
            after.parts.get(id)?.name ?? before.parts.get(id)?.name ?? id;
          if (!oldMember && newMember)
            notes.push('「' + name + '」加入群组「' + current!.name + '」。');
          if (oldMember && !newMember)
            notes.push('「' + name + '」移出群组「' + prior!.name + '」。');
          if (oldMember && newMember && prior!.name !== current!.name)
            notes.push(
              '「' +
                name +
                '」所在群组由「' +
                prior!.name +
                '」更名为「' +
                current!.name +
                '」。',
            );
        }
      }
    }
    for (const id of ids) {
      const old = before.parts.get(id),
        part = after.parts.get(id);
      if (!old || !part) {
        if (part) notes.push('新增部件「' + part.name + '」。');
        if (old) notes.push('移除部件「' + old.name + '」。');
        continue;
      }
      const direct = definitionsDiffer(old, part);
      const geometry = geometryDiff(
        before.world.get(id)!,
        after.world.get(id)!,
      );
      if (!direct && !geometry.length) continue;
      const label =
        old.name === part.name
          ? '「' + part.name + '」'
          : '「' + old.name + '」→「' + part.name + '」';
      notes.push(
        label +
          (direct ? '直接修改' : '随父件联动') +
          (geometry.length ? '：' + geometry.join('；') : '') +
          '。',
      );
    }
    if (notes.length) changed.set(step.id, notes);
    before = after;
  }
  return changed;
}
