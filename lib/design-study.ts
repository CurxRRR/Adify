import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import type { DesignCategory, Model, Part, Vec3 } from './primitive-model';

type Profile = {
  title: string;
  pattern: RegExp;
  principle: string;
  focus: string;
  sequence: [string, string, string, string];
  packaging: string;
  split: boolean;
  forming: string;
  finish: string;
};

// These are design intents, not manufacturing certifications or inferred physical units.
export const profiles: Record<DesignCategory, Profile> = {
  machine: {
    title: '机械与工业装备',
    pattern:
      /发动机|曲轴|气缸|法兰|泵|齿轮|轴承|机床|减速|阀|机械|压缩机|engine|pump|valve|turbine|gearbox/i,
    principle: '先定轴线和基座，再围绕接口安排壳体、管路与紧固件。',
    focus: '轴距 · 回转直径 · 弯管半径',
    sequence: ['基座与轴线', '壳体与传动', '附件及管路', '紧固与检视'],
    packaging: '固定承载底面，保护轴端、接口和突出的仪表。',
    split: false,
    forming: '壳体与支座成形',
    finish: '检查配合面、轴线与可达性',
  },
  transport: {
    title: '交通与机器人',
    pattern:
      /机器人|轮式|车辆|汽车|探测车|无人机|底盘|飞行器|船舶|rover|robot|drone|vehicle|car\b/i,
    principle: '以底盘和运动轴为基准，保持左右对称与关节活动空间。',
    focus: '轮距 · 轴距 · 关节角',
    sequence: ['定位骨架', '安装运动件', '布置传感与外壳', '核对运动间隙'],
    packaging: '约束活动件，分隔突出传感器，避免在轴端承重。',
    split: false,
    forming: '结构与安装件成形',
    finish: '检查对称、行程与外廓',
  },
  architecture: {
    title: '建筑与空间',
    pattern:
      /建筑|屋檐|楼板|亭|廊|住宅|立面|柱网|房屋|桥梁|住宅|楼梯|pavilion|house|building|architecture/i,
    principle: '以台基为起点，统一柱高与梁底标高，再推导屋盖和围护。',
    focus: '柱网跨度 · 净高 · 坡角',
    sequence: ['台基与定位', '柱网及梁架', '屋盖与围护', '收口与复核'],
    packaging: '按构件组分批运输，长件设支点，保护饰面和端角。',
    split: true,
    forming: '构件预制与下料',
    finish: '复核标高、连接和安装顺序',
  },
  furniture: {
    title: '家具与木作',
    pattern:
      /凳|座椅|桌|柜|木作|书架|沙发|家具|床架|榫头|chair|table\b|stool|cabinet|sofa|shelf/i,
    principle: '从承托面和落地点推导支撑件，保持座面水平与对称。',
    focus: '座面高度 · 腿脚外撇角 · 构件长度',
    sequence: ['板件基准', '定位支脚', '横档与连接', '饰面与试装'],
    packaging: '板件隔层，保护可见面和榫头；五金单列复核。',
    split: true,
    forming: '板材及榫接下料',
    finish: '复核木纹方向、端面和试装',
  },
  electronics: {
    title: '灯具与电子产品',
    pattern:
      /灯具|台灯|灯罩|灯柱|耳机|电器|相机|手机|显示器|收音机|音箱|电路|照明|camera|radio|speaker|lamp|phone/i,
    principle: '以支撑和功能件为基准，外壳随接口定位，留出控制和走线空间。',
    focus: '轮廓直径 · 高度 · 界面倾角',
    sequence: ['支撑基准', '安装功能件', '对齐外壳', '控制与检视'],
    packaging: '易碎面、镜头和开关分区保护，线材独立固定。',
    split: false,
    forming: '外壳与面板成形',
    finish: '核对散热、开口及操作空间',
  },
  wearable: {
    title: '穿戴与人体工学',
    pattern:
      /手表|穿戴|腕带|眼镜|头盔|项链|戒指|护具|鞋|wearable|helmet|glasses|watch|ring\b/i,
    principle: '围绕佩戴中心和接触面布置弧段，分离硬件与柔性连接。',
    focus: '贴合半径 · 开合角 · 厚度',
    sequence: ['贴合基准', '支撑骨架', '连接及扣件', '边缘与试配'],
    packaging: '支撑自然曲率，隔开五金和贴肤面，避免压折。',
    split: false,
    forming: '贴合面与带材成形',
    finish: '检查边缘、贴合和开合空间',
  },
  vessel: {
    title: '器皿与包装',
    pattern:
      /容器|包装|瓶|杯|罐|包装盒|纸箱|壶|bottle|container|carton|vase|cup\b/i,
    principle: '以底面和开口为基准，控制直径、口沿和封合件的对应关系。',
    focus: '口径 · 高径比 · 封口余量',
    sequence: ['底面与成形轴', '主体成形', '口沿及封合件', '封装复核'],
    packaging: '隔开易碰外壁，保护口沿，核对封口件方向。',
    split: false,
    forming: '器身与封口成形',
    finish: '核对口沿配合和端面',
  },
  creative: {
    title: '造型与数字资产',
    pattern:
      /角色|雕塑|道具|装饰|手办|玩具|场景|拟物|游戏|动画|sculpture|character|toy|prop\b|game/i,
    principle: '先定主轮廓与重心，再建立次级体块，最后补齐表面细节。',
    focus: '比例 · 轮廓曲率 · 姿态角',
    sequence: ['主轮廓', '次级体块', '装饰细节', '展示复核'],
    packaging: '按展示模块分组；实体打样时重点保护细长和悬挑部件。',
    split: true,
    forming: '造型分件与打样',
    finish: '检查轮廓、重心和展示角度',
  },
  general: {
    title: '通用几何与组件',
    pattern: /$^/,
    principle: '从独立基准出发，按父子连接和尺寸表达式逐层求解。',
    focus: '外廓 · 半径 · 方向角',
    sequence: ['独立基准', '承托件', '随附部件', '组合检查'],
    packaging: '确定可受力的支撑面，核对突出部件与缓冲空间。',
    split: false,
    forming: '基础形体制备',
    finish: '复核尺寸、方向和连接',
  },
};

export function inferCategory(model: Model): DesignCategory {
  const ordered = Object.keys(profiles) as DesignCategory[];
  const fromName = ordered.find(
    (k) => k !== 'general' && profiles[k].pattern.test(model.name),
  );
  if (fromName) return fromName;
  const labels = [
    ...(model.groups ?? []).map((g) => g.name),
    ...model.parts.map((p) => p.name),
  ];
  const scores = ordered
    .filter((k) => k !== 'general')
    .map((k) => ({
      k,
      score: labels.filter((n) => profiles[k].pattern.test(n)).length,
    }));
  const best = scores.sort((a, b) => b.score - a.score)[0];
  if (best.score) return best.k;
  if (
    model.parts.length >= 8 &&
    model.parts.filter((p) => p.kind === 'cylinder' || p.kind === 'torus')
      .length >
      model.parts.length * 0.64
  )
    return 'machine';
  return 'general';
}
export const categoryOf = (m: Model) => m.design?.category ?? inferCategory(m);
export const num = (v: number) => Number(v.toPrecision(5)).toString();
export const lengthText = (v: number, mm?: number) =>
  num(v * (mm ?? 1)) + (mm ? ' mm' : ' u');
export const axisVector = (i: number) => new Vector3().setComponent(i, 1);
export const orientation = (p: Part) =>
  new Quaternion().setFromEuler(
    new Euler(...p.rotation.map(MathUtils.degToRad)),
  );
export const point = (p: Part) => new Vector3(...p.position);
export const localAxis = (p: Part, i: number) =>
  axisVector(i).applyQuaternion(orientation(p));
export type Frame = { min: Vec3; max: Vec3; size: Vec3; center: Vec3 };
export function frame(min: Vec3, max: Vec3): Frame {
  return {
    min,
    max,
    size: max.map((a, i) => a - min[i]) as Vec3,
    center: max.map((a, i) => (a + min[i]) / 2) as Vec3,
  };
}
export function expandFrame(f: Frame, pad: number) {
  return frame(
    f.min.map((n) => n - pad) as Vec3,
    f.max.map((n) => n + pad) as Vec3,
  );
}
// Analytic support in the requested direction; a rotated cylinder does not
// occupy the corners of the bounding cuboid. A cone is not centre-symmetric.
function reach(p: Part, normal: Vector3) {
  const x = (p.size[0] * normal.x) / 2,
    y = (p.size[1] * normal.y) / 2,
    z = (p.size[2] * normal.z) / 2;
  const r = Math.hypot(x, z);
  switch (p.kind) {
    case 'box':
      return Math.abs(x) + Math.abs(y) + Math.abs(z);
    case 'sphere':
      return Math.hypot(r, y);
    case 'cylinder':
      return r + Math.abs(y);
    case 'torus':
      return 0.78 * r + Math.hypot(0.22 * r, y);
    case 'cone':
      return Math.max(y, r - y);
  }
}
export function envelope(world: Part[]): Frame {
  if (!world.length) return frame([0, 0, 0], [0, 0, 0]);
  const min: Vec3 = [Infinity, Infinity, Infinity],
    max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of world) {
    const inv = orientation(p).invert();
    for (let i = 0; i < 3; i++) {
      const n = axisVector(i).applyQuaternion(inv);
      max[i] = Math.max(max[i], p.position[i] + reach(p, n));
      min[i] = Math.min(min[i], p.position[i] - reach(p, n.negate()));
    }
  }
  return frame(min, max);
}
export type CircleMark = {
  name: string;
  center: Vec3;
  start: Vec3;
  tangent: Vec3;
  radius: number;
  radians: number;
  estimate?: boolean;
  ids: string[];
};
export type AngleMark = {
  name: string;
  origin: Vec3;
  first: Vec3;
  next: Vec3;
  radians: number;
  ids: string[];
  count?: number;
};
export type StudyOverlay = {
  frame?: Frame;
  mm?: number;
  circle?: CircleMark;
  angle?: AngleMark;
  feature?: FeatureMark;
  clearance?: Frame;
  crate?: Frame;
  focus?: Set<string>;
  visible?: Set<string>;
  changed?: Set<string>;
  legend?: string;
  /** Fixed zoom while stepping through a sequence; re-frame only when the scope changes. */
  cameraFrame?: Frame;
  viewKey?: string;
};
export type FeatureMark = {
  title: string;
  source: string;
  from: Vec3;
  to: Vec3;
  distance: number;
  ids: string[];
};
/** Prefer the functional datum over a generic bounding dimension. Never infer an inner clearance from a solid. */
export function featureFor(
  parts: Part[],
  category: DesignCategory,
  ring?: Ring,
): FeatureMark | undefined {
  if (!parts.length) return;
  function pair(title: string, a: Part, b: Part): FeatureMark {
    return {
      title,
      source: a.name + ' → ' + b.name,
      from: a.position,
      to: b.position,
      distance: point(a).distanceTo(point(b)),
      ids: [a.id, b.id],
    };
  }
  if (parts.length === 2) return pair('两件中心距', parts[0], parts[1]);
  function segment(title: string, p: Part, i: number): FeatureMark {
    const half = localAxis(p, i).multiplyScalar(p.size[i] / 2);
    return {
      title,
      source: p.name,
      from: point(p).sub(half).toArray(),
      to: point(p).add(half).toArray(),
      distance: p.size[i],
      ids: [p.id],
    };
  }
  if (category === 'machine') {
    const stages = parts.filter((p) => /中段泵壳/.test(p.name));
    if (stages.length > 1) return pair('相邻级中心距', stages[0], stages[1]);
    const fins = parts.filter((p) => /散热片/.test(p.name));
    if (ring && ring.members.some((p) => /缸筒/.test(p.name)))
      return pair('相邻缸中心距', ring.members[0], ring.members[1]);
    if (fins.length > 1) return pair('散热片节距', fins[0], fins[1]);
    const ports = parts.filter((p) => p.name.endsWith('连接法兰'));
    if (ports.length === 2) return pair('法兰中心距', ports[0], ports[1]);
  }
  if (category === 'architecture') {
    const rows = parts
      .filter((p) => /柱$|column/i.test(p.name))
      .sort((a, b) => a.position[0] - b.position[0]);
    const other = rows.find(
      (p) =>
        Math.abs(p.position[2] - rows[0].position[2]) < 1e-5 &&
        p.position[0] > rows[0].position[0] + 1e-6,
    );
    if (other) return pair('同排柱网开间', rows[0], other);
  }
  if (category === 'furniture') {
    const seat = parts.find((p) => /座板|凳面|座面|桌面/.test(p.name));
    if (seat && parts.some((p) => /腿|脚/.test(p.name))) {
      const top = envelope([seat]).max[1],
        floor = envelope(parts).min[1],
        x = seat.position[0],
        z = seat.position[2];
      return {
        title: '承托面高度',
        source: seat.name + '上表面 → 最低点所在平面',
        from: [x, top, z],
        to: [x, floor, z],
        distance: top - floor,
        ids: [seat.id],
      };
    }
  }
  if (category === 'transport') {
    const wheels = parts.filter((p) => /车轮$|轮毂$|wheel$/i.test(p.name));
    const other = wheels.find(
      (p) =>
        p.position[0] !== wheels[0].position[0] &&
        Math.abs(p.position[2] - wheels[0].position[2]) < 1e-5,
    );
    if (other) return pair('同轴轮距', wheels[0], other);
  }
  if (category === 'electronics') {
    const stem = parts.find((p) => /灯柱|灯杆|立杆/.test(p.name));
    if (stem) return segment('灯柱有效长度', stem, 1);
    const panel = parts.find((p) => /前面板|屏幕|机壳/.test(p.name));
    if (panel) return segment('面板跨度', panel, 0);
  }
  if (category === 'vessel' || category === 'wearable') {
    const mouth =
      parts.find((p) => /口沿|瓶口|开口|内圈|表圈/.test(p.name)) ??
      parts.find((p) => p.kind === 'torus');
    if (mouth) return segment('轮廓外宽', mouth, 0);
  }
  if (ring) return pair('阵列相邻中心距', ring.members[0], ring.members[1]);
  const focus = parts.reduce((a, p) =>
    Math.max(...p.size) > Math.max(...a.size) ? p : a,
  );
  return segment(
    '主件最长边',
    focus,
    focus.size.indexOf(Math.max(...focus.size)),
  );
}
export type Ring = { members: Part[]; mark: AngleMark; radius: number };
export function radialArray(world: Part[]): Ring | undefined {
  const sets = new Map<string, Part[]>(),
    byId = new Map(world.map((p) => [p.id, p]));
  for (const p of world) {
    if (!p.relation) continue;
    const key = JSON.stringify([
      p.relation.parentId,
      p.kind,
      p.name.replace(/[\d.-]+/g, ''),
      p.size.map((n) => n.toPrecision(4)),
    ]);
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key)!.push(p);
  }
  // Prefer a ring of major parts to a small circle of fasteners.
  const rings: Ring[] = [];
  for (const members of sets.values()) {
    if (members.length < 3) continue;
    const center = members
      .reduce((v, p) => v.add(point(p)), new Vector3())
      .divideScalar(members.length);
    const vectors = members.map((p) => point(p).sub(center)),
      r = vectors[0].length();
    if (r < 1e-7 || vectors.some((v) => Math.abs(v.length() / r - 1) > 0.002))
      continue;
    const u = vectors[0].clone().normalize();
    const perpendicular = vectors.find(
      (v) => v.clone().cross(u).length() > r * 1e-4,
    );
    if (!perpendicular) continue;
    const normal = u.clone().cross(perpendicular).normalize(),
      v = normal.clone().cross(u);
    if (vectors.some((p) => Math.abs(p.dot(normal)) > 0.003 * r)) continue;
    const angles = vectors
      .map((dir, i) => ({
        dir,
        part: members[i],
        angle:
          (Math.atan2(dir.dot(v), dir.dot(u)) + 2 * Math.PI) % (2 * Math.PI),
      }))
      .sort((a, b) => a.angle - b.angle);
    const pitch = (Math.PI * 2) / angles.length;
    if (
      angles.some(
        (a, i) =>
          Math.abs(
            ((angles[(i + 1) % angles.length].angle - a.angle + 2 * Math.PI) %
              (2 * Math.PI)) -
              pitch,
          ) > 0.003,
      )
    )
      continue;
    const order = angles.map((e) => e.part);
    const parent = byId.get(members[0].relation!.parentId);
    rings.push({
      members: order,
      radius: r,
      mark: {
        name: (parent?.name || '环列') + ' · 等分',
        radians: pitch,
        count: order.length,
        origin: center.toArray(),
        first: angles[0].dir.toArray(),
        next: angles[1].dir.toArray(),
        ids: order.slice(0, 2).map((p) => p.id),
      },
    });
  }
  return rings.sort(
    (a, b) =>
      b.radius * Math.max(...b.members[0].size) -
      a.radius * Math.max(...a.members[0].size),
  )[0];
}
export function circleFor(
  parts: Part[],
  full: Part[],
  degrees: number,
  preferSweep: boolean,
): CircleMark | undefined {
  const ids = new Set(parts.map((p) => p.id)),
    sweeps = new Map<string, Part[]>();
  for (const p of full) {
    if (!p.surface?.sweep || p.kind !== 'cylinder') continue;
    const key = p.surface.sweep;
    if (!sweeps.has(key)) sweeps.set(key, []);
    sweeps.get(key)!.push(p);
  }
  if (preferSweep || parts.some((p) => p.surface?.sweep)) {
    let best: CircleMark | undefined,
      bestScore = 0;
    for (const run of sweeps.values()) {
      if (run.length < 3 || !run.some((p) => ids.has(p.id))) continue;
      for (let i = 1; i < run.length - 1; i++) {
        if (
          parts.length <= 2 &&
          !run.slice(i - 1, i + 2).some((p) => ids.has(p.id))
        )
          continue;
        const a = point(run[i - 1]),
          mid = point(run[i]),
          c = point(run[i + 1]);
        const ab = mid.clone().sub(a),
          ac = c.clone().sub(a);
        const normal = ab.clone().cross(ac);
        const d = 2 * normal.lengthSq();
        if (!(d > 1e-18)) continue;
        const center = ac
          .clone()
          .cross(normal)
          .multiplyScalar(ab.lengthSq())
          .add(normal.clone().cross(ab).multiplyScalar(ac.lengthSq()))
          .divideScalar(d)
          .add(a);
        const start = a.sub(center),
          end = c.sub(center);
        const radius = start.length(),
          radians = start.angleTo(mid.sub(center)) + mid.angleTo(end);
        if (!Number.isFinite(radius) || radians < 0.015 || radius < 1e-9)
          continue;
        const score = run[i].size[0] * radians;
        if (score > bestScore) {
          bestScore = score;
          const u = start.normalize();
          best = {
            name: run[i].name.split(' · ')[0] + ' · 局部曲率',
            center: center.toArray(),
            start: u.toArray(),
            tangent: normal.normalize().cross(u).toArray(),
            radius,
            radians,
            estimate: true,
            ids: run.slice(i - 1, i + 2).map((p) => p.id),
          };
        }
      }
    }
    if (best) return best;
  }
  const candidate = parts
    .filter(
      (p) =>
        p.kind !== 'box' &&
        Math.abs(p.size[0] - p.size[2]) < 1e-6 * Math.max(p.size[0], p.size[2]),
    )
    .sort((a, b) => b.size[0] - a.size[0])[0];
  if (!candidate) return;
  const center = point(candidate);
  if (candidate.kind === 'cylinder' || candidate.kind === 'cone') {
    center.addScaledVector(
      localAxis(candidate, 1),
      candidate.size[1] * (candidate.kind === 'cone' ? -0.5 : 0.5),
    );
  }
  return {
    name: candidate.name + ' · 外圆',
    center: center.toArray(),
    start: localAxis(candidate, 0).toArray(),
    tangent: localAxis(candidate, 2).toArray(),
    radius: candidate.size[0] / 2,
    radians: (degrees * Math.PI) / 180,
    ids: [candidate.id],
  };
}
function principal(p: Part) {
  return localAxis(
    p,
    p.kind === 'box' ? p.size.indexOf(Math.max(...p.size)) : 1,
  );
}
export function angleFor(
  parts: Part[],
  ring: Ring | undefined,
  reference: 'auto' | 'x' | 'y' | 'z',
): AngleMark | undefined {
  if (!parts.length) return;
  if (reference === 'auto' && parts.length > 2 && ring) return ring.mark;
  const axis = axisVector(reference === 'x' ? 0 : reference === 'z' ? 2 : 1);
  // The reference direction and the two selected principal axes are world-space vectors.
  const part =
    parts.length <= 2
      ? parts[0]
      : (parts.find((p) => /腿|支撑|伞褶肋|桅杆|斜|转轴/.test(p.name)) ??
        parts[0]);
  const second = parts.length === 2 && reference === 'auto' ? parts[1] : null;
  const a = second ? principal(second) : axis,
    b = principal(part);
  const len = Math.max(...part.size, ...(second?.size ?? [])) * 0.65;
  return {
    name:
      part.name +
      ' / ' +
      (second?.name ??
        (reference === 'auto' ? 'Y' : reference.toUpperCase()) + ' 轴'),
    radians: a.angleTo(b),
    origin: part.position,
    first: a.multiplyScalar(len).toArray(),
    next: b.multiplyScalar(len).toArray(),
    ids: second ? [part.id, second.id] : [part.id],
  };
}
