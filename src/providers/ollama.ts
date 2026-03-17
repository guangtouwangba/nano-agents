import type { Provider, ChatParams, ChatResult, StreamChunk, Message, ToolCall } from '../types.js';

const BASE_URL = 'http://localhost:11434/v1/chat/completions';

function toOllamaMessages(messages: Message[]): object[] {
  return messages.map((m) => {
    if (m.role === 'tool') return { role: 'tool', content: m.content, tool_call_id: m.tool_call_id };
    if (m.role === 'assistant' && m.tool_calls?.length) {
      return { role: 'assistant', content: m.content || null, tool_calls: m.tool_calls };
    }
    return { role: m.role, content: m.content };
  });
}

function parseToolCall(raw: any): ToolCall {
  return { id: raw.id ?? crypto.randomUUID(), type: 'function', function: raw.function };
}

function parseMessage(choice: any): Message {
  const msg = choice.message;
  const result: Message = { role: 'assistant', content: msg.content ?? '' };
  if (msg.tool_calls?.length) result.tool_calls = msg.tool_calls.map(parseToolCall);
  return result;
}

export const ollamaProvider: Provider = {
  name: 'ollama',

  async chat(params: ChatParams): Promise<ChatResult> {
    const body: Record<string, unknown> = {
      model: params.model,
      messages: toOllamaMessages(params.messages),
      temperature: params.temperature,
      stream: false,
    };
    if (params.tools?.length) body['tools'] = params.tools;

    const res = await fetch(BASE_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`Ollama error ${res.status}: ${await res.text()}`);

    const data = await res.json();
    const choice = data.choices[0];
    return {
      message: parseMessage(choice),
      usage: data.usage ? { prompt_tokens: data.usage.prompt_tokens, completion_tokens: data.usage.completion_tokens, total_tokens: data.usage.total_tokens } : undefined,
    };
  },

  async *chatStream(params: ChatParams): AsyncIterable<StreamChunk> {
    const body: Record<string, unknown> = {
      model: params.model,
      messages: toOllamaMessages(params.messages),
      temperature: params.temperature,
      stream: true,
    };
    if (params.tools?.length) body['tools'] = params.tools;

    const res = await fetch(BASE_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`Ollama error ${res.status}: ${await res.text()}`);

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const pendingToolCalls = new Map<number, { id: string; name: string; args: string }>();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      for (const line of buffer.split('\n')) {
        if (!line.startsWith('data: ')) continue;
        const payload = line.slice(6).trim();
        if (payload === '[DONE]') { yield { type: 'done' }; return; }

        let chunk: any;
        try { chunk = JSON.parse(payload); } catch { continue; }

        const delta = chunk.choices?.[0]?.delta;
        if (!delta) continue;
        if (delta.content) yield { type: 'text', content: delta.content };

        for (const tc of delta.tool_calls ?? []) {
          const entry = pendingToolCalls.get(tc.index) ?? { id: '', name: '', args: '' };
          if (tc.id) entry.id = tc.id;
          if (tc.function?.name) entry.name += tc.function.name;
          if (tc.function?.arguments) entry.args += tc.function.arguments;
          pendingToolCalls.set(tc.index, entry);
        }

        if (chunk.choices?.[0]?.finish_reason === 'tool_calls') {
          for (const tc of pendingToolCalls.values()) {
            yield { type: 'tool_call', tool_call: { id: tc.id || crypto.randomUUID(), type: 'function', function: { name: tc.name, arguments: tc.args } } };
          }
        }
      }

      buffer = buffer.includes('\n') ? buffer.slice(buffer.lastIndexOf('\n') + 1) : buffer;
    }

    yield { type: 'done' };
  },
};
