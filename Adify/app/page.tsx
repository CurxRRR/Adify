'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Rhino3dmLoader } from 'three/examples/jsm/loaders/3DMLoader.js';
import {
  ChevronDown,
  ChevronRight,
  CircleDot,
  Command,
  Cuboid,
  ExternalLink,
  Film,
  FolderInput,
  Image as ImageIcon,
  Layers3,
  LoaderCircle,
  Moon,
  Paperclip,
  Play,
  Plus,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Tag,
  Trash2,
  Triangle,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { assertJobCompleted } from '@/lib/job-result';
import { RhinoLiveView, useRhinoLive } from '@/components/rhino-live-view';
import { useBlenderLive } from '@/components/blender-live-view';
import { fitModelCamera } from '@/lib/model-framing';

const appCatalog = [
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
  {
    id: 'rhino',
    name: 'Rhino',
    detail: 'RhinoMCP 未检测',
    state: 'offline',
    icon: Triangle,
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
  requestId?: string;
  prompt: string;
  targets: string[];
  safeMode: boolean;
  blenderSession?: string;
  blenderModelFile?: string;
  rhinoSession?: string;
  rhinoModelFile?: string;
  references?: ModelingReference[];
};
type TaskStatus = 'idle' | 'running' | 'success' | 'error';
type Language = 'zh' | 'en';
type ChatSession = { id: string; software: string; title: string };
type ModelingReference = {
  id: string;
  name: string;
  kind: 'image' | 'video_frame';
  intent: 'all' | 'form' | 'material' | 'motion';
  imageUrl: string;
  timeSeconds?: number;
};
type SessionSnapshot = { jobId: string; taskStatus: TaskStatus; generatedCode: string; commandInput: ModelingJobInput | null; logs: LogEntry[] };
const CHAT_STORAGE_KEY = 'adify.chat-sessions.v1';
const MAX_SESSION_TURNS = 20;
type ModelContext = {
  registerTool: (
    tool: Record<string, unknown>,
    options?: { signal?: AbortSignal },
  ) => void | Promise<void>;
};

const BRIDGE_URL = 'http://127.0.0.1:8765';
const LEGACY_DEFAULT_PROMPT = '用 Blender 建一个两层现代别墅，包含落地窗、露台、泳池和庭院。';
const MAX_MODELING_REFERENCES = 8;

function mediaReady(element: HTMLImageElement | HTMLVideoElement, event: 'load' | 'loadeddata' | 'loadedmetadata') {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      element.removeEventListener(event, ready);
      element.removeEventListener('error', failed);
    };
    const ready = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error('无法读取参考媒体')); };
    const timer = window.setTimeout(failed, 15000);
    element.addEventListener(event, ready, { once: true });
    element.addEventListener('error', failed, { once: true });
  });
}

function referenceFrameDataUrl(source: CanvasImageSource, width: number, height: number) {
  const scale = Math.min(1, 1280 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('无法处理参考图像');
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  let imageUrl = canvas.toDataURL('image/jpeg', 0.82);
  if (imageUrl.length > 2_700_000) imageUrl = canvas.toDataURL('image/jpeg', 0.65);
  if (imageUrl.length > 2_700_000) throw new Error('参考图像压缩后仍超过 2 MB');
  return imageUrl;
}

async function imageReference(file: File): Promise<ModelingReference> {
  if (file.size > 12 * 1024 * 1024) throw new Error(`图片 ${file.name} 超过 12 MB`);
  const url = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    const loaded = mediaReady(image, 'load');
    image.src = url;
    await loaded;
    if (!image.naturalWidth || !image.naturalHeight) throw new Error(`图片 ${file.name} 无法解码`);
    return { id: crypto.randomUUID(), name: file.name, kind: 'image', intent: 'all', imageUrl: referenceFrameDataUrl(image, image.naturalWidth, image.naturalHeight) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function seekVideo(video: HTMLVideoElement, time: number) {
  const target = Math.max(0, Math.min(time, Math.max(0, video.duration - 0.01)));
  if (Math.abs(video.currentTime - target) < 0.001) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener('seeked', ready);
      video.removeEventListener('error', failed);
    };
    const ready = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error('无法读取视频关键帧')); };
    const timer = window.setTimeout(failed, 15000);
    video.addEventListener('seeked', ready, { once: true });
    video.addEventListener('error', failed, { once: true });
    video.currentTime = target;
  });
}

async function videoReferences(file: File): Promise<ModelingReference[]> {
  if (file.size > 80 * 1024 * 1024) throw new Error(`视频 ${file.name} 超过 80 MB`);
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    const metadataLoaded = mediaReady(video, 'loadedmetadata');
    video.src = url;
    await metadataLoaded;
    if (video.readyState < 2) await mediaReady(video, 'loadeddata');
    if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth || !video.videoHeight) throw new Error(`视频 ${file.name} 无法解码`);
    const times = video.duration < 1 ? [0] : [0.05, 0.35, 0.65, 0.95].map((ratio) => video.duration * ratio);
    const frames: ModelingReference[] = [];
    for (const time of times) {
      await seekVideo(video, time);
      frames.push({
        id: crypto.randomUUID(), name: file.name, kind: 'video_frame', intent: 'motion',
        imageUrl: referenceFrameDataUrl(video, video.videoWidth, video.videoHeight), timeSeconds: Math.round(time * 10) / 10,
      });
    }
    return frames;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function Home() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [language, setLanguage] = useState<Language>('zh');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
    secondaryLabel?: string;
    onSecondary?: () => void;
    tone?: 'danger' | 'signal';
  } | null>(null);
  const [selected, setSelected] = useState<string[]>(['blender']);
  const [safeMode, setSafeMode] = useState(true);
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [sessionBusy, setSessionBusy] = useState(false);
  const submissionInFlight = useRef(false);
  const [taskStatus, setTaskStatus] = useState<TaskStatus>('idle');
  const [modelRevision, setModelRevision] = useState(0);
  const [models, setModels] = useState<DesktopModel[]>([]);
  const [sessionModelFiles, setSessionModelFiles] = useState<Record<string, string[]>>({});
  const [sessionReferences, setSessionReferences] = useState<Record<string, ModelingReference[]>>({});
  const [previewModelFiles, setPreviewModelFiles] = useState<string[]>([]);
  const [referenceBusy, setReferenceBusy] = useState(false);
  const [libraryCollapsed, setLibraryCollapsed] = useState(false);
  const [modelDirectory, setModelDirectory] = useState('');
  const [launchingApps, setLaunchingApps] = useState<string[]>([]);
  const [bridgeOnline, setBridgeOnline] = useState(false);
  const [statuses, setStatuses] = useState<AppStatus[]>([]);
  const [jobId, setJobId] = useState('尚未提交');
  const [commandInput, setCommandInput] = useState<ModelingJobInput | null>(null);
  const [generatedCode, setGeneratedCode] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [conversations, setConversations] = useState<Record<string, { role: 'user' | 'assistant'; text: string }[]>>({});
  const [sessions, setSessions] = useState<ChatSession[]>(() => appCatalog.map((app) => ({ id: app.id, software: app.id, title: '' })));
  const [activeSessions, setActiveSessions] = useState<Record<string, string>>(() => Object.fromEntries(appCatalog.map((app) => [app.id, app.id])));
  const [activePlatformSessions, setActivePlatformSessions] = useState<Record<string, string>>({});
  const [sessionSnapshots, setSessionSnapshots] = useState<Record<string, SessionSnapshot>>({});
  const [sessionsReady, setSessionsReady] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const activeSessionId = activeSessions[selected[0]] || selected[0];
  const activeMessages = conversations[activeSessionId] || [];
  const activeTurnCount = activeMessages.filter((message) => message.role === 'user').length;
  const activeReferences = useMemo(() => sessionReferences[activeSessionId] || [], [sessionReferences, activeSessionId]);
  const sessionLimitReached = activeTurnCount >= MAX_SESSION_TURNS;
  const modelForFile = useCallback((file: string) => {
    const model = models.find(item => item.representations.some(representation => representation.file === file));
    const representation = model?.representations.find(item => item.file === file);
    return model && representation ? {
      ...model,
      file: representation.file,
      format: representation.formatLabel ?? representation.format,
      primaryRepresentationId: representation.id,
      available: representation.available,
      syncState: representation.syncState,
    } : undefined;
  }, [models]);
  const loadedModels = useMemo(() => (sessionModelFiles[activeSessionId] || [])
    .map(modelForFile)
    .filter((model): model is DesktopModel => Boolean(model)), [sessionModelFiles, activeSessionId, modelForFile]);
  const loadedModel = loadedModels[0] ?? null;
  const previewModels = useMemo(() => previewModelFiles
    .map(modelForFile)
    .filter((model): model is DesktopModel => Boolean(model)), [previewModelFiles, modelForFile]);
  const previewOnly = previewModelFiles.length > 0;
  const displayedModels = previewOnly ? previewModels : loadedModels;
  const displayedModel = displayedModels[0] ?? null;
  const [logs, setLogs] = useState<LogEntry[]>([
    { time: '--:--:--', tone: 'active', text: '正在检测本机桥接服务…' },
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          const validSessions = Array.isArray(saved.sessions) && saved.sessions.length > 0 && saved.sessions.every((session: ChatSession) => session && typeof session.id === 'string' && typeof session.title === 'string' && appCatalog.some((app) => app.id === session.software));
          const validMessages = saved.conversations && Object.values(saved.conversations).every((messages) => Array.isArray(messages) && messages.every((message) => message && ['user', 'assistant'].includes(message.role) && typeof message.text === 'string'));
          const validDrafts = saved.drafts && Object.values(saved.drafts).every((draft) => typeof draft === 'string');
          if (validSessions && validMessages && validDrafts) {
            const restored = saved.sessions as ChatSession[];
            const active = Object.fromEntries(appCatalog.map((app) => [app.id, restored.find((session) => session.software === app.id && session.id === saved.activeSessions?.[app.id])?.id || restored.find((session) => session.software === app.id)?.id || app.id]));
            const restoredDrafts = Object.fromEntries(Object.entries(saved.drafts as Record<string, string>).map(([id, draft]) => [id, draft === LEGACY_DEFAULT_PROMPT ? '' : draft]));
            setSessions([...restored, ...appCatalog.filter((app) => !restored.some((session) => session.software === app.id)).map((app) => ({ id: app.id, software: app.id, title: '' }))]);
            setActiveSessions(active);
            setDrafts(restoredDrafts);
            setConversations(saved.conversations);
            if (saved.sessionModelFiles && typeof saved.sessionModelFiles === 'object') {
              setSessionModelFiles(Object.fromEntries(Object.entries(saved.sessionModelFiles)
                .filter(([id, files]) => restored.some(session => session.id === id) && Array.isArray(files) && files.every(file => typeof file === 'string'))) as Record<string, string[]>);
            }
            setPrompt(restoredDrafts[active.blender] || '');
          }
        }
      } catch {
        setStorageWarning(true);
      }
      setSessionsReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!sessionsReady) return;
    const saveSessions = () => {
      try {
        window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify({ sessions, activeSessions, conversations, sessionModelFiles, drafts: { ...drafts, [activeSessionId]: prompt } }));
        setStorageWarning(false);
      } catch {
        setStorageWarning(true);
      }
    };
    const timer = window.setTimeout(saveSessions, 150);
    window.addEventListener('pagehide', saveSessions);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', saveSessions);
    };
  }, [sessionsReady, sessions, activeSessions, conversations, sessionModelFiles, drafts, activeSessionId, prompt]);

  const apps = useMemo(
    () =>
      appCatalog.map((app) => ({
        ...app,
        ...statuses.find((status) => status.id === app.id),
      })),
    [statuses],
  );
  const addLog = useCallback((tone: LogEntry['tone'], text: string) => {
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    setLogs((current) => [...current.slice(-7), { time, tone, text }]);
  }, []);

  const addReferenceFiles = async (files: File[]) => {
    if (referenceBusy || !files.length) return;
    const sessionId = activeSessionId;
    const remaining = MAX_MODELING_REFERENCES - (sessionReferences[sessionId]?.length || 0);
    if (remaining <= 0) {
      addLog('warn', language === 'zh' ? `每个会话最多 ${MAX_MODELING_REFERENCES} 张参考图` : `Each conversation supports up to ${MAX_MODELING_REFERENCES} reference images`);
      return;
    }
    setReferenceBusy(true);
    try {
      const created: ModelingReference[] = [];
      for (const file of files.slice(0, 4)) {
        const extension = file.name.split('.').pop()?.toLowerCase();
        const isImage = file.type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(extension || '');
        const isVideo = file.type.startsWith('video/') || ['mp4', 'webm'].includes(extension || '');
        if (!isImage && !isVideo) throw new Error(`不支持的参考文件：${file.name}`);
        const references = isImage ? [await imageReference(file)] : await videoReferences(file);
        created.push(...references.slice(0, remaining - created.length));
        if (created.length >= remaining) break;
      }
      const totalBytes = [...(sessionReferences[sessionId] || []), ...created]
        .reduce((sum, reference) => sum + Math.floor((reference.imageUrl.split(',')[1]?.length || 0) * 0.75), 0);
      if (totalBytes > 10 * 1024 * 1024) throw new Error(language === 'zh' ? '参考图像总大小超过 10 MB' : 'Reference images exceed 10 MB in total');
      setSessionReferences((current) => ({ ...current, [sessionId]: [...(current[sessionId] || []), ...created] }));
      addLog('good', language === 'zh' ? `已加入 ${created.length} 张视觉参考` : `Added ${created.length} visual references`);
    } catch (error) {
      addLog('warn', error instanceof Error ? error.message : language === 'zh' ? '参考媒体处理失败' : 'Failed to process reference media');
    } finally {
      setReferenceBusy(false);
    }
  };

  const removeReference = (id: string) => {
    setSessionReferences((current) => ({ ...current, [activeSessionId]: (current[activeSessionId] || []).filter((reference) => reference.id !== id) }));
  };

  const setReferenceIntent = (id: string, intent: ModelingReference['intent']) => {
    setSessionReferences((current) => ({
      ...current,
      [activeSessionId]: (current[activeSessionId] || []).map((reference) => reference.id === id ? { ...reference, intent } : reference),
    }));
  };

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
          loadedModel?.file.toLowerCase().endsWith(appId === 'rhino' ? '.3dm' : '.blend') ? loadedModel.file : undefined,
        );
        setActivePlatformSessions((current) => ({ ...current, [appId]: activeSessionId }));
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
    [activeSessionId, addLog, language, loadedModel, refreshStatus],
  );

  const createJob = useCallback(
    async (input: ModelingJobInput, progressCompletion?: Promise<DesktopJob>) => {
      setCommandInput({
        ...input,
        targets: [...input.targets],
        references: input.references?.map((reference) => ({ ...reference, imageUrl: '[visual reference omitted]' })),
      });
      setGeneratedCode('');
      type ModelingResult = { id?: string; status?: string; error?: string; code?: string; message?: string; modelFile?: string; objectCount?: number; layerCount?: number; executedCount?: number };
      const responseController = new AbortController();
      const submitRequest = async (): Promise<ModelingResult> => {
      if (window.modelingDesktop) {
        const backend = await window.modelingDesktop.getStatus();
        if (backend.mode !== 'rhino-mcp-loop') {
          throw new Error('当前窗口仍连接旧版后台，不能执行建模。请关闭旧窗口并重新打开Adify。');
        }
        return window.modelingDesktop.createJob(input);
      } else {
        const response = await fetch(`${BRIDGE_URL}/api/jobs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
          signal: responseController.signal,
        });
        const responseResult = (await response.json()) as ModelingResult;
        if (!response.ok)
          throw new Error(
            responseResult.error ||
              (language === 'zh' ? '任务提交失败' : 'Task submission failed'),
          );
        return responseResult;
      }
      };
      const submitted = submitRequest();
      const result = await (progressCompletion ? Promise.race([submitted, progressCompletion]) : submitted)
        .finally(() => responseController.abort());
      setJobId(result.id || '未知任务');
      if (result.status === 'error' || result.status === 'cancelled') throw new Error(result.message || '建模任务已停止');
      assertJobCompleted(result);
      setGeneratedCode(result.code || '');
      if (result.modelFile && window.modelingDesktop) {
        const target = input.targets.length === 1 ? input.targets[0] : undefined;
        if (target === 'blender' || target === 'rhino') {
          setActivePlatformSessions((current) => ({ ...current, [target]: activeSessionId }));
        }
        const generatedFile = result.modelFile;
        const objectCount = result.objectCount;
        const layerCount = result.layerCount;
        const catalog = await window.modelingDesktop.getModels();
        setModels(catalog.models);
        const created = catalog.models.find((item) => item.file === generatedFile);
        if (created) {
          setModels(catalog.models.map(model => model.file === created.file
            ? { ...model, objectCount: objectCount ?? model.objectCount, layerCount: layerCount ?? model.layerCount } : model));
          setSessionModelFiles(current => ({ ...current, [activeSessionId]: [created.file] }));
          setModelRevision((current) => current + 1);
        }
      }
      addLog(
        'good',
        language === 'zh'
          ? result.message || 'AI 建模方案已生成'
          : result.status === 'executed' ? 'RhinoMCP execution completed' : result.modelFile ? 'Rhino model generated' : 'AI modeling plan generated; not executed yet',
      );
      return result;
    },
    [addLog, language, activeSessionId],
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
      })
      .catch(() => {
        setModels([]);
      });
  }, []);

  const deleteModel = (modelId: string) => {
    const desktop = window.modelingDesktop;
    if (!desktop) return;
    const model = models.find((item) => item.id === modelId);
    if (!model) return;
    setConfirmRequest({
      title: language === 'zh' ? '删除模型' : 'Delete model',
      message:
        language === 'zh'
          ? `确定删除模型「${model.nameZh}」及其 ${model.representations.length} 个源文件？此操作无法恢复。`
          : `Delete model "${model.name}" and its ${model.representations.length} source file(s)? This cannot be undone.`,
      confirmLabel: language === 'zh' ? '删除' : 'Delete',
      onConfirm: async () => {
        try {
          await desktop.deleteModel(model.id);
          const catalog = await desktop.getModels();
          setModels(catalog.models);
          const deletedFiles = new Set(model.representations.map((item) => item.file));
          setSessionModelFiles(current => Object.fromEntries(Object.entries(current)
            .map(([id, files]) => [id, files.filter(file => !deletedFiles.has(file))])));
          setPreviewModelFiles((current) => current.filter((file) => !deletedFiles.has(file)));
          setModelRevision((current) => current + 1);
          addLog(
            'good',
            language === 'zh' ? `已删除模型「${model.nameZh}」` : `Deleted model "${model.name}"`,
          );
        } catch (error) {
          addLog(
            'warn',
            error instanceof Error
              ? error.message
              : language === 'zh'
                ? '删除模型失败'
                : 'Failed to delete model',
          );
        }
      },
    });
  };

  const previewLibraryModel = (modelId: string) => {
    const model = models.find(item => item.id === modelId);
    if (!model) return;
    setPreviewModelFiles([model.file]);
    setModelRevision(current => current + 1);
  };

  const importModel = async (targetModelId?: string) => {
    const desktop = window.modelingDesktop;
    if (!desktop?.importModel) {
      addLog('warn', language === 'zh' ? '导入模型需要重启桌面版' : 'Restart the desktop app to import models');
      return;
    }
    try {
      const imported = await desktop.importModel(targetModelId);
      if (imported.cancelled || !imported.file) return;
      const catalog = await desktop.getModels();
      setModels(catalog.models);
      setModelDirectory(catalog.directory);
      const model = catalog.models.find(item => item.id === imported.id)
        ?? catalog.models.find(item => item.representations.some(representation => representation.file === imported.file));
      if (!model) throw new Error(language === 'zh' ? '导入完成，但模型目录尚未刷新' : 'Imported, but the model library did not refresh');
      addLog('good', language === 'zh'
        ? targetModelId ? `已为「${model.nameZh}」附加源文件` : `已导入模型「${model.nameZh}」`
        : targetModelId ? `Attached a source file to "${model.name}"` : `Imported model "${model.name}"`);
      setPreviewModelFiles([model.file]);
      setModelRevision(current => current + 1);
    } catch (error) {
      addLog('warn', error instanceof Error ? error.message : language === 'zh' ? '模型导入失败' : 'Failed to import model');
    }
  };

  const updateModelMetadata = async (modelId: string, patch: DesktopModelPatch) => {
    const desktop = window.modelingDesktop;
    if (!desktop?.updateModel) throw new Error(language === 'zh' ? '模型元数据服务尚未就绪' : 'Model metadata service is unavailable');
    await desktop.updateModel(modelId, patch);
    const catalog = await desktop.getModels();
    setModels(catalog.models);
    addLog('good', language === 'zh' ? '模型信息已保存' : 'Model information saved');
  };

  useEffect(() => {
    const modelContext = (
      document as Document & { modelContext?: ModelContext }
    ).modelContext;
    if (!modelContext?.registerTool) return;
    const controller = new AbortController();
    Promise.resolve(
      modelContext.registerTool(
        {
          name: 'execute_modeling_job',
          title: '执行建模任务',
          description: 'Rhino 任务会通过 RhinoMCP 逐步创建或修改真实场景对象；其他软件返回建模方案。此操作会调用 AI 并改变 Rhino 场景。',
          inputSchema: {
            type: 'object',
            properties: {
              prompt: { type: 'string', minLength: 1, maxLength: 8000 },
              targets: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: ['blender', 'autocad', 'solidworks', 'rhino'],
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
            if (previewOnly) throw new Error('当前是只读预览，请先确认继续编辑');
            if (activeTurnCount >= MAX_SESSION_TURNS) throw new Error(`当前会话已达到 ${MAX_SESSION_TURNS} 轮上限，请新建会话后继续`);
            const blenderModelFile = task.targets.length === 1 && task.targets[0] === 'blender' && loadedModel?.file.toLowerCase().endsWith('.blend') ? loadedModel.file : undefined;
            const rhinoModelFile = task.targets.length === 1 && task.targets[0] === 'rhino' && loadedModel?.file.toLowerCase().endsWith('.3dm') ? loadedModel.file : undefined;
            return createJob({ ...task, references: activeReferences, blenderSession: activeSessionId, blenderModelFile, rhinoSession: activeSessionId, rhinoModelFile });
          },
        },
        { signal: controller.signal },
      ),
    ).catch(() => undefined);
    return () => controller.abort();
  }, [createJob, activeSessionId, activeTurnCount, activeReferences, loadedModel, previewOnly]);

  const applySessionSwitch = (software: string, id: string) => {
    setPreviewModelFiles([]);
    setDrafts((current) => ({ ...current, [activeSessionId]: prompt }));
    setSessionSnapshots((current) => ({ ...current, [activeSessionId]: { jobId, taskStatus, generatedCode, commandInput, logs } }));
    setSelected([software]);
    setActiveSessions((current) => ({ ...current, [software]: id }));
    setModelRevision(current => current + 1);
    setPrompt(drafts[id] || '');
    const snapshot = sessionSnapshots[id];
    setTaskStatus(snapshot?.taskStatus || 'idle');
    setJobId(snapshot?.jobId || '尚未提交');
    setGeneratedCode(snapshot?.generatedCode || '');
    setCommandInput(snapshot?.commandInput || null);
    setLogs(snapshot?.logs || [{ time: '--:--:--', tone: 'active', text: conversations[id]?.at(-1)?.text || (language === 'zh' ? '等待建模指令' : 'Waiting for a modeling command') }]);
  };

  const switchSession = (software: string, id: string) => {
    if (running || sessionBusy || referenceBusy || !sessionsReady || activeSessionId === id) return false;
    applySessionSwitch(software, id);
    return true;
  };

  const toggleApp = (id: string) => { void switchSession(id, activeSessions[id] || id); };

  const activateSessionForEditing = async (software: 'blender' | 'rhino', id: string) => {
    const desktop = window.modelingDesktop;
    const modelFile = sessionModelFiles[id]?.[0];
    if (!desktop?.activateSessionProject || !modelFile) {
      addLog('warn', language === 'zh' ? '当前会话还没有可继续编辑的工程文件' : 'This conversation does not have a project file to continue editing');
      return;
    }
    const currentSessionId = activeSessionId;
    setSessionBusy(true);
    try {
      const result = await desktop.activateSessionProject({
        software,
        sessionId: id,
        modelFile,
        currentSessionId,
        currentModelFile: sessionModelFiles[currentSessionId]?.[0],
      });
      setSessionModelFiles((current) => {
        const next = { ...current, [id]: [result.modelFile] };
        if (result.previousModelFile) next[currentSessionId] = [result.previousModelFile];
        return next;
      });
      setActivePlatformSessions((current) => ({ ...current, [software]: id }));
      if (currentSessionId === id) {
        setPreviewModelFiles([]);
        setModelRevision((current) => current + 1);
      } else {
        applySessionSwitch(software, id);
      }
      addLog('good', language === 'zh' ? `已唤醒建模平台并打开会话工程 ${result.modelFile}` : `Modeling platform opened session project ${result.modelFile}`);
      void refreshStatus();
    } catch (error) {
      addLog('warn', error instanceof Error ? error.message : language === 'zh' ? '无法打开会话工程' : 'Could not open the session project');
    } finally {
      setSessionBusy(false);
    }
  };

  const activateModelContinuation = async (model: DesktopModel, software: 'blender' | 'rhino', sourceSessionId: string, reuseCurrent: boolean) => {
    const desktop = window.modelingDesktop;
    if (!desktop?.activateSessionProject) {
      addLog('warn', language === 'zh' ? '继续编辑需要重启 Adify 桌面版' : 'Restart the Adify desktop app to continue editing');
      return;
    }
    const currentSessionId = activeSessionId;
    const targetSessionId = reuseCurrent ? currentSessionId : crypto.randomUUID();
    setSessionBusy(true);
    try {
      const result = await desktop.activateSessionProject({
        software,
        sessionId: targetSessionId,
        modelFile: model.file,
        currentSessionId,
        currentModelFile: sessionModelFiles[currentSessionId]?.[0],
      });
      if (!reuseCurrent) {
        const sourceHistory = conversations[sourceSessionId] || [];
        const userIndexes = sourceHistory.flatMap((message, index) => message.role === 'user' ? [index] : []);
        const inheritedHistory = sourceHistory.slice(userIndexes.length > 12 ? userIndexes.at(-12) : 0);
        const session = {
          id: targetSessionId,
          software,
          title: language === 'zh' ? `续编：${model.nameZh}` : `Continue: ${model.name}`,
        };
        setSessions((current) => [session, ...current]);
        setConversations((current) => ({ ...current, [targetSessionId]: inheritedHistory }));
        setDrafts((current) => ({ ...current, [targetSessionId]: '' }));
        setSessionReferences((current) => ({ ...current, [targetSessionId]: [...(current[sourceSessionId] || [])] }));
      }
      setSessionModelFiles((current) => {
        const next = { ...current, [targetSessionId]: [result.modelFile] };
        if (result.previousModelFile) next[currentSessionId] = [result.previousModelFile];
        return next;
      });
      setActivePlatformSessions((current) => ({ ...current, [software]: targetSessionId }));
      if (reuseCurrent) {
        setPreviewModelFiles([]);
        setModelRevision((current) => current + 1);
      } else {
        applySessionSwitch(software, targetSessionId);
      }
      addLog('good', language === 'zh' ? `已进入「${model.nameZh}」的编辑会话` : `Editing session ready for "${model.name}"`);
      void refreshStatus();
    } catch (error) {
      addLog('warn', error instanceof Error ? error.message : language === 'zh' ? '无法继续编辑模型' : 'Could not continue editing the model');
    } finally {
      setSessionBusy(false);
    }
  };

  const continueEditingModel = (modelId: string) => {
    if (running || sessionBusy || referenceBusy || !sessionsReady) return;
    const model = models.find((item) => item.id === modelId);
    if (!model) return;
    const software = model.file.toLowerCase().endsWith('.blend') ? 'blender' : 'rhino';
    const owner = sessions.find((session) => session.software === software && sessionModelFiles[session.id]?.includes(model.file));
    const reuseCurrent = !owner && selected[0] === software && !loadedModel;
    setConfirmRequest({
      title: language === 'zh' ? '继续编辑模型' : 'Continue editing model',
      message: owner
        ? language === 'zh'
          ? `「${model.nameZh}」来自会话「${owner.title || '新会话'}」。你可以回到原会话，或创建一个继承其最近 12 轮历史的续编会话。`
          : `"${model.name}" belongs to "${owner.title || 'New conversation'}". Return to it, or create a continuation with its latest 12 turns.`
        : language === 'zh'
          ? `「${model.nameZh}」没有可恢复的原会话。确认后将把它接入${reuseCurrent ? '当前会话' : '一个继承当前最近历史的新会话'}继续编辑。`
          : `No original conversation was found for "${model.name}". It will continue in ${reuseCurrent ? 'the current conversation' : 'a new conversation inheriting the recent history'}.`,
      confirmLabel: owner ? language === 'zh' ? '回到原会话' : 'Return to Original' : language === 'zh' ? '确认继续编辑' : 'Continue editing',
      onConfirm: () => {
        if (owner && !window.modelingDesktop?.activateSessionProject) {
          addLog('warn', language === 'zh' ? '恢复模型会话需要重启 Adify 桌面版' : 'Restart the Adify desktop app to restore the model conversation');
        } else if (owner) void activateSessionForEditing(software, owner.id);
        else void activateModelContinuation(model, software, activeSessionId, reuseCurrent);
      },
      secondaryLabel: owner ? language === 'zh' ? '创建续编会话' : 'Create Continuation' : undefined,
      onSecondary: owner ? () => { void activateModelContinuation(model, software, owner.id, false); } : undefined,
      tone: 'signal',
    });
  };

  const newSession = () => {
    if (running || sessionBusy || referenceBusy || !sessionsReady) return;
    const session = { id: crypto.randomUUID(), software: selected[0], title: '' };
    setSessions((current) => [session, ...current]);
    applySessionSwitch(session.software, session.id);
    addLog('active', language === 'zh'
      ? `已创建空白会话；提交第一条建模指令后才会启动 ${session.software === 'rhino' ? 'Rhino' : 'Blender'}`
      : `Blank conversation created; ${session.software === 'rhino' ? 'Rhino' : 'Blender'} will launch after the first modeling command is submitted`);
  };

  const deleteSession = (id: string) => {
    if (running || sessionBusy || referenceBusy || !sessionsReady) return;
    const session = sessions.find((item) => item.id === id);
    if (!session) return;
    const isDefault = id === session.software;
    setConfirmRequest({
      title: language === 'zh' ? '删除会话' : 'Delete conversation',
      message: isDefault
        ? language === 'zh'
          ? `确定清空会话「${session.title || '新会话'}」？这是软件的默认会话，删除后将重置为空白会话。`
          : `Clear the conversation "${session.title || 'New conversation'}"? It is the software's default conversation and will be reset to empty.`
        : language === 'zh'
          ? `确定删除会话「${session.title || '新会话'}」？该会话的对话记录将一并清除。`
          : `Delete the conversation "${session.title || 'New conversation'}"? Its messages will be cleared.`,
      confirmLabel: language === 'zh'
        ? isDefault
          ? '清空'
          : '删除'
        : isDefault
          ? 'Clear'
          : 'Delete',
      onConfirm: () => {
        setSessionModelFiles(current => {
          const next = { ...current };
          delete next[id];
          return next;
        });
        setSessionReferences((current) => {
          const next = { ...current };
          if (isDefault) next[id] = [];
          else delete next[id];
          return next;
        });
        if (isDefault) {
          setConversations((current) => {
            const next = { ...current };
            next[id] = [];
            return next;
          });
          setDrafts((current) => {
            const next = { ...current };
            next[id] = '';
            return next;
          });
          setSessionSnapshots((current) => {
            const next = { ...current };
            delete next[id];
            return next;
          });
          setSessions((current) => current.map((item) => item.id === id ? { ...item, title: '' } : item));
          if (activeSessionId === id) {
            setPrompt('');
            setTaskStatus('idle');
            setJobId('尚未提交');
            setGeneratedCode('');
            setCommandInput(null);
            setLogs([{ time: '--:--:--', tone: 'active', text: language === 'zh' ? '会话已清空，等待建模指令' : 'Conversation cleared, waiting for a modeling command' }]);
          }
          return;
        }
        setSessions((current) => current.filter((item) => item.id !== id));
        setConversations((current) => {
          const next = { ...current };
          delete next[id];
          return next;
        });
        setDrafts((current) => {
          const next = { ...current };
          delete next[id];
          return next;
        });
        setSessionSnapshots((current) => {
          const next = { ...current };
          delete next[id];
          return next;
        });
        if (activeSessionId === id) void switchSession(session.software, session.software);
      },
    });
  };

  const submit = async () => {
    if (submissionInFlight.current || sessionBusy || referenceBusy || previewOnly || sessionLimitReached || !prompt.trim() || selected.length === 0 || !sessionsReady) return;
    submissionInFlight.current = true;
    setRunning(true);
    setJobId('尚未提交');
    setTaskStatus('running');
    const requestId = crypto.randomUUID();
    const sessionId = activeSessionId;
    setSessions((current) => current.map((session) => session.id === sessionId && !session.title ? { ...session, title: prompt.trim().slice(0, 28) } : session));
    let lastSequence = 0;
    let finished = false;
    let previewFile = '';
    let completeFromProgress: (job: DesktopJob) => void = () => {};
    const progressCompletion = new Promise<DesktopJob>(resolve => { completeFromProgress = resolve; });
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const query = { requestId, afterSequence: lastSequence };
        const { jobs } = window.modelingDesktop
          ? await window.modelingDesktop.getJobs(query)
          : await fetch(`${BRIDGE_URL}/api/jobs?requestId=${requestId}&afterSequence=${lastSequence}`, { signal: AbortSignal.timeout(5000) }).then((response) => response.json()) as { jobs: DesktopJob[] };
        if (finished) return;
        const job = jobs.find((item) => item.requestId === requestId);
        if (!job) return;
        setJobId(job.id);
        if (['executed', 'planned', 'built', 'error', 'cancelled'].includes(job.status)) completeFromProgress(job);
        if (job.modelFile && previewFile !== job.modelFile && window.modelingDesktop) {
          try {
            const catalog = await window.modelingDesktop.getModels();
            if (finished) return;
            setModels(catalog.models);
            const created = catalog.models.find(model => model.file === job.modelFile);
            if (created && previewFile !== created.file) {
              previewFile = created.file;
              setSessionModelFiles(current => ({ ...current, [sessionId]: [created.file] }));
              setModelRevision(current => current + 1);
            }
          } catch { /* Retry discovering the new file on the next progress update. */ }
        }
        if (finished) return;
        if (job.code) setGeneratedCode(job.code);
        for (const event of job.events || []) {
          if (event.sequence <= lastSequence) continue;
          addLog(event.phase === 'tool-error' || event.phase === 'uncertain' ? 'warn' : 'active', `[${event.sequence}] ${event.text}`);
          lastSequence = event.sequence;
        }
      } catch { /* A failed progress read must not resubmit the modeling job. */ }
      finally { if (!finished) pollTimer = setTimeout(() => void poll(), 400); }
    };
    void poll();
    setConversations((current) => ({ ...current, [sessionId]: [...(current[sessionId] || []), { role: 'user', text: prompt.trim() }] }));
    addLog(
      'active',
      language === 'zh' ? '正在验证建模指令…' : 'Validating model command…',
    );
    try {
      const blenderModelFile = selected.length === 1 && selected[0] === 'blender' && loadedModel?.file.toLowerCase().endsWith('.blend') ? loadedModel.file : undefined;
      const rhinoModelFile = selected.length === 1 && selected[0] === 'rhino' && loadedModel?.file.toLowerCase().endsWith('.3dm') ? loadedModel.file : undefined;
      const submitted = createJob({ requestId, prompt: prompt.trim(), targets: selected, safeMode, references: activeReferences, blenderSession: sessionId, blenderModelFile, rhinoSession: sessionId, rhinoModelFile }, progressCompletion);
      setPrompt('');
      const result = await submitted;
      setConversations((current) => ({ ...current, [sessionId]: [...(current[sessionId] || []), { role: 'assistant', text: result.message || 'AI 方案已生成' }] }));
      setTaskStatus('success');
    } catch (error) {
      setTaskStatus('error');
      setConversations((current) => ({ ...current, [sessionId]: [...(current[sessionId] || []), { role: 'assistant', text: error instanceof Error ? error.message : '建模失败，请重试' }] }));
      addLog(
        'warn',
        error instanceof Error
          ? error.message
          : language === 'zh'
            ? '任务提交失败'
            : 'Task submission failed',
      );
    } finally {
      finished = true;
      window.clearTimeout(pollTimer);
      submissionInFlight.current = false;
      setRunning(false);
      if (window.modelingDesktop) {
        void window.modelingDesktop.getModels().then(catalog => setModels(catalog.models)).catch(() => undefined);
      }
    }
  };

  const stopJob = async () => {
    if (!running || !jobId.startsWith('JOB-')) return;
    try {
      const result = window.modelingDesktop
        ? await window.modelingDesktop.cancelJob(jobId)
        : await fetch(`${BRIDGE_URL}/api/jobs/${jobId}/cancel`, { method: 'POST', signal: AbortSignal.timeout(5000) }).then((response) => response.json()) as { cancelled: boolean };
      if (result.cancelled) addLog('warn', '已请求停止，后续操作不会继续执行；已有对象和文件保留。');
    } catch {
      addLog('warn', '停止请求未确认，请检查桥接连接后重试。');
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

  const workspaceActions = (
    <div className="relative flex items-center gap-2">
          <span className="flex items-center gap-1 text-[10px] text-[var(--muted-text)]">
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
            className="flex h-7 items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--raised)] px-2 text-[11px] text-[var(--text)] transition-colors hover:bg-[var(--signal-soft)]"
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
  );

  return (
    <main
      className={`theme-${theme} h-screen overflow-hidden bg-[var(--app-bg)] text-[var(--text)] transition-colors duration-300`}
    >
      <header className="adify-titlebar flex h-7 items-stretch border-b border-[var(--line)] bg-[#202020] pl-0 pr-36 text-[#ededed]">
        <div className="flex items-center">
          <div className="grid h-full w-7 shrink-0 place-items-center bg-[#cef20d]">
            {/* oxlint-disable-next-line next/no-img-element -- Local SVG in the Electron renderer needs no image server. */}
            <img src="./adify-logo.svg" alt="" aria-hidden="true" className="size-4" />
          </div>
          <h1 className="px-2 text-xs font-medium tracking-wide">
            Adify
          </h1>
        </div>
      </header>

      <div className={`grid h-[calc(100vh-1.75rem)] min-h-0 ${libraryCollapsed ? 'grid-cols-[minmax(0,1fr)_24px_316px]' : 'grid-cols-[minmax(0,1fr)_260px_316px]'}`}>
        <section className="relative min-w-0 overflow-hidden border-r border-[var(--line)] bg-[var(--workspace)]">
          <ModelPreview
            taskStatus={taskStatus}
            sessionBusy={sessionBusy || referenceBusy}
            apps={apps}
            selected={selected}
            toggleApp={toggleApp}
            safeMode={safeMode}
            setSafeMode={setSafeMode}
            theme={theme}
            language={language}
            modelRevision={modelRevision}
            modelFiles={displayedModels.map((model) => model.file)}
            model={displayedModel}
            previewOnly={previewOnly}
            platformActive={activePlatformSessions[selected[0]] === activeSessionId}
            launchApp={launchApp}
            launchingApps={launchingApps}
            commandInput={commandInput}
            generatedCode={generatedCode}
            logs={logs}
          />
        </section>

          <ModelLibraryPanel
            language={language}
            models={models}
            loadedModelIds={loadedModels.map((model) => model.id)}
            selectedModelId={displayedModel?.id || ''}
            modelDirectory={modelDirectory}
            onPreviewModel={previewLibraryModel}
            onContinueEditing={continueEditingModel}
            editingDisabled={running || sessionBusy || referenceBusy || !sessionsReady}
            previewOnly={previewOnly}
            onExitPreview={() => {
              setPreviewModelFiles([]);
              setModelRevision((current) => current + 1);
            }}
            onImportModel={() => void importModel()}
            onAttachSource={(modelId) => void importModel(modelId)}
            onUpdateModel={updateModelMetadata}
            onLoadAllModels={() => {
              const rhinoFiles = models.flatMap(model => {
                const representation = model.representations.find(item => item.available && item.format === '3dm');
                return representation ? [representation.file] : [];
              });
              if (!rhinoFiles.length) return;
              setPreviewModelFiles(rhinoFiles);
              setModelRevision((current) => current + 1);
            }}
            onDeleteModel={deleteModel}
            collapsed={libraryCollapsed}
            onToggleCollapsed={() => setLibraryCollapsed((current) => !current)}
          />

        <ChatSidebar
          headerActions={workspaceActions}
          executionTrace={generatedCode}
          stopJob={stopJob}
          activeSoftware={selected[0]}
          onSelectSoftware={toggleApp}
          messages={activeMessages}
          sessions={sessions.filter((session) => session.software === selected[0])}
          activeSessionId={activeSessionId}
          onNewSession={newSession}
          onDeleteSession={(id) => deleteSession(id)}
          onSelectSession={(id) => { void switchSession(selected[0], id); }}
          sessionsReady={sessionsReady}
          storageWarning={storageWarning}
          prompt={prompt}
          setPrompt={setPrompt}
          running={running}
          sessionBusy={sessionBusy || referenceBusy}
          references={activeReferences}
          referenceBusy={referenceBusy}
          onAddReferences={addReferenceFiles}
          onRemoveReference={removeReference}
          onSetReferenceIntent={setReferenceIntent}
          previewOnly={previewOnly}
          turnCount={activeTurnCount}
          maxTurns={MAX_SESSION_TURNS}
          limitReached={sessionLimitReached}
          submit={submit}
          targets={targetNames}
          selectedCount={selected.length}
          jobId={jobId}
          language={language}
        />
      </div>
      {confirmRequest ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label={confirmRequest.title}
            className="w-[30rem] max-w-[calc(100vw-2rem)] border border-[var(--line)] bg-[var(--popover)] p-4 shadow-[var(--shadow)]"
          >
            <p className="text-xs font-medium text-[var(--text)]">
              {confirmRequest.title}
            </p>
            <p className="mt-2 text-xs leading-5 text-[var(--muted-text)]">
              {confirmRequest.message}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRequest(null)}
                className="h-9 rounded-none border border-[var(--line)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] transition-colors hover:bg-[var(--raised)]"
              >
                {language === 'zh' ? '取消' : 'Cancel'}
              </button>
              {confirmRequest.secondaryLabel && confirmRequest.onSecondary ? (
                <button
                  type="button"
                  onClick={() => {
                    const action = confirmRequest.onSecondary;
                    setConfirmRequest(null);
                    action?.();
                  }}
                  className="h-9 rounded-none border border-[var(--line)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] transition-colors hover:border-[var(--signal)] hover:text-[var(--signal)]"
                >
                  {confirmRequest.secondaryLabel}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  const action = confirmRequest.onConfirm;
                  setConfirmRequest(null);
                  action();
                }}
                className={`h-9 rounded-none border bg-[var(--panel)] px-3 text-xs transition-colors hover:text-[var(--primary-foreground)] ${confirmRequest.tone === 'signal' ? 'border-[var(--signal)] text-[var(--signal)] hover:bg-[var(--signal)]' : 'border-[var(--danger)] text-[var(--danger)] hover:bg-[var(--danger)]'}`}
              >
                {confirmRequest.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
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
  sessionBusy: boolean;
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
  previewOnly: boolean;
  platformActive: boolean;
  launchApp: (appId: 'rhino' | 'blender') => void;
  launchingApps: string[];
  commandInput: ModelingJobInput | null;
  generatedCode: string;
  logs: LogEntry[];
};

function ModelPreview({
  taskStatus,
  sessionBusy,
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
  previewOnly,
  platformActive,
  launchApp,
  launchingApps,
  commandInput,
  generatedCode,
  logs,
}: ModelPreviewProps) {
  const liveRhino = !previewOnly && platformActive && selected[0] === 'rhino';
  const liveBlender = !liveRhino && Boolean(model?.file.toLowerCase().endsWith('.blend'));
  const rhinoLive = useRhinoLive(liveRhino, taskStatus === 'running');
  const blenderLive = useBlenderLive(liveBlender ? model?.file : undefined);
  const { snapshot, status: syncStatus } = liveRhino
    ? rhinoLive
    : liveBlender
      ? blenderLive
      : { snapshot: undefined, status: '' };
  const liveSource = liveRhino ? 'rhino' : liveBlender ? 'blender' : undefined;
  const liveGeometry = Boolean(liveSource);
  const [views, setViews] = useState<CameraPreset[]>([
    { id: 'view-01', direction: 'left', useDirectionName: true },
    { id: 'view-02', direction: 'top', useDirectionName: true },
    { id: 'view-03', direction: 'front', useDirectionName: true },
  ]);
  const [activeViewId, setActiveViewId] = useState('view-01');
  const [creatingView, setCreatingView] = useState(false);
  const [viewsCollapsed, setViewsCollapsed] = useState(false);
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
      className="relative size-full min-h-0 overflow-hidden bg-[var(--workspace)]"
      data-camera-view={activeView.direction}
    >
      <div className="pointer-events-none absolute top-0 left-0 z-20 flex h-5 items-center gap-1 border-r border-b border-[var(--signal)] bg-[var(--signal)] px-[2px] text-[11px] font-medium text-[var(--primary-foreground)]">
        <span>{language === 'zh' ? '零' : '00'}</span>
        <span>{previewOnly ? language === 'zh' ? '只读预览' : 'Read-only Preview' : language === 'zh' ? '自由窗口' : 'Free View'}</span>
      </div>

      <div
        className="no-scrollbar absolute top-0 right-40 left-24 z-20 flex items-center overflow-x-auto"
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
              className={`flex h-5 shrink-0 overflow-hidden border border-t-0 text-[11px] transition-colors ${active ? 'border-[var(--signal)] bg-[var(--signal-soft)] text-[var(--text)]' : 'border-[var(--line)] bg-[var(--panel)] text-[var(--muted-text)]'}`}
            >
              <button
                type="button"
                disabled={sessionBusy}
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
                className="flex items-center gap-1.5 px-2 transition-colors hover:bg-[var(--raised)] disabled:opacity-50"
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
                  disabled={launching || sessionBusy}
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
        <div
          className="flex h-5 shrink-0 items-center gap-2 border border-t-0 border-[var(--line)] bg-[var(--panel)] px-2 text-[10px] text-[var(--muted-text)]"
          title={language === 'zh' ? '保护任务开始前已有的 Rhino 对象和 Grasshopper 画布' : 'Protect Rhino objects and Grasshopper canvases that existed before this task'}
        >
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

      <div className={`absolute inset-0 ${viewsCollapsed ? 'right-1.5' : 'right-40'}`}>
        {liveSource ? <RhinoLiveView key={liveSource === 'blender' ? model?.file ?? 'blender-live' : 'rhino-live'} source={liveSource} snapshot={snapshot} theme={theme} cameraView={activeView.direction} /> : <InteractiveModel
          key={modelRevision}
          cameraView={activeView.direction}
          theme={theme}
          language={language}
          modelFiles={modelFiles}
          modelRevision={modelRevision}
        />}
      </div>

      {!viewsCollapsed ? (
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
                className={`group relative min-h-32 flex-1 overflow-hidden border-b border-[var(--line)] text-left transition-colors ${active ? 'bg-[var(--signal-soft)]' : 'bg-[var(--panel)] hover:bg-[var(--raised)]'}`}
              >
                {liveSource ? <RhinoLiveView key={`${liveSource}-${model?.file ?? 'live'}-${item.id}`} source={liveSource} snapshot={snapshot} theme={theme} cameraView={item.direction} interactive={false} /> : <ViewThumbnail
                  view={item.direction}
                  active={active}
                  theme={theme}
                  modelFiles={modelFiles}
                  modelRevision={modelRevision}
                />}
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
          className="h-11 shrink-0 border-t border-[var(--line)] text-xs text-[var(--muted-text)] transition-colors hover:bg-[var(--raised)] hover:text-[var(--text)]"
        >
          {language === 'zh' ? '＋ 新建视角' : '+ New View'}
        </button>
      </div>
      ) : null}
      <button
        type="button"
        onClick={() => setViewsCollapsed((current) => !current)}
        aria-expanded={!viewsCollapsed}
        aria-label={
          language === 'zh'
            ? viewsCollapsed
              ? '展开视角栏'
              : '收起视角栏'
            : viewsCollapsed
              ? 'Expand view panel'
              : 'Collapse view panel'
        }
        className="absolute inset-y-0 right-0 z-30 w-1.5 border-x border-[var(--line)] bg-[var(--panel)] transition-colors hover:bg-[var(--signal-soft)]"
      />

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

      <div className="pointer-events-none absolute bottom-24 left-7 z-10 font-mono text-[10px] leading-5 text-[var(--soft-text)]">
        {liveGeometry ? <>
          <p>{syncStatus}</p>
          <p>文档 / {snapshot?.name || (liveRhino ? '等待 Rhino 文档' : '等待 Blender 文档')}</p>
          <p>对象 / {snapshot?.objects.length ?? 0} · 单位 / {snapshot?.units || '—'}</p>
          {snapshot && snapshot.skipped.length > 0 && <p className="text-[var(--danger)]">{snapshot.skipped.length} 个对象未显示（不支持的类型或显示容量限制）</p>}
        </> : <>
        <p>
          {language === 'zh'
            ? `对象 / ${modelFiles.length > 1 ? `全部模型（${modelFiles.length}）` : (model?.nameZh ?? '待创建模型')}`
            : `Object / ${modelFiles.length > 1 ? `All Models (${modelFiles.length})` : (model?.name ?? 'No model yet')}`}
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
        </>}
      </div>
      <div className={`pointer-events-none absolute bottom-6 z-10 text-right font-mono text-[10px] leading-5 text-[var(--soft-text)] ${viewsCollapsed ? 'right-5' : 'right-44'}`}>
        <p>
          {liveRhino ? 'Rhino 当前文档 / 实时同步' : liveBlender ? 'Blender 任务文档 / 本地同步' : language === 'zh' ? '工作区模型 / 本地' : 'Workspace Model / Local'}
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
                  ? '任务已完成'
                  : '模型已就绪'
            : taskStatus === 'error'
              ? 'Check Failed'
              : taskStatus === 'running'
                ? 'Analysing'
                : taskStatus === 'success'
                  ? 'Task Complete'
                  : 'Geometry Ready'}
        </p>
      </div>
      <section
        className="pointer-events-none absolute top-16 left-7 z-[5] flex w-[30rem] min-w-0 select-none flex-col overflow-hidden opacity-25 bottom-40"
        aria-label={language === 'zh' ? 'AI 指令过程' : 'AI command trace'}
      >
        <div className="flex h-8 shrink-0 items-center gap-4 text-xs">
          <span className="font-medium text-[var(--text)]">{language === 'zh' ? 'AI 指令过程' : 'AI command trace'}</span>
          <span className="font-mono text-[var(--muted-text)]">{generatedCode ? 'CODE / LOG' : 'JSON / LOG'}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden font-mono text-xs leading-5">
          <pre className="whitespace-pre-wrap break-all text-[var(--signal)]"><code>{generatedCode || (commandInput
            ? JSON.stringify(commandInput, null, 2)
            : language === 'zh'
              ? '// 等待提交指令，提交后在此展示请求参数。'
              : '// Submit a command to inspect its request parameters.')}</code></pre>
          <div role="log" aria-live="polite" aria-relevant="additions" className="mt-3 pt-2">
            {logs.map((entry, index) => (
              <p key={`${entry.time}-${index}`} className={`whitespace-pre-wrap break-words ${entry.tone === 'warn' ? 'text-[var(--danger)]' : 'text-[var(--muted-text)]'}`}>
                <span className="select-none">[{entry.time}] </span>{entry.text}
              </p>
            ))}
          </div>
          <p className="mt-2 text-[var(--soft-text)]">{language === 'zh' ? '// MCP 实时工具调用与结果' : '// Live MCP tool calls and results'}</p>
        </div>
      </section>
      {taskStatus === 'running' ? (
        <div className="model-scan pointer-events-none absolute inset-x-0 h-px bg-[var(--signal)]" />
      ) : null}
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
    let displayedModel: THREE.Object3D | null = null;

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
      camera.up.set(0, 1, 0);
      if (cameraView === 'top' || cameraView === 'bottom') {
        camera.up.set(0, 0, cameraView === 'top' ? -1 : 1);
      }
      const direction = interactive && displayedModel
        ? camera.position.clone().sub(controls!.target)
        : cameraDirections[cameraView];
      const framing = fitModelCamera(camera, bounds, direction, interactive ? 1.12 : 1.35);
      if (!framing) return;
      fittedDistance = framing.distance;
      displayedModel = model;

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
      if (displayedModel) fitCamera(displayedModel);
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
      {modelFiles.length > 0 && <ExcavatorFallback
        view={cameraView}
        compact={!interactive}
        language={language}
      />}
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

type ModelLibraryPanelProps = {
  language: Language;
  models: DesktopModel[];
  loadedModelIds: string[];
  selectedModelId: string;
  modelDirectory: string;
  onPreviewModel: (modelId: string) => void;
  onContinueEditing: (modelId: string) => void;
  editingDisabled: boolean;
  previewOnly: boolean;
  onExitPreview: () => void;
  onImportModel: () => void;
  onAttachSource: (modelId: string) => void;
  onUpdateModel: (modelId: string, patch: DesktopModelPatch) => Promise<void>;
  onLoadAllModels: () => void;
  onDeleteModel: (modelId: string) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
};

function ModelLibraryPanel({
  language,
  models,
  loadedModelIds,
  selectedModelId,
  modelDirectory,
  onPreviewModel,
  onContinueEditing,
  editingDisabled,
  previewOnly,
  onExitPreview,
  onImportModel,
  onAttachSource,
  onUpdateModel,
  onLoadAllModels,
  onDeleteModel,
  collapsed,
  onToggleCollapsed,
}: ModelLibraryPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState('all');
  const [expandedModelId, setExpandedModelId] = useState('');
  const domains = useMemo(() => [...new Set(models.map(model => model.domain))].sort(), [models]);
  const sortedModels = useMemo(() => {
    const group = (name: string) => (/^[a-zA-Z0-9]/.test(name) ? 0 : 1);
    const collation = language === 'zh' ? 'zh' : 'en';
    const query = searchQuery.trim().toLocaleLowerCase();
    return models.filter(model => {
      if (domainFilter !== 'all' && model.domain !== domainFilter) return false;
      if (!query) return true;
      return [
        model.name, model.nameZh, model.domain, model.kind,
        ...model.tags, ...model.collections, ...model.representations.map(item => item.file),
      ].some(value => value.toLocaleLowerCase().includes(query));
    }).sort((left, right) => {
      const leftName = language === 'zh' ? left.nameZh : left.name;
      const rightName = language === 'zh' ? right.nameZh : right.name;
      const order = group(leftName) - group(rightName);
      return order !== 0 ? order : leftName.localeCompare(rightName, collation);
    });
  }, [domainFilter, language, models, searchQuery]);
  const rhinoModels = models.filter(model => model.representations.some(item => item.available && item.format === '3dm'));
  const continueSelectedModel = () => {
    if (!selectedModelId) return;
    onContinueEditing(selectedModelId);
  };

  if (collapsed) {
    return (
      <aside
        className="flex h-[calc(100vh-1.75rem)] min-h-0 min-w-0 flex-col overflow-hidden border-r border-[var(--line)] bg-[var(--panel)]"
        aria-label={language === 'zh' ? '模型列表' : 'Model library'}
      >
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={false}
          aria-label={language === 'zh' ? '展开模型列表' : 'Expand model library'}
          className="group relative h-full w-full"
        >
          <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[var(--line)] transition-colors group-hover:bg-[var(--signal)]" />
        </button>
      </aside>
    );
  }

  return (
    <aside
      className="relative flex min-h-0 min-w-0 flex-col overflow-hidden border-r border-[var(--line)] bg-[var(--panel)] h-[calc(100vh-1.75rem)]"
      aria-label={language === 'zh' ? '模型列表' : 'Model library'}
    >
      <div className="shrink-0 border-b border-[var(--line)] p-3">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xs font-medium text-[var(--signal)]">{language === 'zh' ? '模型资产库' : 'Model library'}</h2>
          <span className="text-[10px] text-[var(--soft-text)]">{models.length}</span>
        </div>
        <div className="relative block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--muted-text)]" />
          <Input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            aria-label={language === 'zh' ? '搜索模型' : 'Search models'}
            placeholder={language === 'zh' ? '搜索名称、标签或源文件' : 'Search names, tags or files'}
            className="h-8 rounded-none border-[var(--line)] bg-[var(--workspace)] pl-8 text-xs"
          />
        </div>
        <select
          value={domainFilter}
          onChange={(event) => setDomainFilter(event.target.value)}
          aria-label={language === 'zh' ? '按模型领域筛选' : 'Filter by model domain'}
          className="mt-2 h-8 w-full border border-[var(--line)] bg-[var(--workspace)] px-2 text-xs text-[var(--text)]"
        >
          <option value="all">{language === 'zh' ? '全部领域' : 'All domains'}</option>
          {domains.map(domain => <option key={domain} value={domain}>{domain === 'uncategorized' ? language === 'zh' ? '未分类' : 'Uncategorized' : domain}</option>)}
        </select>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
          {!loadedModelIds.length && (
            <div className="border-b border-[var(--line)] p-3 text-xs text-[var(--muted-text)]" data-empty-model>
              <p className="text-[var(--text)]">{language === 'zh' ? '待创建模型' : 'No model yet'}</p>
              <p className="mt-1">{language === 'zh' ? '输入指令创建，或点击下方模型进行只读预览。' : 'Enter a command to create a model, or click one below for a read-only preview.'}</p>
            </div>
          )}
          <p className="border-y border-[var(--line)] px-3 py-1.5 text-[10px] leading-4 text-[var(--soft-text)]" title={modelDirectory}>
            {language === 'zh'
              ? `本地资产 · ${models.reduce((sum, model) => sum + model.representations.length, 0)} 个源文件`
              : `Local assets · ${models.reduce((sum, model) => sum + model.representations.length, 0)} source files`}
          </p>
          <div className="divide-y divide-[var(--line)] border-b border-[var(--line)] bg-[var(--workspace)]">
            {sortedModels.length ? (
              sortedModels.map((model) => {
                const active = selectedModelId === model.id;
                const loaded = loadedModelIds.includes(model.id);
                return (
                  <div key={model.id} className={active ? 'bg-[var(--signal-soft)]' : 'hover:bg-[var(--raised)]'}>
                    <div className="flex w-full items-start gap-1.5 p-2 transition-colors">
                      <button
                        type="button"
                        onClick={() => onPreviewModel(model.id)}
                        aria-pressed={active}
                        disabled={!model.available}
                        className="flex min-w-0 flex-1 items-start gap-2 text-left disabled:opacity-50"
                      >
                      <span
                        className={`grid size-7 shrink-0 place-items-center border ${active ? 'border-[var(--signal)] text-[var(--signal)]' : 'border-[var(--line)] text-[var(--muted-text)]'}`}
                      >
                        <Cuboid className="size-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-xs font-medium text-[var(--text)]">
                            {language === 'zh' ? model.nameZh : model.name}
                          </span>
                          {loaded ? (
                            <span className="flex shrink-0 items-center gap-1 text-[9px] text-[var(--signal)]">
                              <span className="size-1 rounded-full bg-[var(--signal)]" />
                              {language === 'zh' ? '编辑中' : 'Editing'}
                            </span>
                          ) : model.syncState !== 'local' ? (
                            <span className={`shrink-0 text-[9px] ${model.syncState === 'conflict' || model.syncState === 'error' ? 'text-[var(--danger)]' : 'text-[var(--muted-text)]'}`}>
                              {model.syncState}
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[9px] text-[var(--muted-text)]">
                          <span className="shrink-0">{model.domain === 'uncategorized' ? language === 'zh' ? '未分类' : 'Uncategorized' : model.domain} · {model.kind}</span>
                          <span className="min-w-0 truncate font-mono text-[var(--soft-text)]" title={model.file}>{model.file}</span>
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[9px] text-[var(--soft-text)]">
                          {[...new Set(model.representations.map(item => item.formatLabel ?? item.format))].map(format => (
                            <span key={format} className="border border-[var(--line)] px-1 py-px">{format}</span>
                          ))}
                          {model.representations.length > 1 ? <span>{language === 'zh' ? `${model.representations.length} 源` : `${model.representations.length} sources`}</span> : null}
                          {model.objectCount !== undefined ? (
                            <span>{language === 'zh' ? `${model.objectCount} 对象` : `${model.objectCount} obj`}</span>
                          ) : null}
                          {model.layerCount !== undefined ? (
                            <span>{language === 'zh' ? `${model.layerCount} 层` : `${model.layerCount} layers`}</span>
                          ) : null}
                          {model.tags.length ? <span className="flex min-w-0 items-center gap-0.5 text-[var(--signal)]">
                            <Tag className="size-3 shrink-0" />
                            <span className="truncate">{model.tags.slice(0, 2).join(' · ')}</span>
                          </span> : null}
                        </span>
                      </span>
                      </button>
                      <span className="flex shrink-0 gap-1 self-start">
                        <button
                          type="button"
                          aria-expanded={expandedModelId === model.id}
                          aria-label={language === 'zh' ? `模型详情 ${model.nameZh}` : `Model details ${model.name}`}
                          onClick={() => setExpandedModelId(current => current === model.id ? '' : model.id)}
                          className="grid size-6 place-items-center border border-[var(--line)] text-[var(--muted-text)] hover:border-[var(--signal)] hover:text-[var(--signal)]"
                        >
                          {expandedModelId === model.id ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                        </button>
                        <button
                          type="button"
                          aria-label={language === 'zh' ? `删除模型 ${model.nameZh}` : `Delete model ${model.name}`}
                          onClick={() => onDeleteModel(model.id)}
                          className="grid size-6 place-items-center border border-[var(--line)] text-[var(--muted-text)] transition-colors hover:border-[var(--danger)] hover:text-[var(--danger)]"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </span>
                    </div>
                    {expandedModelId === model.id ? (
                      <ModelAssetDetails
                        key={`${model.id}:${model.updatedAt}`}
                        language={language}
                        model={model}
                        onAttachSource={() => onAttachSource(model.id)}
                        onUpdate={(patch) => onUpdateModel(model.id, patch)}
                      />
                    ) : null}
                  </div>
                );
              })
            ) : (
              <p className="p-4 text-xs leading-5 text-[var(--muted-text)]">
                {language === 'zh'
                  ? searchQuery || domainFilter !== 'all' ? '没有符合筛选条件的模型。' : '目录中没有可读取的 3DM 或 Blender 模型。'
                  : searchQuery || domainFilter !== 'all' ? 'No models match these filters.' : 'No 3DM or Blender models were found.'}
              </p>
            )}
          </div>
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-px bg-[var(--line)]">
          <Button
            type="button"
            onClick={onImportModel}
            variant="outline"
            className="col-span-2 h-10 rounded-none border-0 bg-[var(--raised)] px-2 text-xs text-[var(--text)] hover:bg-[var(--signal-soft)]"
          >
            <FolderInput className="size-4" />
            {language === 'zh' ? '导入 3DM / Blender 模型' : 'Import 3DM / Blender Model'}
          </Button>
          <Button
            type="button"
            onClick={continueSelectedModel}
            disabled={!selectedModelId || editingDisabled}
            className="h-11 rounded-none bg-[var(--signal)] px-2 text-xs text-[var(--primary-foreground)]"
          >
            <Cuboid className="size-4" />
            {language === 'zh' ? '继续编辑' : 'Continue Editing'}
          </Button>
          <Button
            type="button"
            onClick={previewOnly ? onExitPreview : onLoadAllModels}
            disabled={!previewOnly && !rhinoModels.length}
            variant="outline"
            className="h-11 rounded-none border-0 bg-[var(--raised)] px-2 text-xs text-[var(--text)] hover:bg-[var(--signal-soft)]"
          >
            <Layers3 className="size-4" />
            {previewOnly
              ? language === 'zh' ? '返回当前会话' : 'Back to Session'
              : language === 'zh' ? '预览全部模型' : 'Preview All Models'}
          </Button>
        </div>
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded
          aria-label={language === 'zh' ? '收起模型列表' : 'Collapse model library'}
          className="absolute inset-y-0 right-0 z-20 w-1.5 border-x border-[var(--line)] bg-[var(--panel)] transition-colors hover:bg-[var(--signal-soft)]"
        />
    </aside>
  );
}

function ModelAssetDetails({
  language,
  model,
  onAttachSource,
  onUpdate,
}: {
  language: Language;
  model: DesktopModel;
  onAttachSource: () => void;
  onUpdate: (patch: DesktopModelPatch) => Promise<void>;
}) {
  const [name, setName] = useState(model.name);
  const [nameZh, setNameZh] = useState(model.nameZh);
  const [domain, setDomain] = useState(model.domain);
  const [kind, setKind] = useState(model.kind);
  const [tags, setTags] = useState(model.tags.join(', '));
  const [collections, setCollections] = useState(model.collections.join(', '));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const splitList = (value: string) => value.split(/[,，]/).map(item => item.trim()).filter(Boolean);
  const save = async (patch: DesktopModelPatch = {}) => {
    setSaving(true);
    setError('');
    try {
      await onUpdate({ name, nameZh, domain, kind, tags: splitList(tags), collections: splitList(collections), ...patch });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : language === 'zh' ? '保存失败' : 'Save failed');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="border-t border-[var(--line)] bg-[var(--panel)] p-3 text-[10px]" data-model-details={model.id}>
      <datalist id={`model-domain-${model.id}`}>
        {['mechanical', 'architecture', 'character', 'product', 'environment', 'biological', 'uncategorized'].map(item => <option key={item} value={item}>{item}</option>)}
      </datalist>
      <datalist id={`model-kind-${model.id}`}>
        {['part', 'assembly', 'scene', 'character', 'rig', 'model'].map(item => <option key={item} value={item}>{item}</option>)}
      </datalist>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-[var(--soft-text)]">
          <span>{language === 'zh' ? '中文名称' : 'Chinese name'}</span>
          <Input value={nameZh} onChange={event => setNameZh(event.target.value)} className="h-7 rounded-none px-2 text-xs" />
        </label>
        <label className="space-y-1 text-[var(--soft-text)]">
          <span>{language === 'zh' ? '英文名称' : 'English name'}</span>
          <Input value={name} onChange={event => setName(event.target.value)} className="h-7 rounded-none px-2 text-xs" />
        </label>
        <label className="space-y-1 text-[var(--soft-text)]">
          <span>{language === 'zh' ? '领域' : 'Domain'}</span>
          <Input list={`model-domain-${model.id}`} value={domain} onChange={event => setDomain(event.target.value)} className="h-7 rounded-none px-2 text-xs" />
        </label>
        <label className="space-y-1 text-[var(--soft-text)]">
          <span>{language === 'zh' ? '类型' : 'Kind'}</span>
          <Input list={`model-kind-${model.id}`} value={kind} onChange={event => setKind(event.target.value)} className="h-7 rounded-none px-2 text-xs" />
        </label>
      </div>
      <label className="mt-2 block space-y-1 text-[var(--soft-text)]">
        <span>{language === 'zh' ? '标签（逗号分隔）' : 'Tags (comma separated)'}</span>
        <Input value={tags} onChange={event => setTags(event.target.value)} className="h-7 rounded-none px-2 text-xs" />
      </label>
      <label className="mt-2 block space-y-1 text-[var(--soft-text)]">
        <span>{language === 'zh' ? '集合（逗号分隔）' : 'Collections (comma separated)'}</span>
        <Input value={collections} onChange={event => setCollections(event.target.value)} className="h-7 rounded-none px-2 text-xs" />
      </label>
      <div className="mt-3 border-t border-[var(--line)] pt-2">
        <div className="mb-1.5 flex items-center justify-between text-[var(--soft-text)]">
          <span>{language === 'zh' ? '源文件 / 表示' : 'Source files / representations'}</span>
          <span>{model.origin.type}</span>
        </div>
        <div className="space-y-1">
          {model.representations.map(item => (
            <div key={item.id} className="flex items-center gap-2 border border-[var(--line)] px-2 py-1.5">
              <span className={`size-1.5 shrink-0 rounded-full ${item.available ? item.syncState === 'conflict' || item.syncState === 'error' ? 'bg-[var(--danger)]' : 'bg-[var(--signal)]' : 'bg-[var(--muted-text)]'}`} />
              <span className="min-w-0 flex-1 truncate font-mono" title={item.file}>{item.file}</span>
              <span className="shrink-0 text-[var(--soft-text)]">{item.role}</span>
              {item.id === model.primaryRepresentationId ? (
                <span className="shrink-0 text-[var(--signal)]">{language === 'zh' ? '主文件' : 'Primary'}</span>
              ) : item.available ? (
                <button type="button" disabled={saving} onClick={() => void save({ primaryRepresentationId: item.id })} className="shrink-0 text-[var(--muted-text)] hover:text-[var(--signal)]">
                  {language === 'zh' ? '设为主文件' : 'Make primary'}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </div>
      {error ? <p className="mt-2 text-[var(--danger)]">{error}</p> : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" onClick={onAttachSource} className="h-8 rounded-none border-[var(--line)] text-[10px]">
          <Plus className="size-3" />{language === 'zh' ? '附加源文件' : 'Attach source'}
        </Button>
        <Button type="button" disabled={saving} onClick={() => void save()} className="h-8 rounded-none bg-[var(--signal)] text-[10px] text-[var(--primary-foreground)]">
          <Save className="size-3" />{saving ? language === 'zh' ? '保存中…' : 'Saving…' : language === 'zh' ? '保存信息' : 'Save details'}
        </Button>
      </div>
    </div>
  );
}

type ChatSidebarProps = {
  headerActions: ReactNode;
  executionTrace: string;
  stopJob: () => Promise<void>;
  sessions: ChatSession[];
  activeSessionId: string;
  onNewSession: () => void | Promise<void>;
  onSelectSession: (id: string) => void;
  sessionsReady: boolean;
  storageWarning: boolean;
  activeSoftware: string;
  onSelectSoftware: (id: string) => void;
  messages: { role: 'user' | 'assistant'; text: string }[];
  prompt: string;
  setPrompt: (value: string) => void;
  running: boolean;
  sessionBusy: boolean;
  references: ModelingReference[];
  referenceBusy: boolean;
  onAddReferences: (files: File[]) => void | Promise<void>;
  onRemoveReference: (id: string) => void;
  onSetReferenceIntent: (id: string, intent: ModelingReference['intent']) => void;
  previewOnly: boolean;
  turnCount: number;
  maxTurns: number;
  limitReached: boolean;
  submit: () => void;
  targets: string;
  selectedCount: number;
  jobId: string;
  language: Language;
  onDeleteSession: (id: string) => void;
};

function ChatSidebar({
  headerActions,
  executionTrace,
  stopJob,
  sessions,
  activeSessionId,
  onNewSession,
  onDeleteSession,
  onSelectSession,
  sessionsReady,
  storageWarning,
  activeSoftware,
  onSelectSoftware,
  messages,
  prompt,
  setPrompt,
  running,
  sessionBusy,
  references,
  referenceBusy,
  onAddReferences,
  onRemoveReference,
  onSetReferenceIntent,
  previewOnly,
  turnCount,
  maxTurns,
  limitReached,
  submit,
  targets,
  selectedCount,
  jobId,
  language,
}: ChatSidebarProps) {
  const referenceInput = useRef<HTMLInputElement>(null);
  return (
    <aside
      className="flex size-full min-h-0 min-w-0 flex-col overflow-hidden bg-[var(--panel)]"
      aria-label={language === 'zh' ? 'Adify对话侧栏' : 'Adify chat sidebar'}
    >
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] px-3">
        <div className="flex items-center justify-between gap-3">
          <p className="font-mono text-xs tracking-[0.16em] text-[var(--signal)]">
            Adify
          </p>
          <span
            className={`size-2 rounded-full ${running ? 'animate-pulse bg-[var(--signal)]' : 'bg-[var(--soft-text)]'}`}
          />
        </div>
        {headerActions}
      </div>

      <div className="grid grid-cols-2 gap-px border-y border-[var(--line)] bg-[var(--line)]" aria-label={language === 'zh' ? '软件对话切换' : 'Software conversations'}>
        {appCatalog.map((software) => (
          <button key={software.id} type="button" disabled={running || sessionBusy} onClick={() => onSelectSoftware(software.id)} aria-pressed={activeSoftware === software.id}
            className={`flex h-10 items-center justify-center gap-2 text-xs disabled:opacity-60 ${activeSoftware === software.id ? 'bg-[var(--signal-soft)] text-[var(--signal)]' : 'bg-[var(--panel)] text-[var(--muted-text)]'}`}>
            <software.icon className="size-3.5" />{software.name}
          </button>
        ))}
      </div>
      <div className="flex shrink-0 items-stretch border-b border-[var(--line)] p-0">
        <select value={activeSessionId} onChange={(event) => onSelectSession(event.target.value)} disabled={running || sessionBusy || !sessionsReady}
          aria-label={language === 'zh' ? '切换会话' : 'Switch conversation'}
          className="h-9 min-w-0 flex-1 rounded-none border-0 border-r border-[var(--line)] bg-[var(--workspace)] px-2 text-xs text-[var(--text)] disabled:opacity-50">
          {sessions.map((session, index) => <option key={session.id} value={session.id}>{session.title || (language === 'zh' ? `新会话 ${index + 1}` : `New conversation ${index + 1}`)}</option>)}
        </select>
        <button
          type="button"
          onClick={() => onDeleteSession(activeSessionId)}
          disabled={running || sessionBusy || !sessionsReady}
          aria-label={language === 'zh' ? '删除当前会话' : 'Delete current conversation'}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-none border-0 border-r border-[var(--line)] text-[var(--muted-text)] hover:text-[var(--danger)] disabled:opacity-40"
        >
          <Trash2 className="size-3.5" />
        </button>
        <button type="button" onClick={() => void onNewSession()} disabled={running || sessionBusy || !sessionsReady}
          className="h-9 w-24 shrink-0 rounded-none border-0 px-2 text-xs text-[var(--signal)] hover:bg-[var(--signal-soft)] disabled:opacity-50">
          {sessionBusy ? <LoaderCircle className="mx-auto size-3.5 animate-spin" /> : language === 'zh' ? '＋ 新建会话' : '+ New chat'}
        </button>
      </div>
      {storageWarning ? <p className="px-3 pt-2 text-xs text-[var(--danger)]">{language === 'zh' ? '本地会话保存不可用，请暂勿关闭窗口。' : 'Local saving unavailable. Keep this window open.'}</p> : null}
      <div
        className="flex min-h-0 flex-1 flex-col overflow-y-auto p-0 [&>div]:shrink-0 [&>details]:shrink-0"
        aria-live="polite"
      >
        <div className="w-full border-b border-[var(--line)] bg-[var(--signal-soft)] px-3.5 py-3 text-sm leading-6 text-[var(--text)]">
          {language === 'zh' ? '当前目标：' : 'Current target: '}
          {targets}
        </div>
        {messages.map((message, index) => (
          <div key={index} className={`w-full whitespace-pre-wrap break-words border-b border-[var(--line)] px-3 py-2 text-sm leading-6 ${message.role === 'user' ? 'bg-[var(--signal-soft)]' : 'bg-[var(--raised)]'}`}>
            {message.text}
          </div>
        ))}
        {executionTrace ? <details className="border-b border-[var(--line)] bg-[var(--workspace)] p-3 text-xs">
          <summary className="cursor-pointer text-[var(--signal)]">{language === 'zh' ? '查看最近执行指令与结果' : 'Recent commands and results'}</summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all font-mono leading-5 text-[var(--muted-text)]">{executionTrace}</pre>
        </details> : null}
      </div>

      <div className="shrink-0 border-t border-[var(--line)] bg-[var(--chrome)]">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2 font-mono text-[10px] text-[var(--soft-text)]">
          <span className="flex min-w-0 items-center gap-2">
            <Command className="size-3.5 shrink-0 text-[var(--signal)]" />
            <span className="truncate">
              {language === 'zh' ? '发送到' : 'Send to'} / {targets}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <input
              ref={referenceInput}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
              className="hidden"
              onChange={(event) => {
                const files = [...(event.target.files || [])];
                event.target.value = '';
                void onAddReferences(files);
              }}
            />
            <button
              type="button"
              disabled={running || sessionBusy || previewOnly || references.length >= MAX_MODELING_REFERENCES}
              onClick={() => referenceInput.current?.click()}
              aria-label={language === 'zh' ? '添加图片或视频参考' : 'Add image or video reference'}
              className="grid size-6 place-items-center border border-[var(--line)] text-[var(--muted-text)] hover:border-[var(--signal)] hover:text-[var(--signal)] disabled:opacity-40"
            >
              {referenceBusy ? <LoaderCircle className="size-3 animate-spin" /> : <Paperclip className="size-3" />}
            </button>
            <span className={limitReached ? 'text-[var(--danger)]' : ''}>{turnCount}/{maxTurns}</span>
          </span>
        </div>
        <div className={`flex items-center gap-1.5 overflow-x-auto border-b border-[var(--line)] bg-[var(--panel)] px-2 ${references.length ? 'h-12 min-h-12' : 'h-7 min-h-7'}`}>
          {references.length ? references.map((reference) => (
            <div key={reference.id} className="flex h-9 w-40 shrink-0 items-center gap-1 border border-[var(--line)] bg-[var(--workspace)] p-0.5">
              <div className="relative size-8 shrink-0 bg-cover bg-center" style={{ backgroundImage: `url(${reference.imageUrl})` }}>
                {reference.kind === 'video_frame' ? <Film className="absolute right-0 bottom-0 size-3 bg-black/70 p-0.5 text-white" /> : <ImageIcon className="absolute right-0 bottom-0 size-3 bg-black/70 p-0.5 text-white" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[9px] text-[var(--text)]">{reference.name}{reference.timeSeconds === undefined ? '' : ` · ${reference.timeSeconds}s`}</p>
                <select
                  value={reference.intent}
                  onChange={(event) => onSetReferenceIntent(reference.id, event.target.value as ModelingReference['intent'])}
                  aria-label={language === 'zh' ? `参考用途 ${reference.name}` : `Reference purpose ${reference.name}`}
                  className="h-4 w-full border border-[var(--line)] bg-[var(--panel)] px-1 text-[9px] text-[var(--muted-text)]"
                >
                  <option value="all">{language === 'zh' ? '综合参考' : 'All'}</option>
                  <option value="form">{language === 'zh' ? '外形比例' : 'Form'}</option>
                  <option value="material">{language === 'zh' ? '材质色彩' : 'Material'}</option>
                  <option value="motion">{language === 'zh' ? '姿态运动' : 'Motion'}</option>
                </select>
              </div>
              <button type="button" onClick={() => onRemoveReference(reference.id)} aria-label={language === 'zh' ? `移除参考 ${reference.name}` : `Remove reference ${reference.name}`} className="grid size-5 shrink-0 place-items-center text-[var(--muted-text)] hover:text-[var(--danger)]">
                <X className="size-3" />
              </button>
            </div>
          )) : (
            <button type="button" disabled={running || sessionBusy || previewOnly} onClick={() => referenceInput.current?.click()} className="flex h-full w-full items-center justify-center gap-1.5 text-[9px] text-[var(--soft-text)] hover:text-[var(--signal)] disabled:opacity-40">
              <Paperclip className="size-3" />
              {language === 'zh' ? '添加图片 / 视频参考（视频自动抽取关键帧）' : 'Add image / video reference (videos become keyframes)'}
            </button>
          )}
        </div>
        <Textarea
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          disabled={sessionBusy || previewOnly || limitReached}
          className="h-32 min-h-32 max-h-32 resize-none overflow-y-auto rounded-none border-0 bg-[var(--workspace)] px-4 py-3 text-sm leading-6 text-[var(--text)] shadow-none [field-sizing:fixed] focus-visible:ring-0"
          placeholder={
            language === 'zh'
              ? previewOnly ? '当前为只读预览，请先确认继续编辑' : limitReached ? `已达到 ${maxTurns} 轮上限，请新建会话` : '描述你希望的……'
              : previewOnly ? 'Read-only preview. Confirm Continue Editing first.' : limitReached ? `This conversation reached ${maxTurns} turns. Start a new chat.` : 'Describe what you want…'
          }
        />
        <div className="border-t border-[var(--line)] p-0">
          <Button
            onClick={running ? () => void stopJob().catch(() => undefined) : submit}
            disabled={running ? !jobId.startsWith('JOB-') : sessionBusy || previewOnly || limitReached || !prompt.trim() || selectedCount === 0}
            className={`h-11 w-full rounded-none text-[var(--primary-foreground)] hover:brightness-95 ${running ? 'bg-[var(--danger)]' : 'bg-[var(--signal)]'}`}
          >
            <Play className="size-4 fill-current" />
            {language === 'zh'
              ? running
                ? '停止执行（保留已建对象）'
                : '提交空间指令'
              : running
                ? 'Stop (keep created objects)'
                : 'Submit command'}
          </Button>
        </div>
      </div>
    </aside>
  );
}
