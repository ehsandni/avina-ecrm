import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST } from './route';

const endpoint = 'http://localhost/internal/seo/compose';
const token = 'server-fixture-only-'.repeat(3);
const makeRequest = (body: string, headers?: Record<string, string>) =>
  new Request(endpoint, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'content-type': 'application/json',
      ...headers,
    },
    body,
  });
beforeEach(() => vi.stubEnv('SEO_MODEL_TOKEN', token));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it('allows only the service bearer and calls the fixed loopback endpoint with an isolated header set', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ reply: 'ok' }));
  vi.stubGlobal('fetch', fetcher);
  expect(
    (await POST(makeRequest('{}', { authorization: 'Bearer no' }))).status,
  ).toBe(401);
  expect(
    (await POST(makeRequest('{}', { origin: 'http://localhost' }))).status,
  ).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
  const response = await POST(
    makeRequest('{"site":"nss"}', {
      cookie: 'synthetic=session',
      'sec-fetch-mode': 'cors',
      'x-target': 'https://example.invalid',
    }),
  );
  expect(await response.json()).toEqual({ reply: 'ok' });
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toBe('http://127.0.0.1:4300/internal/seo/compose');
  expect(init.headers).toEqual({
    authorization: 'Bearer ' + token,
    'content-type': 'application/json',
  });
  expect(init.redirect).toBe('error');
});
it('bounds authenticated request streams without trusting content length', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  expect(
    (await POST(makeRequest('{}', { 'content-length': String(193 * 1024) })))
      .status,
  ).toBe(413);
  expect(
    (
      await POST(
        makeRequest(JSON.stringify('x'.repeat(192 * 1024)), {
          'content-length': '2',
        }),
      )
    ).status,
  ).toBe(413);
  expect((await POST(makeRequest('{'))).status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});
