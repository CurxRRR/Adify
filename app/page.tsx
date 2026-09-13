'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Box,
  CircleDot,
  Command,
  Cuboid,
  Layers3,
  Play,
  ShieldCheck,
  Triangle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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

      <div className="grid min-h-[calc(100vh-4rem)] grid-cols-1 xl:grid-cols-[230px_minmax(0,1fr)_340px]">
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

        <section className="min-w-0 p-4 xl:p-5">
          <ModelPreview taskStatus={taskStatus} />
        </section>

        <SpatialCommandPanel
          prompt={prompt}
          setPrompt={setPrompt}
          running={running}
          submit={submit}
          targets={selected.map((id) => apps.find((app) => app.id === id)?.name).filter(Boolean).join('、') || '尚未选择'}
          selectedCount={selected.length}
          safeMode={safeMode}
          jobId={jobId}
          latestLog={logs.at(-1)?.text || '等待空间指令'}
        />
      </div>
    </main>
  );
}

type CameraView = 'perspective' | 'top' | 'right';

function ModelPreview({ taskStatus }: { taskStatus: TaskStatus }) {
  const [view, setView] = useState<CameraView>('perspective');
  const views: { id: CameraView; label: string; detail: string }[] = [
    { id: 'perspective', label: '透视', detail: '自由旋转' },
    { id: 'top', label: '顶视', detail: 'XY 平面' },
    { id: 'right', label: '右视', detail: 'YZ 平面' },
  ];

  return (
    <div className="relative min-h-[700px] size-full overflow-hidden bg-[#090d10]" data-camera-view={view}>
      <div className="pointer-events-none absolute top-4 left-5 z-10">
        <p className="font-mono text-xs tracking-[0.16em] text-[#d7a15d]">MODEL PREVIEW</p>
        <p className="mt-1 text-xs text-slate-500">安装盒体 / 参数预览</p>
      </div>

      <div className="absolute inset-0 right-40">
        <InteractiveModel cameraView={view} />
      </div>

      <div className="absolute inset-y-4 right-4 z-10 flex w-32 flex-col gap-2 border-l border-white/[0.08] pl-3" aria-label="模型观察角度">
        <p className="mb-1 font-mono text-[10px] tracking-[0.14em] text-slate-600">CAMERA VIEWS</p>
        {views.map((item) => (
          <button
            key={item.id}
            onClick={() => setView(item.id)}
            aria-label={`切换到${item.label}`}
            className={`group relative h-28 overflow-hidden border text-left transition-colors ${view === item.id ? 'border-[#d7a15d] bg-[#d7a15d]/10' : 'border-white/10 bg-black/20 hover:border-white/25'}`}
          >
            <ViewThumbnail view={item.id} active={view === item.id} />
            <span className="absolute inset-x-2 bottom-2 flex items-end justify-between">
              <span className={view === item.id ? 'text-[#e6b875]' : 'text-slate-300'}>{item.label}</span>
              <span className="font-mono text-[9px] text-slate-600">{item.detail}</span>
            </span>
          </button>
        ))}
        <div className="mt-auto border-t border-white/[0.08] pt-3 text-[11px] leading-5 text-slate-600">
          <p>拖动 / 旋转</p>
          <p>滚轮 / 缩放</p>
        </div>
      </div>

      <div className="pointer-events-none absolute top-20 left-5 z-10 font-mono text-[11px] leading-5 text-slate-600">
        <p>OBJECT / BOX-01</p>
        <p>FEATURE / HOLE × 4</p>
        <p>FILLET / R3</p>
      </div>
      <div className="pointer-events-none absolute right-44 bottom-5 z-10 text-right font-mono text-[10px] leading-5 text-slate-600">
        <p>100 × 60 × 20 mm</p>
        <p className={taskStatus === 'error' ? 'text-rose-400' : taskStatus === 'running' ? 'text-[#d7a15d]' : 'text-emerald-400'}>
          {taskStatus === 'error' ? 'CHECK FAILED' : taskStatus === 'running' ? 'ANALYSING' : taskStatus === 'success' ? 'TASK STAGED' : 'GEOMETRY READY'}
        </p>
      </div>
      {taskStatus === 'running' ? <div className="model-scan pointer-events-none absolute inset-x-0 top-0 h-px bg-[#d7a15d] shadow-[0_0_14px_#d7a15d]" /> : null}
      <StatusLights status={taskStatus} />
    </div>
  );
}

function InteractiveModel({ cameraView }: { cameraView: CameraView }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef({ active: false, x: 0, y: 0 });
  const [rotation, setRotation] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x090d10, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'absolute inset-0 z-[1]';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x090d10, 0.025);
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    const cameraPositions: Record<CameraView, [number, number, number]> = {
      perspective: [11, 8, 13],
      top: [0.01, 19, 0.01],
      right: [18, 2.5, 0.01],
    };
    camera.position.set(...cameraPositions[cameraView]);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 9;
    controls.maxDistance = 30;
    controls.update();

    scene.add(new THREE.HemisphereLight(0xc7d7e6, 0x182028, 2.2));
    const keyLight = new THREE.DirectionalLight(0xffe2bb, 3.3);
    keyLight.position.set(6, 10, 8);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x6ba6c9, 1.8);
    rimLight.position.set(-8, 4, -7);
    scene.add(rimLight);

    const assembly = new THREE.Group();
    const bodyGeometry = new THREE.BoxGeometry(10, 2.4, 6);
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0x111a21, metalness: 0.42, roughness: 0.54 });
    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    assembly.add(body);
    assembly.add(new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeometry), new THREE.LineBasicMaterial({ color: 0xc8d2d9 })));

    const insetGeometry = new THREE.BoxGeometry(7.8, 1.25, 0.035);
    const insetMaterial = new THREE.MeshBasicMaterial({ color: 0x0b1116, transparent: true, opacity: 0.55 });
    const frontInset = new THREE.Mesh(insetGeometry, insetMaterial);
    frontInset.position.set(0, -0.05, 3.025);
    assembly.add(frontInset);
    const frontEdges = new THREE.LineSegments(new THREE.EdgesGeometry(insetGeometry), new THREE.LineBasicMaterial({ color: 0x52616c }));
    frontEdges.position.copy(frontInset.position);
    assembly.add(frontEdges);

    const topGeometry = new THREE.BoxGeometry(9.7, 0.12, 5.7);
    const top = new THREE.Mesh(topGeometry, new THREE.MeshStandardMaterial({ color: 0x17222b, metalness: 0.34, roughness: 0.46 }));
    top.position.y = 1.26;
    assembly.add(top);
    const topEdges = new THREE.LineSegments(new THREE.EdgesGeometry(topGeometry), new THREE.LineBasicMaterial({ color: 0x71808b }));
    topEdges.position.copy(top.position);
    assembly.add(topEdges);

    const holeMaterial = new THREE.MeshStandardMaterial({ color: 0xd7a15d, emissive: 0x3b210c, metalness: 0.65, roughness: 0.35 });
    const holeGeometry = new THREE.TorusGeometry(0.38, 0.09, 12, 36);
    const boreGeometry = new THREE.CylinderGeometry(0.27, 0.27, 0.15, 28);
    const boreMaterial = new THREE.MeshBasicMaterial({ color: 0x050708 });
    [[-3.75, -1.8], [3.75, -1.8], [-3.75, 1.8], [3.75, 1.8]].forEach(([x, z]) => {
      const ring = new THREE.Mesh(holeGeometry, holeMaterial);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 1.39, z);
      assembly.add(ring);
      const bore = new THREE.Mesh(boreGeometry, boreMaterial);
      bore.position.set(x, 1.36, z);
      assembly.add(bore);
    });
    assembly.rotation.y = -0.12;
    scene.add(assembly);

    const grid = new THREE.GridHelper(28, 28, 0x33424e, 0x182128);
    grid.position.y = -1.25;
    scene.add(grid);
    const axes = new THREE.AxesHelper(2.2);
    axes.position.set(-6.2, -1.22, 4.2);
    scene.add(axes);

    const resize = () => {
      const width = Math.max(container.clientWidth, 1);
      const height = Math.max(container.clientHeight, 1);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    let frame = 0;
    const animate = () => {
      controls.update();
      renderer.render(scene, camera);
      frame = window.requestAnimationFrame(animate);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [cameraView]);

  const baseRotation = cameraView === 'top' ? { x: -88, y: 0 } : cameraView === 'right' ? { x: -4, y: 88 } : { x: -22, y: -32 };

  return (
    <div
      ref={mountRef}
      data-interactive-model
      className="relative size-full cursor-grab touch-none overflow-hidden active:cursor-grabbing"
      aria-label="可旋转的三维安装盒体，拖动旋转，滚轮缩放"
      onPointerDown={(event) => {
        if ((event.target as HTMLElement).tagName === 'CANVAS') return;
        dragRef.current = { active: true, x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!dragRef.current.active) return;
        const deltaX = event.clientX - dragRef.current.x;
        const deltaY = event.clientY - dragRef.current.y;
        dragRef.current = { active: true, x: event.clientX, y: event.clientY };
        setRotation((current) => ({ x: current.x - deltaY * 0.35, y: current.y + deltaX * 0.35 }));
      }}
      onPointerUp={(event) => {
        dragRef.current.active = false;
        event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={() => { dragRef.current.active = false; }}
      onWheel={(event) => {
        if ((event.target as HTMLElement).tagName === 'CANVAS') return;
        event.preventDefault();
        setZoom((current) => Math.min(1.55, Math.max(0.62, current - event.deltaY * 0.001)));
      }}
    >
      <div className="absolute inset-0 bg-[linear-gradient(rgba(38,48,57,0.38)_1px,transparent_1px),linear-gradient(90deg,rgba(38,48,57,0.38)_1px,transparent_1px)] bg-[size:32px_32px]">
        <div
          className="model-css-object absolute top-1/2 left-1/2 h-20 w-[280px]"
          style={{ transform: `translate3d(-50%,-50%,0) rotateX(${baseRotation.x + rotation.x}deg) rotateY(${baseRotation.y + rotation.y}deg) scale(${zoom})` }}
        >
          <div className="model-css-face model-css-front"><span className="model-css-inset" /></div>
          <div className="model-css-face model-css-back" />
          <div className="model-css-face model-css-left" />
          <div className="model-css-face model-css-right" />
          <div className="model-css-face model-css-top">
            {['left-5 top-5', 'right-5 top-5', 'left-5 bottom-5', 'right-5 bottom-5'].map((position) => <span key={position} className={`absolute size-4 rounded-full border-2 border-[#d7a15d] bg-[#060809] ${position}`} />)}
          </div>
          <div className="model-css-face model-css-bottom" />
        </div>
      </div>
    </div>
  );
}

function ViewThumbnail({ view, active }: { view: CameraView; active: boolean }) {
  const stroke = active ? '#d7a15d' : '#75838e';
  if (view === 'top') {
    return <svg viewBox="0 0 120 72" className="size-full pb-6"><rect x="25" y="12" width="70" height="42" fill="none" stroke={stroke} /><circle cx="34" cy="21" r="3" fill="none" stroke={stroke} /><circle cx="86" cy="21" r="3" fill="none" stroke={stroke} /><circle cx="34" cy="45" r="3" fill="none" stroke={stroke} /><circle cx="86" cy="45" r="3" fill="none" stroke={stroke} /></svg>;
  }
  if (view === 'right') {
    return <svg viewBox="0 0 120 72" className="size-full pb-6"><rect x="27" y="23" width="66" height="26" fill="none" stroke={stroke} /><path d="M27 19h66M31 16v6M89 16v6" fill="none" stroke={stroke} /></svg>;
  }
  return <svg viewBox="0 0 120 72" className="size-full pb-6"><path d="M25 26l49-10 24 14-49 11zM25 26v22l24 13V41M49 41l49-11v22L49 61" fill="none" stroke={stroke} /></svg>;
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
    <div className="absolute bottom-4 left-4 z-10 flex border border-white/10 bg-[#080b0e]/94 shadow-xl backdrop-blur-sm" aria-label="任务阶段指示灯">
      {steps.map((step, index) => {
        const state = stateFor(index);
        const lampClass = state.tone === 'done' ? 'bg-emerald-400 shadow-[0_0_10px_#34d399]' : state.tone === 'active' ? 'animate-pulse bg-[#d7a15d] shadow-[0_0_12px_#d7a15d]' : state.tone === 'error' ? 'bg-rose-400 shadow-[0_0_10px_#fb7185]' : 'bg-slate-700';
        return (
          <div key={step.number} className="flex min-w-[118px] items-center gap-2.5 border-r border-white/[0.08] px-3 py-2.5 last:border-r-0">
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

type SpatialCommandPanelProps = {
  prompt: string;
  setPrompt: (value: string | ((current: string) => string)) => void;
  running: boolean;
  submit: () => void;
  targets: string;
  selectedCount: number;
  safeMode: boolean;
  jobId: string;
  latestLog: string;
};

function SpatialCommandPanel({ prompt, setPrompt, running, submit, targets, selectedCount, safeMode, jobId, latestLog }: SpatialCommandPanelProps) {
  const [parameters, setParameters] = useState({ length: '100', width: '60', height: '20', holes: '4', diameter: '8', fillet: '3' });
  const relations = [
    '将盒体放在基准面的上方 20 mm。',
    '让四个孔的中心与顶面四角对齐。',
    '沿 X 轴等距阵列 4 个孔。',
    '保持盒体与装配中心线同轴。',
    '将盖板贴合在盒体顶面。',
  ];

  const insertText = (text: string) => {
    setPrompt((current) => current.trim() ? `${current.trim()}\n${text}` : text);
  };

  const writeParameters = () => {
    insertText(`构件尺寸为 ${parameters.length} × ${parameters.width} × ${parameters.height} mm；设置 ${parameters.holes} 个直径 ${parameters.diameter} mm 的通孔，外边倒圆 ${parameters.fillet} mm。`);
  };

  return (
    <aside className="flex min-h-[700px] min-w-0 flex-col border-t border-white/10 bg-[#090c0f] xl:border-t-0 xl:border-l" aria-label="空间指令界面">
      <div className="border-b border-white/[0.08] px-4 py-4">
        <p className="font-mono text-xs tracking-[0.16em] text-[#d7a15d]">SPACE COMMAND</p>
        <div className="mt-1 flex items-center justify-between gap-3 text-xs text-slate-500">
          <span>用空间关系描述模型修改</span>
          <span className={`size-1.5 rounded-full ${safeMode ? 'bg-emerald-400' : 'bg-amber-400'}`} />
        </div>
      </div>

      <Tabs defaultValue="space" className="min-h-0 flex-1 gap-0">
        <TabsList variant="line" className="grid h-12 w-full grid-cols-3 gap-0 border-b border-white/[0.08] p-0">
          <TabsTrigger value="object" className="h-12 rounded-none px-1 text-xs data-active:text-[#d7a15d]">01 对象</TabsTrigger>
          <TabsTrigger value="parameters" className="h-12 rounded-none px-1 text-xs data-active:text-[#d7a15d]">02 构件</TabsTrigger>
          <TabsTrigger value="space" className="h-12 rounded-none px-1 text-xs data-active:text-[#d7a15d]">03 空间</TabsTrigger>
        </TabsList>

        <TabsContent value="object" className="m-0 min-h-0 p-4">
          <div className="grid h-full min-h-56 place-items-center border border-dashed border-white/[0.08] bg-black/10">
            <div className="text-center">
              <p className="font-mono text-[10px] tracking-[0.16em] text-slate-700">EMPTY SLOT / 01</p>
              <p className="mt-2 text-xs text-slate-600">等待从模型中选择对象</p>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="parameters" className="m-0 min-h-0 overflow-y-auto p-4">
          <p className="mb-4 text-xs leading-5 text-slate-500">定义构件本身的尺寸和特征，再写入空间指令。</p>
          <div className="grid grid-cols-2 gap-3">
            <ParameterField label="长度 / mm" value={parameters.length} onChange={(value) => setParameters((current) => ({ ...current, length: value }))} />
            <ParameterField label="宽度 / mm" value={parameters.width} onChange={(value) => setParameters((current) => ({ ...current, width: value }))} />
            <ParameterField label="高度 / mm" value={parameters.height} onChange={(value) => setParameters((current) => ({ ...current, height: value }))} />
            <ParameterField label="孔数量" value={parameters.holes} onChange={(value) => setParameters((current) => ({ ...current, holes: value }))} />
            <ParameterField label="孔径 / mm" value={parameters.diameter} onChange={(value) => setParameters((current) => ({ ...current, diameter: value }))} />
            <ParameterField label="倒圆 / mm" value={parameters.fillet} onChange={(value) => setParameters((current) => ({ ...current, fillet: value }))} />
          </div>
          <Button variant="outline" onClick={writeParameters} className="mt-4 h-9 w-full rounded-none border-[#d7a15d]/30 bg-[#d7a15d]/5 text-xs text-[#d7a15d] hover:bg-[#d7a15d]/10 hover:text-[#e6b875]">写入空间指令</Button>
        </TabsContent>

        <TabsContent value="space" className="m-0 min-h-0 overflow-y-auto p-4">
          <p className="mb-3 text-xs leading-5 text-slate-500">选择关系短语，组合“对象 + 方位 + 参照 + 数值”。</p>
          <div className="space-y-2">
            {relations.map((relation) => (
              <button key={relation} onClick={() => insertText(relation)} className="w-full border border-white/[0.08] bg-white/[0.02] px-3 py-2.5 text-left text-sm leading-5 text-slate-300 transition-colors hover:border-[#d7a15d]/35 hover:bg-[#d7a15d]/5 hover:text-white">
                {relation}
              </button>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-px bg-white/[0.08] font-mono text-[10px]">
            <span className="bg-[#090c0f] p-2 text-slate-600">参照 / 基准面</span>
            <span className="bg-[#090c0f] p-2 text-slate-600">坐标 / 世界坐标</span>
            <span className="bg-[#090c0f] p-2 text-slate-600">方向 / +Z</span>
            <span className="bg-[#090c0f] p-2 text-slate-600">约束 / 保持关联</span>
          </div>
        </TabsContent>
      </Tabs>

      <div className="border-t border-white/[0.08]">
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-2 font-mono text-[10px] text-slate-600">
          <span className="flex min-w-0 items-center gap-2"><Command className="size-3.5 shrink-0 text-[#d7a15d]" /><span className="truncate">目标 / {targets}</span></span>
          <span>UTF-8</span>
        </div>
        <Textarea
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          className="min-h-40 resize-none rounded-none border-0 bg-transparent px-4 py-3 text-sm leading-6 text-slate-200 shadow-none focus-visible:ring-0"
          placeholder="描述你希望创建或修改的模型……"
        />
        <div className="border-t border-white/[0.08] p-3">
          <div className="mb-3 flex items-center justify-between gap-3 font-mono text-[10px] text-slate-600">
            <span className="truncate">{latestLog}</span>
            <span className="shrink-0">{jobId}</span>
          </div>
          <Button onClick={submit} disabled={running || !prompt.trim() || selectedCount === 0} className="h-11 w-full rounded-none bg-[#d7a15d] text-[#090a0b] hover:bg-[#e7b974]"><Play className="size-4 fill-current" />{running ? '正在解析空间关系' : '提交空间指令'}</Button>
        </div>
      </div>
    </aside>
  );
}

function ParameterField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="space-y-1.5 text-xs text-slate-500">
      <span>{label}</span>
      <Input type="number" value={value} onChange={(event) => onChange(event.target.value)} className="h-9 rounded-none border-white/10 bg-black/20 font-mono text-slate-200 focus-visible:border-[#d7a15d]/60 focus-visible:ring-0" />
    </label>
  );
}
