/* oxlint-disable typescript/no-require-imports */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld(
  'modelingDesktop',
  Object.freeze({
    platform: process.platform,
    smokeTest: process.env.ELECTRON_SMOKE_TEST === '1',
    getCanvasCapabilities: () => ipcRenderer.invoke('canvas:capabilities'),
    connectGpt63: () => ipcRenderer.invoke('modeling:connect-gpt63'),
    locateConfig: () => ipcRenderer.invoke('modeling:locate-config'),
    generateCanvas: (input) => ipcRenderer.invoke('canvas:generate', input),
    cancelCanvas: (id) => ipcRenderer.invoke('canvas:cancel', id),
    getStatus: () => ipcRenderer.invoke('modeling:get-status'),
    recommendPlatforms: (input) => ipcRenderer.invoke('modeling:recommend-platforms', input),
    getRhinoSnapshot: (revision) => ipcRenderer.invoke('modeling:rhino-snapshot', revision),
    getBlenderSnapshot: (file, revision) => ipcRenderer.invoke('modeling:blender-snapshot', file, revision),
    getBrepSnapshot: (file, revision) => ipcRenderer.invoke('modeling:brep-snapshot', file, revision),
    createJob: (input) => ipcRenderer.invoke('modeling:create-job', input),
    cancelJob: (id) => ipcRenderer.invoke('modeling:cancel-job', id),
    getJobs: (query) => ipcRenderer.invoke('modeling:get-jobs', query),
    getModels: () => ipcRenderer.invoke('modeling:get-models'),
    importModel: (targetModelId) => ipcRenderer.invoke('modeling:import-model', targetModelId),
    updateModel: (modelId, patch) => ipcRenderer.invoke('modeling:update-model', modelId, patch),
    loadBlenderModel: (blenderSession, modelFile) =>
      ipcRenderer.invoke('modeling:load-blender-model', blenderSession, modelFile),
    activateSessionProject: (input) =>
      ipcRenderer.invoke('modeling:activate-session-project', input),
    readModel: (fileName) =>
      ipcRenderer.invoke('modeling:read-model', fileName),
    deleteModel: (modelId) =>
      ipcRenderer.invoke('modeling:delete-model', modelId),
    launchApp: (appId, modelFile) =>
      ipcRenderer.invoke('modeling:launch-app', appId, modelFile),
    minimizeWindow: () => ipcRenderer.send('window:minimize'),
    toggleMaximizeWindow: () => ipcRenderer.send('window:toggle-maximize'),
    closeWindow: () => ipcRenderer.send('window:close'),
  }),
);

window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.dataset.platform = process.platform;
});
