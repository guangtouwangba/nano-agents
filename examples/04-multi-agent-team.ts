/**
 * Example 04 — Multi-Agent Team
 *
 * Shows how to compose a pipeline of specialised agents that hand work off to
 * one another using the `handoff()` helper and a `Team` with router strategy.
 *
 * Pipeline:
 *   router → researcher (search tool + handoff to writer)
 *          → writer      (handoff to editor)
 *          → editor      (outputs the final polished text)
 *
 * The router agent reads the user's request and decides which agent to
 * activate first. Each agent can transfer control by calling a handoff tool,
 * which the Team intercepts to switch the active agent.
 *
 * Run:
 *   OPENAI_API_KEY=sk-... tsx examples/04-multi-agent-team.ts
 */

import { Agent, Team, tool, handoff } from '../src';

// ─── Shared tools ─────────────────────────────────────────────────────────────

// A mock search tool so the researcher can "look things up".
const searchTool = tool<{ query: string }, string>({
  name: 'search',
  description:
    'Searches the web and returns a brief summary of the top results for the given query.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'The search query.',
      },
    },
    required: ['query'],
  },
  execute({ query }) {
    // In a real implementation you would call a search API here (e.g. Brave,
    // Tavily, SerpAPI). For this demo we return plausible-looking mock data.
    const mockResults: Record<string, string> = {
      default:
        'Quantum computing leverages quantum mechanical phenomena — superposition and ' +
        'entanglement — to process information in ways classical computers cannot. ' +
        'Key milestones: Shor\'s algorithm (1994), first 50-qubit processor (IBM, 2017), ' +
        'quantum supremacy claim (Google, 2019). Primary qubit technologies include ' +
        'superconducting circuits, trapped ions, and photonic systems.',
    };

    const key = Object.keys(mockResults).find((k) => query.toLowerCase().includes(k)) ?? 'default';
    return `[Search results for "${query}"]\n${mockResults[key]}`;
  },
});

// ─── Agents ───────────────────────────────────────────────────────────────────

// The researcher gathers information, then hands off structured notes.
const researcher = new Agent({
  name: 'researcher',
  model: 'gpt-4o',
  instructions:
    'You are a thorough researcher. ' +
    'Use the search tool to gather facts, then summarise your findings as ' +
    'clear bullet-point notes before handing off to the writer. ' +
    'Include key facts, dates, and technical terms.',
  tools: [
    searchTool,
    // `handoff()` creates a special tool the model can call to transfer control.
    // `to` must match the `name` of another agent in the same Team.
    // `description` tells the model when and why to trigger the handoff.
    handoff({
      to: 'writer',
      description:
        'Hand off to the writer once you have finished your research notes. ' +
        'Include all gathered facts in your message.',
    }),
  ],
});

// The writer turns research notes into polished prose, then hands to the editor.
const writer = new Agent({
  name: 'writer',
  model: 'gpt-4o',
  instructions:
    'You are an engaging content writer. ' +
    'Transform research notes into a clear, well-structured blog post with ' +
    'an introduction, 2–3 body paragraphs, and a conclusion. ' +
    'Use plain language — no unexplained jargon.',
  tools: [
    handoff({
      to: 'editor',
      description:
        'Hand off your draft to the editor for a final review and polish.',
    }),
  ],
});

// The editor reviews the draft and produces the final version.
// No handoff tool — the editor is the terminal node in this pipeline.
const editor = new Agent({
  name: 'editor',
  model: 'gpt-4o',
  instructions:
    'You are a meticulous editor. ' +
    'Review the draft for clarity, flow, and correctness. ' +
    'Fix any awkward phrasing, improve transitions, and ensure a consistent tone. ' +
    'Output the final, publication-ready version of the piece.',
});

// ─── Router ───────────────────────────────────────────────────────────────────
//
// With the 'router' strategy the Team calls this agent before every turn.
// Its job is to read the conversation and select the next agent by name.
// Keep its instructions tight — it only needs to route, not to think deeply.

const router = new Agent({
  name: 'router',
  model: 'gpt-4o',
  instructions:
    'You are an orchestration router for a research-write-edit pipeline. ' +
    'Given the current state of the conversation, respond with ONLY the name ' +
    'of the agent that should handle the next step: "researcher", "writer", or "editor". ' +
    'Always start a fresh task with "researcher".',
});

// ─── Team ─────────────────────────────────────────────────────────────────────
//
// `strategy: 'router'` means the router agent is consulted each turn to decide
// which agent acts next. Handoff tools trigger an immediate agent switch.
// `maxHandoffs` caps the total number of agent-to-agent transfers.

const team = new Team({
  agents: [researcher, writer, editor],
  strategy: 'router',
  router,
  maxHandoffs: 10,
});

// ─── Run ──────────────────────────────────────────────────────────────────────

console.log('Starting multi-agent pipeline...\n');

const result = await team.run(
  'Write a short blog post (around 300 words) about quantum computing for a general audience.',
);

console.log(result.output);
