'use client';
import { textField } from '@/lib/utils';

import { useState, type SubmitEvent } from 'react';
import {
  Box,
  Check,
  ChevronDown,
  GitBranch,
  Layers3,
  Plus,
  SlidersHorizontal,
  Trash2,
  Variable,
} from 'lucide-react';
import {
  primitiveNames as kindNames,
  relationNames,
  removeModelParts,
  resolveParts,
  setRelation,
  type Model,
  type Part,
  type PrimitiveKind,
  type Relation,
  type Vec3,
} from '@/lib/primitive-model';

export type ApplyEdit = (
  model: Model,
  title: string,
  description: string,
  selection?: string[],
) => Promise<boolean>;

function VectorFields({
  label,
  values,
  labels,
  positive,
}: {
  label: string;
  values: Vec3;
  labels: string[];
  positive?: boolean;
}) {
  return (
    <fieldset className="ps-vector">
      <legend>{label}</legend>
      <div>
        {values.map((v, i) => (
          <label key={i}>
            <span>{labels[i]}</span>
            <input
              aria-label={label + labels[i]}
              name={label + i}
              type="number"
              step="any"
              min={positive ? Number.MIN_VALUE : undefined}
              defaultValue={v}
              required
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type Props = {
  model: Model;
  ids: string[];
  apply: ApplyEdit;
  onAdd: () => void;
  report: (message: string) => void;
};

export function PrimitiveInspector({
  model,
  ids,
  apply,
  onAdd,
  report,
}: Props) {
  const selected = ids
    .map((id) => model.parts.find((p) => p.id === id))
    .filter((p): p is Part => !!p);
  const part = selected[0];
  const [relation, setRelationType] = useState<Relation['type'] | ''>(
    part?.relation?.type || '',
  );
  const [parentId, setParentId] = useState(
    part?.relation?.parentId ||
      model.parts.find((p) => !ids.includes(p.id))?.id ||
      '',
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (!part)
    return (
      <div className="ps-help">
        <Box />
        <h3>从一个素体开始</h3>
        <p>点选画布或构成树里的部件，查看它的参数和连接关系。</p>
        <button className="ps-primary" onClick={onAdd}>
          <Plus />
          添加素体
        </button>
      </div>
    );
  function remove() {
    const names = selected.map((p) => p.name).join('、');
    void apply(
      removeModelParts(model, ids),
      '移除素体',
      '移除' + names + '；其余部件保留，旧版本仍可查看。',
      [],
    );
  }
  const deleteControl = (
    <button
      type="button"
      className="ps-delete"
      onClick={() => (confirmDelete ? remove() : setConfirmDelete(true))}
    >
      <Trash2 />
      {confirmDelete ? '确认移除所选素体' : '移除所选素体'}
    </button>
  );
  if (selected.length > 1)
    return (
      <div className="ps-multi">
        <span className="ps-kicker">多选构成</span>
        <h3>已选 {selected.length} 个部件</h3>
        <p>用「{part.name}」作主件，让其余所选素体保持原位随它移动。</p>
        <ul>
          {selected.map((p) => (
            <li key={p.id}>
              <i style={{ background: p.color }} />
              {p.name}
            </li>
          ))}
        </ul>
        <button
          className="ps-primary"
          onClick={() => {
            try {
              let parts = model.parts;
              for (const p of selected.slice(1))
                parts = setRelation(
                  parts,
                  p.id,
                  { type: 'attach', parentId: part.id },
                  true,
                );
              void apply(
                { ...model, parts },
                '组合所选素体',
                selected
                  .slice(1)
                  .map((p) => p.name)
                  .join('、') +
                  ' 随附于「' +
                  part.name +
                  '」，保留当前世界姿态。',
              );
            } catch (e) {
              report(e instanceof Error ? e.message : String(e));
            }
          }}
        >
          <Layers3 />
          建立随附关系
        </button>
        <button className="ps-secondary" onClick={onAdd}>
          <Plus />
          以主件为基准添加
        </button>
        {deleteControl}
      </div>
    );

  const world = resolveParts(model.parts).find((p) => p.id === part.id)!;
  function convert() {
    const updated = {
      ...part,
      parametric: true,
      formulas: { w: 'baseW', h: 'baseH', d: 'baseD' },
    };
    void apply(
      {
        ...model,
        parts: model.parts.map((p) => (p.id === part.id ? updated : p)),
      },
      '转为参数化素体',
      '「' +
        part.name +
        '」的宽、高、深现在由三个可编辑表达式驱动，初始几何不变。',
    );
  }
  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const vec = (key: string): Vec3 =>
      [0, 1, 2].map((i) => Number(data.get(key + i))) as Vec3;
    try {
      const newRelation = relation ? { type: relation, parentId } : null;
      const relChanged =
        (part.relation?.parentId || '') !== (newRelation?.parentId || '') ||
        part.relation?.type !== newRelation?.type;
      let parts = relChanged
        ? setRelation(model.parts, part.id, newRelation, !newRelation)
        : model.parts;
      const related = parts.find((p) => p.id === part.id)!;
      const position = vec('位置偏移'),
        rotation = vec('旋转角度');
      const updated: Part = {
        ...related,
        name: textField(data, 'name'),
        kind: data.get('kind') as PrimitiveKind,
        color: textField(data, 'color'),
        size: vec('基础尺寸'),
        position:
          relChanged &&
          position.every((v, i) => Math.abs(v - part.position[i]) < 1e-8)
            ? related.position
            : position,
        rotation:
          relChanged &&
          rotation.every((v, i) => Math.abs(v - part.rotation[i]) < 1e-8)
            ? related.rotation
            : rotation,
      };
      if (part.parametric) {
        const values: NonNullable<Part['formulas']> = {};
        for (const key of ['w', 'h', 'd'] as const) {
          const formula = textField(data, key);
          if (formula) values[key] = formula;
        }
        const detachedFormula =
          relChanged &&
          !newRelation &&
          Object.values(values).some((v) => v.includes('parent'));
        updated.formulas = detachedFormula ? related.formulas : values;
        if (detachedFormula) updated.size = related.size;
      }
      parts = parts.map((p) => (p.id === part.id ? updated : p));
      const diffs: string[] = [];
      if (part.name !== updated.name)
        diffs.push('更名为「' + updated.name + '」');
      if (part.kind !== updated.kind)
        diffs.push(kindNames[part.kind] + ' 深化为 ' + kindNames[updated.kind]);
      if (relChanged)
        diffs.push(
          newRelation
            ? relationNames[newRelation.type] +
                '于「' +
                parts.find((p) => p.id === newRelation.parentId)?.name +
                '」'
            : '脱离父件，独立放置',
        );
      if (part.size.some((v, i) => v !== updated.size[i]))
        diffs.push('基础尺寸 → ' + updated.size.join(' × '));
      if (part.color.toLowerCase() !== updated.color.toLowerCase())
        diffs.push('颜色 → ' + updated.color);
      if (part.position.some((v, i) => v !== updated.position[i]))
        diffs.push('偏移 → ' + updated.position.join(', '));
      if (part.rotation.some((v, i) => v !== updated.rotation[i]))
        diffs.push('旋转 → ' + updated.rotation.join(', ') + '°');
      if (
        ['w', 'h', 'd'].some(
          (k) =>
            part.formulas?.[k as 'w' | 'h' | 'd'] !==
            updated.formulas?.[k as 'w' | 'h' | 'd'],
        )
      )
        diffs.push('更新参数式');
      if (!diffs.length) {
        report('没有待保存的改动。');
        return;
      }
      void apply(
        { ...model, parts },
        relChanged
          ? '调整构成关系'
          : part.kind !== updated.kind
            ? '深化素体'
            : '修改部件',
        '「' + part.name + '」：' + diffs.join('；') + '。',
      );
    } catch (error) {
      report(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <form className="ps-inspector-form" onSubmit={save}>
      <div className="ps-part-heading">
        <span className="ps-part-symbol">
          <Box />
        </span>
        <div>
          <span className="ps-kicker">{kindNames[part.kind]}</span>
          <h3>{part.name}</h3>
        </div>
      </div>
      <label className="ps-field">
        部件名称
        <input required name="name" maxLength={100} defaultValue={part.name} />
      </label>
      <div className="ps-two">
        <label className="ps-field">
          素体形态
          <select name="kind" defaultValue={part.kind}>
            {Object.entries(kindNames).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="ps-field">
          表面颜色
          <input
            aria-label="表面颜色"
            name="color"
            type="color"
            defaultValue={part.color}
          />
        </label>
      </div>
      <div className="ps-section-title">
        <SlidersHorizontal />
        几何参数
      </div>
      <VectorFields
        label="基础尺寸"
        values={part.size}
        labels={['宽', '高', '深']}
        positive
      />
      {part.parametric ? (
        <details className="ps-formulas" open>
          <summary>
            <Variable />
            参数化表达式
            <ChevronDown />
          </summary>
          <p>
            自身基础量 baseW / H / D；父件解算量 parentW / H /
            D。支持四则与括号。
          </p>
          {(['w', 'h', 'd'] as const).map((key, i) => (
            <label key={key}>
              <span>{'WHD'[i]} =</span>
              <input
                aria-label={'公式 ' + key}
                name={key}
                defaultValue={part.formulas?.[key] || ''}
                placeholder={['baseW', 'baseH', 'baseD'][i]}
              />
              <output>{Number(world.size[i].toFixed(3))}</output>
            </label>
          ))}
        </details>
      ) : (
        <button className="ps-param-button" type="button" onClick={convert}>
          <Variable />
          转换为参数化式<span>＋</span>
        </button>
      )}
      <div className="ps-section-title">
        <GitBranch />
        构成关系
      </div>
      <div className="ps-two">
        <label className="ps-field">
          连接方式
          <select
            aria-label="连接方式"
            value={relation}
            onChange={(e) => setRelationType(e.target.value as typeof relation)}
          >
            <option value="">自由放置</option>
            {Object.entries(relationNames).map(([k, v]) => (
              <option key={k} value={k} disabled={model.parts.length < 2}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="ps-field">
          父部件
          <select
            aria-label="父部件"
            disabled={!relation}
            value={relation ? parentId : ''}
            onChange={(e) => setParentId(e.target.value)}
          >
            {!relation && <option value="">无</option>}
            {model.parts
              .filter((p) => p.id !== part.id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
      </div>
      <details className="ps-transform">
        <summary>
          位置与旋转
          <ChevronDown />
        </summary>
        <VectorFields
          label="位置偏移"
          labels={['X', 'Y', 'Z']}
          values={part.position}
        />
        <VectorFields
          label="旋转角度"
          labels={['X°', 'Y°', 'Z°']}
          values={part.rotation}
        />
      </details>
      <button className="ps-primary" type="submit">
        <Check />
        应用修改并存快照
      </button>
      {deleteControl}
    </form>
  );
}
