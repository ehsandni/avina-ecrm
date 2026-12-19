import type {
  CombinedHotelQuoteV1,
  PackageTourCostGridV1,
} from '@nora/contracts';
import { posterPassengerPrice } from './antalya-generator-data';

export type DoublePurchaseParts = { amount: string; currencyCode: string }[];

/** Resolve the same per-person purchase used in the registered price table. */
export function registeredDoublePurchase(
  grid: PackageTourCostGridV1,
  quote: CombinedHotelQuoteV1,
): DoublePurchaseParts | undefined {
  const ref = quote.definition.registeredRate;
  if (!ref) return undefined;
  const source = grid.purchaseBatches.find(
    (batch) => batch.id === ref.packId,
  )?.registeredHotelRates;
  if (source?.version === ref.version) {
    const current = source.rates.find((rate) => rate.id === ref.rateId);
    const groupId = quote.definition.hotelGroupId ?? current?.hotelGroupId;
    const double = source.rates.find(
      (rate) =>
        rate.kind === 'DBL' &&
        (groupId ? rate.hotelGroupId === groupId : rate.id === ref.rateId),
    );
    if (double)
      return [{ amount: double.total, currencyCode: double.currencyCode }];
  }
  // Archived publications retain the purchase total for their two adults.
  return quote.kind === 'DBL' && quote.purchase?.length
    ? posterPassengerPrice(quote.purchase, 2)
    : [];
}
