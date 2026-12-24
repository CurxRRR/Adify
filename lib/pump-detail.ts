import { CatmullRomCurve3, Euler, Quaternion, Vector3 } from 'three';
import type { Part, PrimitiveKind, Surface, Vec3 } from './primitive-model.ts';
// Eight shaft, shroud and seal solids, two rib sets and two vane arrays.
export const hydraulicCount = 8 + 2 * 7 + 7 * 7 + 11 * 5;

type Author = {
  group: (id: string, name: string) => void;
  solid: (
    kind: PrimitiveKind,
    label: string,
    size: Vec3,
    position: Vec3,
    color: string,
    parent: string,
    rot?: Vec3,
    formulas?: Part['formulas'],
  ) => string;
  parts: Part[];
  y: number;
};
const polished = '#c6cdd0',
  steel = '#91a2ae',
  iron = '#394c5b',
  dark = '#202932',
  black = '#131b21',
  blue = '#24617a',
  rim = '#327991',
  teal = '#24969a',
  deep = '#105862',
  brass = '#ce984a',
  copper = '#bc6036',
  amber = '#ffad3e',
  orange = '#ed8424',
  red = '#ad3922';
const finishes = new Map<string, Surface['finish']>([
  ...['#aebfc5', '#d6dfe0', '#829aa5', polished, steel].map(
    (c): [string, Surface['finish']] => [c, 'polished'],
  ),
  [brass, 'brass'],
  [copper, 'brass'],
  ['#ba8941', 'brass'],
  [iron, 'oxide'],
  [dark, 'oxide'],
  [black, 'rubber'],
  ['#182932', 'rubber'],
  [red, 'enamel'],
  [orange, 'enamel'],
  [amber, 'enamel'],
  ['#f5f3e7', 'enamel'],
  ['#bf3a22', 'enamel'],
  ['#147c82', 'enamel'],
  [teal, 'enamel'],
  [deep, 'enamel'],
]);
const covers = new Set([
  'ends',
  'stages',
  'ties',
  'suction',
  'discharge',
  'motor',
  'fan',
  'terminal',
  'guard',
  'meter',
  'ports',
  'locks',
  'glands',
  'wiring',
  'cowl',
  'aux',
  'motor-caps',
  'bearing-caps',
  'guard-trim',
]);
export function pumpSurface(
  group: string,
  label: string,
  c: string,
  kind: PrimitiveKind,
  size: Vec3,
): Surface {
  const surface: Surface = { finish: finishes.get(c) ?? 'cast' };
  if (covers.has(group)) surface.cover = true;
  if (kind === 'box') surface.bevel = Math.min(0.032, Math.min(...size) * 0.24);
  if (kind !== 'cylinder') return surface;
  if (/螺母|螺帽|锁母|螺栓|螺钉|六角|接头|活接|压紧套/.test(label))
    surface.hex = true;
  if (/垫圈|平垫|碟垫/.test(label)) surface.bore = 0.55;
  if (/接管|法兰$|根部圆台|管颈箍|突面$|内孔衬圈|流道唇口/.test(label)) {
    const allowance = label.endsWith('法兰')
      ? 0.66
      : label.endsWith('根部圆台')
        ? 0.18
        : label.endsWith('管颈箍')
          ? 0.135
          : label.endsWith('突面')
            ? 0.085
            : label.endsWith('内孔衬圈')
              ? -0.125
              : label.endsWith('流道唇口')
                ? -0.19
                : 0;
    surface.bore = (size[0] - allowance - 0.233) / size[0];
  }
  if (/(端压板|端止口|轴封压盖|轴承盖|油封)$/.test(label))
    surface.bore = 0.36 / size[0];
  if (/轴承筒/.test(label)) surface.bore = 0.84;
  if (/中段泵壳|环形加强筋|承口|插口|密封分界/.test(label))
    surface.bore = 1.72 / size[0];
  if (/段铸壳/.test(label)) surface.bore = 0.62;
  if (/定子外壳|风扇防护筒|风罩收边/.test(label)) surface.bore = 0.88;
  if (/风罩端面|进风暗腔/.test(label)) surface.bore = 0.96;
  if (/联轴器圆弧罩|护罩加强圈/.test(label)) {
    surface.bore = 0.93;
    surface.half = true;
  }
  if (/半联轴套|连接盘|弹性缓冲环/.test(label)) surface.bore = 0.365 / size[0];
  return surface;
}

const r = Math.PI / 180,
  right: Vec3 = [0, 0, -90],
  front: Vec3 = [90, 0, 0],
  up: Vec3 = [0, 0, 0];
const tag = (n: number) => String(n + 1).padStart(2, '0');
const direction = (a: Vector3, b: Vector3) => {
  const q = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    b.clone().sub(a).normalize(),
  );
  const e = new Euler().setFromQuaternion(q);
  return [e.x / r, e.y / r, e.z / r] as Vec3;
};
function around(
  count: number,
  offset: number,
  add: (index: string, a: number, c: number, s: number) => void,
) {
  for (let i = 0; i < count; i++) {
    const angle = offset + (360 * i) / count;
    add(tag(i), angle, Math.cos(angle * r), Math.sin(angle * r));
  }
}

// Detailing is authored in the same world frame as the M4 castings. The author
// converts every item to its actual parent's local frame before snapshotting.
export function detailKit({ group, solid, parts, y }: Author) {
  const find = (name: string) => parts.find((p) => p.name === name)!.id;
  const last = () => parts[parts.length - 1].surface!;
  function cylinder(
    name: string,
    d: number,
    length: number,
    pos: Vec3,
    c: string,
    parent: string,
    rot: Vec3 = right,
    bore = 0,
    formulas?: Part['formulas'],
  ) {
    const id = solid('cylinder', name, [d, length, d], pos, c, parent, rot, {
      d: 'baseW',
      ...formulas,
    });
    if (bore) last().bore = bore / d;
    return id;
  }
  const axis = (
    name: string,
    x: number,
    d: number,
    len: number,
    c: string,
    parent: string,
    bore = 0,
    f?: Part['formulas'],
  ) => cylinder(name, d, len, [x, y, 0], c, parent, right, bore, f);
  const box = (
    n: string,
    size: Vec3,
    pos: Vec3,
    c: string,
    parent: string,
    rot: Vec3 = up,
    f?: Part['formulas'],
  ) => solid('box', n, size, pos, c, parent, rot, f);
  const ball = (name: string, d: number, p: Vec3, c: string, parent: string) =>
    solid('sphere', name, [d, d, d], p, c, parent);
  function pipe(
    name: string,
    points: Vec3[],
    d: number,
    color: string,
    parent: string,
    steps: number,
  ) {
    const path = new CatmullRomCurve3(
      points.map((p) => new Vector3(...p)),
    ).getSpacedPoints(steps);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      cylinder(
        name + ' · 管段 ' + tag(i - 1),
        d,
        a.distanceTo(b),
        a.clone().lerp(b, 0.5).toArray(),
        color,
        parent,
        direction(a, b),
      );
      last().sweep = name;
    }
  }
  function fasteners(
    prefix: string,
    count: number,
    x: number,
    radius: number,
    parent: string,
    sign: number,
    d: number,
    offset = 0,
  ) {
    around(count, offset, (i, _, c, s) => {
      const yz: [number, number] = [y + c * radius, s * radius];
      const washer = cylinder(
        prefix + '垫圈 ' + i,
        d * 1.48,
        0.024,
        [x + sign * 0.012, ...yz],
        iron,
        parent,
      );
      const screw = cylinder(
        prefix + '六角螺钉 ' + i,
        d,
        0.061,
        [x + sign * 0.054, ...yz],
        polished,
        washer,
      );
      cylinder(
        prefix + '内六角窝 ' + i,
        d * 0.48,
        0.005,
        [x + sign * 0.085, ...yz],
        dark,
        screw,
      );
    });
  }
  function base() {
    group('anchors', '锚固与调平组件');
    for (const sign of [-1, 1])
      for (const x of [-6.28, 0, 6.28]) {
        const id = String(x) + (sign > 0 ? '前' : '后'),
          parent = find('地脚螺帽 ' + id);
        const stud = cylinder(
          '地脚锚栓 ' + id,
          0.094,
          0.251,
          [x, 0.158, sign * 1.94],
          steel,
          parent,
          up,
        );
        cylinder(
          '地脚碟垫 ' + id,
          0.25,
          0.027,
          [x, 0.118, sign * 1.94],
          steel,
          parent,
          up,
        );
        for (let i = 0; i < 3; i++)
          cylinder(
            '锚栓丝扣 ' + id + ' · ' + tag(i),
            0.105,
            0.009,
            [x, 0.238 + 0.017 * i, sign * 1.94],
            polished,
            stud,
            up,
            0.084,
          );
      }
  }
  function bearings(inlet: string, outlet: string) {
    for (const [sign, x, side, base] of [
      [-1, -5.14, '低压', inlet],
      [1, -1.96, '高压', outlet],
    ] as const) {
      group('bearing-' + (sign < 0 ? 'in' : 'out'), side + '端滚动轴承与机封');
      const center = x + sign * 0.934;
      const stub = axis(
        side + '轴颈',
        x + sign * 0.47,
        0.269,
        1.8,
        steel,
        base,
      );
      const inner = axis(
        side + '轴承内圈',
        center,
        0.46,
        0.294,
        polished,
        stub,
        0.274,
      );
      axis(side + '轴承外圈', center, 0.826, 0.31, steel, inner, 0.704);
      last().cover = true;
      for (const row of [-1, 1]) {
        const at = center + row * 0.073,
          suffix = row === 1 ? '右列' : '左列';
        const cage = axis(
          side + suffix + '保持架',
          at + row * 0.051,
          0.653,
          0.022,
          brass,
          inner,
          0.519,
        );
        around(12, 15 * row, (i, _, c, s) =>
          ball(
            side + suffix + '钢球 ' + i,
            0.12,
            [at, y + c * 0.291, s * 0.291],
            polished,
            cage,
          ),
        );
      }
      const sleeve = axis(
        side + '机械密封轴套',
        x + sign * 0.401,
        0.377,
        0.54,
        steel,
        stub,
        0.271,
      );
      for (const [j, dx] of [0.186, 0.253, 0.317, 0.386].entries())
        axis(
          side + ['机封静环', '密封配合面', '机封动环', '弹簧座'][j],
          x + sign * dx,
          0.682,
          0.062,
          [iron, polished, black, steel][j],
          sleeve,
          0.379,
        );
      around(10, 18, (i, _, c, s) => {
        const stem = cylinder(
          side + '密封导柱 ' + i,
          0.048,
          0.197,
          [x + sign * 0.507, y + 0.266 * c, 0.266 * s],
          iron,
          sleeve,
        );
        for (let k = 0; k < 5; k++)
          cylinder(
            side + '补偿簧 ' + i + ' · ' + tag(k),
            0.098,
            0.02,
            [x + sign * (0.431 + 0.037 * k), y + 0.266 * c, 0.266 * s],
            steel,
            stem,
            right,
            0.051,
          );
      });
    }
    group('bearing-caps', '端盖筋板与检修紧固件');
    for (const [sign, x, side] of [
      [-1, -5.14, '低压'],
      [1, -1.96, '高压'],
    ] as const) {
      const face = find(side + '端压板'),
        bearing = find(side + '轴承盖');
      fasteners(
        side + '轴承盖',
        8,
        x + sign * 1.243,
        0.451,
        bearing,
        sign,
        0.092,
        22.5,
      );
      fasteners(
        side + '压盖',
        10,
        x + sign * 0.736,
        0.613,
        find(side + '轴封压盖'),
        sign,
        0.084,
      );
      around(12, 15, (i, a, c, s) =>
        box(
          side + '铸壳径肋 ' + i,
          [0.084, 0.356, 0.067],
          [x + sign * 0.546, y + 0.882 * c, 0.882 * s],
          blue,
          face,
          [a, 0, 0],
        ),
      );
      axis(
        side + '压板车削亮边',
        x + sign * 0.506,
        2.472,
        0.016,
        steel,
        face,
        2.404,
        { w: 'parentW+.002', d: 'parentW+.002' },
      );
      const cap = find(side + '注油嘴');
      cylinder(
        side + '注油嘴六角座',
        0.214,
        0.091,
        [x + sign * 0.94, y + 0.562, 0],
        brass,
        cap,
        up,
      );
      cylinder(
        side + '防尘帽',
        0.184,
        0.068,
        [x + sign * 0.94, y + 0.634, 0],
        red,
        cap,
        up,
      );
      cylinder(
        side + '油窗压环',
        0.224,
        0.03,
        [x + sign * 0.94, y, 0.551],
        polished,
        find(side + '油位镜框'),
        front,
        0.16,
      );
      box(
        side + '油位标线',
        [0.152, 0.012, 0.009],
        [x + sign * 0.94, y, 0.557],
        red,
        find(side + '油位镜'),
      );
    }
  }
  // The meridional channel and blade paths sit entirely inside one minimum
  // pitch. Each arc is a run of editable, tangentially aligned blade sections.
  function stage(parent: string, index: number, x: number) {
    const t = '第' + index + '级';
    group('hydraulic-' + index, t + ' · 叶轮与导叶');
    const shaft = axis(t + '泵轴段', x, 0.269, 0.58, steel, parent, 0, {
      h: 'parentH',
    });
    const hub = axis(
      t + '叶轮轮毂',
      x - 0.066,
      0.435,
      0.315,
      brass,
      shaft,
      0.271,
    );
    axis(t + '轴套止口', x + 0.176, 0.36, 0.084, polished, shaft, 0.271);
    axis(t + '口环', x - 0.19, 0.676, 0.06, steel, hub, 0.553);
    axis(t + '叶轮前盖板', x - 0.143, 1.335, 0.035, brass, hub, 0.55);
    last().cover = true;
    axis(t + '叶轮后盖板', x + 0.054, 1.335, 0.04, copper, hub, 0.437);
    last().cover = true;
    const diffuser = axis(
      t + '导叶基环',
      x + 0.161,
      1.667,
      0.03,
      steel,
      shaft,
      1.384,
    );
    axis(t + '级间密封圈', x + 0.198, 1.714, 0.024, dark, diffuser, 1.59);
    const blades = (guide: boolean) => {
      const count = guide ? 11 : 7,
        subdivisions = guide ? 5 : 7;
      around(count, guide ? 12 : 0, (i, a) => {
        const point = (f: number) => {
          const r = guide ? 0.713 + 0.11 * f : 0.221 + 0.426 * f;
          const theta =
            ((a + (guide ? 1 : -1) * (guide ? 20 : 43) * Math.pow(f, 1.35)) *
              Math.PI) /
            180;
          return new Vector3(
            x + (guide ? 0.011 : -0.045),
            y + r * Math.cos(theta),
            r * Math.sin(theta),
          );
        };
        let anchor = guide ? diffuser : hub;
        for (let j = 0; j < subdivisions; j++) {
          const start = point(j / subdivisions),
            end = point((j + 1) / subdivisions),
            v = end.clone().sub(start);
          const name =
            t + (guide ? '扩压导叶 ' : '后弯叶片 ') + i + ' · ' + tag(j);
          anchor = box(
            name,
            [guide ? 0.264 : 0.16, v.length() + 0.003, guide ? 0.029 : 0.037],
            start.lerp(end, 0.5).toArray(),
            guide ? steel : brass,
            anchor,
            [Math.atan2(v.z, v.y) / r, 0, 0],
          );
        }
      });
    };
    blades(false);
    blades(true);
    for (const sign of [-1, 1]) {
      const rib = axis(
        t + (sign < 0 ? '前' : '后') + '加强筋亮边',
        x + sign * 0.042,
        2.026,
        0.012,
        steel,
        parent,
        1.96,
        { w: 'parentW+.076', d: 'parentW+.076' },
      );
      last().cover = true;
      around(6, 15, (i, a, c, s) => {
        box(
          t + '加强筋肋板 ' + sign + ' · ' + i,
          [0.135, 0.088, 0.12],
          [x + sign * 0.102, y + 0.988 * c, 0.988 * s],
          rim,
          rib,
          [a, 0, 0],
        );
        last().cover = true;
      });
    }
  }
  function ties() {
    group('locks', '拉杆锁紧与螺纹端');
    [44, 136, 180, 224, 270, 316].forEach((angle, n) => {
      for (const sign of [-1, 1]) {
        const name = (sign < 0 ? '左' : '右') + tag(n),
          parent = find('锁紧螺帽 ' + name);
        const p: [number, number] = [
          y + 1.13 * Math.cos(angle * r),
          1.13 * Math.sin(angle * r),
        ];
        for (let j = 0; j < 3; j++)
          cylinder(
            '拉杆端牙 ' + name + ' · ' + tag(j),
            0.098,
            0.009,
            [-3.55 + sign * (2.26 + j * 0.015), ...p],
            steel,
            parent,
            right,
            0.082,
          );
      }
    });
  }
  function ports(suction: string, discharge: string) {
    group('ports', '法兰配合面与接管铸肋');
    for (const incoming of [true, false]) {
      const x = incoming ? -5.14 : -1.96,
        name = incoming ? '吸入' : '压出',
        parent = incoming ? suction : discharge;
      const d = incoming ? 0.94 : 0.76,
        len = incoming ? 1.97 : 2.04,
        rot = incoming ? front : up;
      const point = (l: number, u = 0, v = 0): Vec3 =>
        incoming ? [x + u, y + v, l] : [x + u, y + l, v];
      const flange = find(name + '法兰'),
        land = find(name + '突面');
      for (const sign of [-1, 1]) {
        cylinder(
          name + '法兰车削边 ' + sign,
          d + 0.663,
          0.019,
          point(len - 0.0975 + sign * 0.079),
          steel,
          flange,
          rot,
          d + 0.6,
          { w: 'parentW+.003', d: 'parentW+.003' },
        );
        last().bevel = 0.004;
        cylinder(
          name + '密封面槽 ' + sign,
          d + 0.016 + sign * 0.04,
          0.005,
          point(len + 0.05),
          iron,
          land,
          rot,
          d + sign * 0.04,
          {
            w: 'parentW-' + (0.069 - sign * 0.04),
            d: 'parentW-' + (0.069 - sign * 0.04),
          },
        );
      }
      around(8, 0, (i, a, c, s) => {
        const p = point(1.53, (d * 0.5 + 0.068) * c, (d * 0.5 + 0.068) * s);
        box(
          name + '接管铸肋 ' + i,
          incoming ? [0.17, 0.067, 0.5] : [0.17, 0.56, 0.067],
          p,
          blue,
          parent,
          incoming ? [0, 0, a] : [0, -a, 0],
        );
      });
    }
  }
  function coupling(parent: string) {
    group('coupler-core', '联轴器键与弹性销套');
    for (const sign of [-1, 1]) {
      const t = sign < 0 ? '从动' : '主动',
        disc = find(t + '连接盘');
      box(
        t + '平键',
        [0.38, 0.083, 0.112],
        [0.44 + sign * 0.446, y + 0.177, 0],
        iron,
        parent,
      );
      axis(
        t + '锁紧环',
        0.44 + sign * 0.624,
        0.642,
        0.049,
        polished,
        parent,
        0.583,
      );
      around(6, 30, (i, _, c, s) => {
        const yz: [number, number] = [y + 0.404 * c, 0.404 * s];
        const b = cylinder(
          t + '弹性套 ' + i,
          0.152,
          0.087,
          [0.44 + sign * 0.283, ...yz],
          black,
          disc,
          right,
          0.085,
        );
        cylinder(
          t + '联轴六角螺母 ' + i,
          0.119,
          0.052,
          [0.44 + sign * 0.351, ...yz],
          polished,
          b,
        );
      });
    }
  }
  function motor(parent: string) {
    group('motor-caps', '电机端盖、径肋与贯穿螺栓');
    for (const sign of [-1, 1]) {
      const t = sign > 0 ? '风扇端' : '驱动端',
        cap = find(t + '端盖');
      fasteners(
        t + '端盖',
        12,
        3.65 + sign * 1.832,
        1.081,
        cap,
        sign,
        0.118,
        15,
      );
      around(12, 0, (i, a, c, s) =>
        box(
          t + '端盖筋 ' + i,
          [0.085, 0.39, 0.06],
          [3.65 + sign * 1.853, y + 0.919 * c, 0.919 * s],
          teal,
          cap,
          [a, 0, 0],
        ),
      );
      axis(t + '端面刃带', 3.65 + sign * 1.665, 2.633, 0.014, steel, cap, 2.54);
    }
    group('armature', '转子铁芯与鼠笼导条');
    const shaft = axis('电机主轴', 3.65, 0.332, 4.36, polished, parent, 0, {
      h: 'parentH+1.11',
    });
    const rotor = axis('鼠笼转子铁芯', 3.65, 1.18, 2.81, iron, shaft, 0.334, {
      h: 'parentH-1.55',
    });
    around(28, 0, (i, a, c, s) =>
      box(
        '转子导条 ' + i,
        [2.91, 0.069, 0.078],
        [3.65, y + 0.579 * c, 0.579 * s],
        copper,
        rotor,
        [a, 0, 0],
        { w: 'parentH+.1' },
      ),
    );
    for (const sign of [-1, 1])
      axis(
        (sign < 0 ? '驱动端' : '风扇端') + '短路环',
        3.65 + sign * 1.46,
        1.25,
        0.081,
        copper,
        find((sign < 0 ? '驱动端' : '风扇端') + '止口'),
        1.04,
      );
    group('stator', '定子槽楔与端部绕组');
    const stator = axis(
      '定子叠片铁芯',
      3.65,
      2.053,
      2.68,
      steel,
      parent,
      1.85,
      { h: 'parentH-.57' },
    );
    last().cover = true;
    around(24, 7.5, (i, a, c, s) => {
      const wedge = box(
        '定子槽楔 ' + i,
        [2.65, 0.135, 0.076],
        [3.65, y + 0.902 * c, 0.902 * s],
        iron,
        stator,
        [a, 0, 0],
        { w: 'parentH-.03' },
      );
      for (const side of [-1, 1]) {
        const angle = (a + side * 4) * r;
        cylinder(
          '定子铜排 ' + i + ' · ' + side,
          0.08,
          2.78,
          [3.65, y + 0.826 * Math.cos(angle), 0.826 * Math.sin(angle)],
          copper,
          wedge,
          right,
          0,
          { h: 'parentW+.13' },
        );
      }
      for (const sign of [-1, 1]) {
        const t = sign < 0 ? '驱动端' : '风扇端',
          lip = find(t + '止口');
        const path: Vec3[] = [];
        for (let j = 0; j <= 6; j++) {
          const v = (Math.PI * j) / 6,
            angle = (a + 4 * Math.cos(v)) * r;
          path.push([
            3.65 + sign * (1.39 + 0.174 * Math.sin(v)),
            y + 0.826 * Math.cos(angle),
            0.826 * Math.sin(angle),
          ]);
        }
        pipe(t + '绕组 ' + i, path, 0.08, copper, lip, 6);
      }
    });
  }
  function cooling(parent: string) {
    group('fan-core', '冷却叶轮、扇毂与轮缘');
    const hub = axis('冷却叶轮轮毂', 5.842, 0.65, 0.363, steel, parent, 0.332);
    axis('冷却叶轮背盘', 5.68, 1.92, 0.057, deep, hub, 0.642);
    around(12, 0, (i, a, c, s) =>
      box(
        '冷却风叶 ' + i,
        [0.29, 0.693, 0.055],
        [5.81, y + 0.638 * c, 0.638 * s],
        teal,
        hub,
        [a, 22, 0],
      ),
    );
    group('cowl', '风罩护圈与通风肋');
    for (const [j, d] of [1.13, 1.68, 2.091].entries())
      axis('风罩同心护圈 ' + tag(j), 6.344, d, 0.032, teal, parent, d - 0.046);
    around(24, 0, (i, a, c, s) => {
      const root = box(
        '风罩周向通风肋 ' + i,
        [0.469, 0.065, 0.072],
        [5.839, y + 1.259 * c, 1.259 * s],
        teal,
        parent,
        [a, 0, 0],
      );
      box(
        '风罩通风暗槽 ' + i,
        [0.294, 0.012, 0.129],
        [
          5.855,
          y + 1.256 * Math.cos((a + 7.5) * r),
          1.256 * Math.sin((a + 7.5) * r),
        ],
        deep,
        root,
        [a + 7.5, 0, 0],
      );
    });
  }
  function electrical(terminal: string, plate: string) {
    group('wiring', '双路引线与电缆固定件');
    for (const sign of [-1, 1]) {
      const x = 3.3 + 0.33 * sign,
        t = sign < 0 ? '左' : '右';
      const parent = find('密封芯 ' + sign);
      const outletX = x + 0.472 * sign;
      pipe(
        t + '电机引线',
        [
          [x, 3.93, 1.01],
          [x, 3.93, 1.226],
          [x + 0.087 * sign, 3.84, 1.43],
          [x + 0.32 * sign, 3.426, 1.516],
          [outletX, 2.78, 1.575],
          [outletX, 1.354, 1.57],
          [outletX, 0.858, 1.532],
          [outletX, 0.563, 1.532],
        ],
        0.112,
        black,
        parent,
        21,
      );
      const shoe = box(
        t + '电缆穿板座',
        [0.31, 0.046, 0.314],
        [outletX, 0.423, 1.532],
        deep,
        parent,
      );
      cylinder(
        t + '穿板六角接头',
        0.215,
        0.086,
        [outletX, 0.489, 1.532],
        steel,
        shoe,
        up,
        0.12,
      );
      cylinder(
        t + '穿板橡胶护套',
        0.174,
        0.105,
        [outletX, 0.564, 1.532],
        black,
        shoe,
        up,
        0.103,
      );
      cylinder(
        t + '穿板压紧圈',
        0.18,
        0.028,
        [outletX, 0.584, 1.532],
        polished,
        shoe,
        up,
        0.154,
      );
      for (let j = 0; j < 4; j++)
        cylinder(
          t + '电缆防折节 ' + tag(j),
          0.166 - j * 0.009,
          0.024,
          [x, 3.93, 1.022 + j * 0.043],
          iron,
          parent,
          front,
          0.104,
        );
      const lug = box(
        t + '接线盒吊耳座',
        [0.171, 0.111, 0.193],
        [x, 4.011, -0.557],
        teal,
        terminal,
      );
      cylinder(
        t + '后盖螺钉',
        0.083,
        0.051,
        [x, 4.087, -0.557],
        polished,
        lug,
        up,
      );
    }
    group('glands', '铭牌固定与接线盖压边');
    for (const sign of [-1, 1]) {
      for (const side of [-1, 1])
        cylinder(
          '铭牌铆钉 ' + sign + ' · ' + side,
          0.045,
          0.033,
          [3.66 + sign * 0.496, y + side * 0.165, 1.439],
          polished,
          plate,
          front,
        );
      box(
        '箱盖纵向压边 ' + sign,
        [0.054, 0.038, 1.115],
        [3.3 + sign * 0.65, 4.418, 0.04],
        deep,
        find('接线箱盖'),
      );
    }
    for (let j = 0; j < 5; j++)
      box(
        '铭牌网格 ' + tag(j),
        [0.008, 0.241, 0.009],
        [3.555 + 0.124 * j, y, 1.442],
        iron,
        plate,
      );
  }
  function guard(parent: string) {
    group('guard-trim', '护罩加强带与检修铆钉');
    for (const sign of [-1, 1]) {
      const hoop = axis(
        '护罩不锈钢压带 ' + sign,
        0.44 + sign * 0.697,
        1.501,
        0.044,
        steel,
        parent,
        1.456,
      );
      last().half = true;
      last().cover = true;
      for (const s of [-1, 1]) {
        const plate = box(
          '护罩搭接 ' + sign + ' · ' + s,
          [0.059, 0.969, 0.033],
          [0.44 + sign * 0.697, 1.65, s * 0.744],
          amber,
          hoop,
        );
        last().cover = true;
        for (const [j, dy] of [1.254, 1.51, 1.761].entries()) {
          cylinder(
            '罩壳铆钉 ' + sign + ' · ' + s + ' · ' + tag(j),
            0.059,
            0.046,
            [0.44 + sign * 0.697, dy, s * 0.77],
            steel,
            plate,
            front,
          );
          last().cover = true;
        }
      }
    }
    for (let j = 0; j < 8; j++) {
      const name = '护罩顶通风筋 ' + tag(j),
        x = -0.122 + j * 0.16;
      const path: Vec3[] = [];
      for (let k = -5; k <= 5; k++)
        path.push([
          x,
          y + 0.741 * Math.cos(k * 0.164),
          0.741 * Math.sin(k * 0.164),
        ]);
      pipe(name, path, 0.028, orange, parent, 10);
    }
  }
  function instrument(dial: string, riser: string) {
    for (let j = 1; j < 60; j++) {
      if (j % 5 === 0) continue;
      const a = -132 + j * 4.4;
      box(
        '压力刻度细分 ' + tag(j),
        [0.007, 0.023, 0.009],
        [
          -1.96 + 0.312 * Math.sin(a * r),
          4.559 + 0.312 * Math.cos(a * r),
          1.401,
        ],
        dark,
        dial,
        [0, 0, -a],
      );
    }
    cylinder(
      '表盘镀铬内圈',
      0.716,
      0.021,
      [-1.96, 4.559, 1.4],
      polished,
      dial,
      front,
      0.68,
      { w: 'parentW+.001', d: 'parentW+.001' },
    );
    const valve = find('阀柄');
    {
      cylinder('阀轮锁母', 0.077, 0.064, [-1.617, 3.936, 1.179], brass, valve);
      around(10, 0, (i, _, c, s) =>
        cylinder(
          '阀柄防滑筋 ' + i,
          0.038,
          0.062,
          [-1.671, 3.936 + 0.117 * c, 1.179 + 0.117 * s],
          red,
          valve,
        ),
      );
      cylinder(
        '仪表下活接',
        0.164,
        0.105,
        [-1.96, 3.746, 1.179],
        brass,
        riser,
        up,
      );
    }
    group('aux', '轴封冲洗回路与卡套');
    for (const [sign, x, t] of [
      [-1, -5.14, '低压'],
      [1, -1.96, '高压'],
    ] as const) {
      const parent = find(t + '端压板'),
        stop = x + sign * 0.63;
      const path: Vec3[] = [
        [x, 3.013, 0.438],
        [x + sign * 0.051, 3.301, 0.586],
        [x + sign * 0.32, 3.497, 0.718],
        [x + sign * 0.693, 3.478, 0.751],
        [x + sign * 0.944, 3.25, 0.728],
        [x + sign * 0.93, 2.701, 0.668],
        [stop + sign * 0.122, 2.444, 0.604],
        [stop, 2.444, 0.601],
      ];
      pipe(t + '轴封冲洗管', path, 0.056, polished, parent, 24);
      cylinder(
        t + '冲洗接头',
        0.159,
        0.16,
        [x, 3.094, 0.477],
        brass,
        parent,
        up,
      );
      cylinder(
        t + '冲洗管六角卡套',
        0.133,
        0.119,
        [stop + sign * 0.08, 2.444, 0.601],
        brass,
        parent,
        right,
      );
      cylinder(
        t + '冲洗管锁母',
        0.115,
        0.091,
        [x, 3.217, 0.529],
        steel,
        parent,
        up,
      );
    }
  }
  return {
    base,
    bearings,
    stage,
    ties,
    ports,
    coupling,
    motor,
    cooling,
    electrical,
    guard,
    instrument,
  };
}
