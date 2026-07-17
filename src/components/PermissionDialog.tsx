import React, { useEffect } from 'react';
import type { PermissionReq } from '../App';
import { IconShield } from '../icons';

const TOOL_LABEL: Record<string, string> = {
  write_file: 'Write file', edit_file: 'Edit file', run_command: 'Run shell command',
  run_python: 'Run Python code', fetch_url: 'Fetch URL', schedule_task: 'Schedule task',
  cancel_scheduled_task: 'Cancel scheduled task',
};

function preview(tool: string, args: any): string {
  if (tool === 'run_command') return args.command || '';
  if (tool === 'run_python') return args.code || '';
  if (tool === 'write_file') return `${args.path}\n\n${(args.content || '').slice(0, 800)}${(args.content || '').length > 800 ? '\n…' : ''}`;
  if (tool === 'edit_file') return `${args.path}\n\n--- old ---\n${args.old_string}\n--- new ---\n${args.new_string}`;
  return JSON.stringify(args, null, 2);
}

export function PermissionDialog({ req, onRespond }: { req: PermissionReq; onRespond(d: 'once' | 'always' | 'deny'): void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onRespond('deny');
      if (e.key === 'Enter') onRespond('once');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onRespond]);

  return (
    <div className="overlay">
      <div className="dialog permission-dialog">
        <div className="dialog-title-row">
          <IconShield size={18} />
          <h2>Permission request</h2>
        </div>
        <p className="dialog-sub">
          The agent wants to <strong>{TOOL_LABEL[req.tool] || req.tool}</strong> on your machine.
        </p>
        <pre className="permission-preview">{preview(req.tool, req.args).slice(0, 1500)}</pre>
        <div className="dialog-actions spread">
          <button className="btn ghost" onClick={() => onRespond('deny')}>Deny</button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn outline" onClick={() => onRespond('always')}>Always allow “{TOOL_LABEL[req.tool] || req.tool}”</button>
            <button className="btn primary" autoFocus onClick={() => onRespond('once')}>Allow once</button>
          </div>
        </div>
      </div>
    </div>
  );
}
