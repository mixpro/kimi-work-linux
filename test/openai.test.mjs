import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { applyDelta, chatCompletion, chatCompletionOnce, ApiError } from '../electron/core/openai.js';
import { createMockServer } from '../scripts/mock-api.mjs';

test('applyDelta accumulates content, reasoning and tool calls', () => {
  const acc = { content: '', reasoning: '', toolCalls: [] };
  applyDelta(acc, { content: 'Hello' });
  applyDelta(acc, { reasoning_content: 'thinking…' });
  applyDelta(acc, { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'write_file', arguments: '{"path":' } }] });
  applyDelta(acc, { content: ' world', tool_calls: [{ index: 0, function: { arguments: '"a"}' } }] });
  assert.equal(acc.content, 'Hello world');
  assert.equal(acc.reasoning, 'thinking…');
  assert.equal(acc.toolCalls[0].id, 'call_1');
  assert.equal(acc.toolCalls[0].name, 'write_file');
  assert.equal(acc.toolCalls[0].arguments, '{"path":"a"}');
});

test('chatCompletion streams and accumulates over SSE', async () => {
  const { server, baseURL } = await createMockServer({});
  try {
    let deltas = 0;
    const acc = await chatCompletion({
      baseURL, apiKey: '', model: 'mock-kimi',
      messages: [{ role: 'user', content: 'hi there' }],
      onDelta: () => { deltas++; },
    });
    assert.ok(acc.content.includes('mock Kimi backend'));
    assert.ok(acc.content.includes('hi there'));
    assert.ok(deltas >= 2, 'progressive deltas delivered');
    assert.equal(acc.toolCalls.length, 0);
  } finally { server.close(); }
});

test('chatCompletion accumulates a split tool call', async () => {
  const { server, baseURL } = await createMockServer({});
  try {
    const acc = await chatCompletion({
      baseURL, apiKey: '', model: 'mock-kimi',
      messages: [{ role: 'user', content: 'SMOKE_TOOL_TEST please' }],
    });
    assert.equal(acc.toolCalls.length, 1);
    assert.equal(acc.toolCalls[0].name, 'write_file');
    const args = JSON.parse(acc.toolCalls[0].arguments);
    assert.equal(args.path, 'hello-from-kimi.txt');
  } finally { server.close(); }
});

test('chatCompletion throws ApiError on HTTP errors', async () => {
  const server = http.createServer((_req, res) => { res.writeHead(401); res.end('{"error":"bad key"}'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const port = server.address().port;
    await assert.rejects(
      chatCompletion({ baseURL: `http://127.0.0.1:${port}/v1`, apiKey: 'x', model: 'm', messages: [] }),
      (e) => e instanceof ApiError && e.status === 401,
    );
  } finally { server.close(); }
});

test('chatCompletionOnce returns reviewer JSON', async () => {
  const { server, baseURL } = await createMockServer({});
  try {
    const text = await chatCompletionOnce({
      baseURL, apiKey: '', model: 'mock-kimi',
      messages: [
        { role: 'system', content: 'You review an autonomous agent session.' },
        { role: 'user', content: 'objective…' },
      ],
    });
    assert.deepEqual(JSON.parse(text), { done: true, reason: 'mock review ok' });
  } finally { server.close(); }
});
