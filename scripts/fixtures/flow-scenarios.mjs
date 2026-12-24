// Standalone engineering regression projects. Not part of the two-example shipping library.
import assert from 'node:assert/strict';
import { pumpCase, radialCase } from '../../lib/primitive-cases.ts';
import {
  makePart,
  resolveParts,
  createProject,
} from '../../lib/primitive-model.ts';
import {
  ordered,
  evaluateFlow,
  patchNode,
  replayFlow,
} from '../../lib/model-flow.ts';
import { envelope } from '../../lib/design-study.ts';

const dark = '#344653',
  alloy = '#96abb2',
  gold = '#e3a54a',
  blue = '#327b91',
  white = '#e3e1d3',
  ink = '#182a32',
  wood = '#bd8550',
  mint = '#4ea592',
  red = '#d25f42';
const part = (
  name,
  size,
  position,
  color,
  kind = 'box',
  rotation = [0, 0, 0],
  parent,
) =>
  makePart(kind, {
    id: name,
    name,
    size,
    position,
    color,
    rotation,
    relation: parent ? { type: 'attach', parentId: parent } : null,
    surface: { finish: color === alloy ? 'polished' : 'satin' },
  });
const disk = (name, d, h, p, c, axis = 'y', parent) =>
  part(
    name,
    [d, h, d],
    p,
    c,
    'cylinder',
    axis === 'z' ? [90, 0, 0] : axis === 'x' ? [0, 0, -90] : [0, 0, 0],
    parent,
  );
const box = (name, w, h, d, p, c, parent) =>
  part(name, [w, h, d], p, c, 'box', [0, 0, 0], parent);
const torus = (name, d, h, p, c) => part(name, [d, h, d], p, c, 'torus');
const above = (p, id) => ({ ...p, relation: { type: 'stack', parentId: id } });
const input = (from = 'v', metric = 'value', gain = 1, offset = 0) => ({
  from,
  metric,
  gain,
  offset,
});
const knob = (name, value) => ({
  id: 'v',
  kind: 'number',
  name,
  fields: { value },
});
const src = (id, name, ...parts) => ({
  id,
  name,
  kind: 'source',
  asset: {
    name,
    parts,
    groups: [{ id, name, partIds: parts.map((p) => p.id) }],
  },
});
const solid = (id, name, x, y, z, color, shape = 'box') => ({
  id,
  name,
  kind: 'solid',
  shape,
  color,
  fields: { x, y, z },
});
const op = (id, kind, name, a, fields, rest = {}) => ({
  id,
  kind,
  name,
  a,
  fields,
  ...rest,
});
const array = (id, name, a, axis, count, pitch, circular = false) =>
  op(id, 'array', name, a, { count, pitch }, { axis, circular });
const merge = (id, name, a, b, axis = 1, gap = 0, align = 'stack') =>
  op(id, 'merge', name, a, align === 'overlay' ? {} : { gap }, {
    b,
    axis,
    align,
  });
const stretch = (id, name, a, p, axis = 1) =>
  op(id, 'stretch', name, a, { value: input() }, { scope: 'p:' + p, axis });
const by = (m, name) => m.parts.find((p) => p.name === name);
const count = (m, pattern) =>
  m.parts.filter((p) => pattern.test(p.name)).length;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' ≠ ' + b);
const full = (c) => c.project.snapshots.at(-1).model;
const scenarios = [];
function scenario(id, category, title, check, base, target, nodes, verify) {
  nodes.find((n) => n.id === 'v').range = {
    min: Math.min(base, target),
    max: Math.max(base, target),
    integer: Number.isInteger(base) && Number.isInteger(target),
  };
  const output = {
    id: 'out',
    kind: 'output',
    category,
    a: nodes.at(-1).id,
    name: title,
  };
  const graph = {
    version: 1,
    nodes: [...nodes, output],
    positions: {},
    output: 'out',
  };
  const levels = new Map(),
    rows = new Map();
  for (const node of ordered(graph.nodes)) {
    const parents = [
      node.a,
      node.b,
      ...Object.values(node.fields ?? {}).map((v) => v?.from),
    ].filter(Boolean);
    const level = Math.max(0, ...parents.map((p) => levels.get(p) + 1));
    const row = rows.get(level) ?? 0;
    graph.positions[node.id] = { x: level * 276, y: row * 246 };
    levels.set(node.id, level);
    rows.set(level, row + 1);
    if (node.asset)
      node.asset = {
        ...node.asset,
        design: { ...node.asset.design, category },
      };
  }
  scenarios.push({ id, category, title, check, base, target, graph, verify });
}
export { scenarios };
export function runScenario(s) {
  const project = createProject(s.title);
  const initial = patchNode(s.graph, 'v', { fields: { value: s.base } });
  const before = evaluateFlow(initial, project);
  const after = evaluateFlow(s.graph, project);
  for (const [values, v] of [
    [before, s.base],
    [after, s.target],
  ]) {
    for (const [id, r] of values)
      assert.equal(r.error, undefined, s.id + ' ' + id + ' ' + r.error);
    const output = values.get('out');
    const world = resolveParts(output.model.parts);
    s.verify({ model: output.model, world, frame: envelope(world), v, values });
  }
  assert.notDeepEqual(before.get('out').model, after.get('out').model);
  const document = replayFlow(s.graph, project, project.snapshots[0]);
  return { document, after: after.get('out'), before: before.get('out') };
}

// 01 Industrial: real multi-stage pump and radial-engine constraint solvers.
scenario(
  '01A',
  'machine',
  'M4 · 变级输送泵',
  '吸入端固定；每增加一级，压出端前移 0.58 u，增加 131 个素体和一组叶轮与导叶。',
  4,
  6,
  [
    { kind: 'source', id: 'a', name: '四级泵基准', asset: full(pumpCase) },
    knob('泵级数', 6),
    op(
      'p',
      'control',
      '重排中段和支承',
      'a',
      { value: input() },
      { driver: 'stage-count' },
    ),
  ],
  ({ model, world, v }) => {
    near(find(world, '吸入段铸壳').position[0], -5.14);
    near(find(world, '压出段铸壳').position[0], -1.96 + (v - 4) * 0.58);
    assert.equal(world.length, 2160 + 131 * (v - 4));
    assert.equal(count(model, /^第\d+级叶轮轮毂$/), v);
    assert.equal(count(model, /扩压导叶 /), 55 * v);
    near(find(world, '穿心拉杆 01').size[1], 4.6 + (v - 4) * 0.58);
  },
);
function find(parts, name) {
  return parts.find((p) => p.name === name);
}
scenario(
  '01B',
  'machine',
  'R9 · 九缸散热片重排',
  '九缸总片数等于每缸片数 × 9；每组首末片中心距固定。',
  18,
  12,
  [
    { kind: 'source', id: 'a', name: '九缸装配体', asset: full(radialCase) },
    knob('每缸片数', 12),
    op(
      'p',
      'control',
      '逐缸重算片距',
      'a',
      { value: input() },
      { driver: 'repeat' },
    ),
  ],
  ({ model, v }) => {
    assert.equal(count(model, / · 散热片 /), 9 * v);
    for (let i = 1; i <= 9; i++) {
      const fins = model.parts.filter((p) =>
        p.name.startsWith('气缸 ' + i + ' · 散热片 '),
      );
      assert.equal(fins.length, v);
      near(fins.at(-1).position[1] - fins[0].position[1], 0.9214);
    }
  },
);

// 02 Transport: drivetrain spacing and a sliding perception mast.
scenario(
  '02A',
  'transport',
  'AGV · 双轴差速底盘',
  '两根车轴中心距跟随轴距参数；四个轮毂各自与轮胎同轴。',
  2.4,
  3.2,
  [
    knob('轴距', 3.2),
    src(
      'w',
      '单轮总成',
      disk('轮胎', 0.92, 0.38, [0, 0.46, 0], ink, 'z'),
      disk('铝轮毂', 0.58, 0.4, [0, 0, 0], alloy, 'y', '轮胎'),
      disk('轮心', 0.24, 0.44, [0, 0, 0], gold, 'y', '轮胎'),
    ),
    array('ax', '成对车轮', 'w', 2, 2, 2.42),
    array('axles', '双轴定位', 'ax', 0, 2, input()),
    solid('deck', '底盘托板', input('v', 'value', 1, 1), 0.4, 2, blue),
    merge('body', '落座车架', 'axles', 'deck', 1, -0.36),
  ],
  ({ world, v }) => {
    const tyres = world.filter((p) => p.name.endsWith('轮胎'));
    assert.equal(tyres.length, 4);
    near(
      Math.max(...tyres.map((t) => t.position[0])) -
        Math.min(...tyres.map((t) => t.position[0])),
      v,
    );
    for (const t of tyres)
      assert.ok(
        world.some(
          (p) =>
            p.name.endsWith('铝轮毂') &&
            p.rotation.every((a, i) => Math.abs(a - t.rotation[i]) < 1e-6) &&
            p.position.every((x, i) => Math.abs(x - t.position[i]) < 1e-6),
        ),
      );
  },
);
scenario(
  '02B',
  'transport',
  '巡检机器人 · 升降云台',
  '升降立柱底面保持在 0.55 u，镜头和云台跟随柱顶。',
  1.8,
  3,
  [
    knob('立柱行程', 3),
    src(
      'body',
      '巡检底座',
      box('底盘', 2, 0.45, 1.5, [0, 0.275, 0], dark),
      box('安装面', 1.1, 0.05, 1.1, [0, 0.525, 0], gold),
    ),
    src(
      'post',
      '伸缩桅杆',
      disk('桅杆', 0.24, 1.8, [0, 0.9, 0], alloy),
      above(disk('转座', 0.7, 0.2, [0, 0, 0], dark), '桅杆'),
      above(box('相机', 1, 0.54, 0.5, [0, 0, 0], white), '转座'),
      disk('光学镜头', 0.32, 0.15, [0, 0, 0.3], ink, 'z', '相机'),
    ),
    stretch('rise', '桅杆升降', 'post', '桅杆'),
    merge('combo', '安装云台', 'body', 'rise'),
  ],
  ({ world, v }) => {
    const mast = world.find((p) => p.name.endsWith('桅杆'));
    near(mast.position[1] - v / 2, 0.55);
    near(
      world.find((p) => p.name.endsWith('光学镜头')).position[1],
      0.55 + v + 0.47,
    );
  },
);

// 03 Architecture: modular spans and operative louvers.
scenario(
  '03A',
  'architecture',
  '钢结构厂房 · 柱网扩跨',
  '排架按 6 u 中心距扩展，屋面长度取排架外廓再加两端各 0.4 u。',
  3,
  5,
  [
    knob('排架榀数', 5),
    src(
      'truss',
      '门式排架',
      ...[-1, 1].map((k) =>
        box('边柱' + k, 0.36, 4.5, 0.36, [0, 2.25, 3 * k], dark),
      ),
      box('横梁', 0.36, 0.45, 6.4, [0, 4.725, 0], alloy),
    ),
    array('grid', '纵向柱网', 'truss', 0, input(), 6),
    solid('roof', '通长屋面', input('grid', 'width', 1, 0.8), 0.22, 7, blue),
    merge('shell', '支承屋面', 'grid', 'roof'),
  ],
  ({ model, world, v }) => {
    assert.equal(count(model, /边柱/), 2 * v);
    near(
      world.find((p) => p.name.endsWith('通长屋面')).size[0],
      (v - 1) * 6 + 1.16,
    );
  },
);
scenario(
  '03B',
  'architecture',
  '立面遮阳 · 百叶角度',
  '叶片统一转角；检查相邻叶片投影净距，外框不随转角转动。',
  10,
  38,
  [
    knob('开启角', 38),
    src(
      'blade',
      '铝型材叶片',
      box('遮阳叶片', 5, 0.055, 0.48, [0, 0, 0], mint),
    ),
    op('angle', 'rotate', '叶片转轴', 'blade', { value: input() }, { axis: 0 }),
    array('row', '竖向百叶', 'angle', 1, 9, 0.46),
    src(
      'frame',
      '窗框',
      ...[-1, 1].flatMap((k) => [
        box('边框' + k, 0.15, 4.22, 0.28, [2.59 * k, 1.84, 0], dark),
        box('横框' + k, 5.3, 0.13, 0.26, [0, 1.84 + 2.05 * k, 0], dark),
      ]),
    ),
    merge('screen', '保留框体位置', 'row', 'frame', 0, 0, 'overlay'),
  ],
  ({ world, v, values }) => {
    near(
      values.get('angle').frame.size[1],
      0.055 * Math.cos((v * Math.PI) / 180) +
        0.48 * Math.sin((v * Math.PI) / 180),
    );
    assert.ok(values.get('angle').frame.size[1] < 0.46);
    near(world.find((p) => p.name.endsWith('横框1')).rotation[0], 0);
  },
);

// 04 Furniture: controlled clearances and independent worktop variants.
scenario(
  '04A',
  'furniture',
  '档案柜 · 多层层板',
  '柜体总净高固定 4 u；均布层板后的实际间距等于 4 ÷ 分格数。',
  4,
  7,
  [
    knob('分格数', 7),
    src('plank', '水平板件', box('层板', 3, 0.065, 1.4, [0, 0, 0], wood)),
    array('shelves', '层板定位', 'plank', 1, input('v', 'value', 1, 1), {
      ...input('v', 'value', 4),
      inverse: true,
    }),
    src(
      'sides',
      '柜体边框',
      ...[-1, 1].map((k) =>
        box('侧板' + k, 0.09, 4.07, 1.4, [1.545 * k, 2, 0], dark),
      ),
      box('背板', 3, 4, 0.05, [0, 2, -0.725], alloy),
    ),
    merge('cabinet', '装配侧板', 'shelves', 'sides', 0, 0, 'overlay'),
  ],
  ({ model, values, v }) => {
    assert.equal(count(model, /层板/), v + 1);
    near(values.get('shelves').frame.size[1], 4.065);
  },
);
scenario(
  '04B',
  'furniture',
  '升降工作台 · 双支脚',
  '一根参数线同时控制两侧桌腿；台面高度随之更新，脚底始终接地。',
  2.2,
  3.25,
  [
    knob('支撑净高', 3.25),
    src('leg', '钢制立柱', box('支腿', 0.22, 2.2, 0.36, [0, 1.1, 0], dark)),
    stretch('height', '立柱定长', 'leg', '支腿'),
    array('pair', '左右支腿', 'height', 0, 2, 3.8),
    solid('desk', '橡木台面', 5, 0.18, 2, wood),
    merge('table', '台面就位', 'pair', 'desk'),
  ],
  ({ frame, v }) => {
    near(frame.min[1], 0);
    near(frame.max[1], v + 0.18);
  },
);

// 05 Consumer electronics: biased stacks and fixture light distribution.
scenario(
  '05A',
  'electronics',
  '机架电源 · 散热鳍片',
  '外壳宽度由散热排总宽加 0.5 u 的两侧合计余量确定。',
  8,
  14,
  [
    knob('鳍片数量', 14),
    src('fin', '散热鳍片', box('鳍片', 0.055, 0.54, 1.75, [0, 0.27, 0], alloy)),
    array('cool', '等距散热排', 'fin', 0, input(), 0.18),
    solid('base', '铝制外壳', input('cool', 'width', 1, 0.5), 0.72, 2.1, dark),
    merge('power', '固定散热排', 'base', 'cool'),
    src(
      'controls',
      '电源控制区',
      disk('状态灯', 0.13, 0.06, [0.45, 0.36, 1.07], mint, 'z'),
      box('电源拨键', 0.34, 0.24, 0.09, [-0.45, 0.36, 1.07], red),
    ),
    merge('assembly', '安装前面板', 'power', 'controls', 1, 0, 'overlay'),
  ],
  ({ world, frame, v }) => {
    near(frame.size[0], (v - 1) * 0.18 + 0.055 + 0.5);
    assert.equal(world.filter((p) => p.name.endsWith('鳍片')).length, v);
  },
);
scenario(
  '05B',
  'electronics',
  '机器视觉 · 环形照明',
  '灯珠沿光轴等分，变更光环半径时保持 16 个发光中心。',
  1.15,
  1.52,
  [
    knob('布光半径', 1.52),
    src(
      'led',
      '光源模组',
      disk('灯珠', 0.26, 0.08, [0, 0, 0], gold),
      disk('透镜', 0.2, 0.06, [0, 0.065, 0], white),
    ),
    array('light', '环形布光', 'led', 1, 16, input(), true),
    src(
      'housing',
      '照明壳体',
      disk('灯板', 3.6, 0.24, [0, 0, 0], dark),
      disk('镜筒', 1.53, 1.04, [0, 0.25, 0], ink),
      disk('镜片', 1.26, 0.09, [0, 0.8, 0], blue),
    ),
    merge('ring', '光源与镜筒', 'housing', 'light', 1, -0.725),
  ],
  ({ world, v }) => {
    const leds = world.filter((p) => p.name.endsWith('灯珠'));
    assert.equal(leds.length, 16);
    for (const p of leds) near(Math.hypot(p.position[0], p.position[2]), v);
  },
);

// 06 Wearable products: strap fixture pitch and optical frame width.
scenario(
  '06A',
  'wearable',
  '运动腕带 · 调节扣位',
  '扣位中心跨度固定为 2.4 u，沿带长改变扣位数量并重算节距。',
  5,
  9,
  [
    knob('扣位个数', 9),
    src(
      'strap',
      '表带',
      box('柔性带体', 4, 0.14, 1.1, [0, 0, 0], mint),
      box('带扣边框', 0.2, 0.22, 1.18, [-1.9, 0, 0], alloy),
    ),
    src(
      'pin',
      '扣位标记',
      disk('定位暗面', 0.16, 0.025, [0, 0, 0], ink),
      torus('衬圈', 0.212, 0.04, [0, 0.015, 0], alloy),
    ),
    op('spaces', 'number', '扣位间隔数', undefined, {
      value: input('v', 'value', 1, -1),
    }),
    array('holes', '扣位排布', 'pin', 0, input(), {
      ...input('spaces', 'value', 2.4),
      inverse: true,
    }),
    merge('band', '扣位贴合', 'strap', 'holes', 1, -0.03),
  ],
  ({ world, v }) => {
    const marks = world.filter((p) => p.name.endsWith('定位暗面'));
    assert.equal(marks.length, v);
    near(marks.at(-1).position[0] - marks[0].position[0], 2.4);
    near(marks[1].position[0] - marks[0].position[0], 2.4 / (v - 1));
  },
);
scenario(
  '06B',
  'wearable',
  '光学镜架 · 双镜圈间距',
  '两个镜圈保持等径，鼻梁连接长度随镜心距变化。',
  2.45,
  2.8,
  [
    knob('镜心距', 2.8),
    src(
      'lens',
      '镜圈组件',
      part('镜圈', [2.16, 0.15, 2.16], [0, 0, 0], dark, 'torus', [90, 0, 0]),
      disk('镜片', 1.78, 0.055, [0, 0, 0], blue, 'z'),
    ),
    array('eyes', '双侧镜圈', 'lens', 0, 2, input()),
    solid('bridge', '鼻梁', input('v', 'value', 1, -1.95), 0.12, 0.2, gold),
    op('place', 'move', '鼻梁定位', 'bridge', {
      x: input('v', 'value', 0.5),
      y: 0.12,
      z: 0,
    }),
    merge('frame', '组合镜架', 'eyes', 'place', 0, 0, 'overlay'),
  ],
  ({ world, v }) => {
    const p = world.find((p) => p.name.endsWith('鼻梁'));
    near(p.size[0], v - 1.95);
    near(p.position[0], v / 2);
    assert.equal(world.filter((p) => p.name.endsWith('镜圈')).length, 2);
  },
);

// 07 Packaging: matching a closure and sizing a rectangular tray.
scenario(
  '07A',
  'vessel',
  '化妆品罐 · 封盖配合',
  '盖径比罐体外径大 0.12 u；保持圆截面同轴及端面配合。',
  1.9,
  2.65,
  [
    knob('罐体外径', 2.65),
    solid('jar', '罐身', input(), 2.1, input(), mint, 'cylinder'),
    solid(
      'lid',
      '旋盖',
      input('jar', 'width', 1, 0.12),
      0.42,
      input('jar', 'depth', 1, 0.12),
      gold,
      'cylinder',
    ),
    merge('close', '封口', 'jar', 'lid'),
  ],
  ({ world, v }) => {
    const lid = world.find((p) => p.name.endsWith('旋盖'));
    near(lid.size[0], v + 0.12);
    near(lid.size[2], lid.size[0]);
    near(lid.position[1] - 0.21, 2.1);
  },
);
scenario(
  '07B',
  'vessel',
  '冷链周转 · 双排瓶托',
  '每列两瓶，托板长宽均在瓶组外廓上增加双侧 0.15 u 余量。',
  3,
  5,
  [
    knob('瓶组列数', 5),
    src(
      'bottle',
      '单瓶',
      disk('瓶身', 0.86, 1.5, [0, 0.75, 0], blue),
      disk('瓶颈', 0.47, 0.3, [0, 1.65, 0], blue),
      disk('封帽', 0.55, 0.2, [0, 1.9, 0], white),
    ),
    array('row', '排瓶', 'bottle', 0, input(), 1),
    array('lot', '双排', 'row', 2, 2, 1.1),
    solid(
      'pan',
      '内托',
      input('lot', 'width', 1, 0.3),
      0.12,
      input('lot', 'depth', 1, 0.3),
      dark,
    ),
    merge('package', '落入托盘', 'pan', 'lot'),
  ],
  ({ model, frame, v }) => {
    assert.equal(count(model, /瓶身/), 2 * v);
    near(frame.size[0], v - 1 + 0.86 + 0.3);
    near(frame.size[2], 1.1 + 0.86 + 0.3);
  },
);

// 08 Creative geometry: articulated shape interpolation and a radial kinetic sculpture.
scenario(
  '08A',
  'creative',
  '展陈雕塑 · 两态插值',
  '同构造型以一个权重控制高宽比例、朝向和色彩；不复制部件。',
  0.2,
  0.75,
  [
    knob('姿态权重', 0.75),
    src(
      'low',
      '低姿',
      disk('展台', 2, 0.25, [0, 0.125, 0], dark),
      above(box('雕塑主体', 1.9, 1.6, 0.55, [0, 0, 0], blue), '展台'),
      above(disk('冠部', 0.58, 0.3, [0, 0, 0], alloy), '雕塑主体'),
    ),
    src(
      'tall',
      '高姿',
      disk('展台', 2, 0.25, [0, 0.125, 0], dark),
      above(
        part('雕塑主体', [0.74, 3.5, 0.55], [0, 0, 0], red, 'box', [0, 70, 0]),
        '展台',
      ),
      above(disk('冠部', 0.58, 0.3, [0, 0, 0], gold), '雕塑主体'),
    ),
    op(
      'shape',
      'merge',
      '造型插值',
      'low',
      { weight: input() },
      { b: 'tall', align: 'blend' },
    ),
  ],
  ({ model, world, v }) => {
    near(by(model, '雕塑主体').size[1], 1.6 + 1.9 * v);
    near(by(model, '雕塑主体').rotation[1], 70 * v);
    near(find(world, '冠部').position[1], 2 + 1.9 * v);
    assert.equal(model.parts.length, 3);
  },
);
scenario(
  '08B',
  'creative',
  '动感装置 · 放射叶片',
  '绕中心轴环排，叶数改变时径向距离保持不变。',
  7,
  13,
  [
    knob('叶片数量', 13),
    src(
      'blade',
      '折面单元',
      part('装饰叶片', [1.68, 0.2, 0.45], [0, 0, 0], red, 'box', [35, 0, 0]),
    ),
    array('sun', '等角展开', 'blade', 1, input(), 1.65, true),
    src(
      'hub',
      '轴心装饰',
      disk('轮心', 1.82, 0.45, [0, 0, 0], gold),
      disk('凸台', 0.84, 0.62, [0, 0, 0], dark),
    ),
    merge('piece', '轮心合成', 'sun', 'hub', 0, 0, 'overlay'),
  ],
  ({ world, v }) => {
    const blades = world.filter((p) => p.name.endsWith('装饰叶片'));
    assert.equal(blades.length, v);
    for (const p of blades)
      near(Math.hypot(p.position[0], p.position[2]), 1.65);
  },
);

// 09 General: extract a mounted subassembly, then reuse it; a shared gauge.
const clamp = src(
  'jig',
  '装配夹具',
  box('基准板', 4, 0.2, 2, [0, 0, 0], dark),
  box('滑座', 0.6, 0.3, 1, [0.35, 0.25, 0], alloy, '基准板'),
  disk('销柱', 0.23, 0.6, [0, 0.45, 0], gold, 'y', '滑座'),
);
clamp.asset.groups.push({
  id: 'mount',
  name: '滑座与销柱',
  partIds: ['滑座', '销柱'],
});
scenario(
  '09A',
  'general',
  '模块夹具 · 拆分复用',
  '提取滑座组件，断开基板后世界姿态不变，复制件仍保留内部父子连接。',
  2,
  5,
  [
    knob('工位数量', 5),
    clamp,
    op('sub', 'extract', '提取滑座', 'jig', {}, { scope: 'g:mount' }),
    array('stations', '多工位夹具', 'sub', 0, input(), 0.8),
  ],
  ({ model, world, v }) => {
    assert.equal(model.parts.length, 2 * v);
    near(find(world, '滑座').position[0], 0.35);
    for (const p of model.parts.filter((p) => p.name.endsWith('销柱')))
      assert.ok(
        model.parts
          .find((a) => a.id === p.relation.parentId)
          ?.name.endsWith('滑座'),
      );
  },
);
scenario(
  '09B',
  'general',
  '通用支架 · 装配基准传递',
  '共享高度同时驱动支柱与侧方指示件，标记中心始终对齐柱顶。',
  1.5,
  3.2,
  [
    knob('基准高度', 3.2),
    src(
      'stand',
      '底座和支柱',
      box('方底座', 1.4, 0.2, 1.4, [0, 0.1, 0], dark),
      above(disk('标定柱', 0.4, 1.5, [0, 0, 0], alloy), '方底座'),
    ),
    stretch('column', '柱高调整', 'stand', '标定柱'),
    solid('cursor', '测量标记', 0.44, 0.1, 0.55, red),
    op('locate', 'move', '传递顶面标高', 'cursor', {
      x: 0.42,
      y: input('column', 'height', 1, -0.05),
      z: 0,
    }),
    merge('fixture', '装配基准件', 'column', 'locate', 1, 0, 'overlay'),
  ],
  ({ world, v }) => {
    const post = find(world, '标定柱'),
      marker = world.find((p) => p.name.endsWith('测量标记'));
    near(post.position[1] + v / 2, 0.2 + v);
    near(marker.position[1], 0.2 + v);
  },
);
