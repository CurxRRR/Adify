// Deterministic 2D geometry: the model recognises evidence; it does not improvise
// a second set of coordinates while talking to Rhino.
const eps = 1e-8;
const round = x => Math.round(x * 1e8) / 1e8;
const near = (a, b) => Math.abs(a - b) < eps;
const add = (a, b, scale = 1) => a.map((x, i) => round(x + b[i] * scale));

export const floorPlanLayers = Object.freeze({
  axes: [100, 150, 190], exterior: [235, 235, 235], interior: [200, 200, 200],
  estimated: [190, 170, 120], door: [255, 190, 80], window: [80, 190, 255],
  overhead: [150, 180, 220], boundary: [160, 210, 180], review: [255, 100, 100], dimension: [120, 255, 160],
});

function basis(wall) {
  const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]);
  const unit = wall.end.map((x, i) => (x - wall.start[i]) / length);
  const normal = [-unit[1], unit[0]];
  return { length, unit, normal, at: (distance, offset = 0) => add(add(wall.start, unit, distance), normal, offset) };
}

function rectangles(plan) {
  const walls = plan.walls.filter(wall => wall.confidence !== 'review');
  const result = [];
  for (const wall of walls) {
    const b = basis(wall);
    const half = wall.thickness / 2;
    const openings = plan.openings.filter(item => item.hostWallId === wall.id && item.confidence === 'confirmed').sort((a, b) => a.offsetFromWallStart - b.offsetFromWallStart);
    const segments = [];
    let cursor = 0;
    for (const opening of openings) {
      if (opening.offsetFromWallStart > cursor + eps) segments.push([cursor, opening.offsetFromWallStart]);
      cursor = opening.offsetFromWallStart + opening.width;
    }
    if (cursor < b.length - eps) segments.push([cursor, b.length]);
    // At a real perpendicular junction, extend only to the other wall's face.
    // Do not bridge gaps or project an axis across an open room.
    const extension = endpoint => walls.reduce((value, other) => {
      if (other === wall) return value;
      const ob = basis(other);
      if (Math.abs(b.unit[0] * ob.unit[0] + b.unit[1] * ob.unit[1]) > eps) return value;
      const delta = endpoint.map((x, i) => x - other.start[i]);
      const along = delta[0] * ob.unit[0] + delta[1] * ob.unit[1];
      const across = delta[0] * ob.normal[0] + delta[1] * ob.normal[1];
      return Math.abs(across) < eps && along >= -eps && along <= ob.length + eps ? Math.max(value, other.thickness / 2) : value;
    }, 0);
    for (const [start, end] of segments) {
      const low = near(start, 0) ? start - extension(wall.start) : start;
      const high = near(end, b.length) ? end + extension(wall.end) : end;
      const points = [b.at(low, half), b.at(low, -half), b.at(high, half), b.at(high, -half)];
      result.push({ x0: Math.min(...points.map(p => p[0])), x1: Math.max(...points.map(p => p[0])),
        y0: Math.min(...points.map(p => p[1])), y1: Math.max(...points.map(p => p[1])),
        layer: wall.confidence === 'estimated' ? 'estimated' : wall.role, wallId: wall.id });
    }
  }
  return result;
}

function unionEdges(rects) {
  const inside = (x, y) => rects.some(r => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1);
  const edges = new Map();
  for (const r of rects) {
    for (const [horizontal, fixed, from, to] of [[true, r.y0, r.x0, r.x1], [true, r.y1, r.x0, r.x1], [false, r.x0, r.y0, r.y1], [false, r.x1, r.y0, r.y1]]) {
      const breaks = [...new Set([from, to, ...rects.flatMap(o => horizontal ? [o.x0, o.x1] : [o.y0, o.y1])].filter(x => x >= from && x <= to))].sort((a, b) => a - b);
      for (let i = 1; i < breaks.length; i++) {
        const a = breaks[i - 1], b = breaks[i];
        if (b - a < eps) continue;
        const middle = (a + b) / 2;
        const left = horizontal ? inside(middle, fixed - eps) : inside(fixed - eps, middle);
        const right = horizontal ? inside(middle, fixed + eps) : inside(fixed + eps, middle);
        if (left === right) continue; // Internal wall-junction seam.
        const start = horizontal ? [a, fixed] : [fixed, a];
        const end = horizontal ? [b, fixed] : [fixed, b];
        const key = JSON.stringify([start, end]);
        if (!edges.has(key)) edges.set(key, { start, end, layer: r.layer, wallId: r.wallId });
      }
    }
  }
  return [...edges.values()];
}

export function compileFloorPlan(plan) {
  if (plan.version !== 2) throw new Error('绘图需要通过证据校核的 v2 平面参数');
  const lines = [], arcs = [], dimensions = [];
  const line = (name, layer, start, end) => {
    if (Math.hypot(end[0] - start[0], end[1] - start[1]) > eps) lines.push({ name, layer, start: start.map(round), end: end.map(round) });
  };
  const walls = new Map(plan.walls.map(wall => [wall.id, wall]));
  const rects = rectangles(plan);
  const points = [...plan.walls.flatMap(wall => [wall.start, wall.end]), ...plan.elements.flatMap(item => [item.start, item.end]), ...rects.flatMap(r => [[r.x0, r.y0], [r.x1, r.y1]])];
  const bounds = { min: [0, 1].map(i => Math.min(...points.map(p => p[i]))), max: [0, 1].map(i => Math.max(...points.map(p => p[i]))) };
  // The global scale describes the full outer extent, not the span between
  // wall centre axes. Partial/review exteriors cannot establish that extent.
  if (plan.scale.status === 'confirmed' && plan.walls.filter(wall => wall.role === 'exterior').every(wall => wall.confidence !== 'review')) {
    const shapePoints = [...rects.flatMap(r => [[r.x0, r.y0], [r.x1, r.y1]]), ...plan.elements.filter(item => item.kind === 'boundary').flatMap(item => [item.start, item.end])];
    for (const [axis, key] of [[0, 'overallWidth'], [1, 'overallDepth']]) {
      const actual = Math.max(...shapePoints.map(p => p[axis])) - Math.min(...shapePoints.map(p => p[axis]));
      if (plan.scale[key] !== null && Math.abs(actual - plan.scale[key]) > 0.001) throw new Error(`${key} 墙外边线范围 ${(actual * 1000).toFixed(1)} mm 与总尺寸 ${(plan.scale[key] * 1000).toFixed(1)} mm 不符；核对中心线和半墙厚`);
    }
  }
  for (const direction of ['x', 'y']) {
    for (const axis of plan.axes[direction]) {
      line(`AXIS_${direction.toUpperCase()}_${axis.id}`, 'axes', direction === 'x' ? [axis.coordinate, bounds.min[1] - 0.3] : [bounds.min[0] - 0.3, axis.coordinate], direction === 'x' ? [axis.coordinate, bounds.max[1] + 0.3] : [bounds.max[0] + 0.3, axis.coordinate]);
    }
  }
  unionEdges(rects).forEach((edge, i) => line(`WALL_${edge.wallId}_${i}`, edge.layer, edge.start, edge.end));
  for (const wall of plan.walls.filter(wall => wall.confidence === 'review')) line(`REVIEW_WALL_${wall.id}`, 'review', wall.start, wall.end);
  for (const opening of plan.openings) {
    const wall = walls.get(opening.hostWallId);
    const b = basis(wall), start = opening.offsetFromWallStart, end = start + opening.width;
    if (opening.confidence !== 'confirmed' || wall.confidence === 'review') {
      line(`REVIEW_OPENING_${opening.id}`, 'review', b.at(start), b.at(end));
      continue;
    }
    if (opening.type === 'window') {
      for (const side of [-1, 1]) line(`WINDOW_${opening.id}_${side}`, 'window', b.at(start, side * wall.thickness / 8), b.at(end, side * wall.thickness / 8));
    } else if (opening.hingeAt !== 'unknown' && opening.opensTo !== 'unknown') {
      const atStart = opening.hingeAt === 'start';
      const hinge = b.at(atStart ? start : end);
      const closed = b.at(atStart ? end : start);
      const swing = opening.opensTo === 'left' ? 1 : -1;
      const opened = add(hinge, b.normal, swing * opening.width);
      const middle = add(add(hinge, b.unit, (atStart ? 1 : -1) * opening.width / Math.SQRT2), b.normal, swing * opening.width / Math.SQRT2);
      line(`DOOR_${opening.id}_LEAF`, 'door', hinge, opened);
      arcs.push({ name: `DOOR_${opening.id}_SWING`, layer: 'door', start: closed, end: opened, middle });
    }
  }
  for (const item of plan.elements) {
    const layer = item.confidence === 'review' ? 'review' : item.kind;
    if (item.kind !== 'overhead') { line(`BOUNDARY_${item.id}`, layer, item.start, item.end); continue; }
    const length = Math.hypot(item.end[0] - item.start[0], item.end[1] - item.start[1]);
    const unit = item.end.map((x, i) => (x - item.start[i]) / length);
    for (let offset = 0, index = 0; offset < length; offset += 0.24, index++) line(`OVERHEAD_${item.id}_${index}`, layer, add(item.start, unit, offset), add(item.start, unit, Math.min(offset + 0.15, length)));
  }
  // Place short labels on staggered lanes instead of packing 100/200 mm labels
  // next to each other. Overall dimensions get a separate, outer lane.
  for (const side of ['top', 'bottom', 'left', 'right']) {
    const axis = ['top', 'bottom'].includes(side) ? 0 : 1;
    const sign = ['top', 'right'].includes(side) ? 1 : -1;
    const edge = sign > 0 ? bounds.max[1 - axis] : bounds.min[1 - axis];
    const lanes = [];
    const items = plan.dimensions.filter(d => d.side === side && d.confidence === 'confirmed' && d.basis !== 'unknown').sort((a, b) => (a.kind === 'overall') - (b.kind === 'overall') || Math.min(a.start[axis], a.end[axis]) - Math.min(b.start[axis], b.end[axis]));
    for (const d of items) {
      const center = (d.start[axis] + d.end[axis]) / 2;
      const halfLabel = Math.max(0.2, String(Math.round(d.value * 1000)).length * 0.055);
      let lane = d.kind === 'overall' ? lanes.length : lanes.findIndex(end => end < center - halfLabel - 0.1);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = center + halfLabel;
      const location = [...d.start];
      location[axis] = center;
      location[1 - axis] = edge + sign * (0.6 + lane * 0.35);
      dimensions.push({ name: `DIM_${d.id}`, layer: 'dimension', start: d.start, end: d.end, location, value: d.value });
    }
  }
  const reviewItems = [...plan.reviewItems];
  for (const item of plan.openings) {
    if (item.confidence !== 'confirmed') reviewItems.push(`${item.id}：未确认的开口仅画待核标记，未切墙`);
    else if (item.type === 'door' && (item.hingeAt === 'unknown' || item.opensTo === 'unknown')) reviewItems.push(`${item.id}：门洞已定位，铰链或开启方向待核，未画门扇弧`);
  }
  for (const item of plan.dimensions.filter(d => d.confidence !== 'confirmed' || d.basis === 'unknown')) reviewItems.push(`${item.id}：尺寸或基准待核，未生成确定尺寸标注`);
  if (lines.length + arcs.length + dimensions.length > 10000) throw new Error('平面对象数量异常，需核对单位与虚线长度，尚未绘制');
  return { version: 1, units: 'm', lines, arcs, dimensions, bounds, reviewItems: [...new Set(reviewItems)] };
}
