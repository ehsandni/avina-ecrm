import { wholePrice } from './whole-price';
import {
  registeredDoublePurchase,
  type DoublePurchaseParts,
} from './registered-double-purchase';
import { posterDates } from './period-label';
import {
  hotelChildBed,
  packageRoomIdentity,
  tourPriceFields,
  type PackageTourCostGridV1,
  type PackageTourPublicationV1,
} from '@nora/contracts';
import {
  posterFlightSchedule,
  posterNoBedRate,
  posterPassengerPrice,
} from './antalya-generator-data';

export function kualaPairRoute(route: string) {
  const kuala = route.search(/کوالا|kuala/i);
  const singapore = route.search(/سنگاپور|singapore/i);
  const penang = route.search(/پنان[گک]|penang/i);
  const langkawi = route.search(/لن(?:گک?|ک)اوی|langkawi/i);
  const matches = [
    { index: singapore, name: 'سنگاپور', template: 'kuala-singapore-niyayesh' },
    { index: penang, name: 'پنانگ', template: 'kuala-penang-niyayesh' },
    { index: langkawi, name: 'لنکاوی', template: 'kuala-langkawi-niyayesh' },
  ].filter(({ index }) => index >= 0);
  const destination = matches[0];
  if (kuala < 0 || matches.length !== 1 || !destination) return null;
  return {
    order: kuala < destination.index ? ([0, 1] as const) : ([1, 0] as const),
    template: destination.template,
    title: 'کوالالامپور + ' + destination.name,
    second: destination.name,
  };
}

export function kualaPairDuration(
  kuala: number,
  nights: number,
  destination: string,
) {
  return `${kuala} شب کوالالامپور + ${nights} شب ${destination}`;
}

/** Use the saved price of each hotel pair, with the same per-passenger convention as the charter poster. */
export function kualaPairGeneratorData(
  grid: PackageTourCostGridV1,
  publication: PackageTourPublicationV1,
) {
  const first = publication.hotelCombinations?.[0];
  const route = first?.definition.registeredRate
    ? first.stays.map((stay) => ({
        name: stay.cityName ?? stay.cityId,
        nights:
          (Date.parse(stay.checkOut) - Date.parse(stay.checkIn)) / 86_400_000,
      }))
    : grid.destinationStays;
  if (route && route.length !== 2) return null;
  const pair =
    kualaPairRoute(
      route?.map((stay) => stay.name).join(' / ') ?? grid.tour.package.name,
    ) ?? kualaPairRoute(grid.tour.package.name);
  const nights = route ?? grid.tour.package.details?.destinations;
  if (!pair || nights?.length !== 2 || !publication.hotelCombinations?.length)
    return null;
  const { order } = pair;
  const rates = new Map(
    grid.purchaseBatches.flatMap((batch) =>
      batch.rows.map((row) => [row.id, row] as const),
    ),
  );
  const rows = publication.hotelCombinations.flatMap((quote) => {
    const identity = packageRoomIdentity(quote.roomCode);
    if (!identity || quote.stays.length !== 2) return [];
    const stays = order.map((index) => quote.stays[index]!);
    const rowKey =
      quote.definition.hotelGroupId ??
      JSON.stringify(stays.map((stay) => [stay.hotelId, stay.roomTypeId]));
    const beds = stays.map((stay) =>
      hotelChildBed(packageRoomIdentity(stay.roomCode)?.board ?? ''),
    );
    return [{ quote, identity, stays, rowKey, beds }];
  });
  const doubles = new Map(
    rows
      .filter(
        ({ identity }) => identity.adults === 2 && !identity.childAges.length,
      )
      .map((row) => [row.rowKey, row.quote.prices]),
  );
  const doublePurchases = new Map(
    rows
      .filter(
        ({ quote, identity }) =>
          quote.kind === 'DBL' ||
          (!quote.kind && identity.adults === 2 && !identity.childAges.length),
      )
      .map(({ quote, rowKey }) => [
        rowKey,
        registeredDoublePurchase(grid, quote),
      ]),
  );
  const groups = new Map<
    string,
    {
      hotels: {
        hotelId: string;
        hotel: string;
        room: string;
        service: string;
        city: string;
        stars: string;
      }[];
      bannerHotelKey: string;
      purchaseDoubleParts?: DoublePurchaseParts;
      prices: Record<
        string,
        { parts: ReturnType<typeof posterPassengerPrice> }
      >;
    }
  >();
  for (const { quote, identity, stays, rowKey, beds } of rows) {
    const { adults, childAges } = identity;
    const double = doubles.get(rowKey);
    let key: string, parts: ReturnType<typeof posterPassengerPrice>;
    if (quote.kind && quote.kind !== 'EXT ADL') {
      key = {
        DBL: 'double',
        SNG: 'single',
        'CHD WB': 'child',
        'CHD NB': 'small',
      }[quote.kind];
      parts =
        quote.personSale?.map((part) => ({
          ...part,
          amount: wholePrice(part.amount),
        })) ?? posterPassengerPrice(quote.prices, quote.kind === 'DBL' ? 2 : 1);
    } else if (!childAges.length && (adults === 1 || adults === 2)) {
      key = adults === 2 ? 'double' : 'single';
      parts = posterPassengerPrice(quote.prices, adults);
    } else if (
      childAges.length === 1 &&
      (adults === 0 || (adults === 2 && double))
    ) {
      if (childAges[0]!.maxExclusive <= 2) key = 'infant';
      else if (beds.includes('WITH_BED')) key = 'child';
      else if (beds.every((bed) => bed === 'WITHOUT_BED')) key = 'small';
      else continue;
      parts = posterPassengerPrice(quote.prices, 1, adults === 2 ? double : []);
    } else continue;
    const group = groups.get(rowKey) ?? {
      bannerHotelKey: JSON.stringify(
        stays.map((stay) =>
          quote.definition.hotelGroupId?.startsWith('city-')
            ? [stay.hotelId, stay.roomTypeId]
            : stay.hotelId,
        ),
      ),
      ...(quote.definition.registeredRate || doublePurchases.get(rowKey)
        ? {
            purchaseDoubleParts:
              doublePurchases.get(rowKey) ??
              registeredDoublePurchase(grid, quote) ??
              [],
          }
        : {}),
      hotels: stays.map((stay, index) => {
        const rateId = quote.definition.rooms[order[index]!]?.rateId;
        const rating =
          (rateId ? rates.get(rateId)?.starRating : undefined) ??
          [...rates.values()].find(
            (rate) => rate.hotelId === stay.hotelId && rate.starRating,
          )?.starRating;
        return {
          hotelId: stay.hotelId,
          hotel: stay.hotelName,
          room: stay.roomTypeName.toUpperCase(),
          service: '',
          city: stay.cityId,
          stars: rating ? `${rating}*` : '',
        };
      }),
      prices: {},
    };
    const previous = group.prices[key];
    if (previous && JSON.stringify(previous.parts) !== JSON.stringify(parts))
      throw Error('برای خروجی، یک ردهٔ سنی کودک برای هر نوع تخت انتخاب کنید.');
    group.prices[key] = { parts };
    groups.set(rowKey, group);
  }
  const fields = tourPriceFields(publication);
  const noBed = posterNoBedRate(fields);
  if (noBed) for (const group of groups.values()) group.prices.small ??= noBed;
  const priceKeys = ['double', 'single', 'child', 'small', 'infant'].filter(
    (key) => [...groups.values()].some((group) => group.prices[key]),
  );
  if (!priceKeys.length) return null;
  return {
    version: 3 as const,
    template: pair.template,
    sourceId: publication.id,
    title: pair.title,
    date: posterDates(grid.tour),
    duration: kualaPairDuration(
      nights[order[0]]!.nights ?? 0,
      nights[order[1]]!.nights ?? 0,
      pair.second,
    ),
    services: grid.tour.package.details?.services ?? '',
    airline:
      grid.tour.outbound.carrierName ||
      grid.tour.package.details?.airlineName ||
      '',
    adjustments: posterFlightSchedule(grid.tour),
    priceFields: fields.filter((field) =>
      ['adultFlight', 'childFlight', 'infantFlight', 'commission'].includes(
        field.kind,
      ),
    ),
    priceKeys,
    bannerPriceKey: priceKeys[0]!,
    groups: [...groups.values()],
  };
}
