type DesktopAppStatus = {
  id: string;
  state: 'connected' | 'offline' | 'setup';
  detail: string;
};

type DesktopModelingReference = {
  name: string;
  kind: 'image' | 'video_frame';
  intent: 'all' | 'form' | 'material' | 'motion';
  imageUrl: string;
  timeSeconds?: number;
};

type DesignPresetOverrides = { units?: 'mm' | 'cm' | 'm'; detail?: 'blockout' | 'balanced' | 'detailed'; symmetry?: 'auto' | 'bilateral' | 'radial' | 'none' };

type CanvasGenerationInput = {
  requestId: string; kind: 'text' | 'image' | 'understand'; prompt: string;
  references?: DesktopModelingReference[]; sourceText?: string;
  designMode?: string; designPreset?: DesignPresetOverrides;
};
type CanvasGenerationResult = { kind: 'text' | 'image'; text?: string; imageUrl?: string; model: string };
type CanvasCapabilities = Record<'text' | 'image' | 'vision' | 'video', { model: string; configured: boolean }>;

type DesktopJobInput = {
  designMode?: string;
  designPreset?: DesignPresetOverrides;
  brepModelFile?: string;
  spatialDiagram?: boolean;
  previousSpatialPlan?: import('../lib/spatial-plan').SpatialPlan;
  requestId?: string;
  prompt: string;
  targets: string[];
  safeMode: boolean;
  blenderSession?: string;
  blenderModelFile?: string;
  rhinoSession?: string;
  rhinoModelFile?: string;
  references?: DesktopModelingReference[];
  platformPlan?: { summary?: string; workflow: { platformId: string; action: string; handoff?: string }[] };
};

type ModelingPlatformRecommendation = {
  version: number;
  summary: string;
  requiresConfirmation: true;
  recommendations: { id: string; name: string; priority: number; role: string; reason: string; executionMode: 'live' | 'plan-only'; state: 'connected' | 'offline' | 'setup'; detail: string }[];
  workflow: { order: number; platformId: string; action: string; handoff: string }[];
};

type DesktopJob = {
  agent?: { id: string; type: string; stage: string; phases?: string[]; plan?: unknown };
  spatial?: import('../lib/spatial-plan').SpatialState;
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
  modelFiles?: string[];
  platformResults?: { target: string; status?: string; message?: string; modelFile?: string; executedCount?: number; objectIds?: string[] }[];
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
  domain: string;
  kind: string;
  tags: string[];
  collections: string[];
  capabilities: string[];
  origin: {
    type: string;
    sourceName?: string;
    sourceUrl?: string;
    license?: string;
    importedAt?: string;
  };
  representations: {
    id: string;
    file: string;
    format: string;
    formatLabel?: string;
    application: string;
    role: 'master' | 'editable' | 'derived' | 'exchange';
    syncState: 'local' | 'synced' | 'syncing' | 'stale' | 'conflict' | 'missing' | 'error';
    derivedFrom?: string;
    contentHash?: string;
    sizeBytes: number;
    modifiedAt?: string;
    available: boolean;
  }[];
  primaryRepresentationId: string;
  file: string;
  format: string;
  objectCount?: number;
  layerCount?: number;
  sizeBytes: number;
  directory: string;
  syncState: 'local' | 'synced' | 'syncing' | 'stale' | 'conflict' | 'missing' | 'error';
  available: boolean;
  createdAt: string;
  updatedAt: string;
};

type DesktopModelPatch = Partial<Pick<DesktopModel, 'name' | 'nameZh' | 'domain' | 'kind' | 'tags' | 'collections' | 'primaryRepresentationId'>>;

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
    getCanvasCapabilities: () => Promise<CanvasCapabilities>;
    connectGpt63?: () => Promise<
      { ok: true; model: string; reported: string } |
      { ok: false; reason: 'key' | 'model' | 'network' | 'http' | 'tool'; status?: number }
    >;
    locateConfig?: () => Promise<boolean>;
    generateCanvas: (input: CanvasGenerationInput) => Promise<CanvasGenerationResult>;
    cancelCanvas: (id: string) => Promise<{ cancelled: boolean }>;
    getRhinoSnapshot: (revision?: string) => Promise<import('../components/rhino-live-view').RhinoSnapshot | { unchanged: true; revision: string }>;
    getBlenderSnapshot: (file: string, revision?: string) => Promise<import('../components/rhino-live-view').RhinoSnapshot | { unchanged: true; revision: string }>;
    getBrepSnapshot: (file: string, revision?: string) => Promise<import('../components/rhino-live-view').RhinoSnapshot | { unchanged: true; revision: string }>;
    getStatus: () => Promise<{
      bridge: string;
      mode: string;
      apps: DesktopAppStatus[];
    }>;
    recommendPlatforms: (input: { prompt: string; designMode?: string; referenceCount?: number; preferredTargets?: string[] }) => Promise<ModelingPlatformRecommendation>;
    createJob: (input: DesktopJobInput) => Promise<DesktopJob>;
    cancelJob: (id: string) => Promise<{ cancelled: boolean }>;
    getJobs: (query?: { requestId: string; afterSequence?: number }) => Promise<{ jobs: DesktopJob[] }>;
    getModels: () => Promise<{ directory: string; models: DesktopModel[] }>;
    importModel: (targetModelId?: string) => Promise<{ cancelled: boolean; ok?: boolean; id?: string; file?: string; imported?: boolean }>;
    updateModel: (modelId: string, patch: DesktopModelPatch) => Promise<{ ok: boolean; id: string }>;
    loadBlenderModel: (blenderSession: string, modelFile: string) => Promise<{ ok: boolean; modelFile: string; pid: number; reused: boolean }>;
    activateSessionProject: (input: { software: 'blender' | 'rhino' | 'brep'; sessionId: string; modelFile: string; currentSessionId?: string; currentModelFile?: string }) => Promise<{ ok: boolean; modelFile: string; previousModelFile?: string; reused?: boolean }>;
    readModel: (fileName: string) => Promise<ArrayBuffer>;
    deleteModel: (modelId: string) => Promise<{ ok: boolean; files?: string[] }>;
    launchApp: (
      appId: 'rhino' | 'blender',
      modelFile?: string,
    ) => Promise<DesktopLaunchResult>;
    minimizeWindow: () => void;
    toggleMaximizeWindow: () => void;
    closeWindow: () => void;
  };
}
