import type { Provider, ChatParams, ChatResult, StreamChunk, Message, ToolCall } from '../types.js';

/** Separate system messages from the rest and return Anthropic-formatted messages. */
function toAnthropicMessages(messages: Message[]): { system: string | undefined; msgs: object[] } {
  let system: string | undefined;
  const msgs: object[] = [];

  for (const m of messages) {
    if (m.role === 'system') {
      system = m.content;
      continue;
    }

    if (m.role === 'tool') {
      // Tool results must be wrapped as a user message with tool_result content blocks.
      msgs.push({
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: m.content }],
      });
      continue;
    }

    if (m.role === 'assistant' && m.tool_calls?.length) {
      const content: object[] = [];
      if (m.content) content.push({ type: 'text', text: m.content });
      for (const tc of m.tool_calls) {
        content.push({ type: 'tool_use', id: tc.id, name: tc.function.name, input: JSON.parse(tc.function.arguments || '{}') });
      }
      msgs.push({ role: 'assistant', content });
      continue;
    }

    msgs.push({ role: m.role, content: m.content });
  }

  return { system, msgs };
}

function extractResult(response: any): { message: Message; usage?: ChatResult['usage'] } {
  let text = '';
  const toolCalls: ToolCall[] = [];

  for (const block of response.content ?? []) {
    if (block.type === 'text') text += block.text;
    if (block.type === 'tool_use') {
      toolCalls.push({ id: block.id, type: 'function', function: { name: block.name, arguments: JSON.stringify(block.input) } });
    }
  }

  const message: Message = { role: 'assistant', content: text };
  if (toolCalls.length) message.tool_calls = toolCalls;

  const usage = response.usage
    ? { prompt_tokens: response.usage.input_tokens, completion_tokens: response.usage.output_tokens, total_tokens: response.usage.input_tokens + response.usage.output_tokens }
    : undefined;

  return { message, usage };
}

export const anthropicProvider: Provider = {
  name: 'anthropic',

  async chat(params: ChatParams): Promise<ChatResult> {
    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const { system, msgs } = toAnthropicMessages(params.messages);

    const tools = params.tools?.map((t) => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters,
    }));

    const response = await client.messages.create({
      model: params.model,
      max_tokens: 4096,
      system,
      messages: msgs as any,
      tools: tools as any,
      temperature: params.temperature,
    });

    return extractResult(response);
  },

  async *chatStream(params: ChatParams): AsyncIterable<StreamChunk> {
    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const { system, msgs } = toAnthropicMessages(params.messages);

    const tools = params.tools?.map((t) => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters,
    }));

    const stream = client.messages.stream({
      model: params.model,
      max_tokens: 4096,
      system,
      messages: msgs as any,
      tools: tools as any,
      temperature: params.temperature,
    });

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        yield { type: 'text', content: event.delta.text };
      }
      if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
        const block = event.content_block;
        yield { type: 'tool_call', tool_call: { id: block.id, type: 'function', function: { name: block.name, arguments: '' } } };
      }
    }

    yield { type: 'done' };
  },
};
