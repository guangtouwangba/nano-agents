/**
 * tools.test.ts
 *
 * Tests for the tool factory helpers: tool() and handoff().
 *
 * Verifies that both factories produce correctly-shaped Tool objects and that
 * the execute functions behave as documented.
 */

import { describe, it, expect, vi } from 'vitest';
import { tool, handoff, HANDOFF_MARKER, type HandoffResult } from '../src/tools';
import type { Tool } from '../src/types';

// ---------------------------------------------------------------------------
// tool()
// ---------------------------------------------------------------------------

describe('tool()', () => {
  it('returns the same object reference it receives (identity function)', () => {
    const definition: Tool = {
      name: 'echo',
      description: 'Echoes input',
      parameters: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
      execute: ({ text }: { text: string }) => text,
    };

    const result = tool(definition);
    expect(result).toBe(definition);
  });

  it('preserves the name field', () => {
    const t = tool({
      name: 'my-tool',
      description: 'desc',
      parameters: { type: 'object', properties: {} },
      execute: () => 'ok',
    });

    expect(t.name).toBe('my-tool');
  });

  it('preserves the description field', () => {
    const t = tool({
      name: 'noop',
      description: 'Does nothing useful',
      parameters: { type: 'object', properties: {} },
      execute: () => null,
    });

    expect(t.description).toBe('Does nothing useful');
  });

  it('preserves the parameters schema', () => {
    const parameters = {
      type: 'object' as const,
      properties: {
        city: { type: 'string', description: 'City name' },
        unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
      },
      required: ['city'],
    };

    const t = tool({ name: 'weather', description: 'Get weather', parameters, execute: () => '22°C' });

    expect(t.parameters).toEqual(parameters);
  });

  it('produces a Tool whose execute function runs correctly', async () => {
    const t = tool({
      name: 'add',
      description: 'Add two numbers',
      parameters: {
        type: 'object',
        properties: {
          a: { type: 'number' },
          b: { type: 'number' },
        },
        required: ['a', 'b'],
      },
      execute: ({ a, b }: { a: number; b: number }) => a + b,
    });

    const result = await t.execute({ a: 3, b: 7 });
    expect(result).toBe(10);
  });

  it('supports async execute functions', async () => {
    const t = tool({
      name: 'slow-add',
      description: 'Adds two numbers asynchronously',
      parameters: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } } },
      execute: async ({ a, b }: { a: number; b: number }) => {
        return Promise.resolve(a + b);
      },
    });

    const result = await t.execute({ a: 100, b: 200 });
    expect(result).toBe(300);
  });

  it('supports tools with no required parameters', () => {
    const t = tool({
      name: 'timestamp',
      description: 'Returns the current timestamp',
      parameters: { type: 'object', properties: {} },
      execute: () => Date.now(),
    });

    expect(t.parameters.required).toBeUndefined();
  });

  it('preserves the exact execute function reference', () => {
    const executeFn = vi.fn(() => 'called');
    const t = tool({
      name: 'spy-tool',
      description: 'Used for spying',
      parameters: { type: 'object', properties: {} },
      execute: executeFn,
    });

    t.execute({});
    expect(executeFn).toHaveBeenCalledOnce();
  });

  it('execute can throw — error propagates to the caller', async () => {
    const t = tool({
      name: 'always-fails',
      description: 'Throws unconditionally',
      parameters: { type: 'object', properties: {} },
      execute: () => { throw new Error('intentional failure'); },
    });

    // execute() may be synchronous — wrap in Promise.resolve() to handle both cases.
    await expect(Promise.resolve().then(() => t.execute({}))).rejects.toThrow(
      'intentional failure',
    );
  });
});

// ---------------------------------------------------------------------------
// handoff()
// ---------------------------------------------------------------------------

describe('handoff()', () => {
  it('returns a Tool object with the correct shape', () => {
    const h = handoff({ to: 'billing-agent', description: 'Transfer to billing' });

    expect(h).toMatchObject({
      name: expect.any(String),
      description: 'Transfer to billing',
      parameters: expect.objectContaining({ type: 'object' }),
      execute: expect.any(Function),
    });
  });

  it('derives the tool name from the target agent name', () => {
    const h = handoff({ to: 'support-agent', description: 'Transfer to support' });

    expect(h.name).toContain('support');
  });

  it('tool name uses only safe characters (no hyphens in identifier)', () => {
    const h = handoff({ to: 'my-special agent!', description: 'desc' });

    // The name should not contain characters that break function identifiers
    expect(h.name).toMatch(/^[a-zA-Z0-9_]+$/);
  });

  it('execute returns an object with the HANDOFF_MARKER key set to true', async () => {
    const h = handoff({ to: 'next-agent', description: 'pass along' });

    const result = await h.execute({}) as HandoffResult;

    expect(result[HANDOFF_MARKER]).toBe(true);
  });

  it('execute result contains the target agent name', async () => {
    const h = handoff({ to: 'analytics-agent', description: 'Transfer to analytics' });

    const result = await h.execute({}) as HandoffResult;

    expect(result.to).toBe('analytics-agent');
  });

  it('each call to execute returns a fresh object', async () => {
    const h = handoff({ to: 'agent-x', description: 'Transfer' });

    const r1 = await h.execute({});
    const r2 = await h.execute({});

    expect(r1).not.toBe(r2);
  });

  it('two handoff tools targeting different agents have different names', () => {
    const h1 = handoff({ to: 'agent-alpha', description: 'To alpha' });
    const h2 = handoff({ to: 'agent-beta', description: 'To beta' });

    expect(h1.name).not.toBe(h2.name);
  });

  it('parameters schema has type "object"', () => {
    const h = handoff({ to: 'any-agent', description: 'desc' });

    expect(h.parameters.type).toBe('object');
  });

  it('HANDOFF_MARKER is a stable string constant', () => {
    // Other parts of the system rely on this being a predictable value.
    expect(typeof HANDOFF_MARKER).toBe('string');
    expect(HANDOFF_MARKER.length).toBeGreaterThan(0);
  });
});
