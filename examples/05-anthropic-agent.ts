/**
 * Example 05 — Anthropic / Claude Provider
 *
 * Swap the provider to 'anthropic' to use Claude instead of OpenAI.
 * Everything else — the Agent API, tools, streaming, teams — works identically.
 *
 * Requires the @anthropic-ai/sdk peer dependency:
 *   npm install @anthropic-ai/sdk
 *
 * Run:
 *   ANTHROPIC_API_KEY=sk-ant-... tsx examples/05-anthropic-agent.ts
 */

import { Agent } from '../src';

// ─── Create a Claude-backed agent ────────────────────────────────────────────
//
// `provider: 'anthropic'` tells nano-agents to route calls through the
// Anthropic provider rather than the default OpenAI one.
//
// Model IDs follow Anthropic's naming convention exactly — check
// https://docs.anthropic.com/en/docs/about-claude/models for the latest list.

const agent = new Agent({
  name: 'claude',
  model: 'claude-sonnet-4-20250514',
  provider: 'anthropic',
  instructions:
    'You are Claude, a helpful AI assistant made by Anthropic. ' +
    'Give clear, honest, and thoughtful answers.',
  temperature: 0.7,
});

// ─── Run ──────────────────────────────────────────────────────────────────────
//
// The AgentResult shape is identical regardless of provider:
//   { output, messages, usage }

const result = await agent.run('Explain monads like I am 5');

console.log(result.output);

// Usage numbers map to Anthropic's input/output token counts.
console.log('\n--- usage ---');
console.log(`prompt:     ${result.usage.prompt_tokens}`);
console.log(`completion: ${result.usage.completion_tokens}`);
console.log(`total:      ${result.usage.total_tokens}`);
