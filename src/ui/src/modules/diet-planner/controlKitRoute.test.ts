import { afterEach, describe, expect, it, vi } from 'vitest';

const routePaths = async (dev: boolean) => {
  vi.stubEnv('DEV', dev);
  vi.resetModules();
  const { dietPlannerModule } = await import('./index');
  return dietPlannerModule.routes.map((route) => route.path);
};

describe('control kit route', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('is registered in a development build', async () => {
    expect(await routePaths(true)).toContain('control-kit');
  });

  it('is left out of a production build', async () => {
    expect(await routePaths(false)).not.toContain('control-kit');
  });
});
