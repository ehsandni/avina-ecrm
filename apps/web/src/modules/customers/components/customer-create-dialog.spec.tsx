import { hasFormFeedback } from '@/lib/form-feedback';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { customersApi, type CustomersApiError } from '../public/entry';

const originalBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalBaseUrl === undefined)
    delete process.env.NEXT_PUBLIC_API_BASE_URL;
  else process.env.NEXT_PUBLIC_API_BASE_URL = originalBaseUrl;
});

describe('Customers-owned creation from another form', () => {
  it.each([undefined, 'ledger-branch'])(
    'uses the supplied branch when creating from a ledger (%s)',
    async (branchId) => {
      process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { id: 'owner' } }),
      });
      vi.stubGlobal('fetch', fetchMock);
      await customersApi.create(
        { kind: 'person', displayName: 'Test owner', roles: ['customer'] },
        branchId,
      );
      expect(
        new Headers(fetchMock.mock.calls[0]![1].headers).get('x-branch-id'),
      ).toBe(branchId ?? null);
    },
  );
  it.each([403, 409])(
    'preserves a create failure with status %s',
    async (status) => {
      process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
      const fetchMock = vi.fn().mockResolvedValue({
        ok: false,
        status,
        json: async () => ({
          error: {
            code:
              status === 403
                ? 'PERMISSION_DENIED'
                : 'CUSTOMER_NATIONAL_ID_EXISTS',
            message: 'ثبت مشتری مجاز نیست.',
          },
        }),
      });
      vi.stubGlobal('fetch', fetchMock);

      await expect(
        customersApi.create({
          kind: 'person',
          firstName: 'نام',
          lastName: 'نمونه',
          displayName: 'نام نمونه',
          nationalId: '0084575948',
          roles: ['customer'],
        }),
      ).rejects.toMatchObject({
        status,
        code:
          status === 403 ? 'PERMISSION_DENIED' : 'CUSTOMER_NATIONAL_ID_EXISTS',
      } satisfies Partial<CustomersApiError>);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0]![1]).toMatchObject({
        method: 'POST',
        credentials: 'include',
      });
    },
  );
});

it('defers only the customer drawer and workbook steps without adding headers or changing the payload', async () => {
  process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockImplementation(async () =>
      Response.json({ data: { id: 'customer' } }),
    );
  vi.stubGlobal('fetch', fetchMock);
  const input = {
    kind: 'person' as const,
    displayName: 'Test',
    roles: ['customer' as const],
  };
  await customersApi.create(input, 'branch', 'defer');
  await customersApi.create(input, 'branch');
  await customersApi.addContact(
    'customer',
    { type: 'phone', value: 'test', label: null, isPrimary: true, version: 1 },
    'defer',
  );
  await customersApi.addAddress(
    'customer',
    { type: 'home', label: 'test', cityId: null, isPrimary: true, version: 1 },
    'defer',
  );
  await customersApi.addCompanion(
    'customer',
    {
      relatedCustomerId: 'passenger',
      relationshipType: 'companion',
      version: 1,
    },
    'defer',
  );
  expect(fetchMock.mock.calls.map(([, init]) => hasFormFeedback(init))).toEqual(
    [true, false, true, true, true],
  );
  const [first, second] = fetchMock.mock.calls;
  expect(first![1]?.headers).toEqual(second![1]?.headers);
  expect(first![1]?.body).toBe(JSON.stringify(input));
  expect(first![1]?.body).toBe(second![1]?.body);
});
