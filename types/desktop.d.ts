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

interface Window {
  modelingDesktop?: {
    platform: string;
    smokeTest: boolean;
    getStatus: () => Promise<{ bridge: string; mode: string; apps: DesktopAppStatus[] }>;
    createJob: (input: DesktopJobInput) => Promise<DesktopJob>;
    getJobs: () => Promise<{ jobs: DesktopJob[] }>;
    minimizeWindow: () => void;
    toggleMaximizeWindow: () => void;
    closeWindow: () => void;
  };
}
