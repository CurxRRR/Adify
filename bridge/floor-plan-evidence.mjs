// Geometry is in metres. Image bounds always refer to the original, unrotated
// reference, normalised to [0, 1]; they are evidence locations, not CAD coordinates.
export const floorPlanTolerance = 0.001;
const finite = Number.isFinite;
const point = value => Array.isArray(value) && value.length === 2 && value.every(x => finite(x) && Math.abs(x) <= 1000);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const confidence = value => ['confirmed', 'estimated', 'review'].includes(value);
const evidenceKinds = ['printed-wall', 'printed-opening', 'printed-dimension', 'printed-boundary', 'dashed-overhead', 'handwritten', 'inferred'];

export class FloorPlanValidationError extends Error {
  constructor(issues) {
    super(`平面图校核未通过：${issues.join('；')}`);
    this.name = 'FloorPlanValidationError';
    this.issues = issues;
  }
}

export function validateFloorPlanEvidence(plan, raw, { referenceCount } = {}) {
  const issues = [];
  const check = (condition, message) => { if (!condition) issues.push(message); };
  const list = (name, maximum = 300) => {
    check(Array.isArray(raw[name]) && raw[name].length <= maximum, `${name} 必须为不超过 ${maximum} 项的数组`);
    return Array.isArray(raw[name]) ? raw[name].slice(0, maximum) : [];
  };
  const evidence = list('evidence').map(item => ({
    id: item?.id, kind: item?.kind, imageIndex: item?.imageIndex,
    bounds: item?.bounds, text: item?.text, printedValue: item?.printedValue ?? null,
  }));
  const byEvidence = new Map();
  for (const item of evidence) {
    check(nonempty(item.id) && !byEvidence.has(item.id), `证据编号缺失或重复：${item.id}`);
    check(evidenceKinds.includes(item.kind), `${item.id} 的证据类型无效`);
    check(Number.isInteger(item.imageIndex) && item.imageIndex >= 0 && item.imageIndex < (referenceCount ?? 16), `${item.id} 引用了不存在的参考图`);
    check(Array.isArray(item.bounds) && item.bounds.length === 4 && item.bounds.every(x => finite(x) && x >= 0 && x <= 1) && item.bounds[0] < item.bounds[2] && item.bounds[1] < item.bounds[3], `${item.id} 缺少原图证据位置`);
    check(nonempty(item.text), `${item.id} 缺少证据描述`);
    if (item.kind === 'printed-dimension') check(finite(item.printedValue) && item.printedValue > 0, `${item.id} 缺少以原图单位记录的尺寸读数 printedValue`);
    byEvidence.set(item.id, item);
  }
  const refs = (item, kinds) => {
    const ids = item?.evidenceIds;
    check(Array.isArray(ids) && ids.length > 0 && ids.every(id => byEvidence.has(id)), `${item?.id} 缺少有效 evidenceIds`);
    if (Array.isArray(ids) && kinds) check(ids.some(id => kinds.includes(byEvidence.get(id)?.kind)), `${item.id} 没有对应的印刷构件证据，不能用手写线或推测代替`);
    return Array.isArray(ids) ? [...new Set(ids)] : [];
  };
  check(raw.coordinateBasis === 'wall-centerline', '墙体坐标必须明确使用 wall-centerline，尺寸端点独立使用实际界线');
  check(plan.sourceUnit !== 'unknown' && plan.scale.status !== 'unknown', '图片比例或原始单位未确定，不能生成精确 CAD');
  plan.version = 2;
  plan.coordinateBasis = 'wall-centerline';
  plan.evidence = evidence;
  for (const [i, wall] of plan.walls.entries()) {
    wall.evidenceIds = refs(raw.walls[i], ['printed-wall']);
    check(Math.abs(wall.start[0] - wall.end[0]) <= 1e-8 || Math.abs(wall.start[1] - wall.end[1]) <= 1e-8, `${wall.id} 不是正交墙线；当前绘图器不支持斜墙，不得擅自吸附改变形状`);
  }
  for (const [i, opening] of plan.openings.entries()) {
    opening.evidenceIds = refs(raw.openings[i], opening.confidence === 'review' ? undefined : ['printed-opening']);
    opening.hingeAt = ['start', 'end'].includes(raw.openings[i].hingeAt) ? raw.openings[i].hingeAt : 'unknown';
    opening.opensTo = ['left', 'right'].includes(raw.openings[i].opensTo) ? raw.openings[i].opensTo : 'unknown';
  }
  const ids = new Set();
  const identify = item => {
    check(nonempty(item?.id) && !ids.has(item.id), `构件编号缺失或重复：${item?.id}`);
    ids.add(item?.id);
  };
  [...plan.walls, ...plan.openings].forEach(identify);
  plan.elements = list('elements').map(item => {
    identify(item);
    check(['overhead', 'boundary'].includes(item?.kind) && point(item?.start) && point(item?.end) && Math.hypot(item.end[0] - item.start[0], item.end[1] - item.start[1]) > 1e-6 && confidence(item.confidence), `${item?.id} 的非墙构件无效`);
    return { id: item?.id, kind: item?.kind, start: item?.start, end: item?.end, confidence: item?.confidence,
      evidenceIds: refs(item, item?.kind === 'overhead' ? ['dashed-overhead'] : ['printed-boundary']), label: item?.label || '' };
  });
  plan.regions = list('regions', 100).map(item => {
    check(nonempty(item?.id) && ['room', 'balcony', 'entrance', 'circulation'].includes(item?.kind), '空间区域类型或编号无效');
    check(Array.isArray(item?.boundaryIds) && item.boundaryIds.length > 0 && item.boundaryIds.every(id => ids.has(id)), `${item?.id} 缺少对应的墙、开口或边界；检查阳台与入户区域是否遗漏`);
    return { id: item?.id, kind: item?.kind, label: item?.label || '', boundaryIds: item?.boundaryIds, evidenceIds: refs(item) };
  });
  check(plan.regions.length > 0, '必须逐区登记房间、阳台、入户与过渡空间');
  check(new Set(plan.regions.map(item => item.id)).size === plan.regions.length, '空间编号重复');
  plan.dimensions = list('dimensions').map(item => {
    const valid = point(item?.start) && point(item?.end) && finite(item?.value) && item.value > 0 && item.value <= 1000;
    check(valid && ['x', 'y'].includes(item?.direction) && ['top', 'bottom', 'left', 'right'].includes(item?.side) && ['overall', 'segment'].includes(item?.kind) && confidence(item?.confidence), `${item?.id} 的尺寸参数无效`);
    check(['outer-face', 'inner-face', 'centerline', 'mixed', 'unknown'].includes(item?.basis), `${item?.id} 必须说明尺寸界线依据`);
    check(item?.direction === 'x' ? ['top', 'bottom'].includes(item.side) : ['left', 'right'].includes(item?.side), `${item?.id} 的标注侧与尺寸方向不符`);
    if (valid) {
      const axis = item.direction === 'x' ? 0 : 1;
      check(Math.abs(item.start[1 - axis] - item.end[1 - axis]) <= floorPlanTolerance, `${item.id} 的尺寸端点不在同一标注方向`);
      check(Math.abs(Math.abs(item.end[axis] - item.start[axis]) - item.value) <= floorPlanTolerance, `${item.id} 尺寸端点距离与原图读数不符`);
      const factor = { mm: 0.001, cm: 0.01, m: 1 }[plan.sourceUnit];
      check(Array.isArray(item.evidenceIds) && item.evidenceIds.some(id => {
        const source = byEvidence.get(id);
        return source?.kind === 'printed-dimension' && finite(source.printedValue) && Math.abs(source.printedValue * factor - item.value) <= floorPlanTolerance;
      }), `${item.id} 换算后的尺寸与原图 printedValue 不符，禁止改写尺寸读数`);
    }
    return { id: item?.id, direction: item?.direction, side: item?.side, kind: item?.kind, basis: item?.basis, start: item?.start, end: item?.end, value: item?.value, confidence: item?.confidence, evidenceIds: refs(item, ['printed-dimension']) };
  });
  const dims = new Map(plan.dimensions.map(item => [item.id, item]));
  check(dims.size === plan.dimensions.length && plan.dimensions.every(item => nonempty(item.id)), '尺寸编号缺失或重复');
  for (const direction of ['x', 'y']) check(plan.dimensions.some(item => item.direction === direction && item.kind === 'overall'), `缺少 ${direction.toUpperCase()} 方向总尺寸证据`);
  plan.dimensionChains = list('dimensionChains', 40).map(chain => {
    const overall = dims.get(chain?.overallId);
    const segments = Array.isArray(chain?.segmentIds) ? chain.segmentIds.map(id => dims.get(id)) : [];
    const offsets = Array.isArray(chain?.endOffsets) ? chain.endOffsets : [];
    const valid = overall?.kind === 'overall' && segments.length > 0 && segments.every(item => item?.kind === 'segment' && item.direction === overall.direction);
    check(valid, `${chain?.id} 尺寸链引用无效`);
    check(new Set(chain?.segmentIds).size === segments.length, `${chain?.id} 重复使用分段尺寸`);
    for (const offset of offsets) {
      check(finite(offset?.value) && offset.value >= 0 && offset.value <= 2, `${chain?.id} 两端补偿无效`);
      refs({ ...offset, id: chain?.id }, ['printed-dimension', 'printed-wall']);
    }
    if (valid) {
      const sum = segments.reduce((n, item) => n + item.value, 0) + offsets.reduce((n, item) => n + (item.value || 0), 0);
      check(Math.abs(sum - overall.value) <= floorPlanTolerance, `${chain.id} 分段合计 ${(sum * 1000).toFixed(1)} mm 与总尺寸 ${(overall.value * 1000).toFixed(1)} mm 不闭合；核对端点，禁止添加无证据的凑数段`);
      const axis = overall.direction === 'x' ? 0 : 1;
      const spans = segments.filter(item => point(item.start) && point(item.end)).map(item => [Math.min(item.start[axis], item.end[axis]), Math.max(item.start[axis], item.end[axis])]).sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < spans.length; i++) check(Math.abs(spans[i][0] - spans[i - 1][1]) <= floorPlanTolerance, `${chain.id} 分段界线存在间隙或重叠，不能只核对数字之和`);
      if (point(overall.start) && point(overall.end) && spans.length) {
        const low = Math.min(overall.start[axis], overall.end[axis]);
        const high = Math.max(overall.start[axis], overall.end[axis]);
        check(spans[0][0] >= low - floorPlanTolerance && spans.at(-1)[1] <= high + floorPlanTolerance && Math.abs(spans[0][0] - low + high - spans.at(-1)[1] - offsets.reduce((n, item) => n + (item.value || 0), 0)) <= floorPlanTolerance, `${chain.id} 两端界线与补偿值不匹配`);
      }
    }
    return { id: chain?.id, overallId: chain?.overallId, segmentIds: chain?.segmentIds, endOffsets: offsets.map(item => ({ value: item.value, evidenceIds: item.evidenceIds })) };
  });
  // Different overall dimensions may use different baselines (e.g. left 12500
  // and right 12600). Compare each with its own endpoints, never force equality.
  for (const [key, direction] of [['overallWidth', 'x'], ['overallDepth', 'y']]) {
    if (plan.scale[key] !== null) check(plan.dimensions.some(item => item.kind === 'overall' && item.direction === direction && Math.abs(item.value - plan.scale[key]) <= floorPlanTolerance), `${key} 与原图总尺寸证据不符`);
  }
  for (const wall of plan.walls) {
    const openings = plan.openings.filter(item => item.hostWallId === wall.id && item.confidence === 'confirmed').sort((a, b) => a.offsetFromWallStart - b.offsetFromWallStart);
    for (let i = 1; i < openings.length; i++) check(openings[i].offsetFromWallStart >= openings[i - 1].offsetFromWallStart + openings[i - 1].width - floorPlanTolerance, `${wall.id} 上的确认门窗洞口重叠`);
  }
  if (issues.length) throw new FloorPlanValidationError(issues);
  return plan;
}
