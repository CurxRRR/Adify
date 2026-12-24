'use client';
import { useEffect, useRef, useState, useMemo } from 'react';
import {
  ArrowRight,
  Check,
  ChevronRight,
  Layers,
  RotateCcw,
  Play,
  Pause,
  SlidersHorizontal,
  Workflow,
  Library,
  LoaderCircle,
} from 'lucide-react';
import {
  designCategories,
  type DesignCategory,
  type Model,
  type Project,
  type BuildRecord,
} from '@/lib/primitive-model';
import { profiles, num } from '@/lib/design-study';
import { families, recipeFor, type Family } from '@/lib/pattern-catalog';
import { buildPattern } from '@/lib/pattern-geometry';
import { primitiveCases } from '@/lib/primitive-cases';
import { getCanvasCapabilities } from '@/lib/canvas-content';
import {
  planDesign,
  resumeDesign,
  continueDesign,
  projectFromOption,
  adjustOption,
  type PatternResult,
  type PatternOption,
} from '@/lib/pattern-design';
import {
  parsePatternResponse,
  patternEditRequest,
  patternInstruction,
} from '@/lib/pattern-proposal';
import { unitFor, factorFor, type Driver } from '@/lib/design-drivers';
import { StudioDialog } from './primitive-dialogs';
import { PrimitiveThumbnail, PrimitiveViewport } from './primitive-viewport';
import type { GeneratorAI } from './primitive-generator';
import './pattern-studio.css';

const none: string[] = [];
const noop = () => {};
const explain = (e: unknown) => (e instanceof Error ? e.message : String(e));
type Props = {
  initial?: string;
  current?: Model;
  record?: BuildRecord;
  onAccept: (project: Project) => Promise<void>;
  onClose: () => void;
  ai?: GeneratorAI;
  startCurrent?: boolean;
  library?: boolean;
};
type Mode = 'new' | 'modify';
type Version = { plan: PatternResult; selected: number };
function FamilyPreview({ family }: { family: Family }) {
  const [sample] = useState(() =>
    family.mm ? buildPattern(family, recipeFor(family)) : undefined,
  );
  const cover = primitiveCases.find((c) => c.id === family.id)?.cover;
  return (
    <div
      className="pt-sample"
      aria-hidden="true"
      style={cover ? { backgroundImage: 'url("' + cover + '")' } : undefined}
    >
      {sample && <PrimitiveThumbnail parts={sample.parts} />}
    </div>
  );
}
function initialPlan(text: string, current?: Model, record?: BuildRecord) {
  if (!text.trim()) return {};
  try {
    return {
      plan: current ? resumeDesign(current, record, text) : planDesign(text),
    };
  } catch (e) {
    return { error: explain(e) };
  }
}
export function PatternStudio({
  initial = '',
  current,
  record,
  onAccept,
  onClose,
  ai,
  startCurrent = false,
  library = false,
}: Props) {
  const [mode, setMode] = useState<Mode>(
    current && startCurrent ? 'modify' : 'new',
  );
  const [start] = useState(() =>
    initialPlan(initial, mode === 'modify' ? current : undefined, record),
  );
  const [result, setResult] = useState<PatternResult | undefined>(start.plan);
  const [category, setCategory] = useState<DesignCategory | ''>('');
  const [text, setText] = useState(start.plan ? '' : initial);
  const [error, setError] = useState(start.error ?? '');
  const [selected, pick] = useState(0);
  const [history, setHistory] = useState<Version[]>([]);
  const [name, setName] = useState('');
  const [limit, setLimit] = useState('');
  const [step, setStep] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [tab, setTab] = useState<'steps' | 'params'>('steps');
  const [catalog, showCatalog] = useState(library || !start.plan);
  const [busy, setBusy] = useState('');
  const request = useRef(''),
    saving = useRef(false);
  const item = result?.options[selected];
  const stage = item && step !== null ? item.steps[step] : undefined;
  const cap = limit === '' ? item?.model.parts.length : Number(limit);
  const over =
    !!item &&
    (!cap || !Number.isSafeInteger(cap) || cap < item.model.parts.length);
  const visible = useMemo(() => {
    if (!item || step === null) return item?.model.parts ?? [];
    const ids = new Set(item.steps.slice(0, step + 1).flatMap((s) => s.ids));
    return item.model.parts.filter((p) => ids.has(p.id));
  }, [item, step]);
  useEffect(
    () => () => {
      if (request.current) {
        void ai?.cancelCanvas(request.current).catch(() => {});
        request.current = '';
      }
    },
    [ai],
  );
  useEffect(() => {
    if (!playing || !item) return;
    const timer = setTimeout(() => {
      if (step === null || step >= item.steps.length - 1) {
        setPlaying(false);
        setStep(null);
      } else setStep(step + 1);
    }, 1350);
    return () => clearTimeout(timer);
  }, [playing, step, item]);
  const stop = () => {
    setPlaying(false);
    setStep(null);
  };
  function choose(index: number) {
    stop();
    pick(index);
    setError('');
    setName('');
  }
  function reset(next: Mode) {
    setResult(undefined);
    choose(0);
    setText('');
    setHistory([]);
    setLimit('');
    setCategory('');
    setMode(next);
    showCatalog(next === 'new');
    setTab('steps');
    if (next === 'modify' && current) {
      try {
        acceptPlan(resumeDesign(current, record, '给我同类方案'), 0, false);
      } catch (e) {
        setError(explain(e));
      }
    }
  }
  function acceptPlan(plan: PatternResult, next = 0, remember = true) {
    if (remember && result)
      setHistory((h) => [...h.slice(-7), { plan: result, selected }]);
    setResult(plan);
    choose(next);
    setText('');
    showCatalog(false);
    setTab('steps');
  }
  function generate(value = text, example = false) {
    if (!value.trim()) return setError('请先写下要设计的物体或要修改的步骤。');
    try {
      const plan = example
        ? planDesign(value)
        : result
          ? continueDesign(result, selected, value)
          : planDesign(
              value,
              mode === 'modify' ? current : undefined,
              category || undefined,
            );
      if (example) {
        setHistory([]);
        setLimit('');
        setMode('new');
        setCategory('');
      }
      acceptPlan(plan, 0, !example);
    } catch (e) {
      setError(explain(e));
    }
  }
  async function ask() {
    if (!ai || !text.trim() || busy || request.current) return;
    const id = crypto.randomUUID();
    request.current = id;
    setBusy(
      item
        ? 'GPT-6.3 Astra 正在解析流程修改'
        : 'GPT-6.3 Astra 正在构造三种方案',
    );
    setError('');
    try {
      const capabilities = await getCanvasCapabilities();
      if (request.current !== id) return;
      if (
        !capabilities.text.configured ||
        capabilities.text.model !== 'gpt-6.3-astra'
      )
        throw Error('请先在设置里测试并启用 GPT-6.3 Astra。');
      const response = await ai.generateCanvas({
        kind: 'text',
        requestId: id,
        references: [],
        ...(item
          ? patternEditRequest(item, text.trim())
          : {
              prompt: patternInstruction,
              sourceText:
                (category ? '分类：' + category + '\n' : '') + text.trim(),
            }),
      });
      if (request.current !== id) return;
      if (response.model !== 'gpt-6.3-astra')
        throw Error('请先在设置里测试并启用 GPT-6.3 Astra。');
      if (result && item) {
        const command = JSON.parse(
          (response.text ?? '{}')
            .trim()
            .replace(/^```(?:json)?\s*|\s*```$/gi, ''),
        );
        if (typeof command.command !== 'string' || !command.command.trim())
          throw Error(command.question || '请补充修改目标。');
        const next = continueDesign(result, selected, command.command);
        next.history[next.history.length - 1] =
          text.trim() + ' → ' + command.command;
        acceptPlan(next);
      } else
        acceptPlan(
          parsePatternResponse(
            response.text ?? '',
            text.trim(),
            category || undefined,
          ),
        );
    } catch (e) {
      if (request.current === id) setError(explain(e));
    } finally {
      if (request.current === id) {
        request.current = '';
        setBusy('');
      }
    }
  }
  function close() {
    if (saving.current) return;
    if (request.current) {
      void ai?.cancelCanvas(request.current).catch(() => {});
      request.current = '';
    }
    onClose();
  }
  function edit(driver: Driver, value: number) {
    if (!result || !item) return;
    try {
      const next = adjustOption(item, driver.id, value);
      setResult({
        ...result,
        options: result.options.map((o, i) => (i === selected ? next : o)),
      });
      stop();
      setError('');
    } catch (e) {
      setError(explain(e));
    }
  }
  async function save() {
    if (!result || !item || busy || saving.current) return;
    try {
      const project = projectFromOption(result, selected, cap, name);
      saving.current = true;
      setBusy('保存工程和创建过程');
      await onAccept(project);
      onClose();
    } catch (e) {
      setError(explain(e));
      setBusy('');
    } finally {
      saving.current = false;
    }
  }
  const examples = designCategories.filter((c) => !category || category === c);
  return (
    <StudioDialog
      wide
      title="模式设计"
      className="pattern-studio"
      onClose={close}
    >
      <div className="pt-layout">
        <div className="pt-left">
          <div className="pt-switch">
            <button
              type="button"
              aria-pressed={mode === 'new' && !result}
              onClick={() => reset('new')}
              disabled={!!busy}
            >
              新设计
            </button>
            <button
              type="button"
              aria-pressed={mode === 'modify' && !result}
              onClick={() => reset('modify')}
              disabled={!!busy || !current}
            >
              改当前流程
            </button>
            <button
              type="button"
              aria-pressed={catalog}
              onClick={() => showCatalog((v) => !v)}
              disabled={!!busy}
            >
              <Library />
              测试库
            </button>
          </div>
          {result ? (
            <div className="pt-source">
              <strong>{profiles[result.category].title}</strong>
              <p>{result.history.at(-1)}</p>
            </div>
          ) : mode === 'new' ? (
            <label className="pt-field">
              大类
              <select
                aria-label="设计大类"
                disabled={!!busy}
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as DesignCategory | '');
                  setError('');
                }}
              >
                <option value="">自动识别 · 九类</option>
                {designCategories.map((k) => (
                  <option value={k} key={k}>
                    {profiles[k].title}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="pt-source">
              <strong>从当前快照派生</strong>
              <p>{current?.name}</p>
            </div>
          )}
          <textarea
            aria-label="模式设计要求"
            placeholder={
              result || mode === 'modify'
                ? '例如：加装铭牌，把第 3 步移到第 2 步之前'
                : '例如：做一个五层书架，宽 1200 毫米，高 1800 毫米'
            }
            value={text}
            disabled={!!busy}
            onChange={(e) => {
              setText(e.target.value);
              setError('');
            }}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                (e.ctrlKey || e.metaKey) &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                generate();
              }
            }}
          />
          <div className="pt-actions">
            <button
              type="button"
              className="pt-primary"
              disabled={!!busy || !text.trim()}
              onClick={() => generate()}
            >
              <Workflow />
              {result || mode === 'modify' ? '按要求改流程' : '预览三种方案'}
              <ArrowRight />
            </button>
            {ai && (result || mode === 'new') && (
              <button
                type="button"
                disabled={!!busy || !text.trim()}
                onClick={() => void ask()}
                title={
                  result
                    ? '发送修改文字、步骤名和参数范围'
                    : '只发送当前文字和选择的分类'
                }
              >
                {result ? 'GPT 改流程' : 'GPT 自定义'}
              </button>
            )}
            {history.length > 0 && (
              <button
                type="button"
                disabled={!!busy}
                title="撤回上轮修改"
                onClick={() => {
                  const last = history.at(-1)!;
                  setHistory((h) => h.slice(0, -1));
                  acceptPlan(last.plan, last.selected, false);
                }}
              >
                <RotateCcw />
                撤回
              </button>
            )}
          </div>
          {error && (
            <div className="pt-alert" role="alert">
              {error}
            </div>
          )}
          {busy && (
            <output className="pt-busy">
              <LoaderCircle />
              {busy}
            </output>
          )}
          {(!result || catalog) && mode === 'new' && (
            <p className="pt-note">
              本地构造不联网。
              {ai
                ? '其他物品可用 GPT 自定义，仅发送输入的文字与分类。'
                : '库外物品可在桌面版用 GPT 自定义。'}
            </p>
          )}
          {result || mode === 'modify' ? (
            <div className="pt-options">
              {!!item && <strong>同类方案 · 选择后可继续改</strong>}
              {result?.options.map((alt, i) => (
                <button
                  key={i}
                  type="button"
                  className="pt-option"
                  disabled={!!busy}
                  aria-pressed={i === selected}
                  aria-label={
                    '方案 ' + String.fromCharCode(65 + i) + ' ' + alt.title
                  }
                  onClick={() => {
                    choose(i);
                    showCatalog(false);
                  }}
                >
                  <PrimitiveThumbnail parts={alt.model.parts} />
                  <span>
                    <b>
                      {String.fromCharCode(65 + i)}　{alt.title}
                    </b>
                    <small>
                      {alt.model.parts.length} 件 · {alt.steps.length} 步 ·{' '}
                      {alt.drivers.length} 参数
                    </small>
                  </span>
                  {i === selected ? <Check /> : <ChevronRight />}
                </button>
              ))}
              <strong>可直接试试</strong>
              {(item
                ? ['在最后加装铭牌', '加装加强筋', '给我同类方案']
                : ['给我同类方案', '加装铭牌', '新增防滑脚垫']
              ).map((t) => (
                <button
                  key={t}
                  disabled={!!busy}
                  type="button"
                  onClick={() => setText(t)}
                >
                  {t}
                  <ChevronRight />
                </button>
              ))}
            </div>
          ) : (
            <div className="pt-options">
              <strong>常用输入</strong>
              {families
                .filter((f) => !category || f.category === category)
                .slice(0, 4)
                .map((f) => (
                  <button
                    type="button"
                    key={f.id}
                    disabled={!!busy}
                    onClick={() => setText(f.prompt)}
                  >
                    {f.prompt}
                    <ChevronRight />
                  </button>
                ))}
            </div>
          )}
        </div>
        {catalog || !item ? (
          <div className="pt-library">
            <div className="pt-title">
              <Layers />
              九类测试库 <small>选择场景，查看三种可编辑构造</small>
            </div>
            {examples.map((c) => (
              <div className="pt-category" key={c}>
                <div>
                  <b>{profiles[c].title}</b>
                  <small>{profiles[c].focus}</small>
                </div>
                {families
                  .filter((f) => f.category === c)
                  .map((f) => (
                    <button
                      type="button"
                      data-family={f.id}
                      key={f.id}
                      disabled={!!busy}
                      onClick={() => generate(f.prompt, true)}
                    >
                      <FamilyPreview family={f} />
                      <span>
                        <b>
                          {f.name}
                          <ChevronRight />
                        </b>
                        {f.prompt}
                      </span>
                    </button>
                  ))}
              </div>
            ))}
          </div>
        ) : (
          <>
            <div className="pt-center">
              <div className="pt-title">
                <Layers />
                <b>{item.model.name}</b>
                <small>
                  {item.model.parts.length} 素体 · {item.model.groups?.length}{' '}
                  组
                </small>
              </div>
              <div className="pt-view">
                <PrimitiveViewport
                  key={selected + '-' + item.title}
                  parts={visible}
                  selectedIds={none}
                  mode="orbit"
                  onSelect={noop}
                  studio
                  frameParts={item.model.parts}
                  fitKey={item.model.name + ':' + item.model.parts.length}
                  viewDirection={item.model.design?.viewDirection}
                  fitChanges
                />
                <small>
                  {stage
                    ? '第 ' + ((step ?? 0) + 1) + ' 步 · ' + stage.name
                    : '整机预览'}
                  　/　拖动旋转 · 滚轮缩放
                </small>
              </div>
              <div className="pt-summary">
                <strong>{stage ? stage.detail : item.detail}</strong>
                <p>
                  {stage
                    ? '已装配 ' +
                      visible.length +
                      ' / ' +
                      item.model.parts.length +
                      ' 件'
                    : item.changes
                        .filter((change) => change !== item.detail)
                        .slice(-4)
                        .join('；') || profiles[result!.category].principle}
                </p>
              </div>
              <div className="pt-play">
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => {
                    if (
                      !playing &&
                      (step === null || step === item.steps.length - 1)
                    )
                      setStep(0);
                    setPlaying(!playing);
                  }}
                >
                  {playing ? <Pause /> : <Play />}
                  {playing ? '暂停' : '播放创建'}
                </button>
                <input
                  type="range"
                  aria-label="预览创建进度"
                  min={1}
                  max={item.steps.length}
                  value={step === null ? item.steps.length : step + 1}
                  onChange={(e) => {
                    setPlaying(false);
                    setStep(+e.target.value - 1);
                  }}
                />
                <button type="button" onClick={stop}>
                  完整模型
                </button>
              </div>
            </div>
            <div className="pt-right">
              <div className="pt-switch">
                {(['steps', 'params'] as const).map((k) => (
                  <button
                    type="button"
                    key={k}
                    aria-pressed={k === tab}
                    onClick={() => {
                      stop();
                      setTab(k);
                    }}
                  >
                    {k === 'steps' ? <Workflow /> : <SlidersHorizontal />}
                    {k === 'steps'
                      ? '创建过程 ' + item.steps.length
                      : '参数 ' + item.drivers.length}
                  </button>
                ))}
              </div>
              {tab === 'steps' ? (
                <div className="pt-steps">
                  {item.steps.map((s, i) => (
                    <button
                      type="button"
                      key={s.key}
                      aria-current={step === i ? 'step' : undefined}
                      onClick={() => {
                        setStep(i);
                        setPlaying(false);
                      }}
                    >
                      <em>{String(i + 1).padStart(2, '0')}</em>
                      <span>{s.name}</span>
                      <small>+{s.ids.length}</small>
                    </button>
                  ))}
                  <p className="pt-note">
                    {item.quality.linked} 个关联部件 · {item.quality.calculated}{' '}
                    个部件带尺寸公式
                  </p>
                  <p className="pt-note">
                    按名称或序号改步骤，例如“在第 2
                    步后加装防滑脚垫”。有依赖的步骤不能倒置。
                  </p>
                </div>
              ) : (
                <div className="pt-params">
                  {item.drivers.map((d) => (
                    <PatternField
                      key={selected + d.id + ':' + d.value}
                      driver={d}
                      choice={item}
                      apply={(v) => edit(d, v)}
                      disabled={!!busy}
                    />
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {result && item && !catalog ? (
        <div className="pt-footer">
          <label>
            工程名称
            <input
              aria-label="设计工程名称"
              value={name}
              placeholder={item.model.name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            素体上限
            <input
              aria-label="模式素体上限"
              type="number"
              min="1"
              value={limit}
              placeholder={String(item.model.parts.length)}
              onChange={(e) => setLimit(e.target.value)}
            />
          </label>
          <span className={over ? 'pt-warn' : ''}>
            {over
              ? '低于所需 ' + item.model.parts.length + ' 件'
              : '独立工程 · 保留原设计'}
          </span>
          <button
            type="button"
            className="pt-primary"
            onClick={() => void save()}
            disabled={!!busy || over || !!error || !!text.trim()}
            title={text.trim() ? '请先应用或清空尚未处理的要求' : ''}
          >
            <Check />
            确认并生成新设计
          </button>
        </div>
      ) : (
        <div className="pt-footer">
          <span>先看结构与参数，再决定是否生成。已有工程不会被覆盖。</span>
          {result && (
            <button
              className="pt-primary"
              type="button"
              onClick={() => showCatalog(false)}
            >
              返回当前方案
            </button>
          )}
        </div>
      )}
    </StudioDialog>
  );
}

function PatternField({
  driver: d,
  choice,
  apply,
  disabled,
}: {
  driver: Driver;
  choice: PatternOption;
  apply: (v: number) => void;
  disabled: boolean;
}) {
  const scale = choice.model.design?.mmPerUnit,
    k = factorFor(d, scale);
  const current = num(d.value * k);
  const [input, setInput] = useState(current);
  const save = () => {
    if (input !== current) {
      apply(input.trim() ? Number(input) / k : NaN);
      setInput(current);
    }
  };
  return (
    <div className="pt-param">
      <label>
        {d.label}
        <input
          disabled={disabled}
          type="number"
          aria-label={'方案参数 ' + d.label}
          value={input}
          min={d.min * k}
          max={d.max * k}
          step={d.repeat ? (d.step ?? 1) : 'any'}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onBlur={save}
        />
        <small>{unitFor(d, scale)}</small>
      </label>
      <small>
        {num(d.min * k)} – {num(d.max * k)}　{d.rule}
      </small>
    </div>
  );
}
