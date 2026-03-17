/**
 * Example 06 — Local Ollama Provider
 *
 * Run inference entirely on your own machine using Ollama.
 * No API key, no data leaving your network.
 *
 * Prerequisites:
 *   1. Install Ollama: https://ollama.com
 *   2. Pull a model:   ollama pull llama3.2
 *   3. Start Ollama:   ollama serve   (runs on http://localhost:11434 by default)
 *
 * Run:
 *   tsx examples/06-local-ollama.ts
 */

import { Agent } from '../src';

// ─── Agent backed by a local Ollama model ─────────────────────────────────────
//
// `provider: 'ollama'` points nano-agents at the Ollama REST API.
// `model` must match the name of a model you have already pulled locally;
// run `ollama list` to see what is available on your machine.
//
// Because everything runs locally you can experiment freely without incurring
// API costs or sending data to a third-party service.

const agent = new Agent({
  name: 'local',
  model: 'llama3.2',   // change to 'mistral', 'phi3', 'gemma2', etc. as needed
  provider: 'ollama',
  instructions:
    'You are a helpful local AI assistant. ' +
    'Be thoughtful and give well-reasoned answers.',
  temperature: 0.7,
  // Local models can be slower; allow more turns if you add tools later.
  maxTurns: 5,
});

// ─── Run ──────────────────────────────────────────────────────────────────────

console.log('Running inference locally via Ollama...\n');

const result = await agent.run('What is the meaning of life?');

console.log(result.output);

// Ollama reports token usage through the same interface; useful for
// benchmarking local model throughput.
console.log('\n--- usage ---');
console.log(`prompt:     ${result.usage.prompt_tokens}`);
console.log(`completion: ${result.usage.completion_tokens}`);
console.log(`total:      ${result.usage.total_tokens}`);
