import { tourHotelCheckIn } from '../travel/tours';
import type {
  PackageTourCostGridV1,
  PackageTourHotelPurchaseBatchV1,
} from './index';
/** Retain a real draft anchor FK while each selected row retains its actual source batch FK. */
export function packageTourSelectionBatch(
  grid: PackageTourCostGridV1,
  batchId: string,
  allMatching = true,
): PackageTourHotelPurchaseBatchV1 | undefined {
  const anchor = grid.purchaseBatches.find((b) => b.id === batchId);
  if (
    !anchor ||
    !allMatching ||
    anchor.registeredHotelRates ||
    anchor.flexibleNights
  )
    return anchor;
  const rows = new Map(
    grid.purchaseBatches
      .filter((b) => b.branchId === anchor.branchId && !b.flexibleNights)
      .flatMap((b) => b.rows.map((row) => [row.id, row] as const)),
  );
  return {
    ...anchor,
    rows: [...rows.values()],
    hotelChanges: grid.purchaseBatches
      .filter((b) => b.branchId === anchor.branchId && !b.flexibleNights)
      .flatMap((b) => b.hotelChanges ?? []),
  };
}

export function packageHotelStay(grid: PackageTourCostGridV1, batchId: string) {
  const { endsOn } = grid.tour;
  const startsOn = tourHotelCheckIn(grid.tour);
  const source = grid.purchaseBatches.find((batch) => batch.id === batchId);
  if (
    !source ||
    source.method !== 'STAY' ||
    grid.tour.package?.details?.destinations?.length
  )
    return { checkIn: startsOn, checkOut: endsOn };
  return {
    checkIn: source.checkIn > startsOn ? source.checkIn : startsOn,
    checkOut: source.checkOut < endsOn ? source.checkOut : endsOn,
  };
}
