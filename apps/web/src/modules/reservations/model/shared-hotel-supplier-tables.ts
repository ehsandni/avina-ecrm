import { roomChildCounts } from './reservation-form';
import type {
  ReservationFormIntake,
  ReservationFormReferences,
} from './reservation-form';
import { sharedHotelSupplierScopes } from './shared-hotel-supplier-form';
import { supplierFormData } from './voucher-settings';
import { supplierPriceTableData } from './supplier-form-prices';

/** Shared by browser preview and the PDF renderer. No mixed-currency summation. */
export function sharedHotelSupplierTables(
  intake: ReservationFormIntake,
  refs: ReservationFormReferences,
) {
  const scopes = sharedHotelSupplierScopes(intake);
  if (scopes.length < 2) return [];
  const hotels: (string | number)[][] = [];
  const rooms: (string | number)[][] = [];
  const prices: (string | number)[][] = [];
  const totalOnly = scopes.every(
    (scope) =>
      scope.workflow.supplierFormSettings?.hotelRoomPrices?.rooms[0]?.mode ===
      'TOTAL',
  );
  scopes.forEach((scope, index) => {
    const data = supplierFormData(scope, refs);
    const number = index + 1;
    hotels.push([
      number,
      data.hotel,
      data.destination,
      data.stars,
      data.meal,
      data.checkIn,
      data.checkOut,
    ]);
    if (data.roomBreakdown.length)
      rooms.push(
        ...data.roomBreakdown.map((room) => [
          number,
          room.ordinal,
          room.roomType,
          room.adults,
          roomChildCounts(room.childAges).twoToSix,
          roomChildCounts(room.childAges).sixToTwelve,
          room.adults + room.childAges.length,
        ]),
      );
    else rooms.push([number, '-', data.roomType, '-', '-', '-', '-']);
    const table = supplierPriceTableData(scope);
    if (scope.workflow.supplierFormSettings?.hotelRoomPrices) {
      prices.push(
        ...table.rows
          .filter(
            (row) =>
              (row[0] !== 'TRANSFER' && row[0] !== 'TRANSFER ROUND TRIP') ||
              Boolean(
                scope.workflow.supplierFormSettings?.supplierFormPrices
                  ?.transferPp,
              ),
          )
          .map((row) => {
            if (totalOnly || table.headers.length !== 4)
              return [number, ...row];
            // Mixed hotels share a single sheet. Leave nightly columns unused.
            return [
              number,
              row[0]!,
              row[1]!,
              row[0] === 'TOTAL' ? '' : 'TOTAL',
              '',
              row[2]!,
              row[3]!,
            ];
          }),
      );
    } else {
      // Legacy column quotes are display-only; do not invent a calculated room total.
      prices.push([
        number,
        '-',
        'HOTEL',
        table.values[0] ?? '-',
        table.values[1] ?? '-',
        '-',
        '-',
      ]);
      if (scope.workflow.supplierFormSettings?.supplierFormPrices?.transferPp)
        prices.push([
          number,
          '-',
          table.headers[2] ?? 'TRANSFER',
          table.values[2] ?? '-',
          '-',
          '-',
          '-',
        ]);
    }
  });
  return [
    {
      code: '03',
      widths: [9, 28, 14, 7, 10, 16, 16],
      title: 'HOTEL INFORMATION',
      note: 'Accommodation',
      headers: [
        'HOTEL #',
        'HOTEL',
        'CITY',
        'STAR',
        'SERVICE',
        'CHECK-IN',
        'CHECK-OUT',
      ],
      rows: hotels,
    },
    {
      code: '03R',
      widths: [9, 8, 33, 10, 15, 15, 10],
      title: 'ROOM DETAILS',
      note: 'Room quantities by hotel',
      headers: [
        'HOTEL #',
        'ROOM',
        'ROOM TYPE',
        'ADULTS',
        'CHILDREN 2-6',
        'CHILDREN 6-12',
        'GUESTS',
      ],
      rows: rooms,
    },
    {
      code: '03P',
      widths: totalOnly ? [10, 15, 41, 10, 24] : [9, 11, 23, 17, 10, 9, 21],
      title: 'PURCHASE PRICES',
      note: 'Supplier quotation',
      headers: totalOnly
        ? [
            'HOTEL #',
            'ROOM',
            'ROOM TYPE / SERVICE',
            'NIGHTS',
            'STAY / SERVICE TOTAL',
          ]
        : [
            'HOTEL #',
            'ROOM',
            'ROOM TYPE / SERVICE',
            'Hotel P.P / Transfer P.P',
            'Ratio / COUNT',
            'NIGHTS',
            'PROPOSED PURCHASE',
          ],
      rows: prices,
    },
  ];
}
