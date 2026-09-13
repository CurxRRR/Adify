'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AppWindow,
  Archive,
  Atom,
  Bot,
  Boxes,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleDot,
  Columns3,
  Download,
  FolderKanban,
  GitCompareArrows,
  Grid2X2,
  Import,
  Layers3,
  LoaderCircle,
  Minus,
  Network,
  PanelLeftClose,
  PanelRightClose,
  Redo2,
  Rotate3D,
  Save,
  Search,
  Send,
  Settings,
  Shapes,
  Sparkles,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Slider } from '@/components/ui/slider';
import { projectObjects, domainColors } from './data';
import { ModeCanvas } from './ModeCanvas';
import type { DomainTag, GeometryDepth, LayoutMode, TaskKind, WorkStage, WorkbenchState } from './types';

const initialState: WorkbenchState = {
  layout: 'volume',
  stage: 'design',
  depth: 'structure',
  domains: ['建筑', '生物'],
  selectedObjectId: 'branch-east',
  leftPanelOpen: true,
  rightPanelOpen: true,
  stagePanelOpen: true,
  showGrid: true,
  showAxes: true,
  complexity: 68,
  displayQuality: 'standard',
  saved: true,
};

const layouts: Array<{ id: LayoutMode; label: string; detail: string; icon: typeof Network }> = [
  { id: 'point', label: '点布局', detail: '关系与约束', icon: Network },
  { id: 'surface', label: '面布局', detail: '区域与边界', icon: Grid2X2 },
  { id: 'volume', label: '体布局', detail: '实体与空间', icon: Boxes },
];

const stages: Array<{ id: WorkStage; label: string; detail: string; icon: typeof Search }> = [
  { id: 'research', label: '研究', detail: '关系与约束已整理', icon: Search },
  { id: 'design', label: '设计', detail: '候选体块调整中', icon: Shapes },
  { id: 'refine', label: '几何深化', detail: '等待结构确认', icon: Rotate3D },
];

const depths: Array<{ id: GeometryDepth; label: string; hint: string }> = [
  { id: 'concept', label: '概念级', hint: '轮廓与体块' },
  { id: 'structure', label: '结构级', hint: '部件与连接' },
  { id: 'detail', label: '细节级', hint: '曲面与节点' },
];

const taskCopy: Record<TaskKind, { label: string; steps: string[] }> = {
  analyze: { label: '分析结构', steps: ['读取对象关系', '整理约束', '检查结构连续性'] },
  layout: { label: '生成布局', steps: ['整理约束', '生成候选', '检查几何'] },
  compare: { label: '比较方案', steps: ['对齐方案参数', '计算形态差异', '汇总比较结果'] },
  refine: { label: '深化几何', steps: ['识别连接节点', '生成局部曲面', '检查几何'] },
};

type TaskModel = { status: 'idle' | 'running' | 'preview'; kind: TaskKind; step: number };

export function Workbench() {
  const [state, setState] = useState(initialState);
  const [prompt, setPrompt] = useState('');
  const [task, setTask] = useState<TaskModel>({ status: 'idle', kind: 'layout', step: 0 });
  const [resultOpen, setResultOpen] = useState(false);
  const [lastComplexity, setLastComplexity] = useState<number | null>(null);
  const [bridgeCount, setBridgeCount] = useState<number | null>(null);

  const selected = useMemo(
    () => projectObjects.find((object) => object.id === state.selectedObjectId) ?? projectObjects[0],
    [state.selectedObjectId],
  );

  const patchState = (patch: Partial<WorkbenchState>, dirty = true) => {
    setState((current) => ({ ...current, ...patch, saved: dirty ? false : patch.saved ?? current.saved }));
  };

  useEffect(() => {
    window.modelingDesktop?.getStatus().then((result) => {
      setBridgeCount(result.apps.filter((app) => app.state === 'connected').length);
    }).catch(() => setBridgeCount(0));
  }, []);

  useEffect(() => {
    if (task.status !== 'running') return;
    const timer = window.setTimeout(() => {
      if (task.step < taskCopy[task.kind].steps.length - 1) {
        setTask((current) => ({ ...current, step: current.step + 1 }));
      } else {
        setTask((current) => ({ ...current, status: 'preview' }));
        setResultOpen(true);
      }
    }, 950);
    return () => window.clearTimeout(timer);
  }, [task]);

  const startTask = (kind: TaskKind) => {
    setTask({ status: 'running', kind, step: 0 });
    setResultOpen(false);
  };

  const cancelTask = () => setTask((current) => ({ ...current, status: 'idle', step: 0 }));

  const applyPreview = async () => {
    setLastComplexity(state.complexity);
    patchState({ complexity: Math.min(100, state.complexity + 12) });
    setTask((current) => ({ ...current, status: 'idle', step: 0 }));
    setResultOpen(false);
    if (prompt.trim() && window.modelingDesktop) {
      await window.modelingDesktop.createJob({ prompt: prompt.trim(), targets: ['blender', 'rhino'], safeMode: true }).catch(() => undefined);
    }
  };

  const undo = () => {
    if (lastComplexity === null) return;
    setState((current) => ({ ...current, complexity: lastComplexity, saved: false }));
    setLastComplexity(null);
  };

  const toggleDomain = (domain: DomainTag) => {
    const next = state.domains.includes(domain)
      ? state.domains.filter((item) => item !== domain)
      : [...state.domains, domain];
    if (next.length) patchState({ domains: next });
  };

  return (
    <main className="flex h-screen min-h-[680px] flex-col overflow-hidden bg-[#e8eeee] text-slate-800">
      <TopBar
        state={state}
        canUndo={lastComplexity !== null}
        bridgeCount={bridgeCount}
        onSave={() => patchState({ saved: true }, false)}
        onUndo={undo}
      />

      <div className="flex min-h-0 flex-1 gap-2 p-2 pt-0">
        <NavigationRail />

        {state.leftPanelOpen ? (
          <ProjectPanel
            selectedObjectId={state.selectedObjectId}
            onSelect={(selectedObjectId) => patchState({ selectedObjectId }, false)}
            onClose={() => patchState({ leftPanelOpen: false }, false)}
          />
        ) : (
          <PanelReveal side="left" onClick={() => patchState({ leftPanelOpen: true }, false)} />
        )}

        <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-[0_1px_0_rgba(15,23,42,0.04)]">
          <CanvasHeader
            layout={state.layout}
            stage={state.stage}
            depth={state.depth}
            domains={state.domains}
            selectedName={selected.name}
            taskStatus={task.status}
            onLayout={(layout) => patchState({ layout })}
            onToggleDomain={toggleDomain}
          />
          <ModeCanvas
            layout={state.layout}
            selectedObjectId={state.selectedObjectId}
            onSelect={(selectedObjectId) => patchState({ selectedObjectId }, false)}
            showGrid={state.showGrid}
            showAxes={state.showAxes}
            onToggleGrid={() => patchState({ showGrid: !state.showGrid }, false)}
            onToggleAxes={() => patchState({ showAxes: !state.showAxes }, false)}
            complexity={state.complexity}
            depth={state.depth}
            displayQuality={state.displayQuality}
            previewActive={task.status === 'running' || task.status === 'preview'}
          />
        </section>

        {state.rightPanelOpen ? (
          <PropertyPanel
            state={state}
            selected={selected}
            onClose={() => patchState({ rightPanelOpen: false }, false)}
            onDepth={(depth) => patchState({ depth })}
            onComplexity={(complexity) => patchState({ complexity })}
            onQuality={(displayQuality) => patchState({ displayQuality }, false)}
          />
        ) : (
          <PanelReveal side="right" onClick={() => patchState({ rightPanelOpen: true }, false)} />
        )}
      </div>

      <div className="px-2 pb-2 pl-[72px]">
        <StagePanel
          open={state.stagePanelOpen}
          stage={state.stage}
          onToggle={() => patchState({ stagePanelOpen: !state.stagePanelOpen }, false)}
          onStage={(stage) => patchState({ stage })}
        />
        <AiBar
          prompt={prompt}
          task={task}
          onPrompt={setPrompt}
          onStart={startTask}
          onCancel={cancelTask}
          onOpenResult={() => setResultOpen(true)}
        />
      </div>

      <Sheet open={resultOpen} onOpenChange={setResultOpen}>
        <SheetContent className="w-[420px] border-slate-200 bg-white sm:max-w-[420px]">
          <SheetHeader className="border-b border-slate-200 p-6">
            <div className="mb-3 flex size-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><Sparkles className="size-5" /></div>
            <SheetTitle className="text-lg text-slate-900">{taskCopy[task.kind].label} · 方案预览</SheetTitle>
            <SheetDescription>演示结果尚未写入项目。检查差异后再应用，原模型会保留为可撤销状态。</SheetDescription>
          </SheetHeader>
          <div className="flex-1 space-y-5 overflow-y-auto px-6">
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-blue-900">候选 B · 分支密度优化</span>
                <Badge className="bg-white text-blue-700">演示</Badge>
              </div>
              <p className="mt-2 text-sm leading-6 text-blue-800">在东向与北向分支之间补充一组次级支撑，同时保持中心节点和场地边界不变。</p>
            </div>
            <ComparisonRow label="次级分支" before="12" after="15" />
            <ComparisonRow label="几何复杂度" before={`${state.complexity}`} after={`${Math.min(100, state.complexity + 12)}`} />
            <ComparisonRow label="影响对象" before="东向主分支" after="东向、北向主分支" />
            <div className="rounded-xl border border-slate-200 p-4">
              <p className="text-sm font-medium text-slate-800">检查结果</p>
              <ul className="mt-3 space-y-2 text-sm text-slate-600">
                <li className="flex gap-2"><Check className="mt-0.5 size-4 text-emerald-600" />主分支连续，无孤立节点</li>
                <li className="flex gap-2"><Check className="mt-0.5 size-4 text-emerald-600" />未超出当前空间边界</li>
                <li className="flex gap-2"><CircleDot className="mt-0.5 size-4 text-amber-600" />结构计算为示例，需接入分析器复核</li>
              </ul>
            </div>
          </div>
          <SheetFooter className="border-t border-slate-200 p-4">
            <div className="flex gap-2">
              <Button variant="outline" className="h-9 flex-1" onClick={() => { setResultOpen(false); cancelTask(); }}>放弃预览</Button>
              <Button className="h-9 flex-1 bg-blue-600 text-white hover:bg-blue-700" onClick={applyPreview}>应用方案</Button>
            </div>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </main>
  );
}

function TopBar({ state, canUndo, bridgeCount, onSave, onUndo }: { state: WorkbenchState; canUndo: boolean; bridgeCount: number | null; onSave: () => void; onUndo: () => void }) {
  const desktop = typeof window !== 'undefined' && Boolean(window.modelingDesktop);
  return (
    <header className="app-drag flex h-14 shrink-0 items-center border-b border-slate-300 bg-[#f8fafa] px-3 shadow-[inset_0_2px_0_#294f56]">
      <div className="app-no-drag flex items-center gap-3">
        <div className="flex size-8 items-center justify-center rounded-lg bg-[#17383f] text-white"><Atom className="size-5 text-[#f08a62]" /></div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-sm font-semibold tracking-wide text-slate-900">仿生分支结构研究</h1>
            <span className={`text-xs ${state.saved ? 'text-slate-500' : 'text-amber-700'}`}>{state.saved ? '已保存' : '有未保存更改'}</span>
          </div>
          <div className="flex gap-1.5"><DomainPill label="建筑" small /><DomainPill label="生物" small /></div>
        </div>
      </div>
      <div className="app-no-drag ml-5 flex items-center gap-1">
        <Button variant="ghost" size="icon" title="保存项目" onClick={onSave}><Save /></Button>
        <Button variant="ghost" size="icon" title="撤销上次应用" disabled={!canUndo} onClick={onUndo}><Undo2 /></Button>
        <Button variant="ghost" size="icon" title="重做：原型暂未实现" disabled><Redo2 /></Button>
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <Button variant="ghost" size="sm" title="导入模型：等待接入格式转换器" disabled><Import />导入</Button>
        <Button variant="ghost" size="sm" title="导出模型：等待接入格式转换器" disabled><Download />导出</Button>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <div className="app-no-drag hidden items-center gap-2 rounded-full border border-slate-200 px-3 py-1.5 text-xs text-slate-600 lg:flex" title="Rhino、Blender、AutoCAD、SolidWorks 本机适配器状态">
          <span className={`size-2 rounded-full ${bridgeCount ? 'bg-emerald-500' : 'bg-slate-300'}`} />
          本机桥接 · {bridgeCount === null ? '检测中' : `${bridgeCount}/4`}
        </div>
        {desktop ? (
          <div className="app-no-drag flex items-center">
            <Button variant="ghost" size="icon" title="最小化" onClick={() => window.modelingDesktop?.minimizeWindow()}><Minus /></Button>
            <Button variant="ghost" size="icon" title="最大化或还原" onClick={() => window.modelingDesktop?.toggleMaximizeWindow()}><Square className="size-3.5" /></Button>
            <Button variant="ghost" size="icon" className="hover:bg-red-50 hover:text-red-700" title="关闭" onClick={() => window.modelingDesktop?.closeWindow()}><X /></Button>
          </div>
        ) : null}
      </div>
    </header>
  );
}

function NavigationRail() {
  const items = [
    { label: '工作台', icon: AppWindow, active: true },
    { label: '项目', icon: FolderKanban, disabled: true },
    { label: '资料', icon: Archive, disabled: true },
    { label: '设置', icon: Settings, disabled: true },
  ];
  return (
    <nav className="flex w-[62px] shrink-0 flex-col items-center rounded-xl border border-slate-300 bg-[#f8fafa] py-2" aria-label="主导航">
      {items.map((item) => (
        <button key={item.label} disabled={item.disabled} title={item.disabled ? `${item.label}：后续版本开放` : item.label} className={`mb-1 flex w-[52px] flex-col items-center gap-1 rounded-lg py-2 text-[12px] transition ${item.active ? 'bg-blue-50 text-blue-700' : 'text-slate-500 hover:bg-slate-50'} disabled:cursor-not-allowed disabled:opacity-45`}>
          <item.icon className={`size-4 ${item.active ? 'text-[#c95b3d]' : ''}`} />{item.label}
        </button>
      ))}
      <div className="mt-auto mb-1 flex size-8 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">IG</div>
    </nav>
  );
}

function ProjectPanel({ selectedObjectId, onSelect, onClose }: { selectedObjectId: string; onSelect: (id: string) => void; onClose: () => void }) {
  const children = projectObjects.filter((object) => object.parentId);
  return (
    <aside className="flex w-[244px] shrink-0 flex-col overflow-hidden rounded-xl border border-slate-300 bg-[#fbfcfc] max-xl:w-[220px]">
      <PanelTitle title="项目结构" icon={Layers3} onClose={onClose} side="left" />
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <SectionLabel label="对象树" />
        <ObjectButton objectId="assembly" label="仿生分支结构" icon={Boxes} depth={0} selected={selectedObjectId === 'assembly'} onSelect={onSelect} />
        {children.map((object) => <ObjectButton key={object.id} objectId={object.id} label={object.name} icon={object.id === 'core' ? CircleDot : GitCompareArrows} depth={1} selected={selectedObjectId === object.id} onSelect={onSelect} />)}

        <SectionLabel label="图层" className="mt-5" />
        <StaticRow icon={Building2} label="主体结构" suffix="6" />
        <StaticRow icon={Columns3} label="参考边界" suffix="2" />
        <StaticRow icon={Grid2X2} label="标注与尺寸" suffix="8" muted />

        <SectionLabel label="方案版本" className="mt-5" />
        <div className="mx-1 rounded-lg border border-blue-200 bg-blue-50 p-3">
          <div className="flex items-center justify-between text-sm font-medium text-blue-900"><span>方案 A</span><Badge className="bg-white text-blue-700">当前</Badge></div>
          <p className="mt-1 text-xs leading-5 text-blue-700">径向分支 · 结构级</p>
        </div>
        <button disabled title="方案比较：生成第二个候选后可用" className="mt-2 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 text-sm text-slate-400 disabled:cursor-not-allowed"><GitCompareArrows className="size-4" />比较方案</button>
      </div>
    </aside>
  );
}

function CanvasHeader({ layout, stage, depth, domains, selectedName, taskStatus, onLayout, onToggleDomain }: { layout: LayoutMode; stage: WorkStage; depth: GeometryDepth; domains: DomainTag[]; selectedName: string; taskStatus: TaskModel['status']; onLayout: (layout: LayoutMode) => void; onToggleDomain: (domain: DomainTag) => void }) {
  const layoutLabel = layouts.find((item) => item.id === layout)?.label;
  const stageLabel = stages.find((item) => item.id === stage)?.label;
  const depthLabel = depths.find((item) => item.id === depth)?.label;
  return (
    <div className="shrink-0 border-b border-slate-300 bg-white">
      <div className="flex h-[58px] items-center justify-between px-3">
        <div className="flex rounded-[10px] border border-slate-200 bg-slate-100 p-1" aria-label="图形布局">
          {layouts.map((item) => {
            const Icon = item.icon;
            return <button key={item.id} onClick={() => onLayout(item.id)} title={item.detail} className={`flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium transition ${layout === item.id ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-white hover:text-slate-900'}`}><Icon className={`size-4 ${layout === item.id ? 'text-[#ef8a62]' : ''}`} />{item.label}</button>;
          })}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="mr-1 hidden font-mono text-xs tracking-wide text-slate-500 2xl:inline">DOMAIN FILTER</span>
          {(['建筑', '机械', '生物'] as DomainTag[]).map((domain) => <DomainPill key={domain} label={domain} active={domains.includes(domain)} onClick={() => onToggleDomain(domain)} />)}
        </div>
      </div>
      <div className="flex h-7 items-center border-t border-slate-100 bg-[#f5f8f8] px-4 font-mono text-[12px] text-slate-500">
        <span className="mr-5 text-[#8d3f2b]">PROJECT / BIOMIMETIC-01</span>
        <span className="mr-5">MODE {layoutLabel}</span>
        <span className="mr-5">STAGE {stageLabel}</span>
        <span className="mr-5">DEPTH {depthLabel}</span>
        <span className="min-w-0 truncate">SELECTED {selectedName}</span>
        <span className={`ml-auto pl-4 ${taskStatus === 'running' ? 'text-[#c95b3d]' : 'text-emerald-700'}`}>{taskStatus === 'running' ? 'ANALYSING' : taskStatus === 'preview' ? 'PREVIEW READY' : 'MODEL READY'}</span>
      </div>
    </div>
  );
}

function PropertyPanel({ state, selected, onClose, onDepth, onComplexity, onQuality }: { state: WorkbenchState; selected: (typeof projectObjects)[number]; onClose: () => void; onDepth: (depth: GeometryDepth) => void; onComplexity: (value: number) => void; onQuality: (quality: 'standard' | 'high') => void }) {
  return (
    <aside className="flex w-[304px] shrink-0 flex-col overflow-hidden rounded-xl border border-slate-300 bg-[#fbfcfc] max-xl:w-[280px]">
      <PanelTitle title="对象属性" icon={Settings} onClose={onClose} side="right" />
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <p className="text-xs font-medium text-slate-500">当前选择</p>
        <h2 className="mt-1 text-base font-semibold text-slate-900">{selected.name}</h2>
        <p className="mt-1 text-sm leading-5 text-slate-600">{selected.description}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">{selected.domains.map((domain) => <DomainPill key={domain} label={domain} />)}</div>

        <div className="my-5 h-px bg-slate-200" />
        <SectionLabel label="几何深度" noPadding />
        <div className="mt-2 grid grid-cols-3 gap-1 rounded-[10px] bg-slate-100 p-1">
          {depths.map((depth) => <button key={depth.id} title={depth.hint} onClick={() => onDepth(depth.id)} className={`h-8 rounded-lg text-xs font-medium transition ${state.depth === depth.id ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'}`}>{depth.label}</button>)}
        </div>
        <p className="mt-2 text-xs text-slate-500">{depths.find((item) => item.id === state.depth)?.hint}</p>

        <div className="my-5 h-px bg-slate-200" />
        <div className="flex items-center justify-between"><SectionLabel label="几何复杂度" noPadding /><span className="font-mono text-xs text-slate-600">{state.complexity}</span></div>
        <Slider className="mt-4" min={24} max={100} value={[state.complexity]} onValueChange={(value) => onComplexity(Array.isArray(value) ? value[0] : value)} />
        <div className="mt-2 flex justify-between text-xs text-slate-500"><span>简化</span><span>分支密度</span><span>复杂</span></div>
        <div className="mt-3 flex h-8 items-end gap-1 border-b border-slate-300 pb-1" aria-label={`几何复杂度 ${state.complexity}`}>
          {Array.from({ length: 16 }, (_, index) => {
            const active = index < Math.round(state.complexity / 6.25);
            return <span key={index} className={`flex-1 ${active ? index > 12 ? 'bg-[#c95b3d]' : 'bg-[#315f68]' : 'bg-slate-200'}`} style={{ height: `${25 + ((index * 17) % 70)}%` }} />;
          })}
        </div>

        <div className="mt-5 flex items-center justify-between rounded-lg border border-slate-200 p-3">
          <div><p className="text-sm font-medium text-slate-800">显示精度</p><p className="mt-0.5 text-xs text-slate-500">不改变模型几何</p></div>
          <button onClick={() => onQuality(state.displayQuality === 'standard' ? 'high' : 'standard')} className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700">{state.displayQuality === 'high' ? '高' : '标准'}</button>
        </div>

        <div className="my-5 h-px bg-slate-200" />
        <div className="flex items-center justify-between"><SectionLabel label="对象参数" noPadding /><Badge variant="outline" className="text-slate-500">示例数据</Badge></div>
        <dl className="mt-2 divide-y divide-slate-200 border-y border-slate-200 bg-white px-2">
          {selected.parameters.map((parameter) => <div key={parameter.label} className="flex items-center justify-between py-2.5 text-sm"><dt className="text-slate-500">{parameter.label}</dt><dd className="font-mono text-slate-800">{parameter.value}</dd></div>)}
          <div className="flex items-center justify-between py-2.5 text-sm"><dt className="text-slate-500">对象数</dt><dd className="font-mono text-slate-800">18</dd></div>
          <div className="flex items-center justify-between py-2.5 text-sm"><dt className="text-slate-500">显示面数</dt><dd className="font-mono text-slate-800">24,680</dd></div>
        </dl>
      </div>
    </aside>
  );
}

function StagePanel({ open, stage, onToggle, onStage }: { open: boolean; stage: WorkStage; onToggle: () => void; onStage: (stage: WorkStage) => void }) {
  return (
    <section className="mb-2 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <button onClick={onToggle} className="flex h-9 w-full items-center justify-between px-4 text-sm font-medium text-slate-700"><span>工作阶段</span>{open ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}</button>
      {open ? (
        <div className="flex items-center border-t border-slate-100 px-5 py-3">
          {stages.map((item, index) => {
            const Icon = item.icon;
            const active = stage === item.id;
            const currentIndex = stages.findIndex((entry) => entry.id === stage);
            const done = index < currentIndex;
            return (
              <div key={item.id} className="flex flex-1 items-center">
                <button onClick={() => onStage(item.id)} className="group flex items-center gap-3 text-left">
                  <span className={`flex size-9 items-center justify-center rounded-xl border transition ${active ? 'border-blue-600 bg-blue-600 text-white' : done ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-500'}`}><Icon className="size-4" /></span>
                  <span><span className={`block text-sm font-semibold ${active ? 'text-blue-700' : 'text-slate-700'}`}>{item.label}</span><span className="block text-xs text-slate-500">{active ? item.detail : done ? '阶段产物已保留' : item.detail}</span></span>
                </button>
                {index < stages.length - 1 ? <div className={`mx-5 h-px flex-1 ${index < currentIndex ? 'bg-blue-300' : 'bg-slate-200'}`} /> : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

function AiBar({ prompt, task, onPrompt, onStart, onCancel, onOpenResult }: { prompt: string; task: TaskModel; onPrompt: (value: string) => void; onStart: (kind: TaskKind) => void; onCancel: () => void; onOpenResult: () => void }) {
  const active = task.status === 'running';
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
      {active ? (
        <div className="mb-2 rounded-lg bg-blue-50 px-3 py-2">
          <div className="flex items-center justify-between text-sm"><span className="flex items-center gap-2 font-medium text-blue-900"><LoaderCircle className="size-4 animate-spin" />{taskCopy[task.kind].label}（演示）</span><Button variant="ghost" size="sm" className="text-blue-800" onClick={onCancel}>取消</Button></div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-blue-100"><div className="ai-indeterminate h-full rounded-full bg-blue-600" /></div>
          <div className="mt-2 flex gap-4 text-xs text-blue-800">{taskCopy[task.kind].steps.map((step, index) => <span key={step} className={index === task.step ? 'font-semibold' : index < task.step ? 'opacity-60' : 'opacity-35'}>{index < task.step ? '✓ ' : ''}{step}</span>)}</div>
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700"><Bot className="size-5" /></div>
        <input value={prompt} onChange={(event) => onPrompt(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && prompt.trim() && !active) onStart('layout'); }} disabled={active} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100" placeholder="描述你希望研究或修改的结构……" />
        <div className="hidden items-center gap-1 xl:flex">
          <QuickTask icon={Search} label="分析结构" disabled={active} onClick={() => onStart('analyze')} />
          <QuickTask icon={Sparkles} label="生成布局" disabled={active} onClick={() => onStart('layout')} />
          <QuickTask icon={GitCompareArrows} label="比较方案" disabled={active} onClick={() => onStart('compare')} />
          <QuickTask icon={Rotate3D} label="深化几何" disabled={active} onClick={() => onStart('refine')} />
        </div>
        {task.status === 'preview' ? <Button variant="outline" className="h-9" onClick={onOpenResult}>查看预览</Button> : <Button className="h-9 bg-blue-600 px-3 text-white hover:bg-blue-700" disabled={active || !prompt.trim()} onClick={() => onStart('layout')}><Send className="size-4" /><span className="hidden lg:inline">发送</span></Button>}
      </div>
    </section>
  );
}

function QuickTask({ icon: Icon, label, disabled, onClick }: { icon: typeof Search; label: string; disabled: boolean; onClick: () => void }) {
  return <Button variant="ghost" size="sm" disabled={disabled} onClick={onClick} className="h-9 text-slate-600"><Icon />{label}</Button>;
}

function PanelTitle({ title, icon: Icon, onClose, side }: { title: string; icon: typeof Layers3; onClose: () => void; side: 'left' | 'right' }) {
  return <div className="flex h-12 shrink-0 items-center border-b border-slate-200 px-3"><Icon className="mr-2 size-4 text-slate-500" /><h2 className="text-sm font-semibold text-slate-800">{title}</h2><Button variant="ghost" size="icon-sm" className="ml-auto" title="收起面板" onClick={onClose}>{side === 'left' ? <PanelLeftClose /> : <PanelRightClose />}</Button></div>;
}

function PanelReveal({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  return <button onClick={onClick} title={`展开${side === 'left' ? '项目' : '属性'}面板`} className="flex w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-blue-50 hover:text-blue-700">{side === 'left' ? <ChevronRight className="size-4" /> : <ChevronLeft className="size-4" />}</button>;
}

function ObjectButton({ objectId, label, icon: Icon, depth, selected, onSelect }: { objectId: string; label: string; icon: typeof Boxes; depth: number; selected: boolean; onSelect: (id: string) => void }) {
  return <button onClick={() => onSelect(objectId)} className={`flex h-9 w-full items-center rounded-lg pr-2 text-left text-sm transition ${selected ? 'bg-blue-50 font-medium text-blue-700' : 'text-slate-650 hover:bg-slate-50'}`} style={{ paddingLeft: `${8 + depth * 18}px` }}>{depth ? <span className="mr-2 h-px w-3 bg-slate-300" /> : <ChevronDown className="mr-1 size-3.5 text-slate-400" />}<Icon className="mr-2 size-4" /><span className="truncate">{label}</span>{selected ? <span className="ml-auto size-1.5 rounded-full bg-blue-600" /> : null}</button>;
}

function StaticRow({ icon: Icon, label, suffix, muted }: { icon: typeof Building2; label: string; suffix: string; muted?: boolean }) {
  return <div className={`mx-1 flex h-9 items-center rounded-lg px-2 text-sm ${muted ? 'text-slate-400' : 'text-slate-600'}`}><Icon className="mr-2 size-4" />{label}<span className="ml-auto font-mono text-xs">{suffix}</span></div>;
}

function SectionLabel({ label, className = '', noPadding = false }: { label: string; className?: string; noPadding?: boolean }) {
  return <p className={`${noPadding ? '' : 'px-2'} mb-2 text-xs font-semibold tracking-wide text-slate-500 ${className}`}>{label}</p>;
}

function DomainPill({ label, active = true, small = false, onClick }: { label: DomainTag; active?: boolean; small?: boolean; onClick?: () => void }) {
  const className = active ? domainColors[label] : 'border-slate-200 bg-white text-slate-400';
  const content = <span className={`inline-flex items-center rounded-full border font-medium ${small ? 'px-1.5 py-px text-[10px]' : 'px-2 py-1 text-xs'} ${className}`}>{label}</span>;
  return onClick ? <button onClick={onClick} aria-pressed={active} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-blue-300">{content}</button> : content;
}

function ComparisonRow({ label, before, after }: { label: string; before: string; after: string }) {
  return <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-sm"><div className="rounded-lg bg-slate-100 p-3"><p className="text-xs text-slate-500">当前 · {label}</p><p className="mt-1 font-medium text-slate-800">{before}</p></div><ChevronRight className="size-4 text-slate-400" /><div className="rounded-lg bg-blue-50 p-3"><p className="text-xs text-blue-600">预览 · {label}</p><p className="mt-1 font-medium text-blue-900">{after}</p></div></div>;
}
