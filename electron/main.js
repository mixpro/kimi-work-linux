// Kimi Work for Linux — Electron main process.

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { app, BrowserWindow, powerSaveBlocker } = require('electron');
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Store } from './core/store.js';
import { AgentRunner } from './core/agent.js';
import { CronEngine, nextFire } from './core/cron.js';
import { registerIpc } from './ipc.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEV_URL = process.env.KIMI_DEV_URL; // e.g. http://localhost:5188
const SMOKE = !!process.env.KIMI_SMOKE;

if (process.env.XDG_SESSION_TYPE === 'wayland') {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  app.commandLine.appendSwitch('enable-features', 'WaylandWindowDecorations');
}
app.commandLine.appendSwitch('disable-gpu-vsync');

// When installed as a system package, $0 is the wrapper script name — strip
// the RUN_AS_NODE footgun there too. The installed desktop file must match.
app.setDesktopName('kimi-work.desktop');
// Safe application ID: used for the app_id/WM class, the startup-notification
// ID, and the systemd scope name (a space in "Kimi Work" makes that scope
// invalid and can abort launches started from the desktop rather than a tty).
// userData stays ~/.config/Kimi Work because app.getPath() is derived from the
// package.json name before this override — see dataDir().
app.setName('kimi-work');

// Test/demo instances get their own Electron profile so they never fight the
// real app over the single-instance lock (they share the same app name).
if (process.env.KIMI_DATA_DIR) {
  app.setPath('userData', process.env.KIMI_DATA_DIR + '-electron-profile');
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  console.warn(`Another Kimi Work instance holds the single-instance lock (or a stale Singleton* lock exists in ${app.getPath('userData')}) — exiting.`);
  app.quit();
}

let win = null;
let store, runner, cronEngine, cronStoreFacade, powerBlockerId = null;

function dataDir() {
  if (process.env.KIMI_DATA_DIR) return process.env.KIMI_DATA_DIR;
  // app.name is 'Kimi Work' (productName), so userData is ~/.config/Kimi Work
  // out of the box — but normalize anyway in case productName ever changes.
  const parent = path.dirname(app.getPath('userData'));
  return path.join(parent, 'Kimi Work', 'kimi-work');
}

function broadcast(payload) {
  win?.webContents?.send('kimi:event', payload);
}

function sessionMounts(session) {
  const settings = store.getSettings();
  const projects = store.getProjects();
  const mounts = [];
  if (session?.projectId) {
    const p = projects.find((x) => x.id === session.projectId);
    if (p) mounts.push(p.path);
  }
  if (!mounts.length && settings.defaultWorkspace) mounts.push(settings.defaultWorkspace);
  for (const p of projects) if (!mounts.includes(p.path)) mounts.push(p.path);
  return mounts;
}

async function runCronJob(job) {
  store.getCronJobs(); // ensure loaded
  if (job.type === 'agent') {
    const session = store.createSession({ mode: 'work', title: `⏰ ${job.name}` });
    session.messages.push({ role: 'user', content: job.payload.prompt, ts: Date.now(), synthetic: true });
    store.saveSession(session);
    broadcast({ type: 'sessions:changed' });
    try {
      await runner.run(session, { onChange: () => { store.saveSession(session); broadcast({ type: 'session:updated', sessionId: session.id }); } });
      job.lastResult = 'ok';
    } catch (e) {
      job.lastResult = `error: ${e.message}`;
    }
    store.saveSession(session);
    broadcast({ type: 'session:updated', sessionId: session.id });
    broadcast({ type: 'sessions:changed' });
  } else {
    const { execFile } = await import('node:child_process');
    const cwd = store.getSettings().defaultWorkspace || process.env.HOME;
    const [cmd, args] = job.type === 'shell' ? ['bash', ['-c', job.payload.command]] : ['python3', ['-c', job.payload.code]];
    await new Promise((resolve) => {
      execFile(cmd, args, { cwd, timeout: 300_000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
        job.lastResult = ((stdout || '') + (stderr || '')).slice(0, 5000) || (err ? String(err) : '(no output)');
        resolve();
      });
    });
  }
}

function applyKeepAwake() {
  const want = store.getSettings().keepAwake;
  if (want && powerBlockerId == null) powerBlockerId = powerSaveBlocker.start('prevent-display-sleep');
  if (!want && powerBlockerId != null) { powerSaveBlocker.stop(powerBlockerId); powerBlockerId = null; }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800,
    minWidth: 940, minHeight: 600,
    title: 'Kimi Work',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    desktopName: 'kimi-work.desktop',
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.on('closed', () => { win = null; });
  if (DEV_URL) {
    win.loadURL(DEV_URL);
    if (process.env.KIMI_DEVTOOLS) win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(async () => {
  store = new Store(dataDir());
  const settings = store.getSettings();
  // Test-only override (smoke/demo drives) — never clobber a saved API key.
  if (process.env.KIMI_API_BASE && (SMOKE || process.env.KIMI_DEMO)) {
    const patch = { baseURL: process.env.KIMI_API_BASE, provider: 'custom' };
    if (process.env.KIMI_API_KEY != null) patch.apiKey = process.env.KIMI_API_KEY;
    store.saveSettings(patch);
  }

  runner = new AgentRunner({
    settings: () => store.getSettings(),
    mounts: sessionMounts,
    cronStore: null, // wired below
  });

  const jobs = store.getCronJobs();
  cronStoreFacade = {
    add(job) {
      const entry = { id: Math.random().toString(36).slice(2, 10), enabled: true, createdAt: Date.now(), ...job };
      entry.nextAt = entry.cron ? nextFire(entry.cron) : null;
      jobs.push(entry);
      store.saveCronJobs(jobs);
      broadcast({ type: 'cron:changed' });
      return entry;
    },
    list: () => jobs,
    remove(id) {
      const i = jobs.findIndex((j) => j.id === id);
      if (i < 0) return false;
      jobs.splice(i, 1);
      store.saveCronJobs(jobs);
      broadcast({ type: 'cron:changed' });
      return true;
    },
    save() { store.saveCronJobs(jobs); broadcast({ type: 'cron:changed' }); },
  };
  runner.cronStore = cronStoreFacade;

  cronEngine = new CronEngine({
    jobs,
    onFire: async (job) => { await runCronJob(job); store.saveCronJobs(jobs); broadcast({ type: 'cron:changed' }); },
  });
  cronEngine.start();
  applyKeepAwake();

  createWindow();
  registerIpc({
    store, runner, cronStore: cronStoreFacade,
    getWindow: () => win, broadcast, applyKeepAwake,
  });

  runner.on('event', (ev) => broadcast(ev));

  if (SMOKE) {
    const { runSmoke } = await import('./smoke.js');
    runSmoke({ store, runner, getWindow: () => win, app });
  } else if (process.env.KIMI_DEMO) {
    // Demo drive: populate a session against the mock backend and open it in
    // the UI, leaving the app running for inspection.
    const waitLoaded = async () => {
      for (let i = 0; i < 90; i++) {
        if (!win || win.isDestroyed()) return false;
        const wc = win.webContents;
        if (wc.getURL() && !wc.isLoading()) return true;
        await new Promise((r) => setTimeout(r, 500));
      }
      return false;
    };
    (async () => {
      if (!(await waitLoaded())) return console.error('demo: window never finished loading');
      await new Promise((r) => setTimeout(r, 800));
      store.saveSettings({ permissionMode: 'full' });
      const session = store.createSession({ mode: 'work', title: 'Organize my workspace' });
      broadcast({ type: 'sessions:changed' });
      broadcast({ type: 'demo:open', sessionId: session.id });
      const demoMsg = process.env.KIMI_DEMO_MSG || 'SMOKE_TOOL_TEST: create a hello file in the workspace';
      const userMsg = { role: 'user', content: demoMsg, ts: Date.now(), attachments: undefined };
      if (demoMsg === 'ATTACH_DEMO') {
        // Exercises collapsible attachment cards + image thumbnails.
        const sample = Array.from({ length: 40 }, (_, i) => `line ${i + 1}: sample attachment content for the collapsible card`).join('\n');
        userMsg.content = `please review these two files\n\n<attached-file name="sample-data.txt">\n${sample}\n</attached-file>`;
        userMsg.attachments = [
          { name: 'icon.png', path: path.join(__dirname, '..', 'assets', 'icon.png'), kind: 'image' },
          { name: 'sample-data.txt', path: '/tmp/sample-data.txt', kind: 'text' },
        ];
      }
      session.messages.push(userMsg);
      store.saveSession(session);
      broadcast({ type: 'session:updated', sessionId: session.id });
      try {
        await runner.run(session, { onChange: () => { store.saveSession(session); broadcast({ type: 'session:updated', sessionId: session.id }); } });
      } catch (e) { console.error('demo run failed:', e); }
      store.saveSession(session);
      broadcast({ type: 'session:updated', sessionId: session.id });
      broadcast({ type: 'done', sessionId: session.id });
      // For verification: capture the finished chat view.
      if (process.env.KIMI_DEMO_SHOT) {
        setTimeout(async () => {
          const img = await win.webContents.capturePage();
          (await import('node:fs')).writeFileSync(process.env.KIMI_DEMO_SHOT, img.toPNG());
          console.log('demo screenshot written to', process.env.KIMI_DEMO_SHOT);
        }, 1500);
      }
    })();
  }

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('second-instance', () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

app.on('window-all-closed', () => {
  cronEngine?.stop();
  if (process.platform !== 'darwin') app.quit();
});
