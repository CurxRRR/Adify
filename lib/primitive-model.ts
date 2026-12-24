import { Euler, MathUtils, Quaternion, Vector3 } from 'three';

export const primitiveKinds = ['box', 'cylinder', 'sphere', 'cone', 'torus'] as const;
export type PrimitiveKind = (typeof primitiveKinds)[number];
export type Vec3 = [number, number, number];
export type Relation = { type: 'stack' | 'side' | 'attach'; parentId: string };
export type Dimension = 'w' | 'h' | 'd';

/** Optional appearance of an editable solid. Dimensions and constraints stay authoritative. */
export const surfaceTypes = ['satin', 'cast', 'polished', 'oxide', 'rubber', 'enamel', 'brass'] as const;
export type Surface = {
  finish: typeof surfaceTypes[number];
  bevel?: number;
  hex?: boolean;
  /** Inner / outer diameter. A ratio keeps the bore concentric after a resize. */
  bore?: number;
  /** Semicircular sheet-metal canopy, closed along both cut edges. */
  half?: boolean;
  /** A detachable casing or fitting hidden only in the internal inspection view. */
  cover?: boolean;
  /** Consecutive cylindrical segments belonging to one smooth pipe. */
  sweep?: string;
};

export type Part = {
  id: string;
  name: string;
  kind: PrimitiveKind;
  size: Vec3;
  /** Center in world space for a free part, offset from the anchor otherwise. */
  position: Vec3;
  /** XYZ Euler angles in degrees, relative to the parent when attached. */
  rotation: Vec3;
  color: string;
  surface?: Surface;
  parametric: boolean;
  /** Empty/omitted fields keep the corresponding base size. */
  formulas?: Partial<Record<Dimension, string>>;
  relation: Relation | null;
};

/** Named working sets. Membership does not replace the geometric parent relationship. */
export type PartGroup = { id: string; name: string; partIds: string[] };
export const designCategories = ['machine', 'transport', 'architecture', 'furniture', 'electronics', 'wearable', 'vessel', 'creative', 'general'] as const;
export type DesignCategory = typeof designCategories[number];
/** Serializable input to a built-in, versioned procedural family. Never executable code. */
export type PatternRecipe = {
  version: 1; family: string; variant: number; values: [number,number,number]; color?: string;
  omitted?:string[];
};
export type DesignSettings = {
  category?: DesignCategory;
  /** No conversion is assumed for unitless sketches or image-derived geometry. */
  mmPerUnit?: number;
  /** Preferred inspection direction in world coordinates; never rotates the assembly. */
  viewDirection?: Vec3;
  recipe?: PatternRecipe;
  sequence?:string[];
};
export type Model = { name: string; parts: Part[]; groups?: PartGroup[]; design?: DesignSettings };
export type Snapshot = {
  id: string;
  parentId: string | null;
  title: string;
  description: string;
  model: Model;
};
export type BuildControl = {
  id: string; target: string; label: string; min: number; value: number; max: number; unit: string;
};
/** The one confirmed input to a generation run. Never store credentials or image data here. */
export type BuildRecord = {
  source: string; goal: string; scope: string; depth: string; policy: string;
  limit: number; count: number; lastStep: string;
  answers: { question: string; answer: string }[];
  panels: string[]; control?: BuildControl;
  /** Only non-procedural alternatives need geometry in the file. */
  alternatives?: {title:string;detail:string;model:Model}[];
};
export type Project = { version: 1; id: string; snapshots: Snapshot[]; build?: BuildRecord };

export const primitiveNames: Record<PrimitiveKind, string> = {
  box: '长方体', cylinder: '圆柱体', sphere: '椭球体', cone: '圆锥体', torus: '圆环体',
};
export const relationNames: Record<Relation['type'], string> = { stack: '上叠', side: '侧接', attach: '随附' };

export function makePart(kind: PrimitiveKind, overrides: Partial<Part> = {}): Part {
  return {
    id: overrides.id ?? crypto.randomUUID(), name: primitiveNames[kind], kind,
    size: [1, 1, 1], position: [0, 0.5, 0], rotation: [0, 0, 0],
    color: '#a6bbb6', parametric: false, relation: null, ...structuredClone(overrides),
  };
}

const named = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const vector = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3
  && [0, 1, 2].every(i => Number.isFinite(value[i]));

function validatePart(part: unknown): asserts part is Part {
  if (!record(part) || !named(part.id) || !named(part.name)) throw new Error('每个素体都需要名称和标识。');
  if (!(primitiveKinds as readonly unknown[]).includes(part.kind)) throw new Error('存在不支持的素体类型。');
  if (!vector(part.size) || !part.size.every(n => n > 0)) throw new Error('宽、高、深都必须是大于零的有限数值。');
  if (!vector(part.position) || !vector(part.rotation)) throw new Error('位置和旋转都需要三个有限数值。');
  if (typeof part.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(part.color)) throw new Error('颜色应为六位十六进制色值。');
  if (part.surface !== undefined) {
    const s = part.surface;
    if (!record(s) || !(surfaceTypes as readonly unknown[]).includes(s.finish)
      || (s.bevel !== undefined && (typeof s.bevel !== 'number' || !Number.isFinite(s.bevel) || s.bevel < 0))
      || (s.hex !== undefined && typeof s.hex !== 'boolean')
      || (s.bore !== undefined && (typeof s.bore !== 'number' || !(s.bore > 0 && s.bore < 1)))
      || (s.half !== undefined && typeof s.half !== 'boolean')
      || (s.cover !== undefined && typeof s.cover !== 'boolean')
      || (s.sweep !== undefined && !named(s.sweep))) throw new Error('无效的素体渲染参数。');
  }
  if (typeof part.parametric !== 'boolean') throw new Error('缺少参数化状态。');
  if (part.formulas !== undefined) {
    if (!record(part.formulas) || !Object.entries(part.formulas).every(([key, value]) =>
      ['w', 'h', 'd'].includes(key) && typeof value === 'string')) throw new Error('无效的尺寸表达式。');
    if (!part.parametric && Object.values(part.formulas).some(value => String(value).trim())) {
      throw new Error('只有参数化素体可以使用尺寸表达式。');
    }
  }
  const relation = part.relation;
  if (relation !== null && !(record(relation) && named(relation.parentId)
    && ['stack', 'side', 'attach'].some(type => type === relation.type))) {
    throw new Error('无效的素体构成关系。');
  }
}

function quaternion(angles: Vec3) {
  return new Quaternion().setFromEuler(new Euler(
    MathUtils.degToRad(angles[0]), MathUtils.degToRad(angles[1]), MathUtils.degToRad(angles[2]),
  ));
}

function degrees(orientation: Quaternion): Vec3 {
  const angles = new Euler().setFromQuaternion(orientation, 'XYZ');
  return [MathUtils.radToDeg(angles.x), MathUtils.radToDeg(angles.y), MathUtils.radToDeg(angles.z)];
}

// A small arithmetic grammar, not executable JavaScript. Reading a base dimension
// never recurses into another expression on the same part.
function evaluate(expression: string, variables: Record<string, number>) {
  if (expression.length > 512) throw new Error('单个表达式最多支持 512 个字符。');
  const tokens = expression.match(/(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z]+|[^\s]/g) ?? [];
  let index = 0;
  function factor(): number {
    const token = tokens[index++];
    if (token === '+') return factor();
    if (token === '-') return -factor();
    if (token === '(') {
      const result = sum();
      if (tokens[index++] !== ')') throw new Error('表达式中的括号不匹配。');
      return result;
    }
    if (!token) throw new Error('表达式缺少操作数。');
    if (/^[\d.]/.test(token) && Number.isFinite(Number(token))) return Number(token);
    if (Object.hasOwn(variables, token)) return variables[token];
    if (/^parent[WHD]$/.test(token)) throw new Error('该表达式引用了父素体尺寸，请先设置构成关系。');
    throw new Error('表达式只能使用数值、尺寸变量、括号与四则运算。');
  }
  function product() {
    let result = factor();
    while (tokens[index] === '*' || tokens[index] === '/') {
      const operator = tokens[index++];
      const operand = factor();
      if (operator === '/' && operand === 0) throw new Error('表达式不能除以零。');
      result = operator === '*' ? result * operand : result / operand;
    }
    return result;
  }
  function sum() {
    let result = product();
    while (tokens[index] === '+' || tokens[index] === '-') {
      const operator = tokens[index++];
      const operand = product();
      result = operator === '+' ? result + operand : result - operand;
    }
    return result;
  }
  const result = sum();
  if (index !== tokens.length) throw new Error('表达式中有无法解析的内容。');
  if (!Number.isFinite(result) || result <= 0) throw new Error('表达式计算后的尺寸必须是大于零的有限数值。');
  return result;
}

function dimensions(part: Part, parentSize?: Vec3): Vec3 {
  if (!part.parametric || !part.formulas) return [...part.size];
  const [baseW, baseH, baseD] = part.size;
  const variables: Record<string, number> = { baseW, baseH, baseD };
  if (parentSize) [variables.parentW, variables.parentH, variables.parentD] = parentSize;
  const size: Vec3 = [...part.size];
  (['w', 'h', 'd'] as const).forEach((axis, i) => {
    const expression = part.formulas?.[axis]?.trim();
    if (expression) size[i] = evaluate(expression, variables);
  });
  return size;
}

// Distance to a rotated child's supporting plane, measured along the parent's
// stacking/side axis. For example, a sideways cylinder rests on its radius.
function anchor(relation: Relation, kind: PrimitiveKind, size: Vec3, localRotation: Quaternion, parentSize: Vec3) {
  if (relation.type === 'attach') return new Vector3();
  const axis = relation.type === 'stack' ? 1 : 0;
  const normal = new Vector3().setComponent(axis, -1).applyQuaternion(localRotation.clone().invert());
  const x = normal.x * size[0] / 2, y = normal.y * size[1] / 2, z = normal.z * size[2] / 2;
  const radial = Math.hypot(x, z);
  let extent: number;
  switch (kind) {
    case 'box': extent = Math.abs(x) + Math.abs(y) + Math.abs(z); break;
    case 'sphere': extent = Math.hypot(x, y, z); break;
    case 'cylinder': extent = Math.abs(y) + radial; break;
    case 'cone': extent = Math.max(y, radial - y); break;
    case 'torus': extent = .78 * radial + Math.hypot(.22 * radial, y); break;
  }
  return new Vector3().setComponent(axis, parentSize[axis] / 2 + extent);
}

type Transform = { center: Vector3; orientation: Quaternion; size: Vec3 };

function solve(parts: Part[]) {
  const byId = new Map<string, Part>();
  for (const part of parts) {
    if (byId.has(part.id)) throw new Error('素体标识不能重复。');
    byId.set(part.id, part);
  }

  const world = new Map<string, Transform>();
  for (const part of parts) {
    const chain: Part[] = [];
    const seen = new Set<string>();
    let cursor = part;
    while (!world.has(cursor.id)) {
      if (seen.has(cursor.id)) throw new Error('不能把素体连接到自身或其下级素体。');
      seen.add(cursor.id);
      chain.push(cursor);
      if (!cursor.relation) break;
      const parent = byId.get(cursor.relation.parentId);
      if (!parent) throw new Error('构成关系中的父素体不存在。');
      cursor = parent;
    }
    for (const child of chain.reverse()) {
      const center = new Vector3(...child.position);
      const orientation = quaternion(child.rotation);
      const parent = child.relation ? world.get(child.relation.parentId) : undefined;
      const size = dimensions(child, parent?.size);
      if (parent && child.relation) {
        center.add(anchor(child.relation, child.kind, size, orientation, parent.size)).applyQuaternion(parent.orientation).add(parent.center);
        orientation.premultiply(parent.orientation);
      }
      if (!vector(center.toArray())) throw new Error('组合后的世界坐标超出数值范围。');
      world.set(child.id, { center, orientation, size });
    }
  }
  return world;
}

/** Returns render poses without modifying the model's local coordinates. */
export function resolveParts(parts: Part[]): Part[] {
  const world = solve(parts);
  return parts.map(part => {
    const { center, orientation, size } = world.get(part.id)!;
    return { ...part, size, position: center.toArray(), rotation: degrees(orientation) };
  });
}

export function validateModel(model: unknown): asserts model is Model {
  if (!record(model) || !named(model.name) || !Array.isArray(model.parts)) throw new Error('模型需要名称和素体列表。');
  if (model.design !== undefined) {
    const d = model.design;
    if (!record(d) || (d.category !== undefined && !(designCategories as readonly unknown[]).includes(d.category))
      || (d.viewDirection !== undefined && (!vector(d.viewDirection) || !d.viewDirection.some(x=>x!==0)))
      || (d.mmPerUnit !== undefined && (typeof d.mmPerUnit !== 'number' || !Number.isFinite(d.mmPerUnit) || d.mmPerUnit <= 0))) {
      throw new Error('无效的设计类别或单位标定。');
    }
    const recipe=d.recipe;
    if(recipe!==undefined && (!record(recipe)||recipe.version!==1||!named(recipe.family)
      ||![0,1,2].includes(Number(recipe.variant))||typeof recipe.variant!=='number'||!vector(recipe.values)
      ||(recipe.omitted!==undefined && (!Array.isArray(recipe.omitted)||!recipe.omitted.every(named)))
      ||(recipe.color!==undefined && (typeof recipe.color!=='string'||!/^#[0-9a-f]{6}$/i.test(recipe.color))))){
      throw new Error('模式设计的输入参数无效。');
    }
    if(d.sequence!==undefined && (!Array.isArray(d.sequence)||!d.sequence.every(named)||new Set(d.sequence).size!==d.sequence.length))throw Error('模式创建顺序无效。');
  }
  const parts: Part[] = [];
  for (const part of model.parts) {
    validatePart(part);
    parts.push(part);
  }
  solve(parts);
  if (model.groups !== undefined) validateGroups(model.groups, new Set(parts.map(part => part.id)));
}

function validateGroups(groups: unknown, partIds: Set<string>): asserts groups is PartGroup[] {
  if (!Array.isArray(groups)) throw new Error('群组需要保存为列表。');
  const ids = new Set<string>();
  for (const group of groups) {
    if (!record(group) || !named(group.id) || !named(group.name) || ids.has(group.id)) {
      throw new Error('每个群组需要名称和唯一标识。');
    }
    if (!Array.isArray(group.partIds) || !group.partIds.length) throw new Error('群组至少需要一个成员。');
    if (new Set(group.partIds).size !== group.partIds.length ||
      !group.partIds.every(id => named(id) && partIds.has(id))) {
      throw new Error('群组成员必须是模型中存在且不重复的部件。');
    }
    ids.add(group.id);
  }
}

export function saveGroup(model: Model, group: PartGroup): Model {
  const groups = model.groups ?? [];
  const next = { ...group, name: group.name.trim(), partIds: [...group.partIds] };
  const updated = groups.some(g => g.id === group.id)
    ? groups.map(g => g.id === group.id ? next : g)
    : [...groups, next];
  validateGroups(updated, new Set(model.parts.map(p => p.id)));
  return { ...model, groups: updated };
}

export function dissolveGroup(model: Model, groupId: string): Model {
  const groups = model.groups ?? [];
  if (!groups.some(g => g.id === groupId)) throw new Error('要解散的群组不存在。');
  return { ...model, groups: groups.filter(g => g.id !== groupId) };
}

/** Preserve connections. Descendants of a moved member inherit its motion exactly once. */
export function translateGroup(model: Model, groupId: string, delta: Vec3): Model {
  const group = model.groups?.find(candidate => candidate.id === groupId);
  if (!group) throw new Error('要移动的群组不存在。');
  if (!vector(delta) || !delta.some(n => n !== 0)) throw new Error('请输入有限且非零的平移量。');
  const members = new Set(group.partIds);
  const byId = new Map(model.parts.map(p => [p.id, p]));
  const world = solve(model.parts);
  const moving = new Set<string>();
  // solve() inserts every parent before its children, even for an unordered model.
  for (const id of world.keys()) {
    const parent = byId.get(id)!.relation?.parentId;
    if (members.has(id) || (parent && moving.has(parent))) moving.add(id);
  }
  const parts = model.parts.map(part => {
    const parent = part.relation?.parentId;
    if (!members.has(part.id) || (parent && moving.has(parent))) return part;
    const offset = new Vector3(...delta);
    if (parent) offset.applyQuaternion(world.get(parent)!.orientation.clone().invert());
    const position = offset.add(new Vector3(...part.position)).toArray();
    return { ...part, position };
  });
  return { ...model, parts };
}

/** Snap to a new anchor, or preserve the full world pose when reparenting/detaching. */
export function setRelation(parts: Part[], childId: string, relation: Relation | null, keepWorld = false): Part[] {
  const child = parts.find(part => part.id === childId);
  if (!child) throw new Error('需要选择一个存在的素体。');
  if (child.relation?.type === relation?.type && child.relation?.parentId === relation?.parentId) return parts;
  const world = solve(parts);
  const oldPose = world.get(childId)!;
  const next: Part = relation ? { ...child, relation, position: [0, 0, 0] } : detach(child, oldPose);
  const result = parts.map(part => part.id === childId ? next : part);
  const solved = solve(result); // Reject a cycle or missing parent before using its transform.
  if (keepWorld && relation) {
    const parent = solved.get(relation.parentId)!;
    const inverse = parent.orientation.clone().invert();
    const relative = oldPose.orientation.premultiply(inverse);
    const offset = anchor(relation, next.kind, solved.get(childId)!.size, relative, parent.size);
    next.position = oldPose.center.sub(parent.center).applyQuaternion(inverse).sub(offset).toArray();
    next.rotation = degrees(relative);
  }
  return result;
}

function detach(part: Part, { center, orientation, size }: Transform): Part {
  // A free part cannot depend on its former parent's variables. Bake that pose
  // before unlinking, while keeping independent expressions editable.
  const usesParent = Object.values(part.formulas ?? {}).some(formula => /\bparent[WHD]\b/.test(formula));
  return {
    ...part, ...(usesParent ? { size, formulas: undefined } : {}),
    position: center.toArray(), rotation: degrees(orientation), relation: null,
  };
}

/** Children of deleted parents become free parts, keeping their world pose. */
export function removeParts(parts: Part[], ids: string[]): Part[] {
  const deleted = new Set(ids);
  const world = solve(parts);
  return parts.filter(part => !deleted.has(part.id)).map(part => {
    if (!part.relation || !deleted.has(part.relation.parentId)) return part;
    return detach(part, world.get(part.id)!);
  });
}

function removeGroupMembers(groups: PartGroup[], deleted: Set<string>): PartGroup[] {
  return groups.map(group => ({ ...group, partIds: group.partIds.filter(id => !deleted.has(id)) }))
    .filter(group => group.partIds.length > 0);
}

export function removeModelParts(model: Model, ids: string[]): Model {
  const parts = removeParts(model.parts, ids);
  return model.groups
    ? { ...model, parts, groups: removeGroupMembers(model.groups, new Set(ids)) }
    : { ...model, parts };
}

export function createProject(name: string, id: string = crypto.randomUUID(), rootId: string = crypto.randomUUID()): Project {
  const model = { name: name.trim(), parts: [] };
  validateModel(model);
  if (!named(id) || !named(rootId)) throw new Error('缺少项目或快照标识。');
  return {
    version: 1, id, snapshots: [{
      id: rootId, parentId: null, title: '建立模型', description: '建立空白模型，等待添加第一个素体。', model,
    }],
  };
}

/** Append, never truncate. A commit against an older snapshot starts another branch. */
export function commitSnapshot(project: Project, parentId: string, model: Model, title: string, description: string, id: string = crypto.randomUUID()): Project {
  const parent = project.snapshots.find(snapshot => snapshot.id === parentId);
  if (!parent) throw new Error('派生的起点快照不存在。');
  if (!named(title) || !named(description)) throw new Error('快照需要步骤名称与修改说明。');
  if (!named(id) || project.snapshots.some(snapshot => snapshot.id === id)) throw new Error('快照标识无效或重复。');
  // Older editing callers replace only model.parts. Remove memberships for
  // actually deleted parts; still reject an arbitrary dangling member on import or edit.
  let next = model;
  if (model.groups?.length) {
    const current = new Set(model.parts.map(part => part.id));
    const removed = new Set(parent.model.parts.filter(part => !current.has(part.id)).map(part => part.id));
    if (removed.size) next = { ...model, groups: removeGroupMembers(model.groups, removed) };
  }
  validateModel(next);
  const snapshot = { id, parentId, title, description, model: structuredClone(next) };
  return { ...project, snapshots: [...project.snapshots, snapshot] };
}

export function getLineage(project: Project, snapshotId: string): Snapshot[] {
  const byId = new Map(project.snapshots.map(snapshot => [snapshot.id, snapshot]));
  const chain: Snapshot[] = [];
  let cursor: string | null = snapshotId;
  while (cursor !== null) {
    const snapshot = byId.get(cursor);
    if (!snapshot || chain.length >= byId.size) throw new Error('找不到完整的演进路径。');
    chain.push(snapshot);
    cursor = snapshot.parentId;
  }
  return chain.reverse();
}

/** Validate loaded/imported JSON, including every version and both dependency graphs. */
export function parseProject(value: unknown): Project {
  if (!record(value) || value.version !== 1 || !named(value.id)
    || !Array.isArray(value.snapshots) || !value.snapshots.length) throw new Error('不是有效的素体模型项目。');
  const snapshots: Snapshot[] = [];
  const previous = new Set<string>();
  for (const snapshot of value.snapshots) {
    if (!record(snapshot) || !named(snapshot.id) || previous.has(snapshot.id)
      || !named(snapshot.title) || !named(snapshot.description)) throw new Error('快照数据不完整或标识重复。');
    const parentId = snapshot.parentId;
    if (parentId === null ? snapshots.length !== 0 : !named(parentId) || !previous.has(parentId)) {
      throw new Error('快照历史中存在无效的派生关系。');
    }
    validateModel(snapshot.model);
    snapshots.push({
      id: snapshot.id, parentId: parentId as string | null, model: snapshot.model,
      title: snapshot.title, description: snapshot.description,
    });
    previous.add(snapshot.id);
  }
  const result: Project = { version: 1, id: value.id, snapshots };
  if (value.build !== undefined) {
    const b=value.build;
    if(!record(b)||![b.source,b.goal,b.scope,b.depth,b.policy,b.lastStep].every(named)
      ||!Number.isSafeInteger(b.count)||!Number.isSafeInteger(b.limit)||Number(b.limit)<Number(b.count)||Number(b.count)<1
      ||!Array.isArray(b.answers)||!b.answers.every(x=>record(x)&&named(x.question)&&named(x.answer))
      ||!Array.isArray(b.panels)||!b.panels.every(named)
      || snapshots.find(s=>s.id===b.lastStep)?.model.parts.length!==b.count)
      throw new Error('工程的建模方案与创建记录不一致。');
    const c=b.control;
    if(b.alternatives!==undefined){
      if(!Array.isArray(b.alternatives)||b.alternatives.length!==2)throw Error('同类方案数量无效。');
      for(const alt of b.alternatives){
        if(!record(alt)||!named(alt.title)||!named(alt.detail))throw Error('同类方案记录无效。');
        validateModel(alt.model);
        if(!alt.model.parts.length||alt.model.parts.length>700||alt.model.design?.category!==snapshots.find(s=>s.id===b.lastStep)?.model.design?.category)throw Error('同类方案超出当前设计范围。');
      }
    }
    if(c!==undefined&&(!record(c)||![c.id,c.target,c.label,c.unit].every(named)
      ||![c.min,c.value,c.max].every(Number.isFinite)||Number(c.min)>=Number(c.max)
      ||Number(c.min)>Number(c.value)||Number(c.value)>Number(c.max)
      ||!snapshots.find(s=>s.id===b.lastStep)?.model.parts.some(p=>p.id===c.target)))
      throw new Error('建模方案的主参数范围无效。');
    result.build=b as BuildRecord;
  }
  return structuredClone(result);
}
