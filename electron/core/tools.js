// Agent tools with a workspace jail: file and command operations are confined
// to the user's mounted workspace folders (projects). Mirrors Kimi Work's
// "mount a folder, agent acts inside it" model.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { parseCron, describeCron } from './cron.js';

const MAX_READ_BYTES = 100 * 1024;
const MAX_CMD_OUTPUT = 50 * 1024;
const MAX_CMD_TIMEOUT = 300;

export class Jail {
  constructor(mounts = []) {
    this.mounts = mounts.map((m) => {
      try { return fs.realpathSync(m); } catch { return path.resolve(m); }
    });
  }

  resolve(p, { mustExist = false } = {}) {
    if (typeof p !== 'string' || !p.trim()) throw new Error('path is required');
    let abs = p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p;
    if (!path.isAbsolute(abs)) {
      if (!this.mounts.length) throw new Error('relative path used but no workspace folder is mounted');
      abs = path.join(this.mounts[0], abs);
    }
    abs = path.resolve(abs);
    let real = abs;
    try { real = fs.realpathSync(abs); }
    catch { if (mustExist) throw new Error(`path does not exist: ${abs}`); }
    // For new files, jail-check the nearest existing ancestor.
    let probe = real;
    while (!fs.existsSync(probe)) {
      const parent = path.dirname(probe);
      if (parent === probe) break;
      probe = parent;
    }
    let realProbe = probe;
    try { realProbe = fs.realpathSync(probe); } catch { /* keep */ }
    const inside = this.mounts.some((m) => realProbe === m || realProbe.startsWith(m + path.sep));
    if (!inside) {
      throw new Error(`path "${abs}" is outside the mounted workspace folders. Allowed roots: ${this.mounts.join(', ') || '(none mounted)'}`);
    }
    return abs;
  }
}

export function toolSchemas() {
  const str = (d) => ({ type: 'string', description: d });
  return [
    { type: 'function', function: { name: 'list_directory', description: 'List files and folders in a directory of the mounted workspace.', parameters: { type: 'object', properties: { path: str('Absolute path (or relative to the first mounted folder)'), recursive: { type: 'boolean', description: 'Recurse into subdirectories (default false)' } }, required: ['path'] } } },
    { type: 'function', function: { name: 'read_file', description: 'Read a text file from the workspace. Returns up to 100KB / 2000 lines.', parameters: { type: 'object', properties: { path: str('File path'), offset: { type: 'integer', description: 'Start line (1-based)' }, limit: { type: 'integer', description: 'Max lines' } }, required: ['path'] } } },
    { type: 'function', function: { name: 'write_file', description: 'Write content to a file in the workspace, creating parent folders. Overwrites existing files.', parameters: { type: 'object', properties: { path: str('File path'), content: str('Full file content') }, required: ['path', 'content'] } } },
    { type: 'function', function: { name: 'edit_file', description: 'Replace an exact string in a workspace file.', parameters: { type: 'object', properties: { path: str('File path'), old_string: str('Exact text to replace (must appear exactly once unless replace_all)'), new_string: str('Replacement text'), replace_all: { type: 'boolean' } }, required: ['path', 'old_string', 'new_string'] } } },
    { type: 'function', function: { name: 'run_command', description: 'Run a shell command (bash) with working directory inside the workspace. Max 300s.', parameters: { type: 'object', properties: { command: str('The command to run'), cwd: str('Working directory (inside workspace); defaults to the first mounted folder'), timeout_seconds: { type: 'integer' } }, required: ['command'] } } },
    { type: 'function', function: { name: 'run_python', description: 'Run Python 3 code. Working directory is the first mounted folder.', parameters: { type: 'object', properties: { code: str('Python source to execute'), timeout_seconds: { type: 'integer' } }, required: ['code'] } } },
    { type: 'function', function: { name: 'fetch_url', description: 'Fetch a public URL and return its text content (HTML stripped).', parameters: { type: 'object', properties: { url: str('http(s) URL') }, required: ['url'] } } },
    { type: 'function', function: { name: 'get_current_time', description: 'Get the current local date/time and timezone.', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'schedule_task', description: 'Create a scheduled task (cron). Types: "agent" (runs a prompt as an agent), "shell" (runs a command), "python" (runs code).', parameters: { type: 'object', properties: { name: str('Short task name'), cron: str('5-field cron expression, e.g. "0 3 * * *" for daily 3:00'), task_type: { type: 'string', enum: ['agent', 'shell', 'python'] }, prompt: str('Prompt for agent tasks'), command: str('Command for shell tasks'), code: str('Source for python tasks') }, required: ['name', 'cron', 'task_type'] } } },
    { type: 'function', function: { name: 'list_scheduled_tasks', description: 'List all scheduled tasks with their schedules and status.', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'cancel_scheduled_task', description: 'Delete a scheduled task by id.', parameters: { type: 'object', properties: { id: str('Task id from list_scheduled_tasks') }, required: ['id'] } } },
    { type: 'function', function: { name: 'report_goal_status', description: 'Only in goal mode: report whether the active goal is complete or blocked.', parameters: { type: 'object', properties: { status: { type: 'string', enum: ['complete', 'blocked', 'progress'] }, summary: str('What was achieved or why blocked') }, required: ['status', 'summary'] } } },
  ];
}

// Tools that mutate state / run code — these require user approval in "ask" mode.
export const SIDE_EFFECT_TOOLS = new Set(['write_file', 'edit_file', 'run_command', 'run_python', 'fetch_url', 'schedule_task', 'cancel_scheduled_task']);

function exec(cmd, args, opts, timeoutSec) {
  const timeout = Math.min(Math.max(timeoutSec ?? 60, 1), MAX_CMD_TIMEOUT) * 1000;
  return new Promise((resolve) => {
    execFile(cmd, args, { ...opts, timeout, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      let out = '';
      if (stdout) out += stdout;
      if (stderr) out += (out ? '\n' : '') + stderr;
      if (out.length > MAX_CMD_OUTPUT) out = out.slice(0, MAX_CMD_OUTPUT) + `\n… (output truncated at ${MAX_CMD_OUTPUT} bytes)`;
      if (err) {
        const why = err.killed ? `timed out after ${timeout / 1000}s` : `exited with code ${err.code}`;
        resolve({ isError: true, content: `${out ? out + '\n' : ''}(command ${why})` });
      } else {
        resolve({ content: out || '(no output)' });
      }
    });
  });
}

// ctx: { jail, cronStore: {add,list,remove}, onGoalStatus, fetchImpl }
export async function executeTool(name, args, ctx) {
  const { jail } = ctx;
  try {
    switch (name) {
      case 'list_directory': {
        const dir = jail.resolve(args.path, { mustExist: true });
        const st = fs.statSync(dir);
        if (!st.isDirectory()) return { isError: true, content: `${dir} is not a directory` };
        const lines = [];
        const walk = (d, depth, prefix) => {
          if (lines.length > 500) return;
          for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
            if (lines.length > 500) { lines.push('… (listing truncated)'); return; }
            lines.push(`${prefix}${e.isDirectory() ? '📁' : '📄'} ${e.name}`);
            if (args.recursive && e.isDirectory() && depth < 8 && !e.name.startsWith('.') && e.name !== 'node_modules') {
              walk(path.join(d, e.name), depth + 1, prefix + '  ');
            }
          }
        };
        walk(dir, 0, '');
        return { content: lines.join('\n') || '(empty directory)' };
      }
      case 'read_file': {
        const file = jail.resolve(args.path, { mustExist: true });
        const stat = fs.statSync(file);
        if (stat.size > 100 * 1024 * 1024) return { isError: true, content: 'file too large (>100MB)' };
        let text = fs.readFileSync(file, 'utf8');
        let lines = text.split('\n');
        const total = lines.length;
        const offset = Math.max(1, args.offset ?? 1);
        const limit = Math.min(args.limit ?? 2000, 2000);
        lines = lines.slice(offset - 1, offset - 1 + limit);
        text = lines.join('\n');
        if (text.length > MAX_READ_BYTES) text = text.slice(0, MAX_READ_BYTES) + '\n… (truncated)';
        const note = total > limit ? `(lines ${offset}-${offset + lines.length - 1} of ${total})` : `(${total} lines)`;
        return { content: `${note}\n${text}` };
      }
      case 'write_file': {
        const file = jail.resolve(args.path);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, args.content ?? '');
        return { content: `wrote ${Buffer.byteLength(args.content ?? '')} bytes to ${file}` };
      }
      case 'edit_file': {
        const file = jail.resolve(args.path, { mustExist: true });
        const text = fs.readFileSync(file, 'utf8');
        const count = text.split(args.old_string).length - 1;
        if (count === 0) return { isError: true, content: 'old_string not found in file' };
        if (count > 1 && !args.replace_all) return { isError: true, content: `old_string appears ${count} times; pass replace_all or a more unique string` };
        fs.writeFileSync(file, text.split(args.old_string).join(args.new_string));
        return { content: `edited ${file} (${count} replacement${count > 1 ? 's' : ''})` };
      }
      case 'run_command': {
        const cwd = args.cwd ? jail.resolve(args.cwd, { mustExist: true }) : jail.mounts[0];
        if (!cwd) return { isError: true, content: 'no workspace folder mounted' };
        return exec('bash', ['-c', args.command], { cwd, env: process.env }, args.timeout_seconds);
      }
      case 'run_python': {
        const cwd = jail.mounts[0] || os.tmpdir();
        const tmp = path.join(os.tmpdir(), `kimi-tool-${Date.now()}-${Math.random().toString(36).slice(2)}.py`);
        fs.writeFileSync(tmp, args.code);
        try { return await exec('python3', [tmp], { cwd, env: process.env }, args.timeout_seconds); }
        finally { try { fs.unlinkSync(tmp); } catch { /* ignore */ } }
      }
      case 'fetch_url': {
        const fetchImpl = ctx.fetchImpl || fetch;
        const u = new URL(args.url);
        if (!/^https?:$/.test(u.protocol)) return { isError: true, content: 'only http(s) URLs allowed' };
        const res = await fetchImpl(u, { signal: AbortSignal.timeout(20000) });
        if (!res.ok) return { isError: true, content: `HTTP ${res.status}` };
        let text = await res.text();
        if ((res.headers.get('content-type') || '').includes('html')) {
          text = text.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
        }
        if (text.length > MAX_CMD_OUTPUT) text = text.slice(0, MAX_CMD_OUTPUT) + '\n… (truncated)';
        return { content: text.trim() || '(empty page)' };
      }
      case 'get_current_time': {
        const d = new Date();
        return { content: `${d.toLocaleString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })} (${Intl.DateTimeFormat().resolvedOptions().timeZone})` };
      }
      case 'schedule_task': {
        let nextAt;
        try {
          parseCron(args.cron);
          nextAt = (await import('./cron.js')).nextFire(args.cron);
        } catch (e) { return { isError: true, content: `invalid cron: ${e.message}` }; }
        if (!nextAt) return { isError: true, content: 'cron expression never fires' };
        const payload = args.task_type === 'agent' ? { prompt: args.prompt } : args.task_type === 'shell' ? { command: args.command } : { code: args.code };
        if (!Object.values(payload)[0]) return { isError: true, content: `${args.task_type} task needs its ${Object.keys(payload)[0]}` };
        const job = ctx.cronStore.add({ name: args.name, cron: args.cron, type: args.task_type, payload });
        return { content: `scheduled "${job.name}" (${describeCron(job.cron)}), id ${job.id}, next run ${new Date(nextAt).toLocaleString()}` };
      }
      case 'list_scheduled_tasks': {
        const jobs = ctx.cronStore.list();
        if (!jobs.length) return { content: '(no scheduled tasks)' };
        return { content: jobs.map((j) => `- [${j.id}] ${j.name} — ${j.type === 'once' ? `once at ${new Date(j.at).toLocaleString()}` : describeCron(j.cron)}${j.enabled === false ? ' (disabled)' : ''}${j.nextAt ? `, next ${new Date(j.nextAt).toLocaleString()}` : ''}`).join('\n') };
      }
      case 'cancel_scheduled_task': {
        const ok = ctx.cronStore.remove(args.id);
        return { content: ok ? `cancelled task ${args.id}` : `no task with id ${args.id}` };
      }
      case 'report_goal_status': {
        ctx.onGoalStatus?.(args.status, args.summary);
        return { content: `goal status recorded: ${args.status}` };
      }
      default:
        return { isError: true, content: `unknown tool "${name}"` };
    }
  } catch (e) {
    return { isError: true, content: `Error: ${e.message}` };
  }
}
