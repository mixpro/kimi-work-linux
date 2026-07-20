// IPC surface between the renderer and the main process.

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { ipcMain, dialog, shell } = require('electron');
import fs from 'node:fs';
import path from 'node:path';
import { uid } from './core/store.js';
import { parseCron, nextFire, describeCron } from './core/cron.js';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
const TEXT_ATTACH_CAP = 100 * 1024;
const IMAGE_ATTACH_CAP = 10 * 1024 * 1024;

export function registerIpc({ store, runner, cronStore, getWindow, broadcast, applyKeepAwake, runCronJob }) {
  const pendingPermissions = new Map();

  runner.askPermission = (sessionId, tool, args) => new Promise((resolve) => {
    const requestId = uid();
    pendingPermissions.set(requestId, resolve);
    broadcast({ type: 'permission', requestId, sessionId, tool, args });
    setTimeout(() => {
      if (pendingPermissions.delete(requestId)) resolve('deny');
    }, 10 * 60_000);
  });

  const saveAndBroadcast = (session) => {
    store.saveSession(session);
    broadcast({ type: 'session:updated', sessionId: session.id });
  };

  // ---- settings / app ----
  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:save', (_e, patch) => {
    const s = store.saveSettings(patch ?? {});
    applyKeepAwake?.();
    broadcast({ type: 'settings:changed', settings: s });
    return s;
  });
  ipcMain.handle('app:info', () => ({
    platform: process.platform,
    versions: { electron: process.versions.electron, node: process.versions.node, chrome: process.versions.chrome },
    dataDir: store.dir,
  }));

  // ---- projects ----
  ipcMain.handle('projects:list', () => store.getProjects());
  ipcMain.handle('projects:pickAndAdd', async () => {
    const win = getWindow();
    const r = await dialog.showOpenDialog(win, { title: 'Mount a project folder', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const project = store.addProject({ path: r.filePaths[0] });
    broadcast({ type: 'projects:changed' });
    return project;
  });
  ipcMain.handle('projects:add', (_e, { path: p, name }) => {
    if (!p || !fs.existsSync(p)) throw new Error(`folder does not exist: ${p}`);
    const project = store.addProject({ path: p, name });
    broadcast({ type: 'projects:changed' });
    return project;
  });
  ipcMain.handle('projects:remove', (_e, id) => {
    store.removeProject(id);
    broadcast({ type: 'projects:changed' });
  });

  // ---- sessions ----
  ipcMain.handle('sessions:list', () => store.listSessions());
  ipcMain.handle('sessions:create', (_e, { mode = 'work', projectId = null } = {}) => {
    const s = store.createSession({ mode, projectId });
    broadcast({ type: 'sessions:changed' });
    return s;
  });
  ipcMain.handle('sessions:get', (_e, id) => store.getSession(id));
  ipcMain.handle('sessions:rename', (_e, { id, title }) => {
    const s = store.getSession(id);
    if (!s) return null;
    s.title = String(title || s.title).slice(0, 80);
    saveAndBroadcast(s);
    broadcast({ type: 'sessions:changed' });
    return s;
  });
  ipcMain.handle('sessions:delete', (_e, id) => {
    runner.stop(id);
    store.deleteSession(id);
    broadcast({ type: 'sessions:changed' });
  });

  // ---- chat ----
  ipcMain.handle('chat:send', async (_e, { sessionId, text, attachments = [] }) => {
    const session = store.getSession(sessionId);
    if (!session) throw new Error('session not found');
    if (runner.controllers.has(sessionId)) throw new Error('agent is already running in this session');

    // Attachments: text files are inlined; images go to the live wire as base64.
    let content = String(text ?? '');
    const extraImages = [];
    const attachNotes = [];
    for (const a of attachments.slice(0, 8)) {
      try {
        const p = a.path;
        const stat = fs.statSync(p);
        const ext = path.extname(p).toLowerCase();
        const name = path.basename(p);
        if (IMAGE_EXTS.has(ext) && stat.size <= IMAGE_ATTACH_CAP) {
          extraImages.push(`data:image/${ext === '.jpg' ? 'jpeg' : ext.slice(1)};base64,${fs.readFileSync(p).toString('base64')}`);
          attachNotes.push({ name, path: p, kind: 'image' });
        } else if (stat.size <= TEXT_ATTACH_CAP) {
          const safe = name.replace(/["<>&]/g, '_');
          content += `\n\n<attached-file name="${safe}">\n${fs.readFileSync(p, 'utf8')}\n</attached-file>`;
          attachNotes.push({ name, path: p, kind: 'text' });
        } else {
          attachNotes.push({ name: `${name} (skipped: too large)`, path: p, kind: 'skipped' });
        }
      } catch (err) { attachNotes.push({ name: `${a.path} (error: ${err.message})`, path: a.path, kind: 'skipped' }); }
    }

    session.messages.push({ role: 'user', content, ts: Date.now(), attachments: attachNotes });
    if (session.messages.filter((m) => m.role === 'user').length === 1) {
      session.title = (String(text).replace(/\s+/g, ' ').trim() || 'New chat').slice(0, 42);
    }

    // /goal objective [:: completion criterion]
    const goalMatch = content.match(/^\/goal\s+([\s\S]+)$/);
    if (goalMatch && session.mode === 'work') {
      const [objective, criterion] = goalMatch[1].split('::').map((s) => s.trim());
      session.goal = {
        objective, criterion: criterion || objective,
        round: 0, maxRounds: 10, budgetMin: 60,
        status: 'active', startedAt: Date.now(),
      };
    }

    saveAndBroadcast(session);
    broadcast({ type: 'sessions:changed' });

    const onChange = () => saveAndBroadcast(session);
    const finish = (err) => {
      if (session.goal?.status === 'active') session.goal.status = 'stopped';
      saveAndBroadcast(session);
      broadcast({ type: 'sessions:changed' });
      if (err && !/abort/i.test(String(err?.message))) {
        broadcast({ type: 'error', sessionId, error: err.message || String(err) });
      } else {
        broadcast({ type: 'done', sessionId });
      }
    };

    if (session.goal?.status === 'active') {
      runner.runGoal(session, { onChange, save: () => store.saveSession(session) }).then(() => finish()).catch(finish);
    } else {
      runner.run(session, { onChange, extraImages }).then(() => finish()).catch(finish);
    }
    return { ok: true };
  });

  ipcMain.handle('chat:stop', (_e, sessionId) => {
    const session = store.getSession(sessionId);
    if (session?.goal?.status === 'active') {
      session.goal.status = 'stopped';
      store.saveSession(session);
      broadcast({ type: 'goal', sessionId, goal: session.goal });
    }
    runner.stop(sessionId);
  });

  ipcMain.handle('permission:respond', (_e, { requestId, decision }) => {
    const resolve = pendingPermissions.get(requestId);
    if (resolve) {
      pendingPermissions.delete(requestId);
      resolve(['once', 'always', 'deny'].includes(decision) ? decision : 'deny');
    }
  });

  // ---- cron ----
  ipcMain.handle('cron:list', () => cronStore.list().map((j) => ({ ...j, describe: j.at != null && !j.cron ? `Once at ${new Date(j.at).toLocaleString()}` : describeCron(j.cron) })));
  ipcMain.handle('cron:create', (_e, job) => {
    if (!job?.name || !job?.type) throw new Error('name and type are required');
    if (job.at != null && !job.cron) {
      if (job.at < Date.now() - 60_000) throw new Error('pick a future time');
    } else {
      parseCron(job.cron); // throws on invalid
    }
    return cronStore.add(job);
  });
  ipcMain.handle('cron:remove', (_e, id) => cronStore.remove(id));
  ipcMain.handle('cron:toggle', (_e, { id, enabled }) => {
    const j = cronStore.list().find((x) => x.id === id);
    if (!j) return false;
    j.enabled = !!enabled;
    if (j.enabled && j.cron) j.nextAt = nextFire(j.cron);
    cronStore.save();
    return true;
  });
  ipcMain.handle('cron:runNow', async (_e, id) => {
    const j = cronStore.list().find((x) => x.id === id);
    if (!j) throw new Error('task not found');
    await runCronJob?.(j);
    cronStore.save();
    return true;
  });

  // ---- shell integration ----
  ipcMain.handle('shell:openPath', (_e, p) => shell.openPath(String(p)));
  ipcMain.handle('shell:showItem', (_e, p) => shell.showItemInFolder(String(p)));
  ipcMain.handle('shell:openExternal', (_e, url) => {
    const u = new URL(String(url));
    if (/^https?:$/.test(u.protocol)) shell.openExternal(u.toString());
  });
  ipcMain.handle('dialog:pickFiles', async () => {
    const win = getWindow();
    const r = await dialog.showOpenDialog(win, { title: 'Attach files', properties: ['openFile', 'multiSelections'] });
    return r.canceled ? [] : r.filePaths;
  });

  // Re-read an image attachment from disk for inline thumbnails (base64 is
  // deliberately not persisted in session files).
  ipcMain.handle('file:readImage', (_e, p) => {
    try {
      const ext = path.extname(String(p)).toLowerCase();
      if (!IMAGE_EXTS.has(ext)) return null;
      const stat = fs.statSync(String(p));
      if (!stat.isFile() || stat.size > IMAGE_ATTACH_CAP) return null;
      const mime = ext === '.jpg' ? 'image/jpeg' : `image/${ext.slice(1)}`;
      return `data:${mime};base64,${fs.readFileSync(String(p)).toString('base64')}`;
    } catch { return null; }
  });
}
