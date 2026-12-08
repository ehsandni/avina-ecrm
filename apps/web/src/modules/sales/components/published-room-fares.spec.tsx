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
