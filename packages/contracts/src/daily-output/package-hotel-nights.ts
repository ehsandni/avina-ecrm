import { tourHotelCheckIn } from '../travel/tours';
import type {
  PackageTourCostGridV1,
  PackageTourHotelPurchaseBatchV1,
} from '../index';

/** A pre-dawn return may be a day after checkout. Never relabel a validity window as a stay. */
export function packageHotelNights(
  grid: PackageTourCostGridV1,
  batch?: PackageTourHotelPurchaseBatchV1,
) {
  if (
    batch?.method === 'STAY' &&
    !batch.flexibleNights &&
    !batch.registeredHotelRates &&
    !grid.tour.package.details?.destinations?.length &&
    batch.checkIn === tourHotelCheckIn(grid.tour) &&
    batch.checkOut <= grid.tour.endsOn &&
    batch.checkOut > batch.checkIn
  )
    return (Date.parse(batch.checkOut) - Date.parse(batch.checkIn)) / 86400000;
  return grid.nights;
}
