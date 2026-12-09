import { expect, it } from 'vitest';
import {
  applyPackageRoomSales,
  buildHotelOnlyPackageCompositions,
  packageRoomCode,
  packageRoomIdentity,
  type PackageTourHotelPurchaseRowV1,
} from '@nora/contracts';
import type { PackageSaleRow } from './package-room-sales';
import {
  compositionChildShare,
  compositionPersonAmount,
  compositionPersonSale,
  updateCompositionPersonSales,
} from './composition-person-prices';

const code = (
  adults: number,
  children = false,
  roomTypeId = 'room',
  board = 'BB',
) =>
  packageRoomCode({
    roomTypeId,
    adults,
    childAges: children ? [{ min: 6, maxExclusive: 12 }] : [],
    board,
  });
function fixture(id = 'hotel', multiplier = 1): PackageSaleRow {
  return {
    id,
    hotelName: id,
    brokerName: 'broker',
    prices: [
      [code(2), 1000],
      [code(1), 750],
      [code(3), 1300],
      [code(0, true), 300],
      [code(2, true), 1300],
    ].map(([roomCode, amount]) => ({
      hotelRateId: id,
      roomCode: String(roomCode),
      roomTypeName: 'Standard',
      board: 'BB',
      currencyCode: 'EUR',
      hotelPurchase: String(Number(amount) * multiplier),
      hotelSale: String(Number(amount) * multiplier),
      currencyAmounts: [
        {
          currencyCode: 'EUR',
          purchase: String(Number(amount) * multiplier),
          sale: String(Number(amount) * multiplier),
          commission: '0',
          profit: '0',
        },
      ],
    })),
  };
}
const cell = (row: PackageSaleRow, index: number, amount?: string) => ({
  hotelRateId: row.id,
  roomCode: row.prices[index]!.roomCode,
  currencyCode: 'EUR',
  amount: amount ?? row.prices[index]!.currencyAmounts[0]!.sale,
});

it('shows per-person stay amounts and preserves legacy prices that are already per person', () => {
  const row = fixture();
  expect(
    row.prices.map((price, i) =>
      compositionPersonSale(row, price, cell(row, i), []),
    ),
  ).toEqual(['500.00', '750', '300.00', '300', '300.00']);
  const legacy = { ...row.prices[0]!, roomCode: 'double' };
  expect(
    compositionPersonSale(
      { ...row, prices: [legacy] },
      legacy,
      { ...cell(row, 0), roomCode: 'double' },
      [],
    ),
  ).toBe('1000');
});

it('applies one child percentage to each selected hotel and rebuilds the full combined composition', () => {
  const rows = [fixture('a'), fixture('b', 2)];
  const changes = rows.flatMap((row) =>
    [3, 4].map((i) =>
      cell(row, i, compositionChildShare(row, row.prices[i]!, 'EUR', '30', [])),
    ),
  );
  const result = updateCompositionPersonSales(rows, [], changes);
  expect(result.map((x) => x.amount)).toEqual([
    '150.00',
    '300.00',
    '1150.00',
    '2300.00',
  ]);
  for (const row of rows) {
    const expected = row.id === 'a' ? '150.00' : '300.00';
    expect(
      compositionPersonSale(row, row.prices[3]!, cell(row, 3), result),
    ).toBe(expected);
    expect(
      compositionPersonSale(row, row.prices[4]!, cell(row, 4), result),
    ).toBe(expected);
  }
});

it('rebuilds dependent totals with the new double while preserving unedited passenger supplements', () => {
  const row = fixture();
  const result = updateCompositionPersonSales([row], [], [cell(row, 0, '600')]);
  expect(result.find((x) => x.roomCode === code(2))?.amount).toBe('1200.00');
  for (const i of [2, 4]) {
    expect(
      result.find((x) => x.roomCode === row.prices[i]!.roomCode)?.amount,
    ).toBe('1500.00');
    expect(
      compositionPersonSale(row, row.prices[i]!, cell(row, i), result),
    ).toBe('300.00');
  }
  const together = updateCompositionPersonSales(
    [row],
    [],
    [cell(row, 4, '200'), cell(row, 0, '600')],
  );
  expect(together.find((x) => x.roomCode === code(2, true))?.amount).toBe(
    '1400.00',
  );
});

it('matches only the exact room, board, currency and hotel and rejects missing bases atomically', () => {
  const row = fixture();
  const before = JSON.stringify(row);
  const otherRoom = { ...row.prices[0]!, roomCode: code(2, false, 'deluxe') };
  expect(() =>
    compositionChildShare(
      { ...row, prices: [otherRoom, row.prices[3]!] },
      row.prices[3]!,
      'EUR',
      '30',
      [],
    ),
  ).toThrow();
  expect(() =>
    compositionChildShare(row, row.prices[3]!, 'USD', '30', []),
  ).toThrow();
  expect(() =>
    compositionChildShare(row, row.prices[3]!, 'EUR', '101', []),
  ).toThrow();
  expect(() =>
    updateCompositionPersonSales(
      [row],
      [],
      [cell(row, 0, '600'), cell(row, 3, 'bad')],
    ),
  ).toThrow();
  expect(JSON.stringify(row)).toBe(before);
});

it('counts five nights once and stores publication-compatible totals after per-person edits', () => {
  const row: PackageTourHotelPurchaseRowV1 = {
    id: 'rate',
    version: 1,
    batchId: 'batch',
    hotelId: 'hotel',
    hotelName: 'hotel',
    brokerId: 'broker',
    brokerName: 'broker',
    basePerNight: '100',
    currencyCode: 'EUR',
    factors: {},
    roomRates: [
      {
        roomTypeId: 'room',
        roomTypeName: 'Standard',
        factor: '1',
        maxAdults: 3,
        maxChildren: 1,
        occupancyRates: [
          [2, '200', 'DBL'],
          [1, '150', 'SGL'],
          [3, '260', 'EXTRA'],
        ].map(([adults, amount, composition]) => ({
          adults: Number(adults),
          amount: String(amount),
          composition: String(composition),
          childAges: [],
          startsOn: '2030-01-01',
          endsOnExclusive: '2030-01-06',
          currencyCode: 'EUR',
          board: 'BB',
        })),
      },
    ],
  };
  const prices = buildHotelOnlyPackageCompositions({
    row,
    checkIn: '2030-01-01',
    checkOut: '2030-01-06',
    currencyCode: 'EUR',
    calculation: {
      adjustment: { direction: 'increase', mode: 'percent', value: '0' },
      adultFlight: { amount: '900000000', currencyCode: 'IRR' },
      childFlight: { amount: '800000000', currencyCode: 'IRR' },
      businessUplift: { amount: '0', currencyCode: 'EUR' },
      businessCabin: false,
      commissionPercent: '20',
    },
  });
  const displayRow = {
    id: row.id,
    hotelName: row.hotelName,
    brokerName: row.brokerName,
    prices,
  };
  const double = prices.find(
    (price) => packageRoomIdentity(price.roomCode)?.adults === 2,
  )!;
  expect(
    compositionPersonAmount(
      displayRow,
      double,
      double.hotelPurchase,
      'EUR',
      (p) => p.hotelPurchase,
    ),
  ).toBe('500.00');
  const change = {
    hotelRateId: row.id,
    roomCode: double.roomCode,
    currencyCode: 'EUR',
    amount: '600',
  };
  const overrides = updateCompositionPersonSales([displayRow], [], [change]);
  const published = applyPackageRoomSales(double, overrides, 'percent', '0');
  expect(published.hotelPurchase).toBe('1000.00');
  expect(published.currencyAmounts[0]!.sale).toBe('1200.00');
  expect(published.currencyAmounts).toHaveLength(1);
  expect(compositionPersonSale(displayRow, double, change, overrides)).toBe(
    '600.00',
  );
});
