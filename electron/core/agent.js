// Agent runner: streams chat completions, executes tool calls inside the
// workspace jail with Kimi Work's permission model ("Ask permissions" vs
// "Full access"), and implements Goal Mode — persistent multi-round autonomy.

import { EventEmitter } from 'node:events';
import { chatCompletion, chatCompletionOnce } from './openai.js';
import { toolSchemas, executeTool, SIDE_EFFECT_TOOLS, Jail } from './tools.js';

const MAX_TURN_ITERATIONS = 30;
const GOAL_DEFAULT_ROUNDS = 10;
const GOAL_DEFAULT_BUDGET_MIN = 60;

function systemPrompt({ mode, mounts, goal }) {
  const now = new Date();
  const time = `${now.toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`;
  if (mode === 'chat') {
    return `You are Kimi, a helpful AI assistant by Moonshot AI, running in the Kimi Work desktop app on the user's Linux machine. Current time: ${time}. Answer in clear Markdown. Be concise and accurate.`;
  }
  let prompt = `You are Kimi Work, a local desktop AI agent by Moonshot AI running on the user's Linux machine (${process.platform}, KDE desktop). You get real work done by acting on the user's actual filesystem.
Current time: ${time}.
Mounted workspace folders (all file/command operations are confined to these roots):
${mounts.length ? mounts.map((m) => `- ${m}`).join('\n') : '- (none mounted yet — ask the user to pick a project folder)'}
Rules:
- Use tools to act. Never fabricate file contents or command output — read files and run commands to learn the truth.
- Prefer absolute paths inside the mounted folders. Use run_python for data processing and run_command for everything else.
- Before destructive or irreversible commands (delete, overwrite, kill), state what you are about to do.
- The user reviews side-effecting tool calls when "Ask permissions" is on; denied calls come back as errors — respect that and adapt.
- When the task is finished, reply with a concise Markdown summary of what you did.`;
  if (goal) {
    prompt += `
GOAL MODE is active. Objective: ${goal.objective}
Completion criterion: ${goal.criterion}
Work autonomously across rounds until the criterion is met. When it is met — and only then — call report_goal_status with status "complete". Call it with "blocked" if you genuinely cannot proceed. Round ${goal.round} of ${goal.maxRounds}.`;
  }
  return prompt;
}

// Convert stored session messages to OpenAI wire format.
// Moonshot rejects assistant messages with empty string content: tool-call-only
// turns go out with content: null, and fully empty turns are skipped.
function toWire(messages) {
  const out = [];
  for (const m of messages) {
    if (m.role === 'user') {
      if (!m.content) continue;
      out.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      const hasCalls = !!m.toolCalls?.length;
      if (!m.content && !hasCalls) continue;
      const msg = { role: 'assistant', content: m.content || null };
      if (hasCalls) {
        msg.tool_calls = m.toolCalls.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: t.arguments } }));
      }
      out.push(msg);
      for (const t of m.toolCalls ?? []) {
        out.push({ role: 'tool', tool_call_id: t.id, content: t.denied ? 'The user denied this action.' : (t.result || '(no output)') });
      }
    }
  }
  return out;
}

export class AgentRunner extends EventEmitter {
  constructor({ settings, mounts, cronStore }) {
    super();
    this.settings = settings;   // live reference, re-read per turn via getSettings
    this.mounts = mounts;       // live reference to array of absolute paths
    this.cronStore = cronStore;
    this.controllers = new Map(); // sessionId -> AbortController
    this.alwaysAllowed = new Map(); // sessionId -> Set(toolName)
    this.askPermission = null;  // set by IPC layer: (sessionId, tool, args) => Promise<'once'|'always'|'deny'>
  }

  stop(sessionId) {
    this.controllers.get(sessionId)?.abort();
  }

  _ev(sessionId, payload) {
    this.emit('event', { sessionId, ...payload });
  }

  // Runs one user turn (or one goal round) to completion. Mutates `session`
  // (appends messages); caller persists. Returns when the turn is done.
  async run(session, { onChange, extraImages = [] } = {}) {
    const settings = this.settings();
    if (!settings.apiKey && /moonshot/i.test(settings.baseURL)) {
      throw new Error('No API key configured. Open Settings and add your Moonshot API key (or switch to a custom/local endpoint).');
    }
    const controller = new AbortController();
    this.controllers.set(session.id, controller);
    const { signal } = controller;
    const jail = new Jail(this.mounts(session));
    const mode = session.mode;
    const goal = session.goal?.status === 'active' ? session.goal : null;
    let goalReported = null;

    const wire = [
      { role: 'system', content: systemPrompt({ mode, mounts: jail.mounts, goal }) },
      ...toWire(session.messages),
    ];
    if (extraImages.length) {
      wire.push({
        role: 'user',
        content: [
          { type: 'text', text: 'Attached image(s) for this turn:' },
          ...extraImages.map((u) => ({ type: 'image_url', image_url: { url: u } })),
        ],
      });
    }
    const tools = mode === 'work' ? toolSchemas() : undefined;

    let aborted = false;
    try {
      for (let iter = 0; iter < MAX_TURN_ITERATIONS; iter++) {
        if (signal.aborted) break;
        const assistantMsg = { role: 'assistant', content: '', reasoning: '', toolCalls: [], ts: Date.now() };
        session.messages.push(assistantMsg);
        onChange?.();

        const acc = await chatCompletion({
          baseURL: settings.baseURL, apiKey: settings.apiKey, model: settings.model,
          messages: wire, tools, signal,
          onDelta: (a) => {
            assistantMsg.content = a.content;
            assistantMsg.reasoning = a.reasoning;
            this._ev(session.id, { type: 'delta', content: a.content, reasoning: a.reasoning });
          },
        });
        assistantMsg.content = acc.content;
        assistantMsg.reasoning = acc.reasoning;
        assistantMsg.toolCalls = acc.toolCalls.map((t) => ({ ...t, status: 'pending' }));
        wire.push({
          role: 'assistant', content: acc.content || null,
          ...(acc.toolCalls.length ? { tool_calls: acc.toolCalls.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: t.arguments } })) } : {}),
        });

        if (!acc.toolCalls.length) break; // plain answer — turn complete

        for (let i = 0; i < acc.toolCalls.length; i++) {
          if (signal.aborted) break;
          const call = assistantMsg.toolCalls[i];
          let args = {};
          try { args = JSON.parse(call.arguments || '{}'); } catch { args = {}; }
          this._ev(session.id, { type: 'tool', tool: { id: call.id, name: call.name, args, status: 'running' } });
          onChange?.();

          let result;
          const needsApproval = SIDE_EFFECT_TOOLS.has(call.name)
            && settings.permissionMode !== 'full'
            && !this.alwaysAllowed.get(session.id)?.has(call.name)
            && !(call.name === 'fetch_url' && this.alwaysAllowed.get(session.id)?.has('fetch_url'));
          if (needsApproval && this.askPermission) {
            const decision = await this.askPermission(session.id, call.name, args);
            if (decision === 'always') {
              if (!this.alwaysAllowed.has(session.id)) this.alwaysAllowed.set(session.id, new Set());
              this.alwaysAllowed.get(session.id).add(call.name);
            } else if (decision !== 'once') {
              call.status = 'denied';
              call.result = 'The user denied this action.';
              this._ev(session.id, { type: 'tool', tool: { id: call.id, name: call.name, args, status: 'denied' } });
              wire.push({ role: 'tool', tool_call_id: call.id, content: call.result });
              onChange?.();
              continue;
            }
          }

          result = await executeTool(call.name, args, {
            jail,
            cronStore: this.cronStore,
            fetchImpl: this.fetchImpl,
            onGoalStatus: (status, summary) => { goalReported = { status, summary }; },
          });
          call.status = result.isError ? 'error' : 'done';
          call.result = result.content;
          wire.push({ role: 'tool', tool_call_id: call.id, content: result.isError ? `Error: ${result.content}` : result.content });
          this._ev(session.id, { type: 'tool', tool: { id: call.id, name: call.name, args, status: call.status, result: result.content } });
          onChange?.();
        }
        // loop continues: model reacts to tool results
      }
    } finally {
      aborted = controller.signal.aborted;
      this.controllers.delete(session.id);
    }
    return { goalReported, aborted };
  }

  // Goal Mode: run rounds until the agent reports complete/blocked, the
  // reviewer accepts, rounds or time budget run out, or the user stops.
  async runGoal(session, { onChange, save } = {}) {
    const goal = session.goal;
    goal.status = 'active';
    goal.startedAt = goal.startedAt || Date.now();
    while (goal.status === 'active') {
      const elapsed = Date.now() - goal.startedAt;
      if (goal.round >= goal.maxRounds) { goal.status = 'failed'; goal.summary = `Reached ${goal.maxRounds} rounds without meeting the criterion.`; break; }
      if (elapsed > (goal.budgetMin ?? GOAL_DEFAULT_BUDGET_MIN) * 60_000) { goal.status = 'failed'; goal.summary = 'Time budget exhausted.'; break; }
      goal.round += 1;
      this._ev(session.id, { type: 'goal', goal });
      save?.();

      if (goal.round > 1) {
        session.messages.push({ role: 'user', content: `[Goal mode, round ${goal.round}/${goal.maxRounds}] Continue working autonomously toward the objective: "${goal.objective}". Completion criterion: "${goal.criterion}". When the criterion is fully met, call report_goal_status("complete", ...). If blocked, call report_goal_status("blocked", ...).`, ts: Date.now(), synthetic: true });
      }
      const { goalReported } = await this.run(session, { onChange });
      save?.();
      if (goalReported?.status === 'complete') { goal.status = 'complete'; goal.summary = goalReported.summary; break; }
      if (goalReported?.status === 'blocked') { goal.status = 'blocked'; goal.summary = goalReported.summary; break; }

      // Reviewer: ask the model (cheap, non-streamed) whether the criterion is met.
      try {
        const settings = this.settings();
        const tail = session.messages.slice(-8).map((m) => `${m.role}: ${(m.content || '').slice(0, 1500)}`).join('\n\n');
        const verdict = await chatCompletionOnce({
          baseURL: settings.baseURL, apiKey: settings.apiKey, model: settings.model, json: true,
          messages: [
            { role: 'system', content: 'You review an autonomous agent session. Decide if the completion criterion is genuinely met based on concrete evidence in the transcript (files created, commands run). Reply JSON {"done": boolean, "reason": string}.' },
            { role: 'user', content: `Objective: ${goal.objective}\nCompletion criterion: ${goal.criterion}\n\nTranscript (tail):\n${tail}` },
          ],
        });
        const v = JSON.parse(verdict.match(/\{[\s\S]*\}/)?.[0] || '{}');
        if (v.done) { goal.status = 'complete'; goal.summary = v.reason || 'Criterion met.'; break; }
        goal.lastReview = v.reason;
      } catch { /* reviewer failure just costs a round */ }
    }
    goal.endedAt = Date.now();
    this._ev(session.id, { type: 'goal', goal });
    save?.();
    return goal;
  }
}
