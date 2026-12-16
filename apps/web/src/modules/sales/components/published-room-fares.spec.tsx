import { it, expect } from 'vitest';
import { packageRoomCode, type PackagePublishedSaleV1 } from '@nora/contracts';
import {
  roomFareTransition,
  roomFareCounts,
  PublishedRoomFares,
} from './published-room-fares';
import { renderToStaticMarkup } from 'react-dom/server';
const rate = (
  adults: number,
  bands: { min: number; maxExclusive: number }[] = [],
  label = '',
): PackagePublishedSaleV1 => ({
  publicationId: 'p',
  hotelId: 'hotel',
  hotelName: 'Hotel',
  roomTypeName: 'Standard ' + label,
  roomCode: packageRoomCode({
    roomTypeId: 'room',
    adults,
    childAges: bands,
    board: 'BB' + (label ? ' · ' + label : ''),
  }),
  checkIn: '2030-01-01',
  checkOut: '2030-01-08',
  prices: [
    {
      currencyCode: 'IRR',
      amount: String(adults * 1000000 + bands.length * 300000),
    },
  ],
});
it('selects double in pairs and permits one published companion of each class per room', () => {
  const double = rate(2),
    single = rate(1),
    child = rate(2, [{ min: 2, maxExclusive: 12 }], 'کودک بدون تخت');
  const rates = [single, double, child];
  expect(roomFareTransition(rates, undefined, 'double', 1)).toBeUndefined();
  expect(roomFareTransition(rates, undefined, 'double', 2)).toBe(double);
  expect(roomFareTransition(rates, double, 'childNoBed', 1)).toBe(child);
  expect(roomFareTransition(rates, child, 'childNoBed', 2)).toBeUndefined();
  expect(roomFareTransition(rates, child, 'double', 0)).toBeUndefined();
  expect(roomFareTransition(rates, single, 'childNoBed', 1)).toBeUndefined();
  expect(roomFareTransition(rates, child, 'childNoBed', 0)).toBe(double);
  expect(roomFareCounts(child).childNoBed).toBe(1);
});
it('never invents missing tariffs, changes a room family or picks an ambiguous age band', () => {
  const double = rate(2),
    child = rate(2, [{ min: 2, maxExclusive: 6 }], 'کودک با تخت');
  expect(roomFareTransition([double], double, 'extra', 1)).toBeUndefined();
  expect(
    roomFareTransition(
      [double, child, rate(2, [{ min: 6, maxExclusive: 12 }], 'کودک با تخت')],
      double,
      'childBed',
      1,
    ),
  ).toBeUndefined();
});
it('shows per-person grouped prices and accessible add/remove controls', () => {
  const html = renderToStaticMarkup(
    <PublishedRoomFares
      rates={[rate(1), rate(2)]}
      current={rate(2)}
      onPick={() => {}}
    />,
  );
  expect(html).toContain('1,000,000');
  expect(html).toContain('افزودن دو تخته');
  expect(html).toContain('کم‌کردن کودک بدون تخت');
  expect(html).not.toContain('انتخاب تعرفه پکیج');
});

it('adds and removes mixed companion classes independently within one double room', () => {
  const child = rate(2, [{ min: 2, maxExclusive: 12 }], 'کودک بدون تخت');
  const mixed = rate(
    2,
    [
      { min: 2, maxExclusive: 12 },
      { min: 0, maxExclusive: 2 },
    ],
    'کودک بدون تخت + نوزاد',
  );
  const all = rate(
    3,
    [
      { min: 2, maxExclusive: 12 },
      { min: 2, maxExclusive: 12 },
      { min: 0, maxExclusive: 2 },
    ],
    'کودک با تخت + کودک بدون تخت + نوزاد',
  );
  expect(roomFareTransition([child, mixed, all], child, 'infant', 1)).toBe(
    mixed,
  );
  expect(roomFareTransition([child, mixed, all], mixed, 'infant', 0)).toBe(
    child,
  );
  expect(roomFareCounts(all)).toEqual({
    double: 2,
    single: 0,
    extra: 1,
    childBed: 1,
    childNoBed: 1,
    infant: 1,
  });
  expect(roomFareTransition([all], all, 'childBed', 2)).toBeUndefined();
});

it('keeps a bed child while adding a no-bed child and the published infant supplement', () => {
  const bed = rate(2, [{ min: 7, maxExclusive: 8 }], 'کودک با تخت');
  const both = rate(
    2,
    [
      { min: 2, maxExclusive: 6 },
      { min: 7, maxExclusive: 8 },
    ],
    'کودک با تخت + کودک بدون تخت',
  );
  const all = rate(
    2,
    [
      { min: 0, maxExclusive: 2 },
      { min: 2, maxExclusive: 6 },
      { min: 7, maxExclusive: 8 },
    ],
    'کودک با تخت + کودک بدون تخت',
  );
  const infant = rate(2, [{ min: 0, maxExclusive: 2 }], 'نوزاد');
  const rates = [rate(2), bed, both, all, infant];
  expect(roomFareTransition(rates, bed, 'childNoBed', 1)).toBe(both);
  expect(roomFareTransition(rates, both, 'infant', 1)).toBe(all);
  expect(roomFareTransition(rates, all, 'infant', 0)).toBe(both);
  expect(roomFareTransition(rates, both, 'childNoBed', 0)).toBe(bed);
  expect(roomFareCounts(all)).toMatchObject({
    childBed: 1,
    childNoBed: 1,
    infant: 1,
  });
  const html = renderToStaticMarkup(
    <PublishedRoomFares rates={rates} current={both} onPick={() => {}} />,
  );
  expect(html).toMatch(/aria-label="افزودن نوزاد"(?![^>]*disabled)/);
});
