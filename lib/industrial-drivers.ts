import type { Driver } from './design-drivers.ts';
import type { Model, Part, PartGroup, Vec3 } from './primitive-model.ts';
import { Euler, Quaternion } from 'three';
import { hydraulicCount } from './pump-detail.ts';

const near = (a: number, b: number) => Math.abs(a - b) < 1e-5;
const clean = (n: number) => Number(n.toPrecision(12));
const radius = (p: Part) => Math.hypot(p.position[0], p.position[2]);
const ids = (parts: Part[]) => parts.map((p) => p.id);
const shifted = (p: Part, k: number, delta: number): Part => {
  const position: Vec3 = [...p.position];
  position[k] = clean(position[k] + delta);
  return { ...p, position };
};
const sized = (p: Part, k: number, n: number): Part => {
  const size: Vec3 = [...p.size];
  size[k] = clean(n);
  return { ...p, size };
};
const roundSize = (p: Part, n: number): Part => ({
  ...p,
  size: [clean(n), p.size[1], clean(n)],
});
const radialScale = (p: Part, k: number): Part => ({
  ...p,
  position: [p.position[0] * k, p.position[1], p.position[2] * k],
});
const freeDiameter = (p: Part) =>
  p.kind === 'cylinder' &&
  !p.formulas?.w &&
  (!p.formulas?.d || p.formulas.d === 'baseW');
const sameDiameter = (items: Part[]) =>
  items.length > 0 &&
  items.every((p) => freeDiameter(p) && near(p.size[0], items[0].size[0]));

type Kit = ReturnType<typeof kitFor>;
function kitFor(model: Model, world: Part[], selected: Set<string>) {
  const parts = model.parts;
  const children = new Map<string, Part[]>();
  for (const p of parts)
    if (p.relation) {
      const k = p.relation.parentId;
      if (!children.has(k)) children.set(k, []);
      children.get(k)!.push(p);
    }
  const child = (p: Part) => children.get(p.id) ?? [];
  const solved = new Map(world.map((p) => [p.id, p]));
  const drivers: Driver[] = [];
  function add(d: Driver) {
    if (
      !d.targets.length ||
      !(d.min < d.max) ||
      d.value < d.min - 1e-8 ||
      d.value > d.max + 1e-8
    )
      return;
    drivers.push({
      ...d,
      constraints: d.constraints ?? { min: d.min, max: d.max },
    });
  }
  return { parts, model, solved, add, child, drivers, selected };
}

// Topology changes only copy an explicit patterned set (e.g. a washer with its
// own bolt). Preserve every existing ID, unrelated link and group membership.
function rebuild(
  model: Model,
  removed: Set<string>,
  extra: { from: string; part: Part }[],
  edit: (p: Part) => Part,
) {
  const parts = model.parts.filter((p) => !removed.has(p.id)).map(edit);
  parts.push(...extra.map((x) => x.part));
  const groups = model.groups
    ?.map((g) => {
      const members = new Set(g.partIds.filter((id) => !removed.has(id)));
      for (const { from, part } of extra)
        if (members.has(from)) members.add(part.id);
      return { ...g, partIds: [...members] };
    })
    .filter((g) => g.partIds.length);
  return { ...model, parts, groups };
}
function allocate(model: Model) {
  const used = new Set(ids(model.parts));
  return (key: string) => {
    let id = key;
    while (used.has(id)) id += '~';
    used.add(id);
    return id;
  };
}

// Positions are in the local XZ section of the shaft, independent of how
// the assembly is oriented in the world. Never rewrite a partial/irregular ring.
function circular(
  kit: Kit,
  section: string,
  key: string,
  label: string,
  row: Part[],
  min: number,
  max: number,
  mode: 'bolt' | 'flange' | 'rib' = 'bolt',
) {
  if (row.length < 3) return;
  const first = row[0],
    r = radius(first);
  const bearing = (p: Part) => Math.atan2(p.position[2], p.position[0]);
  const phase = bearing(first),
    direction = Math.sign(Math.sin(bearing(row[1]) - phase));
  const paired = mode === 'flange';
  if (
    !direction ||
    r < 1e-6 ||
    !first.relation ||
    row.some((p, i) => {
      const children = kit.child(p);
      return (
        p.relation?.parentId !== first.relation!.parentId ||
        !near(radius(p), r) ||
        !near(p.position[1], first.position[1]) ||
        !near(
          Math.cos(
            bearing(p) - phase - (direction * 2 * Math.PI * i) / row.length,
          ),
          1,
        ) ||
        (paired
          ? children.length !== 1 ||
            !/法兰螺栓/.test(children[0].name) ||
            !!kit.child(children[0]).length
          : !!children.length)
      );
    })
  )
    return;
  const width = Math.max(
    ...row.map((p) => (mode === 'rib' ? p.size[2] : p.size[0])),
  );
  const safeMax = Math.min(
    max,
    Math.floor(Math.PI / Math.asin(Math.min(1, (width * 0.55) / r))),
  );
  kit.add({
    id: key,
    label,
    section,
    variable: 'N',
    targets: ids(row),
    value: row.length,
    min,
    max: safeMax,
    rule: paired
      ? '垫圈与螺栓成对增减，落在同一分度圆上；角间距 = 360° ÷ 组数。'
      : mode === 'rib'
        ? '以定子轴为中心等角排布，每根散热筋始终沿径向立起。'
        : '分度圆和首颗紧固件位置不变，其余紧固件按 360° ÷ 数量等分。',
    edit: (p) => p,
    repeat: (n) => {
      const nextId = allocate(kit.model),
        updates = new Map<string, Part>(),
        removed = new Set<string>();
      const extra: { from: string; part: Part }[] = [];
      for (const p of row.slice(n)) {
        removed.add(p.id);
        kit.child(p).forEach((a) => removed.add(a.id));
      }
      for (let i = 0; i < n; i++) {
        const proto = row[i] ?? first;
        const a = phase + (direction * 2 * Math.PI * i) / n;
        const p: Part = {
          ...proto,
          position: [r * Math.cos(a), proto.position[1], r * Math.sin(a)],
        };
        if (mode === 'rib') p.rotation = [0, 180 - (a * 180) / Math.PI, 90];
        if (row[i]) {
          updates.set(p.id, p);
          continue;
        }
        const tag = String(i + 1).padStart(
          paired || mode === 'rib' ? 2 : 1,
          '0',
        );
        p.id = nextId(first.id + '~' + tag);
        p.name = first.name.replace(/\d+$/, tag);
        extra.push({ from: first.id, part: p });
        if (paired) {
          const bolt = kit.child(first)[0];
          extra.push({
            from: bolt.id,
            part: {
              ...bolt,
              id: nextId(bolt.id + '~' + tag),
              name: bolt.name.replace(/\d+$/, tag),
              relation: { ...bolt.relation!, parentId: p.id },
            },
          });
        }
      }
      return rebuild(kit.model, removed, extra, (p) => updates.get(p.id) ?? p);
    },
  });
}

// The left end of the skid stays fixed. Its centre moves by half of the
// length change, hence the opposite correction for feet attached to the deck.
function extendBase(kit: Kit, delta: number, mode: 'train' | 'motor') {
  const deck = kit.parts.find((p) => p.name === '通长安装板' && !p.relation);
  const webs = new Set(
    ids(
      kit.parts.filter(
        (p) => p.relation?.parentId === deck?.id && p.name.endsWith('纵梁腹板'),
      ),
    ),
  );
  const stays = (p: Part) =>
    mode === 'train'
      ? /泵座左垫铁/.test(p.name)
      : !p.name.includes('电机右垫铁');
  return (p: Part) => {
    if (!deck) {
      const moves =
        mode === 'train' ? /电机[左右]垫铁|泵座右垫铁/ : /电机右垫铁/;
      return moves.test(p.name) ? shifted(p, 0, delta) : p;
    }
    if (p.id === deck.id)
      return shifted(sized(p, 0, p.size[0] + delta), 0, delta / 2);
    if (p.relation?.parentId === deck.id && /垫铁/.test(p.name))
      return shifted(p, 0, ((stays(p) ? -1 : 1) * delta) / 2);
    if (
      p.relation &&
      (webs.has(p.relation.parentId) || p.relation.parentId === deck.id) &&
      /地脚耳板|梁加劲肋|撬座横撑/.test(p.name)
    ) {
      // Keep the end bracing inset and spread intermediate ribs over the span.
      const fraction =
        Math.abs(p.position[0]) > deck.size[0] / 2 - 0.5
          ? Math.sign(p.position[0]) / 2
          : p.position[0] / deck.size[0];
      return shifted(p, 0, delta * fraction);
    }
    return p;
  };
}
function pumpTrain(kit: Kit) {
  const { model, parts, child, add } = kit;
  const section = '泵体与撬座';
  const deck = parts.find((p) => p.name === '通长安装板');
  if (deck && !deck.formulas?.d)
    add({
      section,
      id: 'bed-width',
      label: '撬座宽度',
      variable: 'B',
      value: deck.size[2],
      min: 3.32,
      max: 4.7,
      targets: [deck.id],
      rule: '纵梁和地脚向两侧等距移动；横撑、泵座和电机垫铁按安装板宽度重算。',
      edit: (p, v) =>
        p === deck
          ? sized(p, 2, v)
          : p.relation?.parentId === deck.id && /纵梁腹板|翼缘亮边/.test(p.name)
            ? shifted(p, 2, (Math.sign(p.position[2]) * (v - deck.size[2])) / 2)
            : p,
    });
  const inlet = parts.find((p) => p.name === '吸入段铸壳');
  const end = parts.find((p) => p.name === '压出段铸壳');
  const rods = new Set(ids(parts.filter((p) => p.name.startsWith('穿心拉杆'))));
  if (inlet && freeDiameter(inlet)) {
    add({
      section,
      id: 'housing-diameter',
      label: '端壳外径',
      variable: 'D',
      value: inlet.size[0],
      min: 2.04,
      max: 2.42,
      targets: [inlet.id],
      rule: '以吸入段为基准，级壳外径 = 端壳外径 − 0.26；拉杆保持距外壁的径向偏移。',
      edit: (p, v) => {
        const delta = (v - inlet.size[0]) / 2;
        if (p === inlet) return roundSize(p, v);
        if (
          p.surface?.bore &&
          /^第\d+级(中段泵壳|环形加强筋|承口|插口|密封分界)$/.test(p.name)
        ) {
          const d = kit.solved.get(p.id)!.size[0] + delta * 2;
          return { ...p, surface: { ...p.surface, bore: 1.72 / d } };
        }
        if (/加强筋肋板/.test(p.name) && radius(p))
          return radialScale(p, 1 + delta / radius(p));
        if (rods.has(p.id) && radius(p) > 0)
          return radialScale(p, 1 + delta / radius(p));
        if (p.name === '吸入接管' && p.relation?.parentId === inlet.id)
          return shifted(p, 2, delta);
        if (p.name === '压出接管' && p.relation?.parentId === end?.id)
          return shifted(p, 0, -delta);
        return p;
      },
    });
  }
  const stages = parts
    .filter((p) => /^第\d+级中段泵壳$/.test(p.name))
    .sort((a, b) => parseInt(a.name.slice(1)) - parseInt(b.name.slice(1)));
  const start = stages[0];
  if (
    !start ||
    !end ||
    stages.length < 2 ||
    start.formulas?.h ||
    end.relation?.parentId !== stages.at(-1)?.id ||
    stages.some(
      (p, i) =>
        i > 0 &&
        (p.relation?.parentId !== stages[i - 1].id ||
          p.formulas?.h !== 'parentH'),
    )
  )
    return;
  const pitch = start.size[1],
    stageIds = new Set(ids(stages));
  function adjustTrain(delta: number) {
    const extend = extendBase(kit, delta, 'train');
    return (p: Part) => {
      if (rods.has(p.id))
        return shifted(sized(p, 1, p.size[1] + delta), 1, delta / 2);
      if (p.relation && rods.has(p.relation.parentId))
        return shifted(p, 1, (Math.sign(p.position[1]) * delta) / 2);
      return extend(p);
    };
  }
  let last = NaN,
    adjust = adjustTrain(0);
  const stageDriver: Driver = {
    section,
    id: 'stage-length',
    label: '泵壳单级节距',
    variable: 'P',
    value: pitch,
    min: 0.46,
    max: 0.71,
    targets: [start.id],
    rule:
      stages.length +
      ' 级沿轴排列，长度变化 = 级数 × ΔP。联动端壳、拉杆、支脚、电机与撬座。',
    edit: (p, v) => {
      if (last !== v) {
        last = v;
        adjust = adjustTrain((v - pitch) * stages.length);
      }
      if (p === start) return sized(p, 1, v);
      if (
        p.relation &&
        stageIds.has(p.relation.parentId) &&
        /承口|插口|密封分界/.test(p.name)
      )
        return shifted(p, 1, (Math.sign(p.position[1]) * (v - pitch)) / 2);
      return adjust(p);
    },
  };
  add(stageDriver);
  // Only resize a complete chain. An extra attachment or partial export must
  // never be discarded by a reduction in stage count.
  const internals = new Map<string, Part[]>();
  const rings = new Map<string, Part[]>();
  const detailed = model.groups?.some((g) => /^hydraulic-\d+$/.test(g.id));
  for (const [i, stage] of stages.entries()) {
    const row = child(stage).filter((p) => p !== end && !stageIds.has(p.id));
    const trim = row.filter((p) =>
      /^第\d+级(环形加强筋|承口|插口|密封分界)$/.test(p.name),
    );
    if (trim.length !== 4 || trim.some((p) => child(p).length)) return;
    rings.set(stage.id, trim);
    const unit = row.filter((p) => !trim.includes(p));
    if (detailed) {
      const owned = new Set(
        model.groups?.find((g) => g.id === 'hydraulic-' + (i + 1))?.partIds,
      );
      if (owned.size !== hydraulicCount) return;
      // Parent-first traversal is also the cloning order. Reject external
      // dependants, even when nested several levels below an individual vane.
      for (const p of unit) {
        if (!owned.delete(p.id) || !p.name.startsWith('第' + (i + 1) + '级'))
          return;
        unit.push(...child(p));
      }
      if (owned.size) return;
    } else if (unit.length) return;
    internals.set(stage.id, unit);
  }
  add({
    section,
    id: 'stage-count',
    label: '中段级数',
    variable: 'N',
    value: stages.length,
    min: 2,
    max: 8,
    targets: ids(stages),
    rule:
      (detailed
        ? '每级同步增减泵壳、轴段、叶轮、导叶与密封，共 ' +
          (5 + hydraulicCount) +
          ' 个素体。'
        : '每级 1 个泵壳、4 个环件。') +
      '吸入端不动，压出端、撬座和六根拉杆随动。',
    edit: (p) => p,
    repeat: (n) => {
      const nextId = allocate(model),
        removed = new Set<string>();
      for (const s of stages.slice(n)) {
        removed.add(s.id);
        for (const p of [...rings.get(s.id)!, ...internals.get(s.id)!])
          removed.add(p.id);
      }
      const extra: { from: string; part: Part }[] = [];
      const proto = stages.at(-1)!;
      const addedGroups: PartGroup[] = [];
      const addedParts: Part[] = [];
      let previous = stages[Math.min(n, stages.length) - 1].id;
      for (let k = stages.length + 1; k <= n; k++) {
        const id = nextId(proto.id + '~' + k);
        const rename = (p: Part) => p.name.replace(/^第\d+级/, '第' + k + '级');
        extra.push({
          from: proto.id,
          part: {
            ...proto,
            id,
            name: rename(proto),
            relation: { type: 'stack', parentId: previous },
          },
        });
        for (const p of rings.get(proto.id)!)
          extra.push({
            from: p.id,
            part: {
              ...p,
              id: nextId(p.id + '~' + k),
              name: rename(p),
              relation: { ...p.relation!, parentId: id },
            },
          });
        if (detailed) {
          const remap = new Map([[proto.id, id]]);
          const partIds: string[] = [];
          for (const p of internals.get(proto.id)!) {
            const clonedId = nextId(p.id + '~' + k);
            remap.set(p.id, clonedId);
            partIds.push(clonedId);
            addedParts.push({
              ...p,
              id: clonedId,
              name: rename(p),
              relation: {
                ...p.relation!,
                parentId: remap.get(p.relation!.parentId)!,
              },
            });
          }
          addedGroups.push({
            id: 'hydraulic-' + k,
            name: '第' + k + '级 · 叶轮与导叶',
            partIds,
          });
        }
        previous = id;
      }
      const reflow = adjustTrain((n - stages.length) * pitch);
      const result = rebuild(model, removed, extra, (p) =>
        p === end
          ? { ...p, relation: { type: 'stack', parentId: previous } }
          : reflow(p),
      );
      const levels = '零一二三四五六七八';
      const rename = (s: string) =>
        s.replace(
          /[二三四五六七八]级(?=离心泵|中段与级间密封)/,
          levels[n] + '级',
        );
      return {
        ...result,
        parts: result.parts.concat(addedParts),
        name: rename(model.name),
        groups: result.groups
          ?.map((g) => ({ ...g, name: rename(g.name) }))
          .concat(addedGroups),
      };
    },
  });
}

function portDrivers(kit: Kit, incoming: boolean) {
  const { parts, add, child, solved } = kit;
  const prefix = incoming ? '吸入' : '压出',
    key = incoming ? 'inlet' : 'outlet',
    section = prefix + '法兰';
  const neck = parts.find((p) => p.name === prefix + '接管');
  const flange = parts.find((p) => p.name === prefix + '法兰');
  const washers = flange
    ? child(flange).filter((p) => p.name.startsWith(prefix + '法兰垫圈'))
    : [];
  const seats = new Set(ids(washers));
  if (neck && freeDiameter(neck)) {
    add({
      section,
      id: key + '-diameter',
      label: prefix + '接管外径',
      variable: 'D',
      value: neck.size[0],
      min: incoming ? 0.76 : 0.58,
      max: incoming ? 1.23 : 1.04,
      targets: [neck.id],
      rule: '法兰外径 = 管径 + 0.66；密封突面、流道和螺栓分度圆同步调整，保持边距。',
      edit: (p, v) => {
        const delta = (v - neck.size[0]) / 2;
        if (
          p.surface?.bore &&
          p.name.startsWith(prefix) &&
          /接管$|根部圆台$|管颈箍$|法兰$|突面$|内孔衬圈$|流道唇口$/.test(p.name)
        ) {
          const diameter = solved.get(p.id)!.size[0] + delta * 2;
          return {
            ...(p === neck ? roundSize(p, v) : p),
            surface: { ...p.surface, bore: (v - 0.233) / diameter },
          };
        }
        if (p === neck) return roundSize(p, v);
        if (p.relation?.parentId === neck.id && /接管铸肋/.test(p.name))
          return radialScale(p, 1 + delta / radius(p));
        if (seats.has(p.id) && radius(p) > 0)
          return radialScale(p, 1 + delta / radius(p));
        if (p.name === '引压接头' && p.relation?.parentId === neck.id)
          return shifted(p, 2, delta);
        return p;
      },
    });
  }
  if (!flange || flange.kind !== 'cylinder') return;
  if (flange.relation?.type === 'attach' && !flange.formulas?.h)
    add({
      section,
      id: key + '-flange',
      label: prefix + '法兰厚度',
      variable: 'T',
      value: flange.size[1],
      min: 0.14,
      max: 0.32,
      targets: [flange.id],
      rule: '固定靠管颈的内端面。外端面、突面、垫圈与螺栓沿法兰轴同步前移。',
      edit: (p, v) => {
        const shift = (v - flange.size[1]) / 2;
        if (p === flange) return shifted(sized(p, 1, v), 1, shift);
        if (p.relation?.parentId === flange.id && /法兰车削边/.test(p.name))
          return shifted(p, 1, Math.sign(p.position[1]) * shift);
        return p;
      },
    });
  if (
    washers.length < 3 ||
    !washers.every((p) => near(radius(p), radius(washers[0])))
  )
    return;
  const outer = solved.get(flange.id)!.size[0],
    washer = washers[0].size[0],
    pcd = radius(washers[0]) * 2;
  const land = child(flange).find((p) => p.name === prefix + '突面');
  if (land && pcd > 0)
    add({
      section,
      id: key + '-pcd',
      label: prefix + '螺栓分度圆',
      variable: 'Ø',
      value: Number(pcd.toFixed(6)),
      min: Math.max(
        solved.get(land.id)!.size[0] + washer + 0.02,
        (washer * 1.1) / Math.sin(Math.PI / washers.length),
      ),
      max: outer - washer - 0.02,
      targets: ids(washers),
      rule: '按直径调整紧固件分布。限制垫圈外缘不越过法兰，内缘不侵入突面。',
      edit: (p, v) => (seats.has(p.id) ? radialScale(p, v / pcd) : p),
    });
  circular(
    kit,
    section,
    key + '-bolts',
    prefix + '螺栓组数',
    washers,
    4,
    16,
    'flange',
  );
}

function pumpInternals({ parts, add, selected }: Kit) {
  const section = '叶轮与导叶';
  const hubs = parts.filter((p) => /^第\d+级叶轮轮毂$/.test(p.name));
  const affected = new Set(
    hubs.filter((p) => !selected.size || selected.has(p.id)).map((p) => p.id),
  );
  if (affected.size) {
    const reference = hubs.find((p) => affected.has(p.id))!;
    add({
      id: 'impeller-angle',
      label: '叶轮相位角',
      section,
      variable: 'θ',
      degrees: true,
      value: reference.rotation[1],
      min: -180,
      max: 180,
      targets: [...affected],
      rule: '叶轮绕泵轴转动，扩压导叶保持不动；选中单级群组可分别检查相位。',
      edit: (p, v) =>
        affected.has(p.id)
          ? { ...p, rotation: [p.rotation[0], v, p.rotation[2]] }
          : p,
    });
  }
  const impeller = parts.filter(
    (p) =>
      /^第\d+级(叶轮[前后]盖板|后弯叶片 )/.test(p.name) &&
      (!selected.size || selected.has(p.id)),
  );
  const covers = impeller.filter((p) => p.kind === 'cylinder');
  const targets = new Set(ids(impeller));
  if (
    covers.length &&
    covers.every((p) => near(p.size[0], covers[0].size[0])) &&
    covers.length === 2 * affected.size &&
    impeller.every(
      (p) =>
        p.relation &&
        (affected.has(p.relation.parentId) || targets.has(p.relation.parentId)),
    ) &&
    impeller.length === (covers.length / 2) * 51
  ) {
    const initial = covers[0].size[0];
    add({
      id: 'impeller-diameter',
      label: '叶轮外径',
      section,
      variable: 'D',
      value: initial,
      min: 1.26,
      max: 1.37,
      targets: [...targets],
      rule: '前后盖板与七道后弯叶片同步变径。轴孔、导叶基环和轴向通道宽度不变。',
      edit: (p, v) => {
        if (!targets.has(p.id)) return p;
        if (p.kind === 'cylinder')
          return {
            ...roundSize(p, v),
            surface: p.surface?.bore
              ? { ...p.surface, bore: (p.surface.bore * initial) / v }
              : p.surface,
          };
        const k = v / initial;
        const resized = sized(p, 1, p.size[1] * k);
        if (affected.has(p.relation!.parentId)) return radialScale(resized, k);
        const [x, y, z] = p.position;
        return { ...resized, position: [x, y * k, z * k] };
      },
    });
  }
  const fan = parts.filter((p) => p.name.startsWith('冷却风叶 '));
  if (fan.length === 12) {
    const targets = new Set(ids(fan)),
      pitch = -fan[0].rotation[0];
    add({
      id: 'fan-pitch',
      label: '风叶安装角',
      section: '电机与冷却',
      variable: 'β',
      degrees: true,
      value: pitch,
      min: 4,
      max: 42,
      targets: [...targets],
      rule: '十二片风叶绕各自的径向中心线等角扭转，轮毂与尾轴不动。',
      edit: (p, v) => {
        if (!targets.has(p.id)) return p;
        const rad = Math.PI / 180;
        const q = new Quaternion().setFromEuler(
          new Euler(...p.rotation.map((n) => n * rad)),
        );
        q.multiply(
          new Quaternion().setFromEuler(new Euler(0, (v - pitch) * rad, 0)),
        );
        const e = new Euler().setFromQuaternion(q);
        return { ...p, rotation: [e.x / rad, e.y / rad, e.z / rad] };
      },
    });
  }
  const coils = parts.filter(
    (p) => p.name.includes('端绕组 ') || p.name.startsWith('定子铜排 '),
  );
  if (sameDiameter(coils)) {
    const targets = new Set(ids(coils));
    add({
      id: 'winding-diameter',
      label: '绕组导体直径',
      section: '电机与冷却',
      variable: 'D',
      value: coils[0].size[0],
      min: 0.044,
      max: 0.094,
      targets: [...targets],
      rule: '固定定子槽位，直线铜排和两端回弯等径变化。',
      edit: (p, v) => (targets.has(p.id) ? roundSize(p, v) : p),
    });
  }
}

function motorDrivers(kit: Kit) {
  const { parts, add, child } = kit;
  const section = '电机与冷却';
  const motor = parts.find((p) => p.name === '电机定子外壳');
  if (motor) {
    const fins = child(motor).filter((p) => p.name.startsWith('轴向散热筋 '));
    if (motor.relation && !motor.formulas?.h) {
      let last = NaN,
        extend = extendBase(kit, 0, 'motor');
      add({
        section,
        id: 'motor-length',
        label: '电机机座长度',
        variable: 'L',
        value: motor.size[1],
        min: 2.85,
        max: 4.25,
        targets: [motor.id],
        rule: '驱动端和联轴器固定，尾部风罩、端盖、右支脚跟随伸长。散热筋长度由机座公式求出。',
        edit: (p, v) => {
          const delta = v - motor.size[1];
          if (last !== v) {
            last = v;
            extend = extendBase(kit, delta, 'motor');
          }
          if (p === motor) return shifted(sized(p, 1, v), 0, delta / 2);
          if (p.relation?.parentId === motor.id) {
            if (/驱动端止口|驱动侧轴承压盖/.test(p.name))
              return shifted(p, 1, -delta / 2);
            if (/风扇端止口|风扇防护筒/.test(p.name))
              return shifted(p, 1, delta / 2);
          }
          return extend(p);
        },
      });
    }
    circular(kit, section, 'motor-fins', '轴向散热筋数', fins, 12, 54, 'rib');
    if (
      fins.length &&
      fins.every(
        (p) =>
          near(p.size[1], fins[0].size[1]) && radius(p) > 0 && !p.formulas?.h,
      )
    ) {
      const roots = new Set(ids(fins));
      add({
        section,
        id: 'motor-rib-height',
        label: '散热筋高度',
        variable: 'H',
        value: fins[0].size[1],
        min: 0.115,
        max: 0.29,
        targets: ids(fins),
        rule: '固定筋根所在半径，径向中心移动高度差的一半，铭牌随筋顶移动。',
        edit: (p, v) => {
          const delta = v - fins[0].size[1];
          if (roots.has(p.id))
            return radialScale(sized(p, 1, v), 1 + delta / (2 * radius(p)));
          if (p.relation?.parentId === motor.id && p.name === '电机铭牌')
            return shifted(p, 2, delta);
          return p;
        },
      });
    }
  }
  circular(
    kit,
    section,
    'fan-bolts',
    '风罩螺钉数',
    parts.filter((p) => p.name.startsWith('罩壳螺钉 ')),
    4,
    18,
  );
}

function meterDrivers(kit: Kit) {
  const { parts, solved, add } = kit,
    section = '仪表';
  const riser = parts.find((p) => p.name === '引压立管');
  if (riser?.relation && !riser.formulas?.h) {
    add({
      section,
      id: 'gauge-height',
      label: '引压立管长度',
      variable: 'L',
      value: riser.size[1],
      min: 0.48,
      max: 1.2,
      targets: [riser.id],
      rule: '下端固定在弯头，压力表和活接随管顶平移；阀组保持相对位置。',
      edit: (p, v) => {
        const delta = v - riser.size[1];
        if (p === riser) return shifted(sized(p, 1, v), 2, -delta / 2);
        if (
          p.relation?.parentId === riser.id &&
          /仪表活接|压力表壳/.test(p.name)
        )
          return shifted(p, 1, delta / 2);
        return p;
      },
    });
  }
  const gauge = parts.find((p) => p.name === '压力表壳'),
    dial = parts.find((p) => p.name === '白瓷表盘');
  if (!dial) return;
  const needle = parts.find(
    (p) => p.name === '指针' && p.relation?.parentId === dial.id,
  );
  if (gauge?.relation && freeDiameter(gauge) && dial.formulas?.w) {
    const face = solved.get(dial.id)!.size[0];
    add({
      section,
      id: 'gauge-diameter',
      label: '压力表壳外径',
      variable: 'D',
      value: gauge.size[0],
      min: 0.63,
      max: 1.12,
      targets: [gauge.id],
      rule: '表壳下缘固定，表框与白瓷表盘由公式定径；刻度与指针随表盘等比缩放。',
      edit: (p, v) => {
        const delta = v - gauge.size[0],
          factor = (face + delta) / face;
        if (p === gauge) return shifted(roundSize(p, v), 1, delta / 2);
        if (
          p.relation?.parentId === dial.id &&
          (p === needle || p.name.startsWith('压力刻度'))
        ) {
          return radialScale(
            { ...p, size: [p.size[0] * factor, p.size[1] * factor, p.size[2]] },
            factor,
          );
        }
        return p;
      },
    });
  }
  if (needle)
    add({
      section,
      id: 'needle-angle',
      label: '表针偏角',
      variable: 'θ',
      value: -needle.rotation[2],
      min: -132,
      max: 132,
      degrees: true,
      targets: [needle.id],
      rule: '以表盘正上方为 0°，指针围绕轴帽旋转；仅用于展示，不表示实测压力。',
      edit: (p, v) => {
        if (p !== needle) return p;
        const a = (v * Math.PI) / 180,
          r = radius(p);
        return {
          ...p,
          rotation: [p.rotation[0], p.rotation[1], -v],
          position: [r * Math.sin(a), p.position[1], -r * Math.cos(a)],
        };
      },
    });
}

function radialAttachments(kit: Kit) {
  const { parts, add, selected, child } = kit;
  // When a bank or duct is the analysis scope, keep the other banks untouched.
  const matches = (regex: RegExp) =>
    parts.filter(
      (p) => regex.test(p.name) && (!selected.size || selected.has(p.id)),
    );
  const covers = matches(/[左右]摇臂罩$/).filter((p) => p.relation);
  if (
    covers.length &&
    covers.every((p) =>
      near(Math.abs(p.rotation[2]), Math.abs(covers[0].rotation[2])),
    )
  ) {
    const set = new Set(ids(covers));
    add({
      section: '缸体与摇臂',
      id: 'rocker-angle',
      label: '摇臂罩外倾角',
      variable: 'θ',
      degrees: true,
      value: Math.abs(covers[0].rotation[2]),
      min: 3,
      max: 32,
      targets: ids(covers),
      rule: '以两侧缸头为局部基准，左右镜像旋转；上盖、压边和锁帽跟随摇臂罩。',
      edit: (p, v) =>
        set.has(p.id)
          ? {
              ...p,
              rotation: [
                p.rotation[0],
                p.rotation[1],
                p.name.includes('左') ? v : -v,
              ],
            }
          : p,
    });
  }
  const rods = matches(/推杆套管$/);
  if (sameDiameter(rods)) {
    const set = new Set(ids(rods));
    add({
      section: '缸体与摇臂',
      id: 'pushrod',
      label: '推杆套管外径',
      variable: 'D',
      value: rods[0].size[0],
      min: 0.055,
      max: 0.135,
      targets: ids(rods),
      rule: '保持各推杆中心线不变，套管和推杆座同量增减直径。',
      edit: (p, v) =>
        set.has(p.id)
          ? roundSize(p, v)
          : p.relation &&
              set.has(p.relation.parentId) &&
              p.name.endsWith('推杆座')
            ? roundSize(p, p.size[0] + v - rods[0].size[0])
            : p,
    });
  }
  const casePlate = parts.find((p) => p.name === '后盖');
  const main = parts.find((p) => p.name === '主曲轴箱');
  if (
    main &&
    casePlate &&
    freeDiameter(casePlate) &&
    casePlate.relation?.parentId === main.id
  ) {
    const bolts = child(main).filter((p) => p.name.startsWith('后盖螺母 '));
    const set = new Set(ids(bolts));
    add({
      section: '机匣与轴套',
      id: 'rear-plate',
      label: '曲轴箱后盖外径',
      variable: 'D',
      value: casePlate.size[0],
      min: 2.05,
      max: 3,
      targets: [casePlate.id],
      rule: '后盖保持同轴，后盖螺母的分布半径按直径同比例变化。',
      edit: (p, v) =>
        p === casePlate
          ? roundSize(p, v)
          : set.has(p.id)
            ? radialScale(p, v / casePlate.size[0])
            : p,
    });
  }
  for (const [key, prefix] of [
    ['rear', '后盖螺母'],
    ['hub', '后轴螺母'],
    ['sleeve', '轴套上圈螺栓'],
    ['tip', '轴端螺栓'],
  ]) {
    const row = parts.filter((p) => p.name.startsWith(prefix + ' '));
    circular(kit, '机匣与轴套', key + '-count', prefix + '数', row, 4, 24);
  }
  for (const [key, prefix, label, lo, hi] of [
    ['duct', '弯管', '弯管基准外径', 0.8, 1.18],
    ['ignition', '点火引线', '点火引线直径', 0.7, 1.6],
  ] as const) {
    const runs = new Set(
      matches(new RegExp('^' + prefix + ' \\d+ · 管段 '))
        .map((p) => p.surface?.sweep)
        .filter(Boolean),
    );
    if (!runs.size) continue;
    const segments = parts.filter(
      (p) => p.surface?.sweep && runs.has(p.surface.sweep),
    );
    if (!segments.length || !segments.every(freeDiameter)) continue;
    const stems = new Set(segments.map((p) => p.name.split(' · ')[0]));
    const connected = parts.filter(
      (p) => stems.has(p.name.split(' · ')[0]) && freeDiameter(p),
    );
    const affected = new Set(ids(connected));
    const d = segments[0].size[0];
    add({
      section: '弯管与线束',
      id: key + '-diameter',
      label,
      variable: 'D',
      value: d,
      min: d * lo,
      max: d * hi,
      constraints: {},
      targets: ids(segments),
      rule:
        '以「' +
        segments[0].name.split(' · ')[0] +
        '」的外径为基准。保留各段中心线和管径比例，管箍、压边与接口跟随。',
      edit: (p, v) =>
        affected.has(p.id) ? roundSize(p, (p.size[0] * v) / d) : p,
    });
  }
}

export function industrialDrivers(
  model: Model,
  world: Part[],
  selected: Set<string>,
) {
  const kit = kitFor(model, world, selected);
  pumpTrain(kit);
  portDrivers(kit, true);
  portDrivers(kit, false);
  motorDrivers(kit);
  pumpInternals(kit);
  meterDrivers(kit);
  radialAttachments(kit);
  // The primary pitch is the canonical pump design variable for saved projects.
  return kit.drivers.sort(
    (a, b) => Number(b.id === 'stage-length') - Number(a.id === 'stage-length'),
  );
}
