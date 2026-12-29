import {
  cityRoomQuotes,
  packageAmountToRial,
  publishedSaleTotals,
  type CityMenu,
  type CitySelection,
  type CityStayPricing,
  type CombinedHotelQuoteV1,
  type PublishedCityRoom,
} from '@nora/contracts';

// The JSON columns also hold legacy arrays. Keep those shapes intact on legacy writes.
export interface CityPublication {
  version: 1;
  rooms: PublishedCityRoom[];
  quotes: CombinedHotelQuoteV1[];
  rialRates: Record<string, string> | null;
}
export function cityPublication(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const snapshot = value as CityPublication;
  if (
    snapshot.version === 1 &&
    Array.isArray(snapshot.rooms) &&
    Array.isArray(snapshot.quotes)
  )
    return snapshot;
}

export function cityDraft(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  return (value as { cityPricing?: CityStayPricing }).cityPricing;
}

export function cityMenu(
  publicationId: string,
  rooms: PublishedCityRoom[],
  rialRates?: Record<string, string> | null,
): CityMenu {
  const destinations: CityMenu['destinations'] = [];
  rooms.forEach(
    (
      {
        ordinal,
        cityName,
        cityId,
        checkIn,
        checkOut,
        hotelName,
        roomTypeName,
        board,
        sales,
        currencyCode,
      },
      index,
    ) => {
      const dest = (destinations[ordinal] ??= {
        name: cityName || cityId,
        checkIn,
        checkOut,
        options: [],
      });
      dest.options.push({
        index,
        hotelName,
        roomTypeName,
        board,
        ...(sales.DBL
          ? {
              doubleSale: {
                amount: rialRates
                  ? packageAmountToRial(sales.DBL, currencyCode, rialRates)
                  : sales.DBL,
                currencyCode: rialRates ? 'IRR' : currencyCode,
              },
            }
          : {}),
      });
    },
  );
  return { publicationId, destinations };
}

export function selectionFromCode({
  publicationId,
  roomCode,
}: {
  publicationId: string;
  roomCode: string;
}): CitySelection[] {
  try {
    const indexes = JSON.parse(roomCode)?.cityRooms;
    if (
      Array.isArray(indexes) &&
      indexes.length >= 2 &&
      indexes.length <= 10 &&
      indexes.every(Number.isSafeInteger)
    )
      return [{ publicationId, indexes }];
  } catch {
    /* Invalid identities cannot match a contract. */
  }
  return [];
}

export function quotesInRial(
  quotes: CombinedHotelQuoteV1[],
  rates: Record<string, string>,
) {
  const convert = (prices: CombinedHotelQuoteV1['prices']) =>
    publishedSaleTotals([
      {
        prices: prices.map((p) => ({
          currencyCode: 'IRR',
          amount: packageAmountToRial(p.amount, p.currencyCode, rates),
        })),
      },
    ]);
  return quotes.map((q) => ({
    ...q,
    purchase: convert(q.purchase),
    prices: convert(q.prices),
    ...(q.personSale ? { personSale: convert(q.personSale) } : {}),
  }));
}

/** Default is public. Rebuild only requested ERP combinations, from one immutable version. */
export function saleCombinations(
  value: unknown,
  publicationId: string,
  selections?: readonly CitySelection[],
) {
  if (Array.isArray(value)) return value as CombinedHotelQuoteV1[];
  const saved = cityPublication(value);
  if (!saved) return [];
  const quotes = new Map(saved.quotes.map((q) => [q.roomCode, q]));
  const seen = new Set<string>();
  for (const selection of selections ?? []) {
    if (selection.publicationId !== publicationId) continue;
    const key = JSON.stringify(selection.indexes);
    if (seen.has(key)) continue;
    seen.add(key);
    const requested = cityRoomQuotes(saved.rooms, selection.indexes);
    for (const quote of saved.rialRates
      ? quotesInRial(requested, saved.rialRates)
      : requested)
      quotes.set(quote.roomCode, quote);
  }
  return [...quotes.values()];
}

export function combinationSources(
  quotes: CombinedHotelQuoteV1[],
  rooms?: PublishedCityRoom[],
) {
  if (rooms)
    return rooms.map((room, i) => ({
      hotelRateId: room.rateId,
      combinationKey: 'city-source-' + i,
      ordinal: room.ordinal + 1,
    }));
  return quotes.flatMap((q) =>
    q.definition.rooms.map((room, i) => ({
      hotelRateId: room.rateId,
      combinationKey: q.definition.id,
      ordinal: i + 1,
    })),
  );
}
