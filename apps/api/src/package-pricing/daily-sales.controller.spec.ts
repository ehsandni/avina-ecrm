import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dailyPackageHistoryStart } from '@nora/contracts';
import { DailyOutputCache, outputType } from './daily-output-cache';
import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  DailySalesController,
  dailyRange,
  fillDailyHotelStars,
  saleOutput,
} from './daily-sales.controller';

describe('daily releases', () => {
  it('fills only missing hotel stars in each pair by hotel id', async () => {
    const groups = [
      {
        hotels: [
          { hotelId: 'kl', stars: '' },
          { hotelId: 'sg', stars: '5*' },
        ],
      },
      { hotels: [{ hotelId: 'kl' }, { hotelId: 'missing' }] },
    ];
    const hotelStarRatings = vi.fn(
      async () =>
        new Map([
          ['kl', 3],
          ['sg', 4],
        ]),
    );
    await fillDailyHotelStars(groups, { hotelStarRatings });
    expect(hotelStarRatings).toHaveBeenCalledWith(['kl', 'missing']);
    expect(groups[0]!.hotels).toMatchObject([{ stars: '3*' }, { stars: '5*' }]);
    expect(groups[1]!.hotels).toEqual([
      { hotelId: 'kl', stars: '3*' },
      { hotelId: 'missing' },
    ]);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  it('keeps one calendar month and isolates cached files by account, version and format', async () => {
    expect(dailyPackageHistoryStart('2027-03-31')).toBe('2027-02-28');
    const root = await mkdtemp(join(tmpdir(), 'daily-sales-'));
    try {
      const cache = new DailyOutputCache(root);
      const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
      expect(outputType('niyayesh', png)).toBe('image/png');
      expect(() => outputType('excel', png)).toThrow();
      expect(outputType('jahan', Buffer.from([80, 75, 3, 4]))).toBe(
        'application/zip',
      );
      const key = cache.key('u', 'v', 'jahan', '2027-01-01');
      const old = cache.key('u', 'old', 'jahan', '2026-12-31');
      const future = cache.key('u', 'next', 'excel', '2027-04-03');
      for (const file of [key, old, future]) await cache.save(file, png);
      const restarted = new DailyOutputCache(root);
      await restarted.clean('2027-02-01');
      expect(await restarted.read(key)).toEqual(png);
      expect(await restarted.read(old)).toBeNull();
      expect(await restarted.read(future)).toEqual(png);
      for (const [u, id, kind] of [
        ['other', 'v', 'jahan'],
        ['u', 'next', 'jahan'],
        ['u', 'v', 'excel'],
      ] as const)
        expect(
          await restarted.read(cache.key(u, id, kind, '2027-01-01')),
        ).toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('uses the Tehran day and rejects rollover', () => {
    const range = dailyRange('2026-12-29');
    expect(range.gte.toISOString()).toBe('2026-12-28T20:30:00.000Z');
    expect(range.lt.toISOString()).toBe('2026-12-29T20:30:00.000Z');
    expect(() => dailyRange('2026-02-29')).toThrow();
  });
  it('merges Excel and editor publications for each departure, with branch scope', async () => {
    vi.useFakeTimers().setSystemTime(new Date('2027-01-01T02:00:00Z'));
    const tour = {
      id: 'a',
      version: 2,
      package: { name: 'A', definition: { destinationId: 'city' } },
      startsOn: new Date('2027-01-03'),
      endsOn: new Date('2027-01-10'),
      pricingDrafts: [
        {
          batchId: 'b',
          publications: [
            {
              id: 'old',
              tourVersion: 2,
              publishedAt: new Date('2026-12-29T02:00:00Z'),
            },
          ],
        },
      ],
      excelPriceVersions: [
        {
          id: 'excel',
          tourVersion: 2,
          publishedAt: new Date('2026-12-29T03:00:00Z'),
        },
      ],
    };
    const findMany = vi.fn().mockResolvedValue([
      { ...tour, version: 3 },
      {
        ...tour,
        id: 'b',
        package: {
          name: 'تور آنتالیا',
          definition: { destinationId: 'other' },
        },
        excelPriceVersions: [],
      },
      tour,
    ]);
    const root = await mkdtemp(join(tmpdir(), 'daily-download-'));
    vi.stubEnv('DOCUMENTS_STORAGE_ROOT', root);
    const controller = new DailySalesController(
      {
        client: {
          tourDeparture: { findMany },
          floatingTourSaleCatalog: { findMany: async () => [] },
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {
        hotelRatePeriodCityNames: async ([id]: string[]) => [
          { id, name: id === 'city' ? 'آنتالیا' : 'استانبول' },
        ],
      } as never,
    );
    vi.unstubAllEnvs();
    const req = { actor: { userId: 'agent', branchIds: ['allowed'] } } as never;
    const result = await controller.list(req, '2026-12-29');
    expect(result).toMatchObject({
      data: [{ antalyaBanner: true }, { antalyaBanner: false }],
    });
    expect(findMany.mock.calls[0]?.[0].where.branchId).toEqual({
      in: ['allowed'],
    });
    expect(result).toMatchObject({
      data: [{ id: 'excel', nights: 7 }, { id: 'old' }],
    });
    expect(
      findMany.mock.calls[0]?.[0].select.pricingDrafts.select.publications.where
        .publishedAt,
    ).toEqual(dailyRange('2026-12-29'));
    const live = await controller.list(req, '2027-01-01');
    expect(live).toMatchObject({ data: [{ id: 'excel' }, { id: 'old' }] });
    expect(findMany.mock.calls[1]?.[0].where.startsOn.gte).toEqual(
      new Date('2027-01-01'),
    );
    try {
      const status = vi.fn();
      await controller.download(req, '2027-01-01', 'excel', 'excel', {
        status,
      } as never);
      expect(status).toHaveBeenCalledWith(204);
      const buffer = Buffer.from([80, 75, 3, 4, 42]);
      await controller.store(req, '2027-01-01', 'excel', 'excel', { buffer });
      const hit = await controller.download(
        req,
        '2026-12-29',
        'excel',
        'excel',
        { status } as never,
      );
      expect(hit?.getHeaders().length).toBe(buffer.length);
      expect(hit?.getHeaders().type).toContain('spreadsheetml');
      findMany.mockResolvedValueOnce([]);
      await expect(
        controller.download(req, '2027-01-01', 'excel', 'excel', {
          status,
        } as never),
      ).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
    await expect(controller.list(req, '2026-11-30')).rejects.toThrow();
    await expect(controller.list(req, '2027-01-02')).rejects.toThrow();
    await expect(
      controller.download(req, '2027-01-01', 'foreign', 'excel', {} as never),
    ).rejects.toThrow();
    await expect(
      controller.list(req, '2026-12-29', 'foreign'),
    ).rejects.toThrow();
  });
  it('removes private sort keys from generated sales data', () => {
    const output = saleOutput({
      groups: [
        {
          hotels: [{ hotel: 'A' }],
          prices: {},
          purchaseDoubleParts: [],
          bannerHotelKey: 'private',
        },
      ],
    } as never);
    expect(output.groups[0]).toEqual({ hotels: [{ hotel: 'A' }], prices: {} });
  });
});

it('lists one file per common publication and invalidates it when one departure leaves', async () => {
  vi.useFakeTimers().setSystemTime(new Date('2027-01-01T07:00Z'));
  try {
    const tours = ['a', 'b', 'c'].map((id, i) => ({
      id,
      priceGroupId: 'a' as string | null,
      packageId: 'p',
      branchId: 'branch',
      version: 1,
      startsOn: new Date('2027-01-0' + (i + 2)),
      endsOn: new Date('2027-01-0' + (i + 5)),
      package: { name: 'Antalya', definition: {} },
      excelPriceVersions: [],
      pricingDrafts: [
        {
          batchId: 'batch-' + id,
          publications: [
            {
              id: 'pub-' + id,
              tourVersion: 1,
              publishedAt: new Date('2026-12-31T10:00:00Z'),
            },
          ],
        },
      ],
    }));
    let amount = '500.00';
    const controller = new DailySalesController(
      {
        client: {
          tourDeparture: { findMany: async () => tours },
          packagePricingTourPublishedVersion: {
            findMany: async () =>
              tours.map((t) => ({
                id: 'pub-' + t.id,
                roomPrices: [
                  {
                    hotelRate: { hotelId: 'hotel' },
                    hotelSale: t.id === 'b' ? amount : '500',
                  },
                ],
              })),
          },
          floatingTourSaleCatalog: { findMany: async () => [] },
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {
        hotelRatePeriodCityNames: async ([id]: string[]) => [
          { name: id === 'kl' ? 'Kuala Lumpur' : 'Penang' },
        ],
      } as never,
    );
    const list = async () => {
      const result = await controller.list(
        { actor: { branchIds: ['branch'] } } as never,
        '2027-01-01',
      );
      if (!('data' in result)) throw Error();
      return result.data;
    };
    tours[0]!.package.name = 'Kuala Lumpur';
    const original = await list();
    expect(original[0]?.antalyaBanner).toBe(true);
    Object.assign(tours[0]!.package.definition, {
      details: { isCombined: true },
    });
    expect((await list())[0]?.antalyaBanner).toBe(false);
    for (const city of ['Singapore', 'Penang', 'Langkawi']) {
      tours[0]!.package.name = 'Kuala Lumpur + ' + city;
      expect((await list())[0]?.antalyaBanner).toBe(true);
    }
    tours[0]!.package.name = 'Malaysia';
    Object.assign(tours[0]!.package.definition, {
      details: {
        isCombined: true,
        destinations: [{ cityId: 'kl' }, { cityId: 'pen' }],
      },
    });
    expect((await list())[0]?.antalyaBanner).toBe(true);
    Object.assign(tours[0]!.package.definition, {
      details: {
        isCombined: true,
        destinations: [{ cityId: 'kl' }, { cityId: 'pen' }, { cityId: 'sin' }],
      },
    });
    expect((await list())[0]?.antalyaBanner).toBe(false);
    tours[0]!.package.name = 'Kuala Lumpur';
    Object.assign(tours[0]!.package.definition, {
      details: { isCombined: false },
    });
    expect(original).toMatchObject([
      { departureDates: ['2027-01-02', '2027-01-03', '2027-01-04'] },
    ]);
    amount = '600';
    const edited = await list();
    expect(edited).toHaveLength(2);
    expect(edited.find((r) => r.departureDates)?.departureDates).toEqual([
      '2027-01-02',
      '2027-01-04',
    ]);
    expect(edited.map((r) => r.id)).not.toContain(original[0]!.id);
    expect(edited.find((r) => r.id === 'pub-b')?.startsOn).toBe('2027-01-03');
    amount = '500';
    expect(await list()).toHaveLength(1);
    tours[1]!.priceGroupId = null;
    expect(await list()).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});
