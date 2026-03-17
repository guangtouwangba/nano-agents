# nano-agents

> The AI agent framework that fits in your head

[![npm version](https://img.shields.io/npm/v/nano-agents.svg?style=flat-square)](https://www.npmjs.com/package/nano-agents)
[![license](https://img.shields.io/npm/l/nano-agents.svg?style=flat-square)](LICENSE)
[![bundle size](https://img.shields.io/bundlephobia/minzip/nano-agents?style=flat-square)](https://bundlephobia.com/package/nano-agents)

Build AI agents in 5 lines of TypeScript. ~500 lines of core code. Works with any LLM.

```typescript
import { Agent } from 'nano-agents';

const agent = new Agent({ name: 'assistant', model: 'gpt-4o', instructions: 'You are helpful.' });
const result = await agent.run('What is the meaning of life?');
console.log(result.output);
```

That's it. No config hell. No 50-page learning curve. Just agents that work.

---

## Why nano-agents?

You probably know the pain. LangChain has 100k lines of code. CrewAI needs a PhD to understand. AutoGen is enterprise bloat. You just want to **build agents without losing your mind**.

| Feature | nano-agents | LangChain | CrewAI | AutoGen |
|---------|-------------|-----------|--------|---------|
| Core code | ~500 lines | 100k+ lines | 50k+ lines | 30k+ lines |
| Bundle size | <50kb | 500kb+ | 300kb+ | 400kb+ |
| Learning curve | 30 mins | 2 days | 1 week | 2 weeks |
| Type safety | Native TS | Partial | Partial | Weak |
| Works with any LLM | Yes | Limited | Limited | Yes |
| Tool calling | Yes | Yes | Yes | Yes |
| Multi-agent teams | Yes | Yes | Yes | Yes |
| Streaming | Yes | Yes | Limited | Limited |

**The difference?** You can read the entire framework in a single coffee break. No magic. No surprises. Just code you understand.

---

## Install

```bash
npm install nano-agents
```

Then install the SDK for your LLM provider:

```bash
npm install openai          # for OpenAI models
npm install @anthropic-ai/sdk  # for Anthropic/Claude models
# Ollama needs no SDK — uses fetch() against localhost
```

---

## Quick Start

### 1. Simple Agent with Tools

```typescript
import { Agent, tool } from 'nano-agents';

const weather = tool({
  name: 'get_weather',
  description: 'Get the current weather in a city',
  parameters: {
    type: 'object',
    properties: {
      city: { type: 'string', description: 'City name' }
    },
    required: ['city']
  },
  execute: async ({ city }) => {
    return `Weather in ${city}: Sunny, 72F`;
  }
});

const agent = new Agent({
  name: 'weather-bot',
  model: 'gpt-4o',
  instructions: 'You are a weather assistant. Use tools to answer questions.',
  tools: [weather]
});

const result = await agent.run('What is the weather in Tokyo?');
console.log(result.output);
```

### 2. Multi-Agent Team

```typescript
import { Agent, Team } from 'nano-agents';

const researcher = new Agent({
  name: 'researcher',
  model: 'gpt-4o',
  instructions: 'Research the topic thoroughly. Be detailed.',
  tools: [searchTool]
});

const writer = new Agent({
  name: 'writer',
  model: 'gpt-4o',
  instructions: 'Write engaging content based on the input you receive.'
});

const team = new Team({
  agents: [researcher, writer],
  strategy: 'sequential'  // researcher runs first, output feeds into writer
});

const result = await team.run('Write a blog post about quantum computing');
console.log(result.output);
```

### 3. Streaming

```typescript
import { Agent } from 'nano-agents';

const agent = new Agent({
  name: 'storyteller',
  model: 'gpt-4o',
  instructions: 'You are a storyteller.'
});

for await (const chunk of agent.stream('Tell me a short story')) {
  if (chunk.type === 'text') {
    process.stdout.write(chunk.content ?? '');
  }
}
```

---

## Features

### Tool Calling

Define tools with a typed factory. The agent calls them automatically when needed.

```typescript
import { tool } from 'nano-agents';

const calculator = tool({
  name: 'calculator',
  description: 'Evaluate a math expression',
  parameters: {
    type: 'object',
    properties: {
      expression: { type: 'string', description: 'Math expression' }
    },
    required: ['expression']
  },
  execute: async ({ expression }) => {
    return String(Function(`return ${expression}`)());
  }
});
```

### Multi-Agent Handoffs

Agents can hand off work to each other using the `handoff()` helper.

```typescript
import { Agent, Team, handoff } from 'nano-agents';

const researcher = new Agent({
  name: 'researcher',
  model: 'gpt-4o',
  instructions: 'Research the topic. When done, hand off to the writer.',
  tools: [
    searchTool,
    handoff({ to: 'writer', description: 'Transfer research to the writer' })
  ]
});

const writer = new Agent({
  name: 'writer',
  model: 'gpt-4o',
  instructions: 'Write a polished article based on what you receive.'
});

const team = new Team({
  agents: [researcher, writer],
  strategy: 'router',
  router: new Agent({
    name: 'router',
    model: 'gpt-4o',
    instructions: 'Route to the researcher first.'
  })
});

const result = await team.run('Write about the future of AI');
console.log(result.output);
```

### Sequential and Router Teams

Two orchestration strategies for different use cases.

```typescript
// Sequential: agents run one after another, output chains forward
const pipeline = new Team({
  agents: [researcher, writer, editor],
  strategy: 'sequential'
});

// Router: a router agent decides who handles the task
const routed = new Team({
  agents: [researcher, coder, designer],
  strategy: 'router',
  router: triageAgent,
  maxHandoffs: 5  // safety limit (default: 10)
});
```

### Streaming Responses

Get real-time chunks with typed discriminated unions.

```typescript
for await (const chunk of agent.stream('Explain quantum computing')) {
  switch (chunk.type) {
    case 'text':      process.stdout.write(chunk.content ?? ''); break;
    case 'tool_call': console.log('Calling:', chunk.tool_call?.function.name); break;
    case 'done':      console.log('\nFinished.'); break;
  }
}
```

### Multiple LLM Providers

Use OpenAI, Anthropic, Ollama, or bring your own.

```typescript
// OpenAI (default)
const gpt = new Agent({ name: 'gpt', model: 'gpt-4o' });

// Anthropic
const claude = new Agent({ name: 'claude', model: 'claude-sonnet-4-20250514', provider: 'anthropic' });

// Ollama (local, no API key)
const local = new Agent({ name: 'local', model: 'llama3.2', provider: 'ollama' });
```

### Custom Providers

Implement the `Provider` interface and register it.

```typescript
import { registerProvider } from 'nano-agents';
import type { Provider } from 'nano-agents';

const myProvider: Provider = {
  name: 'my-llm',
  async chat(params) {
    const response = await callMyLLM(params.model, params.messages);
    return {
      message: { role: 'assistant', content: response.text },
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
    };
  }
};

registerProvider('my-llm', myProvider);

const agent = new Agent({ name: 'custom', model: 'my-model', provider: 'my-llm' });
```

---

## Providers

### OpenAI

```bash
export OPENAI_API_KEY=sk-...
```

```typescript
const agent = new Agent({
  name: 'assistant',
  model: 'gpt-4o',         // or gpt-4o-mini, o1, etc.
  provider: 'openai',       // default, can be omitted
  instructions: 'You are helpful.'
});
```

### Anthropic

```bash
export ANTHROPIC_API_KEY=sk-ant-...
```

```typescript
const agent = new Agent({
  name: 'claude',
  model: 'claude-sonnet-4-20250514',
  provider: 'anthropic',
  instructions: 'You are Claude.'
});
```

### Ollama (Local)

```bash
ollama serve
ollama pull llama3.2
```

```typescript
const agent = new Agent({
  name: 'local',
  model: 'llama3.2',
  provider: 'ollama',
  instructions: 'Running locally, no API key needed.'
});
```

---

## API Reference

### `Agent`

```typescript
const agent = new Agent({
  name: string;              // Agent identifier
  model?: string;            // Model ID (default: 'gpt-4o')
  provider?: string;         // 'openai' | 'anthropic' | 'ollama' | custom (default: 'openai')
  instructions?: string;     // System prompt
  tools?: Tool[];            // Available tools
  maxTurns?: number;         // Max tool-call rounds (default: 10)
  temperature?: number;      // 0-2 (default: 0.7)
});

await agent.run(input: string): Promise<AgentResult>
// AgentResult = { output: string, messages: Message[], usage: TokenUsage }

agent.stream(input: string): AsyncGenerator<StreamChunk>
// StreamChunk = { type: 'text' | 'tool_call' | 'done', content?: string, tool_call?: ToolCall }
```

### `Team`

```typescript
const team = new Team({
  agents: Agent[];                     // Team members
  strategy?: 'sequential' | 'router'; // default: 'sequential'
  router?: Agent;                      // Required for 'router' strategy
  maxHandoffs?: number;                // default: 10
});

await team.run(input: string): Promise<AgentResult>
```

### `tool()`

```typescript
const t = tool({
  name: string;
  description: string;
  parameters: JsonSchema;
  execute: (params) => Promise<any> | any;
});
```

### `handoff()`

```typescript
const h = handoff({
  to: string;           // Target agent name
  description: string;  // When to hand off
});
// Returns a Tool that signals the Team to transfer control
```

### `registerProvider()`

```typescript
registerProvider(name: string, provider: Provider | (() => Promise<Provider>)): void
```

---

## Examples

Check the [`examples/`](./examples) directory:

| File | Description |
|------|-------------|
| `01-simple-agent.ts` | Minimal agent, no tools |
| `02-agent-with-tools.ts` | Calculator + weather tools |
| `03-streaming.ts` | Token-by-token streaming |
| `04-multi-agent-team.ts` | Researcher + writer + editor team |
| `05-anthropic-agent.ts` | Using Claude via Anthropic |
| `06-local-ollama.ts` | Local models with Ollama |

Run any example:
```bash
npx tsx examples/01-simple-agent.ts
```

---

## Philosophy

We believe the best framework is one you can read in 10 minutes.

Too many AI libraries hide complexity behind abstractions. You end up fighting the framework instead of building with it. We chose a different path:

- **Readable** -- ~500 lines of core code. No magic. No hidden behavior.
- **Minimal** -- Only the primitives you need: agents, tools, teams, streaming.
- **Type-safe** -- Full TypeScript with great autocomplete. Catch errors at compile time.
- **Flexible** -- Use any LLM. Bring your own provider. Extend without forking.

If you can't read it, you can't trust it. And if you can't trust it, you can't build production systems with it.

---

## Contributing

The codebase is small enough that you can make a real impact.

1. Fork the repo
2. Create a feature branch (`git checkout -b feature/amazing-thing`)
3. Make your changes and write tests
4. Run `npm test` and `npm run lint`
5. Submit a PR

Please: keep code readable, don't add external dependencies without discussion, make sure examples work end-to-end.

---

## License

[MIT](LICENSE)

---

**Built for developers who value simplicity.**
