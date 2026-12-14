import { expect, it } from 'vitest';
import {
  packageRoomCode,
  type PackagePublishedSaleV1,
  type SalesContractCreateRequest,
} from '@nora/contracts';
import { contractPassengerFares } from './contract-passenger-fares';

const stay = {
  hotelId: 'hotel',
  checkIn: '2030-01-01',
  checkOut: '2030-01-07',
};
const band = { min: 6, maxExclusive: 12 };
const infant = { min: 0, maxExclusive: 2 };
const money = (eur: string, irr: string) => [
  { currencyCode: 'EUR', amount: eur },
  { currencyCode: 'IRR', amount: irr },
];
const sale = (
  prices: ReturnType<typeof money>,
  childAges: { min: number; maxExclusive: number }[] = [],
  board = 'BB',
): PackagePublishedSaleV1 => ({
  ...stay,
  publicationId: 'published',
  hotelName: 'Sample',
  roomTypeName: 'Standard',
  roomCode: packageRoomCode({
    roomTypeId: 'standard',
    board,
    adults: 2,
    childAges,
  }),
  prices,
});
const adult = sale(money('80', '4000'));
const withChild = sale(money('103.40', '5200'), [band], 'BB · کودک با تخت');
const withInfant = sale(money('85', '4000'), [infant], 'BB · نوزاد');
const withBoth = sale(
  money('108.40', '5200'),
  [infant, band],
  'BB · کودک با تخت',
);
const request = (includeInfant: boolean) =>
  ({
    hotelSelection: {
      serviceClientKey: 'hotel',
      checkInDate: stay.checkIn,
      rooms: [{ adults: 2, childAges: includeInfant ? [1, 8] : [8] }],
    },
    passengers: [
      { customerId: 'child', birthDate: '2021-08-01' },
      { customerId: 'adult1', birthDate: '1980-01-01' },
      ...(includeInfant
        ? [{ customerId: 'infant', birthDate: '2028-08-01' }]
        : []),
      { customerId: 'adult2', birthDate: '1990-01-01' },
    ].map((person) => ({ ...person, serviceClientKeys: ['hotel'] })),
  }) as unknown as SalesContractCreateRequest;

it('uses the exact adult and child package prices instead of putting the total on the first guest', () => {
  expect(
    contractPassengerFares(request(false), [withChild], [adult, withChild]),
  ).toEqual({
    adult1: money('40', '2000'),
    adult2: money('40', '2000'),
    child: money('23.4', '1200'),
  });
});

it('preserves a separate genuine infant rate and ignores base rates from different publications', () => {
  expect(
    contractPassengerFares(
      request(true),
      [withBoth],
      [
        adult,
        withChild,
        withInfant,
        withBoth,
        { ...adult, publicationId: 'other', prices: money('30', '40') },
      ],
    ),
  ).toEqual({
    adult1: money('40', '2000'),
    adult2: money('40', '2000'),
    infant: money('5', '0'),
    child: money('23.4', '1200'),
  });
  expect(
    contractPassengerFares(request(false), [withChild], [withChild]),
  ).toEqual({});
});
