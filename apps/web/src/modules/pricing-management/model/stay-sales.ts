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
          if (!total?.trim()) return [];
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
    // A manual value cannot create a category missing from this exact room.
    if (!prices[kind]?.trim()) delete prices[kind];
    else if (amount !== undefined) prices[kind] = amount;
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
  // Revalidate restored and copied selections even if only another category was edited.
  const valid = new Map<string, ReturnType<typeof pairSales>[number]>();
  for (const key of new Set(items.map((item) => item.id.slice(0, 40)))) {
    for (const rate of pairSales(...options, key, sales))
      valid.set(rate.id, rate);
  }
  const result = items
    .filter((item) => valid.has(item.id))
    .map((definition) => {
      const item = { ...definition };
      delete item.staySales;
      const kind = item.id.slice(40);
      if (
        !changed.has(item.id.slice(0, 20) + kind) &&
        !changed.has(item.id.slice(20, 40) + kind)
      )
        return item;
      const rate = valid.get(item.id)!;
      return {
        ...item,
        sales: [{ currencyCode: rate.currencyCode, amount: rate.total }],
      };
    });
  const byKey = new Map(options.flat().map((option) => [option.key, option]));
  const activeSales = Object.fromEntries(
    Object.entries(sales).filter(([id]) => {
      const kind = hotelStayPriceKinds[Number(id.slice(20))];
      return kind && byKey.get(id.slice(0, 20))?.prices[kind]?.trim();
    }),
  );
  if (result[0] && Object.keys(activeSales).length)
    return [{ ...result[0], staySales: activeSales }, ...result.slice(1)];
  return result;
}
