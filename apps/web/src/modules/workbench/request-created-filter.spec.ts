import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { customerAffairsApi } from '@/modules/customer-affairs/api/customer-affairs-client';
const original = process.env.NEXT_PUBLIC_API_BASE_URL;
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  process.env.NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4213/api/v1';
  fetchMock = vi
    .fn()
    .mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (original === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
  else process.env.NEXT_PUBLIC_API_BASE_URL = original;
});
describe('Workbench registration filter requests', () => {
  it('preserves the unfiltered endpoint', async () => {
    await customerAffairsApi.workbenchRequests();
    expect(new URL(fetchMock.mock.calls[0]![0]).search).toBe('');
  });
  it('includes the whole selected Tehran day, independent of browser timezone', async () => {
    await customerAffairsApi.workbenchRequests(undefined, false, {
      createdFrom: '2026-12-30',
      createdTo: '2026-12-30',
    });
    const query = new URL(fetchMock.mock.calls[0]![0]).searchParams;
    expect(query.get('createdFrom')).toBe('2026-12-29T20:30:00.000Z');
    expect(query.get('createdBefore')).toBe('2026-12-30T20:30:00.000Z');
  });
  it.each(['createdFrom', 'createdTo'] as const)(
    'supports a one-sided %s filter',
    async (key) => {
      await customerAffairsApi.workbenchRequests(undefined, false, {
        [key]: '2026-12-30',
      });
      const query = new URL(fetchMock.mock.calls[0]![0]).searchParams;
      expect(query.has('createdFrom')).toBe(key === 'createdFrom');
      expect(query.has('createdBefore')).toBe(key === 'createdTo');
    },
  );
  it('retains the archive selector with date bounds', async () => {
    await customerAffairsApi.workbenchRequests(undefined, true, {
      createdTo: '2026-12-30',
    });
    expect(
      new URL(fetchMock.mock.calls[0]![0]).searchParams.get('removed'),
    ).toBe('mine');
  });
  it('rejects rolled-over calendar dates before making a request', () => {
    expect(() =>
      customerAffairsApi.workbenchRequests(undefined, false, {
        createdFrom: '2026-02-31',
      }),
    ).toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
