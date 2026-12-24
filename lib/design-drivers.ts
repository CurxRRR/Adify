import type { Model, Part, Vec3, DesignCategory } from './primitive-model';
import { industrialDrivers } from './industrial-drivers.ts';
import { familyFor } from './pattern-catalog.ts';
import { rebuildPattern } from './pattern-geometry.ts';
import type { Ring } from './design-study';
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';

export type Driver = {
  id: string;
  label: string;
  section?: string;
  variable: string;
  value: number;
  min: number;
  max: number;
  constraints?: { min?: number; max?: number };
  degrees?: boolean;
  rule: string;
  targets: string[];
  edit: (p: Part, n: number) => Part;
  repeat?: (n: number) => Model;
  rebuild?: (n: number) => Model;
  countUnit?: string;
  aliases?: string[];
  step?: number;
};
export const factorFor = (d: Driver, scale?: number) =>
  d.degrees || d.repeat ? 1 : (scale ?? 1);
export function unitFor(d: Driver, scale?: number) {
  if (d.degrees) return '°';
  if (!d.repeat) return scale ? 'mm' : 'u';
  if (d.countUnit) return d.countUnit;
  if (d.id === 'stage-count') return '级';
  if (d.id === 'inlet-bolts' || d.id === 'outlet-bolts') return '组';
  if (d.label === '每缸散热片数') return '片';
  if (d.id === 'motor-fins') return '条';
  return '件';
}
const replace = (v: Vec3, k: number, n: number): Vec3 =>
  v.map((x, i) => (k === i ? n : x)) as Vec3;
const size = (p: Part, k: number, n: number) => ({
  ...p,
  size: replace(p.size, k, n),
});
const shift = (p: Part, k: number, delta: number) => ({
  ...p,
  position: replace(p.position, k, p.position[k] + delta),
});
const ids = (items: Part[]) => items.map((p) => p.id);
const close = (a: number, b: number) =>
  Math.abs(a - b) < Math.max(Math.abs(a), Math.abs(b), 1) * 1e-6;
const at = (p: Part, i: number) =>
  p.formulas?.[(['w', 'h', 'd'] as const)[i]]?.trim();
const free = (p: Part, i: number) =>
  !at(p, i) || at(p, i) === ['baseW', 'baseH', 'baseD'][i];
const matched = (items: Part[], k: number) =>
  items.length > 0 &&
  items.every((p) => free(p, k) && close(p.size[k], items[0].size[k]));
const axisY = (p: Part) =>
  new Vector3(0, 1, 0).applyQuaternion(
    new Quaternion().setFromEuler(
      new Euler(...p.rotation.map(MathUtils.degToRad)),
    ),
  );

// Only patterned leaf parts can be removed. Preserve existing IDs, all external
// connections and memberships. New copies inherit the prototype's memberships.
function repetition(
  model: Model,
  lines: Part[][],
  label: string,
  rule: string,
  min: number,
  max: number,
  solve: (row: Part[], item: Part, i: number, n: number) => Part,
): Driver | undefined {
  const count = lines[0]?.length;
  if (
    !count ||
    min > count ||
    max < count ||
    !lines.every((row) => row.length === count)
  )
    return;
  const targets = ids(lines.flat()),
    affected = new Set(targets);
  if (model.parts.some((p) => p.relation && affected.has(p.relation.parentId)))
    return;
  return {
    id: 'repeat',
    label,
    variable: 'N',
    value: count,
    min,
    max,
    constraints: { min, max },
    rule,
    targets,
    edit: (p) => p,
    repeat: (n) => {
      const all = new Set(ids(model.parts)),
        removed = new Set<string>(),
        updates = new Map<string, Part>();
      const copies = new Map<string, Part[]>();
      for (const row of lines) {
        const first = row[0],
          extra: Part[] = [];
        row.slice(n).forEach((p) => removed.add(p.id));
        for (let i = 0; i < n; i++) {
          let source = row[i];
          if (!source) {
            let id = first.id + '~' + (i + 1);
            while (all.has(id)) id += '~';
            all.add(id);
            source = {
              ...first,
              id,
              name: first.name.replace(/\s*\d+$/, '') + ' ' + (i + 1),
            };
          }
          const part = solve(row, source, i, n);
          if (i < count) updates.set(part.id, part);
          else extra.push(part);
        }
        copies.set(first.id, extra);
      }
      const parts = model.parts
        .filter((p) => !removed.has(p.id))
        .map((p) => updates.get(p.id) ?? p);
      for (const added of copies.values()) parts.push(...added);
      const groups = model.groups
        ?.map((g) => ({
          ...g,
          partIds: [
            ...g.partIds.filter((id) => !removed.has(id)),
            ...g.partIds.flatMap(
              (id) => copies.get(id)?.map((p) => p.id) ?? [],
            ),
          ],
        }))
        .filter((g) => g.partIds.length);
      return { ...model, parts, groups };
    },
  };
}
function lineCount(model: Model, lines: Part[][], axis: number, label: string) {
  if (!lines.length || lines.some((row) => row.length < 2)) return;
  const maxCount = Math.min(
    64,
    ...lines.map((row) => {
      const length = row.at(-1)!.position[axis] - row[0].position[axis];
      const clearance = /散热片/.test(label) ? 1.05 : 1;
      const ratio =
        length / (clearance * Math.max(...row.map((p) => p.size[axis])));
      return clearance > 1 ? 1 + Math.floor(ratio + 1e-8) : Math.ceil(ratio);
    }),
  );
  return repetition(
    model,
    lines,
    label,
    '锁定首末中心与单件厚度。节距 = 跨度 ÷ (N − 1)，相邻净距必须大于零。',
    2,
    maxCount,
    (row, p, i, n) => {
      // Resample the shoulder profile rather than copying a narrow base fin
      // onto the wide end of the barrel when the count changes.
      const sample = row[Math.round((i * (row.length - 1)) / (n - 1))];
      const profile = /散热片/.test(p.name)
        ? {
            size: sample.size,
            formulas: sample.formulas,
            color: sample.color,
            surface: sample.surface,
          }
        : {};
      return {
        ...p,
        ...profile,
        position: replace(
          p.position,
          axis,
          row[0].position[axis] +
            (i * (row.at(-1)!.position[axis] - row[0].position[axis])) /
              (n - 1),
        ),
      };
    },
  );
}

export function designDrivers(
  model: Model,
  world: Part[],
  category: DesignCategory,
  ring: Ring | undefined,
  selected: string[],
): Driver[] {
  const result: Driver[] = [];
  const parts = model.parts;
  const map = new Map(parts.map((p) => [p.id, p]));
  const sel = new Set(selected);
  const batch = selected.map((id) => map.get(id)).filter((p): p is Part => !!p);
  const recipe = model.design?.recipe;
  const family = recipe && familyFor(recipe.family);
  if (!sel.size && recipe && family?.mm && parts.length) {
    return family.fields.map(([label, , min, max, unit, aliases], index) => {
      const replace = (value: number) => {
        const values = [...recipe.values] as Vec3;
        values[index] = value;
        return rebuildPattern(model, { ...recipe, values });
      };
      return {
        id: 'pattern-' + index,
        label,
        section: family.name,
        variable: ['N', 'A', 'B'][index],
        targets: [parts[0].id],
        value: recipe.values[index],
        min,
        max,
        degrees: unit === '°',
        aliases: aliases?.split('|'),
        constraints: { min, max },
        rule:
          label +
          '变化后，按「' +
          family.variants[recipe.variant] +
          '」的装配关系重算相关构件。手动修改冲突时保留原快照。',
        edit: (p) => p,
        ...(index === 0
          ? {
              repeat: replace,
              countUnit: unit,
              step: family.id === 'agv' ? 2 : 1,
            }
          : { rebuild: replace }),
      };
    });
  }
  function link(
    id: string,
    label: string,
    variable: string,
    items: Part[],
    k: number,
    rule: string,
    lo = 0.6,
    hi = 1.6,
  ) {
    if (!matched(items, k)) return;
    const value = items[0].size[k],
      targets = ids(items),
      affected = new Set(targets);
    result.push({
      id,
      label,
      variable,
      value,
      min: value * lo,
      max: value * hi,
      rule,
      targets,
      edit: (p, x) => (affected.has(p.id) ? size(p, k, x) : p),
    });
  }
  if (category === 'machine') {
    const banks =
      ring?.members.filter(
        (p) =>
          p.kind === 'cylinder' &&
          /缸筒$|缸体$|缸套$|cylinder\s*\d*$/i.test(p.name),
      ) ?? [];
    const named = parts.filter(
      (p) => p.kind === 'cylinder' && /^气缸\s*\d+\s*·\s*缸筒$/.test(p.name),
    );
    const requested = new Set([
      ...selected,
      ...batch.flatMap((p) => (p.relation ? [p.relation.parentId] : [])),
    ]);
    const cylinders = (
      banks.length >= 3 ? banks.map((p) => map.get(p.id)!) : named
    ).filter((p) => !sel.size || requested.has(p.id));
    if (cylinders.length && matched(cylinders, 0)) {
      const value = cylinders[0].size[0],
        targets = ids(cylinders),
        set = new Set(targets);
      const limit =
        ring && banks.length >= 3
          ? 2 * ring.radius * Math.sin(Math.PI / banks.length)
          : value * 1.35;
      if (value < limit)
        result.push({
          id: 'bore',
          label: cylinders.length === 1 ? '缸筒外径' : '环列缸筒外径',
          section: '缸体与摇臂',
          variable: 'D',
          value,
          min: value * 0.74,
          max: Math.min(limit * 0.99, value * 1.35),
          constraints: { max: limit * 0.99 },
          targets,
          rule:
            targets.length +
            ' 个缸筒保持轴心与朝向；座圈与散热片按父件公式重算。',
          edit: (p, x) =>
            set.has(p.id) ? { ...p, size: [x, p.size[1], x] } : p,
        });
      const stacks = cylinders.map((p) =>
        parts
          .filter(
            (f) =>
              f.relation?.parentId === p.id &&
              /散热片|cooling fin/i.test(f.name),
          )
          .sort((a, b) => a.position[1] - b.position[1]),
      );
      if (stacks.every((a) => a.length >= 2)) {
        const pitch = stacks[0][1].position[1] - stacks[0][0].position[1];
        const even = stacks.every((s) =>
          s.every(
            (p, i) => !i || close(p.position[1] - s[i - 1].position[1], pitch),
          ),
        );
        const thickness = Math.max(...stacks.flat().map((p) => p.size[1]));
        const maxPitch = Math.min(
          ...stacks.map(
            (s, i) =>
              (cylinders[i].size[1] / 2 - s[0].position[1] - thickness / 2) /
              (s.length - 1),
          ),
        );
        if (
          even &&
          pitch >= thickness * 1.05 - 1e-9 &&
          maxPitch >= pitch - 1e-9 &&
          maxPitch > thickness * 1.05
        ) {
          const offsets = new Map(
            stacks.flatMap((s) => s.map((p, i) => [p.id, i] as const)),
          );
          result.push({
            id: 'pitch',
            label: '散热片节距',
            section: '散热片',
            variable: 'P',
            value: Number(pitch.toPrecision(12)),
            min: thickness * 1.05,
            max: maxPitch,
            constraints: { min: thickness * 1.05, max: maxPitch },
            targets: [...offsets.keys()],
            rule: '首片位置固定，第 i 片位置 = 首片 + i × P。片间净距必须为正，末片不能越过缸顶。',
            edit: (p, n) =>
              offsets.has(p.id)
                ? shift(p, 1, offsets.get(p.id)! * (n - pitch))
                : p,
          });
        }
        const fins = stacks.flat(),
          finSet = new Set(ids(fins));
        if (even && matched(fins, 1)) {
          const max = Math.min(
            pitch / 1.05,
            ...stacks.map(
              (row, i) => cylinders[i].size[1] - 2 * row.at(-1)!.position[1],
            ),
          );
          if (max > thickness * 0.6 && max >= thickness - 1e-9)
            result.push({
              id: 'fin-thickness',
              section: '散热片',
              label: '散热片厚度',
              variable: 'T',
              value: thickness,
              min: Math.min(0.01, thickness * 0.75),
              max,
              constraints: { min: 0.004, max },
              targets: ids(fins),
              rule: '中心节距不变，限制片厚小于节距，并保留缸顶余量。净距 = 节距 − 片厚。',
              edit: (p, n) => (finSet.has(p.id) ? size(p, 1, n) : p),
            });
        }
        const offsets = new Map(
          fins.map((p) => [
            p.id,
            Number(p.formulas?.w?.match(/^parentW\s*\+\s*([\d.]+)$/)?.[1]),
          ]),
        );
        if (
          [...offsets.values()].every((v) => Number.isFinite(v) && v > 0) &&
          fins.every((p) => p.formulas?.d === p.formulas?.w)
        ) {
          const reach = Math.min(...offsets.values()) / 2;
          result.push({
            id: 'fin-extension',
            section: '散热片',
            label: '散热片径向伸出',
            variable: 'E',
            value: reach,
            min: 0.026,
            max: 0.14,
            constraints: { min: 0.026, max: 0.14 },
            targets: ids(fins),
            rule: '以最窄片的单侧伸出量为基准，片径 = 缸径 + 2 × 伸出量，保留上下段肩差。',
            edit: (p, v) => {
              const delta = offsets.get(p.id);
              if (delta === undefined) return p;
              const formula =
                'parentW + ' + Number((delta + 2 * (v - reach)).toFixed(8));
              return {
                ...p,
                formulas: { ...p.formulas, w: formula, d: formula },
              };
            },
          });
        }
        if (even) {
          const count = lineCount(model, stacks, 1, '每缸散热片数');
          if (count && count.min < count.max)
            result.push({ ...count, section: '散热片' });
        }
      }
    }
  }
  if (category === 'machine') {
    result.push(...industrialDrivers(model, world, sel));
  }
  if (category === 'electronics') {
    const stem = parts.filter((p) => /灯柱|灯杆|立杆|lamp stem/i.test(p.name));
    link(
      'stem',
      '灯柱高度',
      'H',
      stem,
      1,
      '保持底座不动。依据「上叠」约束，灯头、灯罩和所有随附件一起升降。',
    );
    if (ring && ring.members.every((p) => /伞褶|灯罩肋/.test(p.name))) {
      const ribs = ring.members.map((p) => map.get(p.id)!);
      const count = repetition(
        model,
        [ribs],
        '灯罩伞褶数',
        '锁定锥面坡度、中心和半径；相邻肋线夹角 = 360° ÷ N。',
        3,
        72,
        (row, p, i, n) => {
          const proto = row[0],
            rot = new Quaternion().setFromAxisAngle(
              new Vector3(0, 1, 0),
              (-2 * Math.PI * i) / n,
            );
          const position = new Vector3(...proto.position)
            .applyQuaternion(rot)
            .toArray();
          const q = rot.multiply(
            new Quaternion().setFromEuler(
              new Euler(...proto.rotation.map(MathUtils.degToRad)),
            ),
          );
          const e = new Euler().setFromQuaternion(q);
          return {
            ...p,
            position,
            rotation: [e.x, e.y, e.z].map(MathUtils.radToDeg) as Vec3,
          };
        },
      );
      if (count) result.push(count);
    }
  }
  if (category === 'architecture') {
    const posts = parts.filter(
      (p) =>
        /钢柱|立柱|承重柱|column|post/i.test(p.name) &&
        p.relation?.type === 'stack',
    );
    if (posts.length)
      link(
        'posts',
        '柱网净高',
        'H',
        posts.concat(
          parts.filter(
            (p) =>
              /背屏木格/.test(p.name) && close(p.size[1], posts[0].size[1]),
          ),
        ),
        1,
        '同一柱网等高，平台保持不动。上叠的梁架和屋盖随柱顶更新，等高格栅同步伸缩。',
        0.68,
        1.52,
      );
    const slats = parts
      .filter((p) => /背屏木格/.test(p.name))
      .sort((a, b) => a.position[0] - b.position[0]);
    const count = lineCount(model, [slats], 0, '背屏格栅根数');
    if (count) result.push(count);
  }
  if (category === 'furniture') {
    const legs = parts.filter(
      (p) =>
        /方腿$|凳腿$|桌腿$|椅腿$|leg\b/i.test(p.name) &&
        p.kind === 'box' &&
        p.relation?.type === 'attach',
    );
    const supports = parts.filter(
      (p) => !p.relation && /座板|座面|桌面|seat|tabletop/i.test(p.name),
    );
    if (
      legs.length >= 2 &&
      supports.length &&
      matched(legs, 1) &&
      supports.every((p) => p.rotation.every((a) => a === 0)) &&
      legs.every((p) => close(axisY(p).y, axisY(legs[0]).y))
    ) {
      const value = legs[0].size[1],
        targets = ids(legs),
        set = new Set(targets);
      const tops = new Set(ids(supports));
      result.push({
        id: 'legs',
        label: '支腿长度',
        variable: 'L',
        value,
        min: value * 0.7,
        max: value * 1.44,
        targets,
        rule: '锁定落地面和腿脚倾角。座板升降量 = ΔL × 支腿的竖直投影系数，横档保持相对高度。',
        edit: (p, x) => {
          const delta = x - value,
            dy = delta * axisY(legs[0]).y;
          if (tops.has(p.id)) return shift(p, 1, dy);
          if (set.has(p.id)) {
            const dir = axisY(p);
            return {
              ...size(p, 1, x),
              position: p.position.map(
                (v, i) => v - (dir.getComponent(i) * delta) / 2,
              ) as Vec3,
            };
          }
          if (/下横档/.test(p.name)) return shift(p, 1, -dy * 0.75);
          return p;
        },
      });
    }
  }
  if (category === 'transport') {
    const post = parts.filter((p) => /伸缩桅杆|升降杆|mast/i.test(p.name));
    link(
      'mast',
      '桅杆伸出高度',
      'H',
      post,
      1,
      '底盘和转座不动，相机组沿支撑轴升降。',
    );
  }
  if (category === 'vessel' || category === 'wearable') {
    const round = parts
      .filter(
        (p) =>
          ['cylinder', 'torus'].includes(p.kind) &&
          free(p, 0) &&
          close(p.size[0], p.size[2]),
      )
      .sort((a, b) => b.size[0] - a.size[0])[0];
    if (round)
      result.push({
        id: 'diameter',
        label: '基准外径',
        variable: 'D',
        value: round.size[0],
        min: round.size[0] * 0.75,
        max: round.size[0] * 1.35,
        targets: [round.id],
        rule: '宽深等值，保持圆截面。与该基准关联的部件沿父件尺寸重算。',
        edit: (p, x) => (p === round ? { ...p, size: [x, p.size[1], x] } : p),
      });
  }
  // Generic controls remain available on user imports and unnamed assemblies.
  const children = new Map<string, number>();
  for (const p of parts)
    if (p.relation)
      children.set(
        p.relation.parentId,
        (children.get(p.relation.parentId) ?? 0) + 1,
      );
  const span = new Map(world.map((p) => [p.id, Math.max(...p.size)]));
  const priority = (p: Part) => children.get(p.id) ?? 0;
  const seed =
    batch[0] ??
    parts.reduce<Part | undefined>(
      (best, p) =>
        !best ||
        priority(p) > priority(best) ||
        (priority(p) === priority(best) && span.get(p.id)! > span.get(best.id)!)
          ? p
          : best,
      undefined,
    );
  if (seed) {
    for (const k of [0, 1, 2]) {
      const key = ['W', 'H', 'D'][k];
      if (at(seed, k) && !at(seed, k)!.includes('base' + key)) continue;
      const source = batch.length ? batch : [seed];
      const targets = source.filter(
        (p) => !at(p, k) || at(p, k)!.includes('base' + key),
      );
      const affected = new Set(ids(targets));
      const v = seed.size[k];
      result.push({
        id: 'axis' + k,
        label:
          (targets.length > 1 ? targets.length + ' 件 · ' : seed.name + ' · ') +
          '基础' +
          ['宽', '高', '深'][k],
        variable: key,
        value: v,
        min: v * 0.5,
        max: v * 1.6,
        targets: ids(targets),
        rule:
          '主件「' +
          seed.name +
          '」为基准。' +
          (targets.length > 1 ? '选中件的可调尺寸按相同比例变化。' : '') +
          '保留父子连接，重新计算上叠、侧接与引用父尺寸的表达式。',
        edit: (p, x) =>
          affected.has(p.id) ? size(p, k, (p.size[k] * x) / v) : p,
      });
    }
    const angle = seed.rotation[2];
    result.push({
      id: 'turn',
      label: seed.name + ' · 绕局部 Z',
      variable: 'θ',
      value: angle,
      min: angle - 90,
      max: angle + 90,
      degrees: true,
      targets: [seed.id],
      rule: '调整主件的局部 Z 旋转角。子件继承姿态，上叠与侧接自动重算接触偏移。',
      edit: (p, x) =>
        p.id === seed.id ? { ...p, rotation: replace(p.rotation, 2, x) } : p,
    });
  }
  if (!sel.size) return result;
  return result.filter((d) => d.targets.some((id) => sel.has(id)));
}
export function drive(model: Model, driver: Driver, value: number): Model {
  if (
    !Number.isFinite(value) ||
    value < driver.min - 1e-9 ||
    value > driver.max + 1e-9
  )
    throw Error('超出当前设计的联动范围。');
  if (value === driver.value) return model;
  if (driver.repeat) {
    if (!Number.isInteger(value)) throw Error('重复数量必须为整数。');
    return driver.repeat(value);
  }
  if (driver.rebuild) return driver.rebuild(value);
  return { ...model, parts: model.parts.map((p) => driver.edit(p, value)) };
}
export function changedParts(a: Part[], b: Part[]) {
  const before = new Map(a.map((p) => [p.id, p]));
  const after = new Set(ids(b));
  return new Set(
    [
      ...a.filter((p) => !after.has(p.id)),
      ...b.filter((p) => {
        const prev = before.get(p.id);
        return (
          !prev ||
          (['size', 'position', 'rotation'] as const).some((k) =>
            p[k].some((n, i) => Math.abs(n - prev[k][i]) > 1e-7),
          )
        );
      }),
    ].map((p) => p.id),
  );
}
