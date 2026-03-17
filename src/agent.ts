/**
 * agent.ts — the core Agent class for nano-agents.
 *
 * Implements the standard agentic loop:
 *   user input → LLM → (tool calls → LLM)* → final answer
 */

import { getProvider } from './providers';
import type {
  AgentConfig,
  AgentResult,
  ChatParams,
  Handoff,
  Message,
  Provider,
  StreamChunk,
  Tool,
  ToolCall,
  ToolDef,
} from './types';

// ─── Constants ────────────────────────────────────────────────────────────────

const DEFAULT_MAX_TURNS = 10;
const DEFAULT_TEMPERATURE = 0.7;
const DEFAULT_MODEL = 'gpt-4o';
const DEFAULT_PROVIDER = 'openai';

/** The reserved tool name that triggers a handoff to another agent. */
const HANDOFF_TOOL = '__handoff__';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Convert our Tool type into the ToolDef shape the provider expects. */
function toToolDef(tool: Tool): ToolDef {
  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  };
}

/** Build the handoff ToolDef so the model can invoke it by name. */
function handoffToolDef(agentNames: string[]): ToolDef {
  return {
    type: 'function',
    function: {
      name: HANDOFF_TOOL,
      description: 'Transfer this conversation to another agent.',
      parameters: {
        type: 'object',
        properties: {
          to: {
            type: 'string',
            description: 'Name of the target agent.',
            enum: agentNames,
          },
          message: {
            type: 'string',
            description: 'Handoff context / reason to pass to the next agent.',
          },
        },
        required: ['to', 'message'],
      },
    },
  };
}

/** Parse JSON tool arguments safely; return a wrapper on malformed input. */
function parseArgs(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw);
  } catch {
    return { _raw: raw };
  }
}

/** Accumulate token usage in-place. */
function addUsage(
  acc: AgentResult['usage'],
  delta: AgentResult['usage'] | undefined
): void {
  if (!delta) return;
  acc.prompt_tokens += delta.prompt_tokens;
  acc.completion_tokens += delta.completion_tokens;
  acc.total_tokens += delta.total_tokens;
}

// ─── Internal result type (never leaves this file) ───────────────────────────

type ToolCallResult =
  | { type: 'success'; toolCall: ToolCall; toolMessage: Message }
  | { type: 'error';   toolCall: ToolCall; toolMessage: Message }
  | { type: 'handoff'; toolCall: ToolCall; toolMessage: Message; value: Handoff };

// ─── Agent ────────────────────────────────────────────────────────────────────

export class Agent {
  readonly name: string;
  readonly config: AgentConfig;

  private _provider: Provider | null = null;
  private readonly providerName: string;
  private readonly toolMap: Map<string, Tool>;
  private readonly maxTurns: number;

  /**
   * Agents this agent may hand off to.
   * Set by a Team when it wires agents together.
   */
  handoffTargets: Agent[] = [];

  constructor(config: AgentConfig) {
    this.name = config.name;
    this.config = config;
    this.providerName = config.provider ?? DEFAULT_PROVIDER;
    this.maxTurns = config.maxTurns ?? DEFAULT_MAX_TURNS;
    this.toolMap = new Map((config.tools ?? []).map((t) => [t.name, t]));
  }

  /** Lazily resolve the provider on first use. */
  private async resolveProvider(): Promise<Provider> {
    if (!this._provider) {
      const result = getProvider(this.providerName);
      // Support both sync (mock/test) and async (real) getProvider
      this._provider = result instanceof Promise ? await result : result;
    }
    return this._provider;
  }

  // ─── Public API ─────────────────────────────────────────────────────────────

  /**
   * Dynamically add tools to the agent at runtime.
   *
   * Used by Team to inject handoff tools into the router agent after
   * construction, so the router can signal transfers to team members.
   * Existing tools with the same name are overwritten.
   */
  addTools(tools: Tool[]): void {
    for (const t of tools) {
      this.toolMap.set(t.name, t);
    }
  }

  /**
   * Run the agent to completion and return the final result.
   *
   * The loop continues as long as the model requests tool calls.
   * It stops when the model returns a plain-text reply or maxTurns is reached.
   */
  async run(input: string): Promise<AgentResult> {
    const messages = this.buildInitialMessages(input);
    const usage: AgentResult['usage'] = {
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
    };

    const provider = await this.resolveProvider();

    for (let turn = 0; turn < this.maxTurns; turn++) {
      const { message, usage: u } = await provider.chat(
        this.buildChatParams(messages)
      );

      addUsage(usage, u);
      messages.push(message);

      // No tool calls means the model has produced its final answer.
      if (!message.tool_calls?.length) {
        return { output: message.content, messages, usage };
      }

      const results = await this.executeToolCalls(message.tool_calls);

      // A handoff short-circuits the loop; the Team handles the next step.
      const handoff = results.find((r) => r.type === 'handoff') as
        | Extract<ToolCallResult, { type: 'handoff' }>
        | undefined;

      messages.push(...results.map((r) => r.toolMessage));

      if (handoff) {
        return { output: JSON.stringify(handoff.value), messages, usage };
      }
    }

    // maxTurns exhausted — surface whatever the last assistant message said.
    const lastText = [...messages]
      .reverse()
      .find((m) => m.role === 'assistant' && m.content);

    return { output: lastText?.content ?? '', messages, usage };
  }

  /**
   * Stream the agent's response token-by-token.
   *
   * Text chunks arrive as `{ type: 'text', content }`.
   * Tool invocations arrive as `{ type: 'tool_call', tool_call }`.
   * The final chunk is always `{ type: 'done' }`.
   *
   * Falls back to a single non-streamed call per turn when the provider
   * does not implement `chatStream`.
   */
  async *stream(input: string): AsyncGenerator<StreamChunk> {
    const messages = this.buildInitialMessages(input);
    const provider = await this.resolveProvider();

    for (let turn = 0; turn < this.maxTurns; turn++) {
      const params = this.buildChatParams(messages);
      let assistantMessage: Message;

      if (provider.chatStream) {
        // Stream text to the caller and reconstruct the full message in parallel.
        assistantMessage = yield* this.streamTurn(
          provider.chatStream(params)
        );
      } else {
        // No streaming support — emit the full content in one chunk.
        const { message } = await provider.chat(params);
        assistantMessage = message;

        if (message.content) {
          yield { type: 'text', content: message.content };
        }
      }

      messages.push(assistantMessage);

      // No tool calls → done.
      if (!assistantMessage.tool_calls?.length) {
        yield { type: 'done' };
        return;
      }

      const results = await this.executeToolCalls(assistantMessage.tool_calls);

      for (const r of results) {
        yield { type: 'tool_call', tool_call: r.toolCall };
      }

      messages.push(...results.map((r) => r.toolMessage));

      const handoff = results.find((r) => r.type === 'handoff');
      if (handoff) {
        yield { type: 'done' };
        return;
      }
    }

    yield { type: 'done' };
  }

  // ─── Private helpers ─────────────────────────────────────────────────────────

  private buildInitialMessages(input: string): Message[] {
    const messages: Message[] = [];
    if (this.config.instructions) {
      messages.push({ role: 'system', content: this.config.instructions });
    }
    messages.push({ role: 'user', content: input });
    return messages;
  }

  private buildChatParams(messages: Message[]): ChatParams {
    const tools: ToolDef[] = Array.from(this.toolMap.values()).map(toToolDef);

    if (this.handoffTargets.length > 0) {
      tools.push(handoffToolDef(this.handoffTargets.map((a) => a.name)));
    }

    return {
      model: this.config.model ?? DEFAULT_MODEL,
      messages,
      tools: tools.length > 0 ? tools : undefined,
      temperature: this.config.temperature ?? DEFAULT_TEMPERATURE,
    };
  }

  /**
   * Delegate to a sub-generator so we can both yield chunks to the caller
   * and reconstruct the complete Message for conversation history.
   *
   * TypeScript's `yield*` on an `AsyncGenerator<StreamChunk, Message>` lets us
   * capture the return value (the reconstructed message) while transparently
   * forwarding every yielded chunk upstream.
   */
  private async *streamTurn(
    iterable: AsyncIterable<StreamChunk>
  ): AsyncGenerator<StreamChunk, Message> {
    let content = '';
    const toolCalls: ToolCall[] = [];

    for await (const chunk of iterable) {
      if (chunk.type === 'text' && chunk.content) {
        content += chunk.content;
        yield chunk;
      } else if (chunk.type === 'tool_call' && chunk.tool_call) {
        toolCalls.push(chunk.tool_call);
        // Tool call chunks are yielded after execution (with results) in stream().
      }
      // 'done' chunks from the provider are swallowed here; we emit our own.
    }

    const message: Message = { role: 'assistant', content };
    if (toolCalls.length > 0) message.tool_calls = toolCalls;
    return message;
  }

  /** Execute all requested tool calls in parallel. */
  private async executeToolCalls(toolCalls: ToolCall[]): Promise<ToolCallResult[]> {
    return Promise.all(toolCalls.map((tc) => this.executeOne(tc)));
  }

  private async executeOne(tc: ToolCall): Promise<ToolCallResult> {
    const args = parseArgs(tc.function.arguments);

    // Handoff is a first-class concept, not backed by a real Tool entry.
    if (tc.function.name === HANDOFF_TOOL) {
      const value: Handoff = {
        to: args['to'] as string,
        message: args['message'] as string,
      };
      return {
        type: 'handoff',
        toolCall: tc,
        value,
        toolMessage: {
          role: 'tool',
          tool_call_id: tc.id,
          name: HANDOFF_TOOL,
          content: `Handing off to ${value.to}: ${value.message}`,
        },
      };
    }

    const tool = this.toolMap.get(tc.function.name);

    if (!tool) {
      return {
        type: 'error',
        toolCall: tc,
        toolMessage: {
          role: 'tool',
          tool_call_id: tc.id,
          name: tc.function.name,
          content: `Error: unknown tool "${tc.function.name}".`,
        },
      };
    }

    try {
      const result = await tool.execute(args);
      return {
        type: 'success',
        toolCall: tc,
        toolMessage: {
          role: 'tool',
          tool_call_id: tc.id,
          name: tool.name,
          content: typeof result === 'string' ? result : JSON.stringify(result),
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        type: 'error',
        toolCall: tc,
        toolMessage: {
          role: 'tool',
          tool_call_id: tc.id,
          name: tool.name,
          content: `Error executing "${tool.name}": ${message}`,
        },
      };
    }
  }
}
