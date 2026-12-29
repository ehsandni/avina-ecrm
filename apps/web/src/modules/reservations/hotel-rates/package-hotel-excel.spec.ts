import { quoteHotelOccupancy } from '@nora/contracts';
import { expect, it } from 'vitest';
import { buildBulkPacks, planOccupancyBatch } from './occupancy-bulk';
import {
  packageHotelHeaders,
  parsePackageHotelMatrix,
} from './package-hotel-excel';

it('keeps overlapping durations separate and prices a double per person, a single by SGL, and a child at zero', () => {
  const result = parsePackageHotelMatrix(
    [
      [
        ...packageHotelHeaders,
        '09 dec 5 night',
        '09 dec 6 night',
        '01 jan 3 night',
        '02 jan 3 night',
        '03 jan 3 night',
      ],
      [
        'Example',
        'Lara',
        '5*/UALL',
        'Standard',
        '1.5',
        'USD ',
        '21',
        '31',
        '0',
        'CLOSE',
        'N/A',
      ],
    ],
    new Date('2026-12-09T12:00:00Z'),
  );
  expect(result.issues).toEqual([]);
  expect(result.excluded).toBe(3);
  expect(result.closedPeriods.map((p) => p.checkIn)).toEqual([
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
  ]);
  const plan = planOccupancyBatch(result.rows);
  const packs = buildBulkPacks(
    plan,
    'branch',
    'city',
    null,
    new Map([['Example', 'h']]),
    new Map([['Standard', 'r']]),
  );
  expect(packs.map((p) => [p.checkIn, p.checkOut])).toEqual([
    ['2026-12-09', '2026-12-14'],
    ['2026-12-09', '2026-12-15'],
  ]);
  const rates = packs[0]!.rows[0]!.roomRates[0]!.occupancyRates;
  expect(rates.find((r) => r.adults === 2)).toMatchObject({
    amount: '42.00',
    manualPricing: { coefficient: '1', perPersonDouble: true },
  });
  expect(rates.find((r) => r.adults === 1)).toMatchObject({
    amount: '31.50',
    manualPricing: { coefficient: '1.5' },
  });
  expect(rates.find((r) => r.adults === 0)).toMatchObject({
    amount: '0.00',
    manualPricing: { coefficient: '0' },
  });
  const criteria = {
    adults: 2,
    childAges: [],
    rooms: 1,
    checkIn: '2026-12-09',
    checkOut: '2026-12-14',
  };
  expect(Number(quoteHotelOccupancy(rates, criteria)?.amount)).toBe(210);
  expect(
    quoteHotelOccupancy(rates, { ...criteria, checkOut: '2026-12-13' }),
  ).toBeNull();
});

it('advances earlier months and adds checkout nights across December', () => {
  const result = parsePackageHotelMatrix(
    [
      [...packageHotelHeaders, '30 dec 6 nights', '01 jan 3 night'],
      ['Example', 'Lara', '5*/ALL', 'Standard', '2', 'EUR', '21', '30'],
    ],
    new Date('2026-12-09T12:00:00Z'),
  );
  expect(
    planOccupancyBatch(result.rows).groups.map((p) => [p.checkIn, p.checkOut]),
  ).toEqual([
    ['2026-12-30', '2027-01-05'],
    ['2027-01-01', '2027-01-04'],
  ]);
});

it.each(['CLOSE', 'CLOSED', 'کلوز', 'بسته'])(
  'excludes a closed hotel from a partially open period: %s',
  (word) => {
    const result = parsePackageHotelMatrix(
      [
        [...packageHotelHeaders, '09 dec 5 night'],
        ['Closed hotel', 'Lara', '5*/UALL', 'Standard', '1.5', 'EUR', word],
        ['Open hotel', 'Lara', '5*/UALL', 'Standard', '1.5', 'EUR', '100'],
      ],
      new Date('2026-12-09T12:00:00Z'),
    );
    expect(result.issues).toEqual([]);
    expect(result.rows.every((r) => r.hotel === 'Open hotel')).toBe(true);
    expect(result.closedPeriods).toEqual([]);
  },
);
it('treats a matrix with all hotel rows removed as closed for its explicit date columns', () => {
  const result = parsePackageHotelMatrix(
    [[...packageHotelHeaders, '09 dec 5 night']],
    new Date('2026-12-09T12:00:00Z'),
  );
  expect(result.closedPeriods).toEqual([
    { checkIn: '2026-12-09', checkOut: '2026-12-14' },
  ]);
});
