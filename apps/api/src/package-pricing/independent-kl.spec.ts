import { it, expect } from 'vitest';
import {
  packageHotelStay,
  independentPairRates,
  registeredCombinedHotelDefinitions,
  quoteCombinedHotels,
} from '@nora/contracts';
import { PackagePricingService } from './package-pricing.service';
it('pairs four KL nights after overnight arrival with three Singapore nights using current room tariffs', async () => {
  const tour = {
    id: 'tour',
    branchId: 'branch',
    startsOn: '2027-01-02',
    endsOn: '2027-01-10',
    outbound: {
      destinationId: 'kl',
      departureAt: '2027-01-02T17:00:00Z',
      arrivalAt: '2027-01-03T05:30:00Z',
    },
    package: {
      destinationId: 'kl',
      hotelIds: [],
      details: {
        isCombined: true,
        destinations: [{ cityId: 'kl' }, { cityId: 'sg' }],
      },
    },
  };
  const svc = new PackagePricingService(
    {} as never,
    {} as never,
    {} as never,
    { pricingDeparture: async () => tour } as never,
    {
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
          flexibleNights: cityId === 'kl' ? 4 : 3,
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
                      amount: cityId === 'kl' ? '132' : '425',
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
        { id: 'kl', name: 'کوالالامپور' },
        { id: 'sg', name: 'سنگاپور' },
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
    ['2027-01-03', '2027-01-07'],
    ['2027-01-07', '2027-01-10'],
  ]);
  expect(result.definition.rooms.map((r) => r.rateId)).toEqual(['kl', 'sg']);
  expect(
    quoteCombinedHotels(grid, [result.definition])[0]?.purchase[0]?.amount,
  ).toBe('1114.00');
  tour.outbound.arrivalAt = tour.outbound.departureAt;
  expect(
    (await svc.tourCostGrid('tour', { branchIds: ['branch'] } as never))
      .purchaseBatches,
  ).toEqual([]);
});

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
