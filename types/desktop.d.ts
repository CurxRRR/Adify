type DesktopAppStatus = {
  id: string;
  state: 'connected' | 'offline' | 'setup';
  detail: string;
};

type DesktopJobInput = {
  requestId?: string;
  prompt: string;
  targets: string[];
  safeMode: boolean;
  blenderSession?: string;
  blenderModelFile?: string;
};

type DesktopJob = {
  id: string;
  requestId?: string;
  finishedAt?: string;
  durationMs?: number;
  createdAt: string;
  prompt: string;
  targets: string[];
  status: string;
  message: string;
  code?: string;
  model?: string;
  modelFile?: string;
  objectCount?: number;
  layerCount?: number;
  opened?: boolean;
  executedCount?: number;
  objectIds?: string[];
  events?: { sequence: number; phase: string; text: string; tool?: string; arguments?: unknown; result?: string; time: string }[];
};

type DesktopModel = {
  id: string;
  name: string;
  nameZh: string;
  file: string;
  format: string;
  objectCount?: number;
  layerCount?: number;
  sizeBytes: number;
  directory: string;
};

type DesktopLaunchResult = {
  ok: boolean;
  appId: 'rhino' | 'blender';
  executable: string;
  openedModel?: string;
};

interface Window {
  modelingDesktop?: {
    platform: string;
    smokeTest: boolean;
    getRhinoSnapshot: (revision?: string) => Promise<import('../components/rhino-live-view').RhinoSnapshot | { unchanged: true; revision: string }>;
    getBlenderSnapshot: (file: string, revision?: string) => Promise<import('../components/rhino-live-view').RhinoSnapshot | { unchanged: true; revision: string }>;
    getStatus: () => Promise<{
      bridge: string;
      mode: string;
      apps: DesktopAppStatus[];
    }>;
    createJob: (input: DesktopJobInput) => Promise<DesktopJob>;
    cancelJob: (id: string) => Promise<{ cancelled: boolean }>;
    getJobs: (query?: { requestId: string; afterSequence?: number }) => Promise<{ jobs: DesktopJob[] }>;
    getModels: () => Promise<{ directory: string; models: DesktopModel[] }>;
    importModel: () => Promise<{ cancelled: boolean; ok?: boolean; file?: string; imported?: boolean }>;
    loadBlenderModel: (blenderSession: string, modelFile: string) => Promise<{ ok: boolean; modelFile: string; pid: number; reused: boolean }>;
    readModel: (fileName: string) => Promise<ArrayBuffer>;
    deleteModel: (fileName: string) => Promise<{ ok: boolean }>;
    launchApp: (
      appId: 'rhino' | 'blender',
      modelFile?: string,
    ) => Promise<DesktopLaunchResult>;
    minimizeWindow: () => void;
    toggleMaximizeWindow: () => void;
    closeWindow: () => void;
  };
}
