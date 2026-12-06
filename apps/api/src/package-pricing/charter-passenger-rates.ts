import {
  packageRoomIdentity,
  type PackagePublishedSaleV1,
} from '@nora/contracts';
import { passengerRate, type PassengerRate } from './passenger-rates';

/** Excel sale amounts are per traveler; Sales room quotes sum their occupants.
 * Project passenger fares without changing either stored amount or booking totals.
 */
export function charterPassengerRates(
  sales: readonly PackagePublishedSaleV1[],
): PassengerRate[] {
  const rows = sales.flatMap((sale) => {
    const identity = packageRoomIdentity(sale.roomCode);
    if (!identity || sale.stays?.length) return [];
    const board = identity.board.replace(
      / · (?:کودک با تخت|کودک بدون تخت|نوزاد)$/,
      '',
    );
    return [
      {
        sale,
        identity,
        key: JSON.stringify([
          sale.publicationId,
          sale.hotelId,
          identity.roomTypeId,
          board,
          sale.checkIn,
          sale.checkOut,
        ]),
      },
    ];
  });
  return rows.flatMap(({ sale, identity, key }) => {
    const base = rows.find(
      (row) =>
        row.key === key &&
        row.identity.adults === 2 &&
        !row.identity.childAges.length,
    );
    const { adults, childAges } = identity;
    let kind: PassengerRate['kind'];
    let divisor = 1;
    let subtract = false;
    if (!childAges.length && adults === 1) kind = 'single';
    else if (!childAges.length && adults === 2) {
      kind = 'double';
      divisor = 2;
    } else if (!childAges.length && adults === 3 && base) {
      kind = 'extra';
      subtract = true;
    } else if (adults === 2 && childAges.length === 1 && base) {
      if (childAges[0]!.maxExclusive <= 2) kind = 'infant';
      else if (identity.board.endsWith(' · کودک بدون تخت'))
        kind = 'childWithoutBed';
      else if (identity.board.endsWith(' · کودک با تخت')) kind = 'childWithBed';
      else return [];
      subtract = true;
    } else return [];
    const rate = passengerRate(
      {
        kind,
        hotelId: sale.hotelId,
        roomTypeName: base?.sale.roomTypeName ?? sale.roomTypeName,
        checkIn: sale.checkIn,
        checkOut: sale.checkOut,
        ...(childAges[0]
          ? {
              childAgeMin: childAges[0].min,
              childAgeMaxExclusive: childAges[0].maxExclusive,
            }
          : {}),
      },
      [...sale.prices],
      [],
      subtract ? { hotel: [...base!.sale.prices], flight: [] } : undefined,
      divisor,
    );
    // Published Excel quotes already include every fare component; do not call
    // the whole package "hotel" or append ticket footer prices a second time.
    return rate ? [{ ...rate, hotel: [], flight: [] }] : [];
  });
}
