import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createTrackedFetch } from '@/components/layout/change-notifications';
import { subscribeToToasts, type ToastMessage } from '@/components/ui/toast';
import { hasFormFeedback } from '@/lib/form-feedback';
import { customerAffairsApi } from '@/modules/customer-affairs/api/customer-affairs-client';
import { recordWorkbenchDecision } from './workbench-request-decision';

const base = 'http://localhost:4190/api/v1';
const row = { id: 'fixture', version: 5, recipientReview: true, status: 'NEW' };
const cases = [
  ['APPROVED', 'تأیید درخواست', 'این مرحله'],
  ['REJECTED', 'رد درخواست', 'رد درخواست'],
  ['NEEDS_REVISION', 'بازگشت برای اصلاح', 'برای اصلاح'],
  ['DELETE', 'حذف درخواست', 'حذف شد'],
] as const;
const cards: ToastMessage[] = [];
const automatic = vi.fn();
const transport = vi.fn<typeof fetch>();
let stop: () => void;

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', base);
  cards.length = 0;
  stop = subscribeToToasts((message) => cards.push(message));
  vi.stubGlobal(
    'fetch',
    createTrackedFetch(
      transport,
      base,
      vi.fn(),
      () => 'event',
      () => new Date(0),
      automatic,
    ),
  );
});
afterEach(() => {
  stop();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it.each(cases)(
  'announces %s once after confirmation and preserves the request',
  async (status, title, detail) => {
    let confirm!: (response: Response) => void;
    transport.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          confirm = resolve;
        }),
    );
    const pending = recordWorkbenchDecision(row, status);
    expect(cards).toEqual([]);
    expect(transport).toHaveBeenCalledOnce();
    const [url, init] = transport.mock.calls[0]!;
    expect(hasFormFeedback(init)).toBe(true);
    if (status === 'DELETE') {
      expect(url).toBe(base + '/customer-affairs/workbench/requests/fixture');
      expect(init?.method).toBe('DELETE');
      expect(init?.body).toBeUndefined();
    } else {
      expect(url).toBe(
        base + '/customer-affairs/workbench/hr-requests/fixture',
      );
      expect(init?.method).toBe('PATCH');
      expect(JSON.parse(String(init?.body))).toEqual({
        status,
        version: 5,
        overrideSubstitute: false,
      });
    }
    confirm(Response.json({ data: { id: 'fixture' } }));
    await pending;
    expect(cards).toEqual([
      expect.objectContaining({
        tone: 'success',
        title,
        description: expect.stringContaining(detail),
      }),
    ]);
    expect(automatic).not.toHaveBeenCalled();
  },
);
it.each(cases)(
  'keeps the original %s failure and replaces raw server details with a safe result',
  async (status, title) => {
    transport.mockResolvedValueOnce(
      Response.json({ message: 'private fixture' }, { status: 403 }),
    );
    await expect(recordWorkbenchDecision(row, status)).rejects.toMatchObject({
      status: 403,
    });
    expect(cards).toEqual([expect.objectContaining({ tone: 'error', title })]);
    expect(JSON.stringify(cards)).not.toContain('private fixture');
    expect(automatic).not.toHaveBeenCalled();
  },
);
it.each(['APPROVED', 'REJECTED', 'EXPIRED', 'DONE', 'CLOSED'])(
  'warns without a write after %s',
  async (status) => {
    await expect(
      recordWorkbenchDecision({ ...row, status }, 'APPROVED'),
    ).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
    expect(cards).toEqual([
      expect.objectContaining({ tone: 'warning', title: 'تأیید درخواست' }),
    ]);
  },
);
it('keeps the HR inbox observer and substitute override independent of a concurrent Workbench action', async () => {
  transport.mockImplementation(async () => Response.json({ data: {} }));
  await Promise.all([
    recordWorkbenchDecision(row, 'NEEDS_REVISION'),
    customerAffairsApi.reviewHrWorkbenchRequest('other', 6, 'APPROVED', true),
  ]);
  expect(automatic).toHaveBeenCalledOnce();
  expect(automatic).toHaveBeenCalledWith({
    method: 'PATCH',
    path: 'customer-affairs/workbench/hr-requests/other',
    status: 200,
  });
  const init = transport.mock.calls[1]![1];
  expect(hasFormFeedback(init)).toBe(false);
  expect(JSON.parse(String(init?.body))).toEqual({
    status: 'APPROVED',
    version: 6,
    overrideSubstitute: true,
  });
  expect(cards).toHaveLength(1);
});
