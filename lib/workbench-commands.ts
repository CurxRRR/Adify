import { categoryOf, num } from './design-study.ts';
import { normalizeQuantities } from './pattern-catalog.ts';
import {
  resolveParts,
  type BuildRecord,
  type Model,
} from './primitive-model.ts';
import {
  liveDrivers,
  solveParameters,
  updateEdits,
  type ParameterEdit,
} from './parameter-set.ts';
import { factorFor, unitFor, type Driver } from './design-drivers.ts';
import { difference, type AssistantReply } from './primitive-proposal.ts';

type Scope = { model: Model; ids: string[]; build?: BuildRecord };
const aliases: Record<string, string[]> = {
  bore: ['缸径', '缸筒直径', '气缸直径', '缸筒外径'],
  repeat: ['散热片数量', '每缸散热片', '散热片数', '散热片'],
  pitch: ['片间距', '散热片间距', '片距'],
  'fin-thickness': ['片厚', '散热片厚'],
  'fin-extension': ['散热片伸出'],
  'rocker-angle': ['摇臂角度', '摇臂罩角度', '摇臂角', '摇臂外倾角'],
  pushrod: ['推杆直径', '推杆套管直径'],
  'duct-diameter': ['弯管直径', '弯管外径', '管径'],
  'stage-count': ['泵级数', '泵级', '级数', '离心泵', '泵体', '泵'],
  'stage-length': ['级距', '级间距', '单级节距', '泵壳节距'],
  'impeller-angle': ['叶轮相位', '叶轮角度'],
  'impeller-diameter': ['叶轮直径'],
  'fan-pitch': ['风叶角度', '风叶角'],
  'winding-diameter': ['绕组直径', '铜线直径'],
  'motor-fins': ['电机散热筋数', '散热筋数量', '散热筋数'],
  'motor-length': ['电机长度', '机座长度'],
  'needle-angle': ['指针角度', '表针角度', '表针'],
  'inlet-bolts': ['吸入口螺栓', '吸入法兰螺栓', '进水口螺栓'],
  'outlet-bolts': ['压出口螺栓', '压出法兰螺栓', '出水口螺栓'],
  axis0: ['宽度', '基础宽', '宽'],
  axis1: ['高度', '基础高', '高'],
  axis2: ['深度', '基础深', '深'],
  turn: ['旋转角', '旋转'],
};
const normalized = (s: string) => s.replace(/[^\S\n]/g, '').toLowerCase();
const valueText = (d: Driver, v: number, scale?: number) =>
  num(v * factorFor(d, scale)) + ' ' + unitFor(d, scale);
const question = (text: string, options: string[] = []): AssistantReply => ({
  type: 'question',
  question: text,
  options,
});
export function suggestions(scope: Scope) {
  const { model, ids, build } = scope;
  const ds = liveDrivers(
    model,
    resolveParts(model.parts),
    categoryOf(model),
    ids,
    build?.control,
  );
  const examples: string[] = [];
  const seen = new Set<string>();
  const preferred = new Map<string, number>([
    ['repeat', 12],
    ['bore', 1.2],
    ['duct-diameter', 0.48],
    ['stage-count', 6],
    ['motor-fins', 40],
    ['inlet-bolts', 12],
  ]);
  const prioritized = [...preferred.keys()].flatMap((id) =>
    ds.filter((d) => d.id === id && d.section),
  );
  for (const d of [...prioritized, ...ds]) {
    const group = d.id.startsWith('pattern-') ? d.id : (d.section ?? d.id);
    if (seen.has(group)) continue;
    const suggested = preferred.get(d.id);
    const next =
      suggested !== undefined &&
      d.section &&
      suggested >= d.min &&
      suggested <= d.max &&
      suggested !== d.value
        ? suggested
        : d.repeat
          ? d.value + 2 <= d.max
            ? d.value + 2
            : d.value - (d.step ?? 1)
          : Number((d.value + (d.max - d.value) * 0.35).toPrecision(3));
    if (next > d.max || next < d.min || next === d.value) continue;
    seen.add(group);
    examples.push(
      d.label + '改为 ' + valueText(d, next, model.design?.mmPerUnit),
    );
    if (examples.length === 3) break;
  }
  return examples;
}

// The portable workbench is network-free. Commands here refer to real controls,
// with the same solver, unit conversion and confirmation boundary as the sliders.
export function localReply(scope: Scope, text: string): AssistantReply {
  const { model, ids, build } = scope,
    scale = model.design?.mmPerUnit;
  const world = resolveParts(model.parts),
    category = categoryOf(model);
  const drivers = liveDrivers(model, world, category, ids, build?.control);
  const source = normalized(normalizeQuantities(text))
    .replace(/[，、；;\n]/g, ',')
    .replace(/[。！？?]+$/, '');
  if (!drivers.length)
    return question(
      '当前快照还没有可调整的部件。请先添加素体，或切到已有部件的快照。',
    );
  const list = () =>
    question(
      '当前范围可调 ' +
        drivers.length +
        ' 项：\n' +
        drivers
          .map((d) => d.label + '  ' + valueText(d, d.value, scale))
          .join('\n'),
      suggestions(scope),
    );
  if (
    /^(有哪些参数|可调参数|参数列表|参数|帮助|能调什么|可以调什么|查看参数|列出参数|有哪些可调参数)$/.test(
      source,
    )
  )
    return list();
  if (/^(模型信息|当前模型|选中了什么|多少个部件|有多少个素体)$/.test(source)) {
    const parts = ids.length
      ? model.parts.filter((p) => ids.includes(p.id))
      : model.parts;
    return question(
      model.name +
        ' · ' +
        (ids.length ? '选中 ' : '共 ') +
        parts.length +
        ' 个素体，' +
        (model.groups?.length ?? 0) +
        ' 个群组。\n' +
        parts
          .slice(0, 5)
          .map((p) => p.name)
          .join('、') +
        (parts.length > 5 ? ' 等。' : '。'),
      suggestions(scope),
    );
  }
  const names = drivers
    .flatMap((d) =>
      [
        d.label,
        ...(d.aliases ?? []),
        ...(d.id === 'repeat' && !d.section ? [] : (aliases[d.id] ?? [])),
      ].map((name) => ({
        d,
        name: normalized(name),
      })),
    )
    .sort((a, b) => b.name.length - a.name.length);
  let edits: ParameterEdit[] = [];
  for (const raw of source.split(/,|然后|并且|同时/).filter(Boolean)) {
    const chunk = raw.replace(
      /^(请|帮我|将|把|让|设置|调整|选中的|当前|这个|每个|的)+/,
      '',
    );
    const match = names.find(({ name }) => chunk.startsWith(name));
    if (!match)
      return question(
        '本地模式按参数名称和目标值修改。请选一个示例，或输入“参数列表”。',
        suggestions(scope),
      );
    const { d, name } = match;
    const value = chunk
      .slice(name.length)
      .replace(
        /^(的|从[-\d.]+[级片件组条]?|改成|改为|改到|改|设为|设置为|变为|调到|调整到|调整为|调成|调为|到|为|=|：|:)+/,
        '',
      )
      .replace(/^([一二三四五六七八九])(?=级|片|组|件|条|$)/, (s) =>
        String('零一二三四五六七八九'.indexOf(s)),
      );
    if (!value || /^(范围|多少|是多少|当前值)$/.test(value)) {
      return question(
        d.label +
          '：当前 ' +
          valueText(d, d.value, scale) +
          '，可调范围 ' +
          valueText(d, d.min, scale) +
          ' 至 ' +
          valueText(d, d.max, scale) +
          '。\n' +
          d.rule,
        [d.label + '改为 '],
      );
    }
    const parsed = value.match(
      /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(mm|毫米|厘米|cm|米|m|u|°|度|组|级|个|片|件|条|层|枚|颗|轮|节|列|根|榀)?$/,
    );
    if (!parsed)
      return question(
        '请直接给出「' +
          d.label +
          '」的目标值，例如 ' +
          d.label +
          '改为 ' +
          valueText(d, d.value, scale) +
          '。',
        [d.label + '改为 '],
      );
    const suffix = parsed[2];
    if (
      suffix &&
      ['mm', '毫米', 'cm', '厘米', '米', 'm'].includes(suffix) &&
      !scale
    )
      throw Error(
        '当前模型未标定毫米比例，请先在修改器的「单位」中标定，或使用模型单位 u。',
      );
    if (
      suffix &&
      !(
        d.degrees
          ? ['°', '度']
          : d.repeat
            ? [unitFor(d), '个', '件']
            : ['mm', '毫米', '厘米', 'cm', '米', 'm', 'u']
      ).includes(suffix)
    )
      throw Error('「' + d.label + '」请使用 ' + unitFor(d, scale) + '。');
    edits = updateEdits(
      edits,
      d,
      ids,
      String(
        Number(parsed[1]) *
          (suffix === 'cm' || suffix === '厘米'
            ? 10
            : suffix === 'm' || suffix === '米'
              ? 1000
              : 1),
      ),
      suffix === 'u' ? 1 : factorFor(d, scale),
    );
  }
  const result = solveParameters(model, world, category, edits, build?.control);
  if (result.error) throw Error(result.error);
  if (!result.changed.size)
    return question('当前已经是这个值，没有修改模型。', suggestions(scope));
  const summary = result.applied
    .map(
      ({ driver: d, value }) =>
        d.label +
        '：' +
        valueText(d, d.value, scale) +
        ' → ' +
        valueText(d, value, scale),
    )
    .join('；');
  return {
    type: 'proposal',
    title:
      result.applied.length > 1
        ? '组合参数联动'
        : result.applied[0].driver.label,
    summary: summary + '。' + result.changed.size + ' 个部件变化。',
    model: result.model,
    differences: difference(model, result.model),
  };
}
