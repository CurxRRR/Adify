import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BookOpen,
  Check,
  Download,
  Moon,
  Plus,
  Sun,
  FolderOpen,
  ChevronDown,
  ChevronRight,
  MessageSquareText,
  Workflow,
  Cuboid,
  CircleHelp,
  HardDrive,
} from 'lucide-react';
import '@/app/globals.css';
import { WorkflowCanvas } from '@/components/workflow-canvas';
import type { PrimitiveChatContext } from '@/lib/primitive-canvas-context';
import { ModelChat } from './model-chat';
import { PatternStudio } from '@/components/pattern-studio';
import { usesCurrentModel } from '@/lib/pattern-design';
import { StudioDivider } from '@/components/studio-divider';
import { PrimitiveCardEditor } from '@/components/primitive-card-editor';
import { PrimitiveAssetLibrary } from '@/components/primitive-asset-library';
import { PrimitiveGenerator } from '@/components/primitive-generator';
import { StudioDialog } from '@/components/primitive-dialogs';
import {
  primitiveCases,
  pumpCase,
  radialCase,
  type PrimitiveCase,
} from '@/lib/primitive-cases';
import {
  attachCanvasDocument,
  loadCanvasDocument,
  parseDocument,
  recentCaseKey,
  saveDocument,
  type StudioDocument,
} from '@/lib/primitive-library';
import './workbench.css';
import '@/components/studio-surfaces.css';

const radialDemo = document.body.dataset.starter === 'r9';
const patternLab = document.body.dataset.starter === 'patterns';
// Only the separate offline test report supplies this data. No extra
// fixtures or downloaded projects are bundled into the two-case catalogue.
type Trial = {
  id: string;
  category: string;
  title: string;
  check: string;
  knob: string;
  base: number;
  target: number;
  doc: unknown;
};
const trials: Trial[] =
  document.body.dataset.starter === 'lab'
    ? JSON.parse(document.getElementById('flow-trials')!.textContent!)
    : [];
const starter = radialDemo ? radialCase : pumpCase;
const slot = patternLab
  ? 'adify.pattern-lab.v1'
  : trials.length
    ? 'adify.lab.v1'
    : radialDemo
      ? 'adify.example.radial.v1'
      : 'adify.web.current.v1';

const noLinks: [] = [];
type OpenProject = { doc: StudioDocument; saved: boolean };
function copy(doc: StudioDocument): StudioDocument {
  return { ...doc, project: { ...doc.project, id: crypto.randomUUID() } };
}

function CaseShelf({
  doc,
  onPick,
  onLibrary,
  busy,
}: {
  doc: StudioDocument;
  onPick: (c: PrimitiveCase) => void;
  onLibrary: () => void;
  busy: boolean;
}) {
  const [open, toggle] = useState(true);
  return (
    <aside className="asset-manager aw-cases" aria-label="资产管理器">
      <header className="asset-manager-heading">
        <FolderOpen size={15} />
        <h2>资产管理器</h2>
        <span className="asset-count">
          {String(primitiveCases.length).padStart(2, '0')}
        </span>
        <button
          type="button"
          onClick={() => toggle(!open)}
          aria-expanded={open}
          aria-label={open ? '折叠案例' : '展开案例'}
        >
          {open ? <ChevronDown /> : <ChevronRight />}
        </button>
      </header>
      {open && (
        <div className="aw-case-list">
          {primitiveCases.map((c) => (
            <button
              type="button"
              key={c.id}
              aria-pressed={
                doc.caseId === c.id || doc.project.id === c.project.id
              }
              disabled={busy}
              title={'继续编辑 ' + c.name}
              onClick={() => onPick(c)}
            >
              <span style={{ backgroundImage: 'url("' + c.cover + '")' }} />
              <b>{c.id === 'pump' ? 'M4 · 工业离心泵' : 'R9 · 星形发动机'}</b>
              <small>{c.project.snapshots.length - 1} 步</small>
            </button>
          ))}
          <button type="button" className="aw-all-docs" onClick={onLibrary}>
            <FolderOpen />
            我的工程与导入
            <ChevronRight />
          </button>
        </div>
      )}
    </aside>
  );
}

function BrowserWorkbench() {
  const [pattern, setPattern] = useState<string | null>(() =>
    patternLab || window.location.hash === '#patterns' ? '' : null,
  );
  const [active, setActive] = useState<OpenProject | null>(null);
  const [dialog, setDialog] = useState<'library' | 'new' | 'help' | null>(null);
  const [light, setLight] = useState(false);
  const [error, setError] = useState('');
  const [context, setContext] = useState<PrimitiveChatContext | null>(null);
  const [trial, setTrial] = useState(trials[0]);
  const [canvas, setCanvas] = useState(!!trials.length);
  const [focus, setFocus] = useState(false);
  const [chatOpen, setChatOpen] = useState(
    () => !trials.length && window.innerWidth >= 930,
  );
  const [step, setStep] = useState<{ id: string; project: string }>();
  const track = useCallback((c: PrimitiveChatContext | null) => {
    setContext(c);
    if (c)
      setStep((old) =>
        old?.id === c.snapshotId && old.project === c.projectId
          ? old
          : { id: c.snapshotId, project: c.projectId },
      );
  }, []);
  const focused = useCallback(() => setFocus(false), []);
  const writing = useRef(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (trials.length) {
      const demo = copy(parseDocument(trials[0].doc));
      const timer = setTimeout(() => setActive({ doc: demo, saved: false }), 0);
      return () => clearTimeout(timer);
    }
    let live = true;
    const first = () => {
      const doc = copy({ project: starter.project, caseId: starter.id });
      // Until the first edit the example is read-only on disk, but its chat
      // should still survive a reload without creating duplicate projects.
      try {
        const id = localStorage.getItem(slot + '.starter');
        if (id) doc.project.id = id;
        else localStorage.setItem(slot + '.starter', doc.project.id);
      } catch {
        /* Memory-only preview is still available. */
      }
      setActive({ doc, saved: false });
    };
    loadCanvasDocument(slot)
      .then((doc) => {
        if (!live) return;
        if (doc) setActive({ doc, saved: true });
        else first();
      })
      .catch(() => {
        if (!live) return;
        setError(
          '无法读取浏览器存储，可预览和导出原模型。请允许网站存储后重试。',
        );
        first();
      });
    return () => {
      live = false;
    };
  }, []);

  async function store(
    doc: StudioDocument,
    operation: 'create' | 'resume' | 'edit' | 'derive' | 'switch',
  ) {
    if (writing.current || !active) throw new Error('请等上一项保存完成。');
    writing.current = true;
    setBusy(true);
    try {
      if (operation === 'switch' && doc.caseId) {
        const latest = await loadCanvasDocument(
          recentCaseKey(slot, doc.caseId),
        );
        if (latest) {
          doc = latest;
          operation = 'resume';
        }
      }
      if (operation === 'edit' && active.saved) {
        await saveDocument(doc, active.doc.project.snapshots.at(-1)!.id);
      } else {
        // The demo stays pristine. The first edit saves a private project, not a shared example.
        await attachCanvasDocument(
          slot,
          doc,
          operation !== 'resume',
          !active.saved && operation !== 'edit' ? active.doc : undefined,
          true,
        );
      }
      setActive({ doc, saved: true });
      if (operation !== 'edit') {
        setCanvas(false);
        setStep(undefined);
        setFocus(false);
      }
      setError('');
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  const doc = active?.doc;
  const id = doc?.project.id;
  const editing = context?.projectId === id ? context : null;
  const currentStep = step && step.project === id ? step.id : undefined;
  const toggleCanvas = () => {
    if (editing?.draft) {
      setError('修改器中还有未保存的参数，请先存快照或还原，再切换视图。');
      return;
    }
    setError('');
    setCanvas(!canvas);
    setFocus(!canvas);
  };
  const browse = () => setDialog('library');
  const switchCase = (item: PrimitiveCase) => {
    if (editing?.draft) {
      setError('请先保存或还原参数预览，再切换案例。');
      return;
    }
    if (doc?.caseId === item.id) return;
    void store(
      copy({ project: item.project, caseId: item.id }),
      'switch',
    ).catch((e) => setError(String(e)));
  };
  const canvasButton = (
    <button
      className="aw-switch"
      type="button"
      aria-label="切换创作画布"
      aria-pressed={canvas}
      title={canvas ? '返回视窗' : '创作画布'}
      onClick={toggleCanvas}
    >
      {canvas ? <Cuboid /> : <Workflow />}
      <span>{canvas ? '返回视窗' : '创作画布'}</span>
    </button>
  );
  return (
    <main
      className={'adify-web adify-desk theme-' + (light ? 'light' : 'dark')}
      data-conversation={chatOpen ? 'open' : 'closed'}
    >
      <header className="aw-bar adify-titlebar">
        <div className="aw-brand">
          <span aria-hidden="true" />
          Adify
        </div>
        {!!trials.length && (
          <select
            aria-label="专业测试场景"
            className="aw-trials"
            value={trial.id}
            disabled={busy}
            onChange={(e) => {
              const next = trials.find((t) => t.id === e.target.value)!;
              setActive({ doc: copy(parseDocument(next.doc)), saved: false });
              setTrial(next);
              setStep(undefined);
              setCanvas(true);
              setError('');
              setFocus(false);
            }}
          >
            {[...new Set(trials.map((t) => t.category))].map((category) => (
              <optgroup key={category} label={category}>
                {trials
                  .filter((t) => t.category === category)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.id}　{t.title}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        )}
        <button
          type="button"
          className="aw-pattern"
          title="模式设计 · 九类测试库"
          aria-label="模式设计与测试库"
          disabled={busy || !active || !!editing?.draft}
          onClick={() => setPattern('')}
        >
          <Workflow />
          <span>模式设计</span>
        </button>
        <button
          type="button"
          disabled={busy || !active}
          onClick={() => setDialog('new')}
        >
          <Plus />
          新建
        </button>
        <button type="button" disabled={busy || !active} onClick={browse}>
          <BookOpen />
          建模案例<span className="aw-secondary">与工程</span>
        </button>
        <div className="aw-space" />
        <output>
          {busy ? (
            '正在保存…'
          ) : active?.saved ? (
            <>
              <Check />
              已保存在此浏览器
            </>
          ) : (
            <>
              <HardDrive />
              本地工作台
            </>
          )}
        </output>
        <button
          aria-label="使用说明"
          title="使用说明"
          onClick={() => setDialog('help')}
        >
          <CircleHelp />
        </button>
        <button
          aria-label="切换主题"
          title="切换主题"
          onClick={() => setLight(!light)}
        >
          {light ? <Moon /> : <Sun />}
        </button>
        {!trials.length && !radialDemo && !patternLab && (
          <a
            href="./Adify-Windows-x64.exe"
            download
            className="aw-download"
            title="下载 Windows 版"
            aria-label="下载 Windows 版"
          >
            <Download />
            <span>Windows 版</span>
          </a>
        )}
        <button
          type="button"
          aria-label="切换建模对话"
          title="建模对话"
          aria-expanded={chatOpen}
          onClick={() => setChatOpen((v) => !v)}
        >
          <MessageSquareText />
          <span>对话</span>
        </button>
      </header>
      {error && (
        <div className="aw-error" role="alert">
          {error}
          <button onClick={() => setError('')}>关闭</button>
        </div>
      )}
      {doc && id ? (
        <div className="aw-shell">
          <section aria-label="素体工作台" className="aw-editor">
            {canvas ? (
              <>
                <div className="model-toolbar">
                  {trials.length ? (
                    <span className="aw-check" title={trial.check}>
                      {trial.knob}：{trial.base} → {trial.target}　{trial.check}
                    </span>
                  ) : (
                    <span className="aw-canvas-name">
                      <Workflow /> 创作画布
                      <span>
                        {doc.project.snapshots.find((s) => s.id === currentStep)
                          ?.model.name ??
                          doc.project.snapshots.at(-1)?.model.name}
                      </span>
                    </span>
                  )}
                  {canvasButton}
                </div>
                <WorkflowCanvas
                  key={id}
                  initialStepId={currentStep}
                  primitives={{ doc, update: (next) => store(next, 'edit') }}
                  primitiveKey={slot}
                  primitiveSources={noLinks}
                  focusPrimitive={focus}
                  onPrimitiveFocused={focused}
                  onPrimitiveContext={track}
                  onOpenPrimitiveCopy={(next) => store(copy(next), 'derive')}
                  onPrimitiveLibrary={browse}
                  spatialDiagram={null}
                  sessionId={'web-' + id}
                  language="zh"
                  messages={[]}
                  target="Adify"
                  status="idle"
                  trace=""
                  onExpand={toggleCanvas}
                >
                  {null}
                </WorkflowCanvas>
              </>
            ) : (
              <PrimitiveCardEditor
                standalone
                workbench={{
                  sessionId: 'web-' + id,
                  language: 'zh',
                  actions: canvasButton,
                  assets: (
                    <CaseShelf
                      doc={doc}
                      busy={busy}
                      onLibrary={browse}
                      onPick={switchCase}
                    />
                  ),
                }}
                initialStepId={currentStep}
                initialAnalysis={
                  radialDemo || window.location.hash === '#analysis'
                }
                document={doc}
                onGenerate={(project) => store({ project }, 'derive')}
                linkedImages={noLinks}
                readOnly={false}
                onContext={track}
                onDocumentChange={(next) => store(next, 'edit')}
              />
            )}
          </section>
          <div id="studio-chat" className="aw-chat">
            <ModelChat
              key={id}
              projectId={id}
              context={editing}
              busy={busy}
              onGuide={() => setDialog('new')}
              onPattern={setPattern}
              onCollapse={() => setChatOpen(false)}
              onFocus={() => setFocus(true)}
            />
          </div>
          {chatOpen && <StudioDivider pane="chat" />}
        </div>
      ) : (
        <output>正在打开工程…</output>
      )}
      {pattern !== null && active && (
        <PatternStudio
          initial={pattern}
          current={editing?.model}
          record={editing?.build}
          startCurrent={usesCurrentModel(pattern)}
          onClose={() => setPattern(null)}
          onAccept={(project) => store({ project }, 'derive')}
        />
      )}
      {dialog === 'library' && (
        <PrimitiveAssetLibrary
          onClose={() => setDialog(null)}
          onOpen={(doc, duplicate) =>
            duplicate ? store(copy(doc), 'create') : store(doc, 'resume')
          }
        />
      )}
      {dialog === 'new' && (
        <PrimitiveGenerator
          sources={[]}
          language="zh"
          onClose={() => setDialog(null)}
          onAccept={(project) => store({ project }, 'create')}
        />
      )}
      {dialog === 'help' && (
        <StudioDialog title="使用说明" onClose={() => setDialog(null)}>
          <div className="aw-guide">
            <p>
              <b>模式设计</b>
              输入“设计一个五层书架，宽 1200
              毫米”，比较三种方案。再输入“先安装背板，再安装侧板，层数改为七层”，核对步骤和参数，再确认生成。测试库可按九个大类选择示例。
            </p>
            <p>
              <b>完整工作台</b>
              左侧选择案例，中央旋转、框选或切换视角，右侧对话可输入“参数列表”。修改会先预览，确认后才存入快照。
            </p>
            <p>
              <b>调整工作区</b>
              拖动修改器、对话区、快照区或节点属性的分隔线调整大小。双击恢复默认。用
              Tab 选中分隔线后，方向键微调，Enter
              复位。窄屏下侧栏会覆盖视窗，收起即可回到模型。
            </p>
            <p>
              <b>建模向导</b>
              用「新建」从素体或案例开始，或在当前模型上点「向导」。选择用途、范围和细化深度，确认后会新建独立工程。打开「修改器」调节参数、播放创建过程或查看生成记录。
            </p>
            <p>
              <b>查看装配</b>拖动旋转，滚轮或双指缩放。按 F
              适配视图。点击底部播放键回看建模过程。
            </p>
            <p>
              <b>编辑部件</b>
              点选或框选模型，用「属性」修改尺寸和连接方式，或选择「群组」整体移动。可粘贴图片提取参考色。
            </p>
            <p>
              <b>保留版本</b>
              每次应用都保存一个快照。回到旧快照继续编辑会创建分支。数据仅存此浏览器，清除站点数据前请导出工程。
            </p>
            <p>
              <b>桌面版</b>用「建模案例与工程」导入导出的 JSON。AI 建模需在
              Windows 版配置自己的接口；网页编辑不上传模型和图片。
            </p>
          </div>
        </StudioDialog>
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserWorkbench />
  </StrictMode>,
);
