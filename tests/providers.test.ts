/**
 * providers.test.ts
 *
 * Tests for the provider registry: getProvider, registerProvider, and the
 * lazy-loading behaviour of built-in providers.
 *
 * No real LLM APIs are called. All provider instances used here are mocks.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getProvider, registerProvider } from '../src/providers/index';
import type { Provider, ChatParams, ChatResult } from '../src/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Builds a minimal mock provider that records every call it receives. */
function makeMockProvider(name: string): Provider & { calls: ChatParams[] } {
  const calls: ChatParams[] = [];
  return {
    name,
    calls,
    chat: vi.fn(async (params: ChatParams): Promise<ChatResult> => {
      calls.push(params);
      return {
        message: { role: 'assistant', content: `response from ${name}` },
        usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('registerProvider + getProvider', () => {
  it('resolves a provider that was registered as a ready-made instance', async () => {
    const mock = makeMockProvider('instant-mock');
    registerProvider('instant-mock', mock);

    const resolved = await getProvider('instant-mock');

    expect(resolved).toBe(mock);
    expect(resolved.name).toBe('instant-mock');
  });

  it('resolves a provider that was registered as a lazy factory', async () => {
    const mock = makeMockProvider('lazy-mock');
    const factory = vi.fn(async () => mock);

    registerProvider('lazy-mock', factory);

    const resolved = await getProvider('lazy-mock');

    expect(factory).toHaveBeenCalledOnce();
    expect(resolved).toBe(mock);
  });

  it('caches the result of a factory so it is only called once', async () => {
    const mock = makeMockProvider('cached-mock');
    const factory = vi.fn(async () => mock);

    registerProvider('cached-mock', factory);

    await getProvider('cached-mock');
    await getProvider('cached-mock');
    await getProvider('cached-mock');

    expect(factory).toHaveBeenCalledOnce();
  });

  it('overwrites a previously registered provider when re-registered', async () => {
    const first = makeMockProvider('overwrite-target-first');
    const second = makeMockProvider('overwrite-target-second');

    registerProvider('overwrite-target', first);
    registerProvider('overwrite-target', second);

    const resolved = await getProvider('overwrite-target');
    expect(resolved).toBe(second);
  });

  it('throws a helpful error for an unknown provider name', async () => {
    await expect(getProvider('does-not-exist-xyz')).rejects.toThrow(
      /does-not-exist-xyz/,
    );
  });

  it('error message for unknown provider suggests registerProvider()', async () => {
    await expect(getProvider('missing-provider-abc')).rejects.toThrow(
      /registerProvider/i,
    );
  });

  it('resolves different providers independently', async () => {
    const providerA = makeMockProvider('alpha');
    const providerB = makeMockProvider('beta');

    registerProvider('alpha', providerA);
    registerProvider('beta', providerB);

    const resolvedA = await getProvider('alpha');
    const resolvedB = await getProvider('beta');

    expect(resolvedA.name).toBe('alpha');
    expect(resolvedB.name).toBe('beta');
    expect(resolvedA).not.toBe(resolvedB);
  });

  it('resolved provider can actually call chat()', async () => {
    const mock = makeMockProvider('callable-mock');
    registerProvider('callable-mock', mock);

    const provider = await getProvider('callable-mock');
    const result = await provider.chat({
      model: 'test-model',
      messages: [{ role: 'user', content: 'hello' }],
    });

    expect(result.message.role).toBe('assistant');
    expect(result.message.content).toContain('callable-mock');
  });

  it('registerProvider accepts a synchronous-looking factory (returns a promise)', async () => {
    let resolved = false;
    const mock = makeMockProvider('async-factory-mock');

    registerProvider('async-factory-mock', async () => {
      resolved = true;
      return mock;
    });

    expect(resolved).toBe(false); // factory not yet called
    await getProvider('async-factory-mock');
    expect(resolved).toBe(true);
  });
});
