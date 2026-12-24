import {
  dissolveGroup,
  makePart,
  primitiveKinds,
  primitiveNames,
  relationNames,
  removeModelParts,
  resolveParts,
  saveGroup,
  translateGroup,
  validateModel,
  type Model,
  type Part,
  type PartGroup,
  type Vec3,
} from './primitive-model.ts';

const fields = [
  'name',
  'kind',
  'size',
  'position',
  'rotation',
  'color',
  'relation',
  'parametric',
  'formulas',
] as const;
type Field = (typeof fields)[number];
const labels: Record<Field, string> = {
  name: '名称',
  kind: '形态',
  size: '基础尺寸',
  position: '位置偏移',
  rotation: '旋转角度',
  color: '颜色',
  relation: '连接',
  parametric: '参数化',
  formulas: '尺寸公式',
};
type Difference = {
  name: string;
  action: '新增' | '移除' | '修改' | '联动';
  changes: string[];
};
export type AssistantReply =
  | { type: 'question'; question: string; options: string[] }
  | {
      type: 'proposal';
      title: string;
      model: Model;
      differences: Difference[];
      summary?: string;
    };

export const proposalInstructions = [
  '你是素体建模设计师。先判断用户是否说清目标、部件、关联和关键取舍；缺少影响造型的信息时先用中文问一个具体问题，附可选回答。已清楚则提出几何修改，不执行。只回复以下两种 JSON 之一：',
  '{"type":"question","question":"…","options":["…","…"]}',
  '{"type":"proposal","title":"步骤名称","actions":[{"op":"edit","id":"已有 id","values":{"color":"#bc795d"}},{"op":"add","id":"新 id","values":{"name":"部件名","kind":"box","size":[1,1,1],"relation":{"type":"stack","parentId":"已有 id"},"position":[0,0,0]}}]}',
  '支持 add / edit / remove。remove 只含 op、id。仅改动当前请求涉及的部件。存在选区时，所选素体或所选群组的成员是默认直接编辑对象。新增必须指定 name、kind。edit 的 values 仅传要改的字段。允许 name,kind,size,position,rotation,color,relation,parametric,formulas；kind 是 box/cylinder/sphere/cone/torus。size 是宽高深；世界 Y 向上；rotation 是局部 XYZ 角度。自由 relation=null 时 position 为世界中心。stack 上叠，side 右侧，attach 随附；连接后的 position 为锚点偏移。',
  '群组是具名成员集合，不等于父子连接。groups 给出群组 ID、名称和 partIds；selectedGroupId 表示当前选中的群组。创建：{"op":"group-add","id":"新组 id","values":{"name":"组名","partIds":["成员 id"]}}。改名或调整成员：{"op":"group-edit","id":"已有组 id","values":{"name":"新名","partIds":["最终完整成员列表"]}}，只传有变化的字段。新增部件的动作须排在引用它的群组之前。groups 中 membersOmitted=true 时缺少完整成员信息，不猜测替换名单。不能明确定位群组时先提问。',
  '解组只移除群组定义，禁止误删成员：{"op":"group-remove","id":"已有组 id"}。整体移动群组：{"op":"group-move","id":"已有组 id","values":{"delta":[0,1,0]}}，delta 是世界 X/Y/Z 位移；用一个群组操作，不再对各成员复制位移。修改整组颜色、形态则对目标成员分别 edit。',
  '颜色用 #rrggbb。parametric:true 时 formulas 如 {"w":"parentW * 0.85","h":"baseH"}，仅使用 baseW/H/D、parentW/H/D 的各完整变量名、数值、四则和括号。不生成代码、命令或工具调用。提供的部件 ID 必须精确使用；不得假设未展示的部件。若无选择且指代不清请提问。',
].join('\n');

type Turn = { role: 'user' | 'assistant'; text: string };
export function assistantContext(
  model: Model,
  selected: string[],
  turns: Turn[],
  groupName?: string,
  groupId?: string,
) {
  const parts: Part[] = [];
  const ids = new Set(selected);
  const groups = model.groups ?? [];
  const namedMatches = groups.filter(
    (g) =>
      g.name === groupName &&
      g.partIds.length === ids.size &&
      g.partIds.every((id) => ids.has(id)),
  );
  const focused =
    groups.find((g) => g.id === groupId) ??
    (namedMatches.length === 1 ? namedMatches[0] : undefined);
  const recent: Turn[] = [];
  let remaining = 5500;
  for (const turn of turns.slice(1).reverse()) {
    remaining -= JSON.stringify(turn).length;
    if (remaining < 0) break;
    recent.unshift(turn);
  }
  const context = {
    model: model.name,
    partCount: model.parts.length,
    groupCount: groups.length,
    selectedGroup: focused?.name ?? groupName,
    selectedGroupId: focused?.id,
    groups: [] as (
      | PartGroup
      | { id: string; name: string; memberCount: number; membersOmitted: true }
    )[],
    selected: [] as string[],
    parts,
    conversation: turns.length ? [turns[0], ...recent] : [],
  };
  // The existing canvas text endpoint accepts up to 32k characters of reference data.
  remaining = 31950 - JSON.stringify(context).length;
  function includeGroup(group: PartGroup, allowance: number) {
    const summary = {
      id: group.id,
      name: group.name,
      memberCount: group.partIds.length,
      membersOmitted: true as const,
    };
    const entry =
      JSON.stringify(group).length + 1 <= allowance ? group : summary;
    const cost = JSON.stringify(entry).length + 1;
    if (cost > allowance) return 0;
    context.groups.push(entry);
    remaining -= cost;
    return cost;
  }
  function includePart(part: Part) {
    const cost =
      JSON.stringify(part).length +
      (ids.has(part.id) ? JSON.stringify(part.id).length : 0) +
      2;
    if (cost > remaining) return;
    remaining -= cost;
    parts.push(part);
    if (ids.has(part.id)) context.selected.push(part.id);
  }
  if (focused) includeGroup(focused, Math.floor(remaining / 2));
  for (const p of model.parts) if (ids.has(p.id)) includePart(p);
  // Preserve room for actual geometry even when the file contains many groups.
  let groupAllowance = Math.floor(remaining / 3);
  for (const g of groups)
    if (g !== focused) groupAllowance -= includeGroup(g, groupAllowance);
  for (const p of model.parts) if (!ids.has(p.id)) includePart(p);
  if (model.parts.length && !parts.length)
    throw new Error(
      '部件信息过长，无法放入模型上下文。请缩短名称或参数式再试。',
    );
  return JSON.stringify(context);
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const compact = (values: number[]) =>
  values.map((n) => Number(n.toFixed(3))).join(' × ');

function print(part: Part, field: Field, names: Map<string, string>) {
  switch (field) {
    case 'size':
    case 'position':
    case 'rotation':
      return compact(part[field]);
    case 'kind':
      return primitiveNames[part.kind];
    case 'relation':
      return part.relation
        ? relationNames[part.relation.type] +
            ' · ' +
            names.get(part.relation.parentId)
        : '自由';
    case 'formulas':
      return (
        Object.entries(part.formulas ?? {})
          .map(([k, v]) => k.toUpperCase() + '=' + v)
          .join('；') || '无'
      );
    case 'parametric':
      return part.parametric ? '是' : '否';
    default:
      return part[field];
  }
}

export function difference(before: Model, after: Model) {
  const result: Difference[] = [];
  const previous = new Map(before.parts.map((p) => [p.id, p]));
  const next = new Map(after.parts.map((p) => [p.id, p]));
  const names = new Map(
    [...previous.values(), ...next.values()].map((p) => [p.id, p.name]),
  );
  const oldWorld = new Map(resolveParts(before.parts).map((p) => [p.id, p]));
  for (const world of resolveParts(after.parts)) {
    const part = next.get(world.id)!,
      old = previous.get(part.id);
    if (!old) {
      result.push({
        name: part.name,
        action: '新增',
        changes: [
          print(part, 'kind', names) + ' · ' + print(world, 'size', names),
          print(part, 'relation', names),
          '世界中心 ' + compact(world.position) + ' · ' + part.color,
        ],
      });
      continue;
    }
    const changes = fields
      .filter((key) => !same(old[key], part[key]))
      .map(
        (key) =>
          labels[key] +
          '：' +
          print(old, key, names) +
          ' → ' +
          print(part, key, names),
      );
    if (changes.length)
      result.push({ name: part.name, action: '修改', changes });
    else {
      const prior = oldWorld.get(part.id)!;
      const dependent = (['size', 'position', 'rotation'] as const)
        .filter((key) => !same(prior[key], world[key]))
        .map(
          (key) =>
            ({ size: '解算尺寸', position: '世界中心', rotation: '世界角度' })[
              key
            ] +
            '：' +
            compact(prior[key]) +
            ' → ' +
            compact(world[key]),
        );
      if (dependent.length)
        result.push({ name: part.name, action: '联动', changes: dependent });
    }
  }
  for (const part of previous.values())
    if (!next.has(part.id))
      result.push({
        name: part.name,
        action: '移除',
        changes: [
          print(part, 'kind', names) + ' · ' + print(part, 'relation', names),
        ],
      });
  const oldGroups = new Map(before.groups?.map((g) => [g.id, g]));
  const newGroups = new Map(after.groups?.map((g) => [g.id, g]));
  const listNames = (ids: string[]) =>
    ids.map((id) => names.get(id) ?? id).join('、');
  for (const group of newGroups.values()) {
    const old = oldGroups.get(group.id),
      name = '群组 · ' + group.name;
    if (!old) {
      result.push({
        name,
        action: '新增',
        changes: ['成员：' + listNames(group.partIds)],
      });
      continue;
    }
    const changes: string[] = [];
    if (old.name !== group.name)
      changes.push('名称：' + old.name + ' → ' + group.name);
    if (!same(old.partIds, group.partIds)) {
      const added = group.partIds.filter((id) => !old.partIds.includes(id));
      const removed = old.partIds.filter((id) => !group.partIds.includes(id));
      if (added.length) changes.push('加入：' + listNames(added));
      if (removed.length) changes.push('移出：' + listNames(removed));
      if (!added.length && !removed.length)
        changes.push(
          '成员顺序：' +
            listNames(old.partIds) +
            ' → ' +
            listNames(group.partIds),
        );
    }
    if (changes.length) result.push({ name, action: '修改', changes });
  }
  for (const group of oldGroups.values())
    if (!newGroups.has(group.id)) {
      result.push({
        name: '群组 · ' + group.name,
        action: '移除',
        changes: ['解除分组：' + listNames(group.partIds)],
      });
    }
  return result;
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function label(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim();
}

function applyGroupAction(
  model: Model,
  id: string,
  action: Record<string, unknown>,
): Model {
  const op = action.op;
  const keys = op === 'group-remove' ? ['op', 'id'] : ['op', 'id', 'values'];
  if (Object.keys(action).some((key) => !keys.includes(key)))
    throw new Error('群组操作包含未知字段。');
  if (op === 'group-remove') return dissolveGroup(model, id);
  const values = action.values;
  if (!object(values)) throw new Error('群组操作缺少参数。');
  if (op === 'group-move') {
    const delta = values.delta;
    if (
      Object.keys(values).length !== 1 ||
      !Array.isArray(delta) ||
      delta.length !== 3 ||
      !delta.every(Number.isFinite)
    ) {
      throw new Error('群组平移仅接受世界坐标下的三个有限位移数。');
    }
    return translateGroup(model, id, delta as Vec3);
  }
  if (
    (op !== 'group-add' && op !== 'group-edit') ||
    !Object.keys(values).length ||
    Object.keys(values).some((key) => key !== 'name' && key !== 'partIds')
  )
    throw new Error('不支持的群组操作或字段。');
  const current = model.groups?.find((g) => g.id === id);
  if (op === 'group-add' && current) throw new Error('新增群组的标识已存在。');
  if (op === 'group-edit' && !current) throw new Error('要编辑的群组不存在。');
  const name = Object.hasOwn(values, 'name') ? values.name : current?.name;
  const partIds = Object.hasOwn(values, 'partIds')
    ? values.partIds
    : current?.partIds;
  if (!label(name) || !Array.isArray(partIds) || !partIds.every(label))
    throw new Error('群组需要有效名称和成员标识。');
  return saveGroup(model, { id, name, partIds });
}

export function parseAssistantReply(
  text: string,
  model: Model,
): AssistantReply {
  let data: unknown;
  try {
    data = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
  } catch {
    throw new Error('回复不是有效的 JSON，未修改模型。可补充要求后重新发送。');
  }
  if (!object(data)) throw new Error('回复格式无效。');
  if (
    data.type === 'question' &&
    label(data.question) &&
    Array.isArray(data.options) &&
    data.options.every(label)
  ) {
    return { type: 'question', question: data.question, options: data.options };
  }
  if (
    data.type !== 'proposal' ||
    !label(data.title) ||
    !Array.isArray(data.actions) ||
    !data.actions.length
  )
    throw new Error('未收到有效的提问或几何方案。');
  let proposal = { ...model };
  for (const action of data.actions) {
    if (!object(action) || !label(action.id))
      throw new Error('修改缺少部件或群组标识。');
    if (typeof action.op === 'string' && action.op.startsWith('group-')) {
      proposal = applyGroupAction(proposal, action.id, action);
      continue;
    }
    const original = proposal.parts.find((p) => p.id === action.id);
    if (action.op === 'remove' && original) {
      proposal = removeModelParts(proposal, [original.id]);
      continue;
    }
    if (
      !['add', 'edit'].includes(String(action.op)) ||
      !object(action.values) ||
      Object.keys(action.values).some((key) => !fields.includes(key as Field))
    )
      throw new Error('方案包含不支持的操作或字段。');
    const values = action.values;
    if (action.op === 'add') {
      if (
        original ||
        !label(values.name) ||
        !primitiveKinds.includes(values.kind as Part['kind'])
      )
        throw new Error('新增部件需要唯一标识、名称和有效形态。');
      proposal.parts = [
        ...proposal.parts,
        {
          ...makePart(values.kind as Part['kind'], { id: action.id }),
          ...values,
        },
      ];
    } else {
      if (!original) throw new Error('找不到要编辑的部件：' + action.id);
      proposal.parts = proposal.parts.map((p) =>
        p === original ? { ...p, ...values } : p,
      );
    }
  }
  validateModel(proposal);
  const differences = difference(model, proposal);
  if (!differences.length)
    throw new Error('该方案没有改变模型。请指定要修改的部件、关系或群组。');
  return { type: 'proposal', title: data.title, model: proposal, differences };
}
