import {
  hotelStayPriceKinds,
  independentPairRates,
  type IndependentStayOption,
  type CombinedHotelPackageV1,
  type PackageTourHotelPurchaseBatchV1,
} from '@nora/contracts';

export type StaySales = Record<string, string>;

export function stayBatch(
  batch: PackageTourHotelPurchaseBatchV1,
  options: IndependentStayOption[],
): PackageTourHotelPurchaseBatchV1 {
  return {
    ...batch,
    registeredHotelRates: {
      version: batch.registeredHotelRates!.version,
      rates: options.flatMap((option) =>
        hotelStayPriceKinds.flatMap((kind, i) => {
          const total = option.prices[kind];
          if (total === undefined) return [];
          return [
            {
              id: option.key + i,
              hotelGroupId: option.key,
              kind,
              total,
              currencyCode: option.currencyCode,
              stays: [{ ...option, roomCode: kind }],
            },
          ];
        }),
      ),
    },
  };
}

export function saleOption(o: IndependentStayOption, sales: StaySales) {
  const prices = { ...o.prices };
  hotelStayPriceKinds.forEach((kind, i) => {
    const amount = sales[o.key + i];
    if (prices[kind] !== undefined && amount !== undefined)
      prices[kind] = amount;
  });
  return { ...o, prices };
}

export function pairSales(
  first: IndependentStayOption[],
  second: IndependentStayOption[],
  id: string,
  sales: StaySales,
) {
  const a = first.find((o) => o.key === id.slice(0, 20));
  const b = second.find((o) => o.key === id.slice(20, 40));
  if (!a || !b) return [];
  return independentPairRates(saleOption(a, sales), saleOption(b, sales));
}

// Retain existing manual pair prices until a contributing stay of the same kind changes.
export function updatePairSales(
  options: [IndependentStayOption[], IndependentStayOption[]],
  items: CombinedHotelPackageV1[],
  sales: StaySales,
  changed: Set<string>,
) {
  const result = items.map((definition) => {
    const item = { ...definition };
    delete item.staySales;
    const kind = item.id.slice(40);
    if (
      !changed.has(item.id.slice(0, 20) + kind) &&
      !changed.has(item.id.slice(20, 40) + kind)
    )
      return item;
    const rate = pairSales(...options, item.id, sales).find(
      (r) => r.id === item.id,
    );
    return rate
      ? {
          ...item,
          sales: [{ currencyCode: rate.currencyCode, amount: rate.total }],
        }
      : item;
  });
  if (result[0] && Object.keys(sales).length)
    return [{ ...result[0], staySales: sales }, ...result.slice(1)];
  return result;
}
