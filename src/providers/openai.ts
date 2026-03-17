import type { Provider, ChatParams, ChatResult, StreamChunk, Message, ToolCall } from '../types.js';

function toOpenAIMessages(messages: Message[]): object[] {
  return messages.map((m) => {
    if (m.role === 'tool') {
      return { role: 'tool', content: m.content, tool_call_id: m.tool_call_id };
    }
    if (m.role === 'assistant' && m.tool_calls?.length) {
      return { role: 'assistant', content: m.content || null, tool_calls: m.tool_calls };
    }
    return { role: m.role, content: m.content };
  });
}

function toToolCall(raw: any): ToolCall {
  return { id: raw.id, type: 'function', function: raw.function };
}

function toMessage(choice: any): Message {
  const msg = choice.message;
  const result: Message = { role: 'assistant', content: msg.content ?? '' };
  if (msg.tool_calls?.length) result.tool_calls = msg.tool_calls.map(toToolCall);
  return result;
}

export const openaiProvider: Provider = {
  name: 'openai',

  async chat(params: ChatParams): Promise<ChatResult> {
    const { OpenAI } = await import('openai');
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

    const response = await client.chat.completions.create({
      model: params.model,
      messages: toOpenAIMessages(params.messages) as any,
      tools: params.tools as any,
      temperature: params.temperature,
    });

    const choice = response.choices[0];
    return {
      message: toMessage(choice),
      usage: response.usage
        ? {
            prompt_tokens: response.usage.prompt_tokens,
            completion_tokens: response.usage.completion_tokens,
            total_tokens: response.usage.total_tokens,
          }
        : undefined,
    };
  },

  async *chatStream(params: ChatParams): AsyncIterable<StreamChunk> {
    const { OpenAI } = await import('openai');
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

    const stream = await client.chat.completions.create({
      model: params.model,
      messages: toOpenAIMessages(params.messages) as any,
      tools: params.tools as any,
      temperature: params.temperature,
      stream: true,
    });

    const pendingToolCalls = new Map<number, { id: string; name: string; args: string }>();

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta;
      if (!delta) continue;

      if (delta.content) yield { type: 'text', content: delta.content };

      for (const tc of delta.tool_calls ?? []) {
        const entry = pendingToolCalls.get(tc.index) ?? { id: '', name: '', args: '' };
        if (tc.id) entry.id = tc.id;
        if (tc.function?.name) entry.name += tc.function.name;
        if (tc.function?.arguments) entry.args += tc.function.arguments;
        pendingToolCalls.set(tc.index, entry);
      }

      if (chunk.choices[0]?.finish_reason === 'tool_calls') {
        for (const tc of pendingToolCalls.values()) {
          yield { type: 'tool_call', tool_call: { id: tc.id, type: 'function', function: { name: tc.name, arguments: tc.args } } };
        }
      }
    }

    yield { type: 'done' };
  },
};
