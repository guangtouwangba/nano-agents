/**
 * agent.test.ts
 *
 * Tests for the Agent class — the core agentic loop.
 *
 * The provider registry is mocked at the module level so no real LLM APIs
 * are called. A `createMockProvider` helper lets each test script the exact
 * sequence of responses the mock will return.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Provider, ChatParams, ChatResult, Message } from '../src/types';

// ---------------------------------------------------------------------------
// Mock the provider registry BEFORE importing Agent so that Agent's constructor
// gets our mock when it calls getProvider().
// ---------------------------------------------------------------------------

const mockProviderInstance: Provider = {
  name: 'mock',
  chat: vi.fn(),
};

vi.mock('../src/providers/index', () => ({
  getProvider: vi.fn(() => mockProviderInstance),
  registerProvider: vi.fn(),
}));

// Now it is safe to import Agent (the mock is already in place).
import { Agent } from '../src/agent';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Replaces mockProviderInstance.chat with a queue of scripted responses.
 * Each call to chat() consumes the next response in the array.
 * If more calls are made than there are responses, the last one repeats.
 */
function scriptProvider(...responses: Partial<ChatResult>[]): void {
  let callIndex = 0;
  (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mockImplementation(
    async (): Promise<ChatResult> => {
      const resp = responses[Math.min(callIndex++, responses.length - 1)];
      return {
        message: { role: 'assistant', content: '', ...resp?.message },
        usage: resp?.usage ?? {
          prompt_tokens: 10,
          completion_tokens: 5,
          total_tokens: 15,
        },
      };
    },
  );
}

/** A simple final-text response with no tool calls. */
function textResponse(content: string, usage?: ChatResult['usage']): Partial<ChatResult> {
  return {
    message: { role: 'assistant', content },
    usage: usage ?? { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  };
}

/** A response that requests a tool call. */
function toolCallResponse(
  toolName: string,
  args: Record<string, unknown>,
  id = 'tc-001',
): Partial<ChatResult> {
  return {
    message: {
      role: 'assistant',
      content: '',
      tool_calls: [
        {
          id,
          type: 'function',
          function: { name: toolName, arguments: JSON.stringify(args) },
        },
      ],
    },
    usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
  };
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  // Reset only the provider's chat mock — this clears both call history and
  // any stale mockResolvedValue implementation set by a previous test.
  // We avoid vi.resetAllMocks() because that would also reset getProvider,
  // which is needed by the Agent constructor.
  (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mockReset();
  // Default: every chat() call returns a simple text message.
  scriptProvider(textResponse('Hello from mock'));
});

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

describe('Agent construction', () => {
  it('can be created with only a name', () => {
    const agent = new Agent({ name: 'minimal-agent' });
    expect(agent.name).toBe('minimal-agent');
  });

  it('exposes the name from config', () => {
    const agent = new Agent({ name: 'my-agent', model: 'gpt-4o' });
    expect(agent.name).toBe('my-agent');
  });

  it('stores the full config for inspection', () => {
    const config = {
      name: 'configured-agent',
      model: 'claude-3-opus',
      instructions: 'Be concise.',
      maxTurns: 5,
      temperature: 0.2,
    };
    const agent = new Agent(config);
    expect(agent.config).toMatchObject(config);
  });

  it('starts with an empty handoffTargets list', () => {
    const agent = new Agent({ name: 'solo-agent' });
    expect(agent.handoffTargets).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Basic run()
// ---------------------------------------------------------------------------

describe('Agent.run()', () => {
  it('returns an AgentResult with the provider response as output', async () => {
    scriptProvider(textResponse('42 is the answer'));

    const agent = new Agent({ name: 'answerer' });
    const result = await agent.run('What is the answer?');

    expect(result.output).toBe('42 is the answer');
  });

  it('includes the user message in the returned conversation history', async () => {
    scriptProvider(textResponse('pong'));

    const agent = new Agent({ name: 'echo' });
    const result = await agent.run('ping');

    const userMsg = result.messages.find((m) => m.role === 'user');
    expect(userMsg?.content).toBe('ping');
  });

  it('includes the assistant reply in the returned conversation history', async () => {
    scriptProvider(textResponse('I am the assistant'));

    const agent = new Agent({ name: 'assistant-agent' });
    const result = await agent.run('Who are you?');

    const assistantMsg = result.messages.find((m) => m.role === 'assistant');
    expect(assistantMsg?.content).toBe('I am the assistant');
  });

  it('prepends a system message when instructions are provided', async () => {
    scriptProvider(textResponse('Done'));

    const agent = new Agent({ name: 'instructed', instructions: 'Always be polite.' });
    const result = await agent.run('Hi');

    const systemMsg = result.messages.find((m) => m.role === 'system');
    expect(systemMsg?.content).toBe('Always be polite.');
  });

  it('does not add a system message when no instructions are given', async () => {
    scriptProvider(textResponse('Done'));

    const agent = new Agent({ name: 'no-instructions' });
    const result = await agent.run('Hi');

    const systemMsg = result.messages.find((m) => m.role === 'system');
    expect(systemMsg).toBeUndefined();
  });

  it('passes the model from config to the provider', async () => {
    scriptProvider(textResponse('ok'));

    const agent = new Agent({ name: 'model-check', model: 'gpt-4-turbo' });
    await agent.run('test');

    const calls = (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mock.calls;
    const params: ChatParams = calls[0][0];
    expect(params.model).toBe('gpt-4-turbo');
  });

  it('passes temperature from config to the provider', async () => {
    scriptProvider(textResponse('ok'));

    const agent = new Agent({ name: 'temp-check', temperature: 0.1 });
    await agent.run('test');

    const calls = (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mock.calls;
    const params: ChatParams = calls[0][0];
    expect(params.temperature).toBe(0.1);
  });

  it('passes tool definitions to the provider when tools are configured', async () => {
    scriptProvider(textResponse('done'));

    const agent = new Agent({
      name: 'tool-agent',
      tools: [
        {
          name: 'calculator',
          description: 'Does math',
          parameters: { type: 'object', properties: { expr: { type: 'string' } } },
          execute: () => '4',
        },
      ],
    });

    await agent.run('compute something');

    const params: ChatParams = (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(params.tools).toHaveLength(1);
    expect(params.tools![0].function.name).toBe('calculator');
  });

  it('sends no tools array to the provider when no tools are configured', async () => {
    scriptProvider(textResponse('ok'));

    const agent = new Agent({ name: 'no-tools' });
    await agent.run('hello');

    const params: ChatParams = (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(params.tools).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Token usage tracking
// ---------------------------------------------------------------------------

describe('Agent.run() — token usage', () => {
  it('returns usage from the provider in the result', async () => {
    scriptProvider(textResponse('answer', { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 }));

    const agent = new Agent({ name: 'usage-agent' });
    const result = await agent.run('question');

    expect(result.usage).toEqual({ prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 });
  });

  it('accumulates token usage across multiple turns', async () => {
    // Turn 1: tool call, Turn 2: final answer — each with known usage.
    const calculateTool = {
      name: 'calculate',
      description: 'Compute something',
      parameters: { type: 'object', properties: { x: { type: 'number' } } },
      execute: vi.fn(async () => '99'),
    };

    scriptProvider(
      toolCallResponse('calculate', { x: 1 }, 'tc-001'),
      textResponse('The result is 99', { prompt_tokens: 30, completion_tokens: 15, total_tokens: 45 }),
    );

    const agent = new Agent({ name: 'multi-turn-usage', tools: [calculateTool] });
    const result = await agent.run('calculate x=1');

    // Turn 1 usage: 20+10+30 (from toolCallResponse helper default)
    // Turn 2 usage: 30+15+45
    expect(result.usage.prompt_tokens).toBe(20 + 30);
    expect(result.usage.completion_tokens).toBe(10 + 15);
    expect(result.usage.total_tokens).toBe(30 + 45);
  });

  it('handles missing usage gracefully (usage stays at 0)', async () => {
    (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      message: { role: 'assistant', content: 'ok' },
      // no usage field
    });

    const agent = new Agent({ name: 'no-usage-agent' });
    const result = await agent.run('hi');

    expect(result.usage).toEqual({ prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 });
  });
});

// ---------------------------------------------------------------------------
// Tool call handling
// ---------------------------------------------------------------------------

describe('Agent.run() — tool calls', () => {
  it('executes a tool when the provider requests it', async () => {
    const executeFn = vi.fn(async () => 'tool-output');
    const myTool = {
      name: 'my-tool',
      description: 'A test tool',
      parameters: { type: 'object', properties: { query: { type: 'string' } } },
      execute: executeFn,
    };

    // Turn 1: provider requests the tool. Turn 2: provider gives final answer.
    scriptProvider(
      toolCallResponse('my-tool', { query: 'test query' }),
      textResponse('Got the tool output'),
    );

    const agent = new Agent({ name: 'tool-user', tools: [myTool] });
    await agent.run('use my-tool');

    expect(executeFn).toHaveBeenCalledOnce();
    expect(executeFn).toHaveBeenCalledWith({ query: 'test query' });
  });

  it('sends the tool result back to the provider in the next turn', async () => {
    const myTool = {
      name: 'fetch-data',
      description: 'Fetches data',
      parameters: { type: 'object', properties: {} },
      execute: async () => 'fetched-value-123',
    };

    scriptProvider(
      toolCallResponse('fetch-data', {}),
      textResponse('Here is what I found'),
    );

    const agent = new Agent({ name: 'data-fetcher', tools: [myTool] });
    await agent.run('get me the data');

    const allCalls = (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mock.calls;
    // Second call should include the tool result message
    const secondCallMessages: Message[] = allCalls[1][0].messages;
    const toolMsg = secondCallMessages.find((m) => m.role === 'tool');

    expect(toolMsg).toBeDefined();
    expect(toolMsg?.content).toBe('fetched-value-123');
    expect(toolMsg?.name).toBe('fetch-data');
  });

  it('includes the tool message in the final conversation history', async () => {
    const myTool = {
      name: 'lookup',
      description: 'Looks something up',
      parameters: { type: 'object', properties: {} },
      execute: async () => 'found-it',
    };

    scriptProvider(
      toolCallResponse('lookup', {}, 'tc-lookup'),
      textResponse('Done'),
    );

    const agent = new Agent({ name: 'lookup-agent', tools: [myTool] });
    const result = await agent.run('look it up');

    const toolMsg = result.messages.find((m) => m.role === 'tool');
    expect(toolMsg).toBeDefined();
    expect(toolMsg?.tool_call_id).toBe('tc-lookup');
  });

  it('handles an unknown tool name by appending an error tool message', async () => {
    scriptProvider(
      toolCallResponse('nonexistent-tool', { x: 1 }),
      textResponse('I could not use that tool'),
    );

    // Agent has no tools registered — any tool call will be "not found"
    const agent = new Agent({ name: 'no-tools-agent' });
    const result = await agent.run('call the tool');

    const toolMsg = result.messages.find((m) => m.role === 'tool');
    expect(toolMsg?.content).toMatch(/not found|error/i);
  });

  it('handles a tool that throws — error is captured in the tool message', async () => {
    const faultyTool = {
      name: 'faulty',
      description: 'Always throws',
      parameters: { type: 'object', properties: {} },
      execute: async () => { throw new Error('something went wrong'); },
    };

    scriptProvider(
      toolCallResponse('faulty', {}),
      textResponse('I encountered an error'),
    );

    const agent = new Agent({ name: 'error-handling-agent', tools: [faultyTool] });
    const result = await agent.run('trigger the error');

    const toolMsg = result.messages.find((m) => m.role === 'tool');
    expect(toolMsg?.content).toContain('something went wrong');
  });

  it('serialises non-string tool results to JSON', async () => {
    const jsonTool = {
      name: 'json-tool',
      description: 'Returns structured data',
      parameters: { type: 'object', properties: {} },
      execute: async () => ({ key: 'value', count: 3 }),
    };

    scriptProvider(
      toolCallResponse('json-tool', {}),
      textResponse('Processed'),
    );

    const agent = new Agent({ name: 'json-agent', tools: [jsonTool] });
    await agent.run('get structured data');

    const allCalls = (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mock.calls;
    const secondCallMessages: Message[] = allCalls[1][0].messages;
    const toolMsg = secondCallMessages.find((m) => m.role === 'tool');

    // Non-string result should have been JSON-stringified
    expect(() => JSON.parse(toolMsg!.content)).not.toThrow();
    const parsed = JSON.parse(toolMsg!.content);
    expect(parsed).toEqual({ key: 'value', count: 3 });
  });

  it('executes multiple tool calls in a single turn', async () => {
    const toolA = { name: 'tool-a', description: 'A', parameters: { type: 'object', properties: {} }, execute: vi.fn(async () => 'a-result') };
    const toolB = { name: 'tool-b', description: 'B', parameters: { type: 'object', properties: {} }, execute: vi.fn(async () => 'b-result') };

    // Provider requests both tools at once in a single message
    (mockProviderInstance.chat as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [
            { id: 'tc-a', type: 'function', function: { name: 'tool-a', arguments: '{}' } },
            { id: 'tc-b', type: 'function', function: { name: 'tool-b', arguments: '{}' } },
          ],
        },
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      })
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: 'both done' },
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      });

    const agent = new Agent({ name: 'parallel-tools', tools: [toolA, toolB] });
    const result = await agent.run('run both tools');

    expect(toolA.execute).toHaveBeenCalledOnce();
    expect(toolB.execute).toHaveBeenCalledOnce();
    expect(result.output).toBe('both done');
  });
});

// ---------------------------------------------------------------------------
// maxTurns limit
// ---------------------------------------------------------------------------

describe('Agent.run() — maxTurns', () => {
  it('stops after maxTurns even if the model keeps requesting tools', async () => {
    const infiniteTool = {
      name: 'inf-tool',
      description: 'Tool that triggers endlessly',
      parameters: { type: 'object', properties: {} },
      execute: async () => 'still going',
    };

    // Every provider call returns a tool request — so the loop would run forever
    // without the maxTurns guard.
    (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mockResolvedValue({
      message: {
        role: 'assistant',
        content: 'intermediate',
        tool_calls: [{ id: 'tc-inf', type: 'function', function: { name: 'inf-tool', arguments: '{}' } }],
      },
      usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 },
    });

    const agent = new Agent({ name: 'limited-agent', tools: [infiniteTool], maxTurns: 3 });
    const result = await agent.run('go forever');

    // Should have called the provider exactly maxTurns times and then stopped.
    expect(mockProviderInstance.chat).toHaveBeenCalledTimes(3);
    // Output is whatever the last assistant message said.
    expect(result).toBeDefined();
  });

  it('uses the default maxTurns of 10 when not specified', async () => {
    const loopTool = {
      name: 'loop-tool',
      description: 'Loops',
      parameters: { type: 'object', properties: {} },
      execute: async () => 'looping',
    };

    (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mockResolvedValue({
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: 'tc-loop', type: 'function', function: { name: 'loop-tool', arguments: '{}' } }],
      },
      usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 },
    });

    const agent = new Agent({ name: 'default-turns', tools: [loopTool] });
    await agent.run('loop');

    expect(mockProviderInstance.chat).toHaveBeenCalledTimes(10);
  });
});

// ---------------------------------------------------------------------------
// Conversation history integrity
// ---------------------------------------------------------------------------

describe('Agent.run() — conversation history', () => {
  it('returns a messages array with at least a user and assistant message', async () => {
    scriptProvider(textResponse('hi back'));

    const agent = new Agent({ name: 'history-agent' });
    const result = await agent.run('hi');

    const roles = result.messages.map((m) => m.role);
    expect(roles).toContain('user');
    expect(roles).toContain('assistant');
  });

  it('messages are in chronological order: system, user, assistant', async () => {
    scriptProvider(textResponse('yes'));

    const agent = new Agent({ name: 'ordered-agent', instructions: 'Be helpful.' });
    const result = await agent.run('question');

    const roles = result.messages.map((m) => m.role);
    expect(roles.indexOf('system')).toBeLessThan(roles.indexOf('user'));
    expect(roles.indexOf('user')).toBeLessThan(roles.indexOf('assistant'));
  });

  it('each successive provider call receives the full accumulated history', async () => {
    const fetchTool = {
      name: 'fetch',
      description: 'Fetches something',
      parameters: { type: 'object', properties: {} },
      execute: async () => 'fetched',
    };

    scriptProvider(
      toolCallResponse('fetch', {}),
      textResponse('All done'),
    );

    const agent = new Agent({ name: 'history-growth', tools: [fetchTool] });
    const result = await agent.run('fetch and summarise');

    // The agent must call the provider twice: once for the tool call and
    // once for the final answer.
    expect(mockProviderInstance.chat).toHaveBeenCalledTimes(2);

    // The final result messages must contain both the assistant tool-call message
    // AND the subsequent tool result — proving the history grew across turns.
    const roles = result.messages.map((m) => m.role);
    expect(roles).toContain('user');
    expect(roles).toContain('tool');   // tool result was added in turn 2
    expect(roles.filter((r) => r === 'assistant').length).toBeGreaterThanOrEqual(1);

    // Verify the tool message content contains what the tool returned.
    const toolMsg = result.messages.find((m) => m.role === 'tool');
    expect(toolMsg?.content).toBe('fetched');
  });
});

// ---------------------------------------------------------------------------
// Handoff behaviour
// ---------------------------------------------------------------------------

describe('Agent.run() — handoffs', () => {
  it('stops and returns a handoff result when the __handoff__ tool is called', async () => {
    // The model requests the reserved __handoff__ tool
    (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'tc-handoff',
            type: 'function',
            function: {
              name: '__handoff__',
              arguments: JSON.stringify({ to: 'billing-agent', message: 'User wants billing info' }),
            },
          },
        ],
      },
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    });

    const agentWithTarget = new Agent({ name: 'triage-agent' });
    const billingAgent = new Agent({ name: 'billing-agent' });
    agentWithTarget.handoffTargets = [billingAgent];

    const result = await agentWithTarget.run('I have a billing question');

    // The output should contain the serialised handoff payload
    expect(result.output).toContain('billing-agent');
    // Provider should have been called only once (no second turn after handoff)
    expect(mockProviderInstance.chat).toHaveBeenCalledOnce();
  });

  it('exposes handoff targets as the __handoff__ tool in the provider params', async () => {
    scriptProvider(textResponse('ok'));

    const agent = new Agent({ name: 'router' });
    const targetA = new Agent({ name: 'agent-a' });
    const targetB = new Agent({ name: 'agent-b' });
    agent.handoffTargets = [targetA, targetB];

    await agent.run('route me');

    const params: ChatParams = (mockProviderInstance.chat as ReturnType<typeof vi.fn>).mock.calls[0][0];
    const handoffTool = params.tools?.find((t) => t.function.name === '__handoff__');

    expect(handoffTool).toBeDefined();
    expect(handoffTool?.function.parameters.properties['to'].enum).toContain('agent-a');
    expect(handoffTool?.function.parameters.properties['to'].enum).toContain('agent-b');
  });
});
