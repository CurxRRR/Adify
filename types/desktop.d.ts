type DesktopAppStatus = {
  id: string;
  state: 'connected' | 'offline' | 'setup';
  detail: string;
};

type DesktopJobInput = {
  prompt: string;
  targets: string[];
  safeMode: boolean;
};

type DesktopJob = {
  id: string;
  status: string;
  message: string;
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

interface Window {
  modelingDesktop?: {
    platform: string;
    smokeTest: boolean;
    getStatus: () => Promise<{
      bridge: string;
      mode: string;
      apps: DesktopAppStatus[];
    }>;
    createJob: (input: DesktopJobInput) => Promise<DesktopJob>;
    getJobs: () => Promise<{ jobs: DesktopJob[] }>;
    getModels: () => Promise<{ directory: string; models: DesktopModel[] }>;
    readModel: (fileName: string) => Promise<ArrayBuffer>;
    minimizeWindow: () => void;
    toggleMaximizeWindow: () => void;
    closeWindow: () => void;
  };
}
