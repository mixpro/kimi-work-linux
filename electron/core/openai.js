// Minimal OpenAI-compatible chat-completions client with SSE streaming and
// tool-call accumulation. Works with api.moonshot.ai and any compatible endpoint.

// Parse a Server-Sent-Events stream from a fetch Response body.
// Yields parsed JSON data payloads (skips [DONE] and keep-alives).
export async function* iterateSSE(response) {
  if (!response.body) throw new Error('response has no body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try { yield JSON.parse(data); } catch { /* ignore malformed chunks */ }
    }
  }
}

// Merge one streamed choice delta into the accumulated message
// {content, reasoning, toolCalls:[{id,name,arguments}]}.
export function applyDelta(acc, delta) {
  if (delta.content) acc.content += delta.content;
  if (delta.reasoning_content) acc.reasoning += delta.reasoning_content;
  if (delta.tool_calls) {
    for (const tc of delta.tool_calls) {
      const i = tc.index ?? 0;
      if (!acc.toolCalls[i]) acc.toolCalls[i] = { id: '', name: '', arguments: '' };
      const slot = acc.toolCalls[i];
      if (tc.id) slot.id = tc.id;
      if (tc.function?.name) slot.name += tc.function.name;
      if (tc.function?.arguments) slot.arguments += tc.function.arguments;
    }
  }
}

export class ApiError extends Error {
  constructor(message, { status, body } = {}) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

// Stream a chat completion. `onDelta` receives the accumulated message after
// each chunk (for progressive rendering). Returns the final accumulated message.
// `temperature` is optional — when omitted, the API's own default applies
// (some Kimi models reject anything but their built-in value).
export async function chatCompletion({
  baseURL, apiKey, model, messages, tools, signal, onDelta,
  temperature, maxTokens,
}) {
  const url = `${baseURL.replace(/\/+$/, '')}/chat/completions`;
  const body = { model, messages, stream: true };
  if (temperature != null) body.temperature = temperature;
  if (tools?.length) { body.tools = tools; body.tool_choice = 'auto'; }
  if (maxTokens) body.max_tokens = maxTokens;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ApiError(`API ${res.status}: ${text.slice(0, 500) || res.statusText}`, { status: res.status, body: text });
  }
  const acc = { content: '', reasoning: '', toolCalls: [] };
  for await (const chunk of iterateSSE(res)) {
    const delta = chunk.choices?.[0]?.delta;
    if (delta) {
      applyDelta(acc, delta);
      onDelta?.(acc);
    }
  }
  acc.toolCalls = acc.toolCalls.filter((t) => t && t.name);
  return acc;
}

// Non-streaming call (used for goal review / title helpers).
export async function chatCompletionOnce({ baseURL, apiKey, model, messages, signal, temperature, json = false }) {
  const url = `${baseURL.replace(/\/+$/, '')}/chat/completions`;
  const body = { model, messages, stream: false };
  if (temperature != null) body.temperature = temperature;
  if (json) body.response_format = { type: 'json_object' };
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ApiError(`API ${res.status}: ${text.slice(0, 500) || res.statusText}`, { status: res.status, body: text });
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? '';
}
