import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  packageAmountToRial,
  publishedSaleTotals,
  type PackagePublishedSaleV1,
} from '@nora/contracts';
import type { CurrencyRateService } from '../master-data/currency-rate.service';

export type WebsiteSellRate = Awaited<
  ReturnType<CurrencyRateService['websiteSellRates']>
>[number];

export type AgencyExchange = {
  nativeRial: string;
  parts: (WebsiteSellRate & { amount: string; rial: string })[];
};

type Rooms = readonly PackagePublishedSaleV1[];
const missing = () =>
  new BadRequestException('برای این اتاق نرخ فروش معتبر ارز ثبت نشده است.');

/** Only approved, active SELL rows from the ERP website feed are eligible. */
export function validSellRates(
  rows: readonly WebsiteSellRate[],
  now = Date.now(),
) {
  const valid = new Map<string, WebsiteSellRate>();
  for (const row of rows) {
    if (
      row.rateType === 'SELL' &&
      row.quoteCurrencyCode === 'IRR' &&
      ['USD', 'EUR', 'TRY'].includes(row.currencyCode) &&
      /^\d+(?:\.\d+)?$/.test(row.rate) &&
      /[1-9]/.test(row.rate) &&
      Date.parse(row.validFrom) <= now &&
      (row.validTo === null || Date.parse(row.validTo) > now) &&
      !valid.has(row.currencyCode)
    )
      valid.set(row.currencyCode, row);
  }
  return valid;
}

/** Round each published currency subtotal per room in the same way as package
 * pricing, so an invoice equals the sum of the separately displayed rooms. */
export function agencyRoomQuote(
  rooms: Rooms,
  rates: ReturnType<typeof validSellRates>,
) {
  const subtotals = rooms.map((room) => publishedSaleTotals([room]));
  const nativePrices = publishedSaleTotals(rooms);
  const own = nativePrices.find((v) => v.currencyCode === 'IRR')?.amount ?? '0';
  const foreign = nativePrices.filter((v) => v.currencyCode !== 'IRR');
  const missingRates = foreign
    .filter((v) => !rates.has(v.currencyCode))
    .map((v) => v.currencyCode);
  if (missingRates.length)
    return { missingRates, nativePrices, amount: null, exchange: undefined };
  const parts = foreign.map(({ currencyCode, amount }) => {
    const row = rates.get(currencyCode)!;
    const rial = subtotals
      .reduce((sum, prices) => {
        const part = prices.find((p) => p.currencyCode === currencyCode);
        return (
          sum +
          (part
            ? BigInt(
                packageAmountToRial(part.amount, currencyCode, {
                  [currencyCode]: row.rate,
                }),
              )
            : 0n)
        );
      }, 0n)
      .toString();
    return {
      currencyCode,
      rateType: row.rateType,
      quoteCurrencyCode: row.quoteCurrencyCode,
      rate: row.rate,
      validFrom: row.validFrom,
      validTo: row.validTo,
      amount,
      rial,
    };
  });
  const amount = parts
    .reduce((sum, v) => sum + BigInt(v.rial), BigInt(own))
    .toString();
  const exchange: AgencyExchange | undefined = parts.length
    ? { nativeRial: own, parts }
    : undefined;
  return { missingRates, nativePrices, amount, exchange };
}

/** This argument is server-owned. The customer sends a quote ID, never a rate.
 * Confirmation replays the locked rates even after their validity window. */
export function agencyRialRooms(
  rooms: Rooms,
  exchange: AgencyExchange,
): PackagePublishedSaleV1[] {
  const rates = new Map(exchange.parts.map((p) => [p.currencyCode, p]));
  return rooms.map((room) => {
    const quote = agencyRoomQuote([room], rates);
    if (!quote.amount) throw missing();
    return { ...room, prices: [{ currencyCode: 'IRR', amount: quote.amount }] };
  });
}

export function requireAgencyRates(
  rooms: Rooms,
  prices: readonly WebsiteSellRate[],
) {
  const quote = agencyRoomQuote(rooms, validSellRates(prices));
  if (quote.missingRates.length) throw missing();
  return quote.exchange;
}

export function agencyHoldTotals(rooms: Rooms, exchange?: AgencyExchange) {
  if (!exchange) return publishedSaleTotals(rooms);
  const quote = agencyRoomQuote(rooms, validSellRates(exchange.parts));
  if (
    !quote.amount ||
    !quote.exchange ||
    quote.exchange.nativeRial !== exchange.nativeRial ||
    quote.exchange.parts.length !== exchange.parts.length ||
    quote.exchange.parts.some(
      (p, i) =>
        p.currencyCode !== exchange.parts[i]?.currencyCode ||
        p.amount !== exchange.parts[i]?.amount ||
        p.rial !== exchange.parts[i]?.rial,
    )
  )
    throw new ConflictException(
      'نرخ ارز یا مبلغ تور تغییر کرده است. دوباره استعلام بگیرید.',
    );
  return [{ currencyCode: 'IRR', amount: quote.amount }];
}
