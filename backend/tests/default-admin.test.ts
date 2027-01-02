import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('../src/config/env.js');
  vi.resetModules();
});

it.each([['production', 0], ['test', 1]])('in %s there are %i default administrators', async (mode, count) => {
  vi.resetModules();
  vi.doMock('../src/config/env.js', async (original) => {
    const real = await original<typeof import('../src/config/env.js')>();
    return { ...real, env: { ...real.env, NODE_ENV: mode } };
  });
  const { mockUsers } = await import('../src/modules/auth/auth.service.js');
  expect([...mockUsers.values()].filter((u) => u.role === 'SUPERADMIN')).toHaveLength(count);
});
