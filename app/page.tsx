'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box,
  CircleDot,
  Command,
  Cuboid,
  Layers3,
  Play,
  RotateCcw,
  ShieldCheck,
  TerminalSquare,
  Triangle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

const appCatalog = [
  { id: 'rhino', name: 'Rhino', detail: 'RhinoMCP 未检测', state: 'offline', icon: Triangle },
  { id: 'blender', name: 'Blender', detail: 'Blender MCP 未检测', state: 'offline', icon: CircleDot },
  { id: 'autocad', name: 'AutoCAD', detail: '等待安装本机适配器', state: 'setup', icon: Layers3 },
  { id: 'solidworks', name: 'SolidWorks', detail: '等待安装本机适配器', state: 'setup', icon: Cuboid },
] as const;

type AppState = 'connected' | 'offline' | 'setup';
type AppStatus = { id: string; state: AppState; detail: string };
type LogEntry = { time: string; tone: 'good' | 'warn' | 'active'; text: string };
type ModelingJobInput = { prompt: string; targets: string[]; safeMode: boolean };
type TaskStatus = 'idle' | 'running' | 'success' | 'error';
type ModelContext = {
  registerTool: (tool: Record<string, unknown>, options?: { signal?: AbortSignal }) => void | Promise<void>;
};

const BRIDGE_URL = 'http://127.0.0.1:8765';

export default function Home() {
  const [selected, setSelected] = useState<string[]>(['rhino', 'blender']);
  const [safeMode, setSafeMode] = useState(true);
  const [prompt, setPrompt] = useState('创建一个 100 × 60 × 20 mm 的盒体，四角开直径 8 mm 的通孔，外边倒圆 3 mm。');
  const [running, setRunning] = useState(false);
  const [taskStatus, setTaskStatus] = useState<TaskStatus>('idle');
  const [bridgeOnline, setBridgeOnline] = useState(false);
  const [statuses, setStatuses] = useState<AppStatus[]>([]);
  const [jobId, setJobId] = useState('尚未提交');
  const [logs, setLogs] = useState<LogEntry[]>([
    { time: '--:--:--', tone: 'active', text: '正在检测本机桥接服务…' },
  ]);

  const apps = useMemo(
    () => appCatalog.map((app) => ({ ...app, ...statuses.find((status) => status.id === app.id) })),
    [statuses],
  );

  const addLog = useCallback((tone: LogEntry['tone'], text: string) => {
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    setLogs((current) => [...current.slice(-7), { time, tone, text }]);
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      let result: { apps: AppStatus[] };
      if (window.modelingDesktop) {
        result = await window.modelingDesktop.getStatus();
      } else {
        const response = await fetch(`${BRIDGE_URL}/api/status`, { cache: 'no-store' });
        if (!response.ok) throw new Error('桥接服务返回异常');
        result = await response.json() as { apps: AppStatus[] };
      }
      setStatuses(result.apps);
      setBridgeOnline(true);
      return result.apps;
    } catch {
      setBridgeOnline(false);
      setStatuses(appCatalog.map((app) => ({ id: app.id, state: app.state, detail: app.detail })));
      return [];
    }
  }, []);

  const createJob = useCallback(async (input: ModelingJobInput) => {
    let result: { id?: string; error?: string };
    if (window.modelingDesktop) {
      result = await window.modelingDesktop.createJob(input);
    } else {
      const response = await fetch(`${BRIDGE_URL}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      result = await response.json() as { id?: string; error?: string };
      if (!response.ok) throw new Error(result.error || '任务提交失败');
    }
    setJobId(result.id || '未知任务');
    addLog('good', `${result.id} 已进入安全队列`);
    return result;
  }, [addLog]);

  useEffect(() => {
    const initial = window.setTimeout(() => {
      void refreshStatus().then((result) => {
        addLog(result.length ? 'good' : 'warn', result.length ? '本机桥接服务已连接' : '本机桥接服务未启动');
      });
    }, 0);
    const interval = window.setInterval(() => void refreshStatus(), 5000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [addLog, refreshStatus]);

  useEffect(() => {
    const modelContext = (document as Document & { modelContext?: ModelContext }).modelContext;
    if (!modelContext?.registerTool) return;
    const controller = new AbortController();
    Promise.resolve(modelContext.registerTool({
      name: 'stage_modeling_job',
      title: '提交建模任务',
      description: '验证自然语言建模要求，并将任务提交到本机安全队列。',
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', minLength: 1, maxLength: 8000 },
          targets: { type: 'array', items: { type: 'string', enum: ['rhino', 'blender', 'autocad', 'solidworks'] }, minItems: 1 },
          safeMode: { type: 'boolean' },
        },
        required: ['prompt', 'targets', 'safeMode'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      execute: async (input: unknown) => {
        const task = input as ModelingJobInput;
        if (typeof task.prompt !== 'string' || !Array.isArray(task.targets) || typeof task.safeMode !== 'boolean') {
          throw new Error('建模任务参数无效');
        }
        setPrompt(task.prompt);
        setSelected(task.targets.filter((target) => typeof target === 'string'));
        setSafeMode(task.safeMode);
        return createJob(task);
      },
    }, { signal: controller.signal })).catch(() => undefined);
    return () => controller.abort();
  }, [createJob]);

  const toggleApp = (id: string) => {
    setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };

  const submit = async () => {
    if (!prompt.trim() || selected.length === 0) return;
    setRunning(true);
    setTaskStatus('running');
    addLog('active', '正在验证建模指令…');
    try {
      await createJob({ prompt: prompt.trim(), targets: selected, safeMode });
      setTaskStatus('success');
    } catch (error) {
      setTaskStatus('error');
      addLog('warn', error instanceof Error ? error.message : '任务提交失败');
    } finally {
      setRunning(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#07090b] text-[#e8edf2]">
      <header className="flex h-16 items-center justify-between border-b border-white/10 px-5 shadow-[inset_0_2px_0_#7a3f27] lg:px-8">
        <div className="flex items-center gap-3">
          <div className="grid size-9 place-items-center border border-[#d7a15d]/40 bg-[#d7a15d]/10 text-[#d7a15d]"><Box className="size-5" /></div>
          <div>
            <h1 className="text-[15px] font-semibold tracking-wide">建模控制台</h1>
            <p className="font-mono text-[11px] text-slate-500">LOCAL BRIDGE / 01</p>
          </div>
        </div>
        <div className="mx-8 hidden h-9 max-w-xl flex-1 items-center border border-white/[0.08] bg-white/[0.025] px-3 font-mono text-[11px] text-slate-600 lg:flex">
          <span className="mr-4 text-[#d7a15d]">STATUS:</span><span>参数解析器待命</span><span className="ml-auto text-slate-700">[ SAFE MODE {safeMode ? '1' : '0'} ]</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden items-center gap-2 text-sm text-slate-400 sm:flex">
            <span className={`size-1.5 rounded-full ${bridgeOnline ? 'bg-emerald-400 shadow-[0_0_9px_#34d399]' : 'bg-rose-400'}`} />
            {bridgeOnline ? '本机桥接在线' : '本机桥接未启动'}
          </span>
          <Badge variant="outline" className="border-white/10 bg-white/5 font-mono text-[11px] text-slate-300">DESKTOP / v0.2</Badge>
        </div>
      </header>

      <div className="grid min-h-[calc(100vh-4rem)] grid-cols-1 xl:grid-cols-[250px_minmax(0,1fr)_300px]">
        <aside className="border-b border-white/10 bg-[#090c0f] p-5 xl:border-r xl:border-b-0">
          <div className="mb-5 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">软件连接</p>
            <span className="font-mono text-xs text-[#d7a15d]">{selected.length}/4</span>
          </div>
          <div className="space-y-2">
            {apps.map((app) => {
              const checked = selected.includes(app.id);
              const Icon = app.icon;
              return (
                <label key={app.id} htmlFor={`app-${app.id}`} className={`flex cursor-pointer items-center gap-3 border p-3 transition-colors ${checked ? 'border-[#d7a15d]/40 bg-[#d7a15d]/[0.07]' : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.04]'}`}>
                  <Checkbox id={`app-${app.id}`} checked={checked} onCheckedChange={() => toggleApp(app.id)} aria-label={`选择 ${app.name}`} />
                  <Icon className={`size-5 ${checked ? 'text-[#d7a15d]' : 'text-slate-600'}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{app.name}</span>
                    <span className="block truncate text-xs text-slate-500">{app.detail}</span>
                  </span>
                  <span className={`size-1.5 rounded-full ${app.state === 'connected' ? 'bg-emerald-400' : app.state === 'offline' ? 'bg-rose-400' : 'bg-amber-400'}`} />
                </label>
              );
            })}
          </div>
          <div className="mt-6 border border-white/[0.08] bg-black/20 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm"><ShieldCheck className="size-4 text-emerald-400" />安全模式</div>
              <Switch checked={safeMode} onCheckedChange={setSafeMode} aria-label="切换安全模式" />
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-500">执行前检查脚本，并阻止文件、网络和系统级危险操作。</p>
          </div>
        </aside>

        <section className="flex min-w-0 flex-col p-5 lg:p-6">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
            <div>
              <p className="mb-1 font-mono text-xs tracking-[0.18em] text-[#d7a15d]">MODEL COMMAND / 01</p>
              <h2 className="text-2xl font-semibold tracking-tight">告诉软件要建什么</h2>
            </div>
            <div className="flex items-center gap-5 font-mono text-[11px] text-slate-600">
              <span>UNIT / mm</span><span>SAFE / {safeMode ? 'ON' : 'OFF'}</span><span>TARGET / {selected.length}</span>
              <Button variant="outline" className="h-8 rounded-none border-white/10 bg-transparent text-slate-400 hover:bg-white/5 hover:text-white" onClick={() => setPrompt('')}><RotateCcw className="size-3.5" />清空</Button>
            </div>
          </div>

          <div className="min-h-[470px] flex-1">
            <ModelPreview taskStatus={taskStatus} />
          </div>

          <div className="mt-3 flex min-h-[104px] items-stretch border border-white/10 bg-[#0b1015] shadow-[inset_0_1px_0_rgb(255_255_255/0.03)]">
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex h-8 items-center justify-between border-b border-white/[0.08] px-3">
                <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500"><Command className="size-3.5 text-[#d7a15d]" />建模指令</div>
                <span className="truncate pl-4 font-mono text-[11px] text-slate-600">目标 / {selected.map((id) => apps.find((app) => app.id === id)?.name).join('、') || '尚未选择'}</span>
              </div>
              <Textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} className="min-h-0 flex-1 resize-none rounded-none border-0 bg-transparent px-3 py-2 text-sm leading-6 text-slate-200 shadow-none focus-visible:ring-0" placeholder="描述你希望创建或修改的模型……" />
            </div>
            <div className="flex w-44 shrink-0 flex-col justify-between border-l border-white/[0.08] p-3">
              <span className="font-mono text-[10px] text-slate-600">UTF-8 / SAFE QUEUE</span>
              <Button onClick={submit} disabled={running || !prompt.trim() || selected.length === 0} className="h-10 w-full rounded-none bg-[#d7a15d] text-[#090a0b] hover:bg-[#e7b974]"><Play className="size-4 fill-current" />{running ? '正在提交' : '提交任务'}</Button>
            </div>
          </div>
        </section>

        <aside className="border-t border-white/10 bg-[#090c0f] p-5 xl:border-t-0 xl:border-l">
          <div className="mb-5 flex items-center justify-between">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500"><TerminalSquare className="size-4" />运行记录</p>
            <button onClick={() => setLogs([])} className="text-xs text-slate-600 hover:text-slate-300">清除</button>
          </div>
          <div className="space-y-4 font-mono text-xs leading-5">
            {logs.map((entry, index) => <LogRow key={`${entry.time}-${index}`} {...entry} />)}
          </div>
          <div className="mt-8 border-t border-white/[0.08] pt-5">
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="text-slate-500">本次任务</span>
              <span className="max-w-36 truncate font-mono text-slate-600">{jobId}</span>
            </div>
            <dl className="space-y-3 text-sm">
              <DetailRow label="单位" value="毫米 (mm)" />
              <DetailRow label="目标" value={`${selected.length} 个软件`} />
              <DetailRow label="撤销点" value="自动创建" />
              <DetailRow label="输出" value="STEP + 原生文件" />
            </dl>
          </div>
        </aside>
      </div>
    </main>
  );
}

function ModelPreview({ taskStatus }: { taskStatus: TaskStatus }) {
  const [view, setView] = useState<'perspective' | 'top' | 'exploded'>('perspective');
  const running = taskStatus === 'running';
  const views = [
    { id: 'perspective' as const, label: '透视' },
    { id: 'top' as const, label: '顶视' },
    { id: 'exploded' as const, label: '爆炸' },
  ];

  return (
    <div className="relative size-full min-h-[470px] overflow-hidden border border-white/10 bg-[#090d10]">
      <div className="flex h-11 items-center justify-between border-b border-white/[0.08] px-4">
        <div>
          <p className="font-mono text-xs tracking-[0.16em] text-[#d7a15d]">MODEL PREVIEW</p>
          <p className="mt-0.5 text-[11px] text-slate-600">安装盒体 / 参数预览</p>
        </div>
        <div className="flex border border-white/10">
          {views.map((item) => (
            <button key={item.id} onClick={() => setView(item.id)} className={`h-7 border-r border-white/10 px-3 text-xs last:border-r-0 ${view === item.id ? 'bg-[#d7a15d] text-[#090a0b]' : 'text-slate-500 hover:bg-white/5 hover:text-slate-300'}`}>{item.label}</button>
          ))}
        </div>
      </div>

      <svg viewBox="0 0 560 360" className="absolute inset-x-0 top-11 h-[calc(100%-2.75rem)] w-full" aria-label="100 × 60 × 20 毫米安装盒体工程预览">
        <defs>
          <pattern id="cad-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#263039" strokeWidth="0.7" />
          </pattern>
          <filter id="amber-glow"><feGaussianBlur stdDeviation="2" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>
        <rect width="560" height="360" fill="url(#cad-grid)" />
        <path d="M24 30h38M24 30v38M536 30h-38M536 30v38M24 330h38M24 330v-38M536 330h-38M536 330v-38" fill="none" stroke="#52606b" strokeWidth="1" />

        {view === 'top' ? (
          <g>
            <rect x="122" y="74" width="310" height="190" fill="#111820" stroke="#e8edf2" strokeWidth="1.4" />
            <rect x="140" y="92" width="274" height="154" fill="none" stroke="#56636d" strokeDasharray="6 5" />
            {[[153,105],[401,105],[153,233],[401,233]].map(([cx, cy]) => <g key={`${cx}-${cy}`}><circle cx={cx} cy={cy} r="13" fill="#090d10" stroke="#d7a15d" strokeWidth="2" /><circle cx={cx} cy={cy} r="4" fill="#d7a15d" /></g>)}
            <line x1="122" y1="288" x2="432" y2="288" stroke="#d7a15d" /><path d="M122 282v12M432 282v12" stroke="#d7a15d" /><text x="277" y="307" textAnchor="middle" fill="#d7a15d" fontSize="12" fontFamily="monospace">100 mm</text>
            <line x1="462" y1="74" x2="462" y2="264" stroke="#d7a15d" /><path d="M456 74h12M456 264h12" stroke="#d7a15d" /><text x="480" y="174" fill="#d7a15d" fontSize="12" fontFamily="monospace" transform="rotate(90 480 174)">60 mm</text>
          </g>
        ) : (
          <g>
            <g transform={view === 'exploded' ? 'translate(0 -34)' : undefined} className="transition-transform duration-500">
              <polygon points="140,105 350,70 465,135 255,174" fill="#121a21" stroke="#e8edf2" strokeWidth="1.4" />
              <polygon points="153,111 348,79 450,136 256,164" fill="none" stroke="#56636d" strokeDasharray="5 5" />
              {[[196,112],[345,88],[253,148],[407,126]].map(([cx, cy]) => <g key={`${cx}-${cy}`}><ellipse cx={cx} cy={cy} rx="9" ry="5" fill="#090d10" stroke="#d7a15d" strokeWidth="1.8" /><circle cx={cx} cy={cy} r="2.5" fill="#d7a15d" /></g>)}
            </g>
            <polygon points="255,174 465,135 465,255 255,294" fill="#0d141a" stroke="#e8edf2" strokeWidth="1.4" />
            <polygon points="140,105 255,174 255,294 140,225" fill="#0b1116" stroke="#c2cbd2" strokeWidth="1.2" />
            <path d="M279 185l162-30v78l-162 30z" fill="none" stroke="#3f4b54" />
            <path d="M153 129l80 48v90l-80-48z" fill="none" stroke="#3f4b54" />
            {view === 'exploded' ? (
              <g stroke="#ef6a48" fill="none" filter="url(#amber-glow)">
                <path d="M196 78v-44M345 54V18M253 114V70M407 92V48" strokeDasharray="4 4" />
                <path d="M188 30h16M337 14h16M245 66h16M399 44h16" strokeWidth="4" />
              </g>
            ) : null}
            <line x1="140" y1="315" x2="465" y2="255" stroke="#d7a15d" /><path d="M140 309v12M465 249v12" stroke="#d7a15d" /><text x="307" y="308" textAnchor="middle" fill="#d7a15d" fontSize="12" fontFamily="monospace" transform="rotate(-10 307 308)">100 mm</text>
            <line x1="486" y1="135" x2="486" y2="255" stroke="#d7a15d" /><path d="M480 135h12M480 255h12" stroke="#d7a15d" /><text x="505" y="196" fill="#d7a15d" fontSize="12" fontFamily="monospace" transform="rotate(90 505 196)">20 mm</text>
          </g>
        )}

        <g fontFamily="monospace" fontSize="11">
          <text x="28" y="98" fill="#66737d">OBJECT / BOX-01</text>
          <text x="28" y="116" fill="#66737d">FEATURE / HOLE × 4</text>
          <text x="28" y="134" fill="#66737d">FILLET / R3</text>
          <text x="412" y="306" fill="#66737d">VIEW / {view.toUpperCase()}</text>
          <text x="412" y="324" fill={taskStatus === 'error' ? '#fb7185' : running ? '#d7a15d' : '#4ade80'}>{taskStatus === 'error' ? 'CHECK FAILED' : running ? 'ANALYSING' : taskStatus === 'success' ? 'TASK STAGED' : 'GEOMETRY READY'}</text>
        </g>
      </svg>

      {running ? <div className="model-scan pointer-events-none absolute inset-x-0 top-11 h-px bg-[#d7a15d] shadow-[0_0_14px_#d7a15d]" /> : null}
      <StatusLights status={taskStatus} />
    </div>
  );
}

function StatusLights({ status }: { status: TaskStatus }) {
  const steps = [
    { number: '01', title: '解析尺寸与特征' },
    { number: '02', title: '生成软件指令' },
    { number: '03', title: '校验并执行' },
  ];

  const stateFor = (index: number) => {
    if (status === 'idle') return { label: index === 2 ? '等待' : '待命', tone: 'off' } as const;
    if (status === 'running') {
      if (index === 0) return { label: '完成', tone: 'done' } as const;
      if (index === 1) return { label: '处理中', tone: 'active' } as const;
      return { label: '等待', tone: 'off' } as const;
    }
    if (status === 'success') return { label: '完成', tone: 'done' } as const;
    if (index < 2) return { label: '完成', tone: 'done' } as const;
    return { label: '错误', tone: 'error' } as const;
  };

  return (
    <div className="absolute right-4 bottom-4 flex border border-white/10 bg-[#080b0e]/94 shadow-xl backdrop-blur-sm" aria-label="任务阶段指示灯">
      {steps.map((step, index) => {
        const state = stateFor(index);
        const lampClass = state.tone === 'done' ? 'bg-emerald-400 shadow-[0_0_10px_#34d399]' : state.tone === 'active' ? 'animate-pulse bg-[#d7a15d] shadow-[0_0_12px_#d7a15d]' : state.tone === 'error' ? 'bg-rose-400 shadow-[0_0_10px_#fb7185]' : 'bg-slate-700';
        return (
          <div key={step.number} className="flex min-w-[136px] items-center gap-2.5 border-r border-white/[0.08] px-3 py-2.5 last:border-r-0">
            <span className={`size-2.5 shrink-0 rounded-full ${lampClass}`} />
            <span className="min-w-0">
              <span className="block font-mono text-[10px] tracking-[0.14em] text-slate-600">{step.number} / {state.label}</span>
              <span className="mt-0.5 block truncate text-xs text-slate-300">{step.title}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function LogRow({ time, text, tone }: LogEntry) {
  return (
    <div className="grid grid-cols-[58px_1fr] gap-2 border-l border-white/10 pl-3">
      <span className="text-slate-700">{time}</span>
      <span className={{ good: 'text-emerald-400', warn: 'text-orange-400', active: 'text-[#d7a15d]' }[tone]}>{text}</span>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-4"><dt className="text-slate-500">{label}</dt><dd className="text-right text-slate-300">{value}</dd></div>;
}
