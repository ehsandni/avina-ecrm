import { expect, it } from 'vitest';
import {
  buildHotelOnlyPackageCompositions,
  packageRoomCode,
  type PackageTourCostGridV1,
  type PackageTourHotelPurchaseBatchV1,
  type PackageTourDraftV1,
} from '@nora/contracts';
import { rebaseHotelDraft } from './hotel-rate-draft-rebase';
const roomCode = packageRoomCode({
  roomTypeId: 'room',
  adults: 2,
  childAges: [],
  board: 'BB',
});
const batch = (id: string, value: string): PackageTourHotelPurchaseBatchV1 =>
  ({
    id,
    branchId: 'branch',
    cityId: 'city',
    currencyCode: 'EUR',
    method: 'STAY',
    checkIn: '2027-01-01',
    checkOut: '2027-01-04',
    rows: [
      {
        id: id + '-hotel',
        hotelId: 'hotel',
        brokerId: null,
        currencyCode: 'EUR',
        base: value,
        factors: {},
        roomRates: [
          {
            roomTypeId: 'room',
            roomTypeName: 'Standard',
            occupancyRates: [
              {
                adults: 2,
                childAges: [],
                board: 'BB',
                composition: 'DBL',
                startsOn: '2027-01-01',
                endsOnExclusive: '2027-01-04',
                currencyCode: 'EUR',
                amount: value,
                amountBasis: 'PERSON_STAY',
              },
            ],
          },
        ],
      },
    ],
  }) as unknown as PackageTourHotelPurchaseBatchV1;
const old = batch('old', '200'),
  next = batch('next', '300');
const grid = {
  tour: { startsOn: next.checkIn, endsOn: next.checkOut, package: {} },
  purchaseBatches: [next],
} as unknown as PackageTourCostGridV1;
function baseline(batch: PackageTourHotelPurchaseBatchV1, code = roomCode) {
  const zero = { amount: '0', currencyCode: 'EUR' };
  return buildHotelOnlyPackageCompositions({
    row: batch.rows[0]!,
    checkIn: batch.checkIn,
    checkOut: batch.checkOut,
    currencyCode: 'EUR',
    calculation: {
      adjustment: { direction: 'increase', mode: 'percent', value: '0' },
      adultFlight: zero,
      childFlight: zero,
      businessUplift: zero,
      businessCabin: false,
      commissionPercent: '0',
    },
  }).find((p) => p.roomCode === code)!.currencyAmounts[0]!.sale;
}
const draft = {
  id: 'draft',
  draftVersion: 3,
  batchId: old.id,
  adjustments: [],
  selectedHotelRateIds: [old.rows[0]!.id],
  selectedRoomKeys: [JSON.stringify([old.rows[0]!.id, roomCode])],
  roomSaleOverrides: [
    {
      hotelRateId: old.rows[0]!.id,
      roomCode,
      currencyCode: 'EUR',
      amount: String(Number(baseline(old)) + 140),
    },
  ],
} as unknown as PackageTourDraftV1;
it('restores a 70-per-person markup on new purchase amounts once and maps the new row identity', () => {
  const result = rebaseHotelDraft(draft, old, next, grid);
  expect(result.roomSaleOverrides![0]!.amount).toBe(
    (Number(baseline(next)) + 140).toFixed(2),
  );
  const odd = {
    ...draft,
    roomSaleOverrides: [
      {
        ...draft.roomSaleOverrides![0]!,
        amount: (Number(draft.roomSaleOverrides![0]!.amount) + 0.01).toFixed(2),
      },
    ],
  };
  expect(
    rebaseHotelDraft(odd, old, next, grid).roomSaleOverrides![0]!.amount,
  ).toBe((Number(baseline(next)) + 140.01).toFixed(2));
  expect(result.selectedHotelRateIds).toEqual(['next-hotel']);
  expect(result.selectedRoomKeys).toEqual([
    JSON.stringify(['next-hotel', roomCode]),
  ]);
  expect(result.draftVersion).toBe(0);
  expect(draft.roomSaleOverrides![0]!.hotelRateId).toBe('old-hotel');
});
it('keeps an explicit fixed sale amount and drops unavailable hotel/room selections', () => {
  const fixed = {
    ...draft,
    roomSaleOverrides: draft.roomSaleOverrides!.map((s) => ({
      ...s,
      rebaseMode: 'fixed' as const,
    })),
  };
  expect(
    rebaseHotelDraft(fixed, old, next, grid).roomSaleOverrides![0]!.amount,
  ).toBe(fixed.roomSaleOverrides[0]!.amount);
  expect(
    rebaseHotelDraft(fixed, old, { ...next, rows: [] }, grid).roomSaleOverrides,
  ).toEqual([]);
});

it('keeps the source period identity when one published package selects the same hotel from multiple stay periods', () => {
  const previousShort = batch('old-short', '200');
  const previousLong = batch('old-long', '400');
  const nextShort = batch('new-short', '210');
  const nextLong = batch('new-long', '430');
  const sources = [previousShort, previousLong, nextShort, nextLong];
  for (const source of sources) {
    source.rows[0]!.batchId = source.id;
  }
  const previous = {
    ...previousShort,
    rows: [...previousShort.rows, ...previousLong.rows],
  };
  const current = { ...nextShort, rows: [...nextShort.rows, ...nextLong.rows] };
  const rules = {
    ...draft,
    selectedHotelRateIds: previous.rows.map((r) => r.id),
    selectedRoomKeys: previous.rows.map((r) =>
      JSON.stringify([r.id, roomCode]),
    ),
    roomSaleOverrides: previous.rows.map((r) => ({
      ...draft.roomSaleOverrides![0]!,
      hotelRateId: r.id,
      amount: '1000.00',
    })),
  };
  const rebased = rebaseHotelDraft(
    rules,
    previous,
    current,
    { ...grid, purchaseBatches: [nextShort, nextLong] },
    [previousShort, previousLong],
    new Map([
      [previousShort.id, nextShort.id],
      [previousLong.id, nextLong.id],
    ]),
  );
  expect(rebased.roomSaleOverrides!.map((s) => s.hotelRateId)).toEqual([
    'new-short-hotel',
    'new-long-hotel',
  ]);
});

it('blocks an unmatched purchase currency instead of silently removing a saved markup', () => {
  const changed = structuredClone(next);
  changed.currencyCode = 'USD';
  for (const row of changed.rows) {
    row.currencyCode = 'USD';
    for (const room of row.roomRates)
      for (const rate of room.occupancyRates ?? []) rate.currencyCode = 'USD';
  }
  expect(() =>
    rebaseHotelDraft(draft, old, changed, {
      ...grid,
      purchaseBatches: [changed],
    }),
  ).toThrow('ارز خرید');
});

it('replays percentage then a fixed reduction on each new purchase without compounding across imports', () => {
  const policy = {
    initial: '200',
    baseline: '200',
    steps: [
      { mode: 'PERCENT' as const, value: '10', direction: 'increase' as const },
      { mode: 'AMOUNT' as const, value: '7', direction: 'decrease' as const },
    ],
  };
  const source = {
    ...draft,
    roomSaleOverrides: [
      {
        ...draft.roomSaleOverrides![0]!,
        amount: '426.00',
        rebaseMode: 'delta' as const,
        rebasePolicy: policy,
      },
    ],
  };
  const first = rebaseHotelDraft(source, old, next, grid);
  expect(first.roomSaleOverrides![0]!.amount).toBe('646.00');
  const third = batch('third', '400');
  const second = rebaseHotelDraft(first, next, third, {
    ...grid,
    purchaseBatches: [third],
  });
  expect(second.roomSaleOverrides![0]!.amount).toBe('866.00');
});
it('drops removed hotels and room tariffs including their policies and selected keys', () => {
  const withoutRoom = structuredClone(next);
  withoutRoom.rows[0]!.roomRates = [];
  const result = rebaseHotelDraft(draft, old, withoutRoom, {
    ...grid,
    purchaseBatches: [withoutRoom],
  });
  expect(result.selectedRoomKeys).toEqual([]);
  expect(result.roomSaleOverrides).toEqual([]);
});

it('replays a child supplement policy against the updated adult double in the same room', () => {
  const childCode = packageRoomCode({
    roomTypeId: 'room',
    adults: 2,
    childAges: [{ min: 6, maxExclusive: 12 }],
    board: 'BB',
  });
  const previous = structuredClone(old),
    current = structuredClone(next);
  for (const [b, value] of [
    [previous, '250'],
    [current, '400'],
  ] as const) {
    const rate = b.rows[0]!.roomRates![0]!.occupancyRates![0]!;
    b.rows[0]!.roomRates![0]!.occupancyRates = [
      ...b.rows[0]!.roomRates![0]!.occupancyRates!,
      { ...rate, childAges: [{ min: 6, maxExclusive: 12 }], amount: value },
    ];
  }
  const oldDouble = Number(baseline(previous)),
    newDouble = Number(baseline(current));
  const oldChild = Number(baseline(previous, childCode)),
    newChild = Number(baseline(current, childCode));
  const policy = (value: string) => ({
    initial: value,
    baseline: value,
    steps: [
      { mode: 'PERCENT' as const, value: '10', direction: 'increase' as const },
    ],
  });
  const source = {
    ...draft,
    roomSaleOverrides: [
      {
        ...draft.roomSaleOverrides![0]!,
        amount: (oldDouble * 1.1).toFixed(2),
        rebasePolicy: policy(String(oldDouble / 2)),
      },
      {
        ...draft.roomSaleOverrides![0]!,
        roomCode: childCode,
        amount: (oldChild * 1.1).toFixed(2),
        rebasePolicy: policy(String(oldChild - oldDouble)),
      },
    ],
  };
  const result = rebaseHotelDraft(source, previous, current, {
    ...grid,
    purchaseBatches: [current],
  });
  expect(
    result.roomSaleOverrides!.find((s) => s.roomCode === childCode)!.amount,
  ).toBe((newDouble * 1.1 + (newChild - newDouble) * 1.1).toFixed(2));
  Object.assign(source.roomSaleOverrides[1]!.rebasePolicy, {
    initial: '0',
    baseline: '0',
    doubleSharePercent: '30',
  });
  const shared = rebaseHotelDraft(source, previous, current, {
    ...grid,
    purchaseBatches: [current],
  });
  expect(
    shared.roomSaleOverrides!.find((s) => s.roomCode === childCode)!.amount,
  ).toBe((newDouble * 1.1 + ((newDouble * 1.1) / 2) * 0.3 * 1.1).toFixed(2));
});
