import { expect, it } from 'vitest';
import {
  packageRoomCode,
  packageRoomIdentity,
  tourPriceFields,
  type PackagePublishedSaleV1,
} from '@nora/contracts';
import { combinedSaleCompanions } from './combined-sale-companions';

const rate = (
  label: string,
  ages: { min: number; maxExclusive: number }[],
  dollars: string,
  rials: string,
): PackagePublishedSaleV1 => ({
  publicationId: 'published',
  hotelId: 'hotel-0',
  hotelName: 'First / Second',
  roomTypeName: 'Standard / Studio',
  checkIn: '2030-01-01',
  checkOut: '2030-01-04',
  roomCode: JSON.stringify({
    combined: 1,
    id: label || 'double',
    identity: packageRoomCode({
      roomTypeId: 'room-0',
      adults: 2,
      childAges: ages,
      board: label ? ' · ' + label : '',
    }),
  }),
  prices: [
    { currencyCode: 'USD', amount: dollars },
    { currencyCode: 'IRR', amount: rials },
  ],
  stays: [0, 1].map((i) => ({
    hotelId: 'hotel-' + i,
    hotelName: 'Hotel ' + i,
    cityId: 'city-' + i,
    checkIn: i ? '2030-01-04' : '2030-01-01',
    checkOut: i ? '2030-01-08' : '2030-01-04',
    roomTypeId: 'room-' + i,
    roomTypeName: 'Room ' + i,
    roomCode: packageRoomCode({
      roomTypeId: 'room-' + i,
      adults: 2,
      childAges: ages,
      board: '',
    }),
  })),
});
const double = rate('', [], '443.10', '1760000');
const bed = rate(
  'کودک با تخت',
  [{ min: 7, maxExclusive: 8 }],
  '658.35',
  '2010000',
);
const noBed = rate(
  'کودک بدون تخت',
  [{ min: 2, maxExclusive: 6 }],
  '548.10',
  '2010000',
);
const fields = tourPriceFields({ currencyCode: 'USD' }).map((field) =>
  field.kind === 'infantFlight'
    ? { ...field, amount: '90000', currencyCode: 'IRR' }
    : field,
);

it('adds the published no-bed and configured infant amounts once across the entire itinerary', () => {
  const localBed = {
    ...bed,
    stays: bed.stays!.map((stay, index) => ({
      ...stay,
      roomCode: packageRoomCode({
        ...packageRoomIdentity(stay.roomCode)!,
        board: index ? 'HB' : 'BB',
      }),
    })),
  };
  const rows = [double, localBed, noBed];
  const before = JSON.stringify(rows);
  const added = combinedSaleCompanions(rows, fields);
  const infants = added.filter((row) => {
    const room = packageRoomIdentity(row.roomCode)!;
    return (
      room.adults === 2 &&
      room.childAges.length === 1 &&
      room.childAges[0]!.maxExclusive <= 2
    );
  });
  expect(infants).toHaveLength(1);
  expect(infants[0]!.prices).toEqual([
    { currencyCode: 'IRR', amount: '1850000' },
    { currencyCode: 'USD', amount: '443.10' },
  ]);
  const mixed = added.find(
    (row) => packageRoomIdentity(row.roomCode)?.childAges.length === 3,
  )!;
  expect(mixed.prices).toEqual([
    { currencyCode: 'IRR', amount: '2350000' },
    { currencyCode: 'USD', amount: '763.35' },
  ]);
  expect(
    mixed.stays?.map((stay) => [stay.hotelId, stay.checkIn, stay.checkOut]),
  ).toEqual(
    bed.stays?.map((stay) => [stay.hotelId, stay.checkIn, stay.checkOut]),
  );
  expect(
    mixed.stays?.every(
      (stay) => packageRoomIdentity(stay.roomCode)?.childAges.length === 3,
    ),
  ).toBe(true);
  expect(
    mixed.stays?.map((stay) => packageRoomIdentity(stay.roomCode)?.board),
  ).toEqual([
    'BB · کودک با تخت + کودک بدون تخت',
    'HB · کودک با تخت + کودک بدون تخت',
  ]);
  expect(JSON.stringify(rows)).toBe(before);
  expect(combinedSaleCompanions([...rows, ...added], fields)).toEqual([]);
});

it('requires a published double and a configured or published companion tariff', () => {
  expect(combinedSaleCompanions([bed, noBed], fields)).toEqual([]);
  const added = combinedSaleCompanions([double, bed], fields);
  expect(
    added.some((row) =>
      packageRoomIdentity(row.roomCode)?.board.includes('کودک بدون تخت'),
    ),
  ).toBe(false);
  expect(
    added.filter(
      (row) => packageRoomIdentity(row.roomCode)?.childAges.length === 2,
    ),
  ).toHaveLength(1);
});
