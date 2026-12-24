'use client';

import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  Box,
  Check,
  ChevronDown,
  Circle,
  Focus,
  GitBranch,
  Layers,
  Package,
  Pause,
  Play,
  Ruler,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import {
  commitSnapshot,
  createProject,
  designCategories,
  resolveParts,
  type DesignCategory,
  type Model,
  type BuildRecord,
} from '@/lib/primitive-model';
import {
  liveDrivers,
  solveParameters,
  updateEdits,
  type ParameterEdit,
} from '@/lib/parameter-set';
import { ParameterControls } from './parameter-controls';
import {
  angleFor,
  circleFor,
  featureFor,
  envelope,
  inferCategory,
  lengthText,
  num,
  profiles,
  radialArray,
  type Frame,
  type StudyOverlay,
} from '@/lib/design-study';
import { factorFor, unitFor, type Driver } from '@/lib/design-drivers';
import {
  assemblySteps,
  makeSteps,
  packages,
  packingSteps,
  studyTable,
  type StudyProcess,
  type StudyStep,
} from '@/lib/design-process';
import type { ApplyEdit } from './primitive-inspector';
import './design-analysis.css';

type Mode = 'measure' | 'drive' | StudyProcess;
export type StudyPreview = {
  source: Model;
  model: Model;
  overlay: StudyOverlay;
  draft: boolean;
};
type Props = {
  build?: BuildRecord;
  resumeParameters?: boolean;
  model: Model;
  selected: string[];
  groupId?: string;
  apply: ApplyEdit;
  disabled: boolean;
  onSelect: (ids: string[], groupId?: string) => void;
  onPreview: (preview: StudyPreview | null) => void;
};
const tabs = [
  ['measure', '标注', Ruler],
  ['drive', '参数', SlidersHorizontal],
  ['formation', '推演', GitBranch],
  ['make', '制造', Wrench],
  ['production', '生产', Layers],
  ['packing', '打包', Package],
] as const;
const empty: StudyStep[] = [];
const dimText = (f: Frame, m?: number) =>
  f.size.map((n) => num(n * (m ?? 1))).join(' × ') + (m ? ' mm' : ' u');
function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type }),
    a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename.replace(/[<>:"/\\|?*]/g, '_');
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function formationFile(model: Model, steps: StudyStep[]) {
  let project = createProject(model.name);
  const included = new Set<string>();
  for (const step of steps) {
    for (const id of step.ids) included.add(id);
    const current = {
      ...model,
      parts: model.parts.filter((p) => included.has(p.id)),
      groups: model.groups
        ?.map((g) => ({
          ...g,
          partIds: g.partIds.filter((id) => included.has(id)),
        }))
        .filter((g) => g.partIds.length),
    };
    project = commitSnapshot(
      project,
      project.snapshots.at(-1)!.id,
      current,
      step.name,
      step.detail,
    );
  }
  download(
    model.name + '-约束推演.adify.json',
    JSON.stringify({ project, references: {} }),
    'application/json',
  );
}
function Scope({
  model,
  preview,
  selected,
  groupId,
  onSelect,
}: Pick<Props, 'model' | 'selected' | 'groupId' | 'onSelect'> & {
  preview?: Model;
}) {
  const count = (before: number, after = before) =>
    before === after ? String(before) : before + ' → ' + after;
  const label =
    selected.length === 1
      ? model.parts.find((p) => p.id === selected[0])?.name
      : '选中 ' + selected.length + ' 个部件';
  return (
    <label className="ds-field">
      分析范围
      <select
        aria-label="分析范围"
        value={groupId ? 'g:' + groupId : selected.length ? 'selection' : 'all'}
        onChange={(e) => {
          const group = model.groups?.find(
            (g) => 'g:' + g.id === e.target.value,
          );
          onSelect(group?.partIds ?? [], group?.id);
        }}
      >
        <option value="all">
          整体 · {count(model.parts.length, preview?.parts.length)} 件
        </option>
        {selected.length > 0 && !groupId && (
          <option value="selection">{label}</option>
        )}
        {model.groups?.map((g) => (
          <option key={g.id} value={'g:' + g.id}>
            {g.name} ·{' '}
            {count(
              g.partIds.length,
              preview?.groups?.find((p) => p.id === g.id)?.partIds.length,
            )}{' '}
            件
          </option>
        ))}
      </select>
    </label>
  );
}
function NumberGrid({ data }: { data: [string, string][] }) {
  return (
    <dl className="ds-metrics">
      {data.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
export function DesignAnalysis(props: Props) {
  const { model, selected, apply, disabled, onPreview } = props;
  const [mode, setMode] = useState<Mode>(
    props.build || props.resumeParameters ? 'drive' : 'measure',
  );
  const [allTools, setAllTools] = useState(!props.build);
  const [metric, setMetric] = useState<'box' | 'arc' | 'angle' | 'feature'>(
    'box',
  );
  const [reference, setReference] = useState<'auto' | 'x' | 'y' | 'z'>('auto');
  const [arcSpan, setArcSpan] = useState(90);
  const [preferCurve, setPreferCurve] = useState(true);
  const [isolate, setIsolate] = useState(false);
  const [driverOnly, setDriverOnly] = useState(false);
  const [highlight, setHighlight] = useState(true);
  const [calibration, setCalibration] = useState(
    model.design?.mmPerUnit?.toString() ?? '',
  );
  const [override, setOverride] = useState<DesignCategory | ''>(
    model.design?.category ?? '',
  );
  const [edits, setEdits] = useState<ParameterEdit[]>([]);
  const [activeId, setActiveId] = useState('');
  const [cursor, setCursor] = useState(0);
  const [auto, setAuto] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [splitSetting, setSplit] = useState<boolean | null>(null);
  const [boxIndex, setBoxIndex] = useState(0);
  const [margin, setMargin] = useState(4),
    [wall, setWall] = useState(1);
  const mm = calibration === '' ? undefined : Number(calibration);
  const badUnit =
    mm !== undefined && (!Number.isFinite(mm) || mm <= 0 || mm > 1e9);
  const scale = badUnit ? undefined : mm;
  const detected = useMemo(() => inferCategory(model), [model]);
  const category = override || detected,
    profile = profiles[category];
  const split = (splitSetting ?? profile.split) && !!model.groups?.length;
  const base = useMemo(() => resolveParts(model.parts), [model]);
  const pattern = useMemo(() => radialArray(base), [base]);
  const originals = useMemo(
    () => liveDrivers(model, base, category, selected, props.build?.control),
    [model, base, category, selected, props.build?.control],
  );
  const preview = useMemo(
    () => solveParameters(model, base, category, edits, props.build?.control),
    [model, base, category, edits, props.build?.control],
  );
  const drivers = useMemo(() => {
    if (preview.model === model) return originals;
    const live = liveDrivers(
      preview.model,
      preview.world,
      category,
      selected,
      props.build?.control,
    );
    return live.map((d) => {
      // Relative recommendations must not slide with the user's finger.
      const prev = originals.find(
        (o) => o.id === d.id && o.targets[0] === d.targets[0],
      );
      if (!prev || d.repeat) return d;
      const min = d.constraints?.min === undefined ? prev.min : d.min;
      const max =
        d.constraints?.max === undefined || d.id === 'bore'
          ? Math.min(prev.max, d.constraints?.max ?? Infinity)
          : d.max;
      return min <= d.value && d.value <= max ? { ...d, min, max } : d;
    });
  }, [
    model,
    preview.model,
    preview.world,
    originals,
    category,
    selected,
    props.build?.control,
  ]);
  const driver = drivers.find((d) => d.id === activeId) ?? drivers[0];
  function editParameter(d: Driver, text: string | null, factor: number) {
    setActiveId(d.id);
    setEdits((old) => updateEdits(old, d, selected, text, factor));
    setAuto(false);
  }
  const error = badUnit ? '标定比例必须大于 0，且不超过 10⁹。' : preview.error;
  const changed = preview.changed.size;
  const settingsChanged =
    (model.design?.category ?? '') !== override ||
    model.design?.mmPerUnit !== scale;
  const result = useMemo(
    () =>
      settingsChanged
        ? {
            ...preview.model,
            design: {
              ...preview.model.design,
              category: override || undefined,
              mmPerUnit: scale,
            },
          }
        : preview.model,
    [override, preview.model, scale, settingsChanged],
  );
  const dirty = !!changed || settingsChanged;
  const world = preview.world;
  const scoped = useMemo(() => {
    const ids = new Set(selected);
    return ids.size ? world.filter((p) => ids.has(p.id)) : world;
  }, [selected, world]);
  const scopedBounds = useMemo(() => envelope(scoped), [scoped]);
  const currentRing = useMemo(
    () => (world === base ? pattern : radialArray(world)),
    [world, base, pattern],
  );
  const ring = useMemo(
    () => (scoped === world ? currentRing : radialArray(scoped)),
    [scoped, world, currentRing],
  );
  const dependent = useMemo(() => {
    if (!driver) return new Set<string>();
    const idSet = new Set(
      preview.targets.size ? preview.targets : driver.targets,
    );
    for (const id of preview.changed) idSet.add(id);
    if (!preview.changed.size)
      for (const p of world)
        if (p.relation && idSet.has(p.relation.parentId)) idSet.add(p.id);
    return new Set(world.filter((p) => idSet.has(p.id)).map((p) => p.id));
  }, [world, driver, preview.changed, preview.targets]);
  const circle = useMemo(
    () => circleFor(scoped, world, arcSpan, preferCurve),
    [scoped, world, arcSpan, preferCurve],
  );
  const feature = useMemo(
    () => featureFor(scoped, category, ring),
    [scoped, category, ring],
  );
  const angle = useMemo(
    () => angleFor(scoped, ring, reference),
    [scoped, ring, reference],
  );
  const lots =
    Number.isInteger(quantity) && quantity > 0 && quantity <= 10000
      ? quantity
      : 1;
  const sides = useMemo(() => envelope(world), [world]);
  const longest = Math.max(...sides.size);
  const pad = (margin * longest) / 100,
    skin = (wall * longest) / 100;
  const boxes = useMemo(
    () => (mode === 'packing' ? packages(result, world, split, pad, skin) : []),
    [mode, result, world, split, pad, skin],
  );
  const box = boxes[Math.min(boxIndex, boxes.length - 1)];
  const totalVolume = boxes.reduce((a, b) => a + b.volume, 0) * lots;
  const flow = useMemo(() => {
    switch (mode) {
      case 'formation':
        return assemblySteps(result, category, true, currentRing);
      case 'make':
        return makeSteps(result, category);
      case 'production':
        return assemblySteps(result, category);
      case 'packing':
        return box ? packingSteps(box, category) : empty;
      default:
        return empty;
    }
  }, [result, mode, category, box, currentRing]);
  const index = Math.max(0, Math.min(cursor, flow.length - 1)),
    step = flow[index];
  useEffect(() => {
    if (!auto || !step) return;
    const timer = setTimeout(() => {
      if (index + 1 >= flow.length) setAuto(false);
      else setCursor(index + 1);
    }, 1750);
    return () => clearTimeout(timer);
  }, [auto, index, flow.length, step]);
  const overlay = useMemo(() => {
    const data: StudyOverlay = { mm: scale, viewKey: 'analysis' };
    if (mode === 'measure') {
      if (metric === 'box') data.frame = scopedBounds;
      if (metric === 'feature' && feature) {
        data.feature = feature;
        data.focus = new Set(feature.ids);
      }
      if (metric === 'arc' && circle) {
        data.circle = circle;
        data.focus = new Set(circle.ids);
      }
      if (metric === 'angle' && angle) {
        data.angle = angle;
        data.focus = new Set(angle.ids);
      }
      if (isolate && selected.length) {
        data.visible = new Set(selected);
        data.cameraFrame = scopedBounds;
        data.viewKey = 'isolate:' + selected.join('/');
      }
    }
    if (mode === 'drive' && driver) {
      if (highlight) {
        data.focus = new Set(
          preview.targets.size ? preview.targets : driver.targets,
        );
        data.changed = preview.changed;
      }
      data.frame = sides;
      if (driverOnly && dependent.size) {
        data.visible = dependent;
        data.frame = data.cameraFrame = envelope(
          world.filter((p) => dependent.has(p.id)),
        );
        data.viewKey = 'driver:' + driver.id + ':' + driver.targets[0];
      }
      if (driver.repeat && ring && driver.label.includes('伞褶'))
        data.angle = ring.mark;
    }
    if (step) {
      if (mode === 'packing' && box) {
        data.visible = new Set(box.ids);
        data.cameraFrame = box.outside;
        data.viewKey =
          'box:' + split + ':' + boxIndex + ':' + margin + ':' + wall;
        data.frame =
          index === 0 ? box.inside : index === 1 ? box.buffer : box.outside;
        if (index > 0) data.clearance = box.buffer;
        if (index > 1) data.crate = box.outside;
      } else {
        data.focus = new Set(step.ids);
        if (
          mode === 'formation' &&
          currentRing &&
          step.ids.includes(currentRing.members[1].id)
        )
          data.angle = currentRing.mark;
        if (mode !== 'make')
          data.visible = new Set(
            flow.slice(0, index + 1).flatMap((s) => s.ids),
          );
      }
      data.legend =
        String(index + 1).padStart(2, '0') +
        ' / ' +
        String(flow.length).padStart(2, '0') +
        '   ' +
        step.name;
    }
    return data;
  }, [
    mode,
    metric,
    scale,
    scopedBounds,
    circle,
    feature,
    angle,
    isolate,
    selected,
    driver,
    preview.changed,
    preview.targets,
    sides,
    step,
    index,
    flow,
    box,
    boxIndex,
    split,
    margin,
    wall,
    driverOnly,
    highlight,
    dependent,
    world,
    ring,
    currentRing,
  ]);
  useLayoutEffect(() => {
    onPreview({ source: model, model: result, overlay, draft: dirty });
  }, [model, onPreview, overlay, result, dirty]);
  useLayoutEffect(() => () => onPreview(null), [onPreview]);
  function switchMode(m: Mode) {
    setMode(m);
    setCursor(m === 'packing' ? 2 : 0);
    setAuto(false);
  }
  function jump(i: number) {
    setAuto(false);
    setCursor(i);
  }
  function restore() {
    setEdits([]);
    setCalibration(model.design?.mmPerUnit?.toString() ?? '');
    setOverride(model.design?.category ?? '');
    setAuto(false);
  }
  const changes = preview.applied.map(({ driver: d, value }) => {
    const amount = (n: number) =>
      num(n * factorFor(d, scale)) + ' ' + unitFor(d, scale);
    return d.label + '：' + amount(d.value) + ' → ' + amount(value);
  });
  const description = changed
    ? changes.join('；') +
      '，' +
      changed +
      ' 个部件变化。' +
      (preview.applied.length === 1 ? preview.applied[0].driver.rule : '')
    : '';
  const visibleCount = overlay.visible?.size ?? world.length;
  const targetCount = preview.targets.size || driver?.targets.length || 0;
  const sourceCount = [...preview.targets].filter((id) =>
    preview.changed.has(id),
  ).length;
  const currentScope = selected.length > 0;
  const targetIds = new Set(driver?.targets);
  const children = driver
    ? world.filter((p) => p.relation && targetIds.has(p.relation.parentId))
    : [];
  const example =
    children.find((p) =>
      Object.values(p.formulas ?? {}).some((f) => f?.includes('parent')),
    ) || children[0];
  const formula =
    example &&
    Object.entries(example.formulas ?? {}).find(([, f]) =>
      f?.includes('parent'),
    );
  return (
    <div className="ds-panel" data-design-mode={mode}>
      <div className="ds-profile">
        <select
          aria-label="模型大类"
          value={override}
          onChange={(e) => {
            setOverride(e.target.value as DesignCategory | '');
            setSplit(null);
            setBoxIndex(0);
            setEdits([]);
            jump(0);
          }}
        >
          <option value="">自动 · {profiles[detected].title}</option>
          {designCategories.map((key) => (
            <option value={key} key={key}>
              {profiles[key].title}
            </option>
          ))}
        </select>
        <details className="ds-unit">
          <summary>
            {scale ? 'mm' : '单位 u'}
            <ChevronDown />
          </summary>
          <div>
            <label>
              1 u 对应多少毫米？
              <input
                type="number"
                min="0"
                max="1000000000"
                placeholder="未标定"
                aria-label="毫米换算"
                value={calibration}
                onChange={(e) => {
                  setCalibration(e.target.value);
                }}
              />
            </label>
            <p>留空使用模型单位 u。单张照片不能确定真实尺寸。</p>
            <button onClick={() => setCalibration('')} type="button">
              清除标定
            </button>
          </div>
        </details>
      </div>
      <fieldset className="ds-tabs" aria-label="可视化场景">
        {tabs
          .filter(
            ([id]) =>
              allTools || id === 'drive' || props.build?.panels.includes(id),
          )
          .map(([id, label, Icon]) => (
            <button
              type="button"
              key={id}
              aria-pressed={mode === id}
              onClick={() => switchMode(id)}
            >
              <Icon />
              {label}
            </button>
          ))}
      </fieldset>
      {props.build && !allTools && (
        <button
          type="button"
          className="mw-all"
          onClick={() => setAllTools(true)}
        >
          展开全部分析工具
        </button>
      )}
      {mode === 'measure' && (
        <>
          <p className="ds-intro">{profile.focus}</p>
          <Scope {...props} preview={result} />
          <div className="ds-modes">
            {(
              [
                ['box', '尺寸'],
                ['arc', '弧度'],
                ['angle', '角度'],
                ['feature', '特征'],
              ] as const
            ).map(([id, label]) => (
              <button
                type="button"
                key={id}
                aria-pressed={metric === id}
                onClick={() => setMetric(id)}
              >
                {label}
              </button>
            ))}
          </div>
          {currentScope && (
            <div className="ds-inline">
              <button
                type="button"
                onClick={() => setIsolate(!isolate)}
                aria-pressed={isolate}
              >
                <Focus />
                {isolate ? '显示全景' : '单独查看'}
              </button>
              <button
                type="button"
                onClick={() => {
                  props.onSelect([]);
                  setIsolate(false);
                }}
              >
                返回整体
              </button>
            </div>
          )}
          {metric === 'feature' && feature && (
            <>
              <h4>{feature.title}</h4>
              <NumberGrid
                data={[[feature.source, lengthText(feature.distance, scale)]]}
              />
              <p className="ds-note">
                按当前用途选择测量基准。按 Shift
                依次选取两件，可直接测量两者的三维中心距。
              </p>
            </>
          )}
          {metric === 'box' && (
            <>
              <NumberGrid
                data={scopedBounds.size.map((v, i) => [
                  ['宽度 X', '高度 Y', '深度 Z'][i],
                  lengthText(v, scale),
                ])}
              />
              {scoped.length === 1 && (
                <div className="ds-note">
                  局部宽 × 高 × 深<br />
                  <b>
                    {scoped[0].size
                      .map((n) => num(n * (scale ?? 1)))
                      .join(' × ')}{' '}
                    {scale ? 'mm' : 'u'}
                  </b>
                </div>
              )}
              <p>
                三轴数值是{currentScope ? '当前选区' : '整机'}
                的世界坐标外廓，不随镜头改变。可点选、框选或按 Shift 加选。
              </p>
              {ring && (
                <button
                  className="ds-recommend"
                  type="button"
                  onClick={() => {
                    setMetric('angle');
                    setReference('auto');
                  }}
                >
                  <Circle />
                  检测到 {ring.members.length} 等分 · 查看{' '}
                  {num((ring.mark.radians * 180) / Math.PI)}° 分度
                </button>
              )}
            </>
          )}
          {metric === 'arc' && (
            <>
              {scoped.some((p) => p.surface?.sweep) && (
                <label className="ds-check">
                  <input
                    type="checkbox"
                    checked={preferCurve}
                    onChange={(e) => setPreferCurve(e.target.checked)}
                  />
                  优先分析弯管中心线
                </label>
              )}
              {circle ? (
                <>
                  <h4>{circle.name}</h4>
                  <NumberGrid
                    data={[
                      [
                        circle.estimate ? '拟合半径 R' : '外半径 R',
                        lengthText(circle.radius, scale),
                      ],
                      ['圆心角', num((circle.radians * 180) / Math.PI) + '°'],
                      ['弧度', num(circle.radians) + ' rad'],
                      [
                        circle.estimate ? '局部弧长 ≈' : '圆弧长度',
                        lengthText(circle.radians * circle.radius, scale),
                      ],
                    ]}
                  />
                  {!circle.estimate && (
                    <label className="ds-range">
                      截取圆弧 · {arcSpan}°
                      <input
                        aria-label="截取圆弧"
                        type="range"
                        min="1"
                        max="360"
                        value={arcSpan}
                        onChange={(e) => setArcSpan(+e.target.value)}
                      />
                    </label>
                  )}
                  <p>
                    {circle.estimate
                      ? '取相邻三段的中心点拟合圆弧，是局部估计，不是整根管的下料半径。'
                      : '弧长 = 半径 × 弧度。拖动截取范围只改变测量，不改变零件。'}
                  </p>
                </>
              ) : (
                <p className="ds-note">
                  选区中没有可测圆截面或连续弯管。请另选圆柱、圆环或曲线段。
                </p>
              )}
            </>
          )}
          {metric === 'angle' && angle && (
            <>
              <label className="ds-field">
                角度基准
                <select
                  aria-label="角度基准"
                  value={reference}
                  onChange={(e) =>
                    setReference(e.target.value as typeof reference)
                  }
                >
                  <option value="auto">自动 · 阵列 / 双选 / 竖直</option>
                  {['x', 'y', 'z'].map((v) => (
                    <option value={v} key={v}>
                      世界 {v.toUpperCase()} 轴
                    </option>
                  ))}
                </select>
              </label>
              <h4>{angle.name}</h4>
              <NumberGrid
                data={[
                  ['夹角', num((angle.radians * 180) / Math.PI) + '°'],
                  ['弧度', num(angle.radians) + ' rad'],
                ]}
              />
              <p className="ds-note">
                {angle.count
                  ? '同心等分：360° ÷ ' +
                    angle.count +
                    ' = ' +
                    num(360 / angle.count) +
                    '°。'
                  : '比较部件主轴与基准轴。按 Shift 选两件，再选自动基准可测双轴夹角；方体采用最长边。'}
              </p>
            </>
          )}
        </>
      )}
      {mode === 'drive' && driver && (
        <>
          <Scope {...props} preview={result} />
          <div className="ds-visual">
            <label className="ds-check">
              <input
                type="checkbox"
                checked={highlight}
                onChange={(e) => setHighlight(e.target.checked)}
              />
              联动高亮
            </label>
            <label className="ds-check">
              <input
                type="checkbox"
                checked={driverOnly}
                onChange={(e) => setDriverOnly(e.target.checked)}
              />
              只看驱动和联动件
            </label>
          </div>
          <ParameterControls
            drivers={drivers}
            originals={originals}
            active={driver}
            scope={selected}
            scale={scale}
            edits={edits}
            onActivate={setActiveId}
            onEdit={editParameter}
            onRemove={(entry) =>
              setEdits((old) => old.filter((e) => e !== entry))
            }
            disabled={disabled}
          />
          <div className="ds-key">
            <span>驱动 {targetCount} 件</span>
            <span>联动变化 {changed - sourceCount} 件</span>
          </div>
          {(driver.repeat || base.length !== world.length) && (
            <NumberGrid
              data={[
                ['原有素体', String(base.length)],
                ['预览素体', String(world.length)],
              ]}
            />
          )}
          <div className="ds-rule">
            <b>{driver.label} · 联动规则</b>
            <p>{driver.rule}</p>
            {example && (
              <p>
                例：{example.name}
                {formula
                  ? ' · ' +
                    formula[0].toUpperCase() +
                    ' = ' +
                    formula[1] +
                    ' = ' +
                    lengthText(example.size['whd'.indexOf(formula[0])], scale)
                  : ' · 随父件定位'}
              </p>
            )}
          </div>
          <p>预览外廓 · {dimText(sides, scale)}</p>
          <button
            type="button"
            className="ds-recommend"
            onClick={() => switchMode('formation')}
          >
            <GitBranch />
            用此参数推演构成
          </button>
        </>
      )}
      {step && (
        <>
          {mode === 'formation' && (
            <div className="ds-rule">
              <b>设计约束</b>
              <p>{profile.principle}</p>
              {changed > 0 && (
                <p>
                  {changes.join('；')} · {changed} 件已重算
                </p>
              )}
            </div>
          )}
          {mode === 'make' && (
            <p className="ds-intro">
              按形态与名称归类，亮色显示同类加工对象。工艺需结合实际材料复核。
            </p>
          )}
          {mode === 'production' && (
            <p className="ds-intro">
              按设计类别与父件优先关系推算装配顺序。{profile.finish}。
            </p>
          )}
          {(mode === 'production' || mode === 'packing') && (
            <label className="ds-field">
              批量 / 套
              <input
                type="number"
                aria-label="生产套数"
                value={quantity || ''}
                min="1"
                max="10000"
                step="1"
                onChange={(e) => setQuantity(+e.target.value)}
              />
            </label>
          )}
          {quantity !== lots &&
            (mode === 'production' || mode === 'packing') && (
              <p role="alert">请输入 1 至 10000 的整数套数。</p>
            )}
          {mode === 'packing' && box && (
            <>
              <div className="ds-modes">
                <button
                  type="button"
                  aria-pressed={!split}
                  onClick={() => {
                    setSplit(false);
                    setBoxIndex(0);
                    jump(2);
                  }}
                >
                  整体装箱
                </button>
                <button
                  type="button"
                  aria-pressed={split}
                  disabled={!model.groups?.length}
                  onClick={() => {
                    setSplit(true);
                    setBoxIndex(0);
                    jump(2);
                  }}
                >
                  群组分箱
                </button>
              </div>
              {split && (
                <label className="ds-field">
                  查看箱组
                  <select
                    aria-label="查看箱组"
                    value={boxIndex}
                    onChange={(e) => setBoxIndex(+e.target.value)}
                  >
                    {boxes.map((item, i) => (
                      <option key={i} value={i}>
                        {i + 1} · {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {(
                [
                  ['单侧缓冲', margin, setMargin, 15],
                  ['箱壁厚度', wall, setWall, 6],
                ] as const
              ).map(([title, value, change, max]) => (
                <label className="ds-range" key={title}>
                  {title} · {lengthText((longest * value) / 100, scale)}（
                  {value}%）
                  <input
                    type="range"
                    min="0"
                    max={max}
                    step=".25"
                    aria-label={title}
                    value={value}
                    onChange={(e) => {
                      change(+e.target.value);
                      jump(2);
                    }}
                  />
                </label>
              ))}
              <div className="ds-rule">
                <p>净尺寸 · {dimText(box.inside, scale)}</p>
                <b>外箱 · {dimText(box.outside, scale)}</b>
              </div>
              <NumberGrid
                data={[
                  ['总箱数', String(boxes.length * lots)],
                  [
                    '总体积',
                    num(totalVolume * (scale ? scale ** 3 / 1e9 : 1)) +
                      (scale ? ' m³' : ' u³'),
                  ],
                ]}
              />
              <p>
                按整机最长边的比例留量，沿原坐标装箱。
                {split ? '跨组件仅计入首个所属组；分箱前需确认可拆性。' : ''}
                仅为外廓估算。
              </p>
            </>
          )}
          <div className="ds-play">
            <button
              type="button"
              title={auto ? '暂停流程' : '播放流程'}
              aria-label={auto ? '暂停流程' : '播放流程'}
              onClick={() => {
                if (!auto) setCursor(0);
                setAuto(!auto);
              }}
            >
              {auto ? <Pause /> : <Play />}
            </button>
            <input
              aria-label="流程进度"
              type="range"
              min="0"
              max={Math.max(0, flow.length - 1)}
              value={index}
              onChange={(e) => jump(+e.target.value)}
            />
            <span>
              {index + 1} / {flow.length}
            </span>
          </div>
          <div className="ds-note" aria-live="polite">
            {step.detail}
          </div>
          <div className="ds-steps">
            {flow.map((s, i) => (
              <button
                key={i}
                type="button"
                aria-current={i === index ? 'step' : undefined}
                onClick={() => jump(i)}
              >
                <span>{String(i + 1).padStart(2, '0')}</span>
                <b>{s.name}</b>
                {mode !== 'packing' && (
                  <small>
                    {s.ids.length * (mode === 'production' ? lots : 1)} 件
                  </small>
                )}
              </button>
            ))}
          </div>
          {(mode === 'production' || mode === 'formation') && (
            <p>
              已展开 {visibleCount} / {world.length} 件
              {mode === 'production'
                ? ' · 本批共 ' + world.length * lots + ' 个素体，非采购数量'
                : ''}
            </p>
          )}
          {mode === 'formation' && (
            <button
              type="button"
              className="ds-recommend"
              onClick={() => formationFile(result, flow)}
            >
              <Box />
              导出推演工程
            </button>
          )}
          {mode !== 'measure' && mode !== 'drive' && (
            <button
              type="button"
              className="ds-link"
              disabled={
                quantity !== lots &&
                (mode === 'production' || mode === 'packing')
              }
              onClick={() =>
                download(
                  model.name + '-' + mode + '.csv',
                  studyTable(
                    result,
                    world,
                    category,
                    mode,
                    flow,
                    boxes,
                    mode === 'production' || mode === 'packing' ? lots : 1,
                    scale,
                  ),
                  'text/csv;charset=utf-8',
                )
              }
            >
              <ArrowDownToLine />
              导出{mode === 'packing' ? '装箱清单' : '流程明细'} CSV
            </button>
          )}
        </>
      )}
      {!model.parts.length && (
        <p className="ds-note">
          当前快照尚无部件。先添加素体或选择一个已有快照。
        </p>
      )}
      {(dirty || error) && (
        <div className="ds-save">
          {error && <p role="alert">{error}</p>}
          <button type="button" onClick={restore}>
            还原
          </button>
          <button
            type="button"
            disabled={disabled || !!error || !dirty}
            onClick={() =>
              void apply(
                result,
                changed
                  ? changes.length > 1
                    ? '组合参数联动'
                    : '主参数联动'
                  : '设定模型类别与单位',
                description +
                  ' 类别：' +
                  profile.title +
                  '。' +
                  (scale ? '1 u = ' + scale + ' mm。' : '未标定模型单位。'),
                selected,
              )
            }
          >
            <Check />
            {changes.length > 1
              ? changes.length + ' 项参数 · '
              : changed
                ? changed + ' 件变化 · '
                : ''}
            存快照
          </button>
        </div>
      )}
    </div>
  );
}
