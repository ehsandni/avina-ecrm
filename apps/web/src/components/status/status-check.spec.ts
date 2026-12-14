import { afterEach, expect, it, vi } from 'vitest';
import { checkApi } from './status-check';

const endpoint = '/api/v1/health';
afterEach(() => vi.unstubAllGlobals());

it.each([
  [200, { data: { service: 'api', status: 'ok' } }, 'ready'],
  [200, { data: { service: 'worker', status: 'ok' } }, 'unexpected-response'],
  [200, 'login page', 'unexpected-response'],
  [503, {}, 'http-error'],
] as const)(
  'reports HTTP %s and records the check even on failure',
  async (status, payload, kind) => {
    const fetch = vi.fn(
      async () =>
        new Response(
          typeof payload === 'string' ? payload : JSON.stringify(payload),
          { status },
        ),
    );
    vi.stubGlobal('fetch', fetch);
    const result = await checkApi(endpoint, new AbortController().signal);
    expect(result).toMatchObject({
      kind,
      status,
      checkedAt: expect.any(String),
      elapsedMs: expect.any(Number),
    });
    expect(fetch).toHaveBeenCalledWith(
      endpoint,
      expect.objectContaining({ cache: 'no-store' }),
    );
  },
);

it('distinguishes a network failure from a response from the server', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValue(new TypeError('Network error')),
  );
  const result = await checkApi(endpoint, new AbortController().signal);
  expect(result.kind).toBe('network-error');
  expect(result).not.toHaveProperty('status');
});
