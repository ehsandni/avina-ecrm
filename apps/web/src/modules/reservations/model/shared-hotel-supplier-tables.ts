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
        'TOTAL' &&
      !scope.workflow.supplierFormSettings?.supplierFormPrices?.transferPp,
  );
  const priceHeaders = [
    'HOTEL #',
    'SERVICE',
    'ROOM',
    totalOnly ? 'ROOM TYPE' : 'DETAILS',
    ...(totalOnly ? [] : ['RATE PER PERSON', 'RATIO', 'QTY']),
    'NIGHTS',
    'TOTAL',
  ];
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

    const table = supplierPriceTableData(
      scope,
      totalOnly ? 'default' : 'expanded',
    );
    const settings = scope.workflow.supplierFormSettings;
    const transfer = settings?.supplierFormPrices?.transferPp;
    if (!settings?.hotelRoomPrices) {
      // Legacy quotes supply rates, not individual room amounts.
      prices.push([
        number,
        'HOTEL',
        '-',
        data.roomType,
        table.values[0] ?? '-',
        table.values[1] ?? '-',
        '',
        '',
        '-',
      ]);
      if (transfer && scope.supplierDocumentKind !== 'HOTEL')
        prices.push([
          number,
          'TRANSFER',
          '',
          table.headers[2] ?? '-',
          table.values[2] ?? '-',
          '',
          '',
          '',
          '-',
        ]);
      return;
    }
    for (const row of table.rows) {
      const [item, detail, rate, factor, nights, amount] = row;
      if (item === 'TOTAL') {
        prices.push([
          number,
          'SUBTOTAL',
          ...Array<string>(priceHeaders.length - 3).fill(''),
          row.at(-1)!,
        ]);
      } else if (totalOnly) {
        prices.push([number, 'HOTEL', ...row]);
      } else if (item === 'TRANSFER' || item === 'TRANSFER ROUND TRIP') {
        if (transfer)
          prices.push([
            number,
            item,
            '',
            detail!,
            rate!,
            '',
            factor!,
            '',
            amount!,
          ]);
      } else {
        prices.push([
          number,
          'HOTEL',
          item!,
          detail!,
          rate!,
          factor!,
          '',
          nights!,
          amount!,
        ]);
      }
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
      widths: totalOnly
        ? [10, 15, 10, 31, 10, 24]
        : [9, 14, 7, 21, 13, 7, 6, 8, 15],
      title: 'PURCHASE PRICES',
      note: 'Supplier quotation',
      headers: priceHeaders,
      rows: prices,
    },
  ];
}
