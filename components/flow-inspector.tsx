'use client';
import {
  Link2,
  Unlink,
  SlidersHorizontal,
  Box,
  Trash2,
  Check,
  Copy,
  Maximize2,
} from 'lucide-react';
import {
  primitiveKinds,
  primitiveNames,
  designCategories,
  type Project,
  type Model,
} from '@/lib/primitive-model';
import { num, profiles } from '@/lib/design-study';
import { unitFor } from '@/lib/design-drivers';
import {
  inputs,
  controls,
  flowKinds,
  hasInput,
  outputMetrics,
  type FlowNode,
  type Evaluation,
  type FlowGraph,
  type Binding,
  type Slot,
  type Port,
  type Metric,
} from '@/lib/model-flow';
import type { Axis } from '@/lib/flow-geometry';
import { PrimitiveViewport } from './primitive-viewport';
import { useMemo, useState } from 'react';

type Props = {
  graph: FlowGraph;
  project: Project;
  node: FlowNode;
  results: Map<string, Evaluation>;
  ids: string[];
  select: (ids: string[]) => void;
  proposed: Model | null;
  patch: (patch: Partial<FlowNode>) => void;
  connect: (port: Port, from: string) => void;
  promote: (port: Slot, value: number, title: string) => void;
  mark: () => void;
  remove: () => void;
  duplicate: () => void;
  library: () => void;
};
function NumberEntry({
  label,
  value,
  edit,
  integer = false,
}: {
  label: string;
  value: number;
  edit: (v: number) => void;
  integer?: boolean;
}) {
  return (
    <input
      aria-label={label}
      type="number"
      step={integer ? 1 : 'any'}
      value={Number(value.toPrecision(10))}
      onChange={(e) => edit(e.target.valueAsNumber || 0)}
      onFocus={(e) => e.target.select()}
    />
  );
}
export function FlowInspector({
  graph,
  project,
  node: n,
  results,
  ids,
  select,
  proposed,
  patch,
  connect,
  promote,
  mark,
  remove,
  duplicate,
  library,
}: Props) {
  const state = results.get(n.id)!;
  const model =
    proposed ??
    state.model ??
    (n.kind === 'number' ? results.get(graph.output)?.model : undefined);
  const measured = n.kind === 'number' ? results.get(graph.output) : state;
  const [large, expand] = useState(false);
  const source = n.a ? results.get(n.a)?.model : undefined;
  const available = graph.nodes.filter((other) => other.id !== n.id);
  const drivers = useMemo(() => {
    if (n.kind !== 'control' || !source?.parts.length) return [];
    try {
      return controls(source, n.scope, project.build?.control);
    } catch {
      return [];
    }
  }, [n.kind, source, n.scope, project.build?.control]);
  const driver = drivers.find(
    (d) => d.id === n.driver && (!n.target || d.targets[0] === n.target),
  );
  const limits = driver
    ? { min: driver.min, max: driver.max, integer: !!driver.repeat }
    : n.range;
  const update = (key: Slot, value: number | Binding) =>
    patch({ fields: { ...n.fields, [key]: value } });
  function input(port: 'a' | 'b') {
    return (
      <label className="mf-line">
        模型 {port.toUpperCase()}
        <select
          aria-label={'模型输入 ' + port.toUpperCase()}
          value={n[port] ?? ''}
          onChange={(e) => connect(port, e.target.value)}
        >
          <option value="">待连接</option>
          {available
            .filter((o) => o.kind !== 'number')
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
        </select>
      </label>
    );
  }
  return (
    <aside id="studio-inspector" className="mf-inspector" aria-label="节点属性">
      <header>
        <SlidersHorizontal />
        {flowKinds[n.kind]} · 节点属性
        <button
          type="button"
          aria-label="复制节点"
          title="复制节点"
          onClick={duplicate}
        >
          <Copy />
        </button>
        <button
          type="button"
          aria-label="删除节点"
          title="删除节点"
          onClick={remove}
          disabled={graph.nodes.length === 1}
        >
          <Trash2 />
        </button>
      </header>
      <div className="mf-panel-body" key={n.id}>
        {model && (
          <div className="mf-view" data-large={large}>
            <PrimitiveViewport
              parts={model.parts}
              selectedIds={ids}
              mode="select"
              onSelect={select}
              studio={model.parts.some((p) => p.surface)}
              fitKey={n.id + ':' + large}
              fitChanges
              viewDirection={model.design?.viewDirection}
            />
            <button
              type="button"
              onClick={() => expand((v) => !v)}
              aria-label="切换预览尺寸"
              title="切换预览尺寸"
            >
              <Maximize2 />
            </button>
            <small>
              {proposed
                ? '对话预览'
                : (n.kind === 'number' ? '联动结果 · ' : '') +
                  model.parts.length +
                  ' 件 · ' +
                  (model.groups?.length ?? 0) +
                  ' 组'}
            </small>
          </div>
        )}
        {state.error && <p role="alert">{state.error}</p>}
        {measured?.frame && (
          <div className="mf-measure">
            {measured.frame.size.map((v, i) => (
              <span key={i}>
                {'XYZ'[i]} <b>{num(v)}</b>
              </span>
            ))}{' '}
            u
          </div>
        )}
        <label className="mf-line">
          节点名
          <input
            aria-label="节点名称"
            value={n.name}
            maxLength={78}
            onChange={(e) =>
              patch({
                name: e.target.value.trim()
                  ? e.target.value
                  : flowKinds[n.kind],
              })
            }
          />
        </label>
        {n.kind === 'source' && (
          <>
            <label className="mf-line">
              取自
              <select
                aria-label="快照来源"
                value={n.asset ? 'asset' : (n.snapshot ?? '')}
                onChange={(e) => {
                  const snapshot = project.snapshots.find(
                    (s) => s.id === e.target.value,
                  );
                  patch({
                    asset: undefined,
                    snapshot: snapshot?.id,
                    name: snapshot?.title ?? '当前快照',
                  });
                }}
              >
                <option value="">跟随当前快照</option>
                {n.asset && <option value="asset">{n.asset.name}</option>}
                {project.snapshots.map((s, i) => (
                  <option key={s.id} value={s.id}>
                    V{String(i).padStart(2, '0')} · {s.title}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={library}>
              <Box />
              替换为其他工程
            </button>
            <p>
              {n.snapshot
                ? project.snapshots.find((s) => s.id === n.snapshot)
                    ?.description
                : n.asset
                  ? '已内嵌独立模型，修改不会影响来源工程。'
                  : '跟随当前工作台版本。确认快照时固定来源，防止重复应用。'}
            </p>
          </>
        )}
        {n.kind === 'solid' && (
          <>
            <label className="mf-line">
              形体
              <select
                aria-label="素体形体"
                value={n.shape ?? 'box'}
                onChange={(e) =>
                  patch({ shape: e.target.value as FlowNode['shape'] })
                }
              >
                {primitiveKinds.map((k) => (
                  <option key={k} value={k}>
                    {primitiveNames[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="mf-line">
              材质色
              <input
                type="color"
                value={n.color ?? '#779aaf'}
                onChange={(e) => patch({ color: e.target.value })}
              />
            </label>
          </>
        )}
        {hasInput(n.kind) && input('a')}
        {n.kind === 'merge' && (
          <>
            {input('b')}
            <label className="mf-line">
              方式
              <select
                aria-label="融合方式"
                value={n.align ?? 'stack'}
                onChange={(e) => {
                  const align = e.target.value as FlowNode['align'];
                  const fields: FlowNode['fields'] = {};
                  for (const f of inputs({ ...n, align }))
                    fields[f.key] = n.fields?.[f.key] ?? f.value;
                  patch({ align, fields });
                }}
              >
                <option value="stack">对齐拼接</option>
                <option value="overlay">原位叠合</option>
                <option value="blend">同构形态插值</option>
              </select>
            </label>
            <p>
              {n.align === 'blend'
                ? '按相同标识，在两种形态间插值。0 为 A，1 为 B。'
                : '保留两组原始几何和连接，不执行实体布尔并集。'}
            </p>
          </>
        )}
        {source &&
          ['move', 'control', 'extract', 'stretch'].includes(n.kind) && (
            <>
              <label className="mf-line">
                范围
                <select
                  aria-label="修改范围"
                  value={n.scope ?? ''}
                  onChange={(e) => {
                    const scope = e.target.value || undefined;
                    if (n.kind !== 'control') return patch({ scope });
                    const d = controls(
                      source,
                      scope,
                      project.build?.control,
                    )[0];
                    patch({
                      scope,
                      driver: d?.id,
                      target: d?.targets[0],
                      fields: { value: d?.value ?? 0 },
                      name: d?.label ?? n.name,
                    });
                  }}
                >
                  <option value="">
                    {['extract', 'stretch'].includes(n.kind)
                      ? '请选择目标'
                      : '整体模型'}
                  </option>
                  {source.groups?.length && (
                    <optgroup label="群组">
                      {source.groups.map((g) => (
                        <option key={g.id} value={'g:' + g.id}>
                          {g.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="部件">
                    {source.parts.map((p) => (
                      <option key={p.id} value={'p:' + p.id}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>
              {ids.length === 1 &&
                source.parts.some((p) => p.id === ids[0]) &&
                n.kind !== 'control' && (
                  <button
                    type="button"
                    onClick={() => patch({ scope: 'p:' + ids[0] })}
                  >
                    以点选部件为目标
                  </button>
                )}
            </>
          )}
        {n.kind === 'control' && (
          <>
            <label className="mf-line">
              驱动
              <select
                aria-label="链路主参数"
                value={driver?.id ?? ''}
                onChange={(e) => {
                  const d = drivers.find((v) => v.id === e.target.value);
                  if (d)
                    patch({
                      driver: d.id,
                      target: d.targets[0],
                      fields: { value: d.value },
                      name: d.label,
                    });
                }}
              >
                <option value="" disabled>
                  选择参数
                </option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            {driver && (
              <p>
                {num(driver.min)} – {num(driver.max)} {unitFor(driver)} ·{' '}
                {driver.rule}
              </p>
            )}
          </>
        )}
        {n.kind === 'array' && (
          <label className="mf-line">
            方式
            <select
              aria-label="阵列方式"
              value={n.circular ? 'radial' : 'line'}
              onChange={(e) => patch({ circular: e.target.value === 'radial' })}
            >
              <option value="line">线性阵列</option>
              <option value="radial">环形阵列</option>
            </select>
          </label>
        )}
        {(['array', 'rotate', 'stretch'].includes(n.kind) ||
          (n.kind === 'merge' && (!n.align || n.align === 'stack'))) && (
          <div className="mf-line">
            <span>方向轴</span>
            <div className="mf-axis">
              {[0, 1, 2].map((k) => (
                <button
                  type="button"
                  aria-pressed={(n.axis ?? 1) === k}
                  key={k}
                  onClick={() => patch({ axis: k as Axis })}
                >
                  {'XYZ'[k]}
                </button>
              ))}
            </div>
          </div>
        )}
        {n.kind === 'stretch' && (
          <label className="mf-line">
            基准端
            <select
              aria-label="拉伸基准端"
              value={n.pin ?? 'start'}
              onChange={(e) =>
                patch({ pin: e.target.value as FlowNode['pin'] })
              }
            >
              <option value="start">固定负端</option>
              <option value="center">固定中心</option>
              <option value="end">固定正端</option>
            </select>
          </label>
        )}
        {inputs(n).map((f) => {
          const field = n.fields?.[f.key] ?? f.value;
          const link = typeof field === 'object' ? field : undefined;
          const src = link
            ? graph.nodes.find((a) => a.id === link.from)
            : undefined;
          const value = state.values[f.key] ?? f.value;
          return (
            <section className="mf-number" key={f.key}>
              <div>
                <b>{f.label}</b>
                {link ? (
                  <output>ƒ {state.error ? '—' : num(value)}</output>
                ) : (
                  <NumberEntry
                    label={f.label}
                    edit={(v) => update(f.key, v)}
                    value={typeof field === 'number' ? field : f.value}
                    integer={f.key === 'count' || !!limits?.integer}
                  />
                )}
                <button
                  type="button"
                  title={link ? '断开并保留当前值' : '提为独立参数'}
                  aria-label={(link ? '断开参数 ' : '提为参数 ') + f.label}
                  onClick={() =>
                    link ? update(f.key, value) : promote(f.key, value, f.label)
                  }
                >
                  {link ? <Unlink /> : <PlusParameter />}
                </button>
              </div>
              {limits && limits.min < limits.max && !link && (
                <>
                  <input
                    aria-label="调节节点参数"
                    type="range"
                    min={limits.min}
                    max={limits.max}
                    step={limits.integer ? 1 : 'any'}
                    value={value}
                    onChange={(e) =>
                      update(
                        f.key,
                        Math.min(
                          limits.max,
                          Math.max(
                            limits.min,
                            Number((+e.target.value).toPrecision(6)),
                          ),
                        ),
                      )
                    }
                  />
                  <div className="mf-range">
                    <span>{num(limits.min)}</span>
                    <span>{num(limits.max)}</span>
                  </div>
                </>
              )}
              {n.kind === 'number' && (
                <details>
                  <summary>滑杆范围</summary>
                  {n.range ? (
                    <div className="mf-bounds">
                      <div>
                        下限
                        <NumberEntry
                          label="滑杆下限"
                          value={n.range.min}
                          edit={(min) => patch({ range: { ...n.range!, min } })}
                        />
                      </div>
                      <div>
                        上限
                        <NumberEntry
                          label="滑杆上限"
                          value={n.range.max}
                          edit={(max) => patch({ range: { ...n.range!, max } })}
                        />
                      </div>
                      <button
                        type="button"
                        aria-pressed={n.range.integer}
                        onClick={() =>
                          patch({
                            range: { ...n.range!, integer: !n.range!.integer },
                          })
                        }
                      >
                        整数
                      </button>
                      <button
                        type="button"
                        onClick={() => patch({ range: undefined })}
                      >
                        取消范围
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        patch({
                          range: {
                            min: Math.min(0, value * 2),
                            max: Math.max(1, value * 2),
                            integer: false,
                          },
                        })
                      }
                    >
                      设置范围
                    </button>
                  )}
                </details>
              )}
              <label>
                <Link2 />
                <select
                  aria-label={f.label + '来源'}
                  value={link?.from ?? ''}
                  onChange={(e) =>
                    e.target.value
                      ? connect(f.key, e.target.value)
                      : update(f.key, value)
                  }
                >
                  <option value="">独立数值</option>
                  {available.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              {src && link && (
                <>
                  <select
                    aria-label={f.label + '取值'}
                    value={link.metric}
                    onChange={(e) =>
                      update(f.key, {
                        ...link,
                        metric: e.target.value as Metric,
                      })
                    }
                  >
                    {outputMetrics(src).map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.label} ·{' '}
                        {num(results.get(src.id)?.values[m.key] ?? 0)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={f.label + '运算'}
                    value={link.inverse ? 'inverse' : 'scale'}
                    onChange={(e) =>
                      update(f.key, {
                        ...link,
                        inverse: e.target.value === 'inverse',
                      })
                    }
                  >
                    <option value="scale">上游值 × 倍数 + 偏置</option>
                    <option value="inverse">系数 ÷ 上游值 + 偏置</option>
                  </select>
                  <label>
                    {link.inverse ? '系数' : '×'}{' '}
                    <NumberEntry
                      label={f.label + '倍数'}
                      value={link.gain}
                      edit={(gain) => update(f.key, { ...link, gain })}
                    />{' '}
                    +{' '}
                    <NumberEntry
                      label={f.label + '偏置'}
                      value={link.offset}
                      edit={(offset) => update(f.key, { ...link, offset })}
                    />
                  </label>
                </>
              )}
            </section>
          );
        })}
        {n.kind === 'number' && (
          <p>
            将右侧蓝色输出接到修改器的蓝色输入。一个参数可以同时控制多个节点。
          </p>
        )}
        {n.kind === 'output' && (
          <label className="mf-line">
            场景
            <select
              aria-label="结果大类"
              value={n.category ?? ''}
              onChange={(e) =>
                patch({
                  category: (e.target.value ||
                    undefined) as FlowNode['category'],
                })
              }
            >
              <option value="">跟随上游</option>
              {designCategories.map((c) => (
                <option key={c} value={c}>
                  {profiles[c].title}
                </option>
              ))}
            </select>
          </label>
        )}
        {n.kind === 'output' && (
          <p>此结果随所有输入实时重算。确认后写入工程，已有快照不会被覆盖。</p>
        )}
        {state.model && (
          <button type="button" disabled={graph.output === n.id} onClick={mark}>
            <Check />
            {graph.output === n.id ? '当前输出节点' : '设为输出节点'}
          </button>
        )}
      </div>
    </aside>
  );
}
function PlusParameter() {
  return <span>ƒ+</span>;
}
