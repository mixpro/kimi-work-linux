// Preload bridge — exposes a minimal, typed surface as window.kimi.
// Sandbox + contextIsolation are on; this is the only channel to main.

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('kimi', {
  // settings / app
  getSettings: () => invoke('settings:get'),
  saveSettings: (patch) => invoke('settings:save', patch),
  appInfo: () => invoke('app:info'),

  // projects (mounted workspace folders)
  listProjects: () => invoke('projects:list'),
  pickAndAddProject: () => invoke('projects:pickAndAdd'),
  addProject: (path, name) => invoke('projects:add', { path, name }),
  removeProject: (id) => invoke('projects:remove', id),

  // sessions
  listSessions: () => invoke('sessions:list'),
  createSession: (mode, projectId) => invoke('sessions:create', { mode, projectId }),
  getSession: (id) => invoke('sessions:get', id),
  renameSession: (id, title) => invoke('sessions:rename', { id, title }),
  deleteSession: (id) => invoke('sessions:delete', id),

  // chat
  sendMessage: (sessionId, text, attachments) => invoke('chat:send', { sessionId, text, attachments }),
  stopChat: (sessionId) => invoke('chat:stop', sessionId),
  respondPermission: (requestId, decision) => invoke('permission:respond', { requestId, decision }),

  // cron
  listCron: () => invoke('cron:list'),
  createCron: (job) => invoke('cron:create', job),
  removeCron: (id) => invoke('cron:remove', id),
  toggleCron: (id, enabled) => invoke('cron:toggle', { id, enabled }),
  runCronNow: (id) => invoke('cron:runNow', id),

  // shell / files
  openPath: (p) => invoke('shell:openPath', p),
  showItem: (p) => invoke('shell:showItem', p),
  openExternal: (url) => invoke('shell:openExternal', url),
  pickFiles: () => invoke('dialog:pickFiles'),
  readImageData: (p) => invoke('file:readImage', p),
  // Absolute path for a dropped File object (Electron's sanctioned API).
  getFilePath: (file) => webUtils.getPathForFile(file),

  // events from main (streaming, permissions, list changes)
  onEvent: (cb) => {
    const listener = (_e, payload) => cb(payload);
    ipcRenderer.on('kimi:event', listener);
    return () => ipcRenderer.removeListener('kimi:event', listener);
  },
});
