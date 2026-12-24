import { createServer } from 'node:http';

import { describe, expect, it, vi } from 'vitest';

import type { AddressInfo } from 'node:net';

describe('test setup', () => {
  it('stops a request that no handler answers, and names it', async () => {
    const reached = vi.fn();
    const listener = createServer((_request, response) => {
      reached();
      response.end();
    });
    await new Promise<void>((resolve) => {
      listener.listen(0, '127.0.0.1', resolve);
    });
    const { port } = listener.address() as AddressInfo;
    const url = `http://127.0.0.1:${String(port)}/not-mocked`;
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      await expect(fetch(url)).rejects.toThrow();
      expect(reached).not.toHaveBeenCalled();
      expect(report.mock.calls.flat().join(' ')).toContain(`GET ${url}`);
    } finally {
      report.mockRestore();
      listener.close();
    }
  });
});
