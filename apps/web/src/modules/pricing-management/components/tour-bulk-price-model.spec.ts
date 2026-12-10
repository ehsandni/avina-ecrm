import { expect, it } from 'vitest';
import {
  packageRoomCode,
  type FloatingTourSaleRow,
  type PackageTourCostGridV1,
  type PackageTourDraftV1,
  type PackageTourHotelPurchaseBatchV1,
  type PackageTourPublicationV1,
} from '@nora/contracts';
import {
  adjustHotelPackageDraft,
  charterSalePriceEdits,
  departuresInPriceRange,
  type DeparturePriceAdjustment,
} from './tour-bulk-price-model';

const increase: DeparturePriceAdjustment = {
  direction: 'increase',
  mode: 'AMOUNT',
  amount: '15',
  currency: 'EUR',
};
const double = packageRoomCode({
  roomTypeId: 'room',
  adults: 2,
  childAges: [],
  board: 'BB',
});
const batch: PackageTourHotelPurchaseBatchV1 = {
  id: 'batch',
  version: 1,
  branchId: 'branch',
  checkIn: '2030-01-01',
  checkOut: '2030-01-06',
  method: 'STAY',
  observedAt: '2029-12-01',
  currencyCode: 'EUR',
  rows: [
    {
      id: 'rate',
      version: 1,
      batchId: 'batch',
      hotelId: 'hotel',
      brokerId: 'broker',
      hotelName: 'Hotel',
      brokerName: 'Supplier',
      currencyCode: 'EUR',
      factors: {},
      basePerNight: '100',
      roomRates: [
        {
          roomTypeId: 'room',
          roomTypeName: 'Standard',
          factor: '1',
          maxAdults: 2,
          maxChildren: 0,
          occupancyRates: [
            {
              adults: 2,
              amount: '200',
              composition: 'DBL',
              childAges: [],
              startsOn: '2030-01-01',
              endsOnExclusive: '2030-01-06',
              currencyCode: 'EUR',
              board: 'BB',
            },
          ],
        },
      ],
    },
  ],
};

const grid = {
  tour: {
    id: 'departure',
    startsOn: '2030-01-01',
    endsOn: '2030-01-06',
    package: { details: {} },
  },
} as PackageTourCostGridV1;

it('selects active departures by inclusive departure day, including duplicate dates', () => {
  const departures = [
    { id: 'before', startsOn: '2030-01-01' },
    { id: 'first', startsOn: '2030-01-02' },
    { id: 'second', startsOn: '2030-01-02' },
    { id: 'last', startsOn: '2030-01-03T00:00:00Z' },
    { id: 'inactive', startsOn: '2030-01-03', isActive: false },
    { id: 'deleted', startsOn: '2030-01-03', isDeleted: true },
    { id: 'after', startsOn: '2030-01-04' },
  ];
  expect(
    departuresInPriceRange(departures, '2030-01-02', '2030-01-03').map(
      (item) => item.id,
    ),
  ).toEqual(['first', 'second', 'last']);
  expect(
    departuresInPriceRange(departures, '2030-01-03', '2030-01-02'),
  ).toEqual([]);
});

it('adds a fixed amount per traveler to the reservation purchase rate without mutating it', () => {
  const result = adjustHotelPackageDraft(
    grid,
    batch,
    null,
    undefined,
    increase,
  );
  expect(result).toMatchObject({
    batchId: 'batch',
    tourDepartureId: 'departure',
    expectedVersion: 0,
    selectedHotelRateIds: ['rate'],
    roomSaleOverrides: [
      {
        hotelRateId: 'rate',
        roomCode: double,
        currencyCode: 'EUR',
        amount: '1030.00',
      },
    ],
  });
  expect(batch.rows[0]?.roomRates[0]?.occupancyRates?.[0]?.amount).toBe('200');
});

it('adjusts a saved sale instead of its purchase and preserves the version guard', () => {
  const initial = adjustHotelPackageDraft(
    grid,
    batch,
    null,
    undefined,
    increase,
  )!;
  const draft: PackageTourDraftV1 = {
    ...initial,
    id: 'draft',
    draftVersion: 6,
    lastEditorUserId: 'editor',
    updatedAt: '2030-01-01',
    roomSaleOverrides: [
      {
        hotelRateId: 'rate',
        roomCode: double,
        currencyCode: 'EUR',
        amount: '1400.00',
      },
    ],
  };
  expect(
    adjustHotelPackageDraft(grid, batch, draft, undefined, {
      ...increase,
      direction: 'decrease',
      mode: 'PERCENT',
      amount: '10',
    }),
  ).toMatchObject({
    expectedVersion: 6,
    roomSaleOverrides: [{ amount: '1260.00' }],
  });
  expect(
    adjustHotelPackageDraft(grid, batch, draft, undefined, {
      ...increase,
      currency: 'IRR',
    }),
  ).toBeNull();
  expect(draft.roomSaleOverrides?.[0]?.amount).toBe('1400.00');
});

it('uses the previously published hotel sale when there is no draft override', () => {
  const publication: PackageTourPublicationV1 = {
    version: 1,
    id: 'publication',
    draftId: 'draft',
    priceVersion: 1,
    draftVersion: 1,
    tourVersion: 1,
    currencyCode: 'EUR',
    adultFlightSale: '0',
    childFlightSale: '0',
    businessUplift: '0',
    commissionPercent: '0',
    outboundCostRevisionId: null,
    returnCostRevisionId: null,
    publishedAt: '2029-12-01',
    roomPrices: [
      {
        hotelRateId: 'rate',
        roomCode: double,
        currencyCode: 'EUR',
        hotelSale: '1200.00',
        hotelPurchase: '1000.00',
        packagePurchase: null,
        packageSale: null,
        commissionAmount: null,
        netProfit: null,
      },
    ],
  };
  expect(
    adjustHotelPackageDraft(grid, batch, null, publication, increase),
  ).toMatchObject({ roomSaleOverrides: [{ amount: '1230.00' }] });
});

it('edits saved charter sale cells in the selected currency and leaves commission out', () => {
  const rows: FloatingTourSaleRow[] = [
    {
      sourceRows: [2],
      startsOn: '2030-01-01',
      endsOn: '2030-01-06',
      nights: 5,
      stays: [],
      prices: {
        double: [
          { currency: 'EUR', amount: '400' },
          { currency: 'IRR', amount: '900' },
        ],
      },
      commission: [{ currency: 'EUR', amount: '10' }],
    },
  ];
  expect(charterSalePriceEdits(rows, increase)).toEqual([
    { row: 0, group: 'double', index: 0, amount: '415.00' },
  ]);
  expect(() =>
    charterSalePriceEdits(rows, {
      ...increase,
      direction: 'decrease',
      amount: '401',
    }),
  ).toThrow();
});
