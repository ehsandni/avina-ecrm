import {
  packageRoomIdentity,
  childTariffBaseBoard,
  calculateTourRoom,
  packageChildFare,
  tourPriceFields,
  tourPriceFieldValues,
  publishedSaleTotals,
  type PackageTourCostGridV1,
  type PackageTourHotelPurchaseBatchV1,
  type PackageTourPublicationV1,
} from '@nora/contracts';

type Parts = { currencyCode: string; amount: string }[];
export function posterNoBedRate(fields: ReturnType<typeof tourPriceFields>) {
  const field = fields.find((item) => item.kind === 'childNoBed');
  return field?.amount
    ? { parts: [{ currencyCode: field.currencyCode, amount: field.amount }] }
    : undefined;
}
export function posterPassengerPrice(
  parts: Parts,
  divisor = 1,
  base: Parts = [],
): Parts {
  const sums = new Map<string, bigint>();
  for (const [items, sign] of [
    [parts, 1n],
    [base, -1n],
  ] as const)
    for (const item of items) {
      const precision = item.currencyCode === 'IRR' ? 0 : 2;
      const [whole, fraction = ''] = item.amount.split('.');
      const units =
        BigInt(whole!) * 10n ** BigInt(precision) +
        BigInt(fraction.padEnd(precision, '0') || '0');
      sums.set(
        item.currencyCode,
        (sums.get(item.currencyCode) || 0n) + units * sign,
      );
    }
  return [...sums].map(([currencyCode, units]) => {
    if (units < 0n) throw Error('قیمت فروش معتبر نیست.');
    const n = (units + BigInt(Math.floor(divisor / 2))) / BigInt(divisor);
    const precision = currencyCode === 'IRR' ? 0 : 2,
      scale = 10n ** BigInt(precision);
    return {
      currencyCode,
      amount:
        String(n / scale) +
        (precision ? '.' + String(n % scale).padStart(precision, '0') : ''),
    };
  });
}

export function antalyaFlightSchedule(
  ...legs: (
    Pick<PackageTourCostGridV1['tour']['outbound'], 'departureAt'> | undefined
  )[]
) {
  const format = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return legs
    .map((leg) => {
      const instant = new Date(leg?.departureAt ?? '');
      return Number.isNaN(instant.getTime()) ? '' : format.format(instant);
    })
    .join('\n')
    .trimEnd();
}

/** Final traveler fares from the published hotel-only amounts and flight footer. */
export function antalyaGeneratorData(
  grid: PackageTourCostGridV1,
  batch: PackageTourHotelPurchaseBatchV1,
  publication: PackageTourPublicationV1,
  template: 'antalya-niyayesh' | 'kuala-niyayesh' = 'antalya-niyayesh',
) {
  const kuala = template === 'kuala-niyayesh';
  const fields = tourPriceFields(publication),
    values = tourPriceFieldValues(fields);
  const groups = new Map<
    string,
    {
      hotels: {
        hotel: string;
        room: string;
        service: string;
        city: string;
        stars: string;
      }[];
      prices: Record<string, { parts: Parts }>;
    }
  >();
  const entries = publication.roomPrices.flatMap((price) => {
    const room = packageRoomIdentity(price.roomCode);
    const row = batch.rows.find((row) => row.id === price.hotelRateId);
    if (
      !room ||
      !row ||
      !price.currencyAmounts?.length ||
      !publication.selectedHotelRateIds?.includes(row.id)
    )
      return [];
    const key = JSON.stringify([
      row.id,
      room.roomTypeId,
      childTariffBaseBoard(room.board),
    ]);
    const fare =
      price.currencyAmounts[0]?.childFare ??
      packageChildFare(
        room,
        row.roomRates?.find((r) => r.roomTypeId === room.roomTypeId)
          ?.occupancyRates ?? [],
        price.currencyCode,
        grid.tour.startsOn,
        grid.tour.endsOn,
      );
    const parts = price.currencyAmounts.map((part) => ({
      currencyCode: part.currencyCode,
      amount: part.sale,
    }));
    if (
      !kuala &&
      price.currencyAmounts.every((part) => part.priceBasis === 'HOTEL_ONLY')
    ) {
      const airfare = calculateTourRoom({
        basePerNight: '0',
        factor: '1',
        nights: 1,
        hotelCurrency: publication.currencyCode,
        childSupplement: room.adults === 0,
        adults: room.adults + room.childAges.filter((a) => a.min >= 12).length,
        children:
          fare === 'WITHOUT_BED_FLIGHT_INCLUDED'
            ? 0
            : room.childAges.filter((a) => a.min >= 2 && a.maxExclusive <= 12)
                .length,
        infants: room.childAges.filter((a) => a.maxExclusive <= 2).length,
        infantFlight: fields.find((field) => field.kind === 'infantFlight'),
        adultFlight: {
          amount: values.adultFlightSale,
          currencyCode: values.adultFlightSaleCurrencyCode,
        },
        childFlight: {
          amount: values.childFlightSale,
          currencyCode: values.childFlightSaleCurrencyCode,
        },
        businessUplift: {
          amount: values.businessUplift,
          currencyCode: values.businessUpliftCurrencyCode,
        },
        businessCabin:
          grid.tour.outbound.cabinClassCode === 'BUSINESS' ||
          grid.tour.returning?.cabinClassCode === 'BUSINESS',
        commissionPercent: '0',
        adjustment: { mode: 'percent', direction: 'increase', value: '0' },
      }).currencyAmounts.map((part) => ({
        currencyCode: part.currencyCode,
        amount: part.sale,
      }));
      return [
        {
          price,
          room,
          row,
          key,
          fare,
          parts: publishedSaleTotals([{ prices: parts }, { prices: airfare }]),
        },
      ];
    }
    return [{ price, room, row, key, fare, parts }];
  });
  const doubles = new Map(
    entries
      .filter((e) => e.room.adults === 2 && !e.room.childAges.length)
      .map((e) => [e.key, e]),
  );
  for (const entry of entries) {
    const { price, room, row, key, fare, parts } = entry;
    const base = doubles.get(key);
    let kind: string, amounts: Parts;
    if (!room.childAges.length && [1, 2].includes(room.adults)) {
      kind = room.adults === 2 ? 'double' : 'single';
      amounts = posterPassengerPrice(parts, room.adults);
    } else if (!room.childAges.length && room.adults === 3 && base) {
      kind = 'extra';
      amounts = posterPassengerPrice(parts, 1, base.parts);
    } else if (
      room.childAges.length === 1 &&
      [0, 2].includes(room.adults) &&
      (room.adults === 0 || base)
    ) {
      kind =
        room.childAges[0]!.maxExclusive <= 2
          ? 'infant'
          : fare === 'WITH_BED'
            ? 'child'
            : fare === 'WITHOUT_BED' || fare === 'WITHOUT_BED_FLIGHT_INCLUDED'
              ? 'small'
              : '';
      if (!kind) continue;
      amounts = posterPassengerPrice(
        parts,
        1,
        room.adults === 2 ? base!.parts : [],
      );
    } else continue;
    const group = groups.get(key) ?? {
      hotels: [
        {
          hotel: row.hotelName,
          city: row.sourceDestination ?? '',
          stars:
            (kuala
              ? (price.board || room.board)
                  .match(/^\s*[1-5]\s*\*/)?.[0]
                  .replace(/\s/g, '')
              : '') ||
            (row.starRating &&
            (kuala || !/^\d+\*/.test(price.board || room.board))
              ? row.starRating + '*'
              : ''),
          room: price.roomTypeName ?? '',
          service: childTariffBaseBoard(price.board || room.board),
        },
      ],
      prices: {},
    };
    if (group.prices[kind])
      throw Error('برای خروجی، یک ردهٔ سنی کودک برای هر نوع تخت انتخاب کنید.');
    group.prices[kind] = { parts: amounts };
    groups.set(key, group);
  }
  if (!groups.size)
    throw Error('قیمت فروش معتبر و منتشرشده برای بنر وجود ندارد.');
  const noBed = kuala ? posterNoBedRate(fields) : undefined;
  if (noBed) for (const group of groups.values()) group.prices.small ??= noBed;
  const priceKeys = [
    'double',
    'single',
    'extra',
    'child',
    'small',
    'infant',
  ].filter((key) => [...groups.values()].some((group) => group.prices[key]));
  return {
    version: 3 as const,
    template,
    tableOutput: true,
    priceKeys,
    bannerPriceKey: priceKeys[0]!,
    sourceId: publication.id,
    title: kuala ? 'کوالالامپور' : 'آنتالیا',
    date: grid.tour.startsOn + ' — ' + grid.tour.endsOn,
    duration: grid.nights + ' شب',
    services: grid.tour.package.details?.services ?? '',
    notes: '',
    adjustments: antalyaFlightSchedule(grid.tour.outbound, grid.tour.returning),
    ...(kuala
      ? {
          airline:
            grid.tour.outbound.carrierName ||
            grid.tour.package.details?.airlineName ||
            '',
        }
      : {}),
    priceFields: fields.filter(
      (field) =>
        field.kind === 'commission' ||
        (kuala && ['adultFlight', 'childFlight'].includes(field.kind)) ||
        (field.kind === 'infantFlight' &&
          publication.priceFields !== undefined) ||
        (field.kind === 'childNoBed' &&
          field.currencyCode === 'IRR' &&
          /[1-9]/.test(field.amount)),
    ),
    groups: [...groups.values()],
  };
}
