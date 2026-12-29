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
  planHotelPackageDraft,
  planCharterSalePrices,
  departuresInPriceRange,
  type DeparturePriceRule,
} from './tour-bulk-price-model';

const increase: DeparturePriceRule = {
  field: 'hotel',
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
  purchaseBatches: [batch],
  tour: {
    id: 'departure',
    startsOn: '2030-01-01',
    endsOn: '2030-01-06',
    package: { details: {} },
  },
} as unknown as PackageTourCostGridV1;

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
  const result = planHotelPackageDraft(grid, batch, null, undefined, [
    increase,
  ]);
  expect(result?.input).toMatchObject({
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
  expect(result?.changes).toEqual([
    expect.objectContaining({
      field: 'hotel',
      before: '500.00',
      after: '515.00',
      currency: 'EUR',
    }),
  ]);
  expect(batch.rows[0]?.roomRates[0]?.occupancyRates?.[0]?.amount).toBe('200');
});

it('adjusts a saved sale instead of its purchase and preserves the version guard', () => {
  const initial = planHotelPackageDraft(grid, batch, null, undefined, [
    increase,
  ])!.input;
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
    planHotelPackageDraft(grid, batch, draft, undefined, [
      {
        ...increase,
        direction: 'decrease',
        mode: 'PERCENT',
        amount: '10',
      },
    ])?.input,
  ).toMatchObject({
    expectedVersion: 6,
    roomSaleOverrides: [{ amount: '1260.00' }],
  });
  expect(
    planHotelPackageDraft(grid, batch, draft, undefined, [
      {
        ...increase,
        currency: 'IRR',
      },
    ]),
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
    planHotelPackageDraft(grid, batch, null, publication, [increase])?.input,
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
  const charter = { ...increase, field: 'charter:double' } as const;
  const planned = planCharterSalePrices(rows, [charter]);
  expect(planned.changes).toEqual([
    expect.objectContaining({
      field: 'charter:double',
      before: '400',
      after: '415.00',
    }),
  ]);
  expect(
    planCharterSalePrices(rows, [{ ...increase, field: 'adultFlight' }]).edits,
  ).toEqual([]);
  expect(planned.edits).toEqual([
    { row: 0, group: 'double', index: 0, amount: '415.00' },
  ]);
  expect(() =>
    planCharterSalePrices(rows, [
      {
        ...charter,
        direction: 'decrease',
        amount: '401',
      },
    ]),
  ).toThrow();
});

it('previews independent field rules and preserves the previously saved hotel selection and overrides', () => {
  const prior = planHotelPackageDraft(grid, batch, null, undefined, [
    increase,
  ])!.input;
  const draft: PackageTourDraftV1 = {
    ...prior,
    id: 'draft',
    draftVersion: 4,
    lastEditorUserId: 'editor',
    updatedAt: '2029-12-01',
    priceFields: prior.priceFields!.map((field) => ({
      ...field,
      amount:
        field.kind === 'adultFlight'
          ? '100'
          : field.kind === 'childFlight'
            ? ''
            : field.kind === 'infantFlight'
              ? '10'
              : field.amount,
    })),
  };
  const planned = planHotelPackageDraft(grid, batch, draft, undefined, [
    { ...increase, field: 'adultFlight', mode: 'PERCENT', amount: '10' },
    { ...increase, field: 'childFlight', mode: 'SET', amount: '100' },
    { ...increase, field: 'infantFlight', direction: 'decrease', amount: '2' },
    { ...increase, field: 'childNoBed', mode: 'SET', amount: '0' },
  ])!;
  expect(planned.input).toMatchObject({
    expectedVersion: 4,
    selectedRoomKeys: draft.selectedRoomKeys,
    roomSaleOverrides: draft.roomSaleOverrides,
    adultFlightSale: '110.00',
    childFlightSale: '100.00',
  });
  expect(planned.changes).toEqual([
    { field: 'adultFlight', currency: 'EUR', before: '100', after: '110.00' },
    { field: 'childFlight', currency: 'EUR', before: '100', after: '100.00' },
    { field: 'infantFlight', currency: 'EUR', before: '10', after: '8.00' },
    { field: 'childNoBed', currency: 'EUR', before: '', after: '0.00' },
  ]);
  expect(
    draft.priceFields?.find((field) => field.kind === 'childFlight')?.amount,
  ).toBe('');
});

it('shows the inherited child fare when only the adult field is changed', () => {
  const planned = planHotelPackageDraft(grid, batch, null, undefined, [
    { ...increase, field: 'adultFlight', mode: 'SET', amount: '50' },
  ])!;
  // An explicit child zero is an independent amount.
  expect(planned.changes.map((change) => change.field)).toEqual([
    'adultFlight',
  ]);
  const draft: PackageTourDraftV1 = {
    ...planned.input,
    id: 'draft',
    draftVersion: 2,
    lastEditorUserId: 'editor',
    updatedAt: '2029-12-01',
    priceFields: planned.input.priceFields!.filter(
      (field) => field.kind !== 'childFlight',
    ),
  };
  expect(
    planHotelPackageDraft(grid, batch, draft, undefined, [
      { ...increase, field: 'adultFlight', mode: 'SET', amount: '60' },
    ])?.changes,
  ).toContainEqual({
    field: 'childFlight',
    currency: 'EUR',
    before: '50.00',
    after: '60.00',
  });
});

it('persists the sequence of percentage and amount changes, while SET resets the policy', () => {
  const first = planHotelPackageDraft(grid, batch, null, undefined, [
    { ...increase, mode: 'PERCENT', amount: '10' },
  ])!;
  const draft = {
    ...first.input,
    id: 'draft',
    draftVersion: 1,
    lastEditorUserId: 'editor',
    updatedAt: '2029-12-01',
  } as PackageTourDraftV1;
  const second = planHotelPackageDraft(grid, batch, draft, undefined, [
    { ...increase, direction: 'decrease', amount: '7' },
  ])!;
  const sale = second.input.roomSaleOverrides!.find(
    (s) => s.roomCode === double,
  )!;
  expect(sale.rebasePolicy?.steps).toEqual([
    { mode: 'PERCENT', value: '10', direction: 'increase' },
    { mode: 'AMOUNT', value: '7', direction: 'decrease' },
  ]);
  const fixed = planHotelPackageDraft(
    grid,
    batch,
    { ...draft, ...second.input },
    undefined,
    [{ ...increase, mode: 'SET', amount: '90' }],
  )!;
  const fixedSale = fixed.input.roomSaleOverrides!.find(
    (s) => s.roomCode === double,
  )!;
  expect(fixedSale.rebaseMode).toBe('fixed');
  expect(fixedSale.rebasePolicy).toBeUndefined();
});
