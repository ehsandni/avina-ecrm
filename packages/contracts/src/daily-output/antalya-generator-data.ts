import { tourHotelCheckIn } from '../travel/tours';
import { packageHotelNights } from './package-hotel-nights';
import { hotelPurchaseParts } from './poster-hotel-purchase';
import { periodLabel, posterDates } from './period-label';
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
} from '../index';

export function antalyaArea(
  row: Pick<
    PackageTourHotelPurchaseBatchV1['rows'][number],
    'sourceDestination' | 'hotelAddress' | 'hotelName'
  >,
) {
  const regions = [
    ['Kemer', /\bkemer\b|کمر|کِمِر/iu],
    ['Lara', /\blara\b|لارا/iu],
    ['Belek', /\bbelek\b|بلک/iu],
    ['Lara', /\bkundu\b|کوندو/iu],
    ['Side', /\bside\b|سیده/iu],
    ['Alanya', /\balanya\b|آلانیا/iu],
    ['Beldibi', /\bbeldibi\b|بلدیبی/iu],
    ['Göynük', /\bg[öo]yn[üu]k\b|گوینوک/iu],
    ['Tekirova', /\btekirova\b|تکیرووا/iu],
  ] as const;
  const source = row.sourceDestination?.trim() ?? '';
  for (const text of [source, row.hotelAddress ?? '', row.hotelName]) {
    const region = regions.find(([, pattern]) => pattern.test(text));
    if (region) return region[0];
  }
  return /^(?:antalya|[اآ]نتالیا)$/iu.test(source) ? '' : source;
}

type Parts = { currencyCode: string; amount: string }[];
type PosterPrice = { parts: Parts; includedChildFlightIrr?: string };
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
    const scale =
      10n ** BigInt(currencyCode === 'IRR' ? 0 : 2) * BigInt(divisor);
    return { currencyCode, amount: String((units + scale - 1n) / scale) };
  });
}

export function posterFlightSchedule(tour: PackageTourCostGridV1['tour']) {
  const outbound = periodLabel(tour);
  return outbound
    ? outbound + '\n' + periodLabel(tour, 'endsOn')
    : antalyaFlightSchedule(tour.outbound, tour.returning);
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
  template = 'antalya-niyayesh',
) {
  const kuala = template === 'kuala-niyayesh';
  const antalya = template === 'antalya-niyayesh';
  const fields = tourPriceFields(publication),
    values = tourPriceFieldValues(fields);
  const groups = new Map<
    string,
    {
      bannerHotelKey: string;
      purchaseDoubleParts: ReturnType<typeof hotelPurchaseParts>;
      hotels: {
        hotel: string;
        hotelId: string;
        eventKind?: 'CHRISTMAS' | 'HALLOWEEN';
        room: string;
        service: string;
        city: string;
        stars: string;
      }[];
      prices: Record<string, PosterPrice>;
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
        tourHotelCheckIn(grid.tour),
        grid.tour.endsOn,
      );
    const parts = price.currencyAmounts.map((part) => ({
      currencyCode: part.currencyCode,
      amount: part.sale,
    }));
    if (
      antalya &&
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
          grid.tour.outbound?.cabinClassCode === 'BUSINESS' ||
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
  type PriceGroup = NonNullable<ReturnType<typeof groups.get>>;
  const alternateChildRates: {
    key: string;
    kind: string;
    hotel: PriceGroup['hotels'][number];
    price: PosterPrice;
  }[] = [];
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
    const group: PriceGroup = groups.get(key) ?? {
      bannerHotelKey: row.hotelId || row.hotelName,
      purchaseDoubleParts: hotelPurchaseParts(base?.price ?? price),
      hotels: [
        {
          hotel: row.hotelName,
          hotelId: row.hotelId,
          ...(publication.hotelEvent?.hotelRateIds.includes(row.id)
            ? { eventKind: publication.hotelEvent.kind }
            : {}),
          city: antalya ? antalyaArea(row) : (row.sourceDestination ?? ''),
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
    const posterPrice: PosterPrice = { parts: amounts };
    if (
      antalya &&
      kind === 'small' &&
      fare === 'WITHOUT_BED' &&
      values.childFlightSaleCurrencyCode === 'IRR' &&
      /^[1-9]\d*$/.test(values.childFlightSale) &&
      price.currencyAmounts?.every((part) => part.priceBasis === 'HOTEL_ONLY')
    )
      posterPrice.includedChildFlightIrr = values.childFlightSale;
    const previousPrice = group.prices[kind];
    if (previousPrice) {
      if (JSON.stringify(previousPrice) === JSON.stringify(posterPrice))
        continue;
      const age = room.childAges[0];
      if (!age)
        throw Error('برای این هتل بیش از یک نرخ با ترکیب یکسان ثبت شده است.');
      const hotel = group.hotels[0]!;
      const range = `${age.min}–<${age.maxExclusive}`;
      alternateChildRates.push({
        key,
        kind,
        price: posterPrice,
        hotel: { ...hotel, hotel: `${hotel.hotel} (${range})` },
      });
      continue;
    }
    group.prices[kind] = posterPrice;
    groups.set(key, group);
  }
  const outputGroups = [...groups].flatMap(([key, group]) => [
    group,
    ...alternateChildRates
      .filter((rate) => rate.key === key)
      .map((rate) => ({
        ...group,
        hotels: [rate.hotel],
        prices: { ...group.prices, [rate.kind]: rate.price },
      })),
  ]);
  if (!groups.size)
    throw Error('قیمت فروش معتبر و منتشرشده برای بنر وجود ندارد.');
  const noBed = kuala ? posterNoBedRate(fields) : undefined;
  if (noBed) for (const group of outputGroups) group.prices.small ??= noBed;
  const priceKeys = [
    'double',
    'single',
    'extra',
    'child',
    'small',
    'infant',
  ].filter((key) => outputGroups.some((group) => group.prices[key]));
  return {
    version: 3 as const,
    template,
    tableOutput: antalya || kuala,
    showNoBedInTable: antalya,
    priceKeys,
    bannerPriceKey: priceKeys[0]!,
    sourceId: publication.id,
    title: antalya
      ? 'آنتالیا'
      : kuala
        ? 'کوالالامپور'
        : (grid.destinationName ?? grid.tour.package.name),
    date: posterDates(grid.tour),
    duration: packageHotelNights(grid, batch) + ' شب',
    services: grid.tour.package.details?.services ?? '',
    notes:
      antalya || kuala
        ? ''
        : [
            grid.tour.package.details?.description,
            grid.tour.package.details?.requiredDocuments,
            grid.tour.package.details?.refundRules,
            grid.tour.package.details?.installmentTerms,
          ]
            .filter(Boolean)
            .join('\n'),
    adjustments: posterFlightSchedule(grid.tour),
    airline:
      grid.tour.outbound?.carrierName ||
      grid.tour.package.details?.airlineName ||
      '',
    priceFields: fields.filter(
      (field) =>
        (!antalya && !kuala) ||
        field.kind === 'commission' ||
        (kuala && ['adultFlight', 'childFlight'].includes(field.kind)) ||
        (field.kind === 'infantFlight' &&
          publication.priceFields !== undefined) ||
        (field.kind === 'childNoBed' &&
          field.currencyCode === 'IRR' &&
          /[1-9]/.test(field.amount)),
    ),
    groups: outputGroups,
  };
}
