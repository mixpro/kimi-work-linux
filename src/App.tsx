import React, { useCallback, useEffect, useRef, useState } from 'react';
import { kimi, KimiEvent, Project, Session, SessionMeta, Settings, CronJob } from './api';
import { Sidebar } from './components/Sidebar';
import { ChatView } from './components/ChatView';
import { CronView } from './components/CronView';
import { SettingsDialog } from './components/SettingsDialog';
import { PermissionDialog } from './components/PermissionDialog';
import { PlaceholderView } from './components/PlaceholderView';

export type View =
  | { kind: 'welcome' }
  | { kind: 'chat'; sessionId: string }
  | { kind: 'cron' }
  | { kind: 'plugins' }
  | { kind: 'webbridge' };

export interface PermissionReq { requestId: string; sessionId: string; tool: string; args: any; }

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [sessions, setSessions] = useState<SessionMeta[]>([]);
  const [cronJobs, setCronJobs] = useState<CronJob[]>([]);
  const [view, setView] = useState<View>({ kind: 'welcome' });
  const [mode, setMode] = useState<'work' | 'chat'>('work');
  const [session, setSession] = useState<Session | null>(null);
  const [streaming, setStreaming] = useState<{ content: string; reasoning: string } | null>(null);
  const [runningIds, setRunningIds] = useState<Set<string>>(new Set());
  const [permissionReq, setPermissionReq] = useState<PermissionReq | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [welcomeProject, setWelcomeProject] = useState<string | null>(null);
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  const reloadSessions = useCallback(() => { kimi.listSessions().then(setSessions); }, []);
  const reloadProjects = useCallback(() => { kimi.listProjects().then(setProjects); }, []);
  const reloadCron = useCallback(() => { kimi.listCron().then(setCronJobs).catch(() => {}); }, []);
  const loadSession = useCallback((id: string) => {
    kimi.getSession(id).then((s) => { if (s && sessionRef.current?.id === id) setSession(s); });
  }, []);

  useEffect(() => {
    kimi.getSettings().then((s) => { setSettings(s); document.body.dataset.theme = s.theme; });
    reloadSessions(); reloadProjects(); reloadCron();
    const off = kimi.onEvent((ev: KimiEvent) => {
      switch (ev.type) {
        case 'delta':
          if (sessionRef.current?.id === ev.sessionId) setStreaming({ content: ev.content, reasoning: ev.reasoning });
          break;
        case 'tool':
          if (sessionRef.current?.id === ev.sessionId) loadSession(ev.sessionId);
          break;
        case 'session:updated':
          if (sessionRef.current?.id === ev.sessionId) loadSession(ev.sessionId);
          break;
        case 'done':
        case 'error':
          setRunningIds((s) => { const n = new Set(s); n.delete(ev.sessionId); return n; });
          if (sessionRef.current?.id === ev.sessionId) { setStreaming(null); loadSession(ev.sessionId); }
          if (ev.type === 'error') { setError(ev.error); setTimeout(() => setError(null), 8000); }
          reloadSessions();
          break;
        case 'permission':
          setPermissionReq({ requestId: ev.requestId, sessionId: ev.sessionId, tool: ev.tool, args: ev.args });
          break;
        case 'goal':
          if (sessionRef.current?.id === ev.sessionId) loadSession(ev.sessionId);
          break;
        case 'sessions:changed': reloadSessions(); break;
        case 'projects:changed': reloadProjects(); break;
        case 'cron:changed': reloadCron(); break;
        case 'settings:changed':
          setSettings(ev.settings);
          document.body.dataset.theme = ev.settings.theme;
          break;
        case 'demo:open':
          openSession(ev.sessionId);
          break;
      }
    });
    return off;
  }, [reloadSessions, reloadProjects, reloadCron, loadSession]);

  const openSession = useCallback((id: string) => {
    setStreaming(null);
    setView({ kind: 'chat', sessionId: id });
    kimi.getSession(id).then((s) => { if (s) { setSession(s); setMode(s.mode); } });
  }, []);

  const newTask = useCallback(async () => {
    setStreaming(null);
    setSession(null);
    setView({ kind: 'welcome' });
  }, []);

  const send = useCallback(async (text: string, attachments: { path: string }[]) => {
    let sid = session?.id;
    if (!sid) {
      const s = await kimi.createSession(mode, mode === 'work' ? welcomeProject : null);
      setSession(s);
      setView({ kind: 'chat', sessionId: s.id });
      sid = s.id;
      reloadSessions();
    }
    setRunningIds((prev) => new Set(prev).add(sid!));
    setStreaming({ content: '', reasoning: '' });
    try {
      await kimi.sendMessage(sid, text, attachments);
      loadSession(sid);
    } catch (e: any) {
      setRunningIds((prev) => { const n = new Set(prev); n.delete(sid!); return n; });
      setStreaming(null);
      setError(e.message || String(e));
      setTimeout(() => setError(null), 8000);
    }
  }, [session, mode, welcomeProject, loadSession, reloadSessions]);

  const stop = useCallback(() => { if (session) kimi.stopChat(session.id); }, [session]);

  const deleteSession = useCallback(async (id: string) => {
    await kimi.deleteSession(id);
    if (sessionRef.current?.id === id) { setSession(null); setView({ kind: 'welcome' }); }
    reloadSessions();
  }, [reloadSessions]);

  if (!settings) return null;

  const running = session ? runningIds.has(session.id) : false;

  return (
    <div className="app">
      <Sidebar
        mode={mode}
        setMode={setMode}
        view={view}
        onNavigate={setView}
        onNewTask={newTask}
        sessions={sessions}
        projects={projects}
        activeSessionId={session?.id ?? null}
        onOpenSession={openSession}
        onDeleteSession={deleteSession}
        onRenameSession={(id, title) => kimi.renameSession(id, title).then(reloadSessions)}
        onMountProject={() => kimi.pickAndAddProject()}
        onRemoveProject={(id) => kimi.removeProject(id)}
        onOpenSettings={() => setShowSettings(true)}
      />
      <main className="main">
        {view.kind === 'welcome' && (
          <ChatView
            key="welcome"
            session={null}
            mode={mode}
            settings={settings}
            projects={projects}
            streaming={null}
            running={false}
            selectedProject={welcomeProject}
            onSelectProject={setWelcomeProject}
            onSend={send}
            onStop={stop}
            onSettingsChange={(patch) => kimi.saveSettings(patch)}
          />
        )}
        {view.kind === 'chat' && session && (
          <ChatView
            key={session.id}
            session={session}
            mode={session.mode}
            settings={settings}
            projects={projects}
            streaming={streaming}
            running={running}
            selectedProject={session.projectId}
            onSelectProject={() => {}}
            onSend={send}
            onStop={stop}
            onSettingsChange={(patch) => kimi.saveSettings(patch)}
          />
        )}
        {view.kind === 'chat' && !session && <div className="loading">Loading…</div>}
        {view.kind === 'cron' && <CronView jobs={cronJobs} onRefresh={reloadCron} />}
        {view.kind === 'plugins' && (
          <PlaceholderView
            title="Plugins"
            text="The plugin marketplace (MCP tools with OAuth, invoked via / in the composer) is part of Moonshot's cloud service. It is not available in this Linux build — the core agent tools (files, shell, Python, web fetch, scheduling) are built in."
          />
        )}
        {view.kind === 'webbridge' && (
          <PlaceholderView
            title="WebBridge"
            text="WebBridge drives your real signed-in browser through the Chrome DevTools Protocol. It is not part of this core Linux build."
          />
        )}
      </main>
      {permissionReq && (
        <PermissionDialog
          req={permissionReq}
          onRespond={(decision) => {
            kimi.respondPermission(permissionReq.requestId, decision);
            setPermissionReq(null);
          }}
        />
      )}
      {showSettings && <SettingsDialog settings={settings} onClose={() => setShowSettings(false)} />}
      {error && <div className="toast-error">{error}</div>}
    </div>
  );
}
