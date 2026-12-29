import type { CombinedHotelRatePackV1 } from '@nora/contracts';
import { createReservationXlsx } from '../foundation/reservation-xlsx';
import { kinds, labels, price } from './model';
import type { PackDetail } from './packs-workspace';

export function savedPackRows(
  pack: PackDetail | CombinedHotelRatePackV1,
): string[][] {
  const header = [
    'شهر / مسیر',
    'ورود',
    'خروج',
    'هتل',
    'نوع اتاق',
    'ترکیب',
    'خدمات',
    'مبنای مبلغ',
    'قیمت خرید',
    'ارز',
  ];
  if ('itinerary' in pack || 'pairs' in pack) {
    const route = [pack.firstCityName, pack.secondCityName].join(' / ');
    const rows = pack.itinerary
      ? pack.itinerary.rates.flatMap((rate) =>
          Object.entries(
            rate.personPrices ?? { 'دبل · کل اتاق': rate.total ?? '' },
          ).map(([kind, amount]) => [
            pack.itinerary!.destinations.map((d) => d.name).join(' / '),
            pack.checkIn,
            pack.checkOut,
            rate.hotels.map((h) => h.name).join(' / '),
            rate.hotels.map((h) => h.roomTypeName ?? '').join(' / '),
            kind,
            '',
            rate.personPrices ? 'هر نفر · کل اقامت' : 'کل اتاق · کل اقامت',
            amount,
            rate.currencyCode,
          ]),
        )
      : pack.pairs.map((pair) => [
          route,
          pack.checkIn,
          pack.checkOut,
          [pair.firstHotelName, pair.secondHotelName].join(' / '),
          '',
          'دبل',
          '',
          'کل اتاق · کل اقامت',
          pair.total,
          pack.currencyCode,
        ]);
    return [header, ...rows];
  }
  return [
    header,
    ...pack.rows.flatMap((h) =>
      h.roomRates.flatMap((room) =>
        room.occupancyRates?.length
          ? room.occupancyRates.map((rate) => [
              pack.cityName,
              rate.startsOn,
              rate.endsOnExclusive,
              h.hotelName,
              room.roomTypeName,
              rate.composition || String(rate.adults) + ' بزرگسال',
              rate.board,
              rate.amountBasis === 'PERSON_STAY'
                ? 'هر نفر · کل اقامت'
                : rate.amountBasis === 'PERSON_NIGHT'
                  ? 'هر نفر · هر شب'
                  : 'کل اتاق · هر شب',
              rate.amount,
              rate.currencyCode,
            ])
          : kinds.map((kind, index) => [
              pack.cityName,
              pack.checkIn,
              pack.checkOut,
              h.hotelName,
              room.roomTypeName,
              labels[index]!,
              '',
              'کل اتاق · هر شب',
              price(h.base, h.factors[kind], h.currency),
              h.currency,
            ]),
      ),
    ),
  ];
}
export function savedPackXlsx(pack: PackDetail | CombinedHotelRatePackV1) {
  return createReservationXlsx(savedPackRows(pack));
}
