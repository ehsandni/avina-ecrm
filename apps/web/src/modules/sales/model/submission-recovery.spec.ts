import { expect, it, vi, afterEach } from 'vitest';
import type { SalesContractCreateRequest } from '@nora/contracts';
import { submitOrRecover, type Attempt } from './submission-recovery';
import { salesApi, SalesApiError } from '../api/client';
vi.mock('../api/client', () => ({
  salesApi: { create: vi.fn(), submissionStatus: vi.fn(), detail: vi.fn() },
  SalesApiError: class extends Error {
    constructor(
      message: string,
      readonly status: number,
      readonly code: string,
    ) {
      super(message);
    }
  },
}));
const payload: SalesContractCreateRequest = {
  customerId: 'example',
  tripType: 'ONE_WAY',
  originId: 'a',
  destinationId: 'b',
  departureDate: '2026-11-12',
  services: [],
  passengers: [],
  priceComponents: [],
};
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
it('reuses the secure fallback UUID and original payload after an unresolved network response on LAN HTTP', async () => {
  const getRandomValues = vi.fn((bytes: Uint8Array) => {
    bytes.fill(42);
    return bytes;
  });
  vi.stubGlobal('crypto', { getRandomValues });
  const memory: { current: Attempt | null } = { current: null };
  vi.mocked(salesApi.create)
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce({ data: { id: 'saved' } } as never);
  vi.mocked(salesApi.submissionStatus).mockResolvedValue({ data: null });
  await expect(submitOrRecover(payload, null, memory)).rejects.toThrow();
  const key = memory.current?.key;
  expect(key).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  expect(await submitOrRecover(payload, null, memory)).toMatchObject({
    data: { id: 'saved' },
  });
  expect(vi.mocked(salesApi.create).mock.calls).toEqual([
    [payload, key, true],
    [payload, key, true],
  ]);
  expect(getRandomValues).toHaveBeenCalledOnce();
});
it('recovers an acknowledged server record after the create response was lost, without submitting again', async () => {
  const memory: { current: Attempt | null } = { current: null };
  vi.mocked(salesApi.create).mockRejectedValue(new TypeError('offline'));
  vi.mocked(salesApi.submissionStatus).mockResolvedValue({
    data: {
      id: 'saved',
      contractNumber: 'X',
      status: 'DRAFT',
      reservationStatus: 'NOT_SENT',
    },
  } as never);
  vi.mocked(salesApi.detail).mockResolvedValue({
    data: { id: 'saved' },
  } as never);
  expect(await submitOrRecover(payload, null, memory)).toMatchObject({
    data: { id: 'saved' },
  });
  expect(await submitOrRecover(payload, null, memory)).toMatchObject({
    data: { id: 'saved' },
  });
  expect(salesApi.create).toHaveBeenCalledTimes(1);
  expect(salesApi.submissionStatus).toHaveBeenCalledWith(memory.current?.key);
});
it('refuses a different payload while the previous write remains unresolved', async () => {
  const memory: { current: Attempt | null } = { current: null };
  vi.mocked(salesApi.create).mockRejectedValue(new TypeError('offline'));
  vi.mocked(salesApi.submissionStatus).mockResolvedValue({ data: null });
  await expect(submitOrRecover(payload, null, memory)).rejects.toThrow();
  await expect(
    submitOrRecover({ ...payload, customerId: 'different' }, null, memory),
  ).rejects.toThrow();
  expect(salesApi.create).toHaveBeenCalledTimes(1);
});

it('allows a changed flight to be submitted after a capacity rejection rolled back the first attempt', async () => {
  const randomUUID = vi
    .fn()
    .mockReturnValueOnce('00000000-0000-4000-8000-000000000001')
    .mockReturnValueOnce('00000000-0000-4000-8000-000000000002');
  vi.stubGlobal('crypto', { randomUUID, subtle: globalThis.crypto.subtle });
  const storage = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const memory: { current: Attempt | null } = { current: null };
  const error = new SalesApiError(
    'No seats',
    409,
    'TICKET_CAPACITY_INSUFFICIENT',
  );
  vi.mocked(salesApi.create)
    .mockRejectedValueOnce(error)
    .mockResolvedValueOnce({ data: { id: 'saved' } } as never);
  vi.mocked(salesApi.submissionStatus).mockResolvedValue({ data: null });
  const scope = 'capacity-retry';

  await expect(submitOrRecover(payload, scope, memory)).rejects.toBe(error);
  expect(memory.current).toBeNull();
  expect(storage.size).toBe(0);

  const changed = { ...payload, departureDate: '2026-11-13' };
  await expect(submitOrRecover(changed, scope, memory)).resolves.toMatchObject({
    data: { id: 'saved' },
  });
  expect(salesApi.create).toHaveBeenLastCalledWith(
    changed,
    randomUUID.mock.results[1]?.value,
    true,
  );
  expect(salesApi.submissionStatus).toHaveBeenCalledWith(
    randomUUID.mock.results[0]?.value,
  );
});

it('keeps an explicit draft on the draft endpoint and preserves that intent across a retry', async () => {
  const memory: { current: Attempt | null } = { current: null };
  vi.mocked(salesApi.create)
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce({ data: { id: 'draft', status: 'DRAFT' } } as never);
  vi.mocked(salesApi.submissionStatus).mockResolvedValue({ data: null });

  await expect(submitOrRecover(payload, null, memory, false)).rejects.toThrow();
  const key = memory.current?.key;
  await expect(submitOrRecover(payload, null, memory)).rejects.toThrow();
  expect(salesApi.create).toHaveBeenCalledOnce();
  await expect(
    submitOrRecover(payload, null, memory, false),
  ).resolves.toMatchObject({
    data: { id: 'draft', status: 'DRAFT' },
  });
  expect(salesApi.create).toHaveBeenLastCalledWith(payload, key, false);
});
