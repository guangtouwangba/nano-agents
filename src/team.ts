/**
 * Team orchestration — multiple agents working together.
 *
 * @module team
 */

import type { AgentResult, TeamConfig } from './types';
import type { Agent } from './agent';
import { handoff, HANDOFF_MARKER, type HandoffResult } from './tools';

/** Maximum handoffs when the caller does not specify one. */
const DEFAULT_MAX_HANDOFFS = 10;

/**
 * Orchestrates a group of {@link Agent} instances using either a sequential
 * pipeline or a router-driven handoff strategy.
 *
 * @example
 * ```ts
 * const team = new Team({ agents: [researcher, writer], strategy: 'sequential' });
 * const result = await team.run('Write a blog post about AI');
 * ```
 */
export class Team {
  private readonly agents: Agent[];
  private readonly strategy: 'sequential' | 'router';
  private readonly router?: Agent;
  private readonly maxHandoffs: number;

  constructor(config: TeamConfig) {
    this.agents = config.agents;
    this.strategy = config.strategy ?? 'sequential';
    this.router = config.router;
    this.maxHandoffs = config.maxHandoffs ?? DEFAULT_MAX_HANDOFFS;
  }

  /** Run the team against an initial user `input` and return the final result. */
  async run(input: string): Promise<AgentResult> {
    return this.strategy === 'router'
      ? this.runRouter(input)
      : this.runSequential(input);
  }

  // ---------------------------------------------------------------------------
  // Sequential strategy
  // ---------------------------------------------------------------------------

  private async runSequential(input: string): Promise<AgentResult> {
    let current = input;
    let result!: AgentResult;

    for (const agent of this.agents) {
      result = await agent.run(current);
      current = result.output;
    }

    return result;
  }

  // ---------------------------------------------------------------------------
  // Router strategy
  // ---------------------------------------------------------------------------

  private async runRouter(input: string): Promise<AgentResult> {
    if (!this.router) {
      throw new Error("Team strategy is 'router' but no router agent was provided.");
    }

    const agentMap = new Map<string, Agent>(this.agents.map((a) => [a.name, a]));

    // Equip the router with one handoff tool per team agent.
    const handoffTools = this.agents.map((a) =>
      handoff({ to: a.name, description: `Transfer the conversation to ${a.name}.` }),
    );
    this.router.addTools(handoffTools);

    let handoffs = 0;
    let current = input;
    let activeAgent: Agent = this.router;
    let lastResult!: AgentResult;

    while (handoffs <= this.maxHandoffs) {
      lastResult = await activeAgent.run(current);

      // Check whether the last tool call was a handoff.
      const transfer = this.extractHandoff(lastResult);
      if (!transfer) break; // No handoff — we're done.

      const next = agentMap.get(transfer.to);
      if (!next) {
        throw new Error(`Handoff target '${transfer.to}' not found in team.`);
      }

      current = lastResult.output;
      activeAgent = next;
      handoffs += 1;
    }

    if (handoffs > this.maxHandoffs) {
      throw new Error(`Team exceeded maxHandoffs limit of ${this.maxHandoffs}.`);
    }

    return lastResult;
  }

  /** Scans the result messages for a handoff tool result and returns it. */
  private extractHandoff(result: AgentResult): HandoffResult | null {
    for (const msg of result.messages) {
      if (msg.role !== 'tool') continue;
      try {
        const parsed: unknown = JSON.parse(msg.content);
        if (
          parsed !== null &&
          typeof parsed === 'object' &&
          HANDOFF_MARKER in parsed &&
          (parsed as Record<string, unknown>)[HANDOFF_MARKER] === true
        ) {
          return parsed as HandoffResult;
        }
      } catch {
        // Not JSON — skip.
      }
    }
    return null;
  }
}
