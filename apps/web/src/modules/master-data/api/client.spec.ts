import { hasFormFeedback } from '@/lib/form-feedback';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { subscribeToToasts } from '@/components/ui/toast';

import { MasterDataApiError, masterDataApi } from './client';
import type { MasterDataRecord } from '@nora/contracts';

const originalBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalBaseUrl === undefined)
    delete process.env.NEXT_PUBLIC_API_BASE_URL;
  else process.env.NEXT_PUBLIC_API_BASE_URL = originalBaseUrl;
});

describe('master data browser client', () => {
  const hotel: MasterDataRecord = {
    id: 'hotel-id',
    resource: 'hotels',
    code: 'H1',
    name: 'Hotel',
    status: 'active',
    version: 2,
    createdAt: '',
    updatedAt: '',
    attributes: { description: 'Prior description', address: 'Prior address' },
  };

  it('keeps the intermediate save quiet and reports only a partial result if the logo fails', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const receive = vi.fn();
    const unsubscribe = subscribeToToasts(receive);
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(Response.json({ data: hotel })),
      );
      vi.spyOn(masterDataApi, 'uploadLogo').mockImplementation(async () => {
        expect(receive).not.toHaveBeenCalled();
        throw new MasterDataApiError('private reason', 409);
      });
      const result = await masterDataApi.persistWithLogo({
        resource: 'hotels',
        values: { name: 'private name' },
        logoChange: { kind: 'replace', file: new File(['logo'], 'logo.png') },
        title: 'private title',
      });
      expect(result.warning).toBeTruthy();
      expect(receive).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ tone: 'warning' }),
      );
      expect(JSON.stringify(receive.mock.calls)).not.toContain('private');
    } finally {
      unsubscribe();
    }
  });

  it('lets geography own the combined save and status result without muting a later standalone change', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const record = { ...hotel, resource: 'rail-terminals' as const };
    const receive = vi.fn();
    const unsubscribe = subscribeToToasts(receive);
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({ data: record }),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      await masterDataApi.persistWithLogo(
        {
          resource: record.resource,
          values: { name: 'example' },
          title: 'test',
        },
        'defer',
      );
      expect(receive).not.toHaveBeenCalled();
      await masterDataApi.setStatus(
        record.resource,
        record.id,
        'inactive',
        record.version,
        'defer',
      );
      await masterDataApi.setStatus(
        record.resource,
        record.id,
        'active',
        record.version + 1,
      );
      expect(fetchMock.mock.calls).toHaveLength(3);
      expect(hasFormFeedback(fetchMock.mock.calls[1]?.[1])).toBe(true);
      expect(hasFormFeedback(fetchMock.mock.calls[2]?.[1])).toBe(false);
      expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
        status: 'inactive',
        version: record.version,
      });
    } finally {
      unsubscribe();
    }
  });

  it('keeps the saved record and warns once if removing its logo failed', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const record = {
      ...hotel,
      attributes: { ...hotel.attributes, logoFileReference: 'private-file' },
    };
    const receive = vi.fn();
    const unsubscribe = subscribeToToasts(receive);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ data: record })),
    );
    vi.spyOn(masterDataApi, 'removeLogo').mockRejectedValue(
      new Error('private-reason'),
    );
    try {
      const response = await masterDataApi.persistWithLogo({
        resource: 'hotels',
        existing: record,
        values: { name: 'example' },
        title: 'test',
        logoChange: { kind: 'remove' },
      });
      expect(response.data.id).toBe(record.id);
      expect(response.warning).toContain('حذف لوگو');
      expect(receive).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ tone: 'warning' }),
      );
      expect(JSON.stringify(receive.mock.calls)).not.toContain('private');
    } finally {
      unsubscribe();
    }
  });

  it('reports the final success of a retried profile update just once', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const receive = vi.fn();
    const unsubscribe = subscribeToToasts(receive);
    try {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          Response.json(
            { error: { code: 'CONCURRENT_MODIFICATION' } },
            { status: 409 },
          ),
        )
        .mockResolvedValueOnce(
          Response.json({ data: { ...hotel, version: 3 } }),
        )
        .mockResolvedValueOnce(
          Response.json({ data: { ...hotel, version: 4 } }),
        );
      vi.stubGlobal('fetch', fetchMock);
      await masterDataApi.persistWithLogo({
        resource: 'hotels',
        existing: hotel,
        values: { name: 'changed name' },
        title: 'Hotel',
      });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(receive).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ tone: 'success' }),
      );
    } finally {
      unsubscribe();
    }
  });

  it('recovers a stale hotel edit without replacing fields edited by someone else', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const latest = {
      ...hotel,
      version: 3,
      attributes: { ...hotel.attributes, address: 'New address' },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { code: 'CONCURRENT_MODIFICATION' } }),
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(Response.json({ data: latest }))
      .mockResolvedValueOnce(
        Response.json({ data: { ...latest, version: 4 } }),
      );
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      masterDataApi.persistWithLogo({
        resource: 'hotels',
        existing: hotel,
        values: {
          name: 'Hotel',
          description: 'My edit',
          address: 'Prior address',
        },
        title: 'Hotel',
      }),
    ).resolves.toMatchObject({ data: { version: 4 } });
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({ cache: 'no-store' });
    expect(fetchMock.mock.calls[2]![1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ values: { description: 'My edit' }, version: 3 }),
    });
  });

  it('keeps the conflict when another edit changed the same profile field', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { code: 'CONCURRENT_MODIFICATION' } }),
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json({
          data: {
            ...hotel,
            version: 3,
            attributes: { ...hotel.attributes, description: 'Other edit' },
          },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      masterDataApi.updateFromSnapshot('hotels', hotel, {
        description: 'My edit',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'CONCURRENT_MODIFICATION' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries a city name edit with the latest version and leaves its new region alone', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const city: MasterDataRecord = {
      ...hotel,
      id: 'city-id',
      resource: 'cities',
      name: 'City',
      attributes: { countryId: 'country', regionId: 'region-a' },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { code: 'CONCURRENT_MODIFICATION' } }),
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json({
          data: {
            ...city,
            version: 3,
            attributes: { ...city.attributes, regionId: 'region-b' },
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ data: { ...city, version: 4, name: 'New city name' } }),
      );
    vi.stubGlobal('fetch', fetchMock);
    await masterDataApi.updateFromSnapshot('cities', city, {
      name: 'New city name',
      countryId: 'country',
      regionId: 'region-a',
    });
    expect(fetchMock.mock.calls[2]![1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ values: { name: 'New city name' }, version: 3 }),
    });
  });

  it('updates/deletes a rate through dedicated versioned commands rather than generic mutation', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ data: {} }) });
    vi.stubGlobal('fetch', fetchMock);
    await masterDataApi.updateCurrencyRate('rate/id', {
      expectedVersion: 2,
      rate: '270000.1234567890',
      source: 'manual',
    });
    await masterDataApi.removeCurrencyRate('rate/id', 3);
    expect(fetchMock.mock.calls[0]![0]).toContain(
      '/master-data/currency-rates/rate%2Fid',
    );
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({
        expectedVersion: 2,
        rate: '270000.1234567890',
        source: 'manual',
      }),
    });
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({
      method: 'DELETE',
      body: JSON.stringify({ expectedVersion: 3 }),
    });
  });
  it('uses the explicit consuming workflow for choices while keeping administration separate', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [], meta: { total: 0 } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const query = {
      search: '',
      status: 'active' as const,
      sortBy: 'name' as const,
      sortDirection: 'asc' as const,
      page: 1,
      pageSize: 25,
    };
    await masterDataApi.list('cities', query, 'sales');
    await masterDataApi.detail('cities', 'city/id', 'reservations');
    await masterDataApi.list('cities', query);
    expect(fetchMock.mock.calls[0]![0]).toContain(
      '/master-data/selections/sales/cities?',
    );
    expect(fetchMock.mock.calls[1]![0]).toContain(
      '/master-data/selections/reservations/cities/city%2Fid',
    );
    expect(fetchMock.mock.calls[2]![0]).toContain('/master-data/cities?');
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({
      cache: 'no-store',
      credentials: 'include',
    });
  });
  it('requests audited contact disclosure without browser caching and in the selected branch', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const controller = new AbortController();
    const response = {
      data: {
        id: 'contact/id',
        phone: '09121234567',
        email: 'person@example.test',
      },
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => response,
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      masterDataApi.unmaskOrganizationContact('contact/id', {
        branchId: 'branch-id',
        signal: controller.signal,
      }),
    ).resolves.toEqual(response);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/master-data/organization-contacts/contact%2Fid/unmask',
      expect.objectContaining({
        cache: 'no-store',
        credentials: 'include',
        signal: controller.signal,
        headers: expect.objectContaining({ 'x-branch-id': 'branch-id' }),
      }),
    );
  });

  it('loads the saved logo as an authenticated image instead of displaying its document id', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const image = new Blob(['image'], { type: 'image/png' });
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, blob: async () => image });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      masterDataApi.previewLogo({
        resource: 'airlines',
        recordId: 'airline/id',
      }),
    ).resolves.toBe(image);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/master-data/airlines/airline%2Fid/logo',
      expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
    );
  });
  it('deletes only the requested record with credentials and its expected version', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const response = {
      data: { id: 'bank/id', resource: 'banks', deleted: true },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => response });
    vi.stubGlobal('fetch', fetchMock);
    await expect(masterDataApi.remove('banks', 'bank/id', 3)).resolves.toEqual(
      response,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/master-data/banks/bank%2Fid',
      expect.objectContaining({
        credentials: 'include',
        method: 'DELETE',
        body: JSON.stringify({ version: 3 }),
      }),
    );
  });

  it('preserves a dependency conflict instead of pretending deletion succeeded', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: async () => ({ error: { message: 'رکورد دارای وابستگی است.' } }),
      }),
    );
    await expect(
      masterDataApi.remove('banks', 'bank-id', 1),
    ).rejects.toMatchObject({
      status: 409,
      message: 'رکورد دارای وابستگی است.',
    });
  });

  it('sends credentialed requests to the configured versioned API', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [],
        meta: { page: 1, pageSize: 25, total: 0 },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await masterDataApi.list('countries', {
      search: '',
      status: 'all',
      sortBy: 'name',
      sortDirection: 'asc',
      page: 1,
      pageSize: 25,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/master-data/countries?'),
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('loads the safe Master Data notification feed', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const response = { data: [], meta: { limit: 25 } };
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => response });
    vi.stubGlobal('fetch', fetchMock);

    await expect(masterDataApi.notifications(25)).resolves.toEqual(response);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/master-data/audit/notifications?limit=25',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('signals the bell after a successful Master Data mutation', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', {
      dispatchEvent,
      location: {
        hostname: 'localhost',
        origin: 'http://localhost:3100',
      },
    });
    vi.stubGlobal(
      'Event',
      class TestEvent {
        constructor(readonly type: string) {}
      },
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { id: 'country-1' } }),
      }),
    );

    await masterDataApi.create('countries', {
      values: { iso2Code: 'IR', name: 'ایران', englishName: 'Iran' },
    });

    expect(dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'nora:master-data-changed' }),
    );
  });

  it('downloads a credentialed XLSX file from the direct endpoint', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const blob = new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => {
          if (name === 'content-disposition')
            return 'attachment; filename="master-data-countries.xlsx"';
          if (name === 'content-type') return blob.type;
          return null;
        },
      },
      blob: async () => blob,
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await masterDataApi.downloadExcel({
      resource: 'countries',
      format: 'xlsx',
      filters: {
        search: '',
        status: 'all',
        sortBy: 'name',
        sortDirection: 'asc',
      },
      columns: ['code', 'name', 'status', 'updatedAt'],
      locale: 'fa-IR',
      timezone: 'Asia/Tehran',
    });

    expect(result).toEqual({ blob, fileName: 'master-data-countries.xlsx' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/master-data/exports/xlsx/download',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });

  it.each([
    {
      title: 'empty response',
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: new Uint8Array(),
      message: 'فایل Excel دریافتی خالی است.',
    },
    {
      title: 'HTML response',
      contentType: 'text/html',
      bytes: new TextEncoder().encode('<html>login</html>'),
      message: 'پاسخ دریافتی فایل Excel معتبر نیست.',
    },
    {
      title: 'non-ZIP response',
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: new TextEncoder().encode('{"error":"proxy"}'),
      message: 'محتوای پاسخ یک فایل Excel معتبر نیست.',
    },
  ])('rejects a successful $title before download', async (fixture) => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const blob = new Blob([fixture.bytes], { type: fixture.contentType });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: {
          get: (name: string) =>
            name === 'content-type' ? fixture.contentType : null,
        },
        blob: async () => blob,
      }),
    );

    await expect(
      masterDataApi.downloadExcel({
        resource: 'countries',
        format: 'xlsx',
        filters: {
          search: '',
          status: 'all',
          sortBy: 'name',
          sortDirection: 'asc',
        },
        columns: ['code', 'name'],
        locale: 'fa-IR',
        timezone: 'Asia/Tehran',
      }),
    ).rejects.toMatchObject({ status: 502, message: fixture.message });
  });

  it('preserves forbidden status for the permission state', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({ error: { message: 'دسترسی کافی نیست.' } }),
      }),
    );

    await expect(
      masterDataApi.detail('countries', 'record-id'),
    ).rejects.toMatchObject({
      status: 403,
      message: 'دسترسی کافی نیست.',
    });
  });

  it('rejects temporary logo source ids before calling the backend', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const file = new File(['logo'], 'logo.png', { type: 'image/png' });

    await expect(
      masterDataApi.uploadLogo({
        file,
        resource: 'organizations',
        recordId: 'draft-client-id',
        title: 'لوگو',
        version: 1,
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('creates the real record before the server uploads and attaches the logo', async () => {
    const created = {
      id: '11111111-1111-4111-8111-111111111111',
      resource: 'organizations',
      code: 'AGENCY',
      name: 'آژانس',
      status: 'active',
      attributes: {},
      version: 1,
      createdAt: '2026-09-05T00:00:00.000Z',
      updatedAt: '2026-09-05T00:00:00.000Z',
    } as const;
    const create = vi
      .spyOn(masterDataApi, 'create')
      .mockResolvedValue({ data: created });
    const upload = vi.spyOn(masterDataApi, 'uploadLogo').mockResolvedValue({
      data: {
        ...created,
        attributes: { logoFileReference: 'document-id' },
        version: 2,
      },
    });
    const update = vi.spyOn(masterDataApi, 'update');
    const file = new File(['logo'], 'logo.png', { type: 'image/png' });

    await masterDataApi.persistWithLogo({
      resource: 'organizations',
      values: { legalName: 'آژانس' },
      logoChange: { kind: 'replace', file },
      title: 'لوگوی آژانس',
    });

    expect(create.mock.invocationCallOrder[0]).toBeLessThan(
      upload.mock.invocationCallOrder[0]!,
    );
    expect(upload).toHaveBeenCalledWith(
      expect.objectContaining({ recordId: created.id, version: 1 }),
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('sends logo file and optimistic version only to the bounded Master Data endpoint', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const file = new File(['same-logo'], 'logo.png', { type: 'image/png' });
    const result = {
      data: {
        id: '11111111-1111-4111-8111-111111111111',
        resource: 'airlines',
        version: 4,
      },
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => result,
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      masterDataApi.uploadLogo({
        file,
        resource: 'airlines',
        recordId: '11111111-1111-4111-8111-111111111111',
        title: 'لوگوی ایرلاین',
        version: 3,
      }),
    ).resolves.toEqual(result);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://localhost:4000/api/v1/master-data/airlines/11111111-1111-4111-8111-111111111111/logo',
    );
    const form = fetchMock.mock.calls[0]?.[1]?.body as FormData;
    expect(form.get('file')).toBe(file);
    expect(form.get('title')).toBe('لوگوی ایرلاین');
    expect(form.get('version')).toBe('3');
  });

  it('saves a country flag via multipart using the country version returned by the record save', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const existing = {
      id: '11111111-1111-4111-8111-111111111111',
      resource: 'countries',
      code: 'TR',
      name: 'ترکیه',
      status: 'active',
      attributes: {},
      version: 3,
      createdAt: '2026-09-05T00:00:00.000Z',
      updatedAt: '2026-09-05T00:00:00.000Z',
    } as const;
    const attached = {
      ...existing,
      version: 5,
      attributes: { logoFileReference: '22222222-2222-4222-8222-222222222222' },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: { ...existing, version: 4 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: attached }),
      });
    vi.stubGlobal('fetch', fetchMock);
    const file = new File(['flag'], 'flag.png', { type: 'image/png' });

    await expect(
      masterDataApi.persistWithLogo({
        resource: 'countries',
        existing,
        values: { name: existing.name, logoFileReference: '' },
        logoChange: { kind: 'replace', file },
        title: 'کشور ترکیه',
      }),
    ).resolves.toEqual({ data: attached });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [recordUrl, recordRequest] = fetchMock.mock.calls[0]!;
    const [logoUrl, logoRequest] = fetchMock.mock.calls[1]!;
    expect(recordUrl).toContain(`/master-data/countries/${existing.id}`);
    expect(recordRequest.method).toBe('PATCH');
    expect(JSON.parse(recordRequest.body)).toEqual({
      values: { name: existing.name },
      version: 3,
    });
    expect(logoUrl).toBe(recordUrl + '/logo');
    expect(logoRequest.method).toBe('POST');
    expect(logoRequest.body.get('file')).toBe(file);
    expect(logoRequest.body.get('version')).toBe('4');
  });

  it('keeps the saved record and reports an actionable upload failure', async () => {
    const created = {
      id: '11111111-1111-4111-8111-111111111111',
      resource: 'organizations',
      code: 'AGENCY',
      name: 'آژانس',
      status: 'active',
      attributes: {},
      version: 1,
      createdAt: '2026-09-05T00:00:00.000Z',
      updatedAt: '2026-09-05T00:00:00.000Z',
    } as const;
    vi.spyOn(masterDataApi, 'create').mockResolvedValue({ data: created });
    vi.spyOn(masterDataApi, 'uploadLogo').mockRejectedValue(
      new Error('اسکن فایل در دسترس نیست.'),
    );

    await expect(
      masterDataApi.persistWithLogo({
        resource: 'organizations',
        values: { legalName: 'آژانس' },
        logoChange: {
          kind: 'replace',
          file: new File(['logo'], 'logo.png', { type: 'image/png' }),
        },
        title: 'لوگوی آژانس',
      }),
    ).resolves.toMatchObject({
      data: { id: created.id },
      warning: expect.stringContaining('بدون لوگو'),
    });
  });

  it('surfaces a concurrent logo attach as a retryable warning', async () => {
    const created = {
      id: '11111111-1111-4111-8111-111111111111',
      resource: 'organizations',
      code: 'AGENCY',
      name: 'آژانس',
      status: 'active',
      attributes: {},
      version: 1,
      createdAt: '2026-09-05T00:00:00.000Z',
      updatedAt: '2026-09-05T00:00:00.000Z',
    } as const;
    vi.spyOn(masterDataApi, 'create').mockResolvedValue({ data: created });
    vi.spyOn(masterDataApi, 'uploadLogo').mockRejectedValue(
      new MasterDataApiError('هم‌زمانی', 409),
    );

    const result = await masterDataApi.persistWithLogo({
      resource: 'organizations',
      values: { legalName: 'آژانس' },
      logoChange: {
        kind: 'replace',
        file: new File(['logo'], 'logo.png', { type: 'image/png' }),
      },
      title: 'لوگوی آژانس',
    });

    expect(result.warning).toContain('تغییر هم‌زمان');
  });

  it('stores an XLSX manifest template in Documents with canonical travel metadata', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
    const file = new File(['PK\u0003\u0004'], 'antalya.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            currentUserId: 'user-id',
            branches: [{ id: 'branch-id', name: 'مرکزی' }],
            owners: [{ id: 'user-id', displayName: 'کاربر' }],
            categories: [
              {
                id: 'category-id',
                code: 'TRAVEL_RESERVATIONS',
                name: 'سفر',
              },
            ],
            documentTypes: [
              {
                id: 'type-id',
                code: 'MANIFEST',
                name: 'Manifest',
                domain: 'TRAVEL',
                allowedMimeTypes: [file.type],
                maxFileSizeBytes: 1_000_000,
              },
            ],
            uploadPolicy: {
              maxFileSizeBytes: 1_000_000,
              allowedMimeTypes: [file.type],
              antivirusAvailable: true,
            },
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [],
          meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            id: 'manifest-document-id',
            currentVersion: { scanStatus: 'CLEAN' },
          },
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      masterDataApi.uploadManifestTemplateFile({
        file,
        recordId: '11111111-1111-4111-8111-111111111111',
        title: 'ایران ایرتور · آنتالیا',
      }),
    ).resolves.toEqual({
      id: 'manifest-document-id',
      scanStatus: 'CLEAN',
      reused: false,
    });
    expect(fetchMock.mock.calls[1]?.[0]).toContain('domain=TRAVEL');
    const uploadRequest = fetchMock.mock.calls[2]?.[1] as RequestInit;
    const body = uploadRequest.body as FormData;
    expect(body.get('documentTypeId')).toBe('type-id');
    expect(body.get('categoryId')).toBe('category-id');
    expect(body.get('sourceEntityType')).toBe('manifest-templates');
    expect(body.get('file')).toBe(file);
  });

  it('creates the manifest draft before upload and then attaches its document id', async () => {
    const created = {
      id: '11111111-1111-4111-8111-111111111111',
      resource: 'manifest-templates',
      code: 'MANIFEST_TEST',
      name: 'antalya',
      status: 'active',
      attributes: {
        airlineId: 'airline-id',
        destinationCityId: 'city-id',
        publicationStatus: 'DRAFT',
      },
      version: 1,
      createdAt: '2026-09-12T00:00:00.000Z',
      updatedAt: '2026-09-12T00:00:00.000Z',
    } as const;
    const create = vi
      .spyOn(masterDataApi, 'create')
      .mockResolvedValue({ data: created });
    const upload = vi
      .spyOn(masterDataApi, 'uploadManifestTemplateFile')
      .mockResolvedValue({
        id: 'manifest-document-id',
        scanStatus: 'CLEAN',
        reused: false,
      });
    const update = vi
      .spyOn(masterDataApi, 'update')
      .mockResolvedValueOnce({ data: { ...created, version: 2 } })
      .mockResolvedValueOnce({
        data: {
          ...created,
          attributes: { ...created.attributes, publicationStatus: 'ACTIVE' },
          version: 3,
        },
      });
    const file = new File(['PK'], 'antalya.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    await masterDataApi.persistManifestTemplate({
      values: {
        name: 'antalya',
        airlineId: 'airline-id',
        destinationCityId: 'city-id',
      },
      file,
      title: 'قالب آنتالیا',
    });

    expect(create.mock.invocationCallOrder[0]).toBeLessThan(
      upload.mock.invocationCallOrder[0]!,
    );
    expect(update).toHaveBeenNthCalledWith(
      1,
      'manifest-templates',
      created.id,
      {
        values: { fileReferenceId: 'manifest-document-id' },
        version: 1,
      },
    );
    expect(update).toHaveBeenNthCalledWith(
      2,
      'manifest-templates',
      created.id,
      {
        values: {
          fileReferenceId: 'manifest-document-id',
          publicationStatus: 'ACTIVE',
        },
        version: 2,
      },
    );
  });
});

it('prepares XLSM manifests before the standard XLSX document upload', async () => {
  process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:4000/api/v1';
  const fetcher = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      data: {
        fileName: 'sample.xlsx',
        contentBase64: 'U0FNUExF',
        sheetName: 'Pax List',
        columns: ['NAME', 'PAX TYPE'],
        ageCodes: 'long',
      },
    }),
  });
  vi.stubGlobal('fetch', fetcher);
  const file = new File(['source'], 'sample.xlsm', {
    type: 'application/vnd.ms-excel.sheet.macroEnabled.12',
  });
  const result = await masterDataApi.prepareManifestTemplate(file);
  expect(result.file.name).toBe('sample.xlsx');
  expect(result.file.type).toBe(
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  expect(await result.file.text()).toBe('SAMPLE');
  expect(result.columns).toEqual(['NAME', 'PAX TYPE']);
  expect(fetcher.mock.calls[0]![0]).toContain(
    '/manifest-template-files/prepare',
  );
  expect((fetcher.mock.calls[0]![1].body as FormData).get('file')).toBe(file);
});
