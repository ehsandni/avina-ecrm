import { describe, it, expect, vi } from 'vitest';
import {
  DailySalesController,
  dailyRange,
  saleOutput,
} from './daily-sales.controller';

describe('daily releases', () => {
  it('uses the Tehran day and rejects rollover', () => {
    const range = dailyRange('2026-12-29');
    expect(range.gte.toISOString()).toBe('2026-12-28T20:30:00.000Z');
    expect(range.lt.toISOString()).toBe('2026-12-29T20:30:00.000Z');
    expect(() => dailyRange('2026-02-29')).toThrow();
  });
  it('merges Excel and editor publications for each departure, with branch scope', async () => {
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
    const findMany = vi
      .fn()
      .mockResolvedValue([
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
    const req = { actor: { branchIds: ['allowed'] } } as never;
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
