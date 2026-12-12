import type {
  FloatingTourSaleRow,
  FloatingTourSaleSet,
  TourDepartureV1,
  TourPackageV1,
} from '@nora/contracts';
import { antalyaFlightSchedule } from './antalya-generator-data';
import {
  kualaSingaporeDuration,
  kualaSingaporeOrder,
  kualaSingaporeTemplate,
  kualaSingaporeTitle,
} from './kuala-singapore-generator-data';
import {
  isPairedPackageTemplate,
  packageDestinationTemplate,
} from './package-generator-data';

const priceGroups = [
  ['double', 'double'],
  ['single', 'single'],
  ['extra', 'extra'],
  ['childBed', 'child'],
  ['childNoBed', 'small'],
  ['infant', 'infant'],
] as const;

/** Excel prices are already per person. Copy sale values exactly, without commissions or costs. */
export function excelPackageGeneratorData(
  tour: Pick<TourPackageV1, 'id' | 'name' | 'details'>,
  rows: readonly FloatingTourSaleRow[],
  sourceId: string,
  monthly?: FloatingTourSaleSet['monthly'],
  departure?: Pick<TourDepartureV1, 'outbound' | 'returning'>,
  destinationName?: string,
) {
  const active = rows.filter(
    (row) =>
      !row.salesStopped &&
      row.stays.length &&
      priceGroups.some(([key]) => row.prices[key]?.length),
  );
  const first = active[0];
  if (!first) return null;
  // A banner represents one period and flight schedule, never a mixture of dates/prices.
  if (
    active.some(
      (row) =>
        row.startsOn !== first.startsOn ||
        row.endsOn !== first.endsOn ||
        row.nights !== first.nights ||
        JSON.stringify(row.flightSchedule) !==
          JSON.stringify(first.flightSchedule),
    )
  )
    return null;
  const keys = priceGroups.filter(([key]) =>
    active.some((row) => row.prices[key]?.length),
  );
  const combined = active.some((row) => row.stays.length > 1);
  const pairOrder = active.every((row) => row.stays.length === 2)
    ? (kualaSingaporeOrder(
        first.stays.map((stay) => stay.location).join(' / '),
      ) ?? kualaSingaporeOrder(tour.name))
    : null;
  const template = pairOrder
    ? kualaSingaporeTemplate
    : combined
      ? 'combined'
      : packageDestinationTemplate(destinationName || tour.name);
  const kuala =
    template === 'kuala-niyayesh' || template === kualaSingaporeTemplate;
  return {
    version: 3 as const,
    sourceId,
    title: pairOrder
      ? kualaSingaporeTitle
      : template === 'antalya-niyayesh'
        ? 'آنتالیا'
        : kuala
          ? 'کوالالامپور'
          : tour.name,
    template,
    date: monthly
      ? `ویژه ماه · ${monthly.calendar === 'PERSIAN' ? 'شمسی' : 'میلادی'} · ${monthly.months.join('، ')}`
      : `${first.startsOn ?? ''} — ${first.endsOn ?? ''}`,
    duration: pairOrder
      ? kualaSingaporeDuration(
          first.stays[pairOrder[0]]!.nights,
          first.stays[pairOrder[1]]!.nights,
        )
      : `${first.nights} شب`,
    services: tour.details?.services ?? '',
    ...(isPairedPackageTemplate(template)
      ? {
          adjustments: antalyaFlightSchedule(
            first.flightSchedule?.outbound ??
              (kuala ? departure?.outbound : undefined),
            first.flightSchedule?.inbound ??
              (kuala ? departure?.returning : undefined),
          ),
        }
      : {}),
    ...(kuala
      ? {
          airline:
            first.flightSchedule?.outbound.carrierName ||
            departure?.outbound.carrierName ||
            tour.details?.airlineName ||
            '',
        }
      : {}),
    notes: [
      tour.details?.description,
      tour.details?.requiredDocuments,
      tour.details?.refundRules,
      tour.details?.installmentTerms,
    ]
      .filter(Boolean)
      .join('\n'),
    priceFields:
      isPairedPackageTemplate(template) &&
      first.commission.length === 1 &&
      /^(0|[1-9]\d{0,19})(\.\d{1,2})?$/.test(first.commission[0]!.amount) &&
      active.every(
        (row) =>
          JSON.stringify(row.commission) === JSON.stringify(first.commission),
      )
        ? [
            {
              id: 'commission',
              title: 'کمیسیون',
              kind: 'commission' as const,
              mode: 'fixed' as const,
              amount: first.commission[0]!.amount,
              currencyCode: first.commission[0]!.currency,
            },
          ]
        : [],
    priceKeys: keys.map(([, target]) => target),
    bannerPriceKey: keys[0]![1],
    groups: active.map((row) => ({
      hotels: (pairOrder
        ? pairOrder.map((index) => row.stays[index]!)
        : row.stays
      ).map((stay) => ({
        hotel: stay.hotelName,
        room: stay.room,
        service: `${stay.service} · ${stay.nights} شب`,
        city: stay.location,
        ...(kuala
          ? {
              stars: stay.starRating
                ? stay.starRating + '*'
                : (stay.service
                    .match(/^\s*[1-5]\s*\*/)?.[0]
                    .replace(/\s/g, '') ?? ''),
            }
          : {}),
      })),
      prices: Object.fromEntries(
        keys.map(([key, target]) => [
          target,
          {
            parts: (row.prices[key] ?? []).map((money) => ({
              amount: money.amount,
              currencyCode: money.currency,
            })),
          },
        ]),
      ),
    })),
  };
}
export type ExcelPackageGeneratorData = NonNullable<
  ReturnType<typeof excelPackageGeneratorData>
>;

/** Separate flight schedules as well as dates; keep each banner's source rows together. */
export function excelBannerPeriods(rows: readonly FloatingTourSaleRow[]) {
  const periods = new Map<string, FloatingTourSaleRow[]>();
  for (const row of rows) {
    if (
      row.salesStopped ||
      !row.stays.length ||
      !priceGroups.some(([key]) => row.prices[key]?.length)
    )
      continue;
    const key = JSON.stringify([
      row.startsOn,
      row.endsOn,
      row.nights,
      row.flightSchedule,
    ]);
    periods.set(key, [...(periods.get(key) ?? []), row]);
  }
  return [...periods.values()];
}
