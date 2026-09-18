/* oxlint-disable typescript/no-require-imports */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld(
  'modelingDesktop',
  Object.freeze({
    platform: process.platform,
    smokeTest: process.env.ELECTRON_SMOKE_TEST === '1',
    getStatus: () => ipcRenderer.invoke('modeling:get-status'),
    getRhinoSnapshot: (revision) => ipcRenderer.invoke('modeling:rhino-snapshot', revision),
    getBlenderSnapshot: (file, revision) => ipcRenderer.invoke('modeling:blender-snapshot', file, revision),
    createJob: (input) => ipcRenderer.invoke('modeling:create-job', input),
    cancelJob: (id) => ipcRenderer.invoke('modeling:cancel-job', id),
    getJobs: (query) => ipcRenderer.invoke('modeling:get-jobs', query),
    getModels: () => ipcRenderer.invoke('modeling:get-models'),
    importModel: () => ipcRenderer.invoke('modeling:import-model'),
    loadBlenderModel: (blenderSession, modelFile) =>
      ipcRenderer.invoke('modeling:load-blender-model', blenderSession, modelFile),
    readModel: (fileName) =>
      ipcRenderer.invoke('modeling:read-model', fileName),
    deleteModel: (fileName) =>
      ipcRenderer.invoke('modeling:delete-model', fileName),
    launchApp: (appId, modelFile) =>
      ipcRenderer.invoke('modeling:launch-app', appId, modelFile),
    minimizeWindow: () => ipcRenderer.send('window:minimize'),
    toggleMaximizeWindow: () => ipcRenderer.send('window:toggle-maximize'),
    closeWindow: () => ipcRenderer.send('window:close'),
  }),
);
