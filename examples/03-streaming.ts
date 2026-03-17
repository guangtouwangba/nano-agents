/**
 * Example 03 — Streaming
 *
 * `agent.stream()` returns an async iterable of StreamChunk objects so you
 * can display tokens as they arrive rather than waiting for the full response.
 *
 * StreamChunk shape:
 *   { type: 'text',      content: string   }  — a token or partial token
 *   { type: 'tool_call', tool_call: ToolCall } — the model requested a tool
 *   { type: 'done'                           }  — stream finished
 *
 * Run:
 *   OPENAI_API_KEY=sk-... tsx examples/03-streaming.ts
 */

import { Agent } from '../src';

const agent = new Agent({
  name: 'storyteller',
  model: 'gpt-4o',
  instructions: 'You are a creative storyteller. Write vivid, engaging prose.',
  temperature: 0.9, // higher temperature for more creative output
});

// ─── Stream and print ─────────────────────────────────────────────────────────
//
// `agent.stream()` accepts the same prompt string as `agent.run()`.
// Writing directly to stdout (without a trailing newline each time) lets
// tokens appear inline, exactly as a chat UI would render them.

console.log('--- story begins ---\n');

for await (const chunk of agent.stream('Tell me a short story about a robot who discovers music.')) {
  switch (chunk.type) {
    case 'text':
      // Tokens arrive incrementally; write them without buffering.
      process.stdout.write(chunk.content ?? '');
      break;

    case 'tool_call':
      // This agent has no tools, but if it did you could log calls here.
      process.stdout.write(`\n[tool call: ${chunk.tool_call?.function.name}]\n`);
      break;

    case 'done':
      // The stream is complete; add a final newline so the shell prompt
      // appears on its own line.
      process.stdout.write('\n');
      break;
  }
}

console.log('\n--- story ends ---');
