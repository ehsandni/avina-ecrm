import {
  cityStayOptions,
  packageHotelStay,
  packageTourSelectionBatch,
  tourPriceFields,
  type PackageTourCostGridV1,
  type PackageTourDraftV1,
  type PackageTourDraftSaveV1,
} from '@nora/contracts';

export function salesHotelGrid(
  grid: PackageTourCostGridV1,
): PackageTourCostGridV1 {
  const details = grid.tour.package.details;
  if (!details?.isCombined && !details?.destinations?.length) return grid;
  const cityOptions = grid.tour.priceGroupId ? [] : cityStayOptions(grid);
  const registered = grid.purchaseBatches.filter(
    (batch) => !!batch.registeredHotelRates?.rates.length,
  );
  const anchor = grid.purchaseBatches.find(
    (batch) => batch.id === cityOptions[0]?.batchId,
  );
  if (!anchor) return { ...grid, purchaseBatches: registered };
  const ids = new Set(cityOptions.map((o) => o.rateId));
  const rows = grid.purchaseBatches.flatMap((b) =>
    b.rows.filter((row) => ids.has(row.id)),
  );
  return {
    ...grid,
    purchaseBatches: [{ ...anchor, rows, cityOptions }, ...registered],
  };
}

export function initialTourHotelRateIds(
  grid: PackageTourCostGridV1,
  batchId: string,
  draft: PackageTourDraftV1 | null,
): readonly string[] {
  const available = availableTourHotelRateIds(grid, batchId);
  return (
    draft?.selectedHotelRateIds?.filter((id) => available.includes(id)) ??
    available
  );
}

export function availableTourHotelRateIds(
  grid: PackageTourCostGridV1,
  batchId: string,
): string[] {
  if (grid.tour.package.details?.destinations?.length) return [];
  const rows = packageTourSelectionBatch(grid, batchId)?.rows ?? [];
  const packageHotels = new Set(grid.tour.package.hotelIds ?? []);
  const sourceBatches = new Map(
    grid.purchaseBatches.map((batch) => [batch.id, batch]),
  );
  const stay = packageHotelStay(grid, batchId);
  return rows
    .filter((row) => {
      const owner = sourceBatches.get(row.batchId)?.tourDepartureId;
      if (
        (owner && owner !== grid.tour.id) ||
        (packageHotels.size && !packageHotels.has(row.hotelId))
      )
        return false;
      const period = packageHotelStay(grid, row.batchId);
      if (
        period.checkIn !== stay.checkIn ||
        period.checkOut !== stay.checkOut ||
        period.checkIn >= period.checkOut
      )
        return false;
      // Excel uses 1 for the container's base and factor, even for empty tariffs.
      if (row.roomRates.some((room) => Array.isArray(room.occupancyRates))) {
        return row.roomRates.some((room) =>
          room.occupancyRates?.some(
            (rate) =>
              rate.adults > 0 &&
              Number(rate.amount) > 0 &&
              (!rate.exactStay ||
                (rate.startsOn === stay.checkIn &&
                  rate.endsOnExclusive === stay.checkOut)),
          ),
        );
      }
      return (
        Number(row.basePerNight) > 0 &&
        (Object.values(row.factors).some((factor) => Number(factor) > 0) ||
          row.roomRates.some((room) => Number(room.factor) > 0))
      );
    })
    .map((row) => row.id);
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, stable(item)]),
    );
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value))
    return value.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  return value;
}
const sorted = (rows: readonly unknown[]) =>
  rows
    .map(stable)
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
function comparable(
  value: Pick<
    PackageTourDraftSaveV1,
    | 'cityPricing'
    | 'hotelCombinations'
    | 'hotelEvent'
    | 'convertToRial'
    | 'usdPerEur'
    | 'selectedRoomKeys'
    | 'roomSaleOverrides'
    | 'selectedHotelRateIds'
    | 'priceFields'
    | 'familyAdults'
    | 'familyChildren'
    | 'adjustments'
  >,
) {
  return JSON.stringify(
    stable({
      cityPricing: value.cityPricing,
      combinations: value.hotelCombinations ?? [],
      hotelEvent: value.hotelEvent
        ? [value.hotelEvent.kind, [...value.hotelEvent.hotelRateIds].sort()]
        : null,
      usdPerEur: value.usdPerEur || null,
      convertToRial: value.convertToRial ?? false,
      rooms: [...(value.selectedRoomKeys ?? [])].sort(),
      sales: sorted(value.roomSaleOverrides ?? []),
      hotels: [...(value.selectedHotelRateIds ?? [])].sort(),
      prices: sorted(tourPriceFields(value)),
      adults: value.familyAdults ?? 2,
      children: value.familyChildren ?? 0,
      adjustments: sorted(value.adjustments),
    }),
  );
}
export function tourDraftChanged(
  draft: PackageTourDraftV1 | null,
  current: Parameters<typeof comparable>[0],
) {
  return !draft || comparable(draft) !== comparable(current);
}
export function tourPublicationBlockers(input: {
  canAccess: boolean;
  saving: boolean;
  hasDraft: boolean;
  unsaved: boolean;
  invalidSale: boolean;
  hasHotels: boolean;
  capacity: number;
  validReason: boolean;
}) {
  const reasons: string[] = [];
  if (!input.canAccess) reasons.push('دسترسی مدیریت قیمت در دسترس نیست.');
  if (!input.hasDraft) reasons.push('ابتدا پیش‌نویس قیمت را ذخیره کنید.');
  else if (input.unsaved)
    reasons.push('تغییرات قیمت را پیش از انتشار ذخیره کنید.');
  if (input.invalidSale || !input.hasHotels)
    reasons.push('هتل، ترکیب اتاق و قیمت‌های انتخاب‌شده را تکمیل کنید.');
  if (input.capacity < 1) reasons.push('ظرفیت تور برای انتشار قیمت کافی نیست.');
  if (!input.validReason) reasons.push('دلیل انتشار نسخهٔ قیمت معتبر نیست.');
  return { reasons, disabled: input.saving || reasons.length > 0 };
}
