import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { kimi, AttachmentRef, Message, Project, Session, Settings, ToolCall } from '../api';
import { Markdown } from './Markdown';
import { KimiLogo } from './Logo';
import { AttachmentCard, ImageAttachment } from './AttachmentCard';
import { splitUserContent } from '../attachments';
import {
  IconPlus, IconShield, IconChevronDown, IconArrowUp, IconStop, IconFolder,
  IconTerminal, IconFile, IconClock, IconGlobe, IconCheck, IconX, IconAttach, IconSparkle,
} from '../icons';

const MODELS = ['kimi-k2.6', 'kimi-k2.6-thinking', 'kimi-k3', 'kimi-k2.7-code'];

const TOOL_ICONS: Record<string, React.ReactNode> = {
  run_command: <IconTerminal size={14} />, run_python: <IconTerminal size={14} />,
  read_file: <IconFile size={14} />, write_file: <IconFile size={14} />, edit_file: <IconFile size={14} />,
  list_directory: <IconFolder size={14} />, fetch_url: <IconGlobe size={14} />,
  schedule_task: <IconClock size={14} />, list_scheduled_tasks: <IconClock size={14} />, cancel_scheduled_task: <IconClock size={14} />,
};

function ToolCard({ call }: { call: ToolCall }) {
  const [open, setOpen] = useState(false);
  let args: any = {};
  try { args = JSON.parse(call.arguments || '{}'); } catch { /* keep */ }
  const summary =
    call.name === 'run_command' ? args.command
    : call.name === 'run_python' ? (args.code || '').split('\n')[0]
    : call.name === 'fetch_url' ? args.url
    : args.path || args.name || args.prompt || args.url || '';
  const statusIcon =
    call.status === 'running' || call.status === 'pending' ? <span className="spinner" />
    : call.status === 'denied' ? <IconX size={13} className="tool-denied" />
    : call.status === 'error' ? <IconX size={13} className="tool-error" />
    : <IconCheck size={13} className="tool-ok" />;
  return (
    <div className={`tool-card ${call.status || ''}`}>
      <div className="tool-head" onClick={() => setOpen(!open)}>
        {TOOL_ICONS[call.name] || <IconSparkle size={14} />}
        <span className="tool-name">{call.name.replace(/_/g, ' ')}</span>
        <span className="tool-summary">{String(summary || '').slice(0, 90)}</span>
        {statusIcon}
        <IconChevronDown size={13} style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }} />
      </div>
      {open && (
        <div className="tool-body">
          {call.name === 'run_python' && args.code ? <pre>{args.code}</pre>
            : call.name === 'write_file' && args.content ? <pre>{args.content.slice(0, 2000)}{args.content.length > 2000 ? '\n…' : ''}</pre>
            : <pre>{JSON.stringify(args, null, 2).slice(0, 2000)}</pre>}
          {call.result != null && (
            <pre className="tool-result">{String(call.result).slice(0, 4000)}{String(call.result).length > 4000 ? '\n… (truncated)' : ''}</pre>
          )}
        </div>
      )}
    </div>
  );
}

function AssistantMessage({ msg, streaming }: { msg: Message; streaming?: boolean }) {
  const [showThinking, setShowThinking] = useState(false);
  return (
    <div className="msg assistant">
      {msg.reasoning ? (
        <div className="thinking">
          <button className="thinking-toggle" onClick={() => setShowThinking(!showThinking)}>
            <IconSparkle size={13} /> Thinking {showThinking ? '▾' : '▸'}
          </button>
          {showThinking && <div className="thinking-body">{msg.reasoning}</div>}
        </div>
      ) : null}
      {msg.content ? <Markdown text={msg.content} /> : null}
      {streaming && !msg.content && !msg.toolCalls?.length && <div className="typing"><span /><span /><span /></div>}
      {streaming && msg.content && <span className="cursor" />}
      {msg.toolCalls?.map((c) => <ToolCard key={c.id} call={c} />)}
    </div>
  );
}

function UserMessage({ msg }: { msg: Message }) {
  const { text, files } = useMemo(() => splitUserContent(msg.content), [msg.content]);
  const attachments = msg.attachments ?? [];
  const images = attachments.filter((a): a is AttachmentRef => typeof a !== 'string' && a.kind === 'image');
  // Legacy string notes and skipped files render as plain chips; text
  // attachments are covered by their cards, images by thumbnails.
  const chips = attachments
    .map((a) => (typeof a === 'string' ? a : a.kind === 'skipped' ? a.name : null))
    .filter(Boolean) as string[];
  return (
    <div className={`msg user ${msg.synthetic ? 'synthetic' : ''}`}>
      <div className="user-msg-body">
        {text && <div className="user-bubble">{text}</div>}
        {chips.length > 0 && (
          <div className="chips">{chips.map((n) => <span className="chip" key={n}><IconAttach size={12} /> {n}</span>)}</div>
        )}
        {images.map((a) => <ImageAttachment key={a.path} name={a.name} path={a.path} />)}
        {files.map((f, idx) => <AttachmentCard key={`${f.name}-${idx}`} file={f} />)}
      </div>
    </div>
  );
}

interface Props {
  session: Session | null;
  mode: 'work' | 'chat';
  settings: Settings;
  projects: Project[];
  streaming: { content: string; reasoning: string } | null;
  running: boolean;
  selectedProject: string | null;
  onSelectProject(id: string | null): void;
  onSend(text: string, attachments: { path: string }[]): void;
  onStop(): void;
  onSettingsChange(patch: Partial<Settings>): void;
}

export function ChatView(p: Props) {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<string[]>([]);
  const [menu, setMenu] = useState<'none' | 'permission' | 'model' | 'project'>('none');
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const empty = !p.session || p.session.messages.length === 0;

  const onDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const paths = Array.from(e.dataTransfer.files)
      .map((f) => { try { return kimi.getFilePath(f); } catch { return ''; } })
      .filter(Boolean);
    if (paths.length) setAttachments((a) => [...new Set([...a, ...paths])].slice(0, 8));
  };

  useLayoutEffect(() => {
    const ta = taRef.current;
    if (ta) { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 220) + 'px'; }
  }, [text]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [p.session?.messages.length, p.streaming?.content]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu('none');
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);

  const submit = () => {
    const t = text.trim();
    if ((!t && !attachments.length) || p.running) return;
    p.onSend(t, attachments.map((path) => ({ path })));
    setText('');
    setAttachments([]);
  };

  const attach = async () => {
    const files = await kimi.pickFiles();
    if (files.length) setAttachments((a) => [...a, ...files].slice(0, 8));
  };

  const goal = p.session?.goal;
  const project = p.projects.find((x) => x.id === p.selectedProject);

  const composer = (
    <div className={`composer-wrap ${dragging ? 'dragging' : ''}`}>
      {dragging && <div className="drop-hint">Drop files to attach</div>}
      <div className="composer">
        {attachments.length > 0 && (
          <div className="chips">
            {attachments.map((a) => (
              <span className="chip" key={a}>
                <IconAttach size={12} /> {a.split('/').pop()}
                <button className="icon-btn" onClick={() => setAttachments((x) => x.filter((y) => y !== a))}><IconX size={11} /></button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={taRef}
          className="composer-input"
          placeholder={p.mode === 'work' ? 'Ask anything, or task an agent…  ( /goal <objective> for goal mode )' : 'Ask anything…'}
          value={text}
          rows={1}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
          }}
        />
        <div className="composer-row">
          <button className="circle-btn ghost" title="Attach files" onClick={attach}><IconPlus size={17} /></button>

          <div className="pill-menu-wrap" onClick={(e) => e.stopPropagation()}>
            <button className="pill" onClick={() => setMenu(menu === 'permission' ? 'none' : 'permission')}>
              <IconShield size={14} />
              {p.settings.permissionMode === 'full' ? 'Full access' : 'Ask permissions'}
              <IconChevronDown size={13} />
            </button>
            {menu === 'permission' && (
              <div className="menu">
                <div className={`menu-item ${p.settings.permissionMode === 'ask' ? 'sel' : ''}`}
                  onClick={() => { p.onSettingsChange({ permissionMode: 'ask' }); setMenu('none'); }}>
                  <IconShield size={14} /> Ask permissions
                  <span className="menu-hint">Review every action before it runs</span>
                </div>
                <div className={`menu-item ${p.settings.permissionMode === 'full' ? 'sel' : ''}`}
                  onClick={() => { p.onSettingsChange({ permissionMode: 'full' }); setMenu('none'); }}>
                  <IconShield size={14} /> Full access
                  <span className="menu-hint">Let the agent act without asking</span>
                </div>
              </div>
            )}
          </div>

          <div style={{ flex: 1 }} />

          {p.mode === 'work' && (
            <div className="segmented" title="Agent Swarm (300 parallel sub-agents) is part of Moonshot's cloud service — this Linux build runs a single agent">
              <span className="seg active">Agent</span>
              <span className="seg disabled">Agent Swarm</span>
            </div>
          )}

          <div className="pill-menu-wrap" onClick={(e) => e.stopPropagation()}>
            <button className="pill" onClick={() => setMenu(menu === 'model' ? 'none' : 'model')}>
              {p.settings.model} <IconChevronDown size={13} />
            </button>
            {menu === 'model' && (
              <div className="menu">
                {MODELS.map((m) => (
                  <div key={m} className={`menu-item ${p.settings.model === m ? 'sel' : ''}`}
                    onClick={() => { p.onSettingsChange({ model: m }); setMenu('none'); }}>
                    {m}
                  </div>
                ))}
              </div>
            )}
          </div>

          {p.running ? (
            <button className="send-btn running" title="Stop" onClick={p.onStop}><IconStop size={14} /></button>
          ) : (
            <button className="send-btn" title="Send" disabled={!text.trim() && !attachments.length} onClick={submit}>
              <IconArrowUp size={16} />
            </button>
          )}
        </div>
      </div>

      {p.mode === 'work' && (
        <div className="pill-menu-wrap" onClick={(e) => e.stopPropagation()}>
          <button className="project-chip" onClick={() => setMenu(menu === 'project' ? 'none' : 'project')}>
            <IconFolder size={14} /> {project ? project.name : 'Work in a project'} <IconChevronDown size={13} />
          </button>
          {menu === 'project' && (
            <div className="menu up">
              <div className={`menu-item ${!p.selectedProject ? 'sel' : ''}`} onClick={() => { p.onSelectProject(null); setMenu('none'); }}>
                Default workspace
                <span className="menu-hint">{p.settings.defaultWorkspace}</span>
              </div>
              {p.projects.map((pr) => (
                <div key={pr.id} className={`menu-item ${p.selectedProject === pr.id ? 'sel' : ''}`}
                  onClick={() => { p.onSelectProject(pr.id); setMenu('none'); }}>
                  <IconFolder size={14} /> {pr.name}
                  <span className="menu-hint">{pr.path}</span>
                </div>
              ))}
              <div className="menu-item" onClick={async () => { setMenu('none'); await kimi.pickAndAddProject(); }}>
                <IconPlus size={14} /> Mount a folder…
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      className="chat-view"
      onDragEnter={onDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {goal && goal.status === 'active' && (
        <div className="goal-banner">
          <IconSparkle size={15} />
          <div className="goal-text">
            <strong>Goal mode</strong> — round {goal.round}/{goal.maxRounds} · {goal.objective}
          </div>
          <button className="btn small" onClick={p.onStop}>Stop</button>
        </div>
      )}
      {goal && goal.status !== 'active' && (
        <div className={`goal-banner ${goal.status}`}>
          <IconSparkle size={15} />
          <div className="goal-text">
            <strong>Goal {goal.status}</strong>{goal.summary ? ` — ${goal.summary}` : ''}
          </div>
        </div>
      )}

      {empty ? (
        <div className="hero">
          <KimiLogo size={72} />
          <h1 className="hero-title">Let&apos;s take something off your plate</h1>
          <div className="beta-pill">Beta Preview</div>
          {composer}
        </div>
      ) : (
        <>
          <div className="messages" ref={listRef}>
            {p.session!.messages.map((m, i) =>
              m.role === 'user' ? (
                <UserMessage key={i} msg={m} />
              ) : (
                <AssistantMessage key={i} msg={m} />
              ),
            )}
            {p.streaming && (
              <AssistantMessage
                msg={{ role: 'assistant', content: p.streaming.content, reasoning: p.streaming.reasoning, ts: Date.now() }}
                streaming
              />
            )}
          </div>
          {composer}
        </>
      )}
    </div>
  );
}
