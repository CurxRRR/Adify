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
import { Progress } from '@/components/ui/progress';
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
type ModelContext = {
  registerTool: (tool: Record<string, unknown>, options?: { signal?: AbortSignal }) => void | Promise<void>;
};

const BRIDGE_URL = 'http://127.0.0.1:8765';

export default function Home() {
  const [selected, setSelected] = useState<string[]>(['rhino', 'blender']);
  const [safeMode, setSafeMode] = useState(true);
  const [prompt, setPrompt] = useState('创建一个 100 × 60 × 20 mm 的盒体，四角开直径 8 mm 的通孔，外边倒圆 3 mm。');
  const [running, setRunning] = useState(false);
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
    addLog('active', '正在验证建模指令…');
    try {
      await createJob({ prompt: prompt.trim(), targets: selected, safeMode });
    } catch (error) {
      addLog('warn', error instanceof Error ? error.message : '任务提交失败');
    } finally {
      setRunning(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#070a0d] text-[#e8edf2]">
      <header className="flex h-16 items-center justify-between border-b border-white/10 px-5 lg:px-8">
        <div className="flex items-center gap-3">
          <div className="grid size-9 place-items-center border border-cyan-400/35 bg-cyan-400/10 text-cyan-300"><Box className="size-5" /></div>
          <div>
            <h1 className="text-[15px] font-semibold tracking-wide">建模控制台</h1>
            <p className="font-mono text-[11px] text-slate-500">LOCAL BRIDGE / 01</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden items-center gap-2 text-sm text-slate-400 sm:flex">
            <span className={`size-1.5 rounded-full ${bridgeOnline ? 'bg-emerald-400 shadow-[0_0_9px_#34d399]' : 'bg-rose-400'}`} />
            {bridgeOnline ? '本机桥接在线' : '本机桥接未启动'}
          </span>
          <Badge variant="outline" className="border-white/10 bg-white/5 font-mono text-[11px] text-slate-300">DESKTOP / v0.2</Badge>
        </div>
      </header>

      <div className="grid min-h-[calc(100vh-4rem)] grid-cols-1 xl:grid-cols-[270px_minmax(0,1fr)_320px]">
        <aside className="border-b border-white/10 bg-[#090d11] p-5 xl:border-r xl:border-b-0">
          <div className="mb-5 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">软件连接</p>
            <span className="font-mono text-xs text-cyan-300">{selected.length}/4</span>
          </div>
          <div className="space-y-2">
            {apps.map((app) => {
              const checked = selected.includes(app.id);
              const Icon = app.icon;
              return (
                <label key={app.id} htmlFor={`app-${app.id}`} className={`flex cursor-pointer items-center gap-3 border p-3 transition-colors ${checked ? 'border-cyan-400/35 bg-cyan-400/[0.07]' : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.04]'}`}>
                  <Checkbox id={`app-${app.id}`} checked={checked} onCheckedChange={() => toggleApp(app.id)} aria-label={`选择 ${app.name}`} />
                  <Icon className={`size-5 ${checked ? 'text-cyan-300' : 'text-slate-600'}`} />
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

        <section className="flex min-w-0 flex-col p-5 lg:p-8">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="mb-2 font-mono text-xs text-cyan-300">COMMAND / 建模指令</p>
              <h2 className="text-2xl font-semibold tracking-tight lg:text-3xl">告诉软件要建什么</h2>
            </div>
            <Button variant="outline" className="border-white/10 bg-transparent text-slate-300 hover:bg-white/5 hover:text-white" onClick={() => setPrompt('')}><RotateCcw className="size-4" />清空</Button>
          </div>

          <div className="relative flex min-h-[270px] flex-1 flex-col border border-white/10 bg-[#0b1015] shadow-[inset_0_1px_0_rgb(255_255_255/0.03)]">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
              <div className="flex items-center gap-2 text-xs text-slate-500"><Command className="size-4" />自然语言 → 参数化步骤</div>
              <span className="font-mono text-[11px] text-slate-600">UTF-8 / mm</span>
            </div>
            <Textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} className="min-h-[210px] flex-1 resize-none rounded-none border-0 bg-transparent p-5 text-base leading-7 text-slate-200 shadow-none focus-visible:ring-0" placeholder="例如：做一个带 4 个沉头孔的铝合金安装板……" />
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-black/20 px-4 py-3">
              <p className="text-xs text-slate-500">将发送到：{selected.map((id) => apps.find((app) => app.id === id)?.name).join('、') || '尚未选择'}</p>
              <Button onClick={submit} disabled={running || !prompt.trim() || selected.length === 0} className="min-w-32 rounded-none bg-cyan-300 text-slate-950 hover:bg-cyan-200"><Play className="size-4 fill-current" />{running ? '正在提交' : '提交安全队列'}</Button>
            </div>
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-3">
            {[
              ['01', '解析尺寸与特征', running ? '完成' : '待命'],
              ['02', '生成软件指令', running ? '处理中' : '待命'],
              ['03', '校验并执行', '等待'],
            ].map(([number, title, status], index) => (
              <div key={number} className="border border-white/[0.08] bg-white/[0.02] p-4">
                <div className="mb-3 flex items-center justify-between font-mono text-xs">
                  <span className="text-slate-600">{number}</span>
                  <span className={running && index < 2 ? 'text-cyan-300' : 'text-slate-600'}>{status}</span>
                </div>
                <p className="text-sm text-slate-300">{title}</p>
                {index === 1 && running ? <Progress value={58} className="mt-3 h-1 bg-white/10" /> : null}
              </div>
            ))}
          </div>
        </section>

        <aside className="border-t border-white/10 bg-[#090d11] p-5 xl:border-t-0 xl:border-l">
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

function LogRow({ time, text, tone }: LogEntry) {
  return (
    <div className="grid grid-cols-[58px_1fr] gap-2 border-l border-white/10 pl-3">
      <span className="text-slate-700">{time}</span>
      <span className={{ good: 'text-emerald-400', warn: 'text-amber-400', active: 'text-cyan-300' }[tone]}>{text}</span>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-4"><dt className="text-slate-500">{label}</dt><dd className="text-right text-slate-300">{value}</dd></div>;
}
