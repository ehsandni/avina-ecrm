import type { PackageTourCostGridV1 } from './index';
import type {
  CombinedHotelQuoteV1,
  CombinedHotelStayV1,
} from './combined-hotels';
import { tourStayPeriods } from '../travel/tours';
import { matchesFlexibleHotelStay } from './hotel-shared-period';
import {
  hotelStayPriceKinds,
  hotelStayPriceAdults,
  hotelStayPriceChildAges,
  validCombinedPersonPrices,
  type HotelStayPersonPrices,
  type HotelStayPriceKind,
} from './combined-hotel-rate-packs';
import { childTariffBoard, packageRoomCode } from './room-compositions';
import { publishedSaleTotals } from './published-sale-quote';

export interface CityStayPricing {
  rooms: { key: string; sales: HotelStayPersonPrices }[];
  /** One source key per destination, in actual arrival order. Only these go online. */
  pairs: string[][];
}
export interface CityStayOption extends Omit<CombinedHotelStayV1, 'roomCode'> {
  key: string;
  cityName: string;
  ordinal: number;
  rateId: string;
  batchId: string;
  brokerName: string;
  board: string;
  currencyCode: string;
  purchase: HotelStayPersonPrices;
}
export type PublishedCityRoom = CityStayOption & {
  sales: HotelStayPersonPrices;
};
export interface CityMenu {
  publicationId: string;
  destinations: {
    name: string;
    checkIn: string;
    checkOut: string;
    options: {
      index: number;
      hotelName: string;
      roomTypeName: string;
      board: string;
      doubleSale?: { amount: string; currencyCode: string };
    }[];
  }[];
}
export interface CitySelection {
  publicationId: string;
  indexes: number[];
}

export function cityStayOptions(grid: PackageTourCostGridV1): CityStayOption[] {
  const { tour } = grid;
  if (
    !tour.package.details?.isCombined ||
    !tour.package.details.destinations?.length
  )
    return [];
  const stays = tourStayPeriods(
    tour.package,
    tour.startsOn,
    tour.endsOn,
    tour.outbound?.destinationId,
  );
  if (stays.length < 2 || stays.at(-1)?.checkOut !== tour.endsOn) return [];
  const result = new Map<string, CityStayOption>();
  stays.forEach((stay, ordinal) => {
    for (const batch of grid.purchaseBatches) {
      if (
        batch.registeredHotelRates ||
        batch.branchId !== tour.branchId ||
        batch.cityId !== stay.cityId ||
        (batch.tourDepartureId && batch.tourDepartureId !== tour.id) ||
        (batch.flexibleNights != null
          ? !matchesFlexibleHotelStay(
              batch.checkIn,
              batch.checkOut,
              batch.flexibleNights,
              stay.checkIn,
              stay.checkOut,
            )
          : batch.checkIn !== stay.checkIn || batch.checkOut !== stay.checkOut)
      )
        continue;
      for (const row of batch.rows)
        for (const room of row.roomRates) {
          const currencyCode = row.currencyCode ?? batch.currencyCode;
          const byBoard = new Map<string, HotelStayPersonPrices>();
          for (const rate of room.occupancyRates ?? []) {
            const kind = hotelStayPriceKinds.find(
              (k) => k === rate.composition,
            );
            if (
              !kind ||
              rate.amountBasis !== 'PERSON_STAY' ||
              !rate.exactStay ||
              rate.startsOn !== stay.checkIn ||
              rate.endsOnExclusive !== stay.checkOut ||
              rate.currencyCode !== currencyCode ||
              rate.adults !== hotelStayPriceAdults[kind] ||
              rate.childAges.length !== hotelStayPriceChildAges(kind).length ||
              rate.childAges.some(
                (a, i) =>
                  a.min !== hotelStayPriceChildAges(kind)[i]?.min ||
                  a.maxExclusive !==
                    hotelStayPriceChildAges(kind)[i]?.maxExclusive,
              )
            )
              continue;
            const prices = byBoard.get(rate.board) ?? {};
            prices[kind] =
              prices[kind] === undefined || prices[kind] === rate.amount
                ? rate.amount
                : '';
            byBoard.set(rate.board, prices);
          }
          for (const [board, purchase] of byBoard) {
            if (!validCombinedPersonPrices(purchase, currencyCode)) continue;
            const key = JSON.stringify([
              ordinal,
              row.id,
              room.roomTypeId,
              board,
            ]);
            result.set(key, {
              key,
              ordinal,
              rateId: row.id,
              batchId: batch.id,
              brokerName: row.brokerName,
              board,
              currencyCode,
              purchase,
              hotelId: row.hotelId,
              hotelName: row.hotelName,
              roomTypeId: room.roomTypeId,
              roomTypeName: room.roomTypeName,
              cityId: stay.cityId,
              cityName: grid.destinationStays?.[ordinal]?.name ?? stay.cityId,
              checkIn: stay.checkIn,
              checkOut: stay.checkOut,
            });
          }
        }
    }
  });
  return [...result.values()];
}

export function initialCityPricing(options: CityStayOption[]): CityStayPricing {
  return {
    rooms: options.map(({ key, purchase }) => ({
      key,
      sales: { ...purchase },
    })),
    pairs: [],
  };
}

export function cityRoomQuotes(
  rooms: readonly PublishedCityRoom[],
  indexes: number[],
): CombinedHotelQuoteV1[] {
  if (
    !Array.isArray(indexes) ||
    indexes.length < 2 ||
    indexes.length !== 1 + Math.max(...rooms.map((room) => room.ordinal))
  )
    return [];
  const selected: PublishedCityRoom[] = [];
  for (const [ordinal, index] of indexes.entries()) {
    const room = rooms[index];
    if (!Number.isInteger(index) || !room || room.ordinal !== ordinal)
      return [];
    selected.push(room);
  }
  const group = 'city-' + indexes.join('-');
  const shared = (kind: HotelStayPriceKind) =>
    selected.every((room) => room.sales[kind] !== undefined);
  return hotelStayPriceKinds.flatMap((kind) => {
    if (!shared(kind) || (!shared('DBL') && kind !== 'SNG')) return [];
    const amount = (basis: 'purchase' | 'sales', k: HotelStayPriceKind) =>
      publishedSaleTotals(
        selected.map((r) => ({
          prices: [{ currencyCode: r.currencyCode, amount: r[basis][k]! }],
        })),
      );
    const total = (basis: 'purchase' | 'sales') => {
      const part = { prices: amount(basis, kind) };
      if (kind === 'DBL') return publishedSaleTotals([part, part]);
      if (kind === 'EXT ADL') {
        const double = { prices: amount(basis, 'DBL') };
        return publishedSaleTotals([double, double, part]);
      }
      return part.prices;
    };
    const stays = selected.map(
      ({
        hotelId,
        hotelName,
        roomTypeName,
        roomTypeId,
        cityId,
        cityName,
        checkIn,
        checkOut,
        board,
      }) => ({
        hotelId,
        hotelName,
        roomTypeId,
        roomTypeName,
        cityId,
        cityName,
        checkIn,
        checkOut,
        roomCode: packageRoomCode({
          roomTypeId,
          adults: hotelStayPriceAdults[kind],
          childAges: hotelStayPriceChildAges(kind),
          board: childTariffBoard(board, kind),
        }),
      }),
    );
    const id = group + '-' + kind.replace(' ', '-');
    return [
      {
        definition: {
          id,
          hotelGroupId: group,
          rooms: selected.map((room, i) => ({
            rateId: room.rateId,
            roomCode: stays[i]!.roomCode,
          })),
        },
        roomCode: JSON.stringify({
          combined: 1,
          id,
          cityRooms: indexes,
          identity: stays[0]!.roomCode,
        }),
        stays,
        kind,
        personSale: amount('sales', kind),
        purchase: total('purchase'),
        prices: total('sales'),
      },
    ];
  });
}

/** Resolve every reference from the current authorized purchase grid. Never trust client costs or itinerary. */
export function resolveCityPricing(
  options: CityStayOption[],
  cityCount: number,
  input: CityStayPricing,
) {
  if (
    !Array.isArray(input?.rooms) ||
    !input.rooms.length ||
    input.rooms.length > 2000 ||
    !Array.isArray(input.pairs) ||
    input.pairs.length > 100 ||
    cityCount < 2
  )
    throw Error('نرخ‌های هر مقصد را بررسی کنید.');
  const available = new Map(options.map((o) => [o.key, o]));
  const indices = new Map<string, number>();
  const rooms = input.rooms.map((item, i) => {
    const option = available.get(item?.key);
    if (!option || indices.has(item.key))
      throw Error(
        'نرخ هتل تغییر کرده یا تکراری است. نرخ‌های هر شهر را دوباره بررسی کنید.',
      );
    const sales = item.sales;
    if (
      !sales ||
      typeof sales !== 'object' ||
      Array.isArray(sales) ||
      Object.keys(sales).length !== Object.keys(option.purchase).length ||
      hotelStayPriceKinds.some(
        (k) => option.purchase[k] !== undefined && typeof sales[k] !== 'string',
      ) ||
      !validCombinedPersonPrices(sales, option.currencyCode)
    )
      throw Error(
        'قیمت فروش اتاق ' +
          option.roomTypeName +
          ' در ' +
          option.hotelName +
          ' معتبر نیست.',
      );
    indices.set(item.key, i);
    return { ...option, sales };
  });
  if (new Set(rooms.map((r) => r.ordinal)).size !== cityCount)
    throw Error('برای هر مقصد حداقل یک هتل و نوع اتاق انتخاب کنید.');
  if (!input.pairs.length)
    throw Error('حداقل یک ترکیب برای بنر و سایت اضافه کنید.');
  const seen = new Set<string>();
  const quotes = input.pairs.flatMap((pair) => {
    if (!Array.isArray(pair) || pair.length !== cityCount)
      throw Error('برای هر مقصد یک اتاق انتخاب کنید.');
    const indexes = pair.map((key) => indices.get(key) ?? -1);
    const fares = cityRoomQuotes(rooms, indexes);
    if (!fares.length)
      throw Error('برای هر مقصد اتاقی با تعرفهٔ مشترک انتخاب کنید.');
    const key = JSON.stringify(
      fares[0]!.stays.map((s) => [s.hotelId, s.roomTypeId]),
    );
    if (seen.has(key)) throw Error('این ترکیب هتل و اتاق تکراری است.');
    seen.add(key);
    return fares;
  });
  return { rooms, quotes };
}
