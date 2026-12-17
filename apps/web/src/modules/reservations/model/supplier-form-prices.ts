import { reservationTransferCounts } from './reservation-transfer-counts';
import {
  hotelNights,
  hotelRoomLineTotal,
  hotelTransferChargeableCount,
  reservationServicePurchaseTotal,
  moneyUnits,
  moneyDecimal,
  type VoucherSettingsV1,
} from '@nora/contracts';
import type { ReservationFormIntake } from './reservation-form';
import { supplierFormData } from './voucher-settings';
import { reservationFormPriceText } from './reservation-form-price';
export const supplierPriceColumns = [
  { key: 'pp', label: 'Hotel P.P' },
  { key: 'ratio', label: 'Ratio' },
  { key: 'transferPp', label: 'Transfer P.P' },
] as const;

export function supplierTransferCounts(intake: ReservationFormIntake) {
  if (intake.workflow.supplierFormSettings?.flags.transfer === false)
    return { outbound: 0, returning: 0 };
  return reservationTransferCounts(intake, supplierFormData(intake).passengers);
}
export function supplierPriceTableData(
  intake: ReservationFormIntake,
  layout: 'default' | 'expanded' = 'default',
) {
  if (intake.supplierDocumentKind && intake.supplierDocumentKind !== 'HOTEL') {
    const settings = intake.workflow.supplierFormSettings;
    const price = settings?.supplierFormPrices?.transferPp;
    const count = hotelTransferChargeableCount(
      settings?.hotelTransferCounts ?? { outbound: 0, returning: 0 },
      settings?.hotelTransferRoundTrip,
    );
    let total = '-';
    try {
      if (price) {
        reservationServicePurchaseTotal(price.amount, '1', 1);
        total = count
          ? reservationServicePurchaseTotal(price.amount, String(count), 1)
          : '0';
      }
    } catch {
      /* Incomplete quotation. */
    }
    return {
      headers: [
        settings?.hotelTransferRoundTrip ? 'ROUND TRIP P.P' : 'Transfer P.P',
        'QUANTITY',
        'TRANSFER TOTAL',
      ],
      values: [
        price ? price.amount + ' ' + price.currencyCode : '-',
        String(count),
        price ? total + ' ' + price.currencyCode : '-',
      ],
      rows: [
        [
          price ? price.amount + ' ' + price.currencyCode : '-',
          String(count),
          price ? total + ' ' + price.currencyCode : '-',
        ],
      ],
    };
  }
  const counts = supplierTransferCounts(intake);
  const settings = intake.workflow.supplierFormSettings;
  const prices = settings?.supplierFormPrices;
  const totals = new Map<string, bigint | null>();
  const addTotal = (amount: string, currency: string) => {
    if (totals.get(currency) !== null)
      totals.set(currency, (totals.get(currency) ?? 0n) + moneyUnits(amount));
  };
  const totalRows = (columns: number) =>
    [...totals].map(([currency, amount]) => [
      'TOTAL',
      ...Array<string>(columns - 2).fill(''),
      (amount === null ? '-' : moneyDecimal(amount)) + ' ' + currency,
    ]);
  if (settings?.hotelRoomPrices) {
    const quotation = settings.hotelRoomPrices;
    let nights = 0;
    try {
      nights = hotelNights(
        settings.text.checkIn ||
          intake.snapshot.hotelSelection?.checkInDate ||
          '',
        settings.text.checkOut ||
          intake.snapshot.hotelSelection?.checkOutDate ||
          '',
      );
    } catch {
      /* Never guess invalid stay length. */
    }
    const isTotal = quotation.rooms[0]?.mode === 'TOTAL';
    const compact = isTotal && layout === 'default';
    const rows = quotation.rooms.map((price) => {
      let amount = '-';
      try {
        amount = hotelRoomLineTotal(price, nights);
        addTotal(amount, quotation.currencyCode);
      } catch {
        totals.set(quotation.currencyCode, null);
        /* Unavailable quote. */
      }
      return [
        String(price.roomOrdinal),
        settings.rooms?.find((room) => room.ordinal === price.roomOrdinal)
          ?.roomTypeNameSnapshot ?? '-',
        ...(compact
          ? []
          : isTotal
            ? ['', '']
            : [
                price.baseAmount + ' ' + quotation.currencyCode,
                price.factor ?? '-',
              ]),
        String((price.nights ?? nights) || '-'),
        amount + ' ' + quotation.currencyCode,
      ];
    });
    const trf = prices?.transferPp;
    const transferCounts = settings.hotelTransferCounts ?? {
      outbound: counts.outbound ?? 0,
      returning: counts.returning ?? 0,
    };
    const count = hotelTransferChargeableCount(
      transferCounts,
      settings.hotelTransferRoundTrip,
    );
    let total = '-';
    try {
      if (trf) {
        total =
          count === 0
            ? '0'
            : reservationServicePurchaseTotal(trf.amount, String(count), 1);
        if (intake.supplierDocumentKind !== 'HOTEL')
          addTotal(total, trf.currencyCode);
      }
    } catch {
      if (trf && intake.supplierDocumentKind !== 'HOTEL')
        totals.set(trf.currencyCode, null);
      /* Unavailable quote. */
    }
    const includesTransfer =
      intake.supplierDocumentKind !== 'HOTEL' && (!isTotal || Boolean(trf));
    if (includesTransfer) {
      const transferRate = trf ? trf.amount + ' ' + trf.currencyCode : '-';
      rows.push([
        settings.hotelTransferRoundTrip ? 'TRANSFER ROUND TRIP' : 'TRANSFER',
        'ARRIVAL: ' +
          transferCounts.outbound +
          ' / DEPARTURE: ' +
          transferCounts.returning +
          (compact ? ' · ' + transferRate + ' × ' + count : ''),
        ...(compact ? [] : [transferRate, String(count)]),
        '-',
        trf ? total + ' ' + trf.currencyCode : '-',
      ]);
    }
    if (compact)
      return {
        headers: includesTransfer
          ? ['ROOM / SERVICE', 'DETAILS', 'NIGHTS', 'STAY / SERVICE TOTAL']
          : ['ROOM', 'ROOM TYPE', 'NIGHTS', 'ROOM TOTAL'],
        values: rows[0] ?? [],
        rows: [...rows, ...totalRows(4)],
      };
    return {
      headers: [
        includesTransfer ? 'ROOM / SERVICE' : 'ROOM',
        includesTransfer ? 'DETAILS' : 'ROOM TYPE',
        includesTransfer ? 'RATE PER PERSON' : 'Hotel P.P',
        includesTransfer ? 'RATIO / PAX' : 'Ratio',
        'NIGHTS',
        'PROPOSED PURCHASE',
      ],
      values: rows[0] ?? [],
      rows: [...rows, ...totalRows(6)],
    };
  }
  const legacy = {
    headers: [
      'Hotel P.P',
      'Ratio',
      `Transfer P.P (ARRIVAL: ${counts.outbound ?? '-'} / DEPARTURE: ${counts.returning ?? '-'})`,
    ],
    values: supplierPriceColumns.map(({ key }) =>
      prices?.[key]
        ? key === 'ratio'
          ? prices.ratio!.amount
          : reservationFormPriceText(
              [prices[key] as { amount: string; currencyCode: string }],
              'code',
            )
        : '-',
    ),
  };
  const rows = [legacy.values];
  let nights = 0;
  try {
    nights = hotelNights(
      settings?.text.checkIn ||
        intake.snapshot.hotelSelection?.checkInDate ||
        '',
      settings?.text.checkOut ||
        intake.snapshot.hotelSelection?.checkOutDate ||
        '',
    );
    if (prices?.pp && prices.ratio) {
      const amount = reservationServicePurchaseTotal(
        prices.pp.amount,
        prices.ratio.amount,
        nights,
      );
      addTotal(amount, prices.pp.currencyCode);
      rows.push([
        'HOTEL TOTAL',
        String(nights) + ' NIGHTS',
        amount + ' ' + prices.pp.currencyCode,
      ]);
    }
  } catch {
    if (prices?.pp) totals.set(prices.pp.currencyCode, null);
    /* Incomplete quotation must not produce a guessed total. */
  }
  if (prices?.pp && !prices.ratio) totals.set(prices.pp.currencyCode, null);
  const count = hotelTransferChargeableCount(
    settings?.hotelTransferCounts ?? {
      outbound: counts.outbound ?? 0,
      returning: counts.returning ?? 0,
    },
    settings?.hotelTransferRoundTrip,
  );
  try {
    if (prices?.transferPp) {
      const amount = count
        ? reservationServicePurchaseTotal(
            prices.transferPp.amount,
            String(count),
            1,
          )
        : '0';
      addTotal(amount, prices.transferPp.currencyCode);
      rows.push([
        'TRANSFER TOTAL',
        String(count) + ' PAX',
        amount + ' ' + prices.transferPp.currencyCode,
      ]);
    }
  } catch {
    if (prices?.transferPp) totals.set(prices.transferPp.currencyCode, null);
    /* Incomplete transfer quotation. */
  }
  return { ...legacy, rows: [...rows, ...totalRows(3)] };
}
/** Blank columns are omitted; partially entered money/currency is never silently lost. */
export function normalizeSupplierFormPrices(
  prices: VoucherSettingsV1['supplierFormPrices'],
  currencies: readonly { code: string }[],
) {
  return Object.fromEntries(
    supplierPriceColumns.flatMap(({ key }) => {
      const price = prices?.[key];
      if (
        !price ||
        (!price.amount.trim() && (key === 'ratio' || !price.currencyCode))
      )
        return [];
      if (
        !/^\d{1,18}(?:\.\d{1,4})?$/.test(price.amount) ||
        (key !== 'ratio' &&
          !currencies.some((currency) => currency.code === price.currencyCode))
      )
        throw Error('مبلغ و ارز هر ستون قیمت را کامل و از فهرست انتخاب کنید.');
      return [[key, key === 'ratio' ? { amount: price.amount } : { ...price }]];
    }),
  );
}

/** Room defaults alone must not erase an existing legacy quotation. */
export function normalizeSupplierDraftPrices(
  draft: Pick<
    VoucherSettingsV1,
    | 'hotelRoomPrices'
    | 'supplierFormPrices'
    | 'hotelTransferSeparate'
    | 'hotelTransferSplit'
  >,
  currencies: Parameters<typeof normalizeSupplierFormPrices>[1],
) {
  if (!draft.hotelRoomPrices)
    return normalizeSupplierFormPrices(draft.supplierFormPrices, currencies);
  const transfer = draft.supplierFormPrices?.transferPp;
  // Selecting the hotel currency also preselects it in the optional transfer field.
  const inheritedOnly =
    transfer &&
    !transfer.amount.trim() &&
    transfer.currencyCode === draft.hotelRoomPrices.currencyCode &&
    !draft.hotelTransferSeparate &&
    !draft.hotelTransferSplit;
  return normalizeSupplierFormPrices(
    transfer && !inheritedOnly ? { transferPp: transfer } : {},
    currencies,
  );
}

/** Only save the quotation and its selected broker, leaving unrelated edits alone. */
export function supplierPriceDraft(
  saved: VoucherSettingsV1,
  draft: VoucherSettingsV1,
): VoucherSettingsV1 {
  const result = { ...saved };
  if (
    draft.brokerId &&
    (draft.brokerId !== saved.brokerId || !saved.text.broker.trim()) &&
    draft.text.broker.trim()
  ) {
    result.brokerId = draft.brokerId;
    result.text = {
      ...saved.text,
      broker: draft.text.broker,
    };
    if (draft.brokerId !== saved.brokerId) {
      result.text.leaderName = '';
      result.text.leaderPhone = '';
      delete result.leaderId;
    }
  }
  for (const key of [
    'hotelRoomPrices',
    'hotelPurchasePrices',
    'supplierFormPrices',
    'hotelTransferSeparate',
    'hotelTransferSplit',
    'hotelTransferRoundTrip',
    'hotelTransferReturn',
    'hotelTransferCounts',
    'transferBrokerId',
    'transferBrokerName',
  ] as const) {
    if (draft[key] === undefined) delete result[key];
    else Object.assign(result, { [key]: structuredClone(draft[key]) });
  }
  return result;
}
