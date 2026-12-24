'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type SubmitEvent,
  type ReactNode,
} from 'react';
import {
  Aperture,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Box,
  Camera,
  Check,
  ChevronDown,
  PanelLeft,
  ChevronRight,
  Film,
  Focus,
  FolderTree,
  GitBranch,
  Group,
  History,
  Image as ImageIcon,
  Link2,
  Layers,
  MoreHorizontal,
  MousePointer2,
  Orbit,
  Pause,
  Pencil,
  Play,
  Plus,
  Ruler,
  Scan,
  SlidersHorizontal,
  Tag,
  Waypoints,
  X,
} from 'lucide-react';
import { primitiveCases } from '@/lib/primitive-cases';
import type { PrimitiveChatContext } from '@/lib/primitive-canvas-context';
import { readFlowDraft, type StudioDocument } from '@/lib/primitive-library';
import {
  commitSnapshot,
  getLineage,
  makePart,
  primitiveNames,
  relationNames,
  type Model,
  type Project,
  type Part,
  type PrimitiveKind,
  type Relation,
  type Snapshot,
  type Vec3,
} from '@/lib/primitive-model';
import {
  readReference,
  type ReferenceFeatures,
} from '@/lib/primitive-reference';
import { textField } from '@/lib/utils';
import {
  inspectTargetHistory,
  type HistoryTarget,
} from '@/lib/primitive-history';
import { PrimitiveGroups } from './primitive-groups';
import { PrimitiveGenerator, type GeneratorAI } from './primitive-generator';
import { CreationPanel } from './creation-panel';
import { PatternStudio } from './pattern-studio';
import { DesignAnalysis, type StudyPreview } from './design-analysis';
import { PrimitiveInspector, type ApplyEdit } from './primitive-inspector';
import { PrimitiveReferencePanel } from './primitive-reference-panel';
import { PrimitiveGraph, PrimitiveTree } from './primitive-structure';
import {
  PrimitiveThumbnail,
  PrimitiveViewport,
  type ViewportCapture,
} from './primitive-viewport';
import './primitive-card-editor.css';
import { PrimitiveViews } from './primitive-views';
import { StudioDivider } from './studio-divider';
import './primitive-workbench.css';

type LinkedImage = { id: string; name: string; url: string };
type Props = {
  document: StudioDocument;
  onGenerate?: (project: Project) => Promise<void>;
  ai?: GeneratorAI;
  initialStepId?: string;
  linkedImages: LinkedImage[];
  readOnly: boolean;
  onDocumentChange: (next: StudioDocument) => Promise<void>;
  onContext: (context: PrimitiveChatContext | null) => void;
  onClose?: () => void;
  standalone?: boolean;
  initialAnalysis?: boolean;
  workbench?: {
    sessionId: string;
    language: 'zh' | 'en';
    assets?: ReactNode;
    actions?: ReactNode;
  };
};
type Panel =
  | 'study'
  | 'parts'
  | 'groups'
  | 'inspect'
  | 'reference'
  | 'add'
  | 'rename'
  | 'more'
  | 'film'
  | null;
const titles = {
  study: '设计分析',
  parts: '模型构成',
  groups: '部件组',
  inspect: '部件属性',
  reference: '参考融合',
  add: '添加素体',
  rename: '重命名模型',
  more: '模型文件',
  film: '案例影片',
};
const reason = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
const version = (index: number) => 'V' + String(index).padStart(2, '0');

function AddPart({
  model,
  anchor,
  apply,
  done,
}: {
  model: Model;
  anchor?: Part;
  apply: ApplyEdit;
  done: () => void;
}) {
  const [kind, setKind] = useState<PrimitiveKind>('box');
  const [parentId, setParent] = useState(anchor?.id || '');
  const [relation, setRelation] = useState<Relation['type']>('stack');
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const size = ['w', 'h', 'd'].map((key) => Number(form.get(key))) as Vec3;
    const name =
      textField(form, 'name') ||
      primitiveNames[kind] + ' ' + (model.parts.length + 1);
    const parent = model.parts.find((p) => p.id === parentId);
    const part = makePart(kind, {
      name,
      size,
      color: textField(form, 'color'),
      position: parent ? [0, 0, 0] : [0, size[1] / 2, 0],
      relation: parent ? { type: relation, parentId: parent.id } : null,
    });
    const placement = parent
      ? relationNames[relation] + '于「' + parent.name + '」'
      : '独立放置在基准面上';
    if (
      await apply(
        { ...model, parts: [...model.parts, part] },
        '添加' + primitiveNames[kind],
        '新建「' +
          name +
          '」，尺寸 ' +
          size.join(' × ') +
          '，' +
          placement +
          '。',
        [part.id],
      )
    )
      done();
  }
  return (
    <form className="pc-form" onSubmit={submit}>
      <p>
        {anchor
          ? '新部件如何连接到「' + anchor.name + '」？'
          : '从哪种几何形态开始？'}
      </p>
      <label>
        几何素体
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as PrimitiveKind)}
        >
          {Object.entries(primitiveNames).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label>
        部件名称
        <input
          name="name"
          maxLength={100}
          placeholder={primitiveNames[kind] + ' ' + (model.parts.length + 1)}
        />
      </label>
      <div className="pc-dimensions">
        {['w', 'h', 'd'].map((k, i) => (
          <label key={k}>
            {['宽', '高', '深'][i]}
            <input
              type="number"
              step="any"
              min={Number.MIN_VALUE}
              required
              defaultValue={1}
              name={k}
            />
          </label>
        ))}
      </div>
      <label>
        父部件
        <select value={parentId} onChange={(e) => setParent(e.target.value)}>
          <option value="">无 · 自由放置</option>
          {model.parts.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {parentId && (
        <label>
          连接方式
          <select
            value={relation}
            onChange={(e) => setRelation(e.target.value as Relation['type'])}
          >
            {Object.entries(relationNames).map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        表面颜色
        <input type="color" name="color" defaultValue="#9ba989" />
      </label>
      <button className="pc-apply">
        <Plus />
        添加并存快照
      </button>
    </form>
  );
}

async function downloadProject(doc: StudioDocument, name: string) {
  const flow = await readFlowDraft(doc).catch(() => doc.flow);
  if (flow) doc = { ...doc, flow };
  const blob = new Blob([JSON.stringify(doc, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download =
    (name
      .replace(/[<>:"/\\|?*]/g, '_')
      .trim()
      .slice(0, 100) || '模型') + '.adify.json';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function PrimitiveCardEditor(props: Props) {
  return <Editor key={props.document.project.id} {...props} />;
}

function Editor({
  document: doc,
  onGenerate,
  ai,
  initialStepId,
  standalone = false,
  initialAnalysis = false,
  workbench,
  linkedImages,
  readOnly,
  onClose,
  onDocumentChange,
  onContext,
}: Props) {
  const project = doc.project;
  const head = project.snapshots[project.snapshots.length - 1];
  const leaves = useMemo(() => {
    const parents = new Set(project.snapshots.map((s) => s.parentId));
    return project.snapshots.filter((s) => !parents.has(s.id));
  }, [project.snapshots]);
  const [tipId, setTip] = useState(() =>
    initialStepId
      ? [...leaves]
          .reverse()
          .find((s) =>
            getLineage(project, s.id).some((p) => p.id === initialStepId),
          )?.id || head.id
      : head.id,
  );
  const [cursor, setCursor] = useState(
    () => project.snapshots.find((s) => s.id === initialStepId)?.id || head.id,
  );
  const lineage = useMemo(
    () =>
      getLineage(
        project,
        project.snapshots.some((s) => s.id === tipId) ? tipId : head.id,
      ),
    [project, tipId, head.id],
  );
  const index = Math.max(
    0,
    lineage.findIndex((s) => s.id === cursor),
  );
  const snapshot = lineage[index],
    model = snapshot.model;
  const [ids, setIds] = useState<string[]>([]);
  const selected = useMemo(
    () => ids.filter((id) => model.parts.some((p) => p.id === id)),
    [ids, model.parts],
  );
  const [groupId, setGroupId] = useState<string | null>(null);
  const group = model.groups?.find(
    (g) =>
      g.id === groupId &&
      g.partIds.length === selected.length &&
      g.partIds.every((id) => selected.includes(id)),
  );
  const [dockHidden, hideDock] = useState(
    () => !!workbench && window.innerWidth < 700,
  );
  const [proposal, showProposal] = useState<Model | null>(null);
  const [study, setStudy] = useState<StudyPreview | null>(null);
  const [planning, setPlanning] = useState(false);
  const [redesign, setRedesign] = useState(false);
  const playUntil = useRef<string | null>(null);
  const [panel, setPanel] = useState<Panel>(() =>
    project.build || ((workbench || initialAnalysis) && model.parts.length)
      ? 'study'
      : standalone && window.innerWidth >= 900 && model.groups?.length
        ? 'groups'
        : null,
  );
  const [graph, setGraph] = useState(false);
  const preview = panel === 'study' && study?.source === model ? study : null;
  const chatPreview = preview?.draft ? null : proposal;
  const shownModel = chatPreview ?? preview?.model ?? model;
  const [openCovers, setOpenCovers] = useState(false);
  const hasCovers =
    shownModel.parts.some((p) => p.surface?.cover) &&
    shownModel.parts.some((p) => !p.surface?.cover);
  const internal = openCovers && hasCovers;
  const studyOverlay = chatPreview ? undefined : preview?.overlay;
  // Hide removable components only after resolving all of their child transforms.
  // A manufacturing or playback filter still owns the outer visibility boundary.
  const overlay = useMemo(() => {
    if (!internal) return studyOverlay;
    const visible = new Set(
      shownModel.parts
        .filter(
          (p) =>
            !p.surface?.cover &&
            (!studyOverlay?.visible || studyOverlay.visible.has(p.id)),
        )
        .map((p) => p.id),
    );
    return { ...studyOverlay, visible };
  }, [studyOverlay, internal, shownModel.parts]);
  const [studio, setStudio] = useState(() =>
    model.parts.some((p) => p.surface),
  );
  const [hasGraphics, setHasGraphics] = useState(true);
  const [capturing, setCapturing] = useState(false);
  const viewport = useRef<ViewportCapture>(null);
  const [mode, setMode] = useState<'select' | 'orbit' | 'box'>('select');
  const [names, setNames] = useState(false),
    [links, setLinks] = useState(false),
    [fit, setFit] = useState(0);
  const [historyFilter, setHistoryFilter] = useState<HistoryTarget | null>(
    null,
  );
  const [history, setHistory] = useState(standalone),
    [playing, setPlaying] = useState(false);
  const historyChanges = useMemo(
    () =>
      history && historyFilter
        ? inspectTargetHistory(lineage, historyFilter)
        : null,
    [lineage, history, historyFilter],
  );
  const [draftRef, setDraftRef] = useState<ReferenceFeatures | null>(null);
  const [reading, setReading] = useState(false),
    [saving, setSaving] = useState(false),
    [error, report] = useState('');
  const host = useRef<HTMLDivElement>(null),
    currentCard = useRef<HTMLButtonElement>(null);
  const savingLock = useRef(false),
    referenceRequest = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const current = useRef({
    doc,
    snapshotId: snapshot.id,
    readOnly,
    linkedImages,
    onDocumentChange,
    onContext,
  });
  useLayoutEffect(() => {
    current.current = {
      doc,
      snapshotId: snapshot.id,
      readOnly,
      linkedImages,
      onDocumentChange,
      onContext,
    };
  });
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      referenceRequest.current?.abort();
      current.current.onContext(null);
    };
  }, []);

  const apply = useCallback(
    async (
      nextModel: Model,
      title: string,
      description: string,
      nextIds?: string[],
      reference?: ReferenceFeatures,
    ) => {
      const live = current.current;
      if (!mounted.current) return false;
      if (live.readOnly) {
        report('当前卡片为只读，无法写入模型。');
        return false;
      }
      if (
        live.snapshotId !== snapshot.id ||
        live.doc.project.snapshots.at(-1)?.id !== head.id
      ) {
        report('模型版本已改变，请在当前快照重新确认修改。');
        return false;
      }
      if (savingLock.current) {
        report('上一项修改正在保存。');
        return false;
      }
      if (JSON.stringify(model) === JSON.stringify(nextModel)) {
        report('几何或构成未改变，没有创建重复版本。');
        return false;
      }
      savingLock.current = true;
      setSaving(true);
      setPlaying(false);
      report('');
      try {
        const next = commitSnapshot(
          live.doc.project,
          snapshot.id,
          nextModel,
          title,
          description,
        );
        const step = next.snapshots[next.snapshots.length - 1];
        await live.onDocumentChange({
          ...live.doc,
          project: next,
          references: reference
            ? { ...live.doc.references, [step.id]: reference }
            : live.doc.references,
        });
        if (mounted.current && current.current.snapshotId === snapshot.id) {
          setTip(step.id);
          setCursor(step.id);
          setDraftRef(null);
          referenceRequest.current?.abort();
          setReading(false);
          if (nextIds) setIds(nextIds);
        }
        return true;
      } catch (e) {
        if (mounted.current) report(reason(e));
        return false;
      } finally {
        savingLock.current = false;
        if (mounted.current) setSaving(false);
      }
    },
    [snapshot.id, head.id, model],
  );

  useEffect(() => {
    current.current.onContext({
      projectId: project.id,
      model,
      build: project.build,
      showProposal,
      draft: !!preview?.draft,
      ids: selected,
      groupName: group?.name,
      groupId: group?.id,
      snapshotId: snapshot.id,
      apply,
    });
  }, [
    project.id,
    project.build,
    preview?.draft,
    model,
    selected,
    group?.name,
    group?.id,
    snapshot.id,
    apply,
    readOnly,
  ]);

  const select = useCallback((nextIds: string[], nextGroup?: string) => {
    setPlaying(false);
    setIds(nextIds);
    setGroupId(nextGroup || null);
  }, []);
  const jump = useCallback((step: Snapshot) => {
    referenceRequest.current?.abort();
    setReading(false);
    setDraftRef(null);
    setCursor(step.id);
    setIds([]);
    setGroupId(null);
    report('');
  }, []);
  useEffect(() => {
    if (!playing) return;
    const timeout = window.setTimeout(() => {
      if (snapshot.id !== playUntil.current && index + 1 < lineage.length)
        jump(lineage[index + 1]);
      else setPlaying(false);
    }, 2200);
    return () => window.clearTimeout(timeout);
  }, [playing, index, lineage, jump, snapshot.id]);
  useEffect(() => {
    if (!history) return;
    const card = currentCard.current,
      track = card?.parentElement;
    if (card && track) {
      let frame = 0;
      const revealCurrent = () => {
        // Fit an integral number of snapshots at either thumbnail scale.
        // Reducing an inspector's width should reveal a whole step, not a sliver.
        const min = parseFloat(getComputedStyle(card).minWidth);
        if (min > 0 && track.clientWidth) {
          const slots = Math.max(1, Math.floor(track.clientWidth / min));
          track.style.setProperty('--snapshot-slots', String(slots));
        }
        if (card.offsetLeft < track.scrollLeft)
          track.scrollLeft = card.offsetLeft;
        else if (
          card.offsetLeft + card.offsetWidth >
          track.scrollLeft + track.clientWidth
        )
          track.scrollLeft =
            card.offsetLeft + card.offsetWidth - track.clientWidth;
      };
      revealCurrent();
      const resize = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(revealCurrent);
      });
      resize.observe(track);
      resize.observe(card);
      return () => {
        cancelAnimationFrame(frame);
        resize.disconnect();
      };
    }
  }, [history, cursor, historyFilter]);

  const readImage = useCallback(async (input: File | LinkedImage) => {
    if (current.current.readOnly) return;
    referenceRequest.current?.abort();
    const request = new AbortController();
    referenceRequest.current = request;
    const sourceStep = current.current.snapshotId;
    setReading(true);
    setDraftRef(null);
    setPanel('reference');
    setPlaying(false);
    report('');
    try {
      let source: Parameters<typeof readReference>[0];
      if (input instanceof File) source = input;
      else if (/^data:/i.test(input.url))
        source = { imageUrl: input.url, name: input.name };
      else {
        const response = await fetch(input.url, { signal: request.signal });
        if (!response.ok)
          throw new Error('无法读取画布图片（' + response.status + '）。');
        const blob = await response.blob();
        source = new File([blob], input.name, { type: blob.type });
      }
      const features = await readReference(source);
      if (
        request.signal.aborted ||
        !mounted.current ||
        current.current.snapshotId !== sourceStep
      )
        return;
      if (
        !(input instanceof File) &&
        !current.current.linkedImages.some(
          (i) => i.id === input.id && i.url === input.url,
        )
      )
        throw new Error('所选图片的连线已改变，请重新选择。');
      setDraftRef(features);
    } catch (e) {
      if (mounted.current && !request.signal.aborted) report(reason(e));
    } finally {
      if (mounted.current && !request.signal.aborted) setReading(false);
    }
  }, []);

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const card = host.current?.closest('[data-canvas-card]') || host.current;
      if (
        !card ||
        current.current.readOnly ||
        !card.contains(window.document.activeElement)
      )
        return;
      const file = Array.from(event.clipboardData?.items || [])
        .find((i) => i.kind === 'file' && i.type.startsWith('image/'))
        ?.getAsFile();
      if (file) {
        event.preventDefault();
        event.stopPropagation();
        void readImage(file);
      }
    };
    window.addEventListener('paste', paste, true);
    return () => window.removeEventListener('paste', paste, true);
  }, [readImage]);
  const toggle = (value: Panel) => {
    setPlaying(false);
    if (value === 'study') setGraph(false);
    if (workbench) hideDock(false);
    setPanel((old) => (old === value && !workbench ? null : value));
    report('');
  };
  const sourceCase = primitiveCases.find(
    (c) => c.id === doc.caseId || c.project.id === doc.project.id,
  );
  const anchor = model.parts.find((p) => p.id === selected[0]);
  const viewSelect = (next: string[]) => {
    select(next);
    if (workbench && next.length && panel !== 'study') hideDock(false);
    if (
      next.length &&
      !readOnly &&
      panel !== 'reference' &&
      panel !== 'groups' &&
      panel !== 'study'
    )
      setPanel('inspect');
  };
  const selectStep = (step: Snapshot) => {
    setPlaying(false);
    jump(step);
  };
  async function saveRender() {
    if (!viewport.current || capturing) return;
    setCapturing(true);
    try {
      const blob = await viewport.current.renderPng();
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download =
        model.name.replace(/[<>:"/\\|?*]/g, '_').slice(0, 90) +
        '-' +
        version(index) +
        '.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) {
      report(reason(error));
    } finally {
      setCapturing(false);
    }
  }
  function pickCreationStep(step: Snapshot) {
    if (!lineage.some((s) => s.id === step.id)) {
      const leaf = [...leaves]
        .reverse()
        .find((t) => getLineage(project, t.id).some((s) => s.id === step.id));
      if (leaf) setTip(leaf.id);
    }
    selectStep(step);
  }
  function replayCreation() {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (!project.build) return;
    playUntil.current = project.build.lastStep;
    const path = getLineage(project, project.build.lastStep);
    if (!lineage.some((s) => s.id === playUntil.current)) {
      const leaf = [...leaves]
        .reverse()
        .find((s) =>
          getLineage(project, s.id).some(
            (item) => item.id === playUntil.current,
          ),
        );
      setTip(leaf?.id ?? project.build.lastStep);
    }
    if (
      snapshot.id === playUntil.current ||
      !path.some((s) => s.id === snapshot.id)
    )
      jump(project.snapshots[0]);
    setPlaying(true);
  }
  function play() {
    playUntil.current = null;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (index === lineage.length - 1) jump(lineage[0]);
    if (!workbench) setPanel(null);
    setHistory(true);
    setPlaying(true);
  }
  const selectionStatus = saving
    ? '正在保存…'
    : [
        readOnly ? '只读' : '',
        chatPreview
          ? '对话预览 · 待确认'
          : preview?.draft
            ? '联动预览 · 尚未保存'
            : overlay?.visible && (!internal || !selected.length)
              ? '显示 ' +
                overlay.visible.size +
                ' / ' +
                model.parts.length +
                ' 件'
              : group?.name ||
                (selected.length
                  ? '已选 ' + selected.length + ' 件'
                  : model.parts.length + ' 个素体'),
      ]
        .filter(Boolean)
        .join(' · ');
  const status = (
    <small
      className="pc-selection"
      title={selectionStatus}
      data-preview={!!chatPreview || !!preview?.draft}
    >
      {internal && '内构 · '}
      {selectionStatus}
    </small>
  );
  const view = (
    <div className="pc-view">
      {graph ? (
        <PrimitiveGraph
          parts={model.parts}
          selectedIds={selected}
          onSelect={viewSelect}
        />
      ) : (
        <PrimitiveViewport
          ref={viewport}
          studio={studio}
          onGraphicsChange={setHasGraphics}
          parts={shownModel.parts}
          selectedIds={selected}
          onSelect={viewSelect}
          mode={mode}
          study={overlay}
          viewDirection={model.design?.viewDirection}
          showNames={!preview?.overlay.visible && names}
          showRelations={!preview?.overlay.visible && links}
          fitKey={fit}
          frameParts={playing ? lineage.at(-1)?.model.parts : undefined}
        />
      )}
      <div className="pc-tools">
        <button
          title={graph ? '实体视图' : '关系视图'}
          aria-label={graph ? '实体视图' : '关系视图'}
          aria-pressed={graph}
          onClick={() => {
            if (panel === 'study') setPanel(null);
            setGraph(!graph);
          }}
        >
          <Waypoints />
        </button>
        {!graph && (
          <>
            {(
              [
                { id: 'select', name: '点选', icon: MousePointer2 },
                { id: 'box', name: '框选', icon: Scan },
                { id: 'orbit', name: '环绕', icon: Orbit },
              ] as const
            ).map(({ id, name, icon: Icon }) => (
              <button
                key={id}
                title={name}
                aria-label={name}
                aria-pressed={mode === id}
                onClick={() => setMode(id)}
              >
                <Icon />
              </button>
            ))}
            <button
              title="显示部件名称"
              aria-label="显示部件名称"
              aria-pressed={names}
              onClick={() => setNames(!names)}
            >
              <Tag />
            </button>
            <button
              title="显示连接关系"
              aria-label="显示连接关系"
              aria-pressed={links}
              onClick={() => setLinks(!links)}
            >
              <Link2 />
            </button>
            <button
              title="适配视图"
              aria-label="适配视图"
              onClick={() => setFit((n) => n + 1)}
            >
              <Focus />
            </button>
          </>
        )}
      </div>
      {!graph && (
        <div className="pc-tools pc-render-tools">
          {hasCovers && (
            <button
              type="button"
              className="pc-studio"
              aria-label="内构"
              title={
                internal
                  ? '恢复外壳与护罩'
                  : '内构 · 隐藏可拆外壳，检查叶轮与传动'
              }
              aria-pressed={internal}
              onClick={() => setOpenCovers((v) => !v)}
            >
              <Layers />
              <span>内构</span>
            </button>
          )}
          <button
            type="button"
            className="pc-studio"
            title={
              !hasGraphics
                ? '渲染需要 WebGL 2'
                : studio
                  ? '切回编辑着色'
                  : '打开摄影棚渲染'
            }
            aria-label="渲染"
            aria-pressed={studio && hasGraphics}
            disabled={!hasGraphics}
            onClick={() => setStudio((v) => !v)}
          >
            <Aperture />
            <span>渲染</span>
          </button>
          {(studio || preview) && hasGraphics && (
            <button
              type="button"
              title="保存当前视角的渲染图 · PNG"
              aria-label="保存渲染图"
              disabled={capturing || !model.parts.length}
              onClick={saveRender}
            >
              <Camera />
            </button>
          )}
        </div>
      )}
      {!model.parts.length && !graph && !panel && (
        <div className="pc-empty">
          {readOnly ? (
            '此快照尚无素体'
          ) : (
            <button onClick={() => toggle('add')}>
              <Plus />
              添加第一个素体
            </button>
          )}
        </div>
      )}
      {!workbench && status}
    </div>
  );
  const drawer = panel && (
    <aside
      className={
        'pc-drawer' +
        (panel === 'film' ? ' pc-wide' : panel === 'study' ? ' pc-study' : '')
      }
    >
      <div className="pc-drawer-head">
        <strong>
          {workbench && panel === 'study' && (
            <SlidersHorizontal size={15} aria-hidden="true" />
          )}
          {panel === 'study' && workbench
            ? chatPreview
              ? '组件式修改器 · 方案预览'
              : '组件式修改器'
            : panel === 'study' && project.build
              ? '建模面板'
              : titles[panel]}
        </strong>
        <button
          aria-label="收起面板"
          title="收起面板"
          onClick={() => (workbench ? hideDock(true) : setPanel(null))}
        >
          <X />
        </button>
      </div>
      <div className="pc-drawer-content" data-canvas-scroll>
        {panel === 'study' && (
          <CreationPanel
            onRedesign={
              onGenerate && !readOnly && !preview?.draft && !chatPreview
                ? () => {
                    setPlaying(false);
                    setRedesign(true);
                  }
                : undefined
            }
            project={project}
            snapshot={snapshot}
            playing={playing}
            disabled={saving}
            onPick={pickCreationStep}
            onPlay={replayCreation}
            onStop={() => setPlaying(false)}
          >
            <DesignAnalysis
              key={snapshot.id + (chatPreview ? ':proposal' : '')}
              build={project.build}
              resumeParameters={
                !!workbench ||
                snapshot.title === '组合参数联动' ||
                snapshot.title === '主参数联动'
              }
              model={chatPreview ?? model}
              selected={selected}
              groupId={group?.id}
              onSelect={select}
              onPreview={setStudy}
              apply={apply}
              disabled={readOnly || saving || !!chatPreview}
            />
          </CreationPanel>
        )}
        {panel === 'parts' && (
          <PrimitiveTree
            parts={model.parts}
            selectedIds={selected}
            onSelect={viewSelect}
          />
        )}
        {panel === 'inspect' && (
          <fieldset disabled={readOnly || saving}>
            <PrimitiveInspector
              key={snapshot.id + JSON.stringify(selected)}
              model={model}
              ids={selected}
              apply={apply}
              onAdd={() => toggle('add')}
              report={report}
            />
          </fieldset>
        )}
        {panel === 'groups' && (
          <fieldset disabled={saving}>
            <PrimitiveGroups
              model={model}
              selectedIds={selected}
              activeGroupId={group?.id}
              readOnly={readOnly}
              onSelect={select}
              apply={apply}
              report={report}
            />
          </fieldset>
        )}
        {panel === 'reference' && (
          <>
            {linkedImages.length > 0 && (
              <div className="pc-linked">
                <strong>
                  <Link2 />
                  画布连入的图片
                </strong>
                {linkedImages.map((img) => (
                  <button
                    key={img.id}
                    title={img.name}
                    disabled={readOnly || saving}
                    onClick={() => void readImage(img)}
                  >
                    <ImageIcon />
                    {img.name}
                  </button>
                ))}
              </div>
            )}
            <fieldset disabled={readOnly || saving}>
              <PrimitiveReferencePanel
                model={model}
                ids={selected}
                source={draftRef || doc.references?.[snapshot.id] || null}
                busy={reading || saving || readOnly}
                onFile={readImage}
                onApply={apply}
              />
            </fieldset>
          </>
        )}
        {panel === 'add' && (
          <fieldset disabled={readOnly || saving}>
            <AddPart
              key={snapshot.id}
              model={model}
              anchor={anchor}
              apply={apply}
              done={() => setPanel('inspect')}
            />
          </fieldset>
        )}
        {panel === 'rename' && (
          <form
            className="pc-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const name = textField(new FormData(e.currentTarget), 'name');
              if (
                name &&
                (name === model.name ||
                  (await apply(
                    { ...model, name },
                    '重命名模型',
                    '将「' + model.name + '」更名为「' + name + '」。',
                  )))
              )
                setPanel(null);
            }}
          >
            <label>
              模型名称
              <input
                maxLength={100}
                name="name"
                required
                defaultValue={model.name}
                disabled={readOnly || saving}
              />
            </label>
            <button className="pc-apply" disabled={readOnly || saving}>
              <Check />
              保存名称
            </button>
          </form>
        )}
        {panel === 'more' && (
          <div className="pc-menu">
            <button onClick={() => downloadProject(doc, model.name)}>
              <GitBranch />
              导出可编辑工程 · JSON
            </button>
            <button
              disabled={!model.parts.length}
              onClick={async () => {
                try {
                  const { exportPrimitiveGlb } =
                    await import('@/lib/primitive-export');
                  await exportPrimitiveGlb(model);
                } catch (e) {
                  if (mounted.current) report(reason(e));
                }
              }}
            >
              <ArrowDownToLine />
              导出当前模型 · GLB
            </button>
            {sourceCase && (
              <button onClick={() => toggle('film')}>
                <Film />
                播放原案例影片
              </button>
            )}
          </div>
        )}
        {panel === 'film' && sourceCase && (
          <div className="pc-film">
            <video
              controls
              autoPlay
              playsInline
              src={sourceCase.video}
              poster={sourceCase.cover}
              aria-label={sourceCase.name + '制作过程'}
              onError={() => report('案例影片读取失败。')}
            >
              <track
                kind="captions"
                srcLang="zh-CN"
                label="中文步骤说明"
                src={sourceCase.captions}
              />
            </video>
            <a href={sourceCase.video} download={sourceCase.id + '.mp4'}>
              <ArrowDownToLine />
              保存 MP4
            </a>
          </div>
        )}
      </div>
    </aside>
  );
  return (
    <div
      ref={host}
      className={'pc-editor' + (workbench ? ' pw-editor' : '')}
      data-dock={workbench ? (dockHidden ? 'hidden' : 'open') : undefined}
      data-primitive-card-editor=""
      data-model-orbit=""
      aria-label="模型卡素体编辑器"
    >
      {redesign && onGenerate && (
        <PatternStudio
          current={model}
          record={project.build}
          initial="给我同类方案"
          startCurrent
          ai={ai}
          onClose={() => setRedesign(false)}
          onAccept={onGenerate}
        />
      )}
      {planning && onGenerate && (
        <PrimitiveGenerator
          sources={[]}
          ai={ai}
          initialReferences={linkedImages.map(({ id, name, url }) => ({
            id,
            name,
            imageUrl: url,
            kind: 'image',
            intent: 'all',
          }))}
          language="zh"
          current={{
            model: preview?.model ?? model,
            selected,
            version: version(index) + (preview?.draft ? ' · 参数预览' : ''),
          }}
          onAccept={onGenerate}
          onClose={() => setPlanning(false)}
        />
      )}
      <div className="pc-head">
        {workbench && (
          <button
            type="button"
            className="pw-dock-toggle"
            aria-label={dockHidden ? '展开资产与修改器' : '收起资产与修改器'}
            title={dockHidden ? '展开资产与修改器' : '收起资产与修改器'}
            aria-expanded={!dockHidden}
            onClick={() => hideDock(!dockHidden)}
          >
            <PanelLeft />
          </button>
        )}
        <button
          type="button"
          className="pc-name"
          disabled={readOnly || saving}
          title={'重命名模型 · ' + model.name}
          aria-label="重命名模型"
          onClick={() => toggle('rename')}
        >
          <Box />
          <b>{model.name}</b>
          <Pencil />
        </button>
        <span className="pc-top-version">{version(index)}</span>
        <div className="pc-actions">
          {onGenerate && (
            <button
              type="button"
              title="建模向导 · 生成独立工程"
              aria-label="建模向导"
              className="pc-plan-action"
              disabled={saving || readOnly}
              onClick={() => {
                setPlaying(false);
                setPlanning(true);
              }}
            >
              <GitBranch />
              {standalone && <span>向导</span>}
            </button>
          )}
          <button
            type="button"
            aria-label="添加素体"
            title="添加素体"
            disabled={readOnly || saving}
            aria-pressed={panel === 'add'}
            onClick={() => toggle('add')}
          >
            <Plus />
            <span>添加</span>
          </button>
          <button
            type="button"
            aria-label="模型构成"
            title="模型构成"
            aria-pressed={panel === 'parts'}
            onClick={() => toggle('parts')}
          >
            <FolderTree />
            {standalone && <span>构成</span>}
          </button>
          <button
            type="button"
            aria-label="部件组"
            title="部件组"
            aria-pressed={panel === 'groups'}
            onClick={() => toggle('groups')}
          >
            <Group />
            {standalone && <span>群组</span>}
          </button>
          <button
            type="button"
            aria-label="部件属性"
            title="部件属性"
            aria-pressed={panel === 'inspect'}
            onClick={() => toggle('inspect')}
          >
            <SlidersHorizontal />
            {standalone && <span>属性</span>}
          </button>
          <button
            type="button"
            aria-label="参考融合"
            title="参考融合"
            aria-pressed={panel === 'reference'}
            onClick={() => toggle('reference')}
          >
            <ImageIcon />
            {standalone && <span>参考融合</span>}
          </button>
          <button
            type="button"
            aria-label="设计分析"
            title="设计分析 · 标注、参数与流程"
            aria-pressed={panel === 'study'}
            className="pc-analysis-action"
            onClick={() => toggle('study')}
          >
            <Ruler />
            <span>
              {workbench ? '修改器' : project.build ? '面板' : '分析'}
            </span>
          </button>
          <button
            type="button"
            aria-label="模型文件与影片"
            title="模型文件与影片"
            aria-pressed={panel === 'more'}
            onClick={() => toggle('more')}
          >
            {workbench ? <ArrowDownToLine /> : <MoreHorizontal />}
            {standalone && <span>导出</span>}
          </button>
          {workbench?.actions}
          {onClose && (
            <button
              type="button"
              aria-label="收起素体编辑器"
              title="收起素体编辑器"
              onClick={onClose}
            >
              <X />
            </button>
          )}
        </div>
      </div>
      <div className="pc-work">
        {workbench && !graph ? (
          <PrimitiveViews
            sessionId={workbench.sessionId}
            language={workbench.language}
            parts={shownModel.parts}
            selected={selected}
            study={overlay}
            onSelect={viewSelect}
            frameParts={playing ? lineage.at(-1)?.model.parts : undefined}
          >
            {view}
          </PrimitiveViews>
        ) : (
          view
        )}
        {workbench ? (
          <div className="pw-dock" id="studio-dock">
            {workbench.assets}
            {drawer ?? null}
            {!panel && (
              <button
                className="pw-open-modifiers"
                type="button"
                onClick={() => toggle('study')}
              >
                <SlidersHorizontal />
                组件式修改器
              </button>
            )}
          </div>
        ) : (
          drawer
        )}
      </div>
      {workbench && !dockHidden && (
        <StudioDivider pane="dock" language={workbench.language} />
      )}
      {error && (
        <div className="pc-error" role="alert">
          {error}
          <button
            type="button"
            aria-label="关闭错误"
            onClick={() => report('')}
          >
            <X />
          </button>
        </div>
      )}
      <div className="pc-history" id={workbench ? 'studio-history' : undefined}>
        <div className="pc-history-head">
          <button
            title="演进快照"
            aria-expanded={history}
            onClick={() => setHistory(!history)}
          >
            <History />
            {workbench && <b className="pw-history-label">演进快照</b>}
            {version(index)}
            <span>{snapshot.title}</span>
            {history ? <ChevronDown /> : <ChevronRight />}
          </button>
          {workbench && status}
          <div>
            <button
              aria-label="上一个快照"
              disabled={!index || saving}
              onClick={() => selectStep(lineage[index - 1])}
            >
              <ArrowLeft />
            </button>
            <button
              title={playing ? '暂停回放' : '播放建模过程'}
              aria-label={playing ? '暂停回放' : '播放建模过程'}
              disabled={lineage.length < 2 || saving}
              onClick={play}
            >
              {playing ? <Pause /> : <Play />}
            </button>
            <button
              aria-label="下一个快照"
              disabled={index >= lineage.length - 1 || saving}
              onClick={() => selectStep(lineage[index + 1])}
            >
              <ArrowRight />
            </button>
          </div>
        </div>
        {history && (
          <div className="pc-history-detail" data-canvas-scroll>
            {(historyFilter || selected.length > 0) && (
              <div className="pc-history-filter">
                {historyFilter ? (
                  <>
                    <span>
                      {historyFilter.name} · {historyChanges?.size || 0}{' '}
                      个相关快照
                    </span>
                    <button onClick={() => setHistoryFilter(null)}>
                      显示全部快照
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() =>
                      setHistoryFilter(
                        group
                          ? { kind: 'group', id: group.id, name: group.name }
                          : {
                              kind: 'parts',
                              ids: [...selected],
                              name:
                                selected.length === 1
                                  ? anchor!.name
                                  : selected.length + ' 个部件',
                            },
                      )
                    }
                  >
                    <History />
                    {group
                      ? '只看此群组的变化'
                      : selected.length === 1
                        ? '只看此部件的变化'
                        : '只看所选部件的变化'}
                  </button>
                )}
              </div>
            )}
            {leaves.length > 1 && (
              <label>
                <GitBranch />
                演进分支
                <select
                  aria-label="演进分支"
                  value={tipId}
                  onChange={(e) => {
                    const leaf = leaves.find((s) => s.id === e.target.value)!;
                    setTip(leaf.id);
                    selectStep(leaf);
                  }}
                >
                  {leaves.map((s, i) => (
                    <option key={s.id} value={s.id}>
                      {i + 1} · {s.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="pc-track">
              {lineage.map(
                (s, i) =>
                  (!historyChanges || historyChanges.has(s.id)) && (
                    <button
                      key={s.id}
                      ref={s.id === snapshot.id ? currentCard : undefined}
                      title={[
                        version(i) + ' · ' + s.title,
                        s.description,
                        ...(historyChanges?.get(s.id) || []),
                      ].join('\n')}
                      aria-current={s.id === snapshot.id ? 'step' : undefined}
                      disabled={saving}
                      onClick={() => selectStep(s)}
                    >
                      <span>
                        {s.model.parts.length ? (
                          <PrimitiveThumbnail parts={s.model.parts} />
                        ) : (
                          <Box />
                        )}
                      </span>
                      <em>{version(i)}</em>
                      <b>{s.title}</b>
                    </button>
                  ),
              )}
            </div>
            <p>
              {!workbench && (
                <b>
                  {version(index)} · {snapshot.title}{' '}
                </b>
              )}
              {snapshot.description}
            </p>
            {historyChanges &&
              (historyChanges.has(snapshot.id) ? (
                <ul className="pc-history-notes">
                  {historyChanges.get(snapshot.id)!.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>
              ) : (
                <p className="pc-history-notes">当前快照未改变该目标。</p>
              ))}
          </div>
        )}
      </div>
      {workbench && history && (
        <StudioDivider pane="history" language={workbench.language} />
      )}
    </div>
  );
}
