/**
 * Tool factory helpers for nano-agents.
 *
 * @module tools
 */

import type { Tool, JsonSchema } from './types';

// ---------------------------------------------------------------------------
// Handoff marker
// ---------------------------------------------------------------------------

/** Sentinel value embedded in a handoff tool result so the Agent loop can
 *  detect the transfer without coupling to a string constant in multiple files. */
export const HANDOFF_MARKER = '__handoff__' as const;

/** Shape of the object returned by a handoff tool's execute function. */
export interface HandoffResult {
  [HANDOFF_MARKER]: true;
  /** Name of the agent to transfer to. */
  to: string;
}

// ---------------------------------------------------------------------------
// tool()
// ---------------------------------------------------------------------------

/**
 * Typed factory for {@link Tool} objects.
 *
 * Preserves the parameter shape so callers get precise inference on `execute`.
 *
 * @example
 * ```ts
 * const calc = tool({
 *   name: 'calculator',
 *   description: 'Evaluate a math expression',
 *   parameters: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'] },
 *   execute: async ({ expression }) => eval(expression),
 * });
 * ```
 */
export function tool<TParams = Record<string, unknown>, TResult = unknown>(
  definition: Tool<TParams, TResult>,
): Tool<TParams, TResult> {
  return definition;
}

// ---------------------------------------------------------------------------
// handoff()
// ---------------------------------------------------------------------------

/** Options for {@link handoff}. */
export interface HandoffOptions {
  /** The name of the target agent. Must match `AgentConfig.name`. */
  to: string;
  /** Human-readable description shown to the router/model. */
  description: string;
}

/**
 * Creates a special transfer tool that signals the Team loop to hand off
 * execution to another agent.
 *
 * The tool name is derived from the target agent name so each agent in a team
 * gets a distinct, discoverable tool: `transfer_to_<agent_name>`.
 *
 * @example
 * ```ts
 * const toExpert = handoff({ to: 'expert-agent', description: 'Transfer when technical' });
 * ```
 */
export function handoff(options: HandoffOptions): Tool<Record<string, never>, HandoffResult> {
  const safeName = options.to.replace(/[^a-z0-9]/gi, '_');

  const parameters: JsonSchema = {
    type: 'object',
    properties: {},
    required: [],
  };

  return {
    name: `transfer_to_${safeName}`,
    description: options.description,
    parameters,
    execute: async () => ({
      [HANDOFF_MARKER]: true as const,
      to: options.to,
    }),
  };
}
