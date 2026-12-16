import type { TourDepartureV1 } from '@nora/contracts';

/** Old duplicate records keep their IDs/prices; an open record stays selected. */
export function tourDepartureOptions(
  rows: readonly TourDepartureV1[],
  selectedId = '',
) {
  const unique = new Map<string, TourDepartureV1>();
  for (const row of rows) {
    const key =
      row.priceGroupId ??
      JSON.stringify([
        row.branchId,
        row.packageId,
        row.startsOn,
        row.endsOn,
        row.outboundOfferId,
        row.returnOfferId ?? null,
      ]);
    if (!unique.has(key) || row.id === selectedId) unique.set(key, row);
  }
  return [...unique.values()];
}
