// Mock OpenAI-compatible backend for tests and the smoke drive.
// Implements POST /v1/chat/completions (streaming SSE + non-streaming) with
// scripted behaviors: tool-call roundtrip, goal reviewer verdict, plain chat.

import http from 'node:http';

function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== 'user') continue;
    if (typeof m.content === 'string') return m.content;
    if (Array.isArray(m.content)) return m.content.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
  }
  return '';
}

const chunk = (delta) => ({ id: 'chatcmpl-mock', object: 'chat.completion.chunk', created: 0, model: 'mock-kimi', choices: [{ index: 0, delta, finish_reason: null }] });

async function writeStream(res, deltas, delayMs = 5) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  for (const d of deltas) {
    res.write(`data: ${JSON.stringify(chunk(d))}\n\n`);
    await new Promise((r) => setTimeout(r, delayMs));
  }
  res.write('data: [DONE]\n\n');
  res.end();
}

function planDeltas(messages) {
  const last = lastUserText(messages);
  const hasToolResult = messages.some((m) => m.role === 'tool');
  const sys = messages.find((m) => m.role === 'system')?.content || '';

  if (sys.includes('review an autonomous agent')) {
    return [{ content: '{"done": true, "reason": "mock review ok"}' }];
  }
  if (last.includes('SMOKE_TOOL_TEST') && !hasToolResult) {
    const args = JSON.stringify({ path: 'hello-from-kimi.txt', content: 'smoke ok — written by the mock agent tool call\n' });
    return [
      { tool_calls: [{ index: 0, id: 'call_smoke_1', type: 'function', function: { name: 'write_file', arguments: args.slice(0, 30) } }] },
      { tool_calls: [{ index: 0, function: { arguments: args.slice(30) } }] },
    ];
  }
  if (last.includes('GOAL_TOOL_TEST') && !hasToolResult) {
    return [
      { tool_calls: [{ index: 0, id: 'call_goal_1', type: 'function', function: { name: 'report_goal_status', arguments: JSON.stringify({ status: 'complete', summary: 'goal smoke ok' }) } }] },
    ];
  }
  if (hasToolResult) {
    const names = messages.filter((m) => m.role === 'assistant' && m.tool_calls).flatMap((m) => m.tool_calls.map((t) => t.function.name));
    return [{ content: `SMOKE_OK: tool${names.length > 1 ? 's' : ''} ${[...new Set(names)].join(', ')} executed. The file hello-from-kimi.txt is in your workspace.` }];
  }
  if (last.includes('MATH_TEST')) {
    return [{ content: String.raw`The governing equation

$$t = \frac{m \cdot c_p \cdot \Delta T}{P_{delivered} - P_{losses}}$$

For 1 L of water, $80 \rightarrow 90\ ^\circ\mathrm{C}$ with $c_p = 4184\ \mathrm{J/(kg \cdot K)}$:

$$\Delta T = 90 - 80 = 10\ \mathrm{K}$$

Compute it yourself:

` + '```bash\npython3 -c "m=1; cp=4184; dT=10; P=1500; print(f\'t = {m*cp*dT/P:.1f} s\')"\n```' }];
  }
  const echo = last.replace(/\s+/g, ' ').slice(0, 80);
  return [
    { content: `Hello from the **mock Kimi backend**.\n\nYou said: "${echo}".\n\n` },
    { content: 'This is a streamed reply, chunked over SSE, rendered as *Markdown*.' },
  ];
}

export function createMockServer({ port = 0, host = '127.0.0.1' } = {}) {
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-kimi', object: 'model' }] }));
      return;
    }
    if (req.method !== 'POST' || !req.url?.startsWith('/v1/chat/completions')) {
      res.writeHead(404); res.end('not found'); return;
    }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      let parsed;
      try { parsed = JSON.parse(body); } catch { res.writeHead(400); res.end('bad json'); return; }
      const messages = parsed.messages || [];
      if (parsed.stream === false) {
        const text = planDeltas(messages).map((d) => d.content || '').join('');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'chatcmpl-mock', object: 'chat.completion', created: 0, model: 'mock-kimi', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
        return;
      }
      await writeStream(res, planDeltas(messages));
    });
  });
  return new Promise((resolve) => {
    server.listen(port, host, () => resolve({ server, port: server.address().port, baseURL: `http://${host}:${server.address().port}/v1` }));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] || 8790);
  createMockServer({ port }).then(({ baseURL }) => console.log(`mock API listening at ${baseURL}`));
}
