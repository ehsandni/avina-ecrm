import { describe, expect, it, vi } from 'vitest';
import { MasterTravelDirectory } from './master-travel-directory';
import type { MasterDataService } from './master-data.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';

it('resolves floating hotel cities using active saleable master references without a selected city', async () => {
  const list = vi.fn().mockResolvedValue({
    data: [
      {
        id: 'hotel',
        name: 'Hotel',
        attributes: { englishName: 'Hotel EN', cityId: 'excel-city' },
      },
    ],
    meta: { total: 1 },
  });
  const directory = new MasterTravelDirectory({ list } as never);
  expect((await directory.floatingHotelReferences(2)).data).toEqual([
    {
      id: 'hotel',
      name: 'Hotel',
      englishName: 'Hotel EN',
      cityId: 'excel-city',
    },
  ]);
  expect(list).toHaveBeenCalledWith(
    'hotels',
    expect.objectContaining({
      page: 2,
      pageSize: 100,
      status: 'active',
      saleableOnly: true,
    }),
  );
  expect(list.mock.calls[0]![1]).not.toHaveProperty('cityId');
});

it('accepts the same registered broker for rate saving as voucher selection', async () => {
  const detail = vi.fn().mockImplementation(async (kind: string) => ({
    data:
      kind === 'hotels'
        ? { id: 'hotel', name: 'Hotel', status: 'active', attributes: {} }
        : { id: 'broker', name: 'Broker', status: 'active', attributes: {} },
  }));
  const directory = new MasterTravelDirectory({ detail } as never);
  expect(await directory.hotelRateReference('hotel', 'broker')).toEqual({
    hotelName: 'Hotel',
    brokerName: 'Broker',
    brokerSource: 'BROKER',
  });
  expect(detail).toHaveBeenCalledWith('brokers', 'broker');
  expect(detail).not.toHaveBeenCalledWith('organizations', 'broker');
});

it('rejects an inactive registered broker when saving hotel rates', async () => {
  const detail = vi.fn().mockImplementation(async (kind: string) => ({
    data: { status: kind === 'hotels' ? 'active' : 'inactive', attributes: {} },
  }));
  await expect(
    new MasterTravelDirectory({ detail } as never).hotelRateReference(
      'hotel',
      'broker',
    ),
  ).rejects.toBeInstanceOf(BadRequestException);
  expect(detail).not.toHaveBeenCalledWith('organizations', 'broker');
});

it('lists independent active registered brokers without requiring an organization role', async () => {
  const list = vi.fn().mockResolvedValue({
    data: [{ id: 'broker', name: 'Registered', attributes: {} }],
    meta: { total: 1 },
  });
  const directory = new MasterTravelDirectory({ list } as never);
  expect(await directory.hotelRateChoices('brokers', 'Registered', 2)).toEqual({
    data: [{ id: 'broker', name: 'Registered' }],
    meta: { total: 1 },
  });
  expect(list).toHaveBeenCalledWith(
    'brokers',
    expect.objectContaining({
      page: 2,
      search: 'Registered',
      status: 'active',
    }),
  );
  expect(list.mock.calls[0]![1]).not.toHaveProperty('organizationRole');
});

it('provides the registered English broker name to legacy hotel purchase choices without changing IDs or search', async () => {
  const list = vi.fn().mockResolvedValue({
    data: [
      {
        id: 'broker',
        name: 'کارگزار نمونه',
        attributes: { englishName: ' Sample Broker ' },
      },
    ],
    meta: { total: 1 },
  });
  const directory = new MasterTravelDirectory({ list } as never);
  expect(await directory.hotelRateChoices('brokers', 'نمونه', 1)).toEqual({
    data: [{ id: 'broker', name: 'Sample Broker' }],
    meta: { total: 1 },
  });
  expect(list).toHaveBeenCalledWith(
    'brokers',
    expect.objectContaining({ search: 'نمونه', status: 'active' }),
  );
});

it('transcribes legacy broker choices with missing or Persian English fields, without changing source records', async () => {
  const record = {
    id: 'broker',
    name: 'جی تی اس',
    attributes: { englishName: 'جی تی اس' },
  };
  const list = vi
    .fn()
    .mockResolvedValue({ data: [record], meta: { total: 1 } });
  expect(
    await new MasterTravelDirectory({ list } as never).hotelRateChoices(
      'brokers',
      '',
      1,
    ),
  ).toEqual({ data: [{ id: 'broker', name: 'GTS' }], meta: { total: 1 } });
  expect(record.name).toBe('جی تی اس');
  expect(record.attributes.englishName).toBe('جی تی اس');
});

it('validates an independent broker and never falls back for an inactive broker', async () => {
  const detail = vi.fn().mockResolvedValue({
    data: { id: 'broker', name: 'Registered', status: 'active' },
  });
  const directory = new MasterTravelDirectory({ detail } as never);
  expect(await directory.brokerReference('broker')).toEqual({
    id: 'broker',
    name: 'Registered',
    source: 'BROKER',
  });
  detail.mockResolvedValue({ data: { status: 'inactive' } });
  await expect(directory.brokerReference('broker')).rejects.toBeInstanceOf(
    BadRequestException,
  );
  expect(detail).toHaveBeenCalledTimes(2);
});

it('preserves legacy organization references only when no registered broker exists', async () => {
  const detail = vi
    .fn()
    .mockRejectedValueOnce(new NotFoundException())
    .mockResolvedValueOnce({
      data: {
        id: 'legacy',
        name: 'Legacy',
        status: 'active',
        attributes: { roleCodes: 'BROKER' },
      },
    });
  expect(
    await new MasterTravelDirectory({ detail } as never).brokerReference(
      'legacy',
    ),
  ).toEqual({ id: 'legacy', name: 'Legacy', source: 'ORGANIZATION' });
  expect(detail).toHaveBeenLastCalledWith('organizations', 'legacy');
});

it('does not hide broker lookup failures by trying a legacy reference', async () => {
  const detail = vi.fn().mockRejectedValue(new Error('Unavailable'));
  await expect(
    new MasterTravelDirectory({ detail } as never).brokerReference('broker'),
  ).rejects.toThrow('Unavailable');
  expect(detail).toHaveBeenCalledTimes(1);
});

it('projects English broker names without private contact data', async () => {
  const list = vi.fn().mockResolvedValue({
    data: [
      {
        id: 'broker',
        name: 'کارگزار نمونه',
        attributes: { englishName: ' Sample Broker ', primaryPhone: 'private' },
      },
    ],
    meta: { total: 1 },
  });
  const directory = new MasterTravelDirectory({ list } as never);
  expect(await directory.voucherBrokers('', 1)).toEqual({
    data: [
      { id: 'broker', name: 'کارگزار نمونه', englishName: 'Sample Broker' },
    ],
    meta: { total: 1 },
  });
});

it('creates an inline voucher leader under the selected broker and its city', async () => {
  const detail = vi.fn().mockImplementation(async (resource: string) => ({
    data:
      resource === 'brokers'
        ? { status: 'active', attributes: { cityId: 'city-1' } }
        : { status: 'active', name: 'Tehran' },
  }));
  const create = vi.fn().mockResolvedValue({ data: { id: 'leader-1' } });
  const directory = new MasterTravelDirectory({ detail, create } as never);
  const actor = { userId: 'synthetic-user' } as never;
  await directory.addVoucherLeader(
    'broker-1',
    undefined,
    'Synthetic Leader',
    '+989000000000',
    actor,
  );
  expect(create).toHaveBeenCalledWith(
    'leaders',
    expect.objectContaining({
      brokerId: 'broker-1',
      cityId: 'city-1',
      name: 'Synthetic Leader',
      primaryPhone: '+989000000000',
    }),
    actor,
  );
});

describe('explicit manifest template public boundary', () => {
  const record = {
    id: 'template',
    name: 'Stored template',
    status: 'active',
    attributes: {
      publicationStatus: 'ACTIVE',
      fileFormat: 'XLSX',
      fileReferenceId: 'file',
      airlineName: 'Synthetic Air',
      destinationCityName: 'Destination',
      versionNumber: 2,
      validFrom: '2026-10-01',
      validTo: '2026-10-31',
    },
  };

  it('uses airline/destination labels and paginates without returning draft files', async () => {
    const list = vi.fn().mockResolvedValue({
      data: [
        record,
        {
          ...record,
          id: 'draft',
          attributes: { ...record.attributes, publicationStatus: 'DRAFT' },
        },
      ],
      meta: { total: 2 },
    });
    const directory = new MasterTravelDirectory({ list } as never);
    expect(await directory.manifestTemplateChoices('Synthetic', 1)).toEqual({
      data: [{ id: 'template', name: 'Synthetic Air — Destination' }],
      hasMore: false,
    });
    expect(list).toHaveBeenCalledWith(
      'manifest-templates',
      expect.objectContaining({
        search: '',
        page: 1,
        status: 'active',
      }),
    );
  });

  it('searches destination labels across source pages and paginates eligible choices', async () => {
    const rows = Array.from({ length: 26 }, (_, i) => ({
      ...record,
      id: `template-${i}`,
    }));
    const list = vi.fn().mockImplementation(async (_resource, query) => ({
      data: query.page === 1 ? rows.slice(0, 20) : rows.slice(20),
      meta: { total: 26 },
    }));
    const directory = new MasterTravelDirectory({ list } as never);
    const first = await directory.manifestTemplateChoices('Destination', 1);
    expect(first.data).toHaveLength(25);
    expect(first.hasMore).toBe(true);
    const second = await directory.manifestTemplateChoices('Destination', 2);
    expect(second).toEqual({
      data: [{ id: 'template-25', name: 'Synthetic Air — Destination' }],
      hasMore: false,
    });
    expect(
      (await directory.manifestTemplateChoices('missing', 1)).data,
    ).toEqual([]);
  });

  it('checks inclusive validity dates and rejects expired/draft selections', async () => {
    const detail = vi.fn().mockResolvedValue({ data: record });
    const directory = new MasterTravelDirectory({ detail } as never);
    expect(
      await directory.manifestTemplateById('template', '2026-10-01'),
    ).toMatchObject({ id: 'template', fileReferenceId: 'file' });
    await expect(
      directory.manifestTemplateById('template', '2026-11-01'),
    ).rejects.toThrow('معتبر');
    detail.mockResolvedValue({
      data: {
        ...record,
        attributes: { ...record.attributes, publicationStatus: 'DRAFT' },
      },
    });
    await expect(
      directory.manifestTemplateById('template', '2026-10-01'),
    ).rejects.toThrow('فعال');
  });
});

describe('public travel reference boundary', () => {
  it('allows another airport in the same country and rejects a foreign airport or missing city', async () => {
    let countryId = 'one';
    const directory = new MasterTravelDirectory({
      detail: vi.fn(async () => ({
        data: { status: 'active', attributes: { countryId: 'one' } },
      })),
      list: vi.fn(async () => ({
        data: [
          {
            status: 'active',
            attributes: { iataCode: 'AAA', cityId: 'another', countryId },
          },
        ],
        meta: { total: 1 },
      })),
    } as unknown as MasterDataService);
    const input = {
      originId: 'origin',
      destinationId: '',
      hotelIds: [],
      details: { originAirportCode: 'AAA' },
    };
    await expect(
      directory.assertTourReferences(input),
    ).resolves.toBeUndefined();
    countryId = 'foreign';
    await expect(directory.assertTourReferences(input)).rejects.toThrow('کشور');
    await expect(
      directory.assertTourReferences({ ...input, originId: '' }),
    ).rejects.toThrow('ابتدا شهر');
  });
  it('skips unselected draft cities while still checking supplied insurance and cities', async () => {
    const detail = vi.fn(async () => ({
      data: { status: 'active', attributes: {} },
    }));
    const directory = new MasterTravelDirectory({
      detail,
    } as unknown as MasterDataService);
    await directory.assertTourReferences({
      originId: '',
      destinationId: '',
      hotelIds: [],
    });
    expect(detail).not.toHaveBeenCalled();
    await directory.assertTourReferences({
      originId: 'origin',
      destinationId: '',
      hotelIds: [],
      insuranceId: 'plan',
    });
    expect(detail.mock.calls).toEqual([
      ['cities', 'origin'],
      ['insurance-plans', 'plan'],
    ]);
    detail.mockResolvedValue({ data: { status: 'inactive', attributes: {} } });
    await expect(
      directory.assertTourReferences({
        originId: '',
        destinationId: '',
        hotelIds: [],
        insuranceId: 'plan',
      }),
    ).rejects.toThrow('بیمه');
  });
  const input = {
    originId: 'origin',
    destinationId: 'destination',
    hotelIds: ['hotel'],
    insuranceId: 'plan',
  };
  it('resolves through the public master service and rejects the wrong hotel city', async () => {
    const detail = vi.fn(async () => ({
      data: { status: 'active', attributes: { cityId: 'destination' } },
    }));
    const directory = new MasterTravelDirectory({
      detail,
    } as unknown as MasterDataService);
    await expect(
      directory.assertTourReferences(input),
    ).resolves.toBeUndefined();
    expect(detail.mock.calls).toHaveLength(4);
    detail.mockResolvedValue({
      data: { status: 'active', attributes: { cityId: 'other' } },
    });
    await expect(directory.assertTourReferences(input)).rejects.toThrow(
      'شهر مقصد',
    );
  });
  it('rejects inactive references rather than pretending they are available', async () => {
    const detail = vi.fn(async () => ({
      data: { status: 'inactive', attributes: {} },
    }));
    const directory = new MasterTravelDirectory({
      detail,
    } as unknown as MasterDataService);
    await expect(directory.assertTourReferences(input)).rejects.toThrow();
  });

  it('matches only an active XLSX manifest template for the airline and destination', async () => {
    const list = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'draft',
          name: 'Draft',
          attributes: {
            airlineName: 'IRAN AIRTOUR',
            destinationCityId: 'antalya',
            publicationStatus: 'DRAFT',
            fileFormat: 'XLSX',
            fileReferenceId: 'draft-file',
          },
        },
        {
          id: 'active',
          name: 'Sparta Antalya',
          attributes: {
            airlineName: 'ایران ایرتور',
            destinationCityId: 'antalya',
            publicationStatus: 'ACTIVE',
            fileFormat: 'XLSX',
            fileReferenceId: 'manifest-file',
            versionNumber: 3,
            validFrom: '2026-09-01',
            validTo: '2026-09-30',
          },
        },
      ],
      meta: { page: 1, pageSize: 100, total: 2 },
    });
    const directory = new MasterTravelDirectory({ list } as never);

    await expect(
      directory.manifestTemplate('ایران ایر تور', 'antalya', '2026-09-20'),
    ).resolves.toEqual({
      id: 'active',
      name: 'Sparta Antalya',
      versionNumber: 3,
      fileReferenceId: 'manifest-file',
    });
  });

  it('matches a Persian airline template through the flight-number airline code', async () => {
    const list = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'active-b9',
          name: 'Iran Airtour Antalya',
          attributes: {
            airlineName: 'ایران ایرتور',
            airlineCode: 'B9',
            destinationCityId: 'antalya',
            publicationStatus: 'ACTIVE',
            fileFormat: 'XLSX',
            fileReferenceId: 'manifest-file',
            versionNumber: 4,
            validFrom: '2026-09-01',
          },
        },
      ],
      meta: { page: 1, pageSize: 100, total: 1 },
    });
    const directory = new MasterTravelDirectory({ list } as never);

    await expect(
      directory.manifestTemplate(
        'IRAN AIRTOUR',
        'antalya',
        '2026-09-27',
        'B9-9103',
      ),
    ).resolves.toMatchObject({ id: 'active-b9', versionNumber: 4 });
  });
});

it('prefers the canonical room code over duplicate display names without changing either record', async () => {
  const createMany = vi.fn();
  const upsert = vi.fn();
  const catalog = [
    {
      id: 'legacy',
      code: 'ROOM_TYPE_OLD',
      name: 'STANDARD ROOM',
      englishName: null,
      isActive: true,
    },
    {
      id: 'canonical',
      code: 'STANDARD_ROOM',
      name: 'STANDARD ROOM',
      englishName: 'STANDARD ROOM',
      isActive: true,
    },
  ];
  const tx = {
    $queryRaw: vi.fn(),
    masterRoomType: { findMany: vi.fn().mockResolvedValue(catalog), upsert },
    masterHotelRoomType: { createMany },
  };
  const directory = new MasterTravelDirectory({} as never);
  expect(
    await directory.assignImportedRoomTypes(
      tx as never,
      [{ hotelId: 'hotel', name: 'STANDARD ROOM' }],
      'operator',
    ),
  ).toEqual([{ id: 'canonical' }]);
  expect(upsert).not.toHaveBeenCalled();
  expect(catalog).toHaveLength(2);
});

it('reuses active room types and links a newly imported type only once per name', async () => {
  const upsert = vi.fn().mockResolvedValue({
    id: 'new-room',
    name: 'Family Room',
    englishName: 'Family Room',
    code: 'NEW',
    isActive: true,
  });
  const createMany = vi.fn();
  const tx = {
    $queryRaw: vi.fn(),
    masterRoomType: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'standard',
          name: 'استاندارد',
          englishName: 'Standard Room',
          code: 'STD',
          isActive: true,
        },
      ]),
      upsert,
    },
    masterHotelRoomType: { createMany },
  };
  const directory = new MasterTravelDirectory({} as never);
  const assigned = await directory.assignImportedRoomTypes(
    tx as never,
    [
      { hotelId: 'hotel-a', name: 'STANDARD ROOM' },
      { hotelId: 'hotel-a', name: 'Family Room' },
      { hotelId: 'hotel-b', name: 'family  room' },
    ],
    'operator',
  );
  expect(assigned.map(({ id }) => id)).toEqual([
    'standard',
    'new-room',
    'new-room',
  ]);
  expect(upsert).toHaveBeenCalledTimes(1);
  expect(createMany).toHaveBeenCalledWith({
    data: [
      {
        hotelId: 'hotel-b',
        roomTypeId: 'new-room',
        assignedByUserId: 'operator',
      },
    ],
    skipDuplicates: true,
  });
});

it('validates a brokerless hotel without looking up or inventing a broker', async () => {
  const detail = vi
    .fn()
    .mockResolvedValue({
      data: { id: 'hotel', name: 'Hotel', status: 'active', attributes: {} },
    });
  const directory = new MasterTravelDirectory({ detail } as never);
  expect(await directory.hotelRateReference('hotel', null)).toMatchObject({
    hotelName: 'Hotel',
    brokerName: '',
  });
  expect(detail.mock.calls).toEqual([['hotels', 'hotel']]);
  detail.mockResolvedValue({
    data: { id: 'hotel', name: 'Hotel', status: 'inactive', attributes: {} },
  });
  await expect(
    directory.hotelRateReference('hotel', null),
  ).rejects.toBeInstanceOf(BadRequestException);
});
