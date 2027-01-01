import { describe, expect, it } from 'vitest';
import type {
  PackageTourCostGridV1 as Grid,
  PackageTourDraftSaveV1 as Draft,
} from '@nora/contracts';
import {
  checkPriceGroup,
  commonPriceGrids,
  pairedDraft,
} from './multi-period-pricing';

function makeGrid(
  id: string,
  startsOn: string,
  amount: string,
  combined = false,
): Grid {
  const endsOn = new Date(Date.parse(startsOn) + 7 * 86400000)
    .toISOString()
    .slice(0, 10);
  const line = {
    startsOn,
    endsOnExclusive: endsOn,
    amount,
    amountBasis: 'PERSON_STAY',
    childAges: [],
    adults: 2,
    currencyCode: 'USD',
    board: 'BB',
  };
  const hotel = {
    id: 'hotel-' + id,
    hotelId: 'hotel',
    brokerId: 'broker',
    roomRates: [{ roomTypeId: 'double', occupancyRates: [line] }],
  };
  const split = new Date(Date.parse(startsOn) + 4 * 86400000)
    .toISOString()
    .slice(0, 10);
  const stays = [
    {
      cityId: 'one',
      hotelId: 'h1',
      roomTypeId: 'room',
      checkIn: startsOn,
      checkOut: split,
    },
    {
      cityId: 'two',
      hotelId: 'h2',
      roomTypeId: 'room',
      checkIn: split,
      checkOut: endsOn,
    },
  ];
  const rate = {
    id: 'db',
    kind: 'DBL',
    hotelGroupId: 'pair',
    stays,
    currencyCode: 'USD',
    total: amount,
  };
  return {
    tour: {
      id,
      startsOn,
      endsOn,
      packageId: 'pack',
      branchId: 'branch',
      package: { details: { isCombined: combined } },
      outbound: { destinationId: 'one', serviceNumber: 'out-' + id },
      returning: { serviceNumber: 'ret-' + id },
      outboundOfferId: id,
      returnOfferId: 'ret-' + id,
      remainingCapacity: 4,
    },
    nights: 7,
    purchaseBatches: [
      {
        id: 'source-' + id,
        branchId: 'branch',
        currencyCode: 'USD',
        rows: combined ? [] : [hotel],
        ...(combined
          ? {
              registeredHotelRates: {
                version: 2,
                rates: [
                  rate,
                  { ...rate, id: 'child', kind: 'CHD', total: '100' },
                ],
              },
            }
          : {}),
      },
    ],
  } as unknown as Grid;
}
describe('multi-period hotel selection', () => {
  it('compares whole-stay prices and translates selections onto each real source', () => {
    const first = makeGrid('a', '2027-01-28', '211.00');
    const second = makeGrid('b', '2027-02-25', '211');
    const rows = first.purchaseBatches[0]!.rows;
    Object.assign(first.purchaseBatches[0]!, {
      rows: [...rows, { ...rows[0]!, hotelId: 'missing' }],
    });
    const [left, right] = commonPriceGrids([first, second]);
    expect(left!.purchaseBatches[0]!.rows).toHaveLength(1);
    expect(right!.tour.pricePeriods?.map((row) => row.returnOfferId)).toEqual([
      'ret-a',
      'ret-b',
    ]);
    const input = {
      batchId: 'source-a',
      selectedHotelRateIds: ['hotel-a'],
      selectedRoomKeys: ['["hotel-a","double"]'],
      adjustments: [{ hotelRateId: 'hotel-a' }],
      roomSaleOverrides: [{ hotelRateId: 'hotel-a', amount: '215' }],
      adultFlightSale: '390',
    } as unknown as Draft;
    expect(pairedDraft(input, left!, right!)).toMatchObject({
      batchId: 'source-b',
      tourDepartureId: 'b',
      adultFlightSale: '390',
      selectedRoomKeys: ['["hotel-b","double"]'],
      selectedHotelRateIds: ['hotel-b'],
      adjustments: [{ hotelRateId: 'hotel-b' }],
      roomSaleOverrides: [{ hotelRateId: 'hotel-b', amount: '215' }],
    });
  });
  it('retains all legs of a registered three-city itinerary in each period', () => {
    const grids = [
      makeGrid('a', '2027-02-01', '211', true),
      makeGrid('b', '2027-02-08', '211', true),
    ];
    for (const grid of grids) {
      for (const rate of grid.purchaseBatches[0]!.registeredHotelRates!.rates) {
        const middle = rate.stays[1]!;
        const split = new Date(Date.parse(middle.checkIn) + 86400000)
          .toISOString()
          .slice(0, 10);
        rate.stays = [
          rate.stays[0]!,
          { ...middle, checkOut: split },
          { ...middle, cityId: 'three', hotelId: 'h3', checkIn: split },
        ];
      }
    }
    expect(
      commonPriceGrids(grids).map(
        (g) =>
          g.purchaseBatches[0]!.registeredHotelRates!.rates[0]!.stays.length,
      ),
    ).toEqual([3, 3]);
  });
  it('maps combined references and requires the same child price in every period', () => {
    const first = makeGrid('a', '2027-01-28', '211', true);
    const second = makeGrid('b', '2027-02-25', '211', true);
    const [left, right] = commonPriceGrids([first, second]);
    const input = {
      batchId: 'source-a',
      adjustments: [],
      hotelCombinations: [
        { registeredRate: { packId: 'source-a', rateId: 'db' } },
      ],
    } as unknown as Draft;
    expect(
      pairedDraft(input, left!, right!).hotelCombinations?.[0]?.registeredRate,
    ).toEqual({ packId: 'source-b', rateId: 'db', version: 2 });
    second.purchaseBatches[0]!.registeredHotelRates!.rates[1]!.total = '101';
    expect(() => commonPriceGrids([first, second])).toThrow();
  });
  it('rejects gaps, nightly rates, missing dates, mismatched prices, branches and durations', () => {
    const first = makeGrid('a', '2027-01-28', '211');
    const second = makeGrid('b', '2027-02-25', '211');
    for (const bad of [
      { ...second, nights: 6 },
      { ...second, purchaseBatches: [] },
      { ...second, tour: { ...second.tour, branchId: 'another' } },
      makeGrid('b', '2027-02-25', '212'),
    ]) {
      expect(() => commonPriceGrids([first, bad])).toThrow();
    }
    const line =
      second.purchaseBatches[0]!.rows[0]!.roomRates[0]!.occupancyRates![0]!;
    Object.assign(line, { amountBasis: 'PERSON_NIGHT' });
    expect(() => commonPriceGrids([first, second])).toThrow();
    Object.assign(line, { amountBasis: 'PERSON_STAY', startsOn: '2027-02-26' });
    expect(() => commonPriceGrids([first, second])).toThrow();
  });
});

it('moves the group anchor when the first of three dates leaves and refuses stale members', async () => {
  const writes: unknown[] = [];
  const tx = {
    tourDeparture: {
      findMany: async () => ['a', 'b', 'c'].map((id) => ({ id })),
      updateMany: async (args: { where: { id: { in: string[] } } }) => {
        writes.push(args);
        return { count: args.where.id.in.length };
      },
    },
  };
  const tour = {
    id: 'a',
    priceGroupId: 'a',
    branchId: 'branch',
    packageId: 'pkg',
  };
  await expect(
    checkPriceGroup(tx as never, tour as never, ['b'], ['a']),
  ).rejects.toThrow();
  expect(writes).toHaveLength(0);
  await checkPriceGroup(tx as never, tour as never, ['b', 'c'], ['a']);
  expect(writes).toMatchObject([
    { where: { id: { in: ['a'] } }, data: { priceGroupId: null } },
    { where: { id: { in: ['b', 'c'] } }, data: { priceGroupId: 'b' } },
  ]);
  writes.length = 0;
  await checkPriceGroup(tx as never, tour as never, ['b', 'c'], ['a', 'c']);
  expect(writes).toMatchObject([
    { where: { id: { in: ['a', 'c'] } }, data: { priceGroupId: null } },
    { where: { id: { in: ['b'] } }, data: { priceGroupId: null } },
  ]);
  await expect(
    checkPriceGroup(tx as never, tour as never, ['b', 'c'], ['other']),
  ).rejects.toThrow();
});
