import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AgentRunner } from '../electron/core/agent.js';
import { createMockServer } from '../scripts/mock-api.mjs';

function setup(baseURL, { permissionMode = 'full' } = {}) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'kimi-agent-'));
  const settings = { baseURL, apiKey: '', model: 'mock-kimi', permissionMode };
  const jobs = [];
  const cronStore = {
    add(j) { const e = { id: 'j' + jobs.length, ...j }; jobs.push(e); return e; },
    list: () => jobs,
    remove: () => true,
  };
  const runner = new AgentRunner({
    settings: () => settings,
    mounts: () => [ws],
    cronStore,
  });
  const session = { id: 's1', mode: 'work', title: 't', messages: [], goal: null };
  return { ws, runner, session, jobs };
}

test('agent loop: streams answer, executes tool call, writes real file', async () => {
  const { server, baseURL } = await createMockServer({});
  try {
    const { ws, runner, session } = setup(baseURL);
    const deltas = [];
    const tools = [];
    runner.on('event', (ev) => {
      if (ev.type === 'delta') deltas.push(ev.content);
      if (ev.type === 'tool') tools.push(ev.tool);
    });
    session.messages.push({ role: 'user', content: 'SMOKE_TOOL_TEST: create it', ts: Date.now() });
    await runner.run(session);

    const file = path.join(ws, 'hello-from-kimi.txt');
    assert.ok(fs.existsSync(file), 'tool wrote the file inside the workspace');
    assert.match(fs.readFileSync(file, 'utf8'), /smoke ok/);

    const final = session.messages.at(-1);
    assert.equal(final.role, 'assistant');
    assert.match(final.content, /SMOKE_OK/);
    assert.ok(deltas.length > 0, 'streaming deltas emitted');
    assert.ok(tools.some((t) => t.name === 'write_file' && t.status === 'done'));
  } finally { server.close(); }
});

test('permission "deny" blocks the side effect', async () => {
  const { server, baseURL } = await createMockServer({});
  try {
    const { ws, runner, session } = setup(baseURL, { permissionMode: 'ask' });
    runner.askPermission = async () => 'deny';
    session.messages.push({ role: 'user', content: 'SMOKE_TOOL_TEST: create it', ts: Date.now() });
    await runner.run(session);
    assert.ok(!fs.existsSync(path.join(ws, 'hello-from-kimi.txt')), 'no file written when denied');
    const callMsg = session.messages.find((m) => m.toolCalls?.length);
    assert.equal(callMsg.toolCalls[0].status, 'denied');
  } finally { server.close(); }
});

test('permission "once" asks per call in ask mode', async () => {
  const { server, baseURL } = await createMockServer({});
  try {
    const { ws, runner, session } = setup(baseURL, { permissionMode: 'ask' });
    const asked = [];
    runner.askPermission = async (_sid, tool) => { asked.push(tool); return 'once'; };
    session.messages.push({ role: 'user', content: 'SMOKE_TOOL_TEST: create it', ts: Date.now() });
    await runner.run(session);
    assert.deepEqual(asked, ['write_file']);
    assert.ok(fs.existsSync(path.join(ws, 'hello-from-kimi.txt')));
  } finally { server.close(); }
});

test('goal mode completes when the agent reports complete', async () => {
  const { server, baseURL } = await createMockServer({});
  try {
    const { runner, session } = setup(baseURL);
    session.messages.push({ role: 'user', content: '/goal GOAL_TOOL_TEST finish the thing', ts: Date.now() });
    session.goal = { objective: 'GOAL_TOOL_TEST finish the thing', criterion: 'thing finished', round: 0, maxRounds: 5, budgetMin: 5, status: 'active' };
    const goal = await runner.runGoal(session, {});
    assert.equal(goal.status, 'complete');
    assert.equal(goal.summary, 'goal smoke ok');
    assert.equal(goal.round, 1);
  } finally { server.close(); }
});

test('run throws a helpful error without a Moonshot API key', async () => {
  const { runner, session } = setup('https://api.moonshot.ai/v1');
  session.messages.push({ role: 'user', content: 'hi', ts: Date.now() });
  await assert.rejects(runner.run(session), /API key/);
});
