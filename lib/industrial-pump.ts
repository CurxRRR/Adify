import { Euler, Quaternion, Vector3 } from 'three';
import {
  createProject,
  commitSnapshot,
  type Model,
  type Part,
  type Relation,
  type Vec3,
  type PrimitiveKind,
} from './primitive-model.ts';
import { detailKit, pumpSurface } from './pump-detail.ts';

// Parametric assembly study, not dimensioned manufacturing geometry.
export function makePumpProject() {
  const name = '澜岳 M4 · 卧式四级离心泵机组',
    key = 'lanyue-m4';
  let project = createProject(name, key, key + '-00');
  const design = { viewDirection: [0.82, 0.48, 1.52] as Vec3 };
  project.snapshots[0].model.design = design;
  const model: Required<Pick<Model, 'name' | 'parts' | 'groups'>> & Model = {
    name,
    parts: [],
    groups: [],
    design,
  };
  const world = new Map<string, { p: Vector3; q: Quaternion; size: Vec3 }>();
  const Y = 2.12,
    R = Math.PI / 180,
    xAxis: Vec3 = [0, 0, -90],
    zAxis: Vec3 = [90, 0, 0],
    up: Vec3 = [0, 0, 0];
  const steel = '#aebfc5',
    light = '#d6dfe0',
    dark = '#263b48',
    carbon = '#182932',
    edge = '#526c7d',
    zinc = '#829aa5';
  const cast = '#24617a',
    rim = '#327991',
    shadow = '#194858',
    sea = '#147c82',
    teal = '#24969a',
    deep = '#105862';
  const orange = '#ed8424',
    amber = '#ffad3e',
    rust = '#a44b1b',
    brass = '#ba8941';
  const round = (n: number) => +n.toFixed(7),
    quat = (a: Vec3) =>
      new Quaternion().setFromEuler(new Euler(a[0] * R, a[1] * R, a[2] * R));
  const seq = (n: number) => String(n).padStart(2, '0');
  function group(id: string, name: string) {
    model.groups.push({
      id,
      name: seq(model.groups.length + 1) + ' · ' + name.replace(/^\d+ · /, ''),
      partIds: [],
    });
  }
  function step(title: string, description: string) {
    project = commitSnapshot(
      project,
      project.snapshots.at(-1)!.id,
      model,
      title,
      description,
      key + '-' + seq(project.snapshots.length),
    );
  }
  // Author in assembly coordinates; store parent-local offsets and the Adify support anchor.
  function solid(
    kind: PrimitiveKind,
    label: string,
    size: Vec3,
    xyz: Vec3,
    color: string,
    parent: string | null,
    rot = up,
    formulas: NonNullable<Part['formulas']> = {},
    anchor: Relation['type'] = 'attach',
  ) {
    const g = model.groups.at(-1)!,
      id = g.id + '-' + seq(g.partIds.length + 1);
    const q = quat(rot),
      p = new Vector3(...xyz),
      local = q.clone(),
      offset = p.clone();
    if (parent) {
      const a = world.get(parent)!,
        inv = a.q.clone().invert();
      offset.sub(a.p).applyQuaternion(inv);
      local.premultiply(inv);
      if (anchor === 'stack') {
        if (local.angleTo(new Quaternion()) >= 1e-6)
          throw new Error('Stack must follow the parent axis');
        offset.y -= (size[1] + a.size[1]) / 2;
      }
    }
    const e = new Euler().setFromQuaternion(local);
    const part: Part = {
      id,
      name: label,
      kind,
      size: size.map(round) as Vec3,
      position: offset.toArray().map(round) as Vec3,
      rotation: [e.x / R, e.y / R, e.z / R].map(round) as Vec3,
      color,
      surface: pumpSurface(g.id, label, color, kind, size),
      parametric: !!Object.keys(formulas).length,
      relation: parent ? { type: anchor, parentId: parent } : null,
    };
    if (part.parametric) part.formulas = formulas;
    model.parts.push(part);
    g.partIds.push(id);
    world.set(id, { p, q, size });
    return id;
  }
  const box = (
    n: string,
    s: Vec3,
    p: Vec3,
    c: string,
    parent: string | null,
    r = up,
    f: Part['formulas'] = {},
    t: Relation['type'] = 'attach',
  ) => solid('box', n, s, p, c, parent, r, f, t);
  function disk(
    label: string,
    d: number,
    h: number,
    xyz: Vec3,
    c: string,
    parent: string,
    rot = up,
    w = '',
    height = '',
    anchor: Relation['type'] = 'attach',
  ) {
    const f: NonNullable<Part['formulas']> = { d: w || 'baseW' };
    if (w) f.w = w;
    if (height) f.h = height;
    return solid('cylinder', label, [d, h, d], xyz, c, parent, rot, f, anchor);
  }
  const shaft = (
    label: string,
    x: number,
    d: number,
    h: number,
    c: string,
    p: string,
    w = '',
    length = '',
    how: Relation['type'] = 'attach',
  ) => disk(label, d, h, [x, Y, 0], c, p, xAxis, w, length, how);
  const ring = (
    label: string,
    d: number,
    h: number,
    xyz: Vec3,
    c: string,
    p: string,
    rot: Vec3,
  ) => solid('torus', label, [d, h, d], xyz, c, p, rot, { d: 'baseW' });
  function circle(
    n: number,
    offset: number,
    fn: (index: string, cos: number, sin: number, degrees: number) => void,
  ) {
    for (let i = 0; i < n; i++) {
      const a = (offset + (i * 360) / n) * R;
      fn(seq(i + 1), Math.cos(a), Math.sin(a), a / R);
    }
  }
  const front = (s: number) => (s === 1 ? '前' : '后');
  const detail = detailKit({ group, solid, parts: model.parts, y: Y });
  group('skid', '01 · 箱形钢撬座');
  const deck = box(
    '通长安装板',
    [13.2, 0.105, 3.5],
    [0, 0.3475, 0],
    edge,
    null,
  );
  for (const s of [-1, 1]) {
    const z = s * 1.56,
      t = front(s);
    const web = box(
      t + '纵梁腹板',
      [13.1, 0.24, 0.13],
      [0, 0.175, z],
      dark,
      deck,
      up,
      { w: 'parentW-.1' },
    );
    box(t + '纵梁下翼板', [13.2, 0.06, 0.36], [0, 0.03, z], edge, web, up, {
      w: 'parentW+.1',
    });
    box(
      t + '翼缘亮边',
      [13.16, 0.035, 0.045],
      [0, 0.31, s * 1.746],
      zinc,
      deck,
      up,
      { w: 'parentW-.04' },
    );
    for (const x of [-6.28, -3.3, 0, 3.3, 6.28]) {
      box(t + '梁加劲肋 ' + x, [0.09, 0.24, 0.29], [x, 0.177, z], edge, web);
      if (Math.abs(x) === 3.3) continue;
      const ear = box(
        t + '地脚耳板 ' + x,
        [0.48, 0.105, 0.46],
        [x, 0.0525, s * 1.84],
        edge,
        web,
      );
      disk(
        '地脚螺帽 ' + x + t,
        0.18,
        0.12,
        [x, 0.165, s * 1.94],
        steel,
        ear,
        up,
        '',
        '',
        'stack',
      );
    }
  }
  for (const x of [-6.48, -3.3, 0, 3.3, 6.48])
    box('撬座横撑 ' + x, [0.18, 0.25, 3.06], [x, 0.17, 0], dark, deck, up, {
      d: 'parentD-.44',
    });
  detail.base();
  step('焊接钢撬座', '连接纵梁、横撑和地脚耳板，加装调平垫片与锚栓。');

  function pedestals(xs: [number, number], motor: boolean) {
    let first;
    for (const x of xs) {
      const label = (motor ? '电机' : '泵座') + (x === xs[0] ? '左' : '右');
      const sole = box(
        label + '垫铁',
        [0.73, 0.12, 3.06],
        [x, 0.46, 0],
        zinc,
        deck,
        up,
        { d: 'parentD-.44' },
        'stack',
      );
      first ??= sole;
      for (const s of [-1, 1]) {
        const t = label + front(s);
        const foot = box(
          t + '底脚',
          [0.66, 0.16, 0.8],
          [x, 0.6, s * 1.075],
          motor ? deep : shadow,
          sole,
          up,
          { w: 'parentW-.07' },
          'stack',
        );
        box(
          t + '支承斜肋',
          [0.48, 0.91, 0.37],
          [x, 1.01, s * 0.725],
          motor ? sea : cast,
          foot,
          [-s * 25, 0, 0],
        );
        const washer = disk(
          t + '平垫',
          0.245,
          0.045,
          [x, 0.7025, s * 1.286],
          dark,
          foot,
          up,
          '',
          '',
          'stack',
        );
        disk(
          t + '紧固螺母',
          0.175,
          0.13,
          [x, 0.79, s * 1.286],
          light,
          washer,
          up,
          'parentW-.07',
          '',
          'stack',
        );
      }
    }
    return first!;
  }
  group('pumpfeet', '02 · 泵体双支座');
  const pumpBase = pedestals([-5.14, -1.96], false);
  group('ends', '03 · 进出水段与轴承箱');
  const inlet = shaft('吸入段铸壳', -5.14, 2.21, 0.86, cast, pumpBase);
  const outlet = shaft(
    '压出段铸壳',
    -1.96,
    2.21,
    0.86,
    cast,
    inlet,
    'parentW',
    'parentH',
  );
  for (const [s, p, x, t] of [
    [-1, inlet, -5.14, '低压'],
    [1, outlet, -1.96, '高压'],
  ] as const) {
    const face = shaft(
      t + '端压板',
      x + s * 0.43,
      2.47,
      0.16,
      rim,
      p,
      'parentW+.26',
    );
    shaft(
      t + '端止口',
      x + s * 0.565,
      1.78,
      0.115,
      shadow,
      face,
      'parentW-.69',
    );
    shaft(t + '轴封压盖', x + s * 0.67, 1.48, 0.13, cast, face);
    const bearing = shaft(t + '轴承筒', x + s * 0.934, 0.985, 0.5, rim, face);
    shaft(
      t + '轴承盖',
      x + s * 1.19,
      1.12,
      0.105,
      shadow,
      bearing,
      'parentW+.135',
    );
    shaft(t + '油封', x + s * 1.265, 0.73, 0.095, zinc, bearing);
    disk(
      t + '注油嘴',
      0.145,
      0.135,
      [x + s * 0.94, Y + 0.54, 0],
      brass,
      bearing,
    );
    disk(
      t + '油位镜框',
      0.235,
      0.085,
      [x + s * 0.94, Y, 0.497],
      steel,
      bearing,
      zAxis,
    );
    disk(
      t + '油位镜',
      0.166,
      0.014,
      [x + s * 0.94, Y, 0.545],
      brass,
      bearing,
      zAxis,
    );
  }
  detail.bearings(inlet, outlet);
  step('就位进出水段', '以两端轴承箱为基准，装入滚动轴承、轴套和机械密封。');

  group('stages', '04 · 四级中段与级间密封');
  let previous = inlet;
  const stages: string[] = [];
  for (let i = 0; i < 4; i++) {
    const x = -4.42 + i * 0.58,
      t = '第' + (i + 1) + '级';
    const stage = shaft(
      t + '中段泵壳',
      x,
      1.95,
      0.58,
      cast,
      previous,
      i ? 'parentW' : 'parentW-.26',
      i ? 'parentH' : '',
      'stack',
    );
    shaft(
      t + '环形加强筋',
      x,
      2.02,
      0.075,
      rim,
      stage,
      'parentW+.07',
      'parentH*.129310345',
    );
    shaft(t + '承口', x - 0.229, 2.135, 0.105, rim, stage, 'parentW+.185');
    shaft(t + '插口', x + 0.218, 2.135, 0.123, shadow, stage, 'parentW+.185');
    shaft(t + '密封分界', x + 0.28, 2.103, 0.02, zinc, stage, 'parentW+.153');
    previous = stage;
    stages.push(stage);
  }
  // Close the end housing onto the last stage so that changing the stage pitch moves it too.
  const cap = model.parts.find((p) => p.id === outlet)!;
  cap.relation = { type: 'stack', parentId: previous };
  cap.position = [0, 0, 0];
  cap.formulas = { w: 'parentW+.26', d: 'parentW+.26' };
  group('ties', '05 · 贯穿拉杆与锁紧件');
  [44, 136, 180, 224, 270, 316].forEach((deg, index) => {
    // Keep the front suction and vertical discharge clear.
    const i = seq(index + 1),
      a = deg * R;
    const y = Y + 1.13 * Math.cos(a),
      z = 1.13 * Math.sin(a);
    const rod = disk(
      '穿心拉杆 ' + i,
      0.087,
      4.6,
      [-3.55, y, z],
      steel,
      inlet,
      xAxis,
    );
    for (const k of [-1, 1]) {
      const t = (k === 1 ? '右' : '左') + i;
      const pad = disk(
        '端面垫圈 ' + t,
        0.196,
        0.037,
        [-3.55 + k * 2.1185, y, z],
        dark,
        rod,
        xAxis,
      );
      disk(
        '锁紧螺帽 ' + t,
        0.15,
        0.114,
        [-3.55 + k * 2.194, y, z],
        light,
        pad,
        xAxis,
        'parentW-.046',
      );
    }
  });
  stages.forEach((id, i) => detail.stage(id, i + 1, -4.42 + i * 0.58));
  detail.ties();
  step(
    '合拢四级中段',
    '四组叶轮、扩压导叶和级间轴套沿轴排布。六根拉杆夹紧两端压板。',
  );

  function port(incoming: boolean) {
    const x = incoming ? -5.14 : -1.96,
      t = incoming ? '吸入' : '压出',
      rot = incoming ? zAxis : up;
    const point = (l: number, u = 0, v = 0): Vec3 =>
      incoming ? [x + u, Y + v, l] : [x + u, Y + l, v];
    const parent = incoming ? inlet : outlet,
      d = incoming ? 0.94 : 0.76,
      L = incoming ? 1.97 : 2.04;
    const neck = disk(t + '接管', d, 0.85, point(1.315), cast, parent, rot);
    disk(
      t + '根部圆台',
      d + 0.18,
      0.24,
      point(1.07),
      rim,
      neck,
      rot,
      'parentW+.18',
    );
    disk(
      t + '管颈箍',
      d + 0.135,
      0.14,
      point(1.705),
      shadow,
      neck,
      rot,
      'parentW+.135',
    );
    const flange = disk(
      t + '法兰',
      d + 0.66,
      0.195,
      point(L - 0.0975),
      rim,
      neck,
      rot,
      'parentW+.66',
    );
    const land = disk(
      t + '突面',
      d + 0.085,
      0.049,
      point(L + 0.0245),
      steel,
      flange,
      rot,
      'parentW-.575',
      '',
      'stack',
    );
    disk(
      t + '内孔衬圈',
      d - 0.125,
      0.008,
      point(L + 0.053),
      edge,
      land,
      rot,
      'parentW-.21',
      '',
      'stack',
    );
    disk(
      t + '流道唇口',
      d - 0.19,
      0.011,
      point(L + 0.0625),
      carbon,
      land,
      rot,
      'parentW-.275',
    );
    circle(8, 22.5, (i, c, s) => {
      const r = d / 2 + 0.188;
      const washer = disk(
        t + '法兰垫圈 ' + i,
        0.159,
        0.026,
        point(L + 0.013, r * c, r * s),
        shadow,
        flange,
        rot,
        '',
        '',
        'stack',
      );
      disk(
        t + '法兰螺栓 ' + i,
        0.117,
        0.085,
        point(L + 0.0685, r * c, r * s),
        light,
        washer,
        rot,
        'parentW-.042',
        '',
        'stack',
      );
    });
    return neck;
  }
  group('suction', '06 · 前向吸入口法兰');
  const suction = port(true);
  group('discharge', '07 · 上出水口法兰');
  const discharge = port(false);
  detail.ports(suction, discharge);
  step(
    '安装进出水法兰',
    '前向布置大口径吸入口，上方设置压出口，两处法兰各配八组紧固件。',
  );

  group('drive', '08 · 弹性联轴器');
  const axis = shaft('传动轴', 0.44, 0.36, 2.38, steel, outlet);
  for (const s of [-1, 1]) {
    const t = s === 1 ? '主动' : '从动';
    shaft(t + '半联轴套', 0.44 + s * 0.435, 0.61, 0.47, zinc, axis);
    const disc = shaft(
      t + '连接盘',
      0.44 + s * 0.168,
      1.008,
      0.155,
      steel,
      axis,
    );
    circle(6, 30, (i, c, v) =>
      disk(
        t + '销钉 ' + i,
        0.083,
        0.095,
        [0.44 + s * 0.285, Y + 0.404 * c, 0.404 * v],
        dark,
        disc,
        xAxis,
      ),
    );
  }
  shaft('弹性缓冲环', 0.44, 0.958, 0.19, carbon, axis);
  group('motorfeet', '09 · 电机支脚与垫铁');
  const motorBase = pedestals([2.46, 4.85], true);
  detail.coupling(axis);
  step(
    '找正联轴器',
    '对齐两侧轴套和销钉盘，在盘间嵌入弹性环，留出电机安装位。',
  );
  group('motor', '10 · 电机机座与散热筋');
  const motor = shaft('电机定子外壳', 3.65, 2.42, 3.25, sea, motorBase);
  for (const s of [-1, 1]) {
    const t = s === 1 ? '风扇端' : '驱动端';
    const lip = shaft(
      t + '止口',
      3.65 + s * 1.598,
      2.66,
      0.134,
      teal,
      motor,
      'parentW+.24',
    );
    shaft(t + '端盖', 3.65 + s * 1.745, 2.46, 0.17, deep, lip, 'parentW-.2');
    shaft(t + '轴肩', 3.65 + s * 1.898, 1.82, 0.164, sea, lip);
  }
  shaft('驱动侧轴承压盖', 1.605, 1.09, 0.21, deep, motor);
  circle(32, 5.625, (i, c, s, angle) => {
    const r = 1.292;
    box(
      '轴向散热筋 ' + i,
      [2.994, 0.211, 0.064],
      [3.65, Y + c * r, s * r],
      teal,
      motor,
      [angle, 0, 0],
      { w: 'parentH-.256' },
    );
  });
  detail.motor(motor);
  step(
    '装配电机机座',
    '装入转子、鼠笼导条和定子绕组，装好端盖和 32 条轴向散热筋。',
  );

  group('fan', '11 · 尾部冷却与防护网');
  const fan = shaft('风扇防护筒', 5.83, 2.51, 0.71, sea, motor, 'parentW+.09');
  shaft('风罩收边', 6.148, 2.57, 0.117, teal, fan, 'parentW+.06');
  shaft('风罩端面', 6.227, 2.375, 0.064, deep, fan, 'parentW-.135');
  const vent = shaft(
    '进风暗腔',
    6.265,
    2.119,
    0.038,
    carbon,
    fan,
    'parentW-.391',
  );
  for (let j = -7; j <= 7; j++) {
    const dy = j * 0.135;
    box(
      '风罩横栅 ' + seq(j + 8),
      [0.045, 0.041, 2 * Math.sqrt(1.065 ** 2 - dy ** 2)],
      [6.302, Y + dy, 0],
      sea,
      vent,
    );
  }
  for (const z of [-0.61, 0, 0.61])
    box(
      '格栅加强条 ' + z,
      [0.04, 2 * Math.sqrt(1.06 ** 2 - z * z), 0.047],
      [6.333, Y, z],
      deep,
      vent,
    );
  shaft('风罩中心盖', 6.375, 0.56, 0.082, teal, vent);
  shaft('端徽底圈', 6.423, 0.394, 0.025, steel, vent);
  shaft('端徽', 6.44, 0.312, 0.025, deep, vent);
  circle(8, 22.5, (i, c, s) =>
    disk(
      '罩壳螺钉 ' + i,
      0.078,
      0.052,
      [6.28, Y + 1.124 * c, 1.124 * s],
      zinc,
      fan,
      xAxis,
    ),
  );
  detail.cooling(fan);
  step('封装风扇端', '将冷却风叶和轮毂装上尾轴，再合拢带通风格栅的风罩。');

  group('terminal', '12 · 接线盒与电缆格兰头');
  const foot = box(
    '接线盒座',
    [1.1, 0.44, 0.92],
    [3.3, 3.439, 0.04],
    deep,
    motor,
  );
  const terminal = box(
    '接线箱体',
    [1.405, 0.594, 1.17],
    [3.3, 3.956, 0.04],
    sea,
    foot,
    up,
    { w: 'parentW+.305', d: 'parentD+.25' },
    'stack',
  );
  const gasket = box(
    '箱盖密封线',
    [1.46, 0.048, 1.22],
    [3.3, 4.277, 0.04],
    carbon,
    terminal,
    up,
    { w: 'parentW+.055', d: 'parentD+.05' },
    'stack',
  );
  const cover = box(
    '接线箱盖',
    [1.51, 0.112, 1.27],
    [3.3, 4.357, 0.04],
    teal,
    gasket,
    up,
    { w: 'parentW+.05', d: 'parentD+.05' },
    'stack',
  );
  for (const a of [-1, 1])
    for (const b of [-1, 1])
      disk(
        '箱盖螺钉 ' + a + ',' + b,
        0.088,
        0.043,
        [3.3 + 0.63 * a, 4.4345, 0.04 + 0.508 * b],
        light,
        cover,
        up,
        '',
        '',
        'stack',
      );
  for (const a of [-1, 1]) {
    const x = 3.3 + 0.33 * a;
    const nut = disk(
      '电缆锁母 ' + a,
      0.322,
      0.125,
      [x, 3.93, 0.676],
      zinc,
      terminal,
      zAxis,
    );
    const gland = disk(
      '格兰接头 ' + a,
      0.252,
      0.146,
      [x, 3.93, 0.8115],
      steel,
      nut,
      zAxis,
      'parentW-.07',
      '',
      'stack',
    );
    const sleeve = disk(
      '压紧套 ' + a,
      0.283,
      0.095,
      [x, 3.93, 0.932],
      dark,
      gland,
      zAxis,
      'parentW+.031',
      '',
      'stack',
    );
    disk(
      '密封芯 ' + a,
      0.155,
      0.036,
      [x, 3.93, 0.9975],
      carbon,
      sleeve,
      zAxis,
      'parentW-.128',
      '',
      'stack',
    );
  }
  const lifting = disk('吊耳底座', 0.358, 0.27, [4.64, 3.458, 0], deep, motor);
  ring('电机起吊环', 0.456, 0.102, [4.64, 3.728, 0], zinc, lifting, zAxis);
  const plate = box(
    '电机铭牌',
    [1.1, 0.424, 0.054],
    [3.66, Y, 1.405],
    steel,
    motor,
  );
  box('铭牌色带', [0.262, 0.327, 0.013], [3.304, Y, 1.438], deep, plate);
  for (let j = 0; j < 4; j++)
    box(
      '铭牌刻线 ' + j,
      [j === 3 ? 0.401 : 0.541, 0.027, 0.014],
      [j === 3 ? 3.742 : 3.812, Y + 0.114 - j * 0.076, 1.438],
      edge,
      plate,
    );
  detail.electrical(terminal, plate);
  step(
    '安装电气附件',
    '在机座上方装入接线箱、双电缆接头和吊环，正面固定铭牌。',
  );

  group('guard', '13 · 分体式安全护罩');
  // Split canopy with a row of exposed inspection slots on the visible skirt.
  const hood = shaft('联轴器圆弧罩', 0.44, 1.48, 1.64, orange, axis);
  for (const s of [-1, 1]) {
    const t = front(s);
    const skirt = box(
      t + '罩裙',
      [1.638, 0.995, 0.087],
      [0.44, 1.65, s * 0.696],
      orange,
      hood,
      up,
      { w: 'parentH-.002' },
    );
    box(
      t + '折边',
      [1.71, 0.081, 0.195],
      [0.44, 1.158, s * 0.744],
      amber,
      skirt,
      up,
      { w: 'parentW+.072' },
    );
    for (let j = 0; j < 8; j++)
      box(
        t + '检查槽 ' + seq(j + 1),
        [0.079, 0.41, 0.014],
        [-0.138 + 0.165 * j, 1.68, s * 0.742],
        rust,
        skirt,
        [0, 0, -12],
      );
    for (const k of [-1, 1]) {
      const x = 0.44 + k * 0.689;
      const strut = box(
        t + '支柱 ' + k,
        [0.104, 0.756, 0.115],
        [x, 0.778, s * 0.723],
        edge,
        skirt,
      );
      box(
        t + '支脚 ' + k,
        [0.259, 0.074, 0.396],
        [x, 0.437, s * 0.816],
        dark,
        strut,
      );
      disk(
        t + '支脚螺钉 ' + k,
        0.094,
        0.054,
        [x, 0.501, s * 0.932],
        steel,
        strut,
      );
      disk(
        t + '罩裙铆钉 ' + k,
        0.077,
        0.035,
        [x, 1.995, s * 0.75],
        light,
        skirt,
        zAxis,
      );
    }
    shaft(
      t + '护罩加强圈',
      0.44 + s * 0.753,
      1.541,
      0.071,
      amber,
      hood,
      'parentW+.061',
    );
  }
  detail.guard(hood);
  step(
    '封闭联轴器',
    '弧形护罩覆盖旋转部件。两侧折边和四根支柱将其固定在撬座上。',
  );

  group('meter', '14 · 引压管与机械压力表');
  const tap = disk(
    '引压接头',
    0.194,
    0.235,
    [-1.96, 3.585, 0.455],
    brass,
    discharge,
    zAxis,
  );
  const pipe = disk(
    '引压横管',
    0.082,
    0.63,
    [-1.96, 3.585, 0.874],
    steel,
    tap,
    zAxis,
  );
  solid(
    'sphere',
    '引压弯头',
    [0.124, 0.124, 0.124],
    [-1.96, 3.585, 1.179],
    steel,
    pipe,
  );
  const riser = disk(
    '引压立管',
    0.082,
    0.573,
    [-1.96, 3.867, 1.179],
    steel,
    pipe,
  );
  disk('仪表针阀', 0.177, 0.208, [-1.96, 3.936, 1.179], brass, riser);
  disk('阀杆', 0.089, 0.238, [-1.8, 3.936, 1.179], steel, riser, xAxis);
  disk('阀柄', 0.236, 0.063, [-1.671, 3.936, 1.179], rust, riser, xAxis);
  disk('仪表活接', 0.194, 0.153, [-1.96, 4.143, 1.179], zinc, riser);
  const gauge = disk(
    '压力表壳',
    0.814,
    0.214,
    [-1.96, 4.559, 1.179],
    dark,
    riser,
    zAxis,
  );
  const bezel = disk(
    '表框',
    0.822,
    0.089,
    [-1.96, 4.559, 1.33],
    steel,
    gauge,
    zAxis,
    'parentW+.008',
    '',
    'stack',
  );
  const dial = disk(
    '白瓷表盘',
    0.715,
    0.021,
    [-1.96, 4.559, 1.385],
    '#f5f3e7',
    bezel,
    zAxis,
    'parentW-.107',
    '',
    'stack',
  );
  for (let j = 0; j < 13; j++) {
    const a = -132 + j * 22;
    box(
      '压力刻度 ' + seq(j + 1),
      [j % 3 === 0 ? 0.028 : 0.017, j % 3 === 0 ? 0.076 : 0.047, 0.012],
      [
        -1.96 + 0.295 * Math.sin(a * R),
        4.559 + 0.295 * Math.cos(a * R),
        1.4015,
      ],
      j > 10 ? rust : dark,
      dial,
      [0, 0, -a],
    );
  }
  box(
    '指针',
    [0.028, 0.32, 0.019],
    [-1.9, 4.639, 1.417],
    '#bf3a22',
    dial,
    [0, 0, -36.87],
  );
  disk('指针轴帽', 0.092, 0.041, [-1.96, 4.559, 1.436], dark, dial, zAxis);
  detail.instrument(dial, riser);
  step(
    '接通压力监测',
    '接入取压阀、细分刻度表头和轴封冲洗管。切换「内构」检查完整传动链。',
  );

  return project;
}
