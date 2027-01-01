import { packageHotelNights } from './package-hotel-nights';
import { expect, it } from 'vitest';
import {
  tourPriceFields,
  type PackageTourCostGridV1,
  type PackageTourDraftV1,
} from '@nora/contracts';
import {
  initialTourHotelRateIds,
  initialPurchaseBatchId,
  salesHotelGrid,
  tourDraftChanged,
  tourPublicationBlockers,
} from './tour-publication';
const draft = {
  version: 1,
  expectedVersion: 1,
  id: 'draft',
  draftVersion: 1,
  lastEditorUserId: 'editor',
  updatedAt: '2026-11-02T00:00:00Z',
  tourDepartureId: 'tour',
  batchId: 'batch',
  currencyCode: 'IRR',
  childFlightSale: '0',
  businessUplift: '0',
  commissionPercent: '0',
  priceFields: tourPriceFields({ adultFlightSale: '120.00' }),
  adultFlightSale: '120',
  selectedHotelRateIds: ['second', 'first'],
  selectedRoomKeys: ['b', 'a'],
  roomSaleOverrides: [
    {
      hotelRateId: 'first',
      roomCode: 'double',
      currencyCode: 'EUR',
      amount: '200.00',
    },
  ],
  adjustments: [
    {
      hotelRateId: 'first',
      direction: 'increase',
      mode: 'percent',
      value: '10.00',
    },
  ],
  familyAdults: 2,
  familyChildren: 0,
} as PackageTourDraftV1;
it('does not keep saved prices dirty because of Decimal display, key or set order', () => {
  expect(
    tourDraftChanged(draft, {
      ...draft,
      priceFields: draft.priceFields!.map((field) => ({
        ...field,
        amount: field.amount === '120.00' ? '120' : field.amount,
      })),
      selectedHotelRateIds: ['first', 'second'],
      selectedRoomKeys: ['a', 'b'],
      roomSaleOverrides: [
        {
          amount: '200',
          currencyCode: 'EUR',
          roomCode: 'double',
          hotelRateId: 'first',
        },
      ],
      adjustments: [
        {
          hotelRateId: 'first',
          direction: 'increase',
          mode: 'percent',
          value: '10',
        },
      ],
    }),
  ).toBe(false);
  expect(
    tourDraftChanged(draft, {
      ...draft,
      priceFields: draft.priceFields!.map((field) => ({
        ...field,
        amount: '121',
      })),
    }),
  ).toBe(true);
  expect(tourDraftChanged(draft, { ...draft, selectedRoomKeys: ['a'] })).toBe(
    true,
  );
  expect(tourDraftChanged(draft, { ...draft, roomSaleOverrides: [] })).toBe(
    true,
  );
});
it('enables saved valid publication for section users without requiring a second editor', () => {
  const input = {
    canAccess: true,
    saving: false,
    hasDraft: true,
    unsaved: false,
    invalidSale: false,
    hasHotels: true,
    capacity: 5,
    validReason: true,
  };
  expect(tourPublicationBlockers(input)).toEqual({
    disabled: false,
    reasons: [],
  });
  for (const patch of [
    { canAccess: false },
    { hasDraft: false },
    { unsaved: true },
    { invalidSale: true },
    { hasHotels: false },
    { capacity: 0 },
    { validReason: false },
  ])
    expect(tourPublicationBlockers({ ...input, ...patch })).toMatchObject({
      disabled: true,
      reasons: expect.arrayContaining([expect.any(String)]),
    });
  expect(tourPublicationBlockers({ ...input, saving: true }).disabled).toBe(
    true,
  );
});

const hotelGrid = {
  tour: { startsOn: '2026-12-20', endsOn: '2026-12-27', package: {} },
  purchaseBatches: [
    {
      id: 'batch',
      branchId: 'one',
      rows: [
        {
          basePerNight: '100',
          factors: { DBL: '2' },
          roomRates: [],
          id: 'first',
          hotelId: 'first',
        },
        {
          id: 'unpriced',
          hotelId: 'unpriced',
          basePerNight: '',
          roomRates: [],
          factors: {},
        },
      ],
    },
    {
      id: 'shared',
      branchId: 'one',
      sharedPeriod: true,
      rows: [
        {
          basePerNight: '100',
          factors: { DBL: '2' },
          roomRates: [],
          id: 'second',
          hotelId: 'second',
        },
      ],
    },
    {
      id: 'other',
      branchId: 'two',
      rows: [
        {
          basePerNight: '100',
          factors: { DBL: '2' },
          roomRates: [],
          id: 'third',
          hotelId: 'third',
        },
      ],
    },
  ],
} as unknown as PackageTourCostGridV1;

it('preselects every hotel shown for the active purchase batch on entry or switching', () => {
  for (const id of ['batch', 'shared'])
    expect(initialTourHotelRateIds(hotelGrid, id, null)).toEqual([
      'first',
      'second',
    ]);
  expect(initialTourHotelRateIds(hotelGrid, 'other', null)).toEqual(['third']);
  expect(initialTourHotelRateIds(hotelGrid, 'missing', null)).toEqual([]);
});

it('restores explicit hotel choices, including none, and defaults legacy drafts', () => {
  for (const ids of [[], ['second']])
    expect(
      initialTourHotelRateIds(hotelGrid, 'batch', {
        ...draft,
        selectedHotelRateIds: ids,
      }),
    ).toEqual(ids);
  const legacy = { ...draft };
  delete legacy.selectedHotelRateIds;
  expect(initialTourHotelRateIds(hotelGrid, 'batch', legacy)).toEqual([
    'first',
    'second',
  ]);
});

it('defaults to the six-night rate over a four-night rate for the same hotel', () => {
  const grid = {
    ...hotelGrid,
    purchaseBatches: [
      {
        id: 'four',
        branchId: 'one',
        method: 'STAY',
        checkIn: '2026-12-21',
        checkOut: '2026-12-25',
        rows: [
          {
            basePerNight: '100',
            factors: { DBL: '2' },
            roomRates: [],
            id: 'short',
            batchId: 'four',
            hotelId: 'hotel',
          },
        ],
      },
      {
        id: 'six',
        branchId: 'one',
        method: 'STAY',
        checkIn: '2026-12-20',
        checkOut: '2026-12-26',
        rows: [
          {
            basePerNight: '100',
            factors: { DBL: '2' },
            roomRates: [],
            id: 'long',
            batchId: 'six',
            hotelId: 'hotel',
          },
        ],
      },
    ],
  } as unknown as PackageTourCostGridV1;
  expect(initialTourHotelRateIds(grid, 'six', null)).toEqual(['long']);
});

it('only offers existing nonempty reservation packs for combined sales', () => {
  const single = { id: 'individual' };
  const fixed = {
    id: 'fixed',
    registeredHotelRates: { rates: [{ id: 'one' }] },
  };
  const flexible = { ...fixed, id: 'flex', flexibleNights: 7 };
  const grid = {
    tour: { package: { details: { isCombined: true } } },
    purchaseBatches: [
      single,
      fixed,
      flexible,
      { id: 'empty', registeredHotelRates: { rates: [] } },
    ],
  } as unknown as PackageTourCostGridV1;
  expect(salesHotelGrid(grid).purchaseBatches).toEqual([fixed, flexible]);
  expect(
    initialPurchaseBatchId(
      salesHotelGrid({
        ...grid,
        purchaseBatches: grid.purchaseBatches.filter(
          (item) => item.id !== 'fixed',
        ),
      }),
    ),
  ).toBe('flex');
  expect(
    salesHotelGrid({
      ...grid,
      purchaseBatches: grid.purchaseBatches.slice(0, 1),
    }).purchaseBatches,
  ).toEqual([]);
  const ordinary = {
    ...grid,
    tour: { ...grid.tour, package: { ...grid.tour.package, details: null } },
  } as unknown as PackageTourCostGridV1;
  expect(salesHotelGrid(ordinary)).toBe(ordinary);
});

it('never offers a hotel from another duration even when it has no longer rate', () => {
  const batch = (id: string, checkOut: string) => ({
    id,
    branchId: 'one',
    method: 'STAY',
    checkIn: '2026-12-20',
    checkOut,
    rows: [
      {
        id,
        batchId: id,
        hotelId: id,
        basePerNight: '90',
        factors: { DBL: '2' },
        roomRates: [],
      },
    ],
  });
  const grid = {
    ...hotelGrid,
    purchaseBatches: [batch('short', '2026-12-23'), batch('six', '2026-12-26')],
  } as unknown as PackageTourCostGridV1;
  expect(packageHotelNights(grid, grid.purchaseBatches[1])).toBe(6);
  expect(initialTourHotelRateIds(grid, 'six', null)).toEqual(['six']);
  expect(
    initialTourHotelRateIds(grid, 'six', {
      ...draft,
      selectedHotelRateIds: ['short', 'six'],
    }),
  ).toEqual(['six']);
});

it('opens flexible rates and their exact occupancy options on overnight arrival without a second selection', () => {
  const grid = {
    tour: {
      startsOn: '2027-01-09',
      endsOn: '2027-01-17',
      outbound: { arrivalAt: '2027-01-10T05:30:00Z' },
      package: { hotelIds: [] },
    },
    purchaseBatches: [
      {
        id: 'flex',
        method: 'STAY',
        flexibleNights: 7,
        checkIn: '2027-01-01',
        checkOut: '2027-02-28',
        rows: [
          {
            id: 'ascott',
            batchId: 'flex',
            hotelId: 'hotel',
            roomRates: [
              {
                occupancyRates: [
                  {
                    adults: 2,
                    amount: '510',
                    exactStay: true,
                    startsOn: '2027-01-10',
                    endsOnExclusive: '2027-01-17',
                  },
                ],
              },
            ],
          },
        ],
      },
      { id: 'fixed' },
    ],
  } as unknown as PackageTourCostGridV1;
  expect(
    initialTourHotelRateIds(grid, initialPurchaseBatchId(grid), null),
  ).toEqual(['ascott']);
  expect(initialPurchaseBatchId(grid, 'fixed')).toBe('fixed');
  expect(initialPurchaseBatchId(grid, 'expired')).toBe('flex');
  expect(initialPurchaseBatchId({ ...grid, purchaseBatches: [] })).toBe('');
});
