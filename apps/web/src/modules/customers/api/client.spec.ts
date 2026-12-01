import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CustomerMutationRequest, LoginResponse } from '@nora/contracts';
import { customersApi, salesPeopleApi, customerErrorMessage } from './client';
import { SessionRefreshUnavailableError } from '@/lib/auth-session';

function session(branches: LoginResponse['user']['branches']): LoginResponse {
  return {
    user: {
      id: 'synthetic-user',
      username: 'synthetic',
      displayName: 'Synthetic',
      email: null,
      permissions: [],
      branches,
    },
  };
}

const originalBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
afterEach(() => {
  vi.unstubAllGlobals();
  if (originalBaseUrl === undefined)
    delete process.env.NEXT_PUBLIC_API_BASE_URL;
  else process.env.NEXT_PUBLIC_API_BASE_URL = originalBaseUrl;
});

describe('customers browser client', () => {
  it('sends a versioned DELETE for the selected customer', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi
      .fn()
      .mockResolvedValue({
        ok: true,
        json: async () => ({ data: { id: 'selected' } }),
      });
    vi.stubGlobal('fetch', fetchMock);
    await customersApi.remove('selected', 3);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/customers/selected',
      expect.objectContaining({ method: 'DELETE', body: '{"version":3}' }),
    );
  });
  it('retries a lost Sales creation response once with the same registration receipt', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('network'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: { id: 'saved' } }),
      });
    vi.stubGlobal('fetch', fetchMock);
    const input: CustomerMutationRequest = {
      kind: 'person',
      firstName: 'Synthetic',
      lastName: 'Person',
      displayName: 'Synthetic Person',
      roles: ['passenger'],
    };
    await expect(salesPeopleApi.create(input, 'receipt')).resolves.toEqual({
      data: { id: 'saved' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]).toEqual(fetchMock.mock.calls[1]);
    expect(fetchMock.mock.calls[0]?.[1].headers['x-registration-key']).toBe(
      'receipt',
    );
  });
  it('does not replay denied Sales creation or an unkeyed uncertain creation', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ message: 'denied' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const input: CustomerMutationRequest = {
      kind: 'person',
      displayName: 'Synthetic Person',
      roles: ['passenger'],
    };
    await expect(salesPeopleApi.create(input, 'receipt')).rejects.toThrow(
      'denied',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockReset().mockRejectedValue(new TypeError('network'));
    await expect(salesPeopleApi.create(input)).rejects.toThrow('network');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('recovers registration by a credentialed non-cacheable POST without putting identity in the URL', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ data: null }) });
    vi.stubGlobal('fetch', fetchMock);
    const input = {
      nationalId: 'synthetic-id',
      firstName: 'Synthetic',
      lastName: 'Person',
      birthDate: '1990-01-01',
    };
    await expect(customersApi.registrationLookup(input)).resolves.toEqual({
      data: null,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/customers/registration-lookup',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify(input),
      }),
    );
  });
  it('gets real branch names from the public credentialed session response', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const branches = [
      { id: 'synthetic-branch', code: 'TEST', name: 'شعبه آزمایشی' },
    ];
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => session(branches),
    });
    vi.stubGlobal('fetch', fetchMock);
    const [first, second] = await Promise.all([
      customersApi.branchReferences(),
      customersApi.branchReferences(),
    ]);
    expect(first).toEqual(branches);
    expect(second).toEqual(branches);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/iam/auth/identity',
      expect.objectContaining({
        credentials: 'include',
        cache: 'no-store',
      }),
    );
  });

  it('rejects unavailable names and allows a later retry without invented references', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('network failure'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => session([]),
      });
    vi.stubGlobal('fetch', fetchMock);
    await expect(customersApi.branchReferences()).rejects.toBeInstanceOf(
      SessionRefreshUnavailableError,
    );
    await expect(customersApi.branchReferences()).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('uses the versioned credentialed API and serializes query mapping', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [],
        meta: { page: 1, pageSize: 25, total: 0 },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await customersApi.list({
      search: 'نمونه',
      kind: 'person',
      status: 'active',
      role: 'passenger',
      branchId: '33333333-3333-4333-8333-333333333333',
      acquaintanceMethodId: 'all',
      createdFrom: '2026-08-01',
      createdTo: '2026-08-31',
      updatedFrom: null,
      updatedTo: null,
      sortBy: 'updatedAt',
      sortDirection: 'desc',
      page: 1,
      pageSize: 25,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/customers?'),
      expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
    );
    expect(fetchMock.mock.calls[0]?.[0]).toContain('role=passenger');
    expect(fetchMock.mock.calls[0]?.[0]).toContain('kind=person');
    expect(fetchMock.mock.calls[0]?.[0]).toContain('createdFrom=2026-08-01');
  });

  it('calls read-only customer timeline endpoints without cache', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const customerId = '10000000-0000-4000-8000-000000000001';

    await customersApi.statusHistory(customerId);
    await customersApi.activity(customerId);
    await customersApi.audit(customerId);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toMatch(/status-history|activity|audit/);
      expect(init).toEqual(
        expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
      );
    }
  });

  it('sends only an allowlisted explicit reason when sensitive data is requested', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { id: 'synthetic-customer' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await customersApi.detail(
      '10000000-0000-4000-8000-000000000001',
      'customer-verification',
    );

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(
        '/customers/10000000-0000-4000-8000-000000000001',
      ),
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-sensitive-read-reason': 'customer-verification',
        }),
      }),
    );
  });

  it('preserves conflict and forbidden status codes', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: async () => ({
          code: 'CONCURRENT_MODIFICATION',
          message: 'نسخه تغییر کرده است.',
        }),
      }),
    );
    await expect(
      customersApi.detail('10000000-0000-4000-8000-000000000001'),
    ).rejects.toMatchObject({ status: 409, code: 'CONCURRENT_MODIFICATION' });
  });

  it('refreshes an expired access cookie once and retries the customer request', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => session([]),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: { id: 'synthetic-customer' } }),
      });
    vi.stubGlobal('fetch', fetchMock);

    await customersApi.detail('10000000-0000-4000-8000-000000000001');

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      'http://localhost:4000/api/v1/iam/auth/identity',
    );
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      'http://localhost:4000/api/v1/iam/auth/refresh',
    );
    expect(fetchMock.mock.calls[2]?.[1]).toEqual(
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });
});

it('shows actual validation fields in Persian while retaining business errors', () => {
  expect(
    customerErrorMessage({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed.',
        details: [
          { reason: 'firstName must be longer than or equal to 1 characters' },
          { reason: 'lastName must be a string' },
        ],
      },
    }),
  ).toBe(
    'نام را کامل و معتبر وارد کنید. نام خانوادگی را کامل و معتبر وارد کنید.',
  );
  expect(
    customerErrorMessage({
      error: {
        code: 'CUSTOMER_NATIONAL_ID_EXISTS',
        message: 'پرونده موجود است.',
      },
    }),
  ).toBe('پرونده موجود است.');
});

it('routes new-contract person operations to the bounded Sales workflow surface', async () => {
  process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
  const fetchMock = vi
    .fn()
    .mockResolvedValue({ ok: true, json: async () => ({ data: null }) });
  vi.stubGlobal('fetch', fetchMock);
  await salesPeopleApi.detail('person', 'customer-verification');
  await salesPeopleApi.create({
    kind: 'person',
    displayName: 'Synthetic Person',
    firstName: 'Synthetic',
    lastName: 'Person',
    roles: ['passenger'],
  });
  await salesPeopleApi.update('person', {
    kind: 'person',
    displayName: 'Synthetic Person',
    version: 1,
    roles: ['passenger'],
  });
  await salesPeopleApi.addContact('person', {
    type: 'phone',
    value: '09120000000',
    version: 1,
  });
  expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
    'http://localhost:4000/api/v1/sales/people/person',
    'http://localhost:4000/api/v1/sales/people',
    'http://localhost:4000/api/v1/sales/people/person',
    'http://localhost:4000/api/v1/sales/people/person/contacts',
  ]);
  for (const call of fetchMock.mock.calls)
    expect(call[1]).toMatchObject({
      credentials: 'include',
      cache: 'no-store',
    });
});
