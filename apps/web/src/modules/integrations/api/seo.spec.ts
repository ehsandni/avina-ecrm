import { beforeEach, expect, it, vi } from 'vitest';
import { request } from './client';
import { seoApi } from './seo';
vi.mock('./client', () => ({ request: vi.fn() }));
const args = {
  action: 'chat' as const,
  message: 'مقاله',
  requestId: 'request-1',
};
beforeEach(() => vi.resetAllMocks());
it('dispatches the selected tool on the selected site with a stable request id', async () => {
  vi.mocked(request).mockResolvedValue({
    jsonrpc: '2.0',
    id: args.requestId,
    result: { content: [{ type: 'text', text: '{"id":"job-1"}' }] },
  });
  expect(await seoApi.enqueue('nss', args)).toEqual({ id: 'job-1' });
  const [path, opts] = vi.mocked(request).mock.calls[0]!;
  expect(path).toBe('/seo/nss/mcp');
  expect(opts?.headers).toEqual({ 'X-Rubi-Seo': '1' });
  expect(JSON.parse(String(opts?.body))).toEqual({
    jsonrpc: '2.0',
    id: args.requestId,
    method: 'tools/call',
    params: {
      name: 'seo_chat',
      arguments: { requestId: args.requestId, message: args.message },
    },
  });
});
it('reports tool failures and rejects unrelated RPC responses', async () => {
  vi.mocked(request).mockResolvedValueOnce({
    id: args.requestId,
    result: { isError: true, content: [{ type: 'text', text: 'تعارض نسخه' }] },
  });
  await expect(seoApi.enqueue('nss', args)).rejects.toThrow('تعارض نسخه');
  vi.mocked(request).mockResolvedValueOnce({
    id: 'different',
    result: { content: [] },
  });
  await expect(seoApi.enqueue('nss', args)).rejects.toThrow();
});
