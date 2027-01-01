import { createHash } from 'node:crypto';
import type {
  CombinedHotelQuoteV1,
  PackageTourPriceFieldV1,
} from '@nora/contracts';
import type { DatabaseService } from '../database/database.service';

function money(value: unknown) {
  const raw = String(value ?? '');
  return raw.includes('.') ? raw.replace(/0+$/, '').replace(/\.$/, '') : raw;
}
function parts(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map((p) => [p.currencyCode, money(p.sale ?? p.amount)]).sort();
}

// Compare published selling terms, never supplier cost, source IDs or flight dates.
export async function publishedRateKeys(
  database: DatabaseService,
  ids: string[],
) {
  const keys = new Map<string, string>();
  if (!ids.length) return keys;
  const rows =
    await database.client.packagePricingTourPublishedVersion.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        currencyCode: true,
        priceFields: true,
        hotelCombinations: true,
        adultFlightSale: true,
        adultFlightSaleCurrencyCode: true,
        childFlightSale: true,
        childFlightSaleCurrencyCode: true,
        businessUplift: true,
        businessUpliftCurrencyCode: true,
        commissionMode: true,
        commissionAmount: true,
        commissionPercent: true,
        commissionCurrencyCode: true,
        roomPrices: {
          select: {
            hotelRate: { select: { hotelId: true } },
            roomCode: true,
            roomTypeName: true,
            board: true,
            childAgeMin: true,
            childAgeMaxExclusive: true,
            hotelSale: true,
            packageSale: true,
            currencyCode: true,
            currencyAmounts: true,
          },
        },
      },
    });
  for (const r of rows) {
    const fields = (
      Array.isArray(r.priceFields)
        ? (r.priceFields as unknown as PackageTourPriceFieldV1[])
        : []
    )
      .map((f) =>
        JSON.stringify([
          f.kind,
          f.title,
          f.mode,
          f.currencyCode,
          money(f.amount),
          f.agencyBase,
        ]),
      )
      .sort();
    const combinations = (
      Array.isArray(r.hotelCombinations)
        ? (r.hotelCombinations as unknown as CombinedHotelQuoteV1[])
        : []
    )
      .map((q) =>
        JSON.stringify([
          q.kind,
          q.stays.map((s) => [
            s.cityId,
            s.hotelId,
            s.roomTypeId,
            s.roomCode,
            Date.parse(s.checkOut) - Date.parse(s.checkIn),
          ]),
          parts(q.prices),
          parts(q.personSale),
        ]),
      )
      .sort();
    const rooms = r.roomPrices
      .map((p) =>
        JSON.stringify([
          p.hotelRate.hotelId,
          p.roomCode,
          p.roomTypeName,
          p.board,
          p.childAgeMin,
          p.childAgeMaxExclusive,
          p.currencyCode,
          money(p.hotelSale),
          money(p.packageSale),
          parts(p.currencyAmounts),
        ]),
      )
      .sort();
    if (!rooms.length && !combinations.length) continue;
    keys.set(
      r.id,
      createHash('sha256')
        .update(
          JSON.stringify([
            r.currencyCode,
            fields,
            combinations,
            rooms,
            r.adultFlightSaleCurrencyCode,
            money(r.adultFlightSale),
            r.childFlightSaleCurrencyCode,
            money(r.childFlightSale),
            r.businessUpliftCurrencyCode,
            money(r.businessUplift),
            r.commissionMode,
            r.commissionCurrencyCode,
            money(r.commissionAmount),
            money(r.commissionPercent),
          ]),
        )
        .digest('hex'),
    );
  }
  return keys;
}
