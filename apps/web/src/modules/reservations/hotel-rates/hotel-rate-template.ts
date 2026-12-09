import { createReservationXlsx } from '../foundation/reservation-xlsx';
import { packageHotelHeaders } from './package-hotel-excel';

export function createHotelRateTemplate() {
  return createReservationXlsx(
    [[...packageHotelHeaders, '09 dec 5 night', '09 dec 6 night']],
    { layout: 'hotel-rates' },
  );
}
