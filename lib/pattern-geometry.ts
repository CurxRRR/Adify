import { Euler, Quaternion, Vector3 } from 'three';
import {
  makePart,
  validateModel,
  type Model,
  type Part,
  type PartGroup,
  type PatternRecipe,
  type Vec3,
  type PrimitiveKind,
  type Surface,
} from './primitive-model.ts';
import { familyFor, checkRecipe, type Family } from './pattern-catalog.ts';

export const steel = '#a0b4be',
  shine = '#dfded5',
  rubber = '#262c32',
  graphite = '#414e57',
  signal = '#f5a339',
  brass = '#b7894b',
  glass = '#31647e',
  warm = '#dbb481',
  white = '#e8e6d8';
const up: Vec3 = [0, 0, 0],
  z: Vec3 = [90, 0, 0],
  x: Vec3 = [0, 0, -90];
const deg = Math.PI / 180;
const metal = (c: string): Surface['finish'] =>
  c === steel || c === shine
    ? 'polished'
    : c === rubber
      ? 'rubber'
      : c === brass
        ? 'brass'
        : c === graphite
          ? 'oxide'
          : 'enamel';
type Point = { center: Vector3; rotation: Quaternion; size: Vec3 };
const round = (v: number) => +v.toFixed(7) || 0;
const vec = (v: Vector3) => v.toArray().map(round) as Vec3;
export const array = (n: number, fn: (index: number, t: number) => void) => {
  for (let i = 0; i < n; i++) fn(i, n > 1 ? i / (n - 1) : 0.5);
};
const ring = (
  n: number,
  fn: (u: number, v: number, angle: number, i: number) => void,
) =>
  array(n, (i) => {
    const a = (360 * i) / n;
    fn(Math.cos(a * deg), Math.sin(a * deg), a, i);
  });
const sides = [-1, 1];

// Author in assembly coordinates, then express each contact in the parent's frame.
// This also keeps the procedural families editable through the ordinary inspector.
export class PatternKit {
  parts: Part[] = [];
  groups: PartGroup[] = [];
  private poses = new Map<string, Point>();
  private section!: PartGroup;
  readonly prefix: string;
  constructor(prefix: string) {
    this.prefix = prefix;
  }
  group(id: string, name: string) {
    this.section = { id: this.prefix + '-' + id, name, partIds: [] };
    this.groups.push(this.section);
  }
  get root() {
    return this.parts[0]?.id;
  }
  add(
    kind: PrimitiveKind,
    name: string,
    size: Vec3,
    position: Vec3,
    color: string,
    parent = this.root,
    rot: Vec3 = up,
    style: Partial<Surface> = {},
  ) {
    const g = this.section,
      id = g.id + '-' + (g.partIds.length + 1);
    const anchor = parent ? this.poses.get(parent) : undefined;
    if (parent && !anchor) throw Error('找不到父件：' + name);
    const rotation = new Quaternion().setFromEuler(
      new Euler(...rot.map((a) => a * deg)),
    );
    const center = new Vector3(...position);
    const inv = anchor?.rotation.clone().invert() ?? new Quaternion();
    const orientation = new Euler().setFromQuaternion(
      inv.clone().multiply(rotation),
    );
    const local = center.clone();
    if (anchor) local.sub(anchor.center).applyQuaternion(inv);
    const formulas: Part['formulas'] = {};
    if (kind === 'cylinder' || kind === 'torus') formulas.d = 'baseW';
    // Beam lengths, trim and circular seats follow their supporting member.
    if (
      anchor &&
      size[0] > 0.08 &&
      size[0] <= anchor.size[0] * 1.5 &&
      Math.abs(rot[1]) < 0.01
    ) {
      const ratio = round(size[0] / anchor.size[0]);
      if (ratio > 0) {
        formulas.w = 'parentW*' + ratio;
        if (kind === 'cylinder' || kind === 'torus') formulas.d = formulas.w;
      }
    }
    const parametric = Object.keys(formulas).length > 0;
    this.parts.push(
      makePart(kind, {
        id,
        name,
        size: size.map(round) as Vec3,
        position: vec(local),
        rotation: [orientation.x, orientation.y, orientation.z].map((a) =>
          round(a / deg),
        ) as Vec3,
        color,
        relation: anchor ? { type: 'attach', parentId: parent } : null,
        parametric,
        formulas: parametric ? formulas : undefined,
        surface: {
          finish: metal(color),
          bevel: round(Math.min(0.026, Math.min(...size) * 0.13)),
          ...style,
        },
      }),
    );
    this.poses.set(id, { center, rotation, size });
    g.partIds.push(id);
    return id;
  }
  box = (
    name: string,
    size: Vec3,
    pos: Vec3,
    c: string,
    parent?: string,
    rot?: Vec3,
  ) => this.add('box', name, size, pos, c, parent, rot);
  disc = (
    name: string,
    d: number,
    h: number,
    pos: Vec3,
    c: string,
    parent?: string,
    axis: 'x' | 'y' | 'z' = 'y',
    bore?: number,
  ) =>
    this.add(
      'cylinder',
      name,
      [d, h, d],
      pos,
      c,
      parent,
      axis === 'z' ? z : axis === 'x' ? x : up,
      bore ? { bore } : {},
    );
  beam = (
    name: string,
    a: Vec3,
    b: Vec3,
    width: number,
    c: string,
    parent?: string,
  ) => {
    const start = new Vector3(...a),
      end = new Vector3(...b),
      dir = end.clone().sub(start);
    const e = new Euler().setFromQuaternion(
      new Quaternion().setFromUnitVectors(
        new Vector3(0, 1, 0),
        dir.clone().normalize(),
      ),
    );
    return this.add(
      'box',
      name,
      [width, dir.length(), width],
      vec(start.lerp(end, 0.5)),
      c,
      parent,
      [e.x / deg, e.y / deg, e.z / deg],
    );
  };
  bolt = (
    name: string,
    d: number,
    pos: Vec3,
    parent: string,
    axis: 'x' | 'y' | 'z' = 'y',
  ) => {
    const k = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
    const pad = this.disc(
      name + '垫圈',
      d * 1.58,
      d * 0.19,
      pos,
      graphite,
      parent,
      axis,
      0.46,
    );
    const head: Vec3 = [...pos];
    head[k] += d * 0.36;
    return this.add(
      'cylinder',
      name + '六角栓',
      [d, d * 0.56, d],
      head,
      shine,
      pad,
      axis === 'x' ? x : axis === 'z' ? z : up,
      { hex: true },
    );
  };
}

type Build = {
  b: PatternKit;
  n: number;
  a: number;
  h: number;
  v: number;
  c: string;
};
const builders: Record<string, (ctx: Build) => void> = {
  agv: vehicle,
  scout: vehicle,
  hall,
  louver,
  shelf,
  desk,
  chair,
  power,
  ring: illuminator,
  lamp,
  band,
  optics,
  jar,
  tray,
  sculpt,
  kinetic,
  fixture,
  stand,
};
const colors: Record<string, string> = {
  transport: '#26898c',
  architecture: '#517687',
  furniture: '#b27e50',
  electronics: '#297580',
  wearable: '#497e88',
  vessel: '#6ca399',
  creative: '#b77943',
  general: '#338283',
};
export function buildPattern(f: Family, r: PatternRecipe): Model {
  checkRecipe(f, r);
  if (!Object.hasOwn(builders, f.id)) throw Error('模式需要使用原始工业工程。');
  const b = new PatternKit(f.id);
  const [n, a, h] = r.values;
  builders[f.id]({
    b,
    n,
    a,
    h,
    v: r.variant,
    c: r.color || colors[f.category],
  });
  if (r.omitted?.length) {
    b.groups = b.groups.filter((g) => !r.omitted!.includes(g.id));
    const keep = new Set(b.groups.flatMap((g) => g.partIds));
    b.parts = b.parts.filter((p) => keep.has(p.id));
  }
  const model: Model = {
    name: f.name + ' · ' + f.variants[r.variant],
    parts: b.parts,
    groups: b.groups,
    design: {
      category: f.category,
      mmPerUnit: f.mm,
      recipe: r,
      viewDirection: [0.75, 0.59, 1.62],
    },
  };
  validateModel(model);
  return model;
}

// New parameter values regenerate only the authored system. Respect local edits:
// never rebuild deleted/manual geometry or silently drop a dependent attachment.
export function rebuildPattern(model: Model, r: PatternRecipe) {
  const old = model.design?.recipe,
    f = familyFor(r.family);
  if (!old || !f || old.family !== r.family)
    throw Error('未找到该工程的参数化构造。');
  const original = buildPattern(f, old),
    next = buildPattern(f, r);
  const before = new Map(original.parts.map((p) => [p.id, p]));
  const actual = new Map(model.parts.map((p) => [p.id, p]));
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  const nextIds = new Set(next.parts.map((p) => p.id));
  for (const p of original.parts) {
    const current = actual.get(p.id);
    if (!current || (!nextIds.has(p.id) && !same(p, current)))
      throw Error(
        '该构件已单独编辑或移除，调整阵列会丢失修改。请从完整快照派生。',
      );
  }
  const parts = next.parts.map((p) => {
    const base = before.get(p.id),
      present = actual.get(p.id);
    if (!present) return p;
    if (!base) throw Error('新构件与手动部件重名，请更换方案。');
    for (const k of [
      'name',
      'kind',
      'size',
      'rotation',
      'position',
      'formulas',
      'color',
      'surface',
      'relation',
      'parametric',
    ] as const) {
      if (same(present[k], base[k])) continue;
      if (!same(p[k], base[k]) && !same(p[k], present[k]))
        throw Error(p.name + ' 有手工修改，与此次调参冲突。');
      Object.assign(p, { [k]: present[k] });
    }
    return p;
  });
  parts.push(...model.parts.filter((p) => !before.has(p.id)));
  const keep = new Set(parts.map((p) => p.id));
  const originalGroups = new Map(original.groups!.map((g) => [g.id, g]));
  const groups = (model.groups ?? [])
    .map((g) => {
      const prior = originalGroups.get(g.id),
        changed = next.groups!.find((a) => a.id === g.id);
      if (prior && changed && same(prior.partIds, g.partIds))
        return {
          ...changed,
          name: g.name === prior.name ? changed.name : g.name,
        };
      return { ...g, partIds: g.partIds.filter((id) => keep.has(id)) };
    })
    .filter((g) => g.partIds.length);
  for (const g of next.groups!) if (!originalGroups.has(g.id)) groups.push(g);
  const result = {
    ...model,
    name: model.name === original.name ? next.name : model.name,
    groups,
    parts,
    design: { ...model.design, recipe: r },
  };
  validateModel(result);
  return result;
}

function vehicle({ b, n, a, h, v, c }: Build) {
  const scout = b.prefix === 'scout',
    L = scout ? 3.25 : a + 1.17,
    W = scout ? 1.94 : h,
    base = scout ? 2.14 : a;
  const { box, disc, bolt, beam } = b;
  b.group('base', '底盘焊架');
  const plate = box('承载底盘', [L, 0.24, W], [0, 0.54, 0], graphite);
  for (const s of sides)
    box(
      '纵梁 ' + s,
      [L - 0.12, 0.24, 0.16],
      [0, 0.36, s * (W / 2 - 0.28)],
      steel,
      plate,
    );
  b.group('body', '驱动与电池仓');
  const body = box('电池仓', [L - 0.28, 0.38, W - 0.17], [0, 0.83, 0], c);
  for (const s of sides) {
    const t = box(
      '检修侧板 ' + s,
      [L * 0.46, 0.3, 0.05],
      [0, 0.82, s * (W / 2 - 0.065)],
      graphite,
      body,
    );
    array(7, (i) =>
      box(
        '进风格栅 ' + s + ' / ' + i,
        [0.065, 0.166, 0.027],
        [(i - 3) * L * 0.048, 0.82, s * (W / 2 - 0.032)],
        steel,
        t,
        [0, 0, -15],
      ),
    );
  }
  b.group('axles', '轮组与轮毂');
  array(scout ? 2 : n / 2, (i, t) => {
    const u = (t - 0.5) * base,
      shaft = disc(
        '驱动轴 ' + i,
        0.17,
        W + 0.21,
        [u, 0.36, 0],
        steel,
        plate,
        'z',
      );
    for (const s of sides) {
      const wheel = disc(
        '橡胶轮 ' + i + ' / ' + s,
        0.7,
        0.265,
        [u, 0.36, (s * W) / 2],
        rubber,
        shaft,
        'z',
      );
      const hub = disc(
        '轮毂 ' + i + ' / ' + s,
        0.4,
        0.058,
        [u, 0.36, s * (W / 2 + 0.138)],
        steel,
        wheel,
        'z',
      );
      disc(
        '轮毂帽 ' + i + ' / ' + s,
        0.17,
        0.04,
        [u, 0.36, s * (W / 2 + 0.174)],
        signal,
        hub,
        'z',
      );
      ring(5, (x, y, _, j) =>
        disc(
          '轮辋栓 ' + j,
          0.04,
          0.034,
          [u + x * 0.146, 0.36 + y * 0.146, s * (W / 2 + 0.175)],
          graphite,
          hub,
          'z',
        ),
      );
    }
  });
  b.group('guard', '防撞与感知');
  for (const s of sides) {
    const bumper = box(
      '缓冲横梁 ' + s,
      [0.135, 0.21, W * 0.91],
      [(s * L) / 2, 0.59, 0],
      rubber,
    );
    for (const k of sides)
      disc(
        '测距传感器 ' + s + ' / ' + k,
        0.112,
        0.06,
        [s * (L / 2 + 0.079), 0.59, k * W * 0.29],
        glass,
        bumper,
        'x',
      );
    if (scout && v === 1)
      for (const j of [0, 1])
        box(
          '履带 ' + s + ' / ' + j,
          [base + 0.28, 0.089, 0.298],
          [0, 0.054 + j * 0.606, (s * W) / 2],
          rubber,
          bumper,
        );
    if (scout && v === 2)
      box(
        '上防撞梁 ' + s,
        [0.126, 0.152, W],
        [(s * L) / 2, 0.92, 0],
        signal,
        bumper,
      );
  }
  b.group('deck', scout ? '升降立柱' : '承载平台');
  const deck = box('防滑台面', [L, 0.1, W], [0, 1.06, 0], steel, body);
  if (!scout) {
    array(v === 1 ? 13 : 7, (i, t) => {
      const p: Vec3 = [(t - 0.5) * (L - 0.38), 1.155, 0];
      if (v === 1) disc('输送滚筒 ' + i, 0.152, W - 0.23, p, shine, deck, 'z');
      else box('防滑条 ' + i, [0.111, 0.074, W - 0.18], p, rubber, deck);
    });
    if (v === 2)
      for (const s of sides)
        box(
          '料斗裙板 ' + s,
          [L, 0.47, 0.086],
          [0, 1.333, s * (W / 2 - 0.041)],
          c,
          deck,
        );
  } else {
    const post = disc(
      '升降套筒',
      0.39,
      a * 0.6,
      [0, 1.1 + a * 0.3, 0],
      graphite,
      deck,
    );
    const mast = disc(
      '伸缩桅杆',
      0.25,
      a * 0.46,
      [0, 1.1 + a * 0.77, 0],
      steel,
      post,
    );
    for (const f of [0.1, 0.52, 0.59])
      disc('桅杆止口 ' + f, 0.43, 0.064, [0, 1.1 + a * f, 0], signal, post);
    b.group('gimbal', '云台与光学模组');
    const seat = disc('云台座', 0.82, 0.16, [0, 1.15 + a, 0], graphite, mast);
    const head = box(
      '相机外壳',
      [n * 0.36 + 0.28, 0.5, 0.56],
      [0, 1.48 + a, 0],
      c,
      seat,
      [h, 0, 0],
    );
    array(n, (i) => {
      const u = (i - (n - 1) / 2) * 0.36;
      const lens = disc(
        '镜筒 ' + i,
        0.31,
        0.23,
        [u, 1.48 + a - 0.325 * Math.sin(h * deg), 0.325 * Math.cos(h * deg)],
        rubber,
        head,
        'z',
      );
      // The optical axes inherit the gimbal pitch as a rigid set.
      const part = b.parts.at(-1)!;
      part.rotation = [90, 0, 0];
      disc(
        '镜片 ' + i,
        0.232,
        0.036,
        [u, 1.48 + a - 0.445 * Math.sin(h * deg), 0.445 * Math.cos(h * deg)],
        glass,
        lens,
        'z',
      );
      b.parts.at(-1)!.position = [0, 0.12, 0];
    });
  }
  b.group('anchor', '安装与定位');
  for (const s of sides)
    for (const k of sides)
      bolt(
        '台角 ' + s + ' / ' + k,
        0.093,
        [s * (L / 2 - 0.114), 1.122, k * (W / 2 - 0.13)],
        deck,
      );
  if (scout)
    beam(
      '线缆支架',
      [0, 1.19, -0.31],
      [0, 1.1 + a * 0.53, -0.14],
      0.062,
      steel,
      deck,
    );
}

function hall({ b, n, a, h, v, c }: Build) {
  const { box, beam, bolt } = b,
    L = (n - 1) * 4.2,
    rise = v === 1 ? 0 : Math.min(2.6, a * 0.118),
    top = h + 0.22;
  b.group('datum', '基础与柱脚');
  box('基础承台', [L + 1.74, 0.26, a + 1.9], [0, -0.13, 0], steel);
  const feet: string[] = [];
  array(n, (i, t) => {
    for (const s of sides)
      feet.push(
        box(
          '柱墩 ' + i + '/' + s,
          [0.65, 0.22, 0.65],
          [(t - 0.5) * L, 0.11, (s * a) / 2],
          graphite,
        ),
      );
  });
  b.group('columns', '柱网排架');
  const columns: string[] = [];
  array(n, (i, t) => {
    for (const s of sides) {
      const u = (t - 0.5) * L,
        foot = feet[columns.length],
        col = box(
          '钢柱 ' + i + '/' + s,
          [0.245, h, 0.24],
          [u, 0.22 + h / 2, (s * a) / 2],
          c,
          foot,
        );
      columns.push(col);
      for (const k of sides)
        box(
          '柱翼缘 ' + k,
          [0.34, h, 0.042],
          [u, 0.22 + h / 2, (s * a) / 2 + k * 0.12],
          c,
          col,
        );
    }
  });
  b.group('beams', '横梁与斜撑');
  array(n, (i, t) => {
    const u = (t - 0.5) * L;
    box(
      '屋架下弦 ' + i,
      [0.21, 0.23, a + 0.25],
      [u, top, 0],
      graphite,
      columns[i * 2],
    );
    for (const s of sides) {
      beam(
        '斜梁 ' + i + '/' + s,
        [u, top, (s * a) / 2],
        [u, top + rise, 0],
        0.224,
        c,
        columns[i * 2],
      );
      beam(
        '牛腿 ' + i + '/' + s,
        [u, top - 0.98, (s * a) / 2],
        [u, top, s * (a / 2 - 1.2)],
        0.11,
        steel,
        columns[i * 2],
      );
    }
  });
  b.group('facade', '侧墙檩条');
  for (const s of sides)
    for (const j of [0, 1, 2])
      box(
        '纵向檩条 ' + j + '/' + s,
        [L, 0.13, 0.13],
        [0, 0.38 + (h * (j + 0.24)) / 2.45, s * (a / 2 + 0.18)],
        steel,
        columns[0],
      );
  b.group('roof', '屋面与排水');
  for (const s of sides) {
    const roof = beam(
      '屋脊线 ' + s,
      [-L / 2 - 0.55, top + rise + 0.15, s * 0.12],
      [L / 2 + 0.55, top + rise + 0.15, s * 0.12],
      0.18,
      white,
      columns[0],
    );
    array(n - 1, (i) => {
      const dist = a / 2 + 0.65,
        angle = Math.atan2(rise, a / 2);
      box(
        '屋面板 ' + i + '/' + s,
        [4.19, 0.116, dist / Math.cos(angle)],
        [
          (i + 0.5) * 4.2 - L / 2,
          top + rise + 0.153 - (Math.tan(angle) * dist) / 2,
          (s * dist) / 2,
        ],
        i % 2 && v === 1 ? glass : c,
        roof,
        [(s * angle) / deg, 0, 0],
      );
    });
    box(
      '檐沟 ' + s,
      [L + 0.9, 0.15, 0.23],
      [0, top - 0.06, s * (a / 2 + 0.63)],
      graphite,
      roof,
    );
    if (v === 2)
      box(
        '外挑檐板 ' + s,
        [L + 0.8, 0.14, 2.5],
        [0, top - 0.32, s * (a / 2 + 1.59)],
        signal,
        roof,
      );
  }
  b.group('links', '柱脚锚固');
  feet.forEach((p, i) =>
    bolt(
      '锚栓 ' + i,
      0.091,
      [
        (Math.floor(i / 2) - (n - 1) / 2) * 4.2 + 0.23,
        0.23,
        ((i % 2 ? 1 : -1) * a) / 2,
      ],
      p,
    ),
  );
}

function louver({ b, n, a, h, v, c }: Build) {
  const { box, disc, bolt } = b,
    H = n * 0.285 + 0.2;
  b.group('base', '底框定位');
  box('下横框', [a, 0.14, 0.31], [0, 0.07, 0], graphite);
  b.group('sides', '竖向边框');
  const sidesId = sides.map((s) =>
    box('侧框 ' + s, [0.11, H, 0.31], [s * (a / 2 - 0.055), H / 2, 0], c),
  );
  box('上横框', [a, 0.14, 0.31], [0, H - 0.07, 0], graphite, sidesId[0]);
  b.group('hinges', '转轴定位');
  const hinges: string[] = [];
  array(n, (i) =>
    hinges.push(
      disc(
        '转轴 ' + i,
        0.049,
        a,
        [0, 0.24 + i * 0.285, 0],
        steel,
        sidesId[0],
        'x',
      ),
    ),
  );
  b.group('slats', '百叶阵列');
  hinges.forEach((shaft, i) => {
    const blade = box(
      '遮阳叶片 ' + i,
      [a - 0.22, 0.034, 0.282],
      [0, 0.24 + 0.285 * i, 0],
      white,
      shaft,
      [h, 0, 0],
    );
    for (const s of sides)
      box(
        '叶缘 ' + s,
        [a - 0.23, 0.042, 0.024],
        [
          0,
          0.24 + 0.285 * i - s * 0.125 * Math.sin(h * deg),
          s * 0.125 * Math.cos(h * deg),
        ],
        c,
        blade,
        [h, 0, 0],
      );
  });
  b.group('frame', '传动与限位');
  box(
    '联动拉杆',
    [0.043, H - 0.37, 0.064],
    [a / 2 - 0.12, H / 2, -0.19],
    brass,
    sidesId[1],
  );
  if (v === 1) box('中置竖框', [0.105, H, 0.4], [0, H / 2, 0], graphite);
  if (v === 2) box('上遮阳檐', [a + 0.24, 0.12, 0.87], [0, H + 0.05, 0.24], c);
  b.group('fix', '墙面安装件');
  for (const [i, id] of sidesId.entries())
    for (const y of [0.24, H - 0.24])
      bolt('框角固接', 0.073, [sides[i] * (a / 2 - 0.055), y, 0.169], id, 'z');
}

function shelf({ b, n, a, h, v, c }: Build) {
  const { box, bolt } = b,
    D = 0.78,
    t = 0.075;
  if (h / n < 0.23) throw Error('层高不足，请减少层数或增大柜体高度。');
  b.group('base', '底座与踢脚');
  box('柜体底板', [a, t, D], [0, 0.16, 0], c);
  for (const s of sides)
    box('踢脚 ' + s, [a - 0.06, 0.124, 0.055], [0, 0.062, s * 0.304], graphite);
  b.group('side', '左右侧板');
  for (const s of sides)
    box(
      '侧板 ' + s,
      [t, h - 0.2, D],
      [(s * (a - t)) / 2, (h + 0.12) / 2, 0],
      c,
    );
  b.group('back', '背板与横档');
  const back = box(
    '薄背板',
    [a - 0.145, h - 0.2, 0.033],
    [0, (h + 0.12) / 2, -D / 2],
    v === 1 ? graphite : warm,
  );
  for (const k of [0.24, 0.73])
    box(
      '后横档 ' + k,
      [a - 0.15, 0.11, 0.052],
      [0, h * k, -D / 2 + 0.038],
      c,
      back,
    );
  b.group('shelves', '层板分格');
  const levels: string[] = [];
  array(n - 1, (i) => {
    const y = 0.2 + ((i + 1) * (h - 0.26)) / n;
    const p = box(
      '层板 ' + (i + 1),
      [a - 2 * t, 0.052, D - 0.084],
      [0, y, 0.034],
      c,
    );
    levels.push(p);
    box(
      '层板封边 ' + (i + 1),
      [a - 2 * t, 0.062, 0.022],
      [0, y, D / 2 + 0.005],
      warm,
      p,
    );
  });
  b.group('top', '顶板与收口');
  const top = box('柜体顶板', [a + 0.02, 0.08, D + 0.03], [0, h - 0.04, 0], c);
  box(
    '上沿压条',
    [a + 0.02, 0.046, 0.022],
    [0, h - 0.047, D / 2 + 0.018],
    brass,
    top,
  );
  if (v === 1)
    array(n, (i) =>
      box(
        '格间隔板 ' + i,
        [t, (h - 0.26) / n - 0.05, D - 0.07],
        [0, 0.2 + ((i + 0.5) * (h - 0.26)) / n, 0.03],
        c,
        top,
      ),
    );
  if (v === 2)
    for (const sign of sides) {
      const door = box(
        '柜门 ' + sign,
        [a / 2 - 0.01, (h - 0.26) / n, 0.048],
        [(sign * a) / 4, 0.2 + (h - 0.26) / (2 * n), 0.431],
        c,
      );
      box(
        '拉手 ' + sign,
        [0.04, 0.145, 0.05],
        [0.07 * sign, 0.2 + (h - 0.26) / (2 * n), 0.48],
        brass,
        door,
      );
    }
  b.group('pins', '层托与固定件');
  levels.forEach((id, i) => {
    for (const s of sides)
      for (const k of sides)
        box(
          '承托角码 ' + i,
          [0.058, 0.052, 0.075],
          [s * (a / 2 - 0.1), 0.15 + ((i + 1) * (h - 0.26)) / n, 0.246 * k],
          steel,
          id,
        );
  });
  for (const s of sides)
    for (const k of sides)
      bolt('顶板连接件', 0.047, [s * (a / 2 - 0.055), h + 0.005, k * 0.3], top);
}
function desk({ b, n, a, h, v, c }: Build) {
  const { box, bolt } = b,
    d = 1.86;
  b.group('frame', '横向承托架');
  box('承托主梁', [a - 0.31, 0.172, 0.19], [0, h - 0.094, 0], graphite);
  b.group('columns', v === 1 ? '四角支撑' : '升降立柱');
  for (const s of sides)
    for (const z of v === 1 ? [-0.65, 0.65] : [0]) {
      const x = s * (a / 2 - 0.38);
      const p = box(
        '立柱套筒 ' + s,
        [0.205, h * 0.56, 0.22],
        [x, h * 0.28 + 0.06, z],
        graphite,
      );
      box(
        '升降芯杆',
        [0.156, h * 0.48, 0.166],
        [x, h * 0.74 - 0.04, z],
        steel,
        p,
      );
      box(
        '调平脚梁',
        [0.34, 0.117, v === 1 ? 0.46 : 1.73],
        [x, 0.06, z],
        graphite,
        p,
      );
      box('桌面侧托架', [0.23, 0.1, 1.6], [x, h - 0.055, z * 0.35], steel, p);
    }
  b.group('top', '工作台面');
  const top = box('桌板', [a, 0.121, d], [0, h + 0.061, 0], c);
  for (const s of sides)
    box(
      '防撞封边 ' + s,
      [a, 0.09, 0.028],
      [0, h + 0.067, (s * d) / 2],
      warm,
      top,
    );
  b.group('tray', '线槽与控制盒');
  const tray = box(
    '理线托盘',
    [a - 0.87, 0.081, 0.284],
    [0, h - 0.21, -0.64],
    steel,
  );
  array(5, (i) =>
    box(
      '理线夹 ' + i,
      [0.065, 0.06, 0.19],
      [(i - 2) * 0.32, h - 0.158, -0.66],
      rubber,
      tray,
    ),
  );
  if (v === 2) {
    const panel = box(
      '工具背架',
      [a, 0.96, 0.095],
      [0, h + 0.59, -0.85],
      graphite,
      top,
    );
    for (const y of [0.32, 0.6, 0.88])
      box('挂轨', [a - 0.12, 0.05, 0.094], [0, h + y, -0.77], steel, panel);
  }
  b.group('drawers', '抽屉与滑轨');
  const w = (a - 1.1) / n;
  array(n, (i) => {
    const x = (i - (n - 1) / 2) * w;
    const p = box(
      '抽屉 ' + (i + 1),
      [w - 0.025, 0.21, 0.74],
      [x, h - 0.16, 0.462],
      c,
    );
    box(
      '把手',
      [Math.min(0.334, w * 0.64), 0.046, 0.079],
      [x, h - 0.144, 0.861],
      steel,
      p,
    );
    for (const k of sides)
      box(
        '滑轨 ' + k,
        [0.017, 0.086, 0.725],
        [x + (k * (w - 0.038)) / 2, h - 0.16, 0.44],
        graphite,
        p,
      );
  });
  b.group('fix', '角部紧固');
  for (const x of sides)
    for (const s of sides)
      bolt('桌角', 0.065, [x * (a / 2 - 0.37), h + 0.13, s * 0.687], top);
}

function chair({ b, n, a, h, v, c }: Build) {
  const { box, beam, bolt } = b,
    z = 0.82;
  b.group('seat', '座面');
  box('座面板', [a, 0.16, 2], [0, h - 0.08, 0], c);
  b.group('legs', '四角支腿');
  for (const s of sides)
    for (const k of sides) {
      const p = box(
        '方腿',
        [0.155, h - 0.16, 0.155],
        [s * (a / 2 - 0.16), (h - 0.16) / 2, k * z],
        c,
      );
      box(
        '脚垫',
        [0.165, 0.04, 0.165],
        [s * (a / 2 - 0.16), 0.02, k * z],
        rubber,
        p,
      );
    }
  b.group('bars', '榫接横档');
  for (const s of sides) {
    box('侧横档', [0.086, 0.122, 1.64], [s * (a / 2 - 0.16), 0.64, 0], c);
    box('前后牙板', [a - 0.32, 0.235, 0.08], [0, h - 0.27, s * z], c);
    if (v === 2)
      beam(
        '交叉支撑',
        [s * (a / 2 - 0.16), 0.6, -z],
        [-s * (a / 2 - 0.16), h - 0.27, -z],
        0.09,
        warm,
      );
  }
  b.group('back', '靠背框架');
  const top = box('靠背上梁', [a, 0.186, 0.17], [0, h + 1.85, -z], c);
  for (const s of sides) {
    box('背柱', [0.145, 1.86, 0.14], [s * (a / 2 - 0.16), h + 0.92, -z], c);
    if (v === 1) {
      box('扶手', [0.183, 0.116, 1.62], [s * (a / 2 - 0.16), h + 0.88, 0], c);
      box(
        '扶手前撑',
        [0.103, 0.88, 0.103],
        [s * (a / 2 - 0.16), h + 0.44, 0.68],
        c,
      );
    }
  }
  b.group('slats', '靠背竖条');
  array(n, (i, t) =>
    box(
      '竖条 ' + i,
      [0.082, 1.805, 0.09],
      [(t - 0.5) * (a - 0.71), h + 0.898, -z],
      warm,
      top,
    ),
  );
  b.group('pins', '榫销');
  for (const s of sides)
    for (const y of [h - 0.27, h + 1.85])
      bolt(
        '榫销',
        0.093,
        [s * (a / 2 - 0.16), y, (y > h ? -z : z) + 0.085],
        top,
        'z',
      );
}

function power({ b, n, a, h, v, c }: Build) {
  const { box, disc, bolt } = b;
  b.group('case', '机架底盘');
  box('底板', [a, 0.106, h], [0, 0.056, 0], graphite);
  b.group('wall', '机壳围板');
  for (const s of sides) {
    const p = box(
      '机壳侧板',
      [0.09, 1.33, h],
      [s * (a / 2 - 0.042), 0.75, 0],
      c,
    );
    box(
      '挂耳',
      [0.34, 1.36, 0.125],
      [s * (a / 2 + 0.13), 0.75, h / 2],
      steel,
      p,
    );
    if (v === 2)
      box(
        '支撑导轨',
        [0.137, 0.19, h],
        [s * (a / 2 + 0.062), 0.28, 0],
        steel,
        p,
      );
  }
  b.group('front', '控制面板');
  const face = box('面板', [a, 1.355, 0.123], [0, 0.75, h / 2], c);
  for (let j = 0; j < 3; j++)
    disc(
      '工作指示灯 ' + j,
      0.119,
      0.046,
      [a * 0.28 + 0.23 * j, 0.98, h / 2 + 0.07],
      j === 0 ? signal : glass,
      face,
      'z',
    );
  box(
    '开关',
    [0.391, 0.29, 0.1],
    [a * 0.31, 0.473, h / 2 + 0.091],
    rubber,
    face,
  );
  b.group('cooling', '风扇与护网');
  array(v === 1 ? 2 : 1, (j) => {
    const x = -a * 0.29 + j * 1.15;
    const p = disc(
      '进风口 ' + j,
      1.084,
      0.102,
      [x, 0.75, h / 2 + 0.07],
      rubber,
      face,
      'z',
    );
    for (const d of [0.36, 0.61, 0.89, 1.04])
      disc(
        '环形护网',
        d,
        0.034,
        [x, 0.75, h / 2 + 0.136],
        steel,
        p,
        'z',
        0.942,
      );
    for (const k of [-42, 42])
      box(
        '风扇撑条',
        [0.049, 1.075, 0.038],
        [x, 0.75, h / 2 + 0.16],
        steel,
        p,
        [0, 0, k],
      );
  });
  b.group('sink', '散热鳍片');
  const lid = box('散热基板', [a, 0.115, h], [0, 1.43, 0], steel);
  array(n, (i, t) =>
    box(
      '鳍片 ' + i,
      [0.051, 0.264, h - 0.22],
      [(t - 0.5) * (a - 0.27), 1.6, 0],
      graphite,
      lid,
    ),
  );
  b.group('ports', '接线端子');
  for (const s of sides)
    for (const y of [0.26, 1.23])
      bolt(
        '挂耳紧固件',
        0.095,
        [s * (a / 2 + 0.126), y, h / 2 + 0.083],
        face,
        'z',
      );
  array(4, (i) =>
    disc(
      '输出端子 ' + i,
      0.18,
      0.21,
      [(i - 1.5) * 0.44, 0.647, -h / 2],
      brass,
      lid,
      'z',
    ),
  );
}

function illuminator({ b, n, a, h, v, c }: Build) {
  const { disc, bolt } = b,
    D = a * 2 + 0.45;
  b.group('body', '环形散热座');
  const frame = disc(
    '铝合金灯体',
    D,
    h,
    [0, 0, 0],
    graphite,
    undefined,
    'y',
    0.56,
  );
  b.group('seal', '透镜压圈');
  disc('外压圈', D, 0.075, [0, h / 2, 0], c, frame, 'y', 0.927);
  disc(
    '内圈遮光边',
    D * 0.602,
    v === 2 ? 0.56 : 0.127,
    [0, h / 2 + (v === 2 ? 0.23 : 0), 0],
    rubber,
    frame,
    'y',
    0.934,
  );
  b.group('board', '环形线路板');
  const board = disc(
    '灯板',
    D * 0.92,
    0.047,
    [0, h / 2 + 0.021, 0],
    steel,
    frame,
    'y',
    0.652,
  );
  b.group('lens', '布光透镜');
  ring(n, (x, z, angle, i) => {
    const R = a - 0.083;
    const socket = disc(
      '灯座 ' + i,
      0.176,
      0.082,
      [R * x, h / 2 + 0.071, R * z],
      brass,
      board,
    );
    b.add(
      'sphere',
      '透镜 ' + i,
      [0.153, 0.122, 0.153],
      [R * x, h / 2 + 0.13, R * z],
      white,
      socket,
    );
    if (v === 1) {
      const aa = (angle + 180 / n) * deg;
      disc(
        '内圈补光珠 ' + i,
        0.104,
        0.097,
        [(a - 0.295) * Math.cos(aa), h / 2 + 0.084, (a - 0.295) * Math.sin(aa)],
        signal,
        board,
      );
    }
  });
  b.group('port', '接插件');
  for (let j = 0; j < 3; j++)
    disc(
      '航空接插件 ' + j,
      0.24 - j * 0.041,
      0.156,
      [D / 2 + 0.08 + j * 0.133, 0, 0],
      j === 1 ? steel : rubber,
      frame,
      'x',
    );
  b.group('fix', '安装孔位');
  ring(6, (x, z, _, i) =>
    bolt(
      '环座固定 ' + i,
      0.063,
      [(a + 0.153) * x, h / 2 + 0.04, (a + 0.153) * z],
      frame,
    ),
  );
}
function lamp({ b, n, a, h, v, c }: Build) {
  const { disc, box, bolt } = b,
    X = v === 2 ? 1.04 : 0;
  b.group('base', '灯座与配重');
  disc('底座', 2.16, 0.202, [0, 0.102, 0], c);
  disc('配重压边', 2.03, 0.048, [0, 0.22, 0], brass);
  b.group('stem', '灯柱与支撑');
  const stem = disc(
    '灯柱',
    0.142,
    a,
    [v === 1 ? -0.25 : 0, 0.244 + a / 2, 0],
    steel,
  );
  if (v === 1) disc('副灯柱', 0.142, a, [0.25, 0.244 + a / 2, 0], steel);
  const y = a + 0.25;
  const arm = box(
    '灯头悬臂',
    [1.02 + X, 0.151, 0.176],
    [X / 2, y, 0],
    graphite,
    stem,
  );
  b.group('head', '灯头与散热基板');
  const head = disc('灯头', h, 0.219, [X, y - 0.2, 0], c, arm);
  disc('灯罩压边', h + 0.05, 0.063, [X, y - 0.318, 0], brass, head, 'y', 0.94);
  b.group('light', '光学模组');
  ring(10, (x, z, _, i) =>
    disc(
      '光源 ' + i,
      0.183,
      0.072,
      [X + x * h * 0.29, y - 0.32, z * h * 0.29],
      white,
      head,
    ),
  );
  disc('柔光片', h * 0.902, 0.059, [X, y - 0.369, 0], white, head);
  b.group('heat', '散热阵列');
  ring(n, (x, z, t, i) =>
    box(
      '散热筋 ' + i,
      [h * 0.233, 0.113, 0.028],
      [X + x * h * 0.356, y - 0.067, z * h * 0.356],
      steel,
      head,
      [0, -t, 0],
    ),
  );
  b.group('control', '触控与脚垫');
  disc('触控转钮', 0.31, 0.154, [0.46, 0.302, 0.475], signal);
  ring(4, (x, z, _, i) =>
    bolt('灯座固定 ' + i, 0.086, [x * 0.83, 0.258, z * 0.83], b.root),
  );
}

function band({ b, n, a, h, v, c }: Build) {
  const { disc, box } = b;
  b.group('body', '表壳基准');
  const caseId =
    v === 1
      ? box('方表壳', [a, 0.41, a], [0, 0, 0], c)
      : disc('圆表壳', a, 0.41, [0, 0, 0], c);
  b.group('glass', '表盘与表镜');
  if (v === 1)
    box('方形屏幕', [a * 0.91, 0.044, a * 0.91], [0, 0.22, 0], rubber);
  else disc('黑晶表盘', a * 0.91, 0.044, [0, 0.22, 0], rubber);
  ring(12, (x, z, t, i) =>
    box(
      '表盘刻度 ' + i,
      [0.106, 0.019, 0.037],
      [x * a * 0.379, 0.251, z * a * 0.379],
      shine,
      caseId,
      [0, -t, 0],
    ),
  );
  for (const k of [-37, 66])
    box('指针 ' + k, [0.034, 0.019, a * 0.439], [0, 0.273, 0], signal, caseId, [
      0,
      k,
      0,
    ]);
  b.group('ears', '表耳与生耳杆');
  for (const s of sides) {
    disc(
      '生耳杆 ' + s,
      0.086,
      h + 0.25,
      [0, 0, s * a * 0.52],
      steel,
      caseId,
      'x',
    );
    for (const k of sides)
      box(
        '表耳',
        [0.111, 0.22, 0.36],
        [k * (h / 2 + 0.06), 0, s * a * 0.463],
        c,
      );
    if (v === 2)
      box('侧护', [0.166, 0.33, a * 0.54], [(s * a) / 2, 0, 0], graphite);
  }
  b.group('strap', '长短表带');
  const strap = box('长表带', [h, 0.125, 3.3], [0, 0, a * 0.52 + 1.625], c);
  const tail = box('短表带', [h, 0.125, 2.25], [0, 0, -a * 0.52 - 1.1], c);
  b.group('holes', '扣位阵列');
  array(n, (i, t) =>
    disc(
      '扣位衬圈 ' + i,
      0.142,
      0.016,
      [0, 0.068, a * 0.52 + 0.68 + t * 2.31],
      rubber,
      strap,
      'y',
      0.57,
    ),
  );
  b.group('buckle', '表扣与扣针');
  for (const side of sides)
    box(
      '扣框',
      [0.07, 0.096, 0.62],
      [side * (h / 2 + 0.04), 0, -a * 0.52 - 2.37],
      steel,
      tail,
    );
  box('扣梁', [h + 0.16, 0.095, 0.069], [0, 0, -a * 0.52 - 2.67], steel, tail);
  box('扣针', [0.049, 0.048, 0.58], [0, 0.061, -a * 0.52 - 2.36], steel, tail);
  disc('表冠', 0.18, 0.22, [a / 2, 0, 0], brass, caseId, 'x');
}
function optics({ b, n, a, h, v, c }: Build) {
  const { disc, box, beam } = b;
  b.group('bridge', '鼻梁定位');
  box('中梁', [a - h + 0.14, 0.126, 0.102], [0, 0.189, 0], steel);
  if (v === 1) box('上梁', [a, 0.087, 0.084], [0, h * 0.485, 0], brass);
  b.group('rim', '镜圈与镜片');
  const frames = sides.map((s) => {
    const f = disc(
      '镜圈 ' + s,
      h + 0.14,
      0.139,
      [(s * a) / 2, 0, 0],
      c,
      b.root,
      'z',
      h / (h + 0.14),
    );
    disc('镜片 ' + s, h, 0.043, [(s * a) / 2, 0, 0], glass, f, 'z');
    return f;
  });
  b.group('pad', '鼻托');
  sides.forEach((s, i) => {
    const p = beam(
      '鼻托臂',
      [(s * (a - h)) / 2, 0, 0],
      [s * 0.19, -0.33, -0.16],
      0.042,
      steel,
      frames[i],
    );
    b.add(
      'sphere',
      '硅胶鼻垫',
      [0.15, 0.38, 0.168],
      [s * 0.19, -0.396, -0.19],
      white,
      p,
      [0, 0, s * 15],
    );
  });
  b.group('joint', '镜腿铰链');
  const l = (a + h) / 2 + 0.114;
  for (const s of sides) {
    const joint = disc('铰轴 ' + s, 0.085, 0.41, [s * l, 0.04, -0.123], steel);
    array(n, (i) =>
      disc(
        '铰链节 ' + i,
        0.162,
        0.36 / n,
        [s * l, 0.04 - 0.18 + ((i + 0.5) * 0.36) / n, -0.123],
        i % 2 ? graphite : brass,
        joint,
      ),
    );
  }
  b.group('arm', '左右镜腿');
  sides.forEach((s, i) => {
    const arm = box(
      '镜腿 ' + s,
      [0.132, 0.18, 4.1],
      [s * l, 0.039, -2.16],
      c,
      frames[i],
    );
    beam(
      '耳钩',
      [s * l, 0.04, -4.146],
      [s * (l - 0.146), -0.545, -5.29],
      0.174,
      rubber,
      arm,
    );
    if (v === 2)
      box(
        '防风侧护',
        [0.081, 0.822, 1.023],
        [s * l, -0.097, -0.765],
        graphite,
        arm,
      );
  });
  b.group('stud', '镜角铆钉');
  for (const s of sides)
    for (const k of [-1, 0, 1])
      disc(
        '镜角铆钉 ' + k,
        0.054,
        0.041,
        [s * (l - 0.113), k * 0.122, 0.07],
        shine,
        frames[s === 1 ? 1 : 0],
        'z',
      );
}

function jar({ b, n, a, h, v, c }: Build) {
  const { disc, box } = b;
  b.group('base', '罐底基准');
  disc('厚底', a, v === 2 ? 0.26 : 0.142, [0, v === 2 ? 0.13 : 0.071, 0], c);
  disc('防滑圈', a * 0.92, 0.034, [0, 0.018, 0], rubber, b.root, 'y', 0.926);
  b.group('wall', '罐壁与内胆');
  const wall = disc('罐身', a, h, [0, 0.104 + h / 2, 0], c, b.root, 'y', 0.928);
  if (v === 1)
    disc(
      '内胆',
      a * 0.911,
      h - 0.152,
      [0, 0.165 + h / 2, 0],
      white,
      wall,
      'y',
      0.941,
    );
  b.group('neck', '罐口与旋纹');
  const neck = disc(
    '罐口',
    a * 0.9,
    0.256,
    [0, h + 0.142, 0],
    steel,
    wall,
    'y',
    0.92,
  );
  for (const y of [0.126, 0.197, 0.253])
    disc('止口纹', a * 0.92, 0.033, [0, h + y, 0], shine, neck, 'y', 0.926);
  b.group('seal', '密封与止口');
  disc('密封垫', a * 0.94, 0.052, [0, h + 0.27, 0], white, neck, 'y', 0.89);
  disc(
    '金属分界',
    a + 0.018,
    0.048,
    [0, h + 0.131, 0],
    brass,
    wall,
    'y',
    0.924,
  );
  b.group('lid', '旋盖');
  const lid = disc('盖身', a + 0.026, 0.349, [0, h + 0.34, 0], graphite, neck);
  disc('顶面嵌件', a * 0.92, 0.05, [0, h + 0.526, 0], v === 2 ? brass : c, lid);
  b.group('ribs', '防滑筋阵列');
  ring(n, (x, z, t, i) =>
    box(
      '防滑筋 ' + i,
      [0.055, 0.275, 0.031],
      [x * (a / 2 + 0.012), h + 0.337, z * (a / 2 + 0.012)],
      v === 1 ? brass : steel,
      lid,
      [0, -t, 0],
    ),
  );
}
function tray({ b, n, a, h, v, c }: Build) {
  const { box, disc } = b,
    p = a + 0.18,
    L = n * p + 0.23,
    W = p * 2 + 0.23;
  b.group('base', '周转箱底板');
  box('底板', [L, 0.162, W], [0, 0.082, 0], c);
  b.group('wall', '箱体与提手');
  for (const s of sides) {
    const side = box(
      '长边框',
      [L, h * 0.53, 0.087],
      [0, 0.16 + h * 0.265, s * (W / 2 - 0.042)],
      c,
    );
    box(
      '侧面卷边',
      [L + 0.05, 0.08, 0.14],
      [0, 0.16 + h * 0.53, s * (W / 2 - 0.04)],
      steel,
      side,
    );
    const end = box(
      '端板',
      [0.086, h * 0.53, W],
      [s * (L / 2 - 0.043), 0.16 + h * 0.265, 0],
      c,
    );
    box(
      '提手',
      [0.136, 0.084, W * 0.42],
      [(s * L) / 2, h * 0.53 + 0.175, 0],
      graphite,
      end,
    );
  }
  b.group('spacing', '分隔内托');
  box('纵向隔板', [L - 0.175, h * 0.5, 0.048], [0, 0.16 + h * 0.25, 0], white);
  array(n - 1, (i) =>
    box(
      '横隔板 ' + i,
      [0.04, h * 0.53, W - 0.16],
      [(i + 1 - n / 2) * p, 0.16 + h * 0.265, 0],
      white,
    ),
  );
  b.group('bottles', '双排瓶组');
  const bottles: { id: string; x: number; z: number }[] = [];
  array(n, (i) => {
    for (const s of sides) {
      const x = (i - (n - 1) / 2) * p,
        z = (s * p) / 2;
      const id = disc(
        '瓶体 ' + (i + 1) + ' / ' + s,
        a,
        h,
        [x, 0.16 + h / 2, z],
        glass,
      );
      disc('瓶肩', a * 0.75, 0.14, [x, h + 0.202, z], glass, id);
      disc('瓶颈', a * 0.48, 0.2, [x, h + 0.35, z], glass, id);
      if (v === 1)
        disc(
          '缓冲套环',
          a + 0.141,
          0.37,
          [x, 0.39, z],
          white,
          id,
          'y',
          a / (a + 0.141),
        );
      bottles.push({ id, x, z });
    }
  });
  b.group('caps', '防拆瓶盖');
  bottles.forEach(({ x, z, id }) => {
    disc('瓶盖', a * 0.53, 0.143, [x, h + 0.472, z], white, id);
    disc('防拆环', a * 0.53, 0.044, [x, h + 0.367, z], signal, id);
  });
  b.group('feet', '堆码与防撞');
  for (const s of sides)
    for (const k of sides)
      box(
        '护角',
        [0.108, v === 2 ? h + 0.68 : h * 0.62, 0.116],
        [
          s * (L / 2 - 0.033),
          v === 2 ? h / 2 + 0.34 : h * 0.31,
          k * (W / 2 - 0.034),
        ],
        graphite,
      );
}
function sculpt({ b, n, a, h, v, c }: Build) {
  const { disc, box, bolt } = b;
  b.group('base', '展台基座');
  disc('台基', 2.74, 0.216, [0, 0.108, 0], graphite);
  disc('拉丝压边', 2.77, 0.055, [0, 0.189, 0], brass);
  b.group('axis', '中心骨架');
  const stem = disc('主轴', 0.24, a - 0.32, [0, a / 2 + 0.028, 0], steel);
  b.group('collars', '分层定位');
  const joints: string[] = [];
  array(n, (i, t) =>
    joints.push(
      disc(
        '定位环 ' + i,
        0.436,
        0.075,
        [0, 0.345 + t * (a - 0.644), 0],
        graphite,
        stem,
      ),
    ),
  );
  b.group('sails', '螺旋造型');
  array(n, (i, t) => {
    const y = 0.345 + t * (a - 0.644),
      ang = i * h,
      L = v === 2 ? 1.27 + 0.75 * (1 + Math.cos(t * Math.PI * 4)) : 2.28;
    const blade = box(
      '悬片 ' + i,
      [L, 0.067, 0.261],
      [0.224 * Math.cos(ang * deg), y, 0.224 * Math.sin(ang * deg)],
      i % 3 === 1 ? brass : c,
      joints[i],
      [0, -ang, 0],
    );
    if (v === 1)
      box(
        '交错悬片 ' + i,
        [L * 0.84, 0.063, 0.211],
        [0, y + 0.044, 0],
        shine,
        blade,
        [0, 90 - ang, 0],
      );
    disc(
      '平衡锤 ' + i,
      0.174,
      0.136,
      [
        (L * 0.5 + 0.18) * Math.cos(ang * deg),
        y,
        (L * 0.5 + 0.18) * Math.sin(ang * deg),
      ],
      shine,
      blade,
    );
  });
  b.group('cap', '顶端收口');
  disc('锁止帽', 0.345, 0.161, [0, a - 0.132, 0], brass, stem);
  b.add('sphere', '端珠', [0.28, 0.28, 0.28], [0, a - 0.019, 0], c, stem);
  b.group('pins', '地脚定位');
  ring(6, (x, z, _, i) =>
    bolt('锚点 ' + i, 0.103, [x * 1.103, 0.226, z * 1.103], b.root),
  );
}
function kinetic({ b, n, a, h, v, c }: Build) {
  const { disc, box, bolt } = b,
    Y = a + 0.858;
  b.group('base', '安装基础');
  disc('底盘', 1.9, 0.17, [0, 0.085, 0], graphite);
  b.group('mast', '支撑立柱');
  const stem = disc('立柱', 0.257, Y, [0, Y / 2, -0.31], steel);
  disc('套筒', 0.445, 0.39, [0, 0.337, -0.31], c, stem);
  b.group('hub', '转轴与轴承');
  const hub = disc('横轴', 0.268, 0.96, [0, Y, 0], steel, stem, 'z');
  disc('轮毂', 0.61, 0.32, [0, Y, 0.1], brass, hub, 'z');
  b.group('blades', '叶片阵列');
  ring(n, (x, y, t, i) => {
    const vane = box(
      '放射叶片 ' + i,
      [a - 0.222, 0.178, 0.055],
      [(x * (a + 0.19)) / 2, Y + (y * (a + 0.19)) / 2, 0.125],
      i % 2 ? c : shine,
      hub,
      [0, 0, t],
    );
    box(
      '翼端 ' + i,
      [0.283, 0.241, 0.058],
      [x * (a - 0.138), Y + y * (a - 0.138), 0.152],
      c,
      vane,
      [0, h, t],
    );
    if (v === 1)
      box(
        '反向翼 ' + i,
        [a - 0.29, 0.105, 0.055],
        [(x * (a + 0.23)) / 2, Y + (y * (a + 0.23)) / 2, -0.125],
        steel,
        hub,
        [0, 0, t + 180 / n],
      );
  });
  b.group('cap', '压盖与悬索');
  disc('压盖', 0.444, 0.111, [0, Y, 0.301], c, hub, 'z');
  if (v === 2)
    disc(
      '外周定形圈',
      2 * a + 0.062,
      0.066,
      [0, Y, 0.12],
      brass,
      hub,
      'z',
      0.968,
    );
  b.group('anchors', '紧固与防松');
  ring(7, (x, z, _, i) =>
    bolt('台脚 ' + i, 0.097, [x * 0.714, 0.189, z * 0.714], b.root),
  );
}
function fixture({ b, n, a, h, v, c }: Build) {
  const { box, disc, bolt } = b,
    L = n * a + 0.46;
  b.group('base', '基准底板');
  box('安装板', [L, 0.243, h], [0, 0.1215, 0], graphite);
  b.group('rail', '直线导轨');
  for (const s of sides)
    box(
      '导轨 ' + s,
      [L - 0.18, 0.105, 0.165],
      [0, 0.285, s * h * 0.303],
      steel,
    );
  b.group('slide', '滑座阵列');
  const carriages: string[] = [];
  array(n, (i) =>
    carriages.push(
      box(
        '工位滑座 ' + (i + 1),
        [0.852, 0.156, h * 0.772],
        [(i - (n - 1) / 2) * a, 0.412, 0],
        c,
      ),
    ),
  );
  b.group('jaw', '夹持与定位');
  carriages.forEach((p, i) => {
    const x = (i - (n - 1) / 2) * a;
    for (const s of sides) {
      const jaw = box(
        '夹爪 ' + i + ' / ' + s,
        [0.72, 0.45, 0.182],
        [x, 0.71, s * h * 0.25],
        steel,
        p,
      );
      box(
        '软垫',
        [0.589, 0.24, 0.052],
        [x, 0.796, s * (h * 0.25 - 0.109)],
        rubber,
        jaw,
      );
      if (v === 1)
        disc('双定位销', 0.12, 0.28, [x + s * 0.221, 0.628, 0], brass, p);
    }
  });
  b.group('drive', '压紧丝杆');
  carriages.forEach((p, i) => {
    const x = (i - (n - 1) / 2) * a;
    const rod = disc(
      '丝杆 ' + i,
      0.115,
      0.45,
      [x, 0.68, h * 0.25 + 0.199],
      shine,
      p,
      'z',
    );
    disc(
      '手轮 ' + i,
      0.307,
      0.074,
      [x, 0.68, h * 0.25 + 0.446],
      signal,
      rod,
      'z',
    );
  });
  b.group('fix', '止挡紧固');
  for (const s of sides)
    for (const k of sides) {
      bolt(
        '限位栓',
        0.137,
        [s * (L / 2 - 0.141), 0.268, k * (h / 2 - 0.15)],
        b.root,
      );
      if (v === 2)
        box(
          '轨道止挡',
          [0.126, 0.235, 0.277],
          [s * (L / 2 - 0.116), 0.403, k * h * 0.303],
          signal,
        );
    }
}
function stand({ b, n, a, h, v, c }: Build) {
  const { box, beam, disc, bolt } = b;
  b.group('base', '定位底座');
  disc('底座', h, 0.23, [0, 0.116, 0], c);
  disc('定位台阶', h * 0.65, 0.126, [0, 0.287, 0], steel);
  b.group('column', '支撑立柱');
  const poles = v === 1 ? [-0.34, 0.34] : [0];
  const columns = poles.map((x) =>
    disc('立柱 ' + x, 0.265, a - 0.22, [x, a / 2 + 0.108, 0], steel),
  );
  b.group('brace', '支撑加劲');
  columns.forEach((p, i) => {
    disc('轴套', 0.437, 0.427, [poles[i], 0.524, 0], graphite, p);
    for (const s of sides)
      beam(
        '支撑斜肋',
        [poles[i], v === 2 ? a * 0.73 : 0.83, 0],
        [poles[i], 0.267, s * h * 0.37],
        v === 2 ? 0.148 : 0.073,
        c,
        p,
      );
  });
  b.group('tray', '托盘与边挡');
  const tray = box(
    '安装托盘',
    [h, 0.148, 1.27],
    [0, a + 0.064, 0],
    c,
    columns[0],
  );
  for (const s of sides)
    box('挡边', [h, 0.091, 0.054], [0, a + 0.176, s * 0.605], graphite, tray);
  b.group('datum', '高度标记');
  array(7, (i, t) =>
    box(
      '高度刻线 ' + i,
      [0.116, 0.026, 0.022],
      [poles[0], 0.936 + t * (a - 1.08), 0.131],
      i === 6 ? signal : graphite,
      columns[0],
    ),
  );
  b.group('ports', '底座孔阵');
  ring(n, (x, z, _, i) =>
    bolt('安装孔 ' + i, 0.123, [x * h * 0.423, 0.245, z * h * 0.423], b.root),
  );
}
