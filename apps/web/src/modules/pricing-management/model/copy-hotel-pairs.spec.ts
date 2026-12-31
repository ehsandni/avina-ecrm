import { expect, it } from 'vitest';
import {
  hotelStayPriceKinds,
  type IndependentStayOption,
  type HotelPairSourceV1,
  type PackageTourHotelPurchaseBatchV1,
  quoteCombinedHotels,
  type PackageTourCostGridV1,
} from '@nora/contracts';
import { copyHotelPairs } from './copy-hotel-pairs';
import { pairSales, updatePairSales } from './stay-sales';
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

it.each([0, 1])(
  'drops a missing category on side %i even with saved overrides and a previously selected pair',
  (side) => {
    const { kl, sg, batch, source } = setup();
    const original = copyHotelPairs(batch, source, new Set(), new Set());
    const options = batch.registeredHotelRates!.independent!;
    const missing: IndependentStayOption = options[side]![0]!;
    const child = hotelStayPriceKinds.indexOf('CHD WB');
    const key = kl.key + sg.key;
    delete missing.prices['CHD WB'];
    const stale = { [missing.key + child]: '210' };
    expect(pairSales(...options, key, stale).map((r) => r.kind)).toEqual([
      'DBL',
      'SNG',
    ]);
    const saved = updatePairSales(
      options,
      original.definitions,
      stale,
      new Set(),
    );
    expect(saved.map((d) => d.id)).not.toContain(key + child);
    expect(saved[0]?.staySales).toBeUndefined();
    expect(
      copyHotelPairs(batch, source, new Set(), new Set()).definitions.map(
        (d) => d.id,
      ),
    ).not.toContain(key + child);
  },
);
it.each(hotelStayPriceKinds)('requires both rooms to supply %s', (kind) => {
  const { kl, sg } = setup();
  const prices = Object.fromEntries(hotelStayPriceKinds.map((k) => [k, '100']));
  const left = { ...kl, prices: { ...prices, [kind]: ' ' } };
  expect(
    pairSales([left], [{ ...sg, prices }], kl.key + sg.key, {}).map(
      (r) => r.kind,
    ),
  ).not.toContain(kind);
});
