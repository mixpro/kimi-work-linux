import React, { useEffect, useState } from 'react';
import { Project, SessionMeta } from '../api';
import {
  IconPlusCircle, IconPlug, IconClock, IconGlobe, IconFolder, IconMonitor,
  IconSparkle, IconTrash, IconEdit, IconSidebar, IconSettings, IconCheck, IconX, IconChevronDown, IconChevronRight, IconDot,
} from '../icons';
import type { View } from '../App';

interface Props {
  mode: 'work' | 'chat';
  setMode(m: 'work' | 'chat'): void;
  view: View;
  onNavigate(v: View): void;
  onNewTask(): void;
  sessions: SessionMeta[];
  projects: Project[];
  activeSessionId: string | null;
  onOpenSession(id: string): void;
  onDeleteSession(id: string): void;
  onRenameSession(id: string, title: string): void;
  onMountProject(): void;
  onRemoveProject(id: string): void;
  onOpenSettings(): void;
}

function SessionRow({ s, active, onOpen, onDelete, onRename }: {
  s: SessionMeta; active: boolean;
  onOpen(): void; onDelete(): void; onRename(title: string): void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(s.title);
  if (editing) {
    return (
      <div className="side-item editing">
        <IconDot color="var(--text-3)" />
        <input
          autoFocus value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { onRename(title.trim() || s.title); setEditing(false); }
            if (e.key === 'Escape') setEditing(false);
          }}
        />
        <button className="icon-btn" onClick={() => { onRename(title.trim() || s.title); setEditing(false); }}><IconCheck size={13} /></button>
        <button className="icon-btn" onClick={() => setEditing(false)}><IconX size={13} /></button>
      </div>
    );
  }
  return (
    <div className={`side-item ${active ? 'active' : ''}`} onClick={onOpen}>
      <IconDot color={s.hasGoal ? '#7c5cff' : 'var(--text-3)'} />
      <span className="side-item-label" title={s.title}>{s.title}</span>
      <span className="side-item-actions">
        <button className="icon-btn" title="Rename" onClick={(e) => { e.stopPropagation(); setTitle(s.title); setEditing(true); }}><IconEdit size={13} /></button>
        <button className="icon-btn" title="Delete" onClick={(e) => { e.stopPropagation(); onDelete(); }}><IconTrash size={13} /></button>
      </span>
    </div>
  );
}

export function Sidebar(p: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(new Set());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); p.onNewTask(); }
      if ((e.ctrlKey || e.metaKey) && e.key === ',') { e.preventDefault(); p.onOpenSettings(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [p]);

  if (collapsed) {
    return (
      <aside className="sidebar collapsed">
        <button className="icon-btn lg" title="Expand sidebar" onClick={() => setCollapsed(false)}><IconSidebar size={17} /></button>
        <button className="icon-btn lg" title="New task (Ctrl+K)" onClick={p.onNewTask}><IconPlusCircle size={17} /></button>
        <button className="icon-btn lg" title="Scheduled tasks" onClick={() => p.onNavigate({ kind: 'cron' })}><IconClock size={17} /></button>
        <div style={{ flex: 1 }} />
        <button className="icon-btn lg" title="Settings" onClick={p.onOpenSettings}><IconSettings size={17} /></button>
      </aside>
    );
  }

  const modeSessions = p.sessions.filter((s) => s.mode === p.mode);
  const projectSessions = (pid: string) => modeSessions.filter((s) => s.projectId === pid);
  const looseSessions = modeSessions.filter((s) => !s.projectId || !p.projects.some((pr) => pr.id === s.projectId));

  return (
    <aside className="sidebar">
      <div className="side-top">
        <button className="icon-btn lg" title="Collapse sidebar" onClick={() => setCollapsed(true)}><IconSidebar size={16} /></button>
      </div>

      <div className="mode-toggle" role="tablist">
        <button className={p.mode === 'work' ? 'active' : ''} onClick={() => p.setMode('work')}>
          <IconMonitor size={14} /> Work
        </button>
        <button className={p.mode === 'chat' ? 'active' : ''} onClick={() => p.setMode('chat')}>
          <IconSparkle size={14} /> Chat
        </button>
      </div>

      <nav className="side-nav">
        <div className={`side-item strong ${p.view.kind === 'welcome' ? 'active' : ''}`} onClick={p.onNewTask}>
          <IconPlusCircle size={16} />
          <span className="side-item-label">New Task</span>
          <kbd className="kbd">Ctrl K</kbd>
        </div>
        <div className={`side-item ${p.view.kind === 'plugins' ? 'active' : ''}`} onClick={() => p.onNavigate({ kind: 'plugins' })}>
          <IconPlug size={16} /><span className="side-item-label">Plugins</span>
        </div>
        <div className={`side-item ${p.view.kind === 'cron' ? 'active' : ''}`} onClick={() => p.onNavigate({ kind: 'cron' })}>
          <IconClock size={16} /><span className="side-item-label">Scheduled Tasks</span>
        </div>
        <div className={`side-item ${p.view.kind === 'webbridge' ? 'active' : ''}`} onClick={() => p.onNavigate({ kind: 'webbridge' })}>
          <IconGlobe size={16} /><span className="side-item-label">WebBridge</span>
        </div>
      </nav>

      <div className="side-scroll">
        {p.mode === 'work' && (
          <div className="side-section">
            <div className="side-section-title">Project</div>
            {p.projects.map((pr) => {
              const kids = projectSessions(pr.id);
              const open = expandedProjects.has(pr.id);
              return (
                <React.Fragment key={pr.id}>
                  <div
                    className="side-item"
                    onClick={() => setExpandedProjects((s) => { const n = new Set(s); n.has(pr.id) ? n.delete(pr.id) : n.add(pr.id); return n; })}
                    title={pr.path}
                  >
                    {open ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
                    <IconFolder size={15} />
                    <span className="side-item-label">{pr.name}</span>
                    <span className="side-item-actions">
                      <button className="icon-btn" title="Unmount" onClick={(e) => { e.stopPropagation(); p.onRemoveProject(pr.id); }}><IconTrash size={13} /></button>
                    </span>
                  </div>
                  {open && kids.map((s) => (
                    <div className="side-nested" key={s.id}>
                      <SessionRow s={s} active={p.activeSessionId === s.id}
                        onOpen={() => p.onOpenSession(s.id)} onDelete={() => p.onDeleteSession(s.id)}
                        onRename={(t) => p.onRenameSession(s.id, t)} />
                    </div>
                  ))}
                </React.Fragment>
              );
            })}
            <div className="side-item dim" onClick={p.onMountProject}>
              <IconFolder size={15} /><span className="side-item-label">Mount a folder…</span>
            </div>
          </div>
        )}

        <div className="side-section">
          <div className="side-section-title">Chats</div>
          {(p.mode === 'chat' ? modeSessions : looseSessions).map((s) => (
            <SessionRow key={s.id} s={s} active={p.activeSessionId === s.id}
              onOpen={() => p.onOpenSession(s.id)} onDelete={() => p.onDeleteSession(s.id)}
              onRename={(t) => p.onRenameSession(s.id, t)} />
          ))}
          {(p.mode === 'chat' ? modeSessions : looseSessions).length === 0 && (
            <div className="side-empty">No chats yet</div>
          )}
        </div>
      </div>

      <div className="side-user" onClick={p.onOpenSettings} title="Settings">
        <div className="avatar">M</div>
        <span className="side-user-name">Moonshot</span>
        <span className="plan-badge">Linux</span>
        <IconSettings size={15} />
      </div>
    </aside>
  );
}
