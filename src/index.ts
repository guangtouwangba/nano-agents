/**
 * nano-agents — public API surface.
 *
 * Import everything you need from this single entry point:
 *
 * ```ts
 * import { Agent, Team, tool, handoff } from 'nano-agents';
 * ```
 *
 * @module nano-agents
 */

export { Agent } from './agent';
export { Team } from './team';
export { tool, handoff } from './tools';
export { getProvider, registerProvider } from './providers';
export type * from './types';
