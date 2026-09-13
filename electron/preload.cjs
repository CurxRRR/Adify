/* oxlint-disable typescript/no-require-imports */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld(
  'modelingDesktop',
  Object.freeze({
    platform: process.platform,
    smokeTest: process.env.ELECTRON_SMOKE_TEST === '1',
    getStatus: () => ipcRenderer.invoke('modeling:get-status'),
    createJob: (input) => ipcRenderer.invoke('modeling:create-job', input),
    getJobs: () => ipcRenderer.invoke('modeling:get-jobs'),
    getModels: () => ipcRenderer.invoke('modeling:get-models'),
    readModel: (fileName) =>
      ipcRenderer.invoke('modeling:read-model', fileName),
    launchApp: (appId, modelFile) =>
      ipcRenderer.invoke('modeling:launch-app', appId, modelFile),
    minimizeWindow: () => ipcRenderer.send('window:minimize'),
    toggleMaximizeWindow: () => ipcRenderer.send('window:toggle-maximize'),
    closeWindow: () => ipcRenderer.send('window:close'),
  }),
);
