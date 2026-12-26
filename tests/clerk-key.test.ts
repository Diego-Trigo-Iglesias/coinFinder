import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllEnvs());

// Clerk solo lee PUBLIC_CLERK_PUBLISHABLE_KEY en el navegador; sin ella no sale el formulario de acceso
it.each(['CLERK_PUBLISHABLE_KEY', 'VITE_CLERK_PUBLISHABLE_KEY'])(
  '%s llega también al navegador',
  async (name) => {
    vi.resetModules();
    for (const key of ['PUBLIC_CLERK_PUBLISHABLE_KEY', 'CLERK_PUBLISHABLE_KEY', 'VITE_CLERK_PUBLISHABLE_KEY']) {
      vi.stubEnv(key, undefined);
    }
    vi.stubEnv(name, 'pk_test_x');

    await import('../astro.config.mjs');

    expect(process.env.PUBLIC_CLERK_PUBLISHABLE_KEY).toBe('pk_test_x');
  },
  30_000
);
