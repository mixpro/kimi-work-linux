// Typed wrapper around the preload bridge (window.kimi).

export interface Settings {
  provider: 'moonshot' | 'custom';
  baseURL: string;
  apiKey: string;
  model: string;
  permissionMode: 'ask' | 'full';
  keepAwake: boolean;
  theme: 'light' | 'dark';
  defaultWorkspace: string;
}

export interface Project { id: string; name: string; path: string; createdAt: number; }

export interface ToolCall {
  id: string; name: string; arguments: string;
  status?: 'pending' | 'running' | 'done' | 'error' | 'denied';
  result?: string;
}

export interface AttachmentRef { name: string; path: string; kind: 'image' | 'text' | 'skipped'; }

export interface Message {
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  toolCalls?: ToolCall[];
  ts: number;
  attachments?: (string | AttachmentRef)[];
  synthetic?: boolean;
}

export interface Goal {
  objective: string; criterion: string;
  round: number; maxRounds: number; budgetMin: number;
  status: 'active' | 'complete' | 'blocked' | 'failed' | 'stopped';
  summary?: string; startedAt: number; endedAt?: number;
}

export interface Session {
  id: string; title: string; mode: 'work' | 'chat'; projectId: string | null;
  createdAt: number; updatedAt: number; messages: Message[]; goal: Goal | null;
}

export interface SessionMeta {
  id: string; title: string; mode: 'work' | 'chat'; projectId: string | null;
  createdAt: number; updatedAt: number; hasGoal?: boolean;
}

export interface CronJob {
  id: string; name: string; type: 'agent' | 'shell' | 'python' | 'once';
  cron?: string; at?: number; describe?: string;
  payload: { prompt?: string; command?: string; code?: string };
  enabled: boolean; nextAt?: number | null; lastRunAt?: number; lastResult?: string;
}

export type KimiEvent =
  | { type: 'delta'; sessionId: string; content: string; reasoning: string }
  | { type: 'tool'; sessionId: string; tool: { id: string; name: string; args: any; status: string; result?: string } }
  | { type: 'done'; sessionId: string }
  | { type: 'error'; sessionId: string; error: string }
  | { type: 'permission'; sessionId: string; requestId: string; tool: string; args: any }
  | { type: 'goal'; sessionId: string; goal: Goal }
  | { type: 'session:updated'; sessionId: string }
  | { type: 'sessions:changed' }
  | { type: 'projects:changed' }
  | { type: 'cron:changed' }
  | { type: 'settings:changed'; settings: Settings }
  | { type: 'demo:open'; sessionId: string };

interface KimiBridge {
  getSettings(): Promise<Settings>;
  saveSettings(patch: Partial<Settings>): Promise<Settings>;
  appInfo(): Promise<{ platform: string; versions: Record<string, string>; dataDir: string }>;
  listProjects(): Promise<Project[]>;
  pickAndAddProject(): Promise<Project | null>;
  addProject(path: string, name?: string): Promise<Project>;
  removeProject(id: string): Promise<void>;
  listSessions(): Promise<SessionMeta[]>;
  createSession(mode: 'work' | 'chat', projectId?: string | null): Promise<Session>;
  getSession(id: string): Promise<Session | null>;
  renameSession(id: string, title: string): Promise<Session | null>;
  deleteSession(id: string): Promise<void>;
  sendMessage(sessionId: string, text: string, attachments?: { path: string }[]): Promise<{ ok: boolean }>;
  stopChat(sessionId: string): Promise<void>;
  respondPermission(requestId: string, decision: 'once' | 'always' | 'deny'): Promise<void>;
  listCron(): Promise<CronJob[]>;
  createCron(job: Partial<CronJob>): Promise<CronJob>;
  removeCron(id: string): Promise<boolean>;
  toggleCron(id: string, enabled: boolean): Promise<boolean>;
  runCronNow(id: string): Promise<boolean>;
  openPath(p: string): Promise<void>;
  showItem(p: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  pickFiles(): Promise<string[]>;
  readImageData(path: string): Promise<string | null>;
  getFilePath(file: File): string;
  onEvent(cb: (ev: KimiEvent) => void): () => void;
}

export const kimi: KimiBridge = (window as any).kimi;
