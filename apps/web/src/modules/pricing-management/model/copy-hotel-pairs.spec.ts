import { expect, it } from 'vitest';
import {
  type HotelPairSourceV1,
  type PackageTourHotelPurchaseBatchV1,
  quoteCombinedHotels,
  type PackageTourCostGridV1,
} from '@nora/contracts';
import { copyHotelPairs } from './copy-hotel-pairs';
import { updatePairSales } from './stay-sales';
function setup() {
  const room = (
    key: string,
    city: string,
    checkIn: string,
    checkOut: string,
  ) => ({
    cityId: city,
    hotelId: city,
    hotelName: city,
    roomTypeId: 'std',
    roomTypeName: 'Standard',
    rowId: city,
    currencyCode: 'USD',
    key: key.repeat(20),
    checkIn,
    checkOut,
    prices: { DBL: '100', SNG: '160', 'CHD WB': '0' },
  });
  const kl = room('a', 'kl', '2027-01-03', '2027-01-07'),
    sg = room('b', 'sg', '2027-01-07', '2027-01-10');
  const batch = {
    id: 'target',
    registeredHotelRates: { version: 2, rates: [], independent: [[kl], [sg]] },
  } as unknown as PackageTourHotelPurchaseBatchV1;
  const source: HotelPairSourceV1 = {
    id: 'old',
    tourDepartureId: 'old',
    name: 'test',
    startsOn: '2026-01-01',
    endsOn: '2026-01-08',
    publicationVersion: null,
    pairs: [{ rooms: [kl, sg], kinds: ['DBL', 'CHD WB', 'CHD NB'] }],
  };
  return { kl, sg, batch, source };
}
it('maps saved room ids to current dates and rates, keeping zero valid and omitting missing kinds', () => {
  const { batch, source, kl, sg } = setup();
  const copy = copyHotelPairs(batch, source, new Set(), new Set());
  expect(copy.keys).toEqual([kl.key + sg.key]);
  expect(copy.partial).toBe(1);
  expect(copy.addedRates).toBe(3);
  expect(copy.definitions.map((d) => d.registeredRate?.packId)).toEqual([
    'target',
    'target',
  ]);
  const changes = { [kl.key + '0']: '140' };
  const quotes = quoteCombinedHotels(
    {
      tour: { package: { details: { isCombined: true } } },
      purchaseBatches: [batch],
    } as unknown as PackageTourCostGridV1,
    updatePairSales(
      batch.registeredHotelRates!.independent!,
      copy.definitions,
      changes,
      new Set(Object.keys(changes)),
    ),
  );
  expect(quotes.map((q) => q.personSale?.[0]?.amount)).toEqual([
    '240.00',
    '0.00',
  ]);
  expect(quotes[0]?.stays[0]?.checkIn).toBe(kl.checkIn);
});
it('does not duplicate existing pairs or guess when room sources are ambiguous or missing', () => {
  const { batch, source, kl, sg } = setup();
  const key = kl.key + sg.key;
  expect(
    copyHotelPairs(batch, source, new Set([key]), new Set([key])).definitions,
  ).toEqual([]);
  const rooms = batch.registeredHotelRates!.independent![0];
  rooms.push({ ...kl, key: 'c'.repeat(20) });
  expect(copyHotelPairs(batch, source, new Set(), new Set()).unmatched).toBe(1);
  rooms.length = 0;
  expect(copyHotelPairs(batch, source, new Set(), new Set()).keys).toEqual([]);
});
