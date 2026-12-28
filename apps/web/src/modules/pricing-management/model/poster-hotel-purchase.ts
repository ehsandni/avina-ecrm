import type { PackageTourPublicationV1 } from '@nora/contracts';

export function hotelPurchaseParts(
  price: PackageTourPublicationV1['roomPrices'][number] | undefined,
) {
  if (!price) return [];
  const amount = price.hotelPurchase;
  if (Number(amount) > 0) return [{ amount, currencyCode: price.currencyCode }];
  return (price.currencyAmounts ?? []).flatMap((part) =>
    part.purchase && Number(part.purchase) > 0
      ? [{ amount: part.purchase, currencyCode: part.currencyCode }]
      : [],
  );
}
