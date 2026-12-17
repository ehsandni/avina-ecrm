'use client';
import {
  hotelRoomLineTotal,
  hotelRoomQuotationTotal,
  type ReservationRoomPriceV1,
  hotelTransferChargeableCount,
  reservationServicePurchaseTotal,
  type VoucherSettingsV1,
} from '@nora/contracts';
import { useRef } from 'react';
import { ReservationPurchaseBrokerLookup } from './reservation-purchase-broker-lookup';
import { cleanSalesMoney, MoneyInput } from '@/components/ui/money-input';
import { Input } from '@/components/ui/form-controls';
import { ReservationCurrencySelect } from './reservation-currencies';
import styles from './hotel-room-quotation-editor.module.css';
export function HotelRoomQuotationEditor({
  draft,
  requestId,
  purchaseRoot,
  update,
  currencies,
  busy,
  hasTransfer = true,
  canSplitTransfers = true,
  nights,
  hotelBroker,
  transferLimit = 500,
}: {
  draft: VoucherSettingsV1;
  requestId: string;
  purchaseRoot?: string | undefined;
  update: (value: VoucherSettingsV1) => void;
  currencies: readonly { code: string; name: string }[];
  busy: boolean;
  hasTransfer?: boolean;
  canSplitTransfers?: boolean;
  nights: number;
  hotelBroker?: { id: string; name: string } | null;
  transferLimit?: number;
}) {
  const transferCurrencyOverridden = useRef(
    Boolean(
      draft.supplierFormPrices?.transferPp?.currencyCode &&
      draft.supplierFormPrices.transferPp.currencyCode !==
        draft.hotelRoomPrices?.currencyCode,
    ),
  );
  const roundTrip = draft.hotelTransferRoundTrip ?? true;
  const rooms = draft.rooms ?? [];
  const isTotal = draft.hotelRoomPrices?.rooms[0]?.mode === 'TOTAL';
  const prices = rooms.map<ReservationRoomPriceV1>(
    ({ ordinal }) =>
      draft.hotelRoomPrices?.rooms.find((p) => p.roomOrdinal === ordinal) ??
      (isTotal
        ? { roomOrdinal: ordinal, mode: 'TOTAL', baseAmount: '' }
        : { roomOrdinal: ordinal, baseAmount: '', factor: '2' }),
  );
  const previous = useRef<ReservationRoomPriceV1[]>([]);
  function switchMode(total: boolean) {
    if (total === isTotal) return;
    const next = prices.map<ReservationRoomPriceV1>((price) => {
      const prior = previous.current.find(
        (p) => p.roomOrdinal === price.roomOrdinal,
      );
      const common = {
        roomOrdinal: price.roomOrdinal,
        ...(price.nights !== undefined ? { nights: price.nights } : {}),
      };
      if (!total)
        return {
          ...common,
          baseAmount: prior?.baseAmount ?? '',
          factor: prior?.factor ?? '2',
        };
      // Seed a new total with the existing quote, never with the nightly unit rate.
      let amount = '';
      try {
        amount = hotelRoomLineTotal(price, nights);
      } catch {
        /* Still editing. */
      }
      return {
        ...common,
        mode: 'TOTAL',
        baseAmount: prior?.baseAmount ?? amount,
      };
    });
    previous.current = prices;
    update({ ...draft, hotelRoomPrices: { currencyCode, rooms: next } });
  }
  const currencyCode = draft.hotelRoomPrices?.currencyCode ?? '';
  const transfer = draft.supplierFormPrices?.transferPp ?? {
    amount: '',
    currencyCode: '',
  };
  const counts = draft.hotelTransferCounts ?? { outbound: 0, returning: 0 };
  const total = (price: ReservationRoomPriceV1) => {
    try {
      return hotelRoomLineTotal(price, nights);
    } catch {
      return '—';
    }
  };
  let sum = '—';
  try {
    sum = hotelRoomQuotationTotal(
      prices,
      nights,
      rooms.map((room) => room.ordinal),
    );
  } catch {
    /* Incomplete draft. */
  }
  let transferTotal = '—';
  try {
    if (transfer.amount && transfer.currencyCode) {
      const count = draft.hotelTransferSplit
        ? counts.outbound
        : hotelTransferChargeableCount(counts, roundTrip);
      transferTotal =
        count === 0
          ? '0'
          : reservationServicePurchaseTotal(transfer.amount, String(count), 1);
    }
  } catch {
    /* Incomplete draft. */
  }
  let returnTotal = '—';
  try {
    const price = draft.hotelTransferReturn;
    if (price?.amount && price.currencyCode) {
      reservationServicePurchaseTotal(price.amount, '1', 1);
      returnTotal = counts.returning
        ? reservationServicePurchaseTotal(
            price.amount,
            String(counts.returning),
            1,
          )
        : '0';
    }
  } catch {
    /* Incomplete return draft. */
  }
  return (
    <div className={styles.editor}>
      <div className={styles.toolbar}>
        <div className={styles.modes} role="group" aria-label="روش محاسبه هتل">
          <button
            type="button"
            disabled={busy}
            aria-pressed={!isTotal}
            onClick={() => switchMode(false)}
          >
            شبانه با ضریب
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={isTotal}
            onClick={() => switchMode(true)}
          >
            توتال
          </button>
        </div>
        <div className={styles.currency}>
          <span>ارز خرید هتل</span>
          <ReservationCurrencySelect
            label="ارز خرید هتل"
            value={currencyCode}
            currencies={currencies}
            disabled={busy}
            onChange={(currencyCode) =>
              update({
                ...draft,
                hotelRoomPrices: { currencyCode, rooms: prices },
                ...(hasTransfer && !transferCurrencyOverridden.current
                  ? {
                      supplierFormPrices: {
                        ...draft.supplierFormPrices,
                        transferPp: { ...transfer, currencyCode },
                      },
                    }
                  : {}),
              })
            }
          />
        </div>
      </div>
      <p className={styles.hint}>
        {isTotal
          ? 'مبلغ کل اقامت هر اتاق را وارد کنید. تعداد شب فقط برای نمایش است.'
          : 'خرید هر اتاق = نرخ هر نفر در شب × ضریب × تعداد شب'}
      </p>
      <div className={styles.quotation}>
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th>اتاق</th>
              <th>نوع اتاق</th>
              {!isTotal && (
                <>
                  <th>Hotel P.P</th>
                  <th>Ratio</th>
                </>
              )}
              <th>تعداد شب</th>
              <th>{isTotal ? 'کل اقامت اتاق' : 'قیمت پیشنهادی خرید'}</th>
            </tr>
          </thead>
          <tbody>
            {rooms.map((room, index) => {
              const price = prices[index]!;
              const change = (next: ReservationRoomPriceV1) =>
                update({
                  ...draft,
                  hotelRoomPrices: {
                    currencyCode,
                    rooms: prices.map((p) => (p === price ? next : p)),
                  },
                });
              const count = price.nights ?? nights;
              const amountInput = (
                <MoneyInput
                  aria-label={
                    (isTotal ? 'مبلغ کل اتاق ' : 'Hotel P.P اتاق ') +
                    room.ordinal
                  }
                  value={price.baseAmount}
                  disabled={busy}
                  onValueChange={(baseAmount) =>
                    change({ ...price, baseAmount })
                  }
                />
              );
              return (
                <tr key={room.ordinal}>
                  <td>
                    <span aria-hidden="true">اتاق</span>
                    {room.ordinal}
                  </td>
                  <td>
                    <span aria-hidden="true">نوع اتاق</span>
                    <bdi>{room.roomTypeNameSnapshot}</bdi>
                  </td>
                  {price.mode !== 'TOTAL' && (
                    <>
                      <td>
                        <span aria-hidden="true" dir="ltr">
                          Hotel P.P
                        </span>
                        {amountInput}
                      </td>
                      <td className={styles.short}>
                        <span aria-hidden="true" dir="ltr">
                          Ratio
                        </span>
                        <MoneyInput
                          aria-label={'Ratio اتاق ' + room.ordinal}
                          value={price.factor}
                          disabled={busy}
                          onValueChange={(factor) =>
                            change({ ...price, factor })
                          }
                        />
                      </td>
                    </>
                  )}
                  <td className={styles.short}>
                    <span aria-hidden="true">تعداد شب</span>
                    <Input
                      inputMode="numeric"
                      dir="ltr"
                      aria-label={'تعداد شب اتاق ' + room.ordinal}
                      disabled={busy}
                      value={count > 0 ? count : ''}
                      aria-invalid={!(count > 0)}
                      onChange={(event) => {
                        const value = cleanSalesMoney(event.target.value);
                        if (
                          /^\d*$/.test(value) &&
                          Number.isSafeInteger(Number(value))
                        )
                          change({ ...price, nights: Number(value) });
                      }}
                    />
                  </td>
                  <td dir="ltr">
                    <span aria-hidden="true" dir="rtl">
                      {isTotal ? 'کل اقامت اتاق' : 'قیمت پیشنهادی خرید'}
                    </span>
                    {isTotal ? (
                      <div className={styles.amount}>
                        {amountInput}
                        <bdi>{currencyCode}</bdi>
                      </div>
                    ) : (
                      <bdi>
                        {total(price)} {currencyCode}
                      </bdi>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className={styles.sum} aria-live="polite">
        جمع پیشنهادی خرید هتل:{' '}
        <bdi>
          {sum} {currencyCode}
        </bdi>
      </p>
      {hasTransfer && (
        <fieldset className={styles.transfer}>
          <legend>ترانسفر این هتل</legend>
          <div className={styles.options}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={busy}
                checked={draft.hotelTransferSeparate === true}
                onChange={(event) => {
                  const next = {
                    ...draft,
                    hotelTransferSeparate: event.target.checked,
                  };
                  if (!event.target.checked) {
                    next.hotelTransferSplit = false;
                    delete next.hotelTransferReturn;
                    delete next.transferBrokerId;
                    delete next.transferBrokerName;
                  }
                  update(next);
                }}
              />
              کارگزار ترانسفر جدا از هتل
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={busy}
                checked={!roundTrip}
                onChange={(event) => {
                  const next = {
                    ...draft,
                    hotelTransferRoundTrip: !event.target.checked,
                  };
                  if (!event.target.checked) {
                    next.hotelTransferSplit = false;
                    delete next.hotelTransferReturn;
                    next.hotelTransferCounts = {
                      outbound: counts.outbound,
                      returning: counts.outbound,
                    };
                  }
                  update(next);
                }}
              />
              قیمت رفت یا برگشت جدا
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={
                  busy ||
                  !draft.hotelTransferSeparate ||
                  !canSplitTransfers ||
                  roundTrip
                }
                checked={draft.hotelTransferSplit ?? false}
                onChange={(event) => {
                  const next = {
                    ...draft,
                    hotelTransferSplit: event.target.checked,
                  };
                  if (event.target.checked) {
                    next.hotelTransferSeparate = true;
                    next.hotelTransferRoundTrip = false;
                    next.hotelTransferReturn = draft.hotelTransferReturn ?? {
                      amount: transfer.amount,
                      currencyCode: transfer.currencyCode,
                    };
                  } else delete next.hotelTransferReturn;
                  update(next);
                }}
              />
              {purchaseRoot
                ? 'آژانس رفت و برگشت جدا'
                : 'کارگزار رفت و برگشت جدا'}
            </label>
          </div>
          <div className={styles.fields}>
            {draft.hotelTransferSeparate === true && (
              <ReservationPurchaseBrokerLookup
                purchaseRoot={purchaseRoot}
                requestId={requestId}
                label={
                  purchaseRoot
                    ? draft.hotelTransferSplit
                      ? 'آژانس ترانسفر رفت'
                      : 'آژانس ترانسفر'
                    : draft.hotelTransferSplit
                      ? 'کارگزار ترانسفر رفت'
                      : 'کارگزار ترانسفر'
                }
                value={
                  draft.transferBrokerId
                    ? {
                        id: draft.transferBrokerId,
                        name: draft.transferBrokerName ?? '',
                      }
                    : (hotelBroker ??
                      (draft.brokerId
                        ? { id: draft.brokerId, name: draft.text.broker }
                        : null))
                }
                onChange={(value) => {
                  const next = {
                    ...draft,
                    hotelTransferSeparate: Boolean(
                      value && value.id !== (hotelBroker?.id ?? draft.brokerId),
                    ),
                  };
                  if (!next.hotelTransferSeparate) {
                    next.hotelTransferSplit = false;
                    delete next.hotelTransferReturn;
                  }
                  if (value) {
                    next.transferBrokerId = value.id;
                    next.transferBrokerName = value.name;
                  } else {
                    delete next.transferBrokerId;
                    delete next.transferBrokerName;
                  }
                  update(next);
                }}
              />
            )}

            <label>
              <span>قیمت ترانسفر</span>
              <MoneyInput
                className="rounded-md"
                aria-label={
                  roundTrip ? 'Transfer P.P رفت‌وبرگشت' : 'Transfer P.P'
                }
                value={transfer.amount}
                disabled={busy}
                onValueChange={(amount) =>
                  update({
                    ...draft,
                    supplierFormPrices: {
                      ...draft.supplierFormPrices,
                      transferPp: { ...transfer, amount },
                    },
                  })
                }
              />
            </label>
            <div>
              <span>ارز ترانسفر</span>
              <ReservationCurrencySelect
                label="ارز ترانسفر"
                value={transfer.currencyCode}
                currencies={currencies}
                disabled={busy}
                onChange={(currencyCode) => {
                  transferCurrencyOverridden.current = true;
                  update({
                    ...draft,
                    supplierFormPrices: {
                      ...draft.supplierFormPrices,
                      transferPp: { ...transfer, currencyCode },
                    },
                  });
                }}
              />
            </div>
            {(roundTrip
              ? (['outbound'] as const)
              : (['outbound', 'returning'] as const)
            ).map((key) => (
              <label key={key}>
                {roundTrip
                  ? 'تعداد نفرات ترانسفر رفت‌وبرگشت'
                  : key === 'outbound'
                    ? 'تعداد ترانسفر رفت'
                    : 'تعداد ترانسفر برگشت'}
                <Input
                  type="number"
                  min="0"
                  max={transferLimit}
                  aria-invalid={counts[key] > transferLimit}
                  step="1"
                  disabled={busy}
                  value={counts[key]}
                  onChange={(event) =>
                    update({
                      ...draft,
                      hotelTransferCounts: {
                        ...counts,
                        [key]: Number(event.target.value),
                        ...(roundTrip
                          ? { returning: Number(event.target.value) }
                          : {}),
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
          {draft.hotelTransferSplit && (
            <fieldset className={styles.fields}>
              <legend>ترانسفر برگشت</legend>
              <p>
                جمع ترانسفر برگشت:{' '}
                <bdi>
                  {returnTotal} {draft.hotelTransferReturn?.currencyCode}
                </bdi>
              </p>
              <ReservationPurchaseBrokerLookup
                purchaseRoot={purchaseRoot}
                requestId={requestId}
                label={
                  purchaseRoot ? 'آژانس ترانسفر برگشت' : 'کارگزار ترانسفر برگشت'
                }
                value={
                  draft.hotelTransferReturn?.brokerId
                    ? {
                        id: draft.hotelTransferReturn.brokerId,
                        name: draft.hotelTransferReturn.brokerName ?? '',
                      }
                    : null
                }
                onChange={(value) => {
                  const next = {
                    amount: '',
                    currencyCode: '',
                    ...draft.hotelTransferReturn,
                  };
                  if (value) {
                    next.brokerId = value.id;
                    next.brokerName = value.name;
                  } else {
                    delete next.brokerId;
                    delete next.brokerName;
                  }
                  update({ ...draft, hotelTransferReturn: next });
                }}
              />
              <label>
                <span>قیمت ترانسفر برگشت</span>
                <MoneyInput
                  className="rounded-md"
                  aria-label="Transfer P.P برگشت"
                  value={draft.hotelTransferReturn?.amount ?? ''}
                  disabled={busy}
                  onValueChange={(amount) =>
                    update({
                      ...draft,
                      hotelTransferReturn: {
                        currencyCode: '',
                        ...draft.hotelTransferReturn,
                        amount,
                      },
                    })
                  }
                />
              </label>
              <div>
                <span>ارز ترانسفر برگشت</span>
                <ReservationCurrencySelect
                  label="ارز ترانسفر برگشت"
                  value={draft.hotelTransferReturn?.currencyCode ?? ''}
                  currencies={currencies}
                  disabled={busy}
                  onChange={(currencyCode) =>
                    update({
                      ...draft,
                      hotelTransferReturn: {
                        amount: '',
                        ...draft.hotelTransferReturn,
                        currencyCode,
                      },
                    })
                  }
                />
              </div>
            </fieldset>
          )}
          <p className={styles.transferSum}>
            {draft.hotelTransferSplit ? 'جمع ترانسفر رفت:' : 'جمع ترانسفر:'}{' '}
            <bdi>
              {transferTotal} {transfer.currencyCode}
            </bdi>
          </p>
          <p>
            {Math.max(counts.outbound, counts.returning) > transferLimit && (
              <span role="alert">
                تعداد نفرات ترانسفر از تعداد مسافران مشمول قرارداد بیشتر است.
              </span>
            )}
          </p>
        </fieldset>
      )}
    </div>
  );
}
