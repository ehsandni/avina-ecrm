import {
  buildHotelOnlyPackageCompositions,
  changePackageSale,
  packageRoomToRial,
  quoteCombinedHotels,
  registeredCombinedHotelDefinitions,
  tourPriceFields,
  tourPriceFieldValues,
  validatePackageRoomSales,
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
  mode: 'PERCENT' | 'AMOUNT';
  amount: string;
  currency: string;
};

export function departuresInPriceRange<
  T extends Pick<TourDepartureV1, 'startsOn' | 'isDeleted' | 'isActive'>,
>(departures: readonly T[], from: string, to: string) {
  if (!from || !to || from > to) return [];
  return departures.filter((departure) => {
    const day = departure.startsOn.slice(0, 10);
    return (
      !departure.isDeleted &&
      departure.isActive !== false &&
      day >= from &&
      day <= to
    );
  });
}

function adjustedAmount(
  amount: string,
  currency: string,
  adjustment: DeparturePriceAdjustment,
) {
  if (adjustment.mode === 'AMOUNT' && adjustment.currency !== currency)
    return null;
  const next = changePackageSale(
    amount,
    currency,
    adjustment.mode,
    adjustment.amount,
    adjustment.direction,
  );
  return changePackageSale(amount, currency, 'AMOUNT', '0', 'increase') === next
    ? null
    : next;
}

const roomKey = (room: { hotelRateId: string; roomCode: string }) =>
  JSON.stringify([room.hotelRateId, room.roomCode]);
const saleKey = (sale: PackageRoomSaleOverrideV1) =>
  JSON.stringify([sale.hotelRateId, sale.roomCode, sale.currencyCode]);

export function adjustHotelPackageDraft(
  grid: PackageTourCostGridV1,
  batch: PackageTourHotelPurchaseBatchV1,
  draft: PackageTourDraftV1 | null,
  published: PackageTourPublicationV1 | undefined,
  adjustment: DeparturePriceAdjustment,
): PackageTourDraftSaveV1 | null {
  const priceFields = tourPriceFields(
    draft ?? published ?? { currencyCode: batch.currencyCode },
  );
  const input: PackageTourDraftSaveV1 = {
    ...draft,
    ...tourPriceFieldValues(priceFields),
    version: 1,
    tourDepartureId: grid.tour.id,
    batchId: batch.id,
    expectedVersion: draft?.draftVersion ?? 0,
    currencyCode: batch.currencyCode,
    priceFields,
    adjustments: draft?.adjustments ?? [],
  };
  if (grid.tour.package.details?.destinations?.length) {
    const definitions =
      draft?.hotelCombinations ??
      published?.hotelCombinations?.map((quote) => ({
        ...quote.definition,
        sales: quote.prices,
      })) ??
      registeredCombinedHotelDefinitions(batch);
    if (!definitions?.length) return null;
    let changed = false;
    const hotelCombinations = quoteCombinedHotels(grid, definitions).map(
      (quote) => ({
        ...quote.definition,
        sales: quote.prices.map((part) => {
          const amount = adjustedAmount(
            part.amount,
            part.currencyCode,
            adjustment,
          );
          if (amount === null) return part;
          changed = true;
          return { ...part, amount };
        }),
      }),
    );
    return changed ? { ...input, hotelCombinations } : null;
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
  const changes: PackageRoomSaleOverrideV1[] = [];
  const saleRows: PackageSaleRow[] = [];
  for (const row of batch.rows) {
    if (hotels.size && !hotels.has(row.id)) continue;
    const zero = {
      amount: '0',
      currencyCode: row.currencyCode ?? batch.currencyCode,
    };
    const rooms = buildHotelOnlyPackageCompositions({
      row,
      checkIn: grid.tour.startsOn,
      checkOut: grid.tour.endsOn,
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
    });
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
        adjustment.mode === 'AMOUNT' &&
        adjustment.currency !== cell.currencyCode
      )
        continue;
      const current = compositionPersonSale(saleRow, room, cell, baseline);
      const amount = adjustedAmount(current, cell.currencyCode, adjustment);
      if (amount !== null) changes.push({ ...cell, amount });
    }
  }
  if (!changes.length) return null;
  const overrides = updateCompositionPersonSales(saleRows, baseline, changes);
  return {
    ...input,
    selectedHotelRateIds: [...selectedHotelRateIds],
    selectedRoomKeys: [...selectedRoomKeys],
    roomSaleOverrides: validatePackageRoomSales(
      overrides.filter((sale) => selectedRoomKeys.has(roomKey(sale))),
    ),
  };
}

export function charterSalePriceEdits(
  rows: readonly FloatingTourSaleRow[],
  adjustment: DeparturePriceAdjustment,
) {
  return rows.flatMap((row, rowIndex) =>
    (
      Object.entries(row.prices) as [
        FloatingTourGroup,
        NonNullable<FloatingTourSaleRow['prices'][FloatingTourGroup]>,
      ][]
    ).flatMap(([group, prices]) =>
      prices.flatMap((price, index) => {
        const amount = adjustedAmount(price.amount, price.currency, adjustment);
        return amount === null ? [] : [{ row: rowIndex, group, index, amount }];
      }),
    ),
  );
}
