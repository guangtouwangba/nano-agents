/**
 * Example 01 — Simple Agent
 *
 * The absolute minimum: create an Agent, hand it a prompt, get a response.
 * No tools, no streaming, no multi-agent setup — just chat with GPT-4o.
 *
 * Run:
 *   OPENAI_API_KEY=sk-... tsx examples/01-simple-agent.ts
 */

import { Agent } from '../src';

// ─── Create the agent ────────────────────────────────────────────────────────
//
// `name`         — a human-readable label; used for logging and in team setups.
// `model`        — any model ID the provider accepts.
// `instructions` — the system prompt; shapes the agent's persona and behaviour.

const agent = new Agent({
  name: 'assistant',
  model: 'gpt-4o',
  instructions: 'You are a helpful assistant. Be concise.',
});

// ─── Run ─────────────────────────────────────────────────────────────────────
//
// `agent.run()` returns an AgentResult:
//   {
//     output:   string          — the final text produced by the model
//     messages: Message[]       — the complete conversation history
//     usage:    TokenUsage      — cumulative token counts across all turns
//   }

const result = await agent.run('What are the 3 laws of robotics?');

console.log(result.output);

// Optional: inspect token consumption for cost tracking.
console.log('\n--- usage ---');
console.log(`prompt:     ${result.usage.prompt_tokens}`);
console.log(`completion: ${result.usage.completion_tokens}`);
console.log(`total:      ${result.usage.total_tokens}`);
