'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Rhino3dmLoader } from 'three/examples/jsm/loaders/3DMLoader.js';
import {
  Box,
  CircleDot,
  Command,
  Cuboid,
  ExternalLink,
  Layers3,
  LoaderCircle,
  Moon,
  Play,
  Settings,
  ShieldCheck,
  Sun,
  Triangle,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

const appCatalog = [
  {
    id: 'rhino',
    name: 'Rhino',
    detail: 'RhinoMCP 未检测',
    state: 'offline',
    icon: Triangle,
  },
  {
    id: 'blender',
    name: 'Blender',
    detail: 'Blender MCP 未检测',
    state: 'offline',
    icon: CircleDot,
  },
  {
    id: 'autocad',
    name: 'AutoCAD',
    detail: '等待安装本机适配器',
    state: 'setup',
    icon: Layers3,
  },
  {
    id: 'solidworks',
    name: 'SolidWorks',
    detail: '等待安装本机适配器',
    state: 'setup',
    icon: Cuboid,
  },
] as const;

type AppState = 'connected' | 'offline' | 'setup';
type AppStatus = { id: string; state: AppState; detail: string };
type AppView = {
  id: string;
  name: string;
  detail: string;
  state: AppState;
  icon: LucideIcon;
};
type LogEntry = {
  time: string;
  tone: 'good' | 'warn' | 'active';
  text: string;
};
type ModelingJobInput = {
  prompt: string;
  targets: string[];
  safeMode: boolean;
};
type TaskStatus = 'idle' | 'running' | 'success' | 'error';
type Language = 'zh' | 'en';
type ModelContext = {
  registerTool: (
    tool: Record<string, unknown>,
    options?: { signal?: AbortSignal },
  ) => void | Promise<void>;
};

const BRIDGE_URL = 'http://127.0.0.1:8765';

export default function Home() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [language, setLanguage] = useState<Language>('zh');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>(['rhino', 'blender']);
  const [safeMode, setSafeMode] = useState(true);
  const [prompt, setPrompt] = useState(
    '将挖掘机动臂绕主铰接轴抬升 12°，保持斗杆和铲斗的连接关系。',
  );
  const [running, setRunning] = useState(false);
  const [taskStatus, setTaskStatus] = useState<TaskStatus>('idle');
  const [modelRevision, setModelRevision] = useState(0);
  const [models, setModels] = useState<DesktopModel[]>([]);
  const [loadedModel, setLoadedModel] = useState<DesktopModel | null>(null);
  const [loadedModels, setLoadedModels] = useState<DesktopModel[]>([]);
  const [modelDirectory, setModelDirectory] = useState('');
  const [launchingApps, setLaunchingApps] = useState<string[]>([]);
  const [bridgeOnline, setBridgeOnline] = useState(false);
  const [statuses, setStatuses] = useState<AppStatus[]>([]);
  const [jobId, setJobId] = useState('尚未提交');
  const [logs, setLogs] = useState<LogEntry[]>([
    { time: '--:--:--', tone: 'active', text: '正在检测本机桥接服务…' },
  ]);

  const apps = useMemo(
    () =>
      appCatalog.map((app) => ({
        ...app,
        ...statuses.find((status) => status.id === app.id),
      })),
    [statuses],
  );
  const loadedModelFiles = useMemo(
    () => loadedModels.map((model) => model.file),
    [loadedModels],
  );
  const loadedObjectCount = useMemo(
    () =>
      loadedModels.reduce(
        (total, model) => total + (model.objectCount ?? 0),
        0,
      ),
    [loadedModels],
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
        const response = await fetch(`${BRIDGE_URL}/api/status`, {
          cache: 'no-store',
        });
        if (!response.ok)
          throw new Error(
            language === 'zh' ? '桥接服务返回异常' : 'Bridge service error',
          );
        result = (await response.json()) as { apps: AppStatus[] };
      }
      setStatuses(result.apps);
      setBridgeOnline(true);
      return result.apps;
    } catch {
      setBridgeOnline(false);
      setStatuses(
        appCatalog.map((app) => ({
          id: app.id,
          state: app.state,
          detail: app.detail,
        })),
      );
      return [];
    }
  }, [language]);

  const launchApp = useCallback(
    async (appId: 'rhino' | 'blender') => {
      if (!window.modelingDesktop) {
        addLog(
          'warn',
          language === 'zh'
            ? '启动软件需要在 Electron 桌面版中操作'
            : 'Application launching is available in the Electron desktop app',
        );
        return;
      }
      setLaunchingApps((current) => [...new Set([...current, appId])]);
      try {
        const result = await window.modelingDesktop.launchApp(
          appId,
          appId === 'rhino' ? loadedModel?.file : undefined,
        );
        addLog(
          'good',
          language === 'zh'
            ? `${appId === 'rhino' ? 'Rhino' : 'Blender'} 已启动${result.openedModel ? '并打开当前模型' : ''}`
            : `${appId === 'rhino' ? 'Rhino' : 'Blender'} launched${result.openedModel ? ' with the current model' : ''}`,
        );
        window.setTimeout(() => void refreshStatus(), 1600);
      } catch (error) {
        addLog(
          'warn',
          error instanceof Error
            ? error.message
            : language === 'zh'
              ? '软件启动失败'
              : 'Failed to launch application',
        );
      } finally {
        setLaunchingApps((current) =>
          current.filter((item) => item !== appId),
        );
      }
    },
    [addLog, language, loadedModel, refreshStatus],
  );

  const createJob = useCallback(
    async (input: ModelingJobInput) => {
      let result: { id?: string; error?: string };
      if (window.modelingDesktop) {
        result = await window.modelingDesktop.createJob(input);
      } else {
        const response = await fetch(`${BRIDGE_URL}/api/jobs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        result = (await response.json()) as { id?: string; error?: string };
        if (!response.ok)
          throw new Error(
            result.error ||
              (language === 'zh' ? '任务提交失败' : 'Task submission failed'),
          );
      }
      setJobId(result.id || '未知任务');
      addLog(
        'good',
        language === 'zh'
          ? `${result.id} 已进入安全队列`
          : `${result.id} added to the safe queue`,
      );
      return result;
    },
    [addLog, language],
  );

  useEffect(() => {
    const initial = window.setTimeout(() => {
      void refreshStatus().then((result) => {
        addLog(
          result.length ? 'good' : 'warn',
          language === 'zh'
            ? result.length
              ? '本机桥接服务已连接'
              : '本机桥接服务未启动'
            : result.length
              ? 'Local bridge connected'
              : 'Local bridge not running',
        );
      });
    }, 0);
    const interval = window.setInterval(() => void refreshStatus(), 5000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [addLog, language, refreshStatus]);

  useEffect(() => {
    if (!window.modelingDesktop) return;
    void window.modelingDesktop
      .getModels()
      .then((result) => {
        setModels(result.models);
        setModelDirectory(result.directory);
        const initialModel =
          result.models.find((model) => model.file === 'Excavator.3dm') ??
            result.models[0] ??
            null;
        setLoadedModel(initialModel);
        setLoadedModels(initialModel ? [initialModel] : []);
      })
      .catch(() => {
        setModels([]);
      });
  }, []);

  useEffect(() => {
    const modelContext = (
      document as Document & { modelContext?: ModelContext }
    ).modelContext;
    if (!modelContext?.registerTool) return;
    const controller = new AbortController();
    Promise.resolve(
      modelContext.registerTool(
        {
          name: 'stage_modeling_job',
          title: '提交建模任务',
          description: '验证自然语言建模要求，并将任务提交到本机安全队列。',
          inputSchema: {
            type: 'object',
            properties: {
              prompt: { type: 'string', minLength: 1, maxLength: 8000 },
              targets: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: ['rhino', 'blender', 'autocad', 'solidworks'],
                },
                minItems: 1,
              },
              safeMode: { type: 'boolean' },
            },
            required: ['prompt', 'targets', 'safeMode'],
            additionalProperties: false,
          },
          annotations: { readOnlyHint: false, untrustedContentHint: false },
          execute: async (input: unknown) => {
            const task = input as ModelingJobInput;
            if (
              typeof task.prompt !== 'string' ||
              !Array.isArray(task.targets) ||
              typeof task.safeMode !== 'boolean'
            ) {
              throw new Error('建模任务参数无效');
            }
            setPrompt(task.prompt);
            setSelected(
              task.targets.filter((target) => typeof target === 'string'),
            );
            setSafeMode(task.safeMode);
            return createJob(task);
          },
        },
        { signal: controller.signal },
      ),
    ).catch(() => undefined);
    return () => controller.abort();
  }, [createJob]);

  const toggleApp = (id: string) => {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  };

  const submit = async () => {
    if (!prompt.trim() || selected.length === 0) return;
    setRunning(true);
    setTaskStatus('running');
    addLog(
      'active',
      language === 'zh' ? '正在验证建模指令…' : 'Validating model command…',
    );
    try {
      await createJob({ prompt: prompt.trim(), targets: selected, safeMode });
      setTaskStatus('success');
    } catch (error) {
      setTaskStatus('error');
      addLog(
        'warn',
        error instanceof Error
          ? error.message
          : language === 'zh'
            ? '任务提交失败'
            : 'Task submission failed',
      );
    } finally {
      setRunning(false);
    }
  };

  const targetNames =
    selected
      .map((id) => apps.find((app) => app.id === id)?.name)
      .filter(Boolean)
      .join(language === 'zh' ? '、' : ', ') ||
    (language === 'zh' ? '尚未选择' : 'None selected');

  const changeLanguage = (nextLanguage: Language) => {
    const chineseDefault =
      '将挖掘机动臂绕主铰接轴抬升 12°，保持斗杆和铲斗的连接关系。';
    const englishDefault =
      'Raise the excavator boom 12° around its main pivot while preserving the arm and bucket connections.';
    setPrompt((current) =>
      current === chineseDefault || current === englishDefault
        ? nextLanguage === 'zh'
          ? chineseDefault
          : englishDefault
        : current,
    );
    setLogs([
      {
        time: '--:--:--',
        tone: 'active',
        text:
          nextLanguage === 'zh'
            ? '等待空间指令'
            : 'Waiting for a spatial command',
      },
    ]);
    setJobId(nextLanguage === 'zh' ? '尚未提交' : 'Not submitted');
    setLanguage(nextLanguage);
  };

  return (
    <main
      className={`theme-${theme} min-h-screen bg-[var(--app-bg)] text-[var(--text)] transition-colors duration-300`}
    >
      <header className="flex h-12 items-center justify-between border-b border-[var(--line)] bg-[var(--chrome)] px-4">
        <div className="flex items-center gap-3">
          <div className="grid size-7 place-items-center rounded-md bg-[var(--signal)] text-[var(--primary-foreground)]">
            <Box className="size-4" />
          </div>
          <h1 className="text-sm font-semibold tracking-wide">
            {language === 'zh' ? '阿迪' : 'Adify'}
          </h1>
        </div>
        <div className="relative flex items-center gap-2">
          <span className="hidden items-center gap-2 text-xs text-[var(--muted-text)] sm:flex">
            <span
              className={`size-1.5 rounded-full ${bridgeOnline ? 'bg-[var(--signal)]' : 'bg-[var(--danger)]'}`}
            />
            {language === 'zh'
              ? bridgeOnline
                ? '本机桥接在线'
                : '本机桥接未启动'
              : bridgeOnline
                ? 'Local bridge online'
                : 'Local bridge offline'}
          </span>
          <button
            type="button"
            onClick={() => setSettingsOpen((current) => !current)}
            aria-expanded={settingsOpen}
            aria-label={language === 'zh' ? '打开设置' : 'Open settings'}
            className="flex h-8 items-center gap-2 rounded-md border border-[var(--line)] bg-[var(--raised)] px-2.5 text-xs text-[var(--text)] transition-colors hover:bg-[var(--signal-soft)]"
          >
            <Settings className="size-4" />
            <span>{language === 'zh' ? '设置' : 'Settings'}</span>
          </button>
          {settingsOpen ? (
            <div className="absolute top-10 right-0 z-50 w-60 rounded-lg border border-[var(--line)] bg-[var(--popover)] p-3 shadow-[var(--shadow)]">
              <p className="mb-2 text-xs font-medium">
                {language === 'zh' ? '语言' : 'Language'}
              </p>
              <div className="grid grid-cols-2 gap-1">
                <button
                  onClick={() => changeLanguage('zh')}
                  className={`h-9 rounded-md border text-xs ${language === 'zh' ? 'border-[var(--signal)] bg-[var(--signal-soft)]' : 'border-[var(--line)] bg-[var(--panel)]'}`}
                >
                  {language === 'zh' ? '中文' : 'Chinese'}
                </button>
                <button
                  onClick={() => changeLanguage('en')}
                  className={`h-9 rounded-md border text-xs ${language === 'en' ? 'border-[var(--signal)] bg-[var(--signal-soft)]' : 'border-[var(--line)] bg-[var(--panel)]'}`}
                >
                  {language === 'zh' ? '英文' : 'English'}
                </button>
              </div>
              <p className="mt-3 mb-2 text-xs font-medium">
                {language === 'zh' ? '外观' : 'Appearance'}
              </p>
              <div className="grid grid-cols-2 gap-1">
                <button
                  onClick={() => setTheme('dark')}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-md border text-xs ${theme === 'dark' ? 'border-[var(--signal)] bg-[var(--signal-soft)]' : 'border-[var(--line)] bg-[var(--panel)]'}`}
                >
                  <Moon className="size-3.5" />
                  {language === 'zh' ? '黑色' : 'Dark'}
                </button>
                <button
                  onClick={() => setTheme('light')}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-md border text-xs ${theme === 'light' ? 'border-[var(--signal)] bg-[var(--signal-soft)]' : 'border-[var(--line)] bg-[var(--panel)]'}`}
                >
                  <Sun className="size-3.5" />
                  {language === 'zh' ? '白色' : 'Light'}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </header>

      <div className="grid min-h-[calc(100vh-3rem)] grid-cols-1 xl:grid-cols-[minmax(0,1fr)_296px_316px]">
        <section className="min-w-0 overflow-hidden border-b border-[var(--line)] bg-[var(--workspace)] xl:border-r xl:border-b-0">
          <ModelPreview
            taskStatus={taskStatus}
            apps={apps}
            selected={selected}
            toggleApp={toggleApp}
            safeMode={safeMode}
            setSafeMode={setSafeMode}
            theme={theme}
            language={language}
            modelRevision={modelRevision}
            modelFiles={loadedModelFiles}
            model={loadedModel}
            launchApp={launchApp}
            launchingApps={launchingApps}
          />
        </section>

        <SpatialCommandPanel
          setPrompt={setPrompt}
          safeMode={safeMode}
          language={language}
          models={models}
          loadedModelIds={loadedModels.map((model) => model.id)}
          modelDirectory={modelDirectory}
          onLoadModel={(modelId) => {
            const model = models.find((item) => item.id === modelId);
            if (!model) return;
            setLoadedModel(model);
            setLoadedModels([model]);
            setModelRevision((current) => current + 1);
          }}
          onLoadAllModels={() => {
            if (!models.length) return;
            setLoadedModels(models);
            setLoadedModel((current) => current ?? models[0] ?? null);
            setModelRevision((current) => current + 1);
          }}
        />

        <ChatSidebar
          prompt={prompt}
          setPrompt={setPrompt}
          running={running}
          submit={submit}
          targets={targetNames}
          selectedCount={selected.length}
          safeMode={safeMode}
          jobId={jobId}
          latestLog={logs.at(-1)?.text || '等待空间指令'}
          taskStatus={taskStatus}
          language={language}
          modelCount={loadedModels.length}
          objectCount={loadedObjectCount}
        />
      </div>
    </main>
  );
}

type CameraView = 'perspective' | 'top' | 'right' | 'left' | 'front' | 'bottom';
type FixedCameraView = Exclude<CameraView, 'perspective'>;
type CameraPreset = {
  id: string;
  direction: CameraView;
  name?: string;
  useDirectionName?: boolean;
};

type ModelPreviewProps = {
  taskStatus: TaskStatus;
  apps: AppView[];
  selected: string[];
  toggleApp: (id: string) => void;
  safeMode: boolean;
  setSafeMode: (value: boolean) => void;
  theme: 'dark' | 'light';
  language: Language;
  modelRevision: number;
  modelFiles: string[];
  model: DesktopModel | null;
  launchApp: (appId: 'rhino' | 'blender') => void;
  launchingApps: string[];
};

function ModelPreview({
  taskStatus,
  apps,
  selected,
  toggleApp,
  safeMode,
  setSafeMode,
  theme,
  language,
  modelRevision,
  modelFiles,
  model,
  launchApp,
  launchingApps,
}: ModelPreviewProps) {
  const [views, setViews] = useState<CameraPreset[]>([
    { id: 'view-01', direction: 'left', useDirectionName: true },
    { id: 'view-02', direction: 'top', useDirectionName: true },
    { id: 'view-03', direction: 'front', useDirectionName: true },
  ]);
  const [activeViewId, setActiveViewId] = useState('view-01');
  const [creatingView, setCreatingView] = useState(false);
  const [newViewName, setNewViewName] = useState('');
  const [newViewDirection, setNewViewDirection] =
    useState<FixedCameraView>('right');
  const activeView =
    views.find((item) => item.id === activeViewId) ?? views[0]!;
  const directionNames: Record<CameraView, string> =
    language === 'zh'
      ? {
          perspective: '透视图',
          top: '顶视图',
          right: '右视图',
          left: '左视图',
          front: '正视图',
          bottom: '底视图',
        }
      : {
          perspective: 'Perspective View',
          top: 'Top View',
          right: 'Right View',
          left: 'Left View',
          front: 'Front View',
          bottom: 'Bottom View',
        };
  const unnamed = language === 'zh' ? '暂无名' : 'Untitled';
  const chineseViewNumbers = [
    '壹',
    '贰',
    '叁',
    '肆',
    '伍',
    '陆',
    '柒',
    '捌',
    '玖',
    '拾',
  ];
  const viewNumber = (index: number) =>
    language === 'zh'
      ? chineseViewNumbers[index] || String(index + 1)
      : String(index + 1).padStart(2, '0');
  const displayViewName = (item: CameraPreset) =>
    item.useDirectionName
      ? directionNames[item.direction]
      : item.name?.trim() || unnamed;
  const addView = () => {
    const id = `view-${Date.now()}`;
    setViews((current) => [
      ...current,
      { id, direction: newViewDirection, name: newViewName.trim() },
    ]);
    setActiveViewId(id);
    setNewViewName('');
    setCreatingView(false);
  };

  return (
    <div
      className="relative min-h-[700px] size-full overflow-hidden bg-[var(--workspace)]"
      data-camera-view={activeView.direction}
    >
      <div className="pointer-events-none absolute top-6 left-7 z-10">
        <p className="font-mono text-xs tracking-[0.18em] text-[var(--signal)]">
          {language === 'zh' ? '模型预览' : 'Model Preview'}
        </p>
      </div>

      <div
        className="absolute top-4 left-52 z-20 flex items-center gap-1.5"
        aria-label="视窗软件连接角标"
      >
        {apps.map((app) => {
          const active = selected.includes(app.id);
          const launchId =
            app.id === 'rhino' || app.id === 'blender' ? app.id : null;
          const launching = launchingApps.includes(app.id);
          const Icon = app.icon;
          return (
            <div
              key={app.id}
              className={`flex h-7 overflow-hidden rounded-md border text-[11px] transition-colors ${active ? 'border-[var(--signal)] bg-[var(--signal-soft)] text-[var(--text)]' : 'border-[var(--line)] bg-[var(--panel)] text-[var(--muted-text)]'}`}
            >
              <button
                type="button"
                onClick={() => toggleApp(app.id)}
                aria-label={
                  language === 'zh' ? `选择 ${app.name}` : `Select ${app.name}`
                }
                aria-pressed={active}
                title={
                  language === 'zh'
                    ? app.state === 'connected'
                      ? '已连接'
                      : app.state === 'offline'
                        ? '未检测到连接'
                        : '等待安装适配器'
                    : app.state === 'connected'
                      ? 'Connected'
                      : app.state === 'offline'
                        ? 'Connection not detected'
                        : 'Adapter setup required'
                }
                className="flex items-center gap-1.5 px-2 transition-colors hover:bg-[var(--raised)]"
              >
                <Icon className="size-3.5" />
                <span>{app.name}</span>
                <span
                  className={`size-1 rounded-full ${app.state === 'connected' ? 'bg-[var(--signal)]' : app.state === 'offline' ? 'bg-[var(--danger)]' : 'bg-[#c68a45]'}`}
                />
              </button>
              {launchId ? (
                <button
                  type="button"
                  onClick={() => launchApp(launchId)}
                  disabled={launching}
                  aria-label={
                    language === 'zh'
                      ? `启动 ${app.name}`
                      : `Launch ${app.name}`
                  }
                  title={
                    language === 'zh'
                      ? app.id === 'rhino'
                        ? '启动 Rhino 并打开当前模型'
                        : '启动 Blender'
                      : app.id === 'rhino'
                        ? 'Launch Rhino with the current model'
                        : 'Launch Blender'
                  }
                  className="grid w-7 place-items-center border-l border-[var(--line)] transition-colors hover:bg-[var(--signal)] hover:text-[var(--primary-foreground)] disabled:opacity-50"
                >
                  {launching ? (
                    <LoaderCircle className="size-3 animate-spin" />
                  ) : (
                    <ExternalLink className="size-3" />
                  )}
                </button>
              ) : null}
            </div>
          );
        })}
        <div className="ml-1 flex h-7 items-center gap-2 rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 text-[10px] text-[var(--muted-text)]">
          <ShieldCheck className="size-3.5 text-[var(--signal)]" />
          {language === 'zh' ? '安全' : 'Safe'}
          <Switch
            checked={safeMode}
            onCheckedChange={setSafeMode}
            aria-label={language === 'zh' ? '切换安全模式' : 'Toggle safe mode'}
            className="scale-75"
          />
        </div>
      </div>

      <div className="absolute inset-0 right-40">
        <InteractiveModel
          key={modelRevision}
          cameraView={activeView.direction}
          theme={theme}
          language={language}
          modelFiles={modelFiles}
          modelRevision={modelRevision}
        />
      </div>

      <div
        className="absolute inset-y-0 right-0 z-10 flex w-40 flex-col border-l border-[var(--line)] bg-[var(--workspace)]"
        aria-label={language === 'zh' ? '模型观察角度' : 'Model camera views'}
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {views.map((item, index) => {
            const name = displayViewName(item);
            const active = activeViewId === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveViewId(item.id)}
                aria-label={
                  language === 'zh'
                    ? `切换到视角 ${viewNumber(index)}，${name}，${directionNames[item.direction]}`
                    : `Switch to view ${String(index + 1).padStart(2, '0')}, ${name}, ${directionNames[item.direction]}`
                }
                className={`group relative min-h-32 flex-1 overflow-hidden border-b border-[var(--line)] text-left transition-colors ${active ? 'bg-[var(--signal-soft)] shadow-[inset_3px_0_0_var(--signal)]' : 'bg-[var(--panel)] hover:bg-[var(--raised)]'}`}
              >
                <ViewThumbnail
                  view={item.direction}
                  active={active}
                  theme={theme}
                  modelFiles={modelFiles}
                  modelRevision={modelRevision}
                />
                <span className="absolute top-0 left-0 z-10 flex max-w-full items-center gap-1 border-r border-b border-[var(--signal)] bg-[var(--signal)] px-[2px] py-[1px] text-[var(--primary-foreground)]">
                  <span className="text-[11px] font-medium">
                    {viewNumber(index)}
                  </span>
                  <span className="truncate text-[11px] font-medium">
                    {name}
                  </span>
                </span>
                {!item.useDirectionName ? (
                  <span className="absolute right-2 bottom-2 z-10 border border-[var(--line)] bg-[var(--panel)] px-1.5 py-1 font-mono text-[9px] text-[var(--text)]">
                    {directionNames[item.direction]}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setCreatingView(true)}
          className="h-10 shrink-0 border-t border-[var(--line)] text-xs text-[var(--muted-text)] transition-colors hover:bg-[var(--raised)] hover:text-[var(--text)]"
        >
          {language === 'zh' ? '＋ 新建视角' : '+ New View'}
        </button>
      </div>

      {creatingView ? (
        <div className="absolute right-40 bottom-0 z-30 w-64 border-t border-l border-[var(--line)] bg-[var(--panel)] p-3">
          <label className="block text-xs text-[var(--muted-text)]">
            <span>{language === 'zh' ? '视角名称' : 'View name'}</span>
            <Input
              value={newViewName}
              onChange={(event) => setNewViewName(event.target.value)}
              placeholder={language === 'zh' ? '可留空' : 'Optional'}
              className="mt-2 h-9 rounded-none border-[var(--line)] bg-[var(--workspace)] text-[var(--text)] focus-visible:ring-0"
            />
          </label>
          <p className="mt-3 text-xs text-[var(--muted-text)]">
            {language === 'zh' ? '选择方向' : 'Choose direction'}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-px overflow-hidden border border-[var(--line)] bg-[var(--line)]">
            {(['left', 'right', 'top', 'bottom'] as FixedCameraView[]).map(
              (direction) => (
                <button
                  key={direction}
                  type="button"
                  onClick={() => setNewViewDirection(direction)}
                  className={`h-9 text-xs ${newViewDirection === direction ? 'bg-[var(--signal-soft)] text-[var(--text)]' : 'bg-[var(--panel)] text-[var(--muted-text)]'}`}
                >
                  {directionNames[direction]}
                </button>
              ),
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-1.5">
            <Button
              variant="outline"
              onClick={() => setCreatingView(false)}
              className="h-9 rounded-none border-[var(--line)] bg-[var(--panel)] text-xs"
            >
              {language === 'zh' ? '取消' : 'Cancel'}
            </Button>
            <Button
              onClick={addView}
              className="h-9 rounded-none bg-[var(--signal)] text-xs text-[var(--primary-foreground)]"
            >
              {language === 'zh' ? '创建' : 'Create'}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="pointer-events-none absolute top-24 left-7 z-10 font-mono text-[10px] leading-5 text-[var(--soft-text)]">
        <p>
          {language === 'zh'
            ? `对象 / ${modelFiles.length > 1 ? `全部模型（${modelFiles.length}）` : (model?.nameZh ?? '正在读取')}`
            : `Object / ${modelFiles.length > 1 ? `All Models (${modelFiles.length})` : (model?.name ?? 'Loading')}`}
        </p>
        <p>
          {language === 'zh'
            ? `文件 / ${modelFiles.length > 1 ? `${modelFiles.length} 个 3DM · 自动排布` : (model?.file ?? '—')}`
            : `File / ${modelFiles.length > 1 ? `${modelFiles.length} 3DM files · Auto Layout` : (model?.file ?? '—')}`}
        </p>
        <p>
          {language === 'zh'
            ? '来源 / 工作区模型库'
            : 'Source / Workspace Library'}
        </p>
      </div>
      <div className="pointer-events-none absolute right-44 bottom-6 z-10 text-right font-mono text-[10px] leading-5 text-[var(--soft-text)]">
        <p>
          {language === 'zh' ? '工作区模型 / 本地' : 'Workspace Model / Local'}
        </p>
        <p
          className={
            taskStatus === 'error'
              ? 'text-[var(--danger)]'
              : 'text-[var(--signal)]'
          }
        >
          {language === 'zh'
            ? taskStatus === 'error'
              ? '检查失败'
              : taskStatus === 'running'
                ? '正在分析'
                : taskStatus === 'success'
                  ? '任务已暂存'
                  : '模型已就绪'
            : taskStatus === 'error'
              ? 'Check Failed'
              : taskStatus === 'running'
                ? 'Analysing'
                : taskStatus === 'success'
                  ? 'Task Staged'
                  : 'Geometry Ready'}
        </p>
      </div>
      {taskStatus === 'running' ? (
        <div className="model-scan pointer-events-none absolute inset-x-0 top-0 h-px bg-[var(--signal)]" />
      ) : null}
      <StatusLights status={taskStatus} language={language} />
    </div>
  );
}

const modelPromises = new Map<string, Promise<THREE.Object3D>>();

function loadRhinoModel(fileName: string, revision: number) {
  const cacheKey = `${fileName}:${revision}`;
  const existing = modelPromises.get(cacheKey);
  if (existing) return existing;

  const loader = new Rhino3dmLoader();
  loader.setLibraryPath('./rhino3dm/');
  const promise = (
    window.modelingDesktop
      ? window.modelingDesktop.readModel(fileName).then(
          (buffer) =>
            new Promise<THREE.Object3D>((resolve, reject) => {
              loader.parse(buffer, resolve, reject);
            }),
        )
      : loader.loadAsync(`./models/${encodeURIComponent(fileName)}`)
  ).finally(() => loader.dispose());
  modelPromises.set(cacheKey, promise);
  return promise;
}

type RhinoModelCanvasProps = {
  cameraView: CameraView;
  theme: 'dark' | 'light';
  modelFiles: string[];
  modelRevision?: number;
  interactive?: boolean;
  active?: boolean;
  language?: Language;
};

function RhinoModelCanvas({
  cameraView,
  theme,
  modelFiles,
  modelRevision = 0,
  interactive = false,
  active = false,
  language = 'zh',
}: RhinoModelCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const smokeTest =
    typeof window !== 'undefined' && window.modelingDesktop?.smokeTest;

  useEffect(() => {
    const container = mountRef.current;
    if (!container || smokeTest || !modelFiles.length) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const palette =
      theme === 'dark'
        ? {
            background: 0x000000,
            line: active ? 0xcef20d : 0xd8dedb,
          }
        : {
            background: 0xffffff,
            line: active ? 0x769700 : 0x354b48,
          };
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, interactive ? 2 : 1.4),
    );
    renderer.setClearColor(palette.background, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'absolute inset-0 z-[1] size-full';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      interactive ? 32 : 28,
      1,
      0.01,
      100000,
    );
    const controls = interactive
      ? new OrbitControls(camera, renderer.domElement)
      : null;
    const localMaterials: THREE.Material[] = [];
    const localGeometries: THREE.BufferGeometry[] = [];
    let silhouetteMaterial: THREE.ShaderMaterial | null = null;
    let frame = 0;
    let cancelled = false;
    let fittedDistance = 10;

    const cameraDirections: Record<CameraView, THREE.Vector3> = {
      perspective: new THREE.Vector3(1.25, 0.8, 1.4),
      top: new THREE.Vector3(0.001, 1, 0.001),
      right: new THREE.Vector3(1, 0.16, 0.001),
      left: new THREE.Vector3(-1, 0.16, 0.001),
      front: new THREE.Vector3(0.001, 0.12, 1),
      bottom: new THREE.Vector3(0.001, -1, 0.001),
    };

    const render = () => renderer.render(scene, camera);
    const fitCamera = (model: THREE.Object3D) => {
      model.updateMatrixWorld(true);
      const initialBox = new THREE.Box3().setFromObject(model);
      const center = initialBox.getCenter(new THREE.Vector3());
      model.position.sub(center);
      model.updateMatrixWorld(true);

      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const maxDimension = Math.max(size.x, size.y, size.z, 1);
      if (silhouetteMaterial) {
        silhouetteMaterial.uniforms.outlineWidth.value =
          maxDimension * 0.0014;
      }
      const verticalFov = THREE.MathUtils.degToRad(camera.fov);
      fittedDistance =
        (maxDimension / (2 * Math.tan(verticalFov / 2))) *
        (interactive ? 1.12 : 1.35);
      camera.position.copy(
        cameraDirections[cameraView]
          .clone()
          .normalize()
          .multiplyScalar(fittedDistance),
      );
      camera.near = Math.max(fittedDistance / 1000, 0.01);
      camera.far = fittedDistance * 20;
      camera.up.set(0, 1, 0);
      if (cameraView === 'top' || cameraView === 'bottom') {
        camera.up.set(0, 0, cameraView === 'top' ? -1 : 1);
      }
      camera.updateProjectionMatrix();
      camera.lookAt(0, 0, 0);

      if (controls) {
        controls.target.set(0, 0, 0);
        controls.enableDamping = true;
        controls.dampingFactor = 0.07;
        controls.enablePan = false;
        controls.minDistance = fittedDistance * 0.25;
        controls.maxDistance = fittedDistance * 4;
        controls.update();
      }
    };

    void Promise.all(
      modelFiles.map((fileName) => loadRhinoModel(fileName, modelRevision)),
    )
      .then((sources) => {
        if (cancelled) return;
        const model = new THREE.Group();
        const preparedModels = sources.map((source) => {
          const object = source.clone(true);
          object.rotation.x = -Math.PI / 2;
          object.updateMatrixWorld(true);
          const initialBounds = new THREE.Box3().setFromObject(object);
          const center = initialBounds.getCenter(new THREE.Vector3());
          object.position.sub(center);
          object.updateMatrixWorld(true);
          const size = new THREE.Box3()
            .setFromObject(object)
            .getSize(new THREE.Vector3());
          model.add(object);
          return { object, size };
        });

        if (preparedModels.length > 1) {
          preparedModels.forEach(({ object, size }) => {
            const longestSide = Math.max(size.x, size.y, size.z, 1);
            const previewScale = 1 / longestSide;
            object.scale.multiplyScalar(previewScale);
            object.updateMatrixWorld(true);
            const normalizedBounds = new THREE.Box3().setFromObject(object);
            object.position.sub(
              normalizedBounds.getCenter(new THREE.Vector3()),
            );
            size.copy(normalizedBounds.getSize(new THREE.Vector3()));
          });
          model.updateMatrixWorld(true);
          const widestModel = Math.max(
            ...preparedModels.map(({ size }) => size.x),
            1,
          );
          const gap = widestModel * 0.18;
          const totalWidth =
            preparedModels.reduce((total, { size }) => total + size.x, 0) +
            gap * (preparedModels.length - 1);
          let cursor = -totalWidth / 2;
          preparedModels.forEach(({ object, size }) => {
            object.position.x += cursor + size.x / 2;
            cursor += size.x + gap;
          });
          model.updateMatrixWorld(true);
        }

        const meshes: THREE.Mesh[] = [];
        model.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            meshes.push(object);
          } else if (
            object instanceof THREE.Line ||
            object instanceof THREE.LineSegments
          ) {
            object.visible = false;
          } else if (object instanceof THREE.Points) {
            object.visible = false;
          }
        });

        const depthMaterial = new THREE.MeshBasicMaterial({
          color: palette.background,
          depthWrite: true,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        });
        const outlineMaterial = new THREE.LineBasicMaterial({
          color: palette.line,
          transparent: true,
          opacity: interactive ? 0.94 : 0.98,
        });
        silhouetteMaterial = new THREE.ShaderMaterial({
          uniforms: {
            outlineColor: { value: new THREE.Color(palette.line) },
            outlineWidth: { value: 0 },
          },
          vertexShader: `
            uniform float outlineWidth;

            void main() {
              vec3 expandedPosition = position + normalize(normal) * outlineWidth;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(expandedPosition, 1.0);
            }
          `,
          fragmentShader: `
            uniform vec3 outlineColor;

            void main() {
              gl_FragColor = vec4(outlineColor, 1.0);
            }
          `,
          side: THREE.BackSide,
          depthWrite: false,
        });
        localMaterials.push(
          depthMaterial,
          outlineMaterial,
          silhouetteMaterial,
        );

        meshes.forEach((mesh) => {
          mesh.material = depthMaterial;
          mesh.renderOrder = 0;

          const silhouette = new THREE.Mesh(
            mesh.geometry,
            silhouetteMaterial!,
          );
          silhouette.renderOrder = 1;
          mesh.add(silhouette);

          const outlineGeometry = new THREE.EdgesGeometry(mesh.geometry, 32);
          const outline = new THREE.LineSegments(
            outlineGeometry,
            outlineMaterial,
          );
          outline.renderOrder = 2;
          localGeometries.push(outlineGeometry);
          mesh.add(outline);
        });
        scene.add(model);
        fitCamera(model);
        render();
      })
      .catch(() => {
        container.dataset.modelError = 'true';
      });

    const resize = () => {
      const width = Math.max(container.clientWidth, 1);
      const height = Math.max(container.clientHeight, 1);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      if (fittedDistance) render();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    if (controls) {
      const animate = () => {
        controls.update();
        render();
        frame = window.requestAnimationFrame(animate);
      };
      animate();
    }

    return () => {
      cancelled = true;
      if (frame) window.cancelAnimationFrame(frame);
      observer.disconnect();
      controls?.dispose();
      localMaterials.forEach((material) => material.dispose());
      localGeometries.forEach((geometry) => geometry.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [
    active,
    cameraView,
    interactive,
    modelFiles,
    modelRevision,
    smokeTest,
    theme,
  ]);

  return (
    <div
      ref={mountRef}
      data-interactive-model={interactive || undefined}
      data-model-source={modelFiles.join(',')}
      className={`relative size-full overflow-hidden ${interactive ? 'cursor-grab active:cursor-grabbing' : 'pointer-events-none'}`}
      aria-label={
        interactive
          ? language === 'zh'
            ? `可旋转的 Rhino 模型，共 ${modelFiles.length} 个，拖动旋转，滚轮缩放`
            : `${modelFiles.length} rotatable Rhino model${modelFiles.length === 1 ? '' : 's'}. Drag to orbit and scroll to zoom.`
          : undefined
      }
    >
      <ExcavatorFallback
        view={cameraView}
        compact={!interactive}
        language={language}
      />
    </div>
  );
}

function ExcavatorFallback({
  view,
  compact,
  language,
}: {
  view: CameraView;
  compact: boolean;
  language: Language;
}) {
  const transform =
    view === 'top'
      ? 'rotate(-8 160 80)'
      : view === 'right'
        ? 'scale(-1 1) translate(-320 0)'
        : '';
  return (
    <div
      className="absolute inset-0 grid place-items-center text-[var(--model-line)]"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 320 160"
        className={compact ? 'h-[90%] w-[96%]' : 'h-[72%] w-[88%]'}
        fill="none"
        stroke="currentColor"
        strokeWidth={compact ? 2.2 : 1.25}
        vectorEffect="non-scaling-stroke"
      >
        <g transform={transform}>
          <path d="M40 124h121l19 13H54zM50 112h105l15 12H40z" />
          <path d="M81 108V66h53l20 42M88 66l13-25h31l18 25M104 45v21M75 108h91" />
          <path d="M143 73l36-30 12 7-29 49M177 44l43-20 9 9-40 32M220 24l43 20-9 13-34-24M254 57l18 22-23 14-15-27z" />
          <circle cx="101" cy="123" r="8" />
          <circle cx="137" cy="123" r="8" />
          <circle cx="178" cy="44" r="3.5" />
          <circle cx="221" cy="25" r="3.5" />
          <circle cx="254" cy="57" r="3.5" />
        </g>
      </svg>
      {!compact ? (
        <span className="absolute bottom-[22%] font-mono text-[10px] tracking-[0.18em] text-[var(--soft-text)]">
          {language === 'zh' ? '正在载入模型' : 'Loading Model'}
        </span>
      ) : null}
    </div>
  );
}

function InteractiveModel({
  cameraView,
  theme,
  language,
  modelFiles,
  modelRevision,
}: {
  cameraView: CameraView;
  theme: 'dark' | 'light';
  language: Language;
  modelFiles: string[];
  modelRevision: number;
}) {
  return (
    <RhinoModelCanvas
      cameraView={cameraView}
      theme={theme}
      language={language}
      modelFiles={modelFiles}
      modelRevision={modelRevision}
      interactive
    />
  );
}

function ViewThumbnail({
  view,
  active,
  theme,
  modelFiles,
  modelRevision,
}: {
  view: CameraView;
  active: boolean;
  theme: 'dark' | 'light';
  modelFiles: string[];
  modelRevision: number;
}) {
  return (
    <div
      className="camera-model pointer-events-none absolute inset-0 overflow-hidden"
      data-model-framing="fit-all"
      aria-hidden="true"
    >
      <RhinoModelCanvas
        cameraView={view}
        theme={theme}
        modelFiles={modelFiles}
        modelRevision={modelRevision}
        active={active}
      />
    </div>
  );
}

function StatusLights({
  status,
  language,
}: {
  status: TaskStatus;
  language: Language;
}) {
  const steps =
    language === 'zh'
      ? [
          { number: '01', title: '解析尺寸与特征' },
          { number: '02', title: '生成软件指令' },
          { number: '03', title: '校验并执行' },
        ]
      : [
          { number: '01', title: 'Parse features' },
          { number: '02', title: 'Generate commands' },
          { number: '03', title: 'Validate and run' },
        ];

  const stateFor = (index: number) => {
    if (status === 'idle')
      return {
        label:
          language === 'zh'
            ? index === 2
              ? '等待'
              : '待命'
            : index === 2
              ? 'Waiting'
              : 'Ready',
        tone: 'off',
      } as const;
    if (status === 'running') {
      if (index === 0)
        return {
          label: language === 'zh' ? '完成' : 'Done',
          tone: 'done',
        } as const;
      if (index === 1)
        return {
          label: language === 'zh' ? '处理中' : 'Running',
          tone: 'active',
        } as const;
      return {
        label: language === 'zh' ? '等待' : 'Waiting',
        tone: 'off',
      } as const;
    }
    if (status === 'success')
      return {
        label: language === 'zh' ? '完成' : 'Done',
        tone: 'done',
      } as const;
    if (index < 2)
      return {
        label: language === 'zh' ? '完成' : 'Done',
        tone: 'done',
      } as const;
    return {
      label: language === 'zh' ? '错误' : 'Error',
      tone: 'error',
    } as const;
  };

  return (
    <div
      className="absolute bottom-6 left-7 z-10 flex overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)] shadow-[var(--shadow)]"
      aria-label={
        language === 'zh' ? '任务阶段指示灯' : 'Task stage indicators'
      }
    >
      {steps.map((step, index) => {
        const state = stateFor(index);
        const lampClass =
          state.tone === 'done'
            ? 'bg-[var(--signal)]'
            : state.tone === 'active'
              ? 'animate-pulse bg-[var(--signal)]'
              : state.tone === 'error'
                ? 'bg-[var(--danger)]'
                : 'bg-[var(--soft-text)]';
        return (
          <div
            key={step.number}
            className="flex min-w-[118px] items-center gap-2.5 border-r border-[var(--line)] px-3 py-2.5 last:border-r-0"
          >
            <span className={`size-2.5 shrink-0 rounded-full ${lampClass}`} />
            <span className="min-w-0">
              <span className="block font-mono text-[10px] tracking-[0.14em] text-[var(--soft-text)]">
                {step.number} / {state.label}
              </span>
              <span className="mt-0.5 block truncate text-xs text-[var(--text)]">
                {step.title}
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

type SpatialCommandPanelProps = {
  setPrompt: (value: string | ((current: string) => string)) => void;
  safeMode: boolean;
  language: Language;
  models: DesktopModel[];
  loadedModelIds: string[];
  modelDirectory: string;
  onLoadModel: (modelId: string) => void;
  onLoadAllModels: () => void;
};

function SpatialCommandPanel({
  setPrompt,
  safeMode,
  language,
  models,
  loadedModelIds,
  modelDirectory,
  onLoadModel,
  onLoadAllModels,
}: SpatialCommandPanelProps) {
  const [activeModelId, setActiveModelId] = useState('');
  const selectedModelId = models.some((model) => model.id === activeModelId)
    ? activeModelId
    : (loadedModelIds[0] ?? models[0]?.id ?? '');
  const allModelsLoaded =
    models.length > 0 && models.every((model) => loadedModelIds.includes(model.id));
  const [parameters, setParameters] = useState({
    boom: '12',
    arm: '-8',
    bucket: '18',
    slew: '0',
    track: '1850',
    scale: '100',
  });
  const relations =
    language === 'zh'
      ? [
          '将动臂绕主铰接轴向上旋转 12°。',
          '让斗杆末端与铲斗销轴保持同轴。',
          '保持左右履带关于车身中心面对称。',
          '将驾驶室约束在回转平台上方。',
          '锁定铲斗、斗杆与液压连杆的连接关系。',
        ]
      : [
          'Rotate the boom 12° upward around the main pivot.',
          'Keep the arm end coaxial with the bucket pin.',
          'Keep both tracks symmetric about the body center plane.',
          'Constrain the cab above the rotating platform.',
          'Lock the bucket, arm, and hydraulic linkage connections.',
        ];

  const insertText = (text: string) => {
    setPrompt((current) =>
      current.trim() ? `${current.trim()}\n${text}` : text,
    );
  };

  const writeParameters = () => {
    insertText(
      language === 'zh'
        ? `挖掘机构件参数：动臂 ${parameters.boom}°，斗杆 ${parameters.arm}°，铲斗 ${parameters.bucket}°，平台回转 ${parameters.slew}°，履带间距 ${parameters.track} mm，显示比例 ${parameters.scale}%。`
        : `Excavator parameters: boom ${parameters.boom}°, arm ${parameters.arm}°, bucket ${parameters.bucket}°, platform rotation ${parameters.slew}°, track spacing ${parameters.track} mm, display scale ${parameters.scale}%.`,
    );
  };

  const loadSelectedModel = () => {
    if (!selectedModelId) return;
    onLoadModel(selectedModelId);
  };

  return (
    <aside
      className="flex min-h-[700px] min-w-0 flex-col overflow-hidden border-b border-[var(--line)] bg-[var(--panel)] xl:border-r xl:border-b-0"
      aria-label={language === 'zh' ? '空间指令界面' : 'Spatial command panel'}
    >
      <div className="flex h-12 items-center justify-between border-b border-[var(--line)] px-4">
        <p className="font-mono text-xs tracking-[0.16em] text-[var(--signal)]">
          {language === 'zh' ? '空间指令' : 'Spatial Command'}
        </p>
        <span
          className={`size-1.5 rounded-full ${safeMode ? 'bg-[var(--signal)]' : 'bg-[#c68a45]'}`}
        />
      </div>

      <Tabs defaultValue="object" className="min-h-0 flex-1 gap-0">
        <TabsList
          variant="line"
          className="grid h-12 w-full grid-cols-3 gap-0 border-b border-[var(--line)] p-0"
        >
          <TabsTrigger
            value="object"
            className="h-12 rounded-none px-1 text-xs text-[var(--muted-text)] after:bg-[var(--signal)] group-data-horizontal/tabs:after:bottom-0 group-data-horizontal/tabs:after:h-[2px] data-active:text-[var(--signal)]"
          >
            {language === 'zh' ? '01 模型' : '01 Models'}
          </TabsTrigger>
          <TabsTrigger
            value="parameters"
            className="h-12 rounded-none px-1 text-xs text-[var(--muted-text)] after:bg-[var(--signal)] group-data-horizontal/tabs:after:bottom-0 group-data-horizontal/tabs:after:h-[2px] data-active:text-[var(--signal)]"
          >
            {language === 'zh' ? '02 构件' : '02 Parts'}
          </TabsTrigger>
          <TabsTrigger
            value="space"
            className="h-12 rounded-none px-1 text-xs text-[var(--muted-text)] after:bg-[var(--signal)] group-data-horizontal/tabs:after:bottom-0 group-data-horizontal/tabs:after:h-[2px] data-active:text-[var(--signal)]"
          >
            {language === 'zh' ? '03 空间' : '03 Space'}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="object" className="m-0 min-h-0 overflow-y-auto p-3">
          <div className="border border-[var(--line)] bg-[var(--workspace)]">
            {models.length ? (
              models.map((model) => {
                const active = selectedModelId === model.id;
                const loaded = loadedModelIds.includes(model.id);
                return (
                  <button
                    key={model.id}
                    type="button"
                    onClick={() => setActiveModelId(model.id)}
                    aria-pressed={active}
                    className={`flex w-full items-start gap-3 p-3 text-left transition-colors ${active ? 'bg-[var(--signal-soft)] shadow-[inset_3px_0_0_var(--signal)]' : 'hover:bg-[var(--raised)]'}`}
                  >
                    <span
                      className={`grid size-9 shrink-0 place-items-center border ${active ? 'border-[var(--signal)] text-[var(--signal)]' : 'border-[var(--line)] text-[var(--muted-text)]'}`}
                    >
                      <Cuboid className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-[var(--text)]">
                          {language === 'zh' ? model.nameZh : model.name}
                        </span>
                        {loaded ? (
                          <span className="flex shrink-0 items-center gap-1 text-[10px] text-[var(--signal)]">
                            <span className="size-1.5 rounded-full bg-[var(--signal)]" />
                            {language === 'zh' ? '已载入' : 'Loaded'}
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-1 block truncate font-mono text-[10px] text-[var(--muted-text)]">
                        {model.file}
                      </span>
                      <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-[var(--soft-text)]">
                        <span>{model.format}</span>
                        {model.objectCount !== undefined ? (
                          <span>
                            {language === 'zh'
                              ? `${model.objectCount} 个对象`
                              : `${model.objectCount} objects`}
                          </span>
                        ) : null}
                        {model.layerCount !== undefined ? (
                          <span>
                            {language === 'zh'
                              ? `${model.layerCount} 个图层`
                              : `${model.layerCount} layers`}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </button>
                );
              })
            ) : (
              <p className="p-4 text-xs leading-5 text-[var(--muted-text)]">
                {language === 'zh'
                  ? '目录中没有可读取的 3DM 模型。'
                  : 'No readable 3DM models were found.'}
              </p>
            )}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-px bg-[var(--line)]">
            <Button
              type="button"
              onClick={loadSelectedModel}
              disabled={!selectedModelId}
              className="h-10 rounded-none bg-[var(--signal)] px-2 text-xs text-[var(--primary-foreground)]"
            >
              <Cuboid className="size-4" />
              {language === 'zh'
                ? loadedModelIds.length === 1 &&
                  loadedModelIds[0] === selectedModelId
                  ? '重新加载所选'
                  : '加载所选'
                : loadedModelIds.length === 1 &&
                    loadedModelIds[0] === selectedModelId
                  ? 'Reload Selected'
                  : 'Load Selected'}
            </Button>
            <Button
              type="button"
              onClick={onLoadAllModels}
              disabled={!models.length}
              variant="outline"
              className="h-10 rounded-none border-0 bg-[var(--raised)] px-2 text-xs text-[var(--text)] hover:bg-[var(--signal-soft)]"
            >
              <Layers3 className="size-4" />
              {language === 'zh'
                ? allModelsLoaded
                  ? '重新加载全部'
                  : '加载全部'
                : allModelsLoaded
                  ? 'Reload All'
                  : 'Load All'}
            </Button>
          </div>
          <p className="mt-3 text-[10px] leading-5 text-[var(--soft-text)]">
            {language === 'zh'
              ? `模型目录：${modelDirectory || '正在读取…'}`
              : `Model directory: ${modelDirectory || 'Loading…'}`}
          </p>
        </TabsContent>

        <TabsContent
          value="parameters"
          className="m-0 min-h-0 overflow-y-auto p-4"
        >
          <p className="mb-4 text-xs leading-5 text-[var(--muted-text)]">
            {language === 'zh'
              ? '定义构件尺寸和特征。'
              : 'Define part dimensions and features.'}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <ParameterField
              label={language === 'zh' ? '动臂角 / °' : 'Boom angle / °'}
              value={parameters.boom}
              onChange={(value) =>
                setParameters((current) => ({ ...current, boom: value }))
              }
            />
            <ParameterField
              label={language === 'zh' ? '斗杆角 / °' : 'Arm angle / °'}
              value={parameters.arm}
              onChange={(value) =>
                setParameters((current) => ({ ...current, arm: value }))
              }
            />
            <ParameterField
              label={language === 'zh' ? '铲斗角 / °' : 'Bucket angle / °'}
              value={parameters.bucket}
              onChange={(value) =>
                setParameters((current) => ({ ...current, bucket: value }))
              }
            />
            <ParameterField
              label={language === 'zh' ? '回转角 / °' : 'Rotation / °'}
              value={parameters.slew}
              onChange={(value) =>
                setParameters((current) => ({ ...current, slew: value }))
              }
            />
            <ParameterField
              label={language === 'zh' ? '履带间距 / mm' : 'Track spacing / mm'}
              value={parameters.track}
              onChange={(value) =>
                setParameters((current) => ({ ...current, track: value }))
              }
            />
            <ParameterField
              label={language === 'zh' ? '显示比例 / %' : 'Display scale / %'}
              value={parameters.scale}
              onChange={(value) =>
                setParameters((current) => ({ ...current, scale: value }))
              }
            />
          </div>
          <Button
            variant="outline"
            onClick={writeParameters}
            className="mt-4 h-9 w-full rounded-lg border-[var(--signal)] bg-[var(--signal-soft)] text-xs text-[var(--text)] hover:bg-[var(--signal)] hover:text-[var(--primary-foreground)]"
          >
            {language === 'zh' ? '写入空间指令' : 'Add to command'}
          </Button>
        </TabsContent>

        <TabsContent value="space" className="m-0 min-h-0 overflow-y-auto p-4">
          <p className="mb-3 text-xs leading-5 text-[var(--muted-text)]">
            {language === 'zh'
              ? '选择关系并组合空间指令。'
              : 'Select relations to compose a spatial command.'}
          </p>
          <div className="space-y-2">
            {relations.map((relation) => (
              <button
                key={relation}
                onClick={() => insertText(relation)}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--raised)] px-3 py-2.5 text-left text-sm leading-5 text-[var(--text)] transition-colors hover:border-[var(--signal)] hover:bg-[var(--signal-soft)]"
              >
                {relation}
              </button>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-[var(--line)] font-mono text-[10px]">
            <span className="bg-[var(--panel)] p-2 text-[var(--soft-text)]">
              {language === 'zh' ? '参照 / 基准面' : 'Reference / Base plane'}
            </span>
            <span className="bg-[var(--panel)] p-2 text-[var(--soft-text)]">
              {language === 'zh' ? '坐标 / 世界坐标' : 'Coordinates / World'}
            </span>
            <span className="bg-[var(--panel)] p-2 text-[var(--soft-text)]">
              {language === 'zh' ? '方向 / 向上' : 'Direction / Up'}
            </span>
            <span className="bg-[var(--panel)] p-2 text-[var(--soft-text)]">
              {language === 'zh'
                ? '约束 / 保持关联'
                : 'Constraint / Preserve links'}
            </span>
          </div>
        </TabsContent>
      </Tabs>
    </aside>
  );
}

type ChatSidebarProps = {
  prompt: string;
  setPrompt: (value: string) => void;
  running: boolean;
  submit: () => void;
  targets: string;
  selectedCount: number;
  safeMode: boolean;
  jobId: string;
  latestLog: string;
  taskStatus: TaskStatus;
  language: Language;
  modelCount: number;
  objectCount: number;
};

function ChatSidebar({
  prompt,
  setPrompt,
  running,
  submit,
  targets,
  selectedCount,
  safeMode,
  jobId,
  latestLog,
  taskStatus,
  language,
  modelCount,
  objectCount,
}: ChatSidebarProps) {
  const statusLabel =
    taskStatus === 'running'
      ? language === 'zh'
        ? '正在处理模型指令'
        : 'Processing model command'
      : taskStatus === 'success'
        ? language === 'zh'
          ? '任务已进入安全队列'
          : 'Task added to safe queue'
        : taskStatus === 'error'
          ? language === 'zh'
            ? '任务需要检查'
            : 'Task needs review'
          : language === 'zh'
            ? '等待你的指令'
            : 'Waiting for your command';

  return (
    <aside
      className="flex min-h-[700px] min-w-0 flex-col overflow-hidden bg-[var(--panel)]"
      aria-label={language === 'zh' ? '阿迪对话侧栏' : 'Adify chat sidebar'}
    >
      <div className="flex h-12 items-center border-b border-[var(--line)] px-4">
        <div className="flex items-center justify-between gap-3">
          <p className="font-mono text-xs tracking-[0.16em] text-[var(--signal)]">
            {language === 'zh' ? '阿迪' : 'Adify'}
          </p>
          <span
            className={`size-2 rounded-full ${running ? 'animate-pulse bg-[var(--signal)]' : 'bg-[var(--soft-text)]'}`}
          />
        </div>
      </div>

      <div
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3"
        aria-live="polite"
      >
        <div className="max-w-[92%] rounded-xl rounded-tl-sm border border-[var(--line)] bg-[var(--raised)] px-3.5 py-3 text-sm leading-6 text-[var(--text)]">
          <p>
            {language === 'zh'
              ? `我是阿迪。已载入 ${modelCount} 个模型，你可以直接描述要旋转、约束或调整的部件。`
              : `I am Adify. ${modelCount} model${modelCount === 1 ? '' : 's'} loaded—describe the part you want to rotate, constrain, or adjust.`}
          </p>
          <p className="mt-2 font-mono text-[10px] text-[var(--soft-text)]">
            {language === 'zh'
              ? `${objectCount} 个对象`
              : `${objectCount} Objects`}
          </p>
        </div>

        <div className="ml-auto max-w-[92%] rounded-xl rounded-tr-sm bg-[var(--signal-soft)] px-3.5 py-3 text-sm leading-6 text-[var(--text)]">
          {language === 'zh' ? '当前目标：' : 'Current target: '}
          {targets}
        </div>

        <div className="mt-auto rounded-xl border border-[var(--line)] bg-[var(--workspace)] p-3">
          <div className="flex items-center justify-between gap-3 font-mono text-[10px] text-[var(--soft-text)]">
            <span>{statusLabel}</span>
            <span>
              {language === 'zh'
                ? `安全 / ${safeMode ? '开启' : '关闭'}`
                : `Safe / ${safeMode ? 'On' : 'Off'}`}
            </span>
          </div>
          <p
            className={`mt-2 text-xs leading-5 ${taskStatus === 'error' ? 'text-[var(--danger)]' : 'text-[var(--muted-text)]'}`}
          >
            {latestLog}
          </p>
          <p className="mt-2 truncate font-mono text-[9px] text-[var(--soft-text)]">
            {language === 'zh' ? '任务' : 'Job'} / {jobId}
          </p>
        </div>
      </div>

      <div className="border-t border-[var(--line)] bg-[var(--chrome)]">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2 font-mono text-[10px] text-[var(--soft-text)]">
          <span className="flex min-w-0 items-center gap-2">
            <Command className="size-3.5 shrink-0 text-[var(--signal)]" />
            <span className="truncate">
              {language === 'zh' ? '发送到' : 'Send to'} / {targets}
            </span>
          </span>
        </div>
        <Textarea
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          className="min-h-32 resize-none rounded-none border-0 bg-[var(--workspace)] px-4 py-3 text-sm leading-6 text-[var(--text)] shadow-none focus-visible:ring-0"
          placeholder={
            language === 'zh'
              ? '描述你希望创建或修改的模型……'
              : 'Describe the model you want to create or modify…'
          }
        />
        <div className="border-t border-[var(--line)] p-3">
          <Button
            onClick={submit}
            disabled={running || !prompt.trim() || selectedCount === 0}
            className="h-11 w-full rounded-lg bg-[var(--signal)] text-[var(--primary-foreground)] hover:brightness-95"
          >
            <Play className="size-4 fill-current" />
            {language === 'zh'
              ? running
                ? '正在解析空间关系'
                : '提交空间指令'
              : running
                ? 'Parsing spatial relations'
                : 'Submit command'}
          </Button>
        </div>
      </div>
    </aside>
  );
}

function ParameterField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="space-y-1.5 text-xs text-[var(--muted-text)]">
      <span>{label}</span>
      <Input
        type="number"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 rounded-lg border-[var(--line)] bg-[var(--raised)] font-mono text-[var(--text)] focus-visible:border-[var(--signal)] focus-visible:ring-0"
      />
    </label>
  );
}
