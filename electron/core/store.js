// JSON-file persistence for settings, sessions, projects and cron jobs.
// Data lives in <userData>/kimi-work/ (Electron userData dir, or a custom dir in tests).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const uid = () => crypto.randomBytes(8).toString('hex');

const DEFAULT_SETTINGS = {
  provider: 'moonshot', // 'moonshot' | 'custom'
  baseURL: 'https://api.moonshot.ai/v1',
  apiKey: '',
  model: 'kimi-k2.6',
  permissionMode: 'ask', // 'ask' | 'full'
  keepAwake: false,
  theme: 'light',
  defaultWorkspace: '', // set on first run
};

export class Store {
  constructor(dir) {
    this.dir = dir;
    this.sessionsDir = path.join(dir, 'sessions');
    fs.mkdirSync(this.sessionsDir, { recursive: true });
  }

  _file(name) { return path.join(this.dir, `${name}.json`); }

  _read(name, fallback) {
    try { return JSON.parse(fs.readFileSync(this._file(name), 'utf8')); }
    catch { return fallback; }
  }

  _write(name, value) {
    const tmp = this._file(name) + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
    fs.renameSync(tmp, this._file(name));
  }

  // ---- settings ----
  getSettings() {
    const s = { ...DEFAULT_SETTINGS, ...this._read('settings', {}) };
    if (!s.defaultWorkspace) {
      s.defaultWorkspace = path.join(process.env.HOME || '~', 'Documents', 'KimiWorkspace');
      fs.mkdirSync(s.defaultWorkspace, { recursive: true });
      this._write('settings', s);
    }
    return s;
  }
  saveSettings(patch) {
    const s = { ...this.getSettings(), ...patch };
    this._write('settings', s);
    return s;
  }

  // ---- projects (mounted workspace folders) ----
  getProjects() { return this._read('projects', []); }
  addProject({ name, path: p }) {
    const projects = this.getProjects();
    if (projects.some((x) => x.path === p)) return projects.find((x) => x.path === p);
    const project = { id: uid(), name: name || path.basename(p), path: p, createdAt: Date.now() };
    projects.push(project);
    this._write('projects', projects);
    return project;
  }
  removeProject(id) {
    this._write('projects', this.getProjects().filter((p) => p.id !== id));
  }

  // ---- sessions ----
  listSessions() {
    return this._read('sessions-index', []);
  }
  _saveIndex(index) { this._write('sessions-index', index); }

  createSession({ mode = 'work', projectId = null, title = 'New chat' }) {
    const session = {
      id: uid(), title, mode, projectId,
      createdAt: Date.now(), updatedAt: Date.now(),
      messages: [], goal: null,
    };
    fs.writeFileSync(path.join(this.sessionsDir, `${session.id}.json`), JSON.stringify(session, null, 2));
    const index = this.listSessions();
    index.unshift({ id: session.id, title, mode, projectId, createdAt: session.createdAt, updatedAt: session.updatedAt });
    this._saveIndex(index);
    return session;
  }

  getSession(id) {
    try { return JSON.parse(fs.readFileSync(path.join(this.sessionsDir, `${id}.json`), 'utf8')); }
    catch { return null; }
  }

  saveSession(session) {
    session.updatedAt = Date.now();
    fs.writeFileSync(path.join(this.sessionsDir, `${session.id}.json`), JSON.stringify(session, null, 2));
    const index = this.listSessions();
    const i = index.findIndex((s) => s.id === session.id);
    const entry = { id: session.id, title: session.title, mode: session.mode, projectId: session.projectId, createdAt: session.createdAt, updatedAt: session.updatedAt, hasGoal: !!session.goal };
    if (i >= 0) index[i] = entry; else index.unshift(entry);
    index.sort((a, b) => b.updatedAt - a.updatedAt);
    this._saveIndex(index);
  }

  deleteSession(id) {
    try { fs.unlinkSync(path.join(this.sessionsDir, `${id}.json`)); } catch { /* gone */ }
    this._saveIndex(this.listSessions().filter((s) => s.id !== id));
  }

  // ---- cron jobs ----
  getCronJobs() { return this._read('cron', []); }
  saveCronJobs(jobs) { this._write('cron', jobs); }
}
