import {
  Vector3 as V,
  Quaternion as Q,
  Euler,
  CatmullRomCurve3 as Curve,
} from 'three';
import {
  createProject,
  commitSnapshot,
  type Part,
  type PartGroup,
  type PrimitiveKind,
  type Surface,
  type Vec3,
} from './primitive-model.ts';

// R9 is an exterior study. Layout points follow the reference drawing (100 px/u).
// Store each offset in the parent's frame so edits stay attached in every snapshot.
const color = {
  shell: '8a9397',
  frost: 'c4c7c3',
  steel: '97a2a9',
  core: '434a50',
  shadow: '21262a',
  case: '525b60',
  cap: '6f777b',
  lip: '949799',
  plate: 'adb0af',
  rib: '61676b',
  pipe: '424649',
  collar: 'b5bab8',
  cable: '212327',
  oring: '181e21',
  old: '665244',
  copper: 'b78952',
  red: 'af422a',
  brick: '84291d',
  brass: 'c69243',
  black: '101417',
  ivory: 'dfdccc',
};
type Pigment = keyof typeof color;
const finish: Record<Pigment, Surface['finish']> = {
  shell: 'cast',
  frost: 'polished',
  steel: 'polished',
  core: 'oxide',
  shadow: 'oxide',
  case: 'cast',
  cap: 'cast',
  lip: 'polished',
  plate: 'cast',
  rib: 'cast',
  pipe: 'oxide',
  collar: 'polished',
  cable: 'rubber',
  oring: 'rubber',
  old: 'oxide',
  copper: 'brass',
  red: 'enamel',
  brick: 'enamel',
  brass: 'brass',
  black: 'rubber',
  ivory: 'enamel',
};
const rad = Math.PI / 180,
  DEG = 180 / Math.PI;
const v = (x: number, y: number, z: number) => new V(x, y, z),
  pos = (x: number, y: number, z: number) =>
    v((x - 384) / 100, (600 - y) / 100, z / 100),
  Y = v(0, 1, 0),
  X = v(1, 0, 0),
  Z = v(0, 0, 1);
const round = (n: number) => +n.toFixed(6) || 0,
  arr = (p: V) => p.toArray().map(round) as Vec3,
  rrot = (q: Q) => {
    const { x, y, z } = new Euler().setFromQuaternion(q);
    return [x, y, z].map((f) => round(f * DEG)) as Vec3;
  },
  orient = (d: V) => new Q().setFromUnitVectors(Y, d.clone().normalize());
const qi = new Q(),
  rot = (axis: V, deg: number) => new Q().setFromAxisAngle(axis, deg * rad),
  shift = (p: V, normal: V, len: number) =>
    p.clone().addScaledVector(normal, len / 100);
function at(p: V, dir: V, len: number, side: V, off = 0, dz = 0) {
  return p
    .clone()
    .addScaledVector(dir, len / 100)
    .addScaledVector(side, off / 100)
    .addScaledVector(Z, dz / 100);
}

export function makeRadialProject() {
  const name = 'R9 · 风冷星形发动机 / 外观研究';
  const design = { viewDirection: [0.105, 0.075, 1.65] as Vec3 };
  let project = createProject(name, 'radial-nine', 'r9-root');
  project.snapshots[0].model.design = design;
  const parts: Part[] = [],
    groups: PartGroup[] = [],
    data = new Map<string, { p: V; q: Q }>();
  let current: PartGroup,
    root: string | null = null,
    sweep = 0;
  function group(id: string, title: string) {
    current = { id, name: title, partIds: [] };
    groups.push(current);
  }
  function step(title: string, description: string) {
    project = commitSnapshot(
      project,
      project.snapshots.at(-1)!.id,
      { name, parts, groups, design },
      title,
      description,
      'r9-s' + project.snapshots.length,
    );
  }
  function item(
    n: string,
    k: PrimitiveKind,
    p: V,
    sz: Vec3,
    q: Q,
    col: Pigment,
    parent = root,
    f?: Part['formulas'],
    bevel = 0,
    run?: number,
  ) {
    const id =
        current.id +
        '-' +
        (current.partIds.length + 1).toString().padStart(3, '0'),
      ref = parent ? data.get(parent) : null;
    const local = ref
      ? p.clone().sub(ref.p).applyQuaternion(ref.q.clone().invert())
      : p.clone();
    const axis = ref ? ref.q.clone().invert().multiply(q) : q;
    const surface: Surface = { finish: finish[col] };
    if (bevel) surface.bevel = bevel / 100;
    if (run !== undefined) surface.sweep = 'path-' + run;
    const part: Part = {
      id,
      name: n,
      kind: k,
      size: sz.map((a) => round(a / 100)) as Vec3,
      position: arr(local),
      rotation: rrot(axis),
      color: '#' + color[col],
      relation: parent ? { type: 'attach', parentId: parent } : null,
      parametric: !!f,
      surface,
    };
    if (f) part.formulas = f;
    parts.push(part);
    current.partIds.push(id);
    data.set(id, { p, q });
    return id;
  }
  function cyl(
    n: string,
    p: V,
    d: number,
    h: number,
    axis: V,
    c: Pigment,
    parent: string | null = root,
    f?: Part['formulas'],
  ) {
    return item(
      n,
      'cylinder',
      p,
      [d, h, d],
      orient(axis),
      c,
      parent,
      f || { d: 'baseW' },
    );
  }
  function bx(
    n: string,
    p: V,
    sz: Vec3,
    c: Pigment,
    parent: string | null = root,
    q = qi,
    b = 2,
  ) {
    return item(n, 'box', p, sz, q, c, parent, undefined, b);
  }
  function ell(
    n: string,
    p: V,
    sz: Vec3,
    c: Pigment,
    parent: string | null = root,
    q = qi,
  ) {
    return item(n, 'sphere', p, sz, q, c, parent);
  }
  function pin(
    n: string,
    p: V,
    axis: V,
    d: number,
    parent: string | null = root,
    col: Pigment = 'steel',
  ) {
    const bolt = cyl(n, p, d, d * 0.72, axis, col, parent);
    parts.at(-1)!.surface!.hex = true;
    return bolt;
  }
  function wire(
    label: string,
    path: Vec3[],
    d: number,
    col: Pigment,
    parent: string,
    count = 10,
    clamps: (number | [number, Pigment])[] = [],
  ) {
    const points = path.map((a) => pos(...a));
    const curve = new Curve(points, false, 'centripetal'),
      idx = sweep++;
    const samples = curve.getSpacedPoints(count);
    let lead = parent;
    for (let i = 0; i < count; i++) {
      const a = samples[i],
        b = samples[i + 1],
        t = b.clone().sub(a),
        mid = a.clone().lerp(b, 0.5);
      const h = t.length() * 100;
      const dir = t.clone().normalize();
      const angle =
        (i === 0 ? 0 : dir.angleTo(a.clone().sub(samples[i - 1]))) +
        (i === count - 1 ? 0 : dir.angleTo(samples[i + 2].clone().sub(b)));
      const extra = Math.min(d * 0.32, Math.max(0.4, angle * d * 0.15));
      const id = item(
        label + ' · 管段 ' + (i + 1),
        'cylinder',
        mid,
        [d, h + extra, d],
        orient(dir),
        col,
        lead,
        { d: 'baseW' },
        0,
        idx,
      );
      if (i === 0) lead = id;
    }
    for (const [i, u] of clamps.entries()) {
      const t = Array.isArray(u) ? u[0] : u;
      const c = Array.isArray(u) ? u[1] : 'collar';
      const a = curve.getPointAt(t),
        dir = curve.getTangentAt(t);
      const band = cyl(
        label + ' · 管箍 ' + (i + 1),
        a,
        d * 1.066,
        Math.max(3.5, d * 0.153),
        dir,
        c,
        lead,
      );
      if (d > 24 && i !== 1)
        cyl(
          label + ' · 压边 ' + (i + 1),
          shift(a, dir, d * 0.085),
          d * 1.09,
          1.5,
          dir,
          'steel',
          band,
        );
    }
    return lead;
  }
  function bolts(
    label: string,
    p: V,
    r: number,
    n: number,
    diam: number,
    axis: V,
    parent: string,
    ang = 0,
  ) {
    const B = axis === Z ? Y : Z;
    for (let i = 0; i < n; i++) {
      const a = (ang + (i * 360) / n) * rad;
      const pt = p
        .clone()
        .addScaledVector(X, (r * Math.cos(a)) / 100)
        .addScaledVector(B, (r * Math.sin(a)) / 100);
      pin(label + ' ' + (i + 1), pt, axis, diam, parent);
    }
  }
  group('crank', '01 / 曲轴箱与后盖');
  const center = pos(384, 429, -60);
  root = cyl('主曲轴箱', center, 343, 156, Z, 'case', null);
  for (const [z, d, h, c, n] of [
    [-147, 306, 24, 'core', '后密封盘'],
    [-166, 249, 23, 'shell', '后盖'],
    [-187, 125, 28, 'core', '后轴承座'],
    [-207, 91, 17, 'steel', '后轴法兰'],
    [-216, 48, 9, 'shadow', '后轴端口'],
    [-115, 361, 14, 'rib', '箱体后缘'],
    [-6, 361, 17, 'cap', '箱体前缘'],
    [16, 321, 30, 'core', '前减速盘'],
    [42, 269, 28, 'shadow', '正时盖'],
  ] as const)
    cyl(n, pos(384, 429, z), d, h, Z, c, root);
  bolts('后盖螺母', pos(384, 429, -181), 105, 14, 11, Z, root);
  bolts('后轴螺母', pos(384, 429, -216), 36, 8, 8, Z, root);
  for (let i = 0; i < 9; i++) {
    const a = i * 40 * rad,
      d = v(Math.sin(a), Math.cos(a), 0),
      s = v(Math.cos(a), -Math.sin(a), 0);
    bx(
      '背侧加强肋 ' + (i + 1),
      at(center, d, 98, s, 0, -114),
      [10, 96, 14],
      'cap',
      root,
      rot(Z, -40 * i),
      3,
    );
  }
  step(
    '确定曲轴箱轮廓',
    '以中央圆形机匣为装配基准。背侧盖板与安装界面为单视图推测，不含内部传动结构。',
  );
  const banks = [];
  for (let i = 0; i < 9; i++) {
    const a = i * 40 * rad,
      d = v(Math.sin(a), Math.cos(a), 0),
      s = v(Math.cos(a), -Math.sin(a), 0);
    const pt = (l: number, u = 0, z = 0) => at(center, d, l, s, u, z);
    const q = rot(Z, -40 * i);
    const n = '气缸 ' + (i + 1);
    group('c' + i, String(i + 2).padStart(2, '0') + ' / ' + n + ' 与摇臂室');
    const shell = cyl(n + ' · 缸筒', pt(208), 111, 132, d, 'shadow');
    const flange = cyl(n + ' · 缸根座圈', pt(157), 137, 19, d, 'shell', shell, {
      w: 'parentW + 0.26',
      d: 'parentD + 0.26',
    });
    cyl(n + ' · 密封圈', pt(169), 130, 6, d, 'oring', flange);
    cyl(n + ' · 上段筒体', pt(251), 135, 55, d, 'core', shell);
    for (let j = 0; j < 18; j++) {
      const dist = 173 + j * 5.42,
        dia = dist > 224 ? 149 : 124;
      const scale = dia === 149 ? 'parentW + 0.38' : 'parentW + 0.13';
      cyl(
        n + ' · 散热片 ' + (j + 1),
        pt(dist),
        dia,
        1.84,
        d,
        j % 4 === 0 ? 'lip' : 'rib',
        shell,
        { w: scale, d: scale },
      );
    }
    for (const [side, sign] of [
      ['左', -1],
      ['右', 1],
    ] as const) {
      const seat = bx(
        n + ' · ' + side + '缸头',
        pt(269, sign * 48, 2),
        [62, 64, 105],
        'case',
        shell,
        q,
        20,
      );
      const a2 = q.clone().multiply(rot(Z, -sign * 15));
      const loc = pt(296, sign * 67, 6);
      const cover = bx(
        n + ' · ' + side + '摇臂罩',
        loc,
        [57, 67, 119],
        'cap',
        seat,
        a2,
        22,
      );
      bx(
        n + ' · ' + side + '上盖压边',
        pt(322, sign * 73, 6),
        [57, 11, 121],
        'steel',
        cover,
        a2,
        8,
      );
      bx(
        n + ' · ' + side + '上盖',
        pt(332, sign * 76, 6),
        [51, 16, 111],
        'cap',
        cover,
        a2,
        7,
      );
      bx(
        n + ' · ' + side + '盖板压印',
        pt(340, sign * 78, 6),
        [32, 5, 78],
        'lip',
        cover,
        a2,
        2,
      );
      bx(
        n + ' · ' + side + '正面端盖',
        pt(298, sign * 65, 67),
        [51, 62, 10],
        'steel',
        cover,
        a2,
        4,
      );
      bx(
        n + ' · ' + side + '端盖内芯',
        pt(299, sign * 65, 73),
        [41, 52, 10],
        'case',
        cover,
        a2,
        4,
      );
      for (const z of [-34, 46])
        pin(n + ' · ' + side + '锁帽 ' + z, pt(341, sign * 78, z), d, 8, cover);
      for (const e of [-19, 19])
        pin(
          n + ' · ' + side + '盖板螺帽 ' + e,
          pt(298 + e, sign * (65 + e * 0.25), 80),
          Z,
          7,
          cover,
        );
      const tube = cyl(
        n + ' · ' + side + '推杆套管',
        pt(216, sign * 43, 59),
        8,
        120,
        d,
        'steel',
        shell,
      );
      cyl(
        n + ' · ' + side + '推杆座',
        pt(172, sign * 43, 59),
        13,
        20,
        d,
        'core',
        tube,
      );
      cyl(
        n + ' · ' + side + '缸盖接口',
        pt(260, sign * 43, 63),
        24,
        18,
        Z,
        'shadow',
        seat,
      );
    }
    const tip = pt(259, 0, 70);
    cyl(n + ' · 火花塞座', tip, 22, 21, Z, 'steel', shell);
    cyl(n + ' · 绝缘体', pt(259, 0, 89), 12, 20, Z, 'ivory', shell);
    cyl(n + ' · 电极', pt(259, 0, 101), 9, 6, Z, 'copper', shell);
    banks.push({ shell, d, s, pt, q });
  }
  // Cooling shoulders, bosses and detail at the crown.
  for (const [i, bank] of banks.entries()) {
    const { pt, d, q, s, shell } = bank;
    current = groups.find((g) => g.id === 'c' + i)!;
    const n = '气缸 ' + (i + 1);
    for (let j = 0; j < 2; j++) {
      const k = j ? 1 : -1;
      const boss = ell(
        n + ' · 侧圆肩 ' + (j + 1),
        pt(278, 48 * k, 27),
        [63, 70, 80],
        'case',
        shell,
        q,
      );
      cyl(
        n + ' · 轴销 ' + (j + 1),
        pt(271, 46 * k, 63),
        17,
        24,
        Z,
        'core',
        boss,
      );
      pin(
        n + ' · 摇臂锁片 ' + (j + 1),
        pt(271, 46 * k, 78),
        Z,
        10,
        boss,
        'steel',
      );
    }
    bx(n + ' · 导风罩', pt(253, 0, -69), [125, 63, 9], 'case', shell, q, 3);
    const cross = at(center, d, 233, s, 0, 41);
    cyl(n + ' · 排气腔', cross, 88, 119, s, 'core', shell);
    for (let k = 0; k < 19; k++) {
      const p = shift(cross, s, -54 + k * 6);
      cyl(
        n + ' · 风道横肋 ' + (k + 1),
        p,
        90 + 9 * Math.abs((k - 9) / 9),
        1.55,
        s,
        k % 3 ? 'rib' : 'cap',
        shell,
      );
    }
    for (let j = 0; j < 5; j++) {
      const p = pt(163 + 13 * j, 0, 81 - 2 * j);
      bx(
        n + ' · 过桥筋 ' + (j + 1),
        p,
        [91 + 4 * j, 3, 21],
        'core',
        shell,
        q,
        1,
      );
    }
  }
  step(
    '环列气缸与散热片',
    '按星形结构假设布置九个重复缸组，每组有双摇臂罩、推杆和十八片散热片。缸数与遮挡区域是外观推断。',
  );
  group('collector', '11 / 铸铝分配环');
  const manifold = ell(
    '分配环壳体',
    pos(384, 566, 50),
    [398, 265, 208],
    'shell',
  );
  item(
    '分配环外圈',
    'torus',
    pos(384, 598, 97),
    [425, 80, 308],
    orient(Z),
    'plate',
    manifold,
  );
  item(
    '分配环密封唇',
    'torus',
    pos(384, 593, 125),
    [358, 36, 211],
    orient(Z),
    'frost',
    manifold,
  );
  ell('分配环内侧压盖', pos(384, 603, 124), [300, 174, 59], 'case', manifold);
  for (let i = 0; i < 14; i++) {
    const a = (i * Math.PI * 2) / 14,
      x = 384 + 175 * Math.cos(a),
      y = 592 + 108 * Math.sin(a);
    cyl('分配环垫片 ' + (i + 1), pos(x, y, 135), 18, 10, Z, 'case', manifold);
    pin('分配环紧固螺帽 ' + (i + 1), pos(x, y, 144), Z, 12, manifold);
  }
  step(
    '建立前部分配环',
    '在曲轴箱前偏下位置放置浅色铸造环，划分深色内腔与外沿紧固点。',
  );
  const paths: Vec3[][] = [
    [
      [157, 563, 93],
      [122, 559, 102],
      [84, 558, 94],
      [62, 539, 65],
      [62, 490, 36],
      [83, 473, 5],
    ],
    [
      [215, 492, 106],
      [173, 487, 108],
      [102, 486, 108],
      [64, 466, 98],
      [56, 415, 83],
      [73, 382, 26],
    ],
    [
      [293, 452, 112],
      [270, 430, 127],
      [231, 404, 131],
      [197, 351, 125],
      [177, 303, 103],
      [179, 257, 67],
      [193, 228, 15],
    ],
    [
      [405, 444, 115],
      [383, 407, 139],
      [351, 350, 139],
      [325, 296, 113],
      [319, 250, 74],
      [323, 213, 25],
    ],
    [
      [496, 477, 109],
      [501, 421, 131],
      [505, 333, 136],
      [510, 268, 113],
      [493, 218, 43],
      [464, 199, 9],
    ],
    [
      [556, 528, 94],
      [575, 494, 113],
      [620, 443, 110],
      [645, 391, 91],
      [648, 348, 62],
      [641, 320, 12],
    ],
    [
      [591, 579, 76],
      [622, 565, 89],
      [681, 551, 76],
      [702, 520, 51],
      [692, 475, 27],
      [665, 436, 7],
    ],
    [
      [591, 630, 58],
      [635, 626, 77],
      [675, 615, 70],
      [699, 592, 29],
      [675, 555, 3],
      [634, 544, -22],
    ],
    [
      [186, 630, 74],
      [144, 635, 96],
      [107, 628, 94],
      [87, 600, 74],
      [97, 563, 39],
      [131, 545, 8],
    ],
  ];
  const pipes: string[] = [];
  for (let i = 0; i < paths.length; i++) {
    const path = paths[i],
      n = '弯管 ' + (i + 1);
    group('duct' + i, String(12 + i).padStart(2, '0') + ' / ' + n + ' 与法兰');
    const r = path.map((a) => pos(...a)),
      u = r[1].clone().sub(r[0]).normalize();
    const d = [43, 45, 49, 51, 51, 46, 43, 40, 41][i];
    const collar = cyl(
      n + ' · 分配座',
      shift(r[0], u, -22),
      d + 29,
      57,
      u,
      'shell',
      manifold,
    );
    cyl(n + ' · 密封垫', shift(r[0], u, 3), d + 20, 10, u, 'oring', collar);
    cyl(n + ' · 铝制压圈', shift(r[0], u, 9), d + 23, 9, u, 'plate', collar);
    cyl(n + ' · 收边', shift(r[0], u, 15), d + 10, 9, u, 'steel', collar);
    for (const sign of [-1, 1]) {
      const axis = u.clone().cross(Z).normalize();
      const point = shift(shift(r[0], axis, sign * (d * 0.5 + 11)), Z, 15);
      const lug = ell(
        n + ' · 固定耳 ' + sign,
        point,
        [22, 24, 23],
        'shell',
        collar,
      );
      pin(n + ' · 固定帽 ' + sign, shift(point, Z, 12), Z, 11, lug);
    }
    const lead = wire(n, path, d, 'pipe', collar, i >= 2 && i <= 5 ? 15 : 11, [
      0.13,
      i % 2 ? 0.45 : 0.54,
      0.87,
    ]);
    const tangent = r.at(-1)!.clone().sub(r.at(-2)!).normalize();
    cyl(n + ' · 缸端接口', r.at(-1)!, d + 14, 31, tangent, 'core', lead);
    pipes.push(lead);
  }
  for (const [i, p] of paths.entries()) {
    current = groups.find((g) => g.id === 'duct' + i)!;
    const end = pos(...p.at(-1)!);

    const elbow = cyl(
      '缸头连接弯座 ' + (i + 1),
      shift(end, Z, -28),
      41,
      67,
      Z,
      'core',
      pipes[i],
    );
    cyl('缸头座箍 ' + (i + 1), shift(end, Z, -14), 49, 6, Z, 'steel', elbow);
  }
  step(
    '铺设九路弯管',
    '依据参考图的可见转折点布线。Adify 中用相接的圆柱段近似扫掠弯管，不模拟真实气流与内部通道。',
  );
  group('housing', '21 / 前传动机匣');
  const main = bx(
    '前机匣铸件',
    pos(384, 658, 141),
    [160, 164, 119],
    'shell',
    manifold,
    qi,
    13,
  );
  bx('侧向加强台', pos(384, 708, 140), [189, 35, 118], 'plate', main, qi, 9);
  ell('圆弧过渡台', pos(384, 697, 170), [161, 132, 93], 'shell', main);
  bx('上部转接箱', pos(384, 606, 176), [110, 106, 112], 'plate', main, qi, 16);
  const stub = bx(
    '前检修口',
    pos(384, 633, 229),
    [108, 82, 44],
    'steel',
    main,
    qi,
    13,
  );
  bx('检修口压边', pos(384, 633, 254), [100, 74, 8], 'frost', stub, qi, 4);
  bx('检修口端盖', pos(384, 633, 260), [87, 62, 11], 'shell', stub, qi, 5);
  for (const i of [-1, 1])
    for (const j of [-1, 1]) {
      const p = pos(384 + i * 34, 633 + j * 23, 266);
      cyl('端盖垫环 ' + i + '/' + j, p, 15, 7, Z, 'case', stub);
      pin('检修螺母 ' + i + '/' + j, shift(p, Z, 6), Z, 10, stub, 'frost');
    }
  const lettering = [
    [-21, -6, -21, 5],
    [-23, -6, -19, -6],
    [-23, 5, -19, 5],
    [-14, 5, -8, -6],
    [-8, -6, -2, 5],
    [-11, 0, -5, 0],
    [4, 5, 4, -6],
    [4, -6, 14, -6],
    [14, -6, 17, -3],
    [17, -3, 14, 0],
    [14, 0, 4, 0],
    [10, 0, 17, 5],
  ];
  for (const [i, [x, y, x2, y2]] of lettering.entries()) {
    const a = pos(384 + x, 632 + y, 266),
      b = pos(384 + x2, 632 + y2, 266);
    cyl(
      '铭文笔画 ' + (i + 1),
      a.clone().lerp(b, 0.5),
      1.85,
      a.distanceTo(b) * 100 + 0.75,
      b.clone().sub(a),
      'brick',
      stub,
    );
  }
  step('收拢前机匣', '在分配环前加入方形检修盖、圆角过渡、压板与四角紧固件。');
  for (const sig of [-1, 1]) {
    const x = (t: number) => 384 + t * sig,
      n = sig === 1 ? '右' : '左';
    group(
      'mag' + (sig === 1 ? 'R' : 'L'),
      (sig === 1 ? '23' : '22') + ' / ' + n + '侧附件与线束',
    );
    const mag = cyl(
      n + '附件主壳',
      pos(x(165), 652, 146),
      99,
      157,
      X,
      'core',
      main,
    );
    for (const [u, diam, w, c] of [
      [87, 101, 17, 'shadow'],
      [123, 103, 6, 'case'],
      [160, 108, 12, 'case'],
      [184, 109, 9, 'case'],
      [212, 108, 11, 'steel'],
      [235, 87, 25, 'case'],
      [253, 61, 18, 'core'],
    ] as const) {
      cyl(n + '端盖箍带 ' + u, pos(x(u), 652, 146), diam, w, X, c, mag);
    }
    for (let j = 0; j < 3; j++) {
      const a = 133 + j * 17,
        xx = x(a);
      wire(
        n + '点火线束 ' + (j + 1),
        [
          [xx, 680, 193],
          [x(a + 2), 640, 207],
          [x(a + 4), 609, 201],
          [x(158 - j * 8), 584, 184],
          [x(149 - j * 9), 566, 168],
        ],
        6.4,
        'cable',
        mag,
        7,
        [0.13, 0.9],
      );
      cyl(
        n + '线缆接头 ' + (j + 1),
        pos(x(141 - j * 9), 564, 163),
        12,
        16,
        Y,
        'steel',
        mag,
      );
    }
    wire(
      n + '侧回流支管',
      [
        [x(244), 651, 146],
        [x(276), 655, 127],
        [x(288), 671, 77],
        [x(279), 686, 6],
        [x(248), 661, -38],
      ],
      28,
      'pipe',
      mag,
      9,
      [0.15, 0.8],
    );
    const boot = bx(
      n + '传动支架',
      pos(x(135), 713, 97),
      [75, 48, 64],
      'cap',
      mag,
      qi,
      6,
    );
    for (const j of [-1, 1])
      pin(n + '压槽螺栓 ' + j, pos(x(135 + j * 17), 713, 132), Z, 11, boot);
  }
  step(
    '安放成对附件',
    '机匣两侧各设置一组圆筒形附件。以分立群组组织箍带、线束、侧支管和固定座。',
  );
  group('shaft', '24 / 下轴与端法兰');
  const axle = cyl(
    '下部传动轴基体',
    pos(384, 824, 124),
    138,
    219,
    Y,
    'core',
    main,
  );
  for (const [y, d, h, c] of [
    [728, 153, 22, 'plate'],
    [743, 137, 13, 'steel'],
    [758, 122, 21, 'case'],
    [771, 140, 9, 'lip'],
    [788, 144, 22, 'shadow'],
    [805, 157, 14, 'steel'],
    [827, 165, 29, 'core'],
    [851, 164, 25, 'case'],
    [870, 177, 13, 'shadow'],
    [884, 157, 19, 'core'],
    [903, 129, 26, 'shadow'],
    [925, 108, 22, 'core'],
    [938, 92, 11, 'steel'],
    [969, 88, 55, 'case'],
    [998, 76, 20, 'shadow'],
    [1009, 84, 8, 'case'],
    [1017, 61, 13, 'steel'],
  ] as const) {
    cyl('轴套阶台 ' + y, pos(384, y, 124), d, h, Y, c, axle);
  }
  bolts('轴套上圈螺栓', pos(384, 752, 124), 61, 16, 9, Y, axle);
  bolts('轴端螺栓', pos(384, 1024, 124), 30, 6, 7, Y, axle);
  for (let i = 0; i < 8; i++) {
    const a = i * 45 * rad;
    bx(
      '下端键槽 ' + (i + 1),
      pos(384 + 42 * Math.sin(a), 976, 124 + 42 * Math.cos(a)),
      [17, 14, 6],
      'shadow',
      axle,
      rot(Y, i * 45),
      1,
    );
  }
  for (const i of [-1, 1])
    bx(
      '主轴加强耳 ' + i,
      pos(384 + i * 71, 843, 167),
      [14, 52, 23],
      'case',
      axle,
      qi,
      3,
    );
  const keyPin = cyl(
    '轴套检修栓',
    pos(358, 790, 202),
    15,
    15,
    Z,
    'frost',
    axle,
  );
  wire(
    '轴套锁线',
    [
      [358, 790, 212],
      [358, 769, 215],
      [363, 778, 216],
      [363, 786, 216],
      [382, 786, 216],
    ],
    3,
    'frost',
    keyPin,
    6,
  );
  step(
    '叠装传动轴套',
    '按可见轮廓逐层收窄轴套，保留凸缘、端盖、键槽和端部紧固圈。',
  );
  group('lines', '25 / 点火引线与回油软管');
  for (const [i, route] of (
    [
      [
        [241, 555, 156],
        [227, 518, 160],
        [186, 476, 157],
        [150, 411, 123],
        [121, 344, 83],
        [91, 289, 13],
      ],
      [
        [278, 522, 145],
        [262, 492, 153],
        [225, 455, 151],
        [147, 410, 109],
        [130, 333, 53],
        [155, 259, 28],
      ],
      [
        [370, 510, 163],
        [361, 461, 161],
        [334, 392, 140],
        [304, 366, 97],
        [243, 323, 74],
        [223, 261, 37],
      ],
      [
        [454, 516, 161],
        [463, 480, 166],
        [471, 400, 159],
        [457, 335, 86],
        [441, 295, 57],
      ],
      [
        [516, 550, 150],
        [537, 508, 161],
        [552, 472, 151],
        [575, 439, 114],
        [612, 414, 87],
      ],
      [
        [365, 347, 41],
        [383, 314, 65],
        [382, 279, 75],
        [371, 227, 54],
        [384, 171, 39],
      ],
      [
        [202, 492, 114],
        [171, 456, 156],
        [133, 429, 132],
        [99, 416, 98],
        [58, 387, 52],
      ],
      [
        [583, 567, 140],
        [604, 529, 141],
        [671, 477, 120],
        [678, 421, 70],
        [640, 378, 44],
      ],
    ] as Vec3[][]
  ).entries()) {
    wire(
      '点火引线 ' + (i + 1),
      route,
      5.8,
      'cable',
      manifold,
      8,
      [0.05, 0.945],
    );
    const p = pos(...route[0]),
      a = pos(...route[1])
        .sub(p)
        .normalize();
    cyl('点火端子 ' + (i + 1), p, 12, 15, a, 'steel', manifold);
  }
  wire(
    '前机匣弯接管',
    [
      [448, 553, 165],
      [452, 607, 216],
      [460, 638, 217],
      [498, 627, 215],
      [541, 606, 200],
      [584, 607, 171],
    ],
    21,
    'cable',
    main,
    15,
    [0.07, 0.7, 0.86],
  );
  wire(
    '左路金属弯头',
    [
      [200, 691, 104],
      [198, 726, 122],
      [209, 743, 141],
      [232, 750, 149],
      [255, 750, 152],
    ],
    20,
    'steel',
    main,
    9,
    [0.43, 0.82],
  );
  for (const sign of [-1, 1]) {
    const end = wire(
      '回路开口 ' + sign,
      [
        [384 + sign * 260, 551, 8],
        [384 + sign * 291, 596, 23],
        [384 + sign * 280, 661, 48],
      ],
      44,
      'case',
      manifold,
      7,
      [[0.45, 'core']],
    );
    const axis = v(-sign * 11, -65, 25).normalize(),
      pt = pos(384 + sign * 280, 661, 48);
    cyl('回路边箍 ' + sign, pt, 48, 4, axis, 'steel', end);
    cyl('管腔暗面 ' + sign, shift(pt, axis, 2.4), 41, 1.6, axis, 'black', end);
  }
  step(
    '接通管线与回路',
    '细线束在主管间穿插，连接分配环与外侧缸头；前侧另设回油软管和金属弯头。',
  );
  group('aux', '26 / 朱红阀件与辅机');
  const aux = bx(
    '下部传动箱',
    pos(381, 778, 10),
    [278, 144, 119],
    'case',
    main,
    qi,
    14,
  );
  for (let j = 0; j < 2; j++) {
    const x = 558 - 68 * j,
      y = 775 + 93 * j,
      z = 81 + 16 * j,
      n = j ? '下' : '上';
    const a = cyl(n + '辅机接盘', pos(x - 37, y, z), 76, 44, X, 'case', aux);
    cyl(n + '红色阀体', pos(x, y, z), 48, 65, X, 'red', a);
    cyl(n + '阀头座', pos(x + 9, y, z), 42, 62, Y, 'red', a);
    cyl(n + '密封套', pos(x - 24, y, z), 69, 10, X, 'brick', a);
    for (const k of [-1, 1]) {
      const p = pos(x + 29, y + k * 22, z);
      cyl(n + '黄铜快接 ' + k, p, 15, 37, X, 'brass', a);
      cyl(n + '旋紧环 ' + k, shift(p, X, 6), 23, 9, X, 'copper', a);
      cyl(n + '暗芯 ' + k, shift(p, X, 19), 10, 2, X, 'shadow', a);
    }
    for (const k of [-1, 1])
      pin(n + '阀口紧固件 ' + k, pos(x - 13, y + k * 16, z + 24), Z, 9, a);
  }
  const access = cyl('左下检修筒', pos(258, 802, 75), 75, 84, Y, 'core', aux);
  for (let j = 0; j < 7; j++)
    cyl(
      '检修筒散热纹 ' + (j + 1),
      pos(258, 794 + j * 7, 75),
      82,
      3,
      Y,
      'rib',
      access,
    );
  cyl('下部检查口', pos(464, 773, 164), 50, 28, Z, 'core', aux);
  cyl('下部端盖', pos(464, 773, 181), 44, 10, Z, 'cap', aux);
  for (const s of [-1, 1])
    wire(
      '底部线缆 ' + s,
      [
        [380 + s * 81, 739, 83],
        [380 + s * 135, 787, 120],
        [380 + s * 100, 844, 109],
        [380 + s * 70, 884, 85],
      ],
      10,
      'cable',
      aux,
      9,
      [0.2, 0.7],
    );
  step(
    '完成下部辅助件',
    '在画面右下侧设置朱红色阀组和黄铜快接。该工程用于外观探索，不可用作加工、装配或性能依据。',
  );
  return project;
}
