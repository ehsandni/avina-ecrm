import { packageHotelNights } from './package-hotel-nights';
import { hotelPurchaseParts } from './poster-hotel-purchase';
import { wholePrice } from './whole-price';
import { posterDates } from './period-label';
import {
  registeredDoublePurchase,
  type DoublePurchaseParts,
} from './registered-double-purchase';
import {
  posterFlightSchedule,
  antalyaGeneratorData,
  antalyaArea,
} from './antalya-generator-data';
import { kualaPairGeneratorData } from './kuala-singapore-generator-data';
import { packageRoomIdentity, tourPriceFields } from '../index';
import type {
  PackageTourCostGridV1,
  PackageTourHotelPurchaseBatchV1,
  PackageTourPublicationV1,
} from '../index';

/** Recover display-only meal service for older publications without board metadata. */
function roomService(
  row: PackageTourHotelPurchaseBatchV1['rows'][number],
  price: PackageTourPublicationV1['roomPrices'][number],
) {
  const identity = packageRoomIdentity(price.roomCode);
  const recorded = price.board?.trim() || identity?.board?.trim();
  if (recorded) return recorded;
  const rooms = (row.roomRates ?? []).filter((room) =>
    identity
      ? room.roomTypeId === identity.roomTypeId
      : !price.roomTypeName || room.roomTypeName === price.roomTypeName,
  );
  return [
    ...new Set(
      rooms.flatMap((room) =>
        (room.occupancyRates ?? [])
          .map((rate) => rate.board?.trim())
          .filter(Boolean),
      ),
    ),
  ].join(' / ');
}

/** Only published sale amounts cross the frame boundary; never purchase costs or profit. */
function buildPackageGeneratorData(
  grid: PackageTourCostGridV1,
  batch: PackageTourHotelPurchaseBatchV1,
  publication: PackageTourPublicationV1,
) {
  const template = packageDestinationTemplate(
    grid.destinationName ?? grid.tour.package.name,
  );
  if (
    !publication.hotelCombinations?.length &&
    publication.roomPrices.some((price) => packageRoomIdentity(price.roomCode))
  )
    return antalyaGeneratorData(grid, batch, publication, template);
  if (publication.hotelCombinations?.length) {
    const paired = kualaPairGeneratorData(grid, publication);
    if (paired) return paired;
    const combinations = publication.hotelCombinations;
    const rows = combinations.map((q) => ({
      ...batch.rows[0]!,
      hotelId: JSON.stringify(q.stays.map((stay) => stay.hotelId)),
      id: (q.kind && q.definition.hotelGroupId) || q.definition.id,
      hotelName: q.stays.map((s) => s.hotelName).join(' / '),
    }));
    const purchaseDoubles = new Map<string, DoublePurchaseParts>();
    for (const quote of combinations) {
      const parts = registeredDoublePurchase(grid, quote);
      if (parts === undefined) continue;
      const id =
        (quote.kind && quote.definition.hotelGroupId) || quote.definition.id;
      if (quote.kind === 'DBL' || !purchaseDoubles.has(id))
        purchaseDoubles.set(id, parts);
    }
    return compositionGeneratorData(
      grid,
      { ...batch, rows },
      {
        ...publication,
        selectedHotelRateIds: [...new Set(rows.map((row) => row.id))],
        roomPrices: combinations.map((q) => ({
          hotelRateId: (q.kind && q.definition.hotelGroupId) || q.definition.id,
          roomCode: q.roomCode,
          roomTypeName: q.stays.map((s) => s.roomTypeName).join(' / '),
          board: q.stays
            .map((s) => packageRoomIdentity(s.roomCode)?.board ?? '')
            .join(' / '),
          hotelPurchase: '0',
          hotelSale: '0',
          packagePurchase: null,
          packageSale: null,
          commissionAmount: null,
          netProfit: null,
          currencyCode: publication.currencyCode,
          currencyAmounts: q.prices.map((p) => ({
            currencyCode: p.currencyCode,
            sale: p.amount,
            purchase: null,
            profit: null,
            commission: '0',
          })),
        })),
      },
      purchaseDoubles,
    );
  }
  if (!publication.selectedHotelRateIds?.length)
    throw Error('هتلی برای خروجی انتخاب نشده است.');
  return {
    ...(template === 'kuala-niyayesh'
      ? {
          version: 3 as const,
          template,
          priceKeys: ['double', 'single', 'child'],
          bannerPriceKey: 'double',
          adjustments: posterFlightSchedule(grid.tour),
        }
      : {}),
    priceFields: tourPriceFields(publication),
    airline:
      grid.tour.outbound?.carrierName ||
      grid.tour.package.details?.airlineName ||
      '',
    sourceId: publication.id,
    title:
      template === 'kuala-niyayesh'
        ? 'کوالالامپور'
        : (grid.destinationName ?? grid.tour.package.name),
    date: posterDates(grid.tour),
    duration: String(packageHotelNights(grid, batch)) + ' شب',
    services:
      grid.tour.package.details?.services ||
      (grid.tour.returnOfferId
        ? 'اقامت هتل و پرواز رفت‌وبرگشت'
        : 'اقامت هتل و پرواز رفت'),
    groups: publication.selectedHotelRateIds.map((id) => {
      const row = batch.rows.find((item) => item.id === id);
      if (!row) throw Error('هتل منتشرشده در این بازه موجود نیست.');
      const double = publication.roomPrices.find(
        (item) => item.hotelRateId === id && item.roomCode === 'double',
      );
      const prices = Object.fromEntries(
        (['single', 'double', 'doubleChild'] as const).map((code) => {
          const price = publication.roomPrices.find(
            (item) => item.hotelRateId === id && item.roomCode === code,
          );
          if (!price?.currencyAmounts?.length)
            throw Error('جدول قیمت منتشرشده کامل نیست.');
          return [
            code === 'doubleChild' ? 'child' : code,
            {
              parts: (price.currencyAmounts.some(
                (part) => !/^0(?:\.0+)?$/.test(part.sale),
              )
                ? price.currencyAmounts.filter(
                    (part) => !/^0(?:\.0+)?$/.test(part.sale),
                  )
                : price.currencyAmounts.slice(0, 1)
              ).map((part) => ({
                amount: wholePrice(part.sale),
                currencyCode: part.currencyCode,
              })),
            },
          ];
        }),
      );
      const types = [
        ...new Set(
          publication.roomPrices
            .filter((price) => price.hotelRateId === id)
            .map((price) => price.roomTypeName)
            .filter(Boolean),
        ),
      ].join(' / ');
      const boards = [
        ...new Set(
          publication.roomPrices
            .filter((price) => price.hotelRateId === id)
            .map((price) => roomService(row, price))
            .filter(Boolean),
        ),
      ].join(' / ');
      const group = {
        bannerHotelKey: row.hotelId || row.hotelName,
        hotels: [
          {
            hotel: row.hotelName,
            hotelId: row.hotelId,
            city:
              template === 'antalya-niyayesh'
                ? antalyaArea(row)
                : (row.sourceDestination ?? ''),
            ...(publication.hotelEvent?.hotelRateIds.includes(row.id)
              ? { eventKind: publication.hotelEvent.kind }
              : {}),
            room: types,
            service: boards,
            ...(row.starRating ? { stars: row.starRating + '*' } : {}),
          },
        ],
        prices,
      };
      return Object.defineProperty(group, 'purchaseDoubleParts', {
        value: hotelPurchaseParts(double),
        configurable: true,
      });
    }),
  };
}
export function packageGeneratorData(
  grid: PackageTourCostGridV1,
  batch: PackageTourHotelPurchaseBatchV1,
  publication: PackageTourPublicationV1,
) {
  return {
    ...buildPackageGeneratorData(
      publication.bannerPeriodIds && grid.tour.pricePeriods
        ? {
            ...grid,
            tour: {
              ...grid.tour,
              pricePeriods: grid.tour.pricePeriods.filter((p) =>
                publication.bannerPeriodIds!.includes(p.id),
              ),
            },
          }
        : grid,
      batch,
      publication,
    ),
    exportDetails: {
      outboundAt: grid.tour.outbound?.departureAt ?? '',
      returningAt: grid.tour.returning?.departureAt ?? '',
      startsOn: grid.tour.startsOn,
      nights: String(packageHotelNights(grid, batch)),
    },
  };
}
export type PackageGeneratorData = ReturnType<typeof packageGeneratorData>;

function compositionGeneratorData(
  grid: PackageTourCostGridV1,
  batch: PackageTourHotelPurchaseBatchV1,
  publication: PackageTourPublicationV1,
  purchaseDoubles?: ReadonlyMap<string, DoublePurchaseParts>,
) {
  const template = packageDestinationTemplate(
    grid.destinationName ?? grid.tour.package.name,
  );
  const groups = new Map<
    string,
    {
      hotels: {
        hotel: string;
        hotelId: string;
        city: string;
        stars: string;
        eventKind?: 'CHRISTMAS' | 'HALLOWEEN';
        room: string;
        service: string;
      }[];
      bannerHotelKey: string;
      purchaseDoubleParts?: DoublePurchaseParts;
      prices: Record<
        string,
        { parts: { amount: string; currencyCode: string }[] }
      >;
    }
  >();
  for (const price of publication.roomPrices) {
    const identity = packageRoomIdentity(price.roomCode);
    if (
      !identity ||
      identity.childAges.length ||
      ![1, 2].includes(identity.adults)
    )
      continue;
    const row = batch.rows.find((r) => r.id === price.hotelRateId);
    if (!row || !publication.selectedHotelRateIds?.includes(row.id)) continue;
    const key = JSON.stringify([row.id, identity.roomTypeId, identity.board]);
    let group = groups.get(key);
    if (!group) {
      group = {
        bannerHotelKey: row.hotelId || row.hotelName,
        ...(purchaseDoubles?.has(row.id)
          ? { purchaseDoubleParts: purchaseDoubles.get(row.id)! }
          : {}),
        hotels: [
          {
            hotel: row.hotelName,
            hotelId: row.hotelId,
            city:
              template === 'antalya-niyayesh'
                ? antalyaArea(row)
                : (row.sourceDestination ?? ''),
            ...(publication.hotelEvent?.hotelRateIds.includes(row.id)
              ? { eventKind: publication.hotelEvent.kind }
              : {}),
            room: price.roomTypeName ?? '',
            service: roomService(row, price),
            stars: row.starRating ? row.starRating + '*' : '',
          },
        ],
        prices: {},
      };
      groups.set(key, group);
    }
    if (identity.adults === 2 && !purchaseDoubles?.has(row.id))
      group.purchaseDoubleParts = hotelPurchaseParts(price);
    group.prices[identity.adults === 1 ? 'single' : 'double'] = {
      parts: (price.currencyAmounts ?? [])
        .filter((p) => !/^0(?:\.0+)?$/.test(p.sale))
        .map((p) => {
          return {
            currencyCode: p.currencyCode,
            amount: wholePrice(p.sale, identity.adults),
          };
        }),
    };
  }
  if (!groups.size)
    throw Error('قیمت فروش معتبر و منتشرشده برای بنر وجود ندارد.');
  return {
    version: 2 as const,
    priceFields: tourPriceFields(publication),
    template: packageDestinationTemplate(
      grid.destinationName ?? grid.tour.package.name,
    ),
    notes: [
      grid.tour.package.details?.description,
      grid.tour.package.details?.requiredDocuments,
      grid.tour.package.details?.refundRules,
      grid.tour.package.details?.installmentTerms,
    ]
      .filter(Boolean)
      .join('\n'),
    airline:
      grid.tour.outbound?.carrierName ||
      grid.tour.package.details?.airlineName ||
      '',
    sourceId: publication.id,
    title: grid.destinationName ?? grid.tour.package.name,
    date: posterDates(grid.tour),
    duration: String(packageHotelNights(grid, batch)) + ' شب',
    services: grid.tour.package.details?.services ?? '',
    groups: [...groups.values()],
  };
}

export function packageDestinationTemplate(destination: string) {
  if (/استانبول|istanbul/i.test(destination)) return 'istanbul-4';
  if (/آنتالیا|انتالیا|antalya/i.test(destination)) return 'antalya-niyayesh';
  if (/کوش|kusadasi|kuşadası/i.test(destination)) return 'kus';
  if (/بدروم|bodrum/i.test(destination)) return 'bodrum';
  if (/کوالا|kuala/i.test(destination)) return 'kuala-niyayesh';
  if (/پنانگ|penang/i.test(destination)) return 'malaysia-penang';
  if (/لنگکاوی|langkawi/i.test(destination)) return 'malaysia-langkawi';
  if (/سنگاپور|singapore/i.test(destination)) return 'malaysia-singapore';
  if (/پاتایا|pattaya/i.test(destination)) return 'thailand-pattaya';
  if (/بانکوک|bangkok/i.test(destination)) return 'thailand-bangkok-phuket';
  if (/پوکت|phuket/i.test(destination)) return 'thailand-phuket';
  return '';
}

export function isPairedPackageTemplate(value: string) {
  return (
    value === 'antalya-niyayesh' ||
    value === 'kuala-niyayesh' ||
    value === 'kuala-singapore-niyayesh' ||
    value === 'kuala-penang-niyayesh' ||
    value === 'kuala-langkawi-niyayesh'
  );
}

/** Compare double fares on the same currency basis, using purchase rates for registered combinations. */
export function sortPosterHotels<
  T extends {
    hotels: readonly { hotel: string }[];
    purchaseDoubleParts?: readonly { amount: string; currencyCode: string }[];
    prices: Record<
      string,
      { parts: readonly { amount: string; currencyCode: string }[] }
    >;
  },
>(groups: readonly T[], rates: Readonly<Record<string, string>>) {
  const scale = 10n ** 8n;
  const units = (amount: string) => {
    const [whole, fraction = ''] = amount.split('.');
    return BigInt(whole!) * scale + BigInt(fraction.padEnd(8, '0').slice(0, 8));
  };
  const sortKey = (group: T) => {
    const parts = group.purchaseDoubleParts ?? group.prices.double?.parts ?? [];
    if (!parts.length) return { bucket: '2', total: 0n };
    const amounts = parts.filter((part) => /[1-9]/.test(part.amount));
    const rate = (code: string) => (code === 'IRR' ? '1' : rates[code]);
    if (
      amounts.every((part) => {
        const value = rate(part.currencyCode);
        return value && /^\d+(?:\.\d+)?$/.test(value) && /[1-9]/.test(value);
      })
    ) {
      return {
        bucket: '0',
        total: amounts.reduce(
          (sum, part) =>
            sum + units(part.amount) * units(rate(part.currencyCode)!),
          0n,
        ),
      };
    }
    const foreign = amounts.filter((part) => part.currencyCode !== 'IRR');
    return {
      bucket:
        '1' +
        foreign
          .map((part) => part.currencyCode)
          .sort()
          .join(','),
      total: foreign.reduce((sum, part) => sum + units(part.amount), 0n),
    };
  };
  return groups
    .map((group) => ({ group, ...sortKey(group) }))
    .sort(
      (a, b) =>
        a.bucket.localeCompare(b.bucket) ||
        (a.total < b.total ? -1 : a.total > b.total ? 1 : 0) ||
        a.group.hotels
          .map((hotel) => hotel.hotel)
          .sort()
          .join(' / ')
          .localeCompare(
            b.group.hotels
              .map((hotel) => hotel.hotel)
              .sort()
              .join(' / '),
          ),
    )
    .map(({ group }) => group);
}

export function bannerRows<
  T extends Parameters<typeof sortPosterHotels>[0][number] & {
    bannerHotelKey?: string;
  },
>(groups: readonly T[], rates: Readonly<Record<string, string>>) {
  const seen = new Set<string>();
  return sortPosterHotels(groups, rates).filter((group) => {
    if (!group.bannerHotelKey) return true;
    if (seen.has(group.bannerHotelKey)) return false;
    seen.add(group.bannerHotelKey);
    return true;
  });
}
