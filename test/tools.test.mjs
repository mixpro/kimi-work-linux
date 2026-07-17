import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Jail, executeTool, toolSchemas, SIDE_EFFECT_TOOLS } from '../electron/core/tools.js';

function tmpWs() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'kimi-tools-'));
}

function fakeCronStore() {
  const jobs = [];
  return {
    jobs,
    add(j) { const e = { id: 'job' + (jobs.length + 1), enabled: true, ...j }; jobs.push(e); return e; },
    list: () => jobs,
    remove(id) { const i = jobs.findIndex((j) => j.id === id); if (i < 0) return false; jobs.splice(i, 1); return true; },
  };
}

test('Jail confines paths to mounts', () => {
  const ws = tmpWs();
  const jail = new Jail([ws]);
  assert.equal(jail.resolve('a/b.txt'), path.join(ws, 'a/b.txt'));
  assert.equal(jail.resolve(path.join(ws, 'x.txt')), path.join(ws, 'x.txt'));
  assert.throws(() => jail.resolve('/etc/passwd'), /outside the mounted workspace/);
  assert.throws(() => jail.resolve(path.join(ws, '..', 'escape.txt')), /outside the mounted workspace/);
});

test('write_file / read_file / edit_file roundtrip inside the jail', async () => {
  const ws = tmpWs();
  const ctx = { jail: new Jail([ws]) };
  let r = await executeTool('write_file', { path: 'notes/todo.md', content: '# TODO\n- one\n' }, ctx);
  assert.match(r.content, /wrote 13 bytes/);
  assert.equal(fs.readFileSync(path.join(ws, 'notes/todo.md'), 'utf8'), '# TODO\n- one\n');

  r = await executeTool('read_file', { path: 'notes/todo.md' }, ctx);
  assert.match(r.content, /# TODO/);

  r = await executeTool('edit_file', { path: 'notes/todo.md', old_string: '- one', new_string: '- two' }, ctx);
  assert.match(r.content, /1 replacement/);
  r = await executeTool('edit_file', { path: 'notes/todo.md', old_string: 'nope', new_string: 'x' }, ctx);
  assert.equal(r.isError, true);

  r = await executeTool('write_file', { path: '/etc/evil.conf', content: 'x' }, ctx);
  assert.equal(r.isError, true);
  assert.match(r.content, /outside the mounted workspace/);
});

test('list_directory lists entries', async () => {
  const ws = tmpWs();
  fs.writeFileSync(path.join(ws, 'a.txt'), 'a');
  fs.mkdirSync(path.join(ws, 'sub'));
  const r = await executeTool('list_directory', { path: '.' }, { jail: new Jail([ws]) });
  assert.match(r.content, /a\.txt/);
  assert.match(r.content, /sub/);
});

test('run_command runs bash and reports failures', async () => {
  const ws = tmpWs();
  const ctx = { jail: new Jail([ws]) };
  let r = await executeTool('run_command', { command: 'echo hello && pwd' }, ctx);
  assert.match(r.content, /hello/);
  assert.match(r.content, new RegExp(ws.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  r = await executeTool('run_command', { command: 'exit 3' }, ctx);
  assert.equal(r.isError, true);
  assert.match(r.content, /code 3/);
  r = await executeTool('run_command', { command: 'sleep 10', timeout_seconds: 1 }, ctx);
  assert.equal(r.isError, true);
  assert.match(r.content, /timed out/);
});

test('run_python executes code', async () => {
  const ws = tmpWs();
  const r = await executeTool('run_python', { code: 'print(6 * 7)' }, { jail: new Jail([ws]) });
  assert.match(r.content, /42/);
});

test('schedule/list/cancel task tools', async () => {
  const ws = tmpWs();
  const cronStore = fakeCronStore();
  const ctx = { jail: new Jail([ws]), cronStore };
  let r = await executeTool('schedule_task', { name: 'daily report', cron: '0 3 * * *', task_type: 'agent', prompt: 'make the report' }, ctx);
  assert.match(r.content, /scheduled "daily report"/);
  r = await executeTool('schedule_task', { name: 'bad', cron: '99 * * * *', task_type: 'shell', command: 'true' }, ctx);
  assert.equal(r.isError, true);
  r = await executeTool('list_scheduled_tasks', {}, ctx);
  assert.match(r.content, /daily report/);
  assert.match(r.content, /Every day at 03:00/);
  r = await executeTool('cancel_scheduled_task', { id: cronStore.jobs[0].id }, ctx);
  assert.match(r.content, /cancelled/);
  assert.equal(cronStore.jobs.length, 0);
});

test('get_current_time and unknown tools', async () => {
  const ctx = { jail: new Jail([tmpWs()]) };
  const r = await executeTool('get_current_time', {}, ctx);
  assert.match(r.content, /20\d\d/);
  const bad = await executeTool('hack_everything', {}, ctx);
  assert.equal(bad.isError, true);
});

test('report_goal_status reaches the callback', async () => {
  let got = null;
  const ctx = { jail: new Jail([tmpWs()]), onGoalStatus: (s, sum) => { got = { s, sum }; } };
  await executeTool('report_goal_status', { status: 'complete', summary: 'done' }, ctx);
  assert.deepEqual(got, { s: 'complete', sum: 'done' });
});

test('tool schemas are valid OpenAI function definitions', () => {
  const schemas = toolSchemas();
  assert.ok(schemas.length >= 10);
  for (const s of schemas) {
    assert.equal(s.type, 'function');
    assert.ok(s.function.name && s.function.description && s.function.parameters);
  }
  for (const side of ['write_file', 'run_command', 'schedule_task']) {
    assert.ok(SIDE_EFFECT_TOOLS.has(side));
  }
});
