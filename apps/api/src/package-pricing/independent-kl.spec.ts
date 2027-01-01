import { it, expect } from 'vitest';
import {
  packageHotelStay,
  independentPairRates,
  registeredCombinedHotelDefinitions,
  quoteCombinedHotels,
} from '@nora/contracts';
import { pairedDraft } from './multi-period-pricing';
import { PackagePricingService } from './package-pricing.service';
it.each(['سنگاپور', 'پنانگ', 'لنکاوی', 'کوش‌آداسی'])(
  'creates and quotes shared periods using independent rates for %s',
  async (destination) => {
    const sameDay = destination === 'کوش‌آداسی';
    const firstNights = sameDay ? 2 : 4;
    const tour = {
      id: 'tour',
      branchId: 'branch',
      startsOn: sameDay ? '2027-01-03' : '2027-01-02',
      endsOn: '2027-01-10',
      outbound: {
        destinationId: 'kl',
        departureAt: sameDay ? '2027-01-03T01:00:00Z' : '2027-01-02T17:00:00Z',
        arrivalAt: '2027-01-03T05:30:00Z',
      },
      package: {
        destinationId: 'kl',
        hotelIds: [],
        details: {
          isCombined: true,
          destinations: sameDay
            ? [
                { cityId: 'kl', nights: 2 },
                { cityId: 'sg', nights: 5 },
              ]
            : [{ cityId: 'kl' }, { cityId: 'sg' }],
        },
      },
    };
    const shift = (date: string) =>
      new Date(Date.parse(date) + 7 * 86400000).toISOString();
    const later = {
      ...tour,
      id: 'later',
      startsOn: shift(tour.startsOn).slice(0, 10),
      endsOn: shift(tour.endsOn).slice(0, 10),
      outbound: {
        ...tour.outbound,
        arrivalAt: shift(tour.outbound.arrivalAt),
        departureAt: shift(tour.outbound.departureAt),
      },
    };
    const group = [tour, later].map((t) => ({
      ...t,
      priceGroupId: 'tour',
      returning: { serviceNumber: '9775' },
    }));
    let grouped = false;
    let laterPrice = '425.00';
    const svc = new PackagePricingService(
      {} as never,
      {} as never,
      {} as never,
      {
        pricingDeparture: async () => (grouped ? group[0] : tour),
        pricingGroup: async () => group,
        createDeparture: async (
          _input: unknown,
          _actor: unknown,
          _branch: unknown,
          _key: unknown,
          check: (rows: typeof group) => Promise<void>,
        ) => {
          await check(group);
          return { data: group[0] };
        },
      } as never,
      {
        combinedStaySplits: async (
          _branch: string,
          _first: string,
          _second: string,
          start: string,
          end: string,
        ) =>
          Date.parse(end) - Date.parse(start) === 7 * 86400000
            ? [
                new Date(Date.parse(start) + 4 * 86400000)
                  .toISOString()
                  .slice(0, 10),
              ]
            : [],
        forTour: async (
          branchId: string,
          _ids: string[],
          startsOn: string,
          endsOnExclusive: string,
          _tour: unknown,
          cityId: string,
        ) => [
          {
            id: cityId,
            branchId,
            cityId,
            currencyCode: 'USD',
            flexibleNights: cityId === 'kl' ? firstNights : 7 - firstNights,
            rows: [
              {
                id: cityId,
                hotelId: cityId,
                hotelName: cityId,
                roomRates: [
                  {
                    roomTypeId: '5ba5d6d3-c73f-4926-b72c-ded44c16dd39',
                    roomTypeName: 'Superior',
                    occupancyRates: [
                      {
                        composition: 'DBL',
                        amountBasis: 'PERSON_STAY',
                        exactStay: true,
                        startsOn,
                        endsOnExclusive,
                        currencyCode: 'USD',
                        amount:
                          cityId === 'kl'
                            ? '132'
                            : startsOn < '2027-01-10'
                              ? '425'
                              : laterPrice,
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      } as never,
      { paidCostsForOffers: async () => [] } as never,
      {
        hotelRatePeriodCityNames: async () => [
          {
            id: 'kl',
            name: destination === 'کوش‌آداسی' ? 'استانبول' : 'کوالالامپور',
          },
          { id: 'sg', name: destination },
        ],
      } as never,
    );
    const grid = await svc.tourCostGrid('tour', {
      branchIds: ['branch'],
    } as never);
    const batch = grid.purchaseBatches[0]!;
    const [a, b] = batch.registeredHotelRates!.independent!;
    const rates = independentPairRates(a[0]!, b[0]!);
    expect(rates[0]!.total).toBe('557.00');
    expect(
      independentPairRates(a[0]!, { ...b[0]!, currencyCode: 'EUR' }),
    ).toEqual([]);
    const input = registeredCombinedHotelDefinitions({
      ...batch,
      registeredHotelRates: { version: 1, rates },
    });
    const result = quoteCombinedHotels(grid, input)[0]!;
    expect(result.stays.map((s) => [s.checkIn, s.checkOut])).toEqual([
      ['2027-01-03', sameDay ? '2027-01-05' : '2027-01-07'],
      [sameDay ? '2027-01-05' : '2027-01-07', '2027-01-10'],
    ]);
    expect(result.definition.rooms.map((r) => r.rateId)).toEqual(['kl', 'sg']);
    expect(
      quoteCombinedHotels(grid, [result.definition])[0]?.purchase[0]?.amount,
    ).toBe('1114.00');
    const actor = { branchIds: ['branch'] } as never;
    await expect(svc.createPeriods(group, actor)).resolves.toMatchObject({
      data: { id: 'tour' },
    });
    grouped = true;
    const peers: (typeof grid)[] = [];
    const primary = await svc.tourCostGrid('tour', actor, peers);
    expect(primary.tour.pricePeriods).toHaveLength(2);
    const saleKey = a[0]!.key + '0';
    const mapped = pairedDraft(
      {
        batchId: batch.id,
        adjustments: [],
        hotelCombinations: [{ ...input[0]!, staySales: { [saleKey]: '200' } }],
      } as unknown as Parameters<typeof pairedDraft>[0],
      primary,
      peers[0]!,
    );
    const sibling = mapped.hotelCombinations![0]!;
    expect(sibling.id).not.toBe(input[0]!.id);
    const siblingKey =
      peers[0]!.purchaseBatches[0]!.registeredHotelRates!.independent![0][0]!
        .key;
    expect(sibling.staySales).toEqual({ [siblingKey + '0']: '200' });
    expect(
      quoteCombinedHotels(peers[0]!, [sibling])[0]!.stays.map(
        (stay) => stay.checkIn,
      ),
    ).toEqual(['2027-01-10', sameDay ? '2027-01-12' : '2027-01-14']);
    laterPrice = '426';
    await expect(svc.createPeriods(group, actor)).rejects.toThrow();
    grouped = false;
    tour.outbound.arrivalAt = '2027-01-02T17:00:00Z';
    expect(
      (await svc.tourCostGrid('tour', { branchIds: ['branch'] } as never))
        .purchaseBatches,
    ).toEqual([]);
  },
);

it.each([
  ['2027-01-09', '2027-01-10', '2027-01-17'],
  ['2027-01-30', '2027-01-31', '2027-02-07'],
  ['2027-01-10', '2027-01-10', '2027-01-17'],
])(
  'prices seven hotel nights from arrival for departure %s',
  async (startsOn, checkIn, endsOn) => {
    const tour = {
      id: 'trip',
      branchId: 'branch',
      startsOn,
      endsOn,
      outbound: { arrivalAt: checkIn + 'T01:00:00+03:30' },
      package: { hotelIds: [], destinationId: 'any-city' },
    };
    const svc = new PackagePricingService(
      {} as never,
      {} as never,
      {} as never,
      { pricingDeparture: async () => tour } as never,
      {
        forTour: async (
          _branch: string,
          _ids: string[],
          start: string,
          end: string,
        ) =>
          start === checkIn && end === endsOn
            ? [{ id: 'seven', flexibleNights: 7, rows: [] }]
            : [],
      } as never,
      { paidCostsForOffers: async () => [] } as never,
    );
    const grid = await svc.tourCostGrid('trip', {
      branchIds: ['branch'],
    } as never);
    expect(grid.tour.startsOn).toBe(startsOn);
    expect(grid.nights).toBe(7);
    expect(packageHotelStay(grid, 'seven')).toEqual({
      checkIn,
      checkOut: endsOn,
    });
    expect(grid.purchaseBatches[0]?.id).toBe('seven');
  },
);
