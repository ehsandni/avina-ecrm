import { tourHotelCheckIn } from '@nora/contracts';
import {
  buildHotelOnlyPackageCompositions,
  hotelNights,
  packageHotelStay,
  changePackageSale,
  packageRoomToRial,
  euroHotelPrice,
  packageRoomTitle,
  quoteCombinedHotels,
  registeredCombinedHotelDefinitions,
  tourPriceFields,
  tourPriceFieldValues,
  validatePackageRoomSales,
  validateTourPriceFields,
  type FloatingTourGroup,
  type FloatingTourSaleRow,
  type PackageRoomSaleOverrideV1,
  type PackageTourCostGridV1,
  type PackageTourDraftSaveV1,
  type PackageTourDraftV1,
  type PackageTourHotelPurchaseBatchV1,
  type PackageTourPublicationV1,
  type TourDepartureV1,
} from '@nora/contracts';

import {
  compositionPersonSale,
  updateCompositionPersonSales,
} from './composition-person-prices';
import type { PackageSaleRow } from './package-room-sales';

export type DeparturePriceAdjustment = {
  direction: 'increase' | 'decrease';
  mode: 'PERCENT' | 'AMOUNT' | 'SET';
  amount: string;
  currency: string;
};

export const bulkPriceFieldLabels = {
  hotel: 'فروش اقامت هتل',
  adultFlight: 'پرواز بزرگسال',
  childFlight: 'پرواز کودک',
  infantFlight: 'نوزاد',
  childNoBed: 'کودک بدون تخت',
  business: 'افزایش نرخ بیزینس',
  'charter:double': 'اکسل چارتر · دوتخته',
  'charter:single': 'اکسل چارتر · یک‌تخته',
  'charter:extra': 'اکسل چارتر · تخت اضافه',
  'charter:childBed': 'اکسل چارتر · کودک با تخت',
  'charter:childNoBed': 'اکسل چارتر · کودک بدون تخت',
  'charter:infant': 'اکسل چارتر · نوزاد',
} as const;

export type BulkPriceField = keyof typeof bulkPriceFieldLabels;
export type DeparturePriceRule = DeparturePriceAdjustment & {
  field: BulkPriceField;
};
export type DeparturePriceChange = {
  field: BulkPriceField;
  detail?: string;
  currency: string;
  before: string;
  after: string;
};

export function describeDeparture(tour: TourDepartureV1) {
  return [
    `رفت ${tour.outbound.serviceNumber}`,
    tour.returning?.serviceNumber
      ? `برگشت ${tour.returning.serviceNumber}`
      : '',
    `${hotelNights(tourHotelCheckIn(tour), tour.endsOn)} شب`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function departuresInPriceRange<
  T extends Pick<
    TourDepartureV1,
    'startsOn' | 'isDeleted' | 'isActive' | 'pricePeriods'
  >,
>(departures: readonly T[], from: string, to: string) {
  if (!from || !to || from > to) return [];
  return departures.filter((departure) => {
    const periods = departure.pricePeriods?.length
      ? departure.pricePeriods
      : [departure];
    return (
      !departure.isDeleted &&
      departure.isActive !== false &&
      periods.some(
        ({ startsOn }) =>
          startsOn.slice(0, 10) >= from && startsOn.slice(0, 10) <= to,
      )
    );
  });
}

function adjustedAmount(
  amount: string,
  currency: string,
  adjustment: DeparturePriceAdjustment,
) {
  if (adjustment.mode !== 'PERCENT' && adjustment.currency !== currency)
    return null;
  const next = changePackageSale(
    amount || '0',
    currency,
    adjustment.mode,
    adjustment.amount,
    adjustment.direction,
  );
  return amount &&
    changePackageSale(amount, currency, 'AMOUNT', '0', 'increase') === next
    ? null
    : next;
}

const roomKey = (room: { hotelRateId: string; roomCode: string }) =>
  JSON.stringify([room.hotelRateId, room.roomCode]);
const saleKey = (sale: PackageRoomSaleOverrideV1) =>
  JSON.stringify([sale.hotelRateId, sale.roomCode, sale.currencyCode]);

export function planHotelPackageDraft(
  grid: PackageTourCostGridV1,
  batch: PackageTourHotelPurchaseBatchV1,
  draft: PackageTourDraftV1 | null,
  published: PackageTourPublicationV1 | undefined,
  rules: readonly DeparturePriceRule[],
): { input: PackageTourDraftSaveV1; changes: DeparturePriceChange[] } | null {
  const currentFields = tourPriceFields(
    draft ?? published ?? { currencyCode: batch.currencyCode },
  );
  const changes: DeparturePriceChange[] = [];
  const defaultFields = tourPriceFields({ currencyCode: batch.currencyCode });
  const previousValues = tourPriceFieldValues(currentFields);
  const fieldInputs = [
    ...currentFields,
    ...defaultFields
      .filter(
        (field) =>
          !currentFields.some((current) => current.kind === field.kind) &&
          rules.some(
            (rule) => rule.field === field.kind && rule.mode === 'SET',
          ),
      )
      .map((field) => ({ ...field, amount: '' })),
  ];
  const priceFields = fieldInputs.flatMap((field) => {
    const rule = rules.find((item) => item.field === field.kind);
    if (!rule) return field;
    const before =
      field.kind === 'childFlight' && !field.amount
        ? previousValues.childFlightSale
        : field.amount;
    const currency =
      field.kind === 'childFlight' && !field.amount
        ? previousValues.childFlightSaleCurrencyCode
        : !before && rule.mode === 'SET'
          ? rule.currency
          : field.currencyCode;
    if (!before && rule.mode !== 'SET') return field;
    const after = adjustedAmount(
      rule.mode === 'SET' && !field.amount ? '' : before,
      currency,
      rule,
    );
    if (after === null) return currentFields.includes(field) ? [field] : [];
    changes.push({ field: rule.field, currency, before, after });
    return { ...field, currencyCode: currency, amount: after };
  });
  const nextValues = tourPriceFieldValues(priceFields);
  if (
    !priceFields.find((field) => field.kind === 'childFlight')?.amount &&
    previousValues.childFlightSale !== nextValues.childFlightSale
  ) {
    changes.push({
      field: 'childFlight',
      currency: nextValues.childFlightSaleCurrencyCode,
      before: previousValues.childFlightSale,
      after: nextValues.childFlightSale,
    });
  }
  const input: PackageTourDraftSaveV1 = {
    ...draft,
    ...(!draft && published
      ? {
          hotelEvent: published.hotelEvent ?? null,
          convertToRial: Boolean(published.rialConversion),
          usdPerEur: published.usdPerEur ?? null,
          ...(published.selectedHotelRateIds
            ? {
                selectedHotelRateIds: published.selectedHotelRateIds,
                selectedRoomKeys: published.roomPrices.map(roomKey),
                roomSaleOverrides: published.roomPrices.flatMap((room) => {
                  const stayPrices = room.currencyAmounts?.filter(
                    (part) => part.priceBasis === 'HOTEL_ONLY',
                  );
                  return (
                    stayPrices?.length
                      ? stayPrices.map((part) => ({
                          currencyCode: part.currencyCode,
                          amount: part.sale,
                        }))
                      : [
                          {
                            currencyCode: room.currencyCode,
                            amount: room.hotelSale,
                          },
                        ]
                  ).map((part) => ({
                    ...part,
                    hotelRateId: room.hotelRateId,
                    roomCode: room.roomCode,
                  }));
                }),
              }
            : {}),
          ...(published.hotelCombinations?.length
            ? {
                hotelCombinations: published.hotelCombinations.map((quote) => ({
                  ...quote.definition,
                  sales: quote.personSale ?? quote.prices,
                })),
              }
            : {}),
          ...(published.familyAdults === undefined
            ? {}
            : { familyAdults: published.familyAdults }),
          ...(published.familyChildren === undefined
            ? {}
            : { familyChildren: published.familyChildren }),
        }
      : {}),
    ...nextValues,
    version: 1,
    tourDepartureId: grid.tour.id,
    batchId: batch.id,
    expectedVersion: draft?.draftVersion ?? 0,
    currencyCode: batch.currencyCode,
    priceFields: validateTourPriceFields(priceFields),
    adjustments: draft?.adjustments ?? [],
  };
  const unchangedHotel = () => (changes.length ? { input, changes } : null);
  const adjustment = rules.find((rule) => rule.field === 'hotel');
  if (!adjustment) return unchangedHotel();
  if (grid.tour.package.details?.destinations?.length) {
    const definitions =
      draft?.hotelCombinations ??
      published?.hotelCombinations?.map((quote) => ({
        ...quote.definition,
        sales: quote.personSale ?? quote.prices,
      })) ??
      registeredCombinedHotelDefinitions(batch);
    if (!definitions?.length) return unchangedHotel();
    const beforeChanges = changes.length;
    const hotelCombinations = quoteCombinedHotels(grid, definitions).map(
      (quote) => ({
        ...quote.definition,
        sales: (quote.personSale ?? quote.prices).map((part) => {
          const amount = adjustedAmount(
            part.amount,
            part.currencyCode,
            adjustment,
          );
          if (amount === null) return part;
          changes.push({
            field: 'hotel',
            detail: [...quote.stays.map((stay) => stay.hotelName), quote.kind]
              .filter(Boolean)
              .join(' / '),
            currency: part.currencyCode,
            before: part.amount,
            after: amount,
          });
          return { ...part, amount };
        }),
      }),
    );
    return changes.length > beforeChanges
      ? { input: { ...input, hotelCombinations }, changes }
      : unchangedHotel();
  }

  const selection = new Set(draft?.selectedRoomKeys);
  const hotels = new Set(
    draft?.selectedHotelRateIds ?? published?.selectedHotelRateIds,
  );
  const draftSales = new Map(
    (draft?.roomSaleOverrides ?? []).map((sale) => [saleKey(sale), sale]),
  );
  const publishedSales = new Map(
    (published?.roomPrices ?? []).map((room) => [roomKey(room), room]),
  );
  const selectedHotelRateIds = new Set<string>();
  const selectedRoomKeys = new Set<string>();
  const baseline: PackageRoomSaleOverrideV1[] = [];
  const roomChanges: PackageRoomSaleOverrideV1[] = [];
  const saleRows: PackageSaleRow[] = [];
  for (const row of batch.rows) {
    if (hotels.size && !hotels.has(row.id)) continue;
    const zero = {
      amount: '0',
      currencyCode: row.currencyCode ?? batch.currencyCode,
    };
    const rooms = buildHotelOnlyPackageCompositions({
      row,
      ...packageHotelStay(grid, row.batchId),
      currencyCode: batch.currencyCode,
      calculation: {
        adjustment: input.adjustments.find(
          (item) => item.hotelRateId === row.id,
        ) ?? { mode: 'percent', direction: 'increase', value: '0' },
        adultFlight: zero,
        childFlight: zero,
        businessUplift: zero,
        businessCabin: false,
        commissionPercent: '0',
      },
    }).map((price) =>
      euroHotelPrice(price, draft?.usdPerEur ?? published?.usdPerEur),
    );
    const prices = rooms.map((room) =>
      draft?.convertToRial && draft.rialConversion
        ? packageRoomToRial(room, draft.rialConversion)
        : room,
    );
    const saleRow = {
      id: row.id,
      hotelName: row.hotelName,
      brokerName: row.brokerName,
      prices,
    };
    saleRows.push(saleRow);
    const cells = prices.flatMap((room) => {
      const old = publishedSales.get(roomKey(room));
      return room.currencyAmounts.map((part) => {
        const cell = {
          hotelRateId: row.id,
          roomCode: room.roomCode,
          currencyCode: part.currencyCode,
          amount: part.sale,
        };
        const previous = draftSales.get(saleKey(cell));
        const publishedAmount =
          old?.currencyAmounts?.find(
            (value) => value.currencyCode === part.currencyCode,
          )?.sale ??
          (old?.currencyCode === part.currencyCode ? old.hotelSale : undefined);
        if (previous) baseline.push(previous);
        else if (publishedAmount !== undefined)
          baseline.push({ ...cell, amount: publishedAmount });
        return { room, cell };
      });
    });
    for (const { room, cell } of cells) {
      const key = roomKey(room);
      if (selection.size && !selection.has(key)) continue;
      selectedHotelRateIds.add(row.id);
      selectedRoomKeys.add(key);
      if (
        adjustment.mode !== 'PERCENT' &&
        adjustment.currency !== cell.currencyCode
      )
        continue;
      const current = compositionPersonSale(saleRow, room, cell, baseline);
      const amount = adjustedAmount(current, cell.currencyCode, adjustment);
      if (amount === null) continue;
      const priorSale = draftSales.get(saleKey(cell));
      const fixed =
        adjustment.mode === 'SET' || priorSale?.rebaseMode === 'fixed';
      const policy = priorSale?.rebasePolicy ?? {
        initial: current,
        baseline: compositionPersonSale(saleRow, room, cell, []),
        steps: [],
      };
      roomChanges.push({
        ...cell,
        amount,
        rebaseMode: fixed ? 'fixed' : 'delta',
        ...(!fixed && adjustment.mode !== 'SET'
          ? {
              rebasePolicy: {
                ...policy,
                steps: [
                  ...policy.steps,
                  {
                    mode: adjustment.mode,
                    value: adjustment.amount,
                    direction: adjustment.direction,
                  },
                ],
              },
            }
          : {}),
      });
      changes.push({
        field: 'hotel',
        detail: [
          saleRow.hotelName,
          room.roomTypeName,
          packageRoomTitle(room.roomCode),
        ]
          .filter(Boolean)
          .join(' · '),
        currency: cell.currencyCode,
        before: current,
        after: amount,
      });
    }
  }
  if (!roomChanges.length) return unchangedHotel();
  const overrides = updateCompositionPersonSales(
    saleRows,
    baseline,
    roomChanges,
  );
  return {
    changes,
    input: {
      ...input,
      hotelEvent: input.hotelEvent
        ? {
            ...input.hotelEvent,
            hotelRateIds: input.hotelEvent.hotelRateIds.filter((id) =>
              selectedHotelRateIds.has(id),
            ),
          }
        : null,
      selectedHotelRateIds: [...selectedHotelRateIds],
      selectedRoomKeys: [...selectedRoomKeys],
      roomSaleOverrides: validatePackageRoomSales(
        overrides.filter((sale) => selectedRoomKeys.has(roomKey(sale))),
      ),
    },
  };
}

export function planCharterSalePrices(
  rows: readonly FloatingTourSaleRow[],
  rules: readonly DeparturePriceRule[],
) {
  const changes: DeparturePriceChange[] = [];
  const edits = rows.flatMap((row, rowIndex) =>
    (
      Object.entries(row.prices) as [
        FloatingTourGroup,
        NonNullable<FloatingTourSaleRow['prices'][FloatingTourGroup]>,
      ][]
    ).flatMap(([group, prices]) => {
      const field = `charter:${group}` as const;
      const rule = rules.find((item) => item.field === field);
      if (!rule) return [];
      return prices.flatMap((price, index) => {
        const amount = adjustedAmount(price.amount, price.currency, rule);
        if (amount === null) return [];
        changes.push({
          field,
          detail: row.stays
            .map((stay) =>
              [stay.hotelName, stay.room].filter(Boolean).join(' · '),
            )
            .join(' / '),
          currency: price.currency,
          before: price.amount,
          after: amount,
        });
        return [{ row: rowIndex, group, index, amount }];
      });
    }),
  );
  return { changes, edits };
}
