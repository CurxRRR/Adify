/* oxlint-disable next/no-img-element -- This is a local, unsent image preview in an offline renderer. */
'use client';
import { useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  FileImage,
  LoaderCircle,
  LockKeyhole,
  MessageCircleQuestion,
  Scan,
  SlidersHorizontal,
  Workflow,
  X,
} from 'lucide-react';
import { primitiveCases } from '@/lib/primitive-cases';
import {
  assemblyInstructions,
  generatedAssembly,
} from '@/lib/primitive-generation';
import {
  makePart,
  primitiveNames,
  type Model,
  type PrimitiveKind,
  type Project,
  type BuildRecord,
} from '@/lib/primitive-model';
import { categoryOf, profiles, num } from '@/lib/design-study';
import { unitFor } from '@/lib/design-drivers';
import {
  aiScopePrompt,
  buildGuidedProject,
  defaultDial,
  driversFor,
  extras,
  intentions,
  levels,
  planScope,
  prepareScope,
  previewPlan,
  verifyAiScope,
  type Depth,
  type Dial,
  type Goal,
  type PlanOptions,
  type PlanPanel,
  type Selection,
} from '@/lib/modeling-plan';
import { imageReference, type ModelingReference } from '@/lib/reference-media';
import { StudioDialog } from './primitive-dialogs';
import { PrimitiveViewport } from './primitive-viewport';
import { PatternStudio } from './pattern-studio';
import './modeling-wizard.css';

export type GeometrySource = {
  id: string;
  name: string;
  generate: () => Promise<{
    project: Project;
    skipped: string[];
    warnings: string[];
  }>;
};
export type GeneratorAI = Pick<
  typeof import('@/lib/canvas-content'),
  'generateCanvas' | 'cancelCanvas'
>;
type Props = {
  sources: GeometrySource[];
  language: 'zh' | 'en';
  onAccept: (project: Project) => Promise<void>;
  onClose: () => void;
  ai?: GeneratorAI;
  initialBrief?: string;
  initialReferences?: ModelingReference[];
  current?: { model: Model; selected: string[]; version: string };
};
type Origin = 'basic' | 'example' | 'source' | 'text' | 'current' | 'pattern';
const nobody: string[] = [];
const showError = (err: unknown) =>
  err instanceof Error ? err.message : String(err);
const whole: Selection = { kind: 'whole' };
const panelNames = (panels: PlanPanel[]) => [
  '参数调节',
  '创建过程',
  '生成记录',
  ...panels.map((k) => extras[k]),
];

function PartPicker({
  model,
  scope,
  initial,
  onChange,
}: {
  model: Model;
  scope: Selection;
  initial: string[];
  onChange: (s: Selection) => void;
}) {
  const [query, search] = useState('');
  const units = scope.kind === 'groups' ? (model.groups ?? []) : model.parts;
  const choices = units.filter((p) =>
    p.name.toLowerCase().includes(query.toLowerCase()),
  );
  const picked = new Set(scope.kind === 'whole' ? [] : scope.ids);
  const [page, setPage] = useState(0);
  const pages = Math.ceil(choices.length / 48);
  const index = Math.max(0, Math.min(page, pages - 1));
  const update = (ids: string[]) =>
    onChange({ kind: scope.kind === 'groups' ? 'groups' : 'parts', ids });
  return (
    <section className="mw-field">
      <h4>这次生成哪些部分？</h4>
      <div className="mw-row">
        {(
          [
            ['whole', '整体'],
            ['groups', '按群组'],
            ['parts', '选部件'],
          ] as const
        ).map(([id, title]) => (
          <button
            type="button"
            key={id}
            disabled={id === 'groups' && !model.groups?.length}
            aria-pressed={scope.kind === id}
            onClick={() => {
              search('');
              setPage(0);
              onChange(
                id === 'whole'
                  ? whole
                  : { kind: id, ids: id === 'parts' ? [...initial] : [] },
              );
            }}
          >
            {title}
          </button>
        ))}
      </div>
      {scope.kind !== 'whole' && (
        <div className="mw-picker">
          <div className="mw-inline">
            <input
              type="search"
              aria-label="筛选生成范围"
              value={query}
              placeholder="按名称查找"
              onChange={(e) => {
                search(e.target.value);
                setPage(0);
              }}
            />
            <button
              type="button"
              onClick={() =>
                update([...new Set([...picked, ...choices.map((c) => c.id)])])
              }
            >
              全选匹配
            </button>
            <button type="button" onClick={() => update([])}>
              清空
            </button>
          </div>
          <div className="mw-list" key={scope.kind + index + query}>
            {choices.slice(index * 48, index * 48 + 48).map((p) => (
              <label key={p.id}>
                <input
                  type="checkbox"
                  checked={picked.has(p.id)}
                  onChange={() => {
                    if (picked.has(p.id)) picked.delete(p.id);
                    else picked.add(p.id);
                    update([...picked]);
                  }}
                />
                <span>{p.name}</span>
                <small>
                  {'partIds' in p
                    ? p.partIds.length + ' 件'
                    : primitiveNames[p.kind]}
                </small>
              </label>
            ))}
            {!choices.length && <p>没有匹配项</p>}
          </div>
          <div className="mw-inline">
            <small>
              已选 {picked.size} {scope.kind === 'groups' ? '组' : '件'}
            </small>
            {pages > 1 && (
              <>
                <button
                  type="button"
                  disabled={!index}
                  onClick={() => setPage(index - 1)}
                >
                  上一页
                </button>
                <small>
                  {index + 1} / {pages}
                </small>
                <button
                  type="button"
                  disabled={index + 1 >= pages}
                  onClick={() => setPage(index + 1)}
                >
                  下一页
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export function PrimitiveGenerator({
  sources,
  language,
  onAccept,
  onClose,
  ai,
  current,
  initialBrief,
  initialReferences = [],
}: Props) {
  const zh = language === 'zh';
  const [page, setPage] = useState(0);
  const [origin, setOrigin] = useState<Origin>(
    current
      ? 'current'
      : sources.length
        ? 'source'
        : ai && initialBrief !== undefined
          ? 'text'
          : 'basic',
  );
  const [source, setSource] = useState(sources[0]?.id ?? '');
  const [example, setExample] = useState(primitiveCases[0].id);
  const [imported, setImported] =
    useState<Awaited<ReturnType<GeometrySource['generate']>>>();
  const [kind, setKind] = useState<PrimitiveKind>('box');
  const [partName, setPartName] = useState('');
  const [name, setName] = useState('');
  const [brief, setBrief] = useState(initialBrief ?? '');
  const [modulesText, setModulesText] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [dialogue, setDialogue] = useState<BuildRecord['answers']>([]);
  const [image, setImage] = useState<ModelingReference | undefined>(
    initialReferences.length === 1 ? initialReferences[0] : undefined,
  );
  const [goal, setGoal] = useState<Goal>('assembly');
  const [linked, setLinked] = useState(true);
  const [byConstraint, setByConstraint] = useState(true);
  const [scope, setScope] = useState<Selection>(
    current?.selected.length ? { kind: 'parts', ids: current.selected } : whole,
  );
  const [depth, setDepth] = useState<Depth>('structure');
  const [budget, setBudget] = useState<number | null>(null);
  const [expandedLimit, setExpandedLimit] = useState(0);
  const [dial, setDial] = useState<Dial>();
  const [panels, setPanels] = useState<PlanPanel[]>([
    ...intentions.assembly.panels,
  ]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const token = useRef(0),
    request = useRef(''),
    saving = useRef(false),
    inFlight = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  const replyField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (question && !busy) replyField.current?.focus();
  }, [question, busy]);
  useEffect(
    () => () => {
      token.current++;
      if (request.current && ai)
        void ai.cancelCanvas(request.current).catch(() => {});
    },
    [ai],
  );
  const close = () => {
    if (!saving.current) {
      token.current++;
      onClose();
    }
  };
  const aiMode = origin === 'text';
  const preset = primitiveCases.find((c) => c.id === example)!;
  const basic = useMemo<Model>(
    () => ({
      name: name.trim() || primitiveNames[kind],
      parts: [
        makePart(kind, {
          id: 'base',
          name: partName.trim() || primitiveNames[kind],
        }),
      ],
    }),
    [name, kind, partName],
  );
  const model =
    origin === 'current'
      ? current?.model
      : origin === 'basic'
        ? basic
        : origin === 'example'
          ? preset.project.snapshots.at(-1)?.model
          : origin === 'source'
            ? imported?.project.snapshots.at(-1)?.model
            : undefined;
  const label =
    origin === 'current'
      ? '当前快照 ' + current!.version + ' · ' + current!.model.name
      : origin === 'basic'
        ? '基础素体 · ' + primitiveNames[kind]
        : origin === 'example'
          ? '案例 · ' + preset.name
          : origin === 'source'
            ? (sources.find((s) => s.id === source)?.name ?? '本机文件')
            : 'GPT-6.3 Astra · 描述生成';
  const modules = useMemo(
    () =>
      Array.from(
        new Set(
          modulesText
            .split(/[,，;；、\n]/)
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ),
    [modulesText],
  );
  const starting = page === 0;
  const scoped = useMemo(() => {
    if (!model || starting) return;
    try {
      return { plan: planScope(model, scope, depth) };
    } catch (e) {
      return { error: showError(e) };
    }
  }, [model, scope, depth, starting]);
  const plan = scoped?.plan;
  const max = aiMode ? levels[depth].aiLimit : (plan?.capacity ?? 1);
  const min = aiMode ? Math.max(1, modules.length) : (plan?.minimum ?? 1);
  const cap = budget ?? max;
  const subset = useMemo(() => {
    if (!plan || !model) return;
    try {
      const source = prepareScope(model, plan, cap, linked);
      return { model: source, drivers: driversFor(source) };
    } catch (e) {
      return { error: showError(e) };
    }
  }, [model, plan, cap, linked]);
  const available = subset?.drivers ?? [];
  const driver = available.find((d) => d.id === dial?.id) ?? available[0];
  const dialValues = useMemo(
    () =>
      driver
        ? dial?.id === driver.id
          ? dial
          : defaultDial(driver)
        : undefined,
    [driver, dial],
  );
  const computed = useMemo(() => {
    if (!subset?.model) return;
    try {
      return {
        preview: previewPlan(
          subset.model,
          driver,
          dialValues,
          // Show the exact new copies before the user adjusts the budget.
          // No project may be saved over the confirmed cap (checked below).
          driver?.repeat ? Number.MAX_SAFE_INTEGER : cap,
          byConstraint,
        ),
      };
    } catch (e) {
      return { error: showError(e) };
    }
  }, [subset, driver, dialValues, cap, byConstraint]);
  const preview = computed?.preview;
  const previewCount = preview?.model.parts.length ?? 0;
  const finalCap =
    driver?.repeat && expandedLimit === previewCount
      ? Math.max(cap, expandedLimit)
      : cap;
  const growth = previewCount > cap;
  const baseName = preview?.model.name ?? model?.name ?? '';
  const resultName =
    name.trim() || (origin === 'current' ? baseName + ' · 方案' : baseName);
  const scopeLabel = useMemo(() => {
    if (aiMode)
      return modules.length
        ? '仅生成：' + modules.join('、')
        : '整体 · 按功能分组';
    if (!model || scope.kind === 'whole') return '整体模型';
    const allowed = new Set(scope.ids);
    const names = (scope.kind === 'groups' ? (model.groups ?? []) : model.parts)
      .filter((p) => allowed.has(p.id))
      .map((p) => p.name);
    return (
      (scope.kind === 'groups' ? '群组' : '部件') +
      ' · ' +
      names.slice(0, 5).join('、') +
      (names.length > 5 ? ' 等 ' + names.length + ' 项' : '')
    );
  }, [aiMode, modules, model, scope]);
  const problem =
    scoped?.error ||
    subset?.error ||
    computed?.error ||
    (previewCount > finalCap
      ? '当前参数需要 ' +
        previewCount +
        ' 件，超过单次上限 ' +
        cap +
        ' 件。请调整上限或减少数量。'
      : '') ||
    (aiMode && min > max
      ? '组件数超过本级预算；请减少组件或加深层级。'
      : !Number.isInteger(cap) || cap < min || cap > max
        ? '请检查素体上限。'
        : '');
  const visible = page === 0 ? model : (preview?.model ?? subset?.model);
  const hasStudio = visible?.parts.some((p) => p.surface) ?? false;
  const goto = (n: number) => {
    setPage(n);
    setExpandedLimit(0);
    setError('');
    if (body.current) body.current.scrollTop = 0;
  };
  function resetGeometry() {
    setBudget(null);
    setDial(undefined);
    setQuestion('');
    setDialogue([]);
    setAnswer('');
    setError('');
  }
  function chooseGoal(g: Goal) {
    setGoal(g);
    setDepth(intentions[g].depth);
    setPanels([...intentions[g].panels]);
    resetGeometry();
  }
  async function chooseImage(file: File) {
    const key = ++token.current;
    setBusy('读取参考图');
    setError('');
    try {
      const pic = await imageReference(file);
      if (key === token.current) setImage(pic);
    } catch (e) {
      if (key === token.current) setError(showError(e));
    } finally {
      if (key === token.current) setBusy('');
    }
  }
  async function advance(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || busy) return;
    setError('');
    if (page === 0) {
      if (origin === 'basic' && !name.trim()) {
        setError('请给模型起一个名字。');
        return;
      }
      if (aiMode && !brief.trim()) {
        setError('请先描述要建模的对象。');
        return;
      }
      if (origin === 'source' && !imported) {
        const key = ++token.current;
        inFlight.current = true;
        setBusy('在本机读取构件');
        try {
          const selected = sources.find((s) => s.id === source);
          if (!selected) throw Error('请选择一个模型来源。');
          const candidate = await selected.generate();
          if (key !== token.current) return;
          const head = candidate.project.snapshots.at(-1);
          if (!head || !head.model.parts.length)
            throw Error('没有找到可用的素体。');
          setImported(candidate);
        } catch (e) {
          if (key === token.current) setError(showError(e));
          return;
        } finally {
          inFlight.current = false;
          if (key === token.current) setBusy('');
        }
      }
      goto(1);
      return;
    }
    if (problem || (!aiMode && !preview)) {
      setError(problem || '请先选择可生成的内容。');
      return;
    }
    if (page === 1) {
      goto(2);
      return;
    }
    const key = ++token.current;
    inFlight.current = true;
    setBusy('正在检查已确认的范围');
    try {
      const transcript = question
        ? [...dialogue, { question, answer: answer.trim() }]
        : dialogue;
      const options: PlanOptions = {
        source: label,
        name: resultName,
        goal,
        scope: scopeLabel,
        depth,
        limit: finalCap,
        linked,
        byConstraint,
        panels,
        answers: aiMode
          ? [
              { question: '具体需要什么？', answer: brief.trim() },
              ...(image ? [{ question: '参考图片', answer: image.name }] : []),
              ...transcript,
            ]
          : [],
      };
      let final = preview;
      if (aiMode) {
        if (!ai) throw Error('描述生成需要已配置的桌面端。');
        if (question && !answer.trim()) throw Error('请先回答补充问题。');
        setBusy('GPT-6.3 Astra 正在构建部件与连接');
        request.current = crypto.randomUUID();
        const response = await ai.generateCanvas({
          kind: 'text',
          requestId: request.current,
          references: image ? [image] : [],
          prompt: assemblyInstructions + '\n' + aiScopePrompt(options, modules),
          sourceText: [
            brief.trim(),
            ...transcript.map((a) => a.question + '\n' + a.answer),
          ].join('\n'),
        });
        if (key !== token.current) return;
        const proposal = generatedAssembly(response.text ?? '', brief);
        if (proposal.question) {
          setDialogue(transcript);
          setQuestion(proposal.question);
          setAnswer('');
          return;
        }
        const responseSnapshot =
          proposal.project && proposal.project.snapshots.at(-1);
        if (!responseSnapshot) throw Error('返回的建模结构不完整。');
        const candidate = responseSnapshot.model;
        verifyAiScope(candidate, modules, cap);
        const root = prepareScope(
          candidate,
          planScope(candidate, whole, 'detail'),
          candidate.parts.length,
          linked,
        );
        const d = driversFor(root)[0];
        final = previewPlan(
          root,
          d,
          d ? defaultDial(d) : undefined,
          cap,
          byConstraint,
        );
      }
      if (!final) throw Error('尚未得到有效的方案。');
      const created = buildGuidedProject(final, options);
      if (key !== token.current) return;
      setBusy('正在保存创建步骤与参数面板');
      saving.current = true;
      await onAccept(created);
      if (key === token.current) onClose();
    } catch (e) {
      if (key === token.current) setError(showError(e));
    } finally {
      saving.current = false;
      inFlight.current = false;
      request.current = '';
      if (key === token.current) setBusy('');
    }
  }
  const control = preview?.control;
  const showProblem = error || (page > 0 ? problem : '');
  if (origin === 'pattern')
    return (
      <PatternStudio
        initial={brief}
        current={current?.model}
        ai={ai}
        onAccept={onAccept}
        onClose={onClose}
      />
    );
  return (
    <StudioDialog
      title={zh ? '建模向导' : 'Modeling wizard'}
      onClose={close}
      wide
      className="mw-dialog"
    >
      <form className="mw-form" onSubmit={advance}>
        <div className="mw-progress">
          {['建模问答', '范围与深度', '确认方案'].map((t, i) => (
            <div
              key={t}
              aria-current={i === page ? 'step' : undefined}
              data-done={i < page}
            >
              <span>{i < page ? <Check /> : '0' + (i + 1)}</span>
              {t}
            </div>
          ))}
        </div>
        <div className="mw-grid" ref={body}>
          <fieldset disabled={!!busy} className="mw-questions">
            {page === 0 && (
              <>
                <label className="mw-field">
                  <b>01　从哪里开始？</b>
                  <select
                    aria-label="建模来源"
                    value={origin}
                    onChange={(e) => {
                      const next = e.target.value as Origin;
                      setOrigin(next);
                      setName('');
                      setScope(
                        next === 'current' && current?.selected.length
                          ? { kind: 'parts', ids: current.selected }
                          : whole,
                      );
                      resetGeometry();
                    }}
                  >
                    {current && (
                      <option value="current">
                        当前模型 · {current.version}
                      </option>
                    )}
                    {!!sources.length && (
                      <option value="source">从现有模型分解</option>
                    )}
                    <option value="pattern">
                      模式设计 · 九类结构与同类方案
                    </option>
                    <option value="basic">从基础形体开始</option>
                    <option value="example">从案例派生</option>
                    {ai && (
                      <option value="text">
                        按物体描述生成 · GPT-6.3 Astra
                      </option>
                    )}
                  </select>
                </label>
                {origin === 'example' && (
                  <label className="mw-field">
                    参考案例
                    <select
                      aria-label="参考案例"
                      value={example}
                      onChange={(e) => {
                        setExample(e.target.value);
                        setScope(whole);
                        resetGeometry();
                      }}
                    >
                      {primitiveCases.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {origin === 'source' && (
                  <label className="mw-field">
                    本机文件
                    <select
                      aria-label="模型来源"
                      value={source}
                      onChange={(e) => {
                        setSource(e.target.value);
                        setImported(undefined);
                        setScope(whole);
                        resetGeometry();
                      }}
                    >
                      {sources.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {aiMode && (
                  <>
                    <label className="mw-field">
                      物体描述
                      <textarea
                        aria-label="物体描述"
                        required
                        maxLength={2200}
                        value={brief}
                        onChange={(e) => {
                          setBrief(e.target.value);
                          resetGeometry();
                        }}
                        placeholder="例如：双法兰闸阀，保留手轮和支撑结构。"
                      />
                    </label>
                    {initialReferences.length > 1 && (
                      <label className="mw-field">
                        从已有素材中选择一张参考图
                        <select
                          value={image?.id ?? ''}
                          onChange={(e) =>
                            setImage(
                              initialReferences.find(
                                (r) => r.id === e.target.value,
                              ),
                            )
                          }
                        >
                          <option value="">不使用已有素材</option>
                          {initialReferences.map((r, i) => (
                            <option key={r.id} value={r.id}>
                              {i + 1} · {r.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <div className="mw-inline">
                      <label className="mw-upload">
                        <FileImage />
                        {image?.name ?? '选择参考图（可选）'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file) void chooseImage(file);
                          }}
                        />
                      </label>
                      {image && (
                        <button
                          type="button"
                          aria-label="移除参考图"
                          onClick={() => setImage(undefined)}
                        >
                          <X />
                        </button>
                      )}
                    </div>
                  </>
                )}
                <label className="mw-field">
                  工程名称
                  <input
                    name="modelName"
                    maxLength={120}
                    required={origin === 'basic'}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      resetGeometry();
                    }}
                    placeholder={
                      origin === 'basic'
                        ? '例如：阅读灯'
                        : resultName || '按生成结果命名'
                    }
                  />
                </label>
                {origin === 'basic' && (
                  <div className="mw-2">
                    <label className="mw-field">
                      首个部件
                      <input
                        name="partName"
                        maxLength={100}
                        value={partName}
                        onChange={(e) => {
                          setPartName(e.target.value);
                          resetGeometry();
                        }}
                        placeholder={primitiveNames[kind]}
                      />
                    </label>
                    <label className="mw-field">
                      形体
                      <select
                        value={kind}
                        aria-label="形体"
                        onChange={(e) => {
                          setKind(e.target.value as PrimitiveKind);
                          resetGeometry();
                        }}
                      >
                        {Object.entries(primitiveNames).map(([id, title]) => (
                          <option key={id} value={id}>
                            {title}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
                <section className="mw-field">
                  <h4>02　这次模型主要用来做什么？</h4>
                  <div className="mw-goals">
                    {(Object.keys(intentions) as Goal[]).map((k) => (
                      <button
                        type="button"
                        key={k}
                        aria-pressed={goal === k}
                        onClick={() => chooseGoal(k)}
                      >
                        {intentions[k].name}
                        <small>{intentions[k].hint}</small>
                      </button>
                    ))}
                  </div>
                </section>
                <section className="mw-field">
                  <h4>
                    {'03　'}
                    {goal === 'form'
                      ? '各个体块需要独立调整吗？'
                      : goal === 'assembly'
                        ? '移动主件时，连接件要跟随吗？'
                        : '需要保留装配基准与尺寸约束吗？'}
                  </h4>
                  <div className="mw-row">
                    <button
                      type="button"
                      aria-pressed={linked}
                      onClick={() => {
                        setLinked(true);
                        resetGeometry();
                      }}
                    >
                      保留联动
                    </button>
                    <button
                      type="button"
                      aria-pressed={!linked}
                      onClick={() => {
                        setLinked(false);
                        resetGeometry();
                      }}
                    >
                      独立编辑
                    </button>
                  </div>
                  <p>
                    {linked
                      ? '保留范围内的父子关系与尺寸公式。'
                      : '固定当前解算尺寸和位置，解除部件间的依赖。'}
                  </p>
                </section>
                <section className="mw-field">
                  <h4>04　希望怎样回看创建过程？</h4>
                  <div className="mw-row">
                    <button
                      type="button"
                      aria-pressed={byConstraint}
                      onClick={() => setByConstraint(true)}
                    >
                      按设计约束
                    </button>
                    <button
                      type="button"
                      aria-pressed={!byConstraint}
                      onClick={() => setByConstraint(false)}
                    >
                      按装配阶段
                    </button>
                  </div>
                  <p>
                    {byConstraint
                      ? '先建基准，再逐层展开依赖它的部件。'
                      : '按功能安排部件，优先完成必要的支撑与连接。'}
                  </p>
                </section>
              </>
            )}
            {page === 1 && (
              <>
                {model && (
                  <PartPicker
                    model={model}
                    scope={scope}
                    initial={
                      origin === 'current'
                        ? (current?.selected ?? nobody)
                        : nobody
                    }
                    onChange={(s) => {
                      setScope(s);
                      resetGeometry();
                    }}
                  />
                )}
                {aiMode && (
                  <label className="mw-field">
                    <b>哪些组件必须生成？</b>
                    <input
                      aria-label="限定组件"
                      value={modulesText}
                      maxLength={380}
                      onChange={(e) => {
                        setModulesText(e.target.value);
                        resetGeometry();
                      }}
                      placeholder="阀体、阀杆、手轮"
                    />
                    <p>用顿号分隔，填写后严格匹配群组名称。留空按整机组织。</p>
                  </label>
                )}
                <section className="mw-field">
                  <h4>生成到哪一层？</h4>
                  <div className="mw-row">
                    {(Object.keys(levels) as Depth[]).map((k) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={depth === k}
                        onClick={() => {
                          setDepth(k);
                          resetGeometry();
                        }}
                      >
                        {levels[k].name}
                      </button>
                    ))}
                  </div>
                  <p>
                    {origin === 'basic'
                      ? '基础形体只创建一个部件，可在下一步设置尺寸。'
                      : levels[depth].note + '。'}
                    {model ? '只从现有几何取件，不补造隐藏结构。' : ''}
                  </p>
                </section>
                {(plan || aiMode) && (
                  <section className="mw-field">
                    <div className="mw-inline">
                      <b>单次素体上限</b>
                      <input
                        aria-label="素体上限"
                        type="number"
                        min={min}
                        max={max}
                        value={budget === 0 ? '' : cap}
                        onChange={(e) => {
                          setBudget(+e.target.value);
                          setDial(undefined);
                        }}
                      />
                      <small>/ {max}</small>
                    </div>
                    {max > min && (
                      <input
                        type="range"
                        aria-label="范围预算"
                        min={min}
                        max={max}
                        value={cap}
                        onChange={(e) => {
                          setBudget(+e.target.value);
                          setDial(undefined);
                        }}
                      />
                    )}
                    {plan && (
                      <p>
                        选定 {plan.total} 件 → 深度筛选 {plan.capacity} 件 →
                        将生成 {subset?.model?.parts.length ?? 0}{' '}
                        件。连续弯管按整段保留。
                      </p>
                    )}
                  </section>
                )}
                <div className="mw-field">
                  <h4>同时生成哪些面板？</h4>
                  <div className="mw-checks">
                    {['参数调节', '创建过程', '生成记录'].map((t) => (
                      <label key={t}>
                        <input type="checkbox" checked readOnly disabled />
                        {t}
                      </label>
                    ))}
                    {(Object.keys(extras) as PlanPanel[]).map((k) => (
                      <label key={k}>
                        <input
                          type="checkbox"
                          checked={panels.includes(k)}
                          onChange={() =>
                            setPanels((old) =>
                              old.includes(k)
                                ? old.filter((v) => v !== k)
                                : [...old, k],
                            )
                          }
                        />
                        {extras[k]}
                      </label>
                    ))}
                  </div>
                </div>
              </>
            )}
            {page === 2 && (
              <>
                <div className="mw-field">
                  <h4>确认本次建模方案</h4>
                  <dl className="mw-summary">
                    {[
                      ['来源', label],
                      ['目标', intentions[goal].name],
                      ...(aiMode ? [['建模描述', brief.trim()]] : []),
                      ['生成范围', scopeLabel],
                      [
                        '细化深度',
                        levels[depth].name + ' · 最多 ' + finalCap + ' 件',
                      ],
                      [
                        '部件关系',
                        linked ? '保留范围内联动' : '解除依赖，固定姿态',
                      ],
                      ['创建顺序', byConstraint ? '按设计约束' : '按装配阶段'],
                      ['生成面板', panelNames(panels).join('、')],
                    ].map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                  {preview && (
                    <details className="mw-inventory">
                      <summary>
                        核对生成清单 · {preview.model.parts.length} 件
                      </summary>
                      <ol>
                        {preview.model.parts.map((part) => (
                          <li key={part.id}>
                            {part.name} · {primitiveNames[part.kind]}
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                </div>
                {driver && dialValues && (
                  <section className="mw-field">
                    <label className="mw-field">
                      <b>生成主参数与允许范围 · {unitFor(driver)}</b>
                      <select
                        aria-label="生成主参数"
                        value={driver.id}
                        onChange={(e) => {
                          const next = available.find(
                            (d) => d.id === e.target.value,
                          );
                          setDial(next ? defaultDial(next) : undefined);
                          setExpandedLimit(0);
                        }}
                      >
                        {[...new Set(available.map((d) => d.section))].map(
                          (section) => (
                            <optgroup
                              key={section ?? 'base'}
                              label={section ?? '基础形体'}
                            >
                              {available
                                .filter((d) => d.section === section)
                                .map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.label}
                                  </option>
                                ))}
                            </optgroup>
                          ),
                        )}
                      </select>
                    </label>
                    <div className="mw-3">
                      {(['min', 'value', 'max'] as const).map((k, i) => (
                        <label key={k}>
                          {['下限', '初值', '上限'][i]}
                          <input
                            aria-label={['参数下限', '参数初值', '参数上限'][i]}
                            type="number"
                            step={driver.repeat ? 1 : 'any'}
                            value={
                              Number.isFinite(dialValues[k])
                                ? dialValues[k]
                                : ''
                            }
                            onChange={(e) =>
                              setDial({
                                ...dialValues,
                                [k]: e.target.valueAsNumber,
                              })
                            }
                          />
                        </label>
                      ))}
                    </div>
                    {growth && (
                      <button
                        className="mw-limit"
                        type="button"
                        aria-pressed={finalCap === previewCount}
                        onClick={() =>
                          setExpandedLimit(
                            finalCap === previewCount ? 0 : previewCount,
                          )
                        }
                      >
                        {finalCap === previewCount
                          ? '已调整至 ' + finalCap + ' 件 · 恢复原上限'
                          : '将单次上限从 ' +
                            cap +
                            ' 件调至 ' +
                            previewCount +
                            ' 件'}
                      </button>
                    )}
                    <p>
                      可用区间 {num(driver.min)} – {num(driver.max)}。
                      {driver.rule}
                    </p>
                    {available.length > 1 && (
                      <p>
                        当前有 {available.length}{' '}
                        个可调参数。生成后可在「参数」中组合调节，一起存为快照。
                      </p>
                    )}
                    <button
                      type="button"
                      className="mw-minor"
                      onClick={() => {
                        setDial(undefined);
                        setExpandedLimit(0);
                      }}
                    >
                      恢复推荐参数
                    </button>
                  </section>
                )}
                {aiMode && (
                  <p className="mw-ai-note">
                    {question
                      ? '已确认范围，补充回答将连同原描述'
                      : '确认后才将描述'}
                    {image ? '和图片「' + image.name + '」' : ''}
                    发送至 GPT-6.3
                    Astra。生成后根据实际部件构造参数面板。超出上限或群组范围将不写入工程。
                  </p>
                )}
                {question && (
                  <label className="mw-field mw-followup">
                    <b>
                      <MessageCircleQuestion />
                      {question}
                    </b>
                    <input
                      ref={replyField}
                      aria-label="补充回答"
                      value={answer}
                      required
                      maxLength={600}
                      onChange={(e) => setAnswer(e.target.value)}
                      placeholder="补充设计条件，不改变确认的边界"
                    />
                  </label>
                )}
                {imported &&
                  origin === 'source' &&
                  !!(imported.skipped.length + imported.warnings.length) && (
                    <details>
                      <summary>查看跳过项和读取提示</summary>
                      {[...imported.skipped, ...imported.warnings].map(
                        (v, i) => (
                          <p key={i}>{v}</p>
                        ),
                      )}
                    </details>
                  )}
              </>
            )}
          </fieldset>
          <aside className="mw-preview">
            <div className="mw-caption">
              <Scan /> {aiMode ? '生成条件' : '几何预览'}
              <span>{visible ? profiles[categoryOf(visible)].title : ''}</span>
            </div>
            {visible ? (
              <div className="mw-viewport">
                <PrimitiveViewport
                  key={origin + example}
                  parts={visible.parts}
                  studio={hasStudio}
                  selectedIds={nobody}
                  mode="orbit"
                  onSelect={() => {}}
                  fitKey={
                    origin +
                    ':' +
                    scopeLabel +
                    ':' +
                    depth +
                    ':' +
                    visible.parts.length
                  }
                  viewDirection={visible.design?.viewDirection}
                />
              </div>
            ) : (
              <div className="mw-blank">
                {aiMode && image ? (
                  <img src={image.imageUrl} alt="待确认的建模参考" />
                ) : (
                  <Workflow />
                )}
                <strong>
                  {aiMode
                    ? 'GPT-6.3 Astra'
                    : page === 0
                      ? '读取本机模型'
                      : '请选择生成范围'}
                </strong>
                <p>
                  {aiMode
                    ? question
                      ? '等待补充回答，范围和深度保持不变。'
                      : busy
                        ? '正在处理建模方案。'
                        : '当前仅收集条件，确认前不调用接口。'
                    : page === 0
                      ? '下一步在本机解析文件，原件不变。'
                      : '选中的群组或部件将出现在这里。'}
                </p>
              </div>
            )}
            <strong>{resultName || '新模型'}</strong>
            {origin === 'basic' && (
              <small>
                {basic.parts[0].name} · {primitiveNames[kind]}
              </small>
            )}
            {visible && (
              <div className="mw-stats">
                <span>{visible.parts.length} 素体</span>
                <span>{visible.groups?.length ?? 0} 群组</span>
                {page > 0 && preview && <span>{preview.steps.length} 步</span>}
              </div>
            )}
            {page === 0 && (
              <p>
                {intentions[goal].name} · 推荐「{levels[depth].name}
                」深度，可在下一步更改。
              </p>
            )}
            {page > 0 && preview && (
              <div className="mw-flow">
                <span>创建过程</span>
                {preview.steps.map((s, i) => (
                  <div key={i}>
                    <small>{String(i + 1).padStart(2, '0')}</small>
                    {s.name}
                    <small>+{s.ids.length}</small>
                  </div>
                ))}
              </div>
            )}
            {page === 2 && control && (
              <p>
                <SlidersHorizontal />
                {control.label} · {num(control.value)} {control.unit}
              </p>
            )}
            <p className="mw-protected">
              <LockKeyhole />
              生成独立工程，原模型不变。
              {scope.kind !== 'whole'
                ? '范围外部件不复制，断开的接口保留世界姿态。'
                : ''}
            </p>
          </aside>
        </div>
        {showProblem && (
          <p className="mw-error" role="alert">
            {showProblem}
          </p>
        )}
        <footer className="mw-footer">
          <button
            type="button"
            disabled={!!busy}
            onClick={() => {
              if (page) {
                setQuestion('');
                setDialogue([]);
                setAnswer('');
                goto(page - 1);
              } else close();
            }}
          >
            {page ? (
              <>
                <ArrowLeft />
                上一步
              </>
            ) : (
              '取消'
            )}
          </button>
          <small>
            {page === 2 ? '仅此一次确认' : '第 ' + (page + 1) + ' / 3 步'}
          </small>
          <button
            type="submit"
            className="mw-main"
            disabled={!!busy || !!(page && problem)}
          >
            {busy ? (
              <>
                <LoaderCircle className="mw-spin" />
                {busy}
              </>
            ) : page === 2 ? (
              question ? (
                '提交回答并继续'
              ) : (
                <>
                  <Check />
                  确认并生成
                </>
              )
            ) : (
              <>
                {page ? '查看确认单' : '设置范围'}
                <ChevronRight />
              </>
            )}
          </button>
        </footer>
      </form>
    </StudioDialog>
  );
}
