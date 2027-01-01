import { tourHotelCheckIn } from '@nora/contracts';
import { BadRequestException } from '@nestjs/common';
import {
  packageRoomCode,
  publishedSaleTotals,
  type FloatingTourMoney,
  type FloatingTourSaleRow,
  type PackagePublishedSaleV1,
  type TourDepartureV1,
} from '@nora/contracts';
import { floatingHotelKey } from './floating-tour-import';

export type CharterExcelSale = Omit<PackagePublishedSaleV1, 'publicationId'>;
export type CharterExcelHotel = {
  id: string;
  name: string;
  englishName: string;
  cityId: string;
  roomTypes: { id: string; name: string; code: string }[];
};

export function usesCharterTickets(tour: TourDepartureV1) {
  return (
    !tour.package.details?.isFloating &&
    tour.outbound.supplyType === 'COMPANY' &&
    (!tour.returnOfferId || tour.returning?.supplyType === 'COMPANY')
  );
}

const components = (money: readonly FloatingTourMoney[]) => ({
  prices: money.map(({ currency, amount }) => ({
    currencyCode: currency,
    amount,
  })),
});

/** The workbook is per traveler. The existing Sales catalog matches a whole room. */
export function charterExcelSales(
  rows: readonly FloatingTourSaleRow[],
  tour: TourDepartureV1,
  hotels: readonly CharterExcelHotel[],
): CharterExcelSale[] {
  return rows.flatMap((row) => {
    const fail = (reason: string): never => {
      throw new BadRequestException(
        `Row ${row.sourceRows.join(', ')}: ${reason}`,
      );
    };
    if (row.startsOn !== tour.startsOn || row.endsOn !== tour.endsOn)
      fail('تاریخ اکسل باید با نوبت چارتر انتخاب‌شده یکی باشد.');
    if (
      !row.stays.length ||
      row.stays.some(
        (stay) => !Number.isInteger(stay.nights) || stay.nights < 1,
      ) ||
      row.stays.reduce((sum, stay) => sum + stay.nights, 0) !==
        (Date.parse(tour.endsOn) - Date.parse(tourHotelCheckIn(tour))) /
          86400000
    )
      fail('جمع شب‌های اقامت با نوبت چارتر مطابقت ندارد.');
    let cursor = tourHotelCheckIn(tour);
    const stays = row.stays.map((stay) => {
      const period = {
        checkIn: cursor,
        checkOut: new Date(
          Date.parse(cursor + 'T00:00:00Z') + stay.nights * 86400000,
        )
          .toISOString()
          .slice(0, 10),
      };
      cursor = period.checkOut;
      const hotel = hotels.find((hotel) => hotel.id === stay.hotelId);
      if (!hotel || hotel.cityId !== stay.cityId) fail('شهر هتل معتبر نیست.');
      const key = floatingHotelKey(stay.room);
      const namedMatches =
        hotel?.roomTypes.filter(
          (room) =>
            floatingHotelKey(room.name) === key ||
            floatingHotelKey(room.code) === key,
        ) ?? [];
      const coded = namedMatches.filter(
        (room) =>
          floatingHotelKey(room.code.replace(/[_-]+/g, ' ')) === key ||
          floatingHotelKey(room.code) === key,
      );
      const matches = coded.length === 1 ? coded : namedMatches;
      if (matches.length !== 1)
        fail(
          `نوع اتاق «${stay.room}» برای هتل «${stay.hotelName}» پیدا نشد یا مبهم است.`,
        );
      return {
        hotelId: stay.hotelId,
        hotelName: stay.hotelName,
        cityId: stay.cityId,
        checkIn: period.checkIn,
        checkOut: period.checkOut,
        roomTypeId: matches[0]!.id,
        roomTypeName: matches[0]!.name,
        board: stay.service,
      };
    });
    const { double, single, extra, childBed, childNoBed, infant } = row.prices;
    if (!double?.length && [extra, childBed, childNoBed, infant].some(Boolean))
      fail('برای قیمت نفر اضافه، کودک یا نوزاد، قیمت دوتخته لازم است.');
    const quote = (
      adults: number,
      money: FloatingTourMoney[][],
      band?:
        | { min: number; maxExclusive: number }
        | { min: number; maxExclusive: number }[],
      label?: string,
    ): CharterExcelSale => {
      const roomStays = stays.map(({ board, ...stay }) => ({
        ...stay,
        roomCode: packageRoomCode({
          roomTypeId: stay.roomTypeId,
          adults,
          childAges: Array.isArray(band) ? band : band ? [band] : [],
          board: [board, label].filter(Boolean).join(' · ').slice(0, 120),
        }),
      }));
      const [first] = roomStays;
      const roomCode =
        roomStays.length === 1
          ? first!.roomCode
          : JSON.stringify({
              combined: 1,
              identity: first!.roomCode,
              stays: roomStays.map((stay) => [stay.hotelId, stay.roomTypeId]),
            });
      let prices: CharterExcelSale['prices'];
      try {
        prices = publishedSaleTotals(money.map(components));
      } catch (error) {
        return fail(
          error instanceof Error ? error.message : 'قیمت فروش معتبر نیست.',
        );
      }
      return {
        hotelId: first!.hotelId,
        hotelName: first!.hotelName,
        checkIn: first!.checkIn,
        checkOut: first!.checkOut,
        roomCode,
        roomTypeName: [
          stays.map((stay) => stay.roomTypeName).join(' / '),
          label,
        ]
          .filter(Boolean)
          .join(' · '),
        ...(roomStays.length > 1 ? { stays: roomStays } : {}),
        prices,
      };
    };
    const mixed: CharterExcelSale[] = [];
    if (double) {
      const addons = [
        { money: extra, label: '', band: undefined },
        {
          money: childBed,
          label: 'کودک با تخت',
          band: { min: 2, maxExclusive: 12 },
        },
        {
          money: childNoBed,
          label: 'کودک بدون تخت',
          band: { min: 2, maxExclusive: 6 },
        },
        { money: infant, label: 'نوزاد', band: { min: 0, maxExclusive: 2 } },
      ];
      for (let mask = 1; mask < 16; mask++) {
        const selected = addons.filter((_, index) => mask & (1 << index));
        if (selected.length < 2 || selected.some((item) => !item.money?.length))
          continue;
        mixed.push(
          quote(
            mask & 1 ? 3 : 2,
            [double, double, ...selected.map((item) => item.money!)],
            selected.flatMap((item) => (item.band ? [item.band] : [])),
            selected
              .map((item) => item.label)
              .filter(Boolean)
              .join(' + '),
          ),
        );
      }
    }
    return [
      ...(single ? [quote(1, [single])] : []),
      ...(double ? [quote(2, [double, double])] : []),
      ...(double && extra ? [quote(3, [double, double, extra])] : []),
      ...(double && childBed
        ? [
            quote(
              2,
              [double, double, childBed],
              { min: 2, maxExclusive: 12 },
              'کودک با تخت',
            ),
          ]
        : []),
      ...(double && childNoBed
        ? [
            quote(
              2,
              [double, double, childNoBed],
              { min: 2, maxExclusive: 6 },
              'کودک بدون تخت',
            ),
          ]
        : []),
      ...(double && infant
        ? [
            quote(
              2,
              [double, double, infant],
              { min: 0, maxExclusive: 2 },
              'نوزاد',
            ),
          ]
        : []),
      ...mixed,
    ];
  });
}
