'use client';
import { purchaseApiRoot } from './purchase-api-root';
import { useCallback, useRef, useState } from 'react';
import {
  moneyUnits,
  moneyDecimal,
  hotelNights,
  assertReservationTransferCounts,
  reservationTransferPassengerLimit,
  hotelTransferChargeableCount,
  hotelRoomQuotationTotal,
  reservationHotelStays,
  reservationHotelTransferLegKeys,
  reservationHotelTransferCounts,
  reservationServicePurchaseTotal,
  type ReservationIntakeV1,
  type TravelWorkflowStateV1,
  type VoucherSettingsV1,
  type ReservationPurchaseBatchInputV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { refreshAuthenticatedSession } from '@/lib/auth-session';
import { PurchaseFxRate } from '@/modules/finance/purchase-fx/purchase-fx';
import { ContractProfit } from '@/modules/finance/components/contract-profit';
import { useAccessPermissions } from '@/modules/iam/access-context';
import { hotelFormScope } from '../model/hotel-form-scope';
import { contractHotelTransferCounts } from '../model/hotel-transfer-counts';
import { defaultSupplierFormSettings } from '../model/voucher-settings';
import { HotelRoomQuotationEditor } from './hotel-room-quotation-editor';
import { ReservationPurchaseBrokerLookup } from './reservation-purchase-broker-lookup';
import { useReservationCurrencies } from './reservation-currencies';
import { travelRequest } from './travel-workflow-form';
import type { Option } from '../hotel-rates/controls';
type Request = ReservationIntakeV1 & {
  workflow?: TravelWorkflowStateV1 | null;
};
function purchaseProposal(source: ReturnType<typeof hotelFormScope>) {
  // A saved draft, including a deliberate clear, supersedes the sent copy.
  const settings =
    source.workflow.supplierFormSettings ??
    source.workflow.sentSupplierFormSettings;
  const proposal = defaultSupplierFormSettings(
    settings
      ? {
          ...source,
          workflow: { ...source.workflow, supplierFormSettings: settings },
        }
      : source,
    {},
  );
  const legacy = settings?.supplierFormPrices;
  const room = proposal.rooms?.[0];
  // The legacy ratio applies to the whole stay. Never repeat it per room.
  if (
    settings &&
    settings.hotelRoomPrices === undefined &&
    room &&
    proposal.rooms?.length === 1 &&
    legacy?.pp &&
    legacy.ratio
  ) {
    proposal.hotelRoomPrices = {
      currencyCode: legacy.pp.currencyCode,
      rooms: [
        {
          roomOrdinal: room.ordinal,
          baseAmount: legacy.pp.amount,
          factor: legacy.ratio.amount,
        },
      ],
    };
  }
  if (
    settings?.hotelPurchasePrices?.length === 1 &&
    !legacy &&
    settings.hotelRoomPrices === undefined &&
    room &&
    proposal.rooms?.length === 1
  ) {
    const total = settings.hotelPurchasePrices[0]!;
    proposal.hotelRoomPrices = {
      currencyCode: total.currencyCode,
      rooms: [
        {
          roomOrdinal: room.ordinal,
          mode: 'TOTAL',
          baseAmount: total.amount,
        },
      ],
    };
  }
  return proposal;
}

export function HotelStayPurchases({
  request,
  purchaseRoot,
  onSaved,
}: {
  request: Request;
  purchaseRoot?: string | undefined;
  onSaved: () => void;
}) {
  const canProfit = useAccessPermissions()?.includes('finance.read');
  const totals = new Map<string, bigint>();
  for (const purchase of request.servicePurchases ?? []) {
    if (!['HOTEL', 'TRANSFER'].includes(purchase.serviceKind)) continue;
    totals.set(
      purchase.currencyCode,
      (totals.get(purchase.currencyCode) ?? 0n) + moneyUnits(purchase.amount),
    );
  }
  return (
    <div className="grid gap-4">
      {reservationHotelStays(request.snapshot).map((stay) => (
        <HotelStayPurchase
          key={stay.key + ':' + request.purchaseVersion}
          purchaseRoot={purchaseRoot}
          request={request}
          stayKey={stay.key}
          onSaved={onSaved}
        />
      ))}
      {!!totals.size && (
        <section className="rounded-xl border border-border p-3">
          <h3>جمع خریدهای ثبت‌شده هتل‌ها و ترانسفر</h3>
          {[...totals].map(([currency, units]) => (
            <p key={currency}>
              <bdi>
                {moneyDecimal(units)} {currency}
              </bdi>
            </p>
          ))}
        </section>
      )}
      {canProfit && <ContractProfit id={request.contractId} />}
    </div>
  );
}
export function HotelStayPurchase({
  onStage,
  request,
  purchaseRoot,
  stayKey,
  onSaved,
}: {
  request: Request;
  purchaseRoot?: string | undefined;
  onStage?: (
    body: ReservationPurchaseBatchInputV1,
    details?: { supplierName: string; supplierNames?: Record<string, string> },
  ) => void;
  stayKey: string;
  onSaved: () => void;
}) {
  const scoped = hotelFormScope(
    {
      ...request,
      workflow:
        request.workflow ??
        ({
          roomOrder: [],
          ageOverrides: {},
          note: '',
        } as unknown as TravelWorkflowStateV1),
    },
    stayKey,
  );
  const quote = purchaseProposal(scoped);
  if (purchaseRoot) {
    delete quote.transferBrokerId;
    delete quote.transferBrokerName;
    if (quote.hotelTransferReturn) {
      delete quote.hotelTransferReturn.brokerId;
      delete quote.hotelTransferReturn.brokerName;
    }
  }
  const transferKeys = reservationHotelTransferLegKeys(
    request.snapshot,
    stayKey,
  );
  const purchase = request.servicePurchases?.find(
    (p) => p.serviceClientKey === stayKey,
  );
  const outboundKey =
    transferKeys.find(
      (key) =>
        reservationHotelTransferCounts(request.snapshot, stayKey, [key], {
          outbound: 1,
          returning: 0,
        }).outbound === 1,
    ) ?? transferKeys[0]!;
  const returnKey = transferKeys.find((key) => key !== outboundKey);
  const transfer = request.servicePurchases?.find(
    (p) =>
      p.serviceClientKey === outboundKey ||
      p.coveredServiceClientKeys?.includes(outboundKey),
  );
  const returnPurchase = request.servicePurchases?.find(
    (p) =>
      p.serviceClientKey === returnKey &&
      (p.coveredServiceClientKeys?.length ?? 1) === 1,
  );
  const initialCounts = contractHotelTransferCounts(request.snapshot, stayKey);
  const defaultRoundTrip =
    quote.hotelTransferRoundTrip ?? !request.workflow?.supplierFormSettings;
  const [draft, setDraft] = useState<VoucherSettingsV1>(() => ({
    ...quote,
    hotelTransferSeparate: quote.hotelTransferSeparate === true,
    hotelTransferSplit:
      quote.hotelTransferSeparate === true && quote.hotelTransferSplit === true,
    hotelTransferRoundTrip: defaultRoundTrip,
    hotelTransferCounts:
      request.workflow?.supplierFormSettings?.hotelTransferRoundTrip &&
      quote.hotelTransferCounts
        ? { ...quote.hotelTransferCounts }
        : defaultRoundTrip
          ? {
              outbound: Math.max(
                initialCounts.outbound,
                initialCounts.returning,
              ),
              returning: Math.max(
                initialCounts.outbound,
                initialCounts.returning,
              ),
            }
          : initialCounts,
    ...(transfer
      ? {
          transferBrokerId: transfer.supplierOrganizationId,
          transferBrokerName: transfer.supplierName,
          hotelTransferSeparate: quote.hotelTransferSeparate === true,
          hotelTransferSplit:
            quote.hotelTransferSeparate === true &&
            quote.hotelTransferSplit === true,
          hotelTransferRoundTrip: transfer.hotelTransferRoundTrip ?? false,
        }
      : {}),
    ...(returnPurchase?.pricingCalculation &&
    quote.hotelTransferSeparate === true &&
    quote.hotelTransferSplit === true
      ? {
          hotelTransferSplit: true,
          hotelTransferSeparate: true,
          hotelTransferReturn: {
            amount: returnPurchase.pricingCalculation.baseAmount,
            currencyCode: returnPurchase.currencyCode,
            brokerId: returnPurchase.supplierOrganizationId,
            brokerName: returnPurchase.supplierName,
          },
        }
      : {}),
    ...(purchase?.roomPrices
      ? {
          hotelRoomPrices: {
            currencyCode: purchase.currencyCode,
            rooms: [...purchase.roomPrices],
          },
        }
      : {}),
    ...(transfer?.pricingCalculation
      ? {
          supplierFormPrices: {
            ...quote.supplierFormPrices,
            transferPp: {
              amount: transfer.pricingCalculation.baseAmount,
              currencyCode: transfer.currencyCode,
            },
          },
          hotelTransferCounts: {
            outbound:
              transfer.hotelTransferCounts?.outbound ??
              transfer.pricingCalculation.chargeablePassengerCount ??
              0,
            returning:
              returnPurchase?.hotelTransferCounts?.returning ??
              transfer.hotelTransferCounts?.returning ??
              0,
          },
        }
      : {}),
    ...(transfer?.hotelTransferCounts
      ? { hotelTransferCounts: { ...transfer.hotelTransferCounts } }
      : {}),
  }));
  const hotel = {
    ...scoped.snapshot.hotelSelection!,
    rooms: draft.rooms?.length
      ? draft.rooms.map((room) => ({ ...room, roomTypeId: '' }))
      : scoped.snapshot.hotelSelection!.rooms,
    checkInDate:
      draft.text.checkIn || scoped.snapshot.hotelSelection!.checkInDate,
    checkOutDate:
      draft.text.checkOut || scoped.snapshot.hotelSelection!.checkOutDate,
  };
  const [broker, setBroker] = useState<Option | null>(
    purchase
      ? { id: purchase.supplierOrganizationId, name: purchase.supplierName }
      : !purchaseRoot && quote.brokerId
        ? { id: quote.brokerId, name: quote.text.broker }
        : null,
  );
  const currencies = useReservationCurrencies(request.id, purchaseRoot);
  const [supplierFormVersion, setSupplierFormVersion] = useState(
    request.workflow?.version ?? 0,
  );
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const [rates, setRates] = useState<Record<string, string>>({});
  const updateRate = useCallback(
    (code: string, rate: string) =>
      setRates((old) => ({ ...old, [code]: rate })),
    [],
  );
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  async function loadSavedQuote() {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const { data } = await travelRequest<{
        data: Request & { workflow: TravelWorkflowStateV1 };
      }>(`${purchaseApiRoot(request.id, purchaseRoot)}/workflow`);
      const source = hotelFormScope(
        { ...data, workflow: data.workflow },
        stayKey,
      );
      const latest = purchaseProposal(source);
      if (!latest.hotelRoomPrices?.rooms.length) {
        if (!transferKeys.length || !latest.supplierFormPrices?.transferPp)
          throw Error('برای این اقامت، قیمت فرم رزرواسیون ذخیره نشده است.');
        // A transfer-only proposal must not erase the operator's room inputs.
        setDraft({
          ...draft,
          supplierFormPrices: {
            ...draft.supplierFormPrices,
            transferPp: latest.supplierFormPrices.transferPp,
          },
          hotelTransferRoundTrip: latest.hotelTransferRoundTrip ?? false,
          ...(latest.hotelTransferCounts
            ? { hotelTransferCounts: latest.hotelTransferCounts }
            : {}),
        });
        setSupplierFormVersion(data.workflow.version);
        setMessage('فقط قیمت ترانسفر بارگذاری شد. قیمت اتاق‌ها را بررسی کنید.');
        return;
      }
      setDraft(latest);
      if (!purchaseRoot)
        setBroker(
          latest.brokerId
            ? { id: latest.brokerId, name: latest.text.broker }
            : null,
        );
      setSupplierFormVersion(data.workflow.version);
      setMessage('قیمت‌های ذخیره‌شدهٔ فرم رزرواسیون بارگذاری شد.');
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'دریافت اطلاعات انجام نشد.',
      );
    } finally {
      setBusy(false);
    }
  }
  let nights = 0;
  try {
    nights = hotelNights(hotel.checkInDate, hotel.checkOutDate);
  } catch {
    /* Validated on save. */
  }
  const totalOnly = purchase?.roomPurchase?.rooms[0]?.mode === 'TOTAL';
  async function save() {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      if (
        !broker ||
        !draft.hotelRoomPrices ||
        !currencies.currencies.some(
          (c) => c.code === draft.hotelRoomPrices!.currencyCode,
        )
      )
        throw Error('کارگزار، ارز و قیمت همه اتاق‌ها را تکمیل کنید.');
      if (transferKeys.length)
        assertReservationTransferCounts(
          draft.hotelTransferCounts,
          reservationTransferPassengerLimit(request.snapshot, stayKey),
        );
      const count = hotelTransferChargeableCount(
        draft.hotelTransferCounts ?? { outbound: 0, returning: 0 },
        draft.hotelTransferRoundTrip,
      );
      const trf = draft.supplierFormPrices?.transferPp;
      if (
        transferKeys.length > 0 &&
        (!trf ||
          !currencies.currencies.some((c) => c.code === trf.currencyCode) ||
          !Number.isSafeInteger(count) ||
          count < 0)
      )
        throw Error(
          'قیمت، ارز و تعداد ترانسفر همین هتل را تکمیل کنید؛ صفر مجاز است.',
        );
      const hotelAmount = hotelRoomQuotationTotal(
        draft.hotelRoomPrices.rooms,
        nights,
        (hotel.rooms ?? []).map((room) => room.ordinal),
      );

      // A blank rate must never become an invented zero even when count is zero.
      if (transferKeys.length && trf)
        reservationServicePurchaseTotal(trf.amount, '1', 1);
      if (transferKeys.length && draft.hotelTransferSplit && !returnKey)
        throw Error(
          'خدمات خرید باید دقیقاً با هتل و ترانسفرهای قرارداد منطبق باشند.',
        );
      const separate =
        transferKeys.length > 0 && draft.hotelTransferSeparate === true;
      const groups =
        separate && draft.hotelTransferSplit
          ? [[outboundKey], [returnKey!]]
          : [transferKeys];
      const transferRows = groups
        .filter((keys) => keys.length)
        .map((keys, index) => {
          const price = index === 1 ? draft.hotelTransferReturn : trf;
          const supplier = separate
            ? index === 1
              ? draft.hotelTransferReturn?.brokerId
              : draft.transferBrokerId
            : broker.id;
          const counts = reservationHotelTransferCounts(
            request.snapshot,
            stayKey,
            keys,
            draft.hotelTransferCounts ?? { outbound: 0, returning: 0 },
          );
          const passengers = hotelTransferChargeableCount(
            counts,
            draft.hotelTransferRoundTrip,
          );
          if (
            !supplier ||
            !price ||
            !currencies.currencies.some((c) => c.code === price.currencyCode)
          )
            throw Error('کارگزار، ارز و قیمت ترانسفر را تکمیل کنید.');
          reservationServicePurchaseTotal(price.amount, '1', 1);
          return {
            serviceClientKey: keys[0]!,
            coveredServiceClientKeys: keys,
            supplierOrganizationId: supplier,
            currencyCode: price.currencyCode,
            amount: passengers
              ? reservationServicePurchaseTotal(
                  price.amount,
                  String(passengers),
                  1,
                )
              : '0',
            pricingCalculation: {
              baseAmount: price.amount,
              factor: passengers ? String(passengers) : '1',
              chargeablePassengerCount: passengers,
            },
            ...(rates[price.currencyCode]
              ? { purchaseRateToIrr: rates[price.currencyCode] }
              : {}),
          };
        });
      const fx = (code: string) =>
        rates[code] ? { purchaseRateToIrr: rates[code] } : {};
      const body: ReservationPurchaseBatchInputV1 = {
        version: 1,
        expectedVersion: request.purchaseVersion ?? 0,
        hotelStayKey: stayKey,
        supplierFormVersion,
        hotelTransferRoundTrip:
          transferKeys.length > 0 && draft.hotelTransferRoundTrip === true,
        hotelTransferCounts: (transferKeys.length
          ? draft.hotelTransferCounts
          : undefined) ?? {
          outbound: 0,
          returning: 0,
        },
        purchases: [
          {
            serviceClientKey: stayKey,
            coveredServiceClientKeys: [stayKey],
            supplierOrganizationId: broker.id,
            currencyCode: draft.hotelRoomPrices.currencyCode,
            amount: hotelAmount,
            roomPrices: draft.hotelRoomPrices.rooms,
            ...fx(draft.hotelRoomPrices.currencyCode),
          },
          ...transferRows,
        ],
      };
      if (onStage) {
        onStage(body, {
          supplierName: broker?.name ?? '',
          supplierNames: Object.fromEntries(
            [
              [broker?.id, broker?.name],
              [draft.transferBrokerId, draft.transferBrokerName],
              [
                draft.hotelTransferReturn?.brokerId,
                draft.hotelTransferReturn?.brokerName,
              ],
            ].filter(
              (entry): entry is [string, string] =>
                typeof entry[0] === 'string' && typeof entry[1] === 'string',
            ),
          ),
        });
        setMessage('خرید هتل و ترانسفر آن ثبت شد.');
        onSaved();
        return;
      }
      const payload = JSON.stringify(body),
        base = getPublicApiBaseUrl();
      if (!base) throw Error('نشانی سرور تنظیم نشده است.');
      if (attempt.current?.payload !== payload)
        attempt.current = { payload, key: crypto.randomUUID() };
      const send = () =>
        fetch(
          base +
            '/' +
            purchaseApiRoot(request.id, purchaseRoot) +
            '/purchase-batches',
          {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'Idempotency-Key': attempt.current!.key,
            },
            body: payload,
          },
        );
      let response = await send();
      if (response.status === 401 && (await refreshAuthenticatedSession(base)))
        response = await send();
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw Error(
          result?.message || result?.error?.message || 'ثبت خرید انجام نشد.',
        );
      }
      setMessage('خرید هتل و ترانسفر آن ثبت شد.');
      window.dispatchEvent(new Event('floating-purchases-changed'));
      onSaved();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'ثبت خرید انجام نشد.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-3 rounded-xl border border-border p-4">
      <h3 className="font-bold">خرید اقامت · {hotel.hotelNameSnapshot}</h3>
      <p>
        {hotel.checkInDate} — {hotel.checkOutDate} · {nights} شب
      </p>
      <p>
        قیمت فرم پیشنهاد کارگزار است. تغییر این پیش‌نویس تا ثبت خرید، هزینه‌ای
        ایجاد نمی‌کند.
      </p>
      <Button
        variant="outline"
        disabled={!!onStage || busy}
        onClick={() => void loadSavedQuote()}
      >
        بارگذاری قیمت پیشنهادی فرم
      </Button>
      <ReservationPurchaseBrokerLookup
        purchaseRoot={purchaseRoot}
        requestId={request.id}
        label={purchaseRoot ? 'آژانس خرید هتل' : 'کارگزار خرید هتل'}
        value={broker}
        onChange={setBroker}
      />
      <HotelRoomQuotationEditor
        transferLimit={reservationTransferPassengerLimit(
          request.snapshot,
          stayKey,
        )}
        hotelBroker={broker}
        purchaseRoot={purchaseRoot}
        requestId={request.id}
        hasTransfer={transferKeys.length > 0}
        canSplitTransfers={transferKeys.length > 1}
        draft={draft}
        update={setDraft}
        currencies={currencies.currencies}
        busy={busy || currencies.loading}
        nights={nights}
      />
      {[
        ...new Set(
          [
            draft.hotelRoomPrices?.currencyCode,
            transferKeys.length
              ? draft.supplierFormPrices?.transferPp?.currencyCode
              : undefined,
            ...(transferKeys.length && draft.hotelTransferSplit
              ? [draft.hotelTransferReturn?.currencyCode]
              : []),
          ].filter((code): code is string => !!code),
        ),
      ].map((code) => (
        <PurchaseFxRate
          purchaseRoot={purchaseRoot}
          key={code}
          currencyCode={code}
          value={rates[code] ?? ''}
          onChange={updateRate}
        />
      ))}
      {currencies.error && <p role="alert">{currencies.error}</p>}
      {message && <p role="status">{message}</p>}
      <Button
        disabled={busy || currencies.loading || !!currencies.error}
        onClick={() => void save()}
      >
        ثبت خرید این هتل و ترانسفر
      </Button>
      {purchase?.roomPurchase && (
        <div className="overflow-x-auto">
          <p>
            اقامت خرید ثبت‌شده: {purchase.roomPurchase.checkInDate} —{' '}
            {purchase.roomPurchase.checkOutDate}
          </p>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th>اتاق</th>
                <th>نوع اتاق</th>
                {!totalOnly && (
                  <>
                    <th>Hotel P.P</th>
                    <th>Ratio</th>
                  </>
                )}
                <th>شب</th>
                <th>{totalOnly ? 'کل اقامت اتاق' : 'خرید ثبت‌شده'}</th>
              </tr>
            </thead>
            <tbody>
              {purchase.roomPurchase.rooms.map((room) => (
                <tr key={room.roomOrdinal}>
                  <td>{room.roomOrdinal}</td>
                  <td>{room.roomTypeNameSnapshot}</td>
                  {!totalOnly && (
                    <>
                      <td>{room.baseAmount}</td>
                      <td>{room.factor}</td>
                    </>
                  )}
                  <td>{room.nights ?? purchase.roomPurchase!.nights}</td>
                  <td>
                    <bdi>
                      {room.totalAmount} {purchase.currencyCode}
                    </bdi>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {purchase && (
        <p>
          خرید ثبت‌شده هتل:{' '}
          <bdi>
            {purchase.amount} {purchase.currencyCode}
          </bdi>{' '}
          · {purchase.finance.status}
        </p>
      )}
      {returnPurchase && (
        <p>
          جمع ترانسفر برگشت:{' '}
          <bdi>
            {returnPurchase.amount} {returnPurchase.currencyCode}
          </bdi>{' '}
          · {returnPurchase.supplierName} · {returnPurchase.finance.status}
        </p>
      )}
      {transfer && (
        <p>
          خرید ثبت‌شده ترانسفر:{' '}
          <bdi>
            {transfer.amount} {transfer.currencyCode}
          </bdi>{' '}
          · {transfer.finance.status}
        </p>
      )}
    </section>
  );
}
