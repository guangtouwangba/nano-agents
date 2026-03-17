/**
 * team.test.ts
 *
 * Tests for the Team orchestrator — both the sequential pipeline strategy and
 * the router-driven handoff strategy.
 *
 * All Agent.run() calls are mocked via vi.spyOn so the tests focus entirely on
 * Team's own orchestration logic rather than on the agent's internal loop.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AgentResult } from '../src/types';
import { HANDOFF_MARKER, type HandoffResult } from '../src/tools';

// ---------------------------------------------------------------------------
// Mock the provider registry so Agent construction doesn't try to resolve OpenAI.
// ---------------------------------------------------------------------------

vi.mock('../src/providers/index', () => ({
  getProvider: vi.fn(() => ({
    name: 'mock',
    chat: vi.fn(async () => ({
      message: { role: 'assistant', content: '' },
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    })),
  })),
  registerProvider: vi.fn(),
}));

import { Agent } from '../src/agent';
import { Team } from '../src/team';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Creates an Agent whose run() is fully mocked to return a scripted result.
 * This lets us test Team logic in isolation from the Agent loop.
 */
function makeAgentWithMockedRun(name: string, output: string): Agent {
  const agent = new Agent({ name });
  vi.spyOn(agent, 'run').mockResolvedValue(makeResult(output));
  return agent;
}

/**
 * Builds a minimal AgentResult for use in mocked responses.
 */
function makeResult(output: string, extraMessages: AgentResult['messages'] = []): AgentResult {
  return {
    output,
    messages: [
      { role: 'user', content: 'input' },
      { role: 'assistant', content: output },
      ...extraMessages,
    ],
    usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
  };
}

/**
 * Builds an AgentResult that contains a handoff tool message, simulating the
 * output that a router agent would produce when it calls a handoff tool.
 *
 * The Team's extractHandoff() scans messages for a 'tool' role message whose
 * content is a JSON object containing the HANDOFF_MARKER key set to true.
 */
function makeHandoffResult(targetAgentName: string): AgentResult {
  const handoffPayload: HandoffResult = {
    [HANDOFF_MARKER]: true,
    to: targetAgentName,
  };

  return {
    output: JSON.stringify(handoffPayload),
    messages: [
      { role: 'user', content: 'route me' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [{
          id: 'tc-h',
          type: 'function',
          function: { name: `transfer_to_${targetAgentName}`, arguments: '{}' },
        }],
      },
      {
        // Team.extractHandoff() looks for role === 'tool' with JSON content
        // containing the HANDOFF_MARKER key.
        role: 'tool',
        tool_call_id: 'tc-h',
        name: `transfer_to_${targetAgentName}`,
        content: JSON.stringify(handoffPayload),
      },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  };
}

/** Creates a router Agent with a mocked run() returning the given result. */
function makeRouter(name: string, result: AgentResult): Agent {
  const router = new Agent({ name });
  vi.spyOn(router, 'run').mockResolvedValue(result);
  return router;
}

// ---------------------------------------------------------------------------
// Sequential strategy
// ---------------------------------------------------------------------------

describe('Team — sequential strategy', () => {
  it('runs a single agent and returns its result', async () => {
    const agent = makeAgentWithMockedRun('only-agent', 'solo output');
    const team = new Team({ agents: [agent], strategy: 'sequential' });

    const result = await team.run('start');

    expect(result.output).toBe('solo output');
  });

  it('runs agents in order — first agent receives the original input', async () => {
    const agentA = makeAgentWithMockedRun('agent-a', 'A output');
    const agentB = makeAgentWithMockedRun('agent-b', 'B output');

    const team = new Team({ agents: [agentA, agentB], strategy: 'sequential' });
    await team.run('original input');

    expect(agentA.run).toHaveBeenCalledWith('original input');
  });

  it('passes the output of each agent as input to the next', async () => {
    const agentA = makeAgentWithMockedRun('stage-1', 'stage-1-output');
    const agentB = makeAgentWithMockedRun('stage-2', 'stage-2-output');
    const agentC = makeAgentWithMockedRun('stage-3', 'stage-3-output');

    const team = new Team({ agents: [agentA, agentB, agentC], strategy: 'sequential' });
    await team.run('kick-off');

    expect(agentA.run).toHaveBeenCalledWith('kick-off');
    expect(agentB.run).toHaveBeenCalledWith('stage-1-output');
    expect(agentC.run).toHaveBeenCalledWith('stage-2-output');
  });

  it('returns the final agent result (not an earlier one)', async () => {
    const agentA = makeAgentWithMockedRun('first', 'intermediate');
    const agentB = makeAgentWithMockedRun('last', 'final-answer');

    const team = new Team({ agents: [agentA, agentB], strategy: 'sequential' });
    const result = await team.run('go');

    expect(result.output).toBe('final-answer');
  });

  it('default strategy is sequential when strategy is not specified', async () => {
    const agentA = makeAgentWithMockedRun('first', 'step-1');
    const agentB = makeAgentWithMockedRun('second', 'step-2');

    const team = new Team({ agents: [agentA, agentB] }); // no strategy
    const result = await team.run('start');

    expect(agentA.run).toHaveBeenCalledWith('start');
    expect(agentB.run).toHaveBeenCalledWith('step-1');
    expect(result.output).toBe('step-2');
  });

  it('calls every agent exactly once in sequential mode', async () => {
    const agents = [
      makeAgentWithMockedRun('a1', 'out1'),
      makeAgentWithMockedRun('a2', 'out2'),
      makeAgentWithMockedRun('a3', 'out3'),
    ];

    const team = new Team({ agents, strategy: 'sequential' });
    await team.run('input');

    for (const agent of agents) {
      expect(agent.run).toHaveBeenCalledOnce();
    }
  });
});

// ---------------------------------------------------------------------------
// Router strategy
// ---------------------------------------------------------------------------

describe('Team — router strategy', () => {
  it('throws if router strategy is used without a router agent', async () => {
    const agent = makeAgentWithMockedRun('worker', 'done');
    const team = new Team({ agents: [agent], strategy: 'router' }); // no router provided

    await expect(team.run('task')).rejects.toThrow(/router/i);
  });

  it('router agent runs first', async () => {
    const worker = makeAgentWithMockedRun('worker', 'worker output');
    // Router returns plain text — no handoff — team stops after router call.
    const router = makeRouter('router', makeResult('I will handle this'));

    const team = new Team({ agents: [worker], strategy: 'router', router });
    await team.run('task');

    expect(router.run).toHaveBeenCalled();
  });

  it('stops immediately when the router returns no handoff', async () => {
    const worker = makeAgentWithMockedRun('worker', 'worker result');
    const router = makeRouter('router', makeResult('I handled it directly'));

    const team = new Team({ agents: [worker], strategy: 'router', router });
    const result = await team.run('task');

    // Worker was never invoked — router handled it directly.
    expect(worker.run).not.toHaveBeenCalled();
    expect(result.output).toBe('I handled it directly');
  });

  it('hands off to the correct agent when the router returns a handoff', async () => {
    const workerA = makeAgentWithMockedRun('worker-a', 'A result');
    const workerB = makeAgentWithMockedRun('worker-b', 'B result');
    // Router signals a handoff to worker-b.
    const router = makeRouter('router', makeHandoffResult('worker-b'));

    const team = new Team({ agents: [workerA, workerB], strategy: 'router', router });
    const result = await team.run('complex task');

    expect(workerA.run).not.toHaveBeenCalled();
    expect(workerB.run).toHaveBeenCalled();
    expect(result.output).toBe('B result');
  });

  it('passes the router output as input to the target agent on handoff', async () => {
    const worker = makeAgentWithMockedRun('worker', 'worker result');
    const handoffResult = makeHandoffResult('worker');
    const router = makeRouter('router', handoffResult);

    const team = new Team({ agents: [worker], strategy: 'router', router });
    await team.run('initial task');

    // The worker should receive the router's output string as input.
    expect(worker.run).toHaveBeenCalledWith(handoffResult.output);
  });

  it('throws when a handoff targets an agent not in the team', async () => {
    const worker = makeAgentWithMockedRun('worker', 'done');
    const router = makeRouter('router', makeHandoffResult('unknown-agent'));

    const team = new Team({ agents: [worker], strategy: 'router', router });

    await expect(team.run('task')).rejects.toThrow(/unknown-agent/);
  });

  it('Team injects handoff tools into the router via addTools', async () => {
    const worker = new Agent({ name: 'target-worker' });
    vi.spyOn(worker, 'run').mockResolvedValue(makeResult('done'));

    const router = new Agent({ name: 'router' });
    const addToolsSpy = vi.spyOn(router, 'addTools');
    vi.spyOn(router, 'run').mockResolvedValue(makeResult('router done'));

    const team = new Team({ agents: [worker], strategy: 'router', router });
    await team.run('inject test');

    // Team must call addTools on the router to give it handoff capabilities.
    expect(addToolsSpy).toHaveBeenCalled();
    const injectedTools: Array<{ name: string }> = addToolsSpy.mock.calls[0][0];
    // The injected tool name must reference the worker agent.
    const hasWorkerTool = injectedTools.some((t) => t.name.includes('target') || t.name.includes('worker'));
    expect(hasWorkerTool).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// maxHandoffs limit
// ---------------------------------------------------------------------------

describe('Team — maxHandoffs limit', () => {
  it('throws when maxHandoffs is exceeded', async () => {
    // Set up two agents that keep handing off to each other forever.
    const agentA = new Agent({ name: 'bouncer-a' });
    const agentB = new Agent({ name: 'bouncer-b' });

    vi.spyOn(agentA, 'run').mockResolvedValue(makeHandoffResult('bouncer-b'));
    vi.spyOn(agentB, 'run').mockResolvedValue(makeHandoffResult('bouncer-a'));

    // Router immediately hands off to bouncer-a to start the cycle.
    const router = makeRouter('cycling-router', makeHandoffResult('bouncer-a'));

    const team = new Team({
      agents: [agentA, agentB],
      strategy: 'router',
      router,
      maxHandoffs: 2,
    });

    await expect(team.run('cycle')).rejects.toThrow(/maxHandoffs/i);
  });

  it('completes successfully when handoffs stay within the limit', async () => {
    // Router → worker-a (1 handoff). worker-a returns a plain answer. Total: 1 handoff.
    const workerA = makeAgentWithMockedRun('worker-a', 'final answer');
    const router = makeRouter('router', makeHandoffResult('worker-a'));

    const team = new Team({
      agents: [workerA],
      strategy: 'router',
      router,
      maxHandoffs: 3, // limit is generous — 1 handoff should be fine
    });

    const result = await team.run('task');
    expect(result.output).toBe('final answer');
  });

  it('respects a custom maxHandoffs value', async () => {
    const workerA = new Agent({ name: 'w-a' });
    const workerB = new Agent({ name: 'w-b' });

    // Perpetual ping-pong between w-a and w-b.
    vi.spyOn(workerA, 'run').mockResolvedValue(makeHandoffResult('w-b'));
    vi.spyOn(workerB, 'run').mockResolvedValue(makeHandoffResult('w-a'));

    const router = makeRouter('ping-pong-router', makeHandoffResult('w-a'));

    const team = new Team({
      agents: [workerA, workerB],
      strategy: 'router',
      router,
      maxHandoffs: 4,
    });

    await expect(team.run('ping-pong')).rejects.toThrow(/maxHandoffs/i);

    // The total number of worker agent calls should match the handoff limit.
    const totalWorkerCalls =
      (workerA.run as ReturnType<typeof vi.fn>).mock.calls.length +
      (workerB.run as ReturnType<typeof vi.fn>).mock.calls.length;

    expect(totalWorkerCalls).toBeGreaterThan(0);
    expect(totalWorkerCalls).toBeLessThanOrEqual(5); // maxHandoffs=4 plus the initial router call
  });

  it('uses the default maxHandoffs of 10 when not specified', async () => {
    const agentA = new Agent({ name: 'cycle-a' });
    const agentB = new Agent({ name: 'cycle-b' });

    vi.spyOn(agentA, 'run').mockResolvedValue(makeHandoffResult('cycle-b'));
    vi.spyOn(agentB, 'run').mockResolvedValue(makeHandoffResult('cycle-a'));

    const router = makeRouter('start-router', makeHandoffResult('cycle-a'));

    const team = new Team({
      agents: [agentA, agentB],
      strategy: 'router',
      router,
      // maxHandoffs omitted — should default to 10
    });

    await expect(team.run('cycle forever')).rejects.toThrow(/maxHandoffs/i);

    const totalWorkerCalls =
      (agentA.run as ReturnType<typeof vi.fn>).mock.calls.length +
      (agentB.run as ReturnType<typeof vi.fn>).mock.calls.length;

    // Default maxHandoffs is 10, so worker agents are called at most 10 times.
    expect(totalWorkerCalls).toBeLessThanOrEqual(10);
  });
});

// ---------------------------------------------------------------------------
// Result aggregation
// ---------------------------------------------------------------------------

describe('Team — result aggregation', () => {
  it('returns the full AgentResult from the last agent that ran', async () => {
    const agentA = makeAgentWithMockedRun('first', 'step-one');
    const agentB = makeAgentWithMockedRun('second', 'final-answer');

    const team = new Team({ agents: [agentA, agentB], strategy: 'sequential' });
    const result = await team.run('begin');

    expect(result.output).toBe('final-answer');
    expect(result.messages.some((m) => m.content === 'final-answer')).toBe(true);
  });

  it('result has the correct shape (output, messages, usage)', async () => {
    const agent = makeAgentWithMockedRun('shape-check', 'the-output');

    const team = new Team({ agents: [agent], strategy: 'sequential' });
    const result = await team.run('check');

    expect(result).toHaveProperty('output');
    expect(result).toHaveProperty('messages');
    expect(result).toHaveProperty('usage');
    expect(Array.isArray(result.messages)).toBe(true);
    expect(typeof result.usage.total_tokens).toBe('number');
  });

  it('result.output is a string', async () => {
    const agent = makeAgentWithMockedRun('string-check', 'hello world');

    const team = new Team({ agents: [agent], strategy: 'sequential' });
    const result = await team.run('test');

    expect(typeof result.output).toBe('string');
  });
});
