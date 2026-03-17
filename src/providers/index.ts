import type { Provider } from '../types.js';

type ProviderFactory = () => Promise<Provider>;

const registry = new Map<string, Provider | ProviderFactory>();

/** Register a lazy factory or a ready-made provider instance. */
export function registerProvider(name: string, provider: Provider | ProviderFactory): void {
  registry.set(name, provider);
}

/** Resolve a provider by name, instantiating it if needed. */
export async function getProvider(name: string): Promise<Provider> {
  const entry = registry.get(name);
  if (!entry) throw new Error(`Unknown provider: "${name}". Register it with registerProvider() first.`);
  if (typeof entry === 'function') {
    const instance = await entry();
    registry.set(name, instance); // cache the resolved instance
    return instance;
  }
  return entry;
}

// --- Lazy registrations for built-in providers ---

registerProvider('openai', async () => {
  const { openaiProvider } = await import('./openai.js');
  return openaiProvider;
});

registerProvider('anthropic', async () => {
  const { anthropicProvider } = await import('./anthropic.js');
  return anthropicProvider;
});

registerProvider('ollama', async () => {
  const { ollamaProvider } = await import('./ollama.js');
  return ollamaProvider;
});
