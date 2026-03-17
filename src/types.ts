// nano-agents type system — the foundation everything builds on

/** A message in a conversation */
export interface Message {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  name?: string;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
}

/** A tool call requested by the model */
export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

/** Tool definition for function calling */
export interface Tool<TParams = any, TResult = any> {
  name: string;
  description: string;
  parameters: JsonSchema;
  execute: (params: TParams) => Promise<TResult> | TResult;
}

/** JSON Schema subset for tool parameters */
export interface JsonSchema {
  type: 'object';
  properties: Record<string, {
    type: string;
    description?: string;
    enum?: string[];
    items?: { type: string };
    default?: any;
  }>;
  required?: string[];
}

/** Configuration for creating an Agent */
export interface AgentConfig {
  name: string;
  model?: string;
  provider?: ProviderName;
  instructions?: string;
  tools?: Tool[];
  /** Maximum tool-call rounds before stopping (default: 10) */
  maxTurns?: number;
  /** Temperature for generation (default: 0.7) */
  temperature?: number;
}

/** Supported LLM provider names */
export type ProviderName = 'openai' | 'anthropic' | 'ollama' | (string & {});

/** Provider interface — implement this to add a new LLM backend */
export interface Provider {
  name: string;
  chat(params: ChatParams): Promise<ChatResult>;
  chatStream?(params: ChatParams): AsyncIterable<StreamChunk>;
}

/** Parameters sent to the provider's chat method */
export interface ChatParams {
  model: string;
  messages: Message[];
  tools?: ToolDef[];
  temperature?: number;
}

/** Tool definition sent to the provider (OpenAI format) */
export interface ToolDef {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: JsonSchema;
  };
}

/** Result from a provider chat call */
export interface ChatResult {
  message: Message;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

/** A chunk from a streaming response */
export interface StreamChunk {
  type: 'text' | 'tool_call' | 'done';
  content?: string;
  tool_call?: ToolCall;
}

/** Result from running an agent */
export interface AgentResult {
  /** Final text output from the agent */
  output: string;
  /** Full conversation history */
  messages: Message[];
  /** Token usage across all turns */
  usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}

/** Configuration for a Team of agents */
export interface TeamConfig {
  agents: import('./agent').Agent[];
  /** How agents are orchestrated */
  strategy?: 'sequential' | 'router';
  /** If strategy is 'router', this agent decides who to call next */
  router?: import('./agent').Agent;
  /** Maximum number of handoffs between agents (default: 10) */
  maxHandoffs?: number;
}

/** A handoff instruction from one agent to another */
export interface Handoff {
  to: string;
  message: string;
}
