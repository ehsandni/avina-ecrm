'use client';
import { useEffect, useState } from 'react';
import {
  asAgencyToman,
  moneyDecimal,
  moneyUnits,
  type AgencyCommissionSnapshot,
} from '@nora/contracts';
import { salesPayload, type SalesFormState } from '../model/sales-form';
import { salesApi } from '../api/client';

function previewKey(state: SalesFormState) {
  if (
    state.legacyContract ||
    state.customerKind !== 'organization' ||
    !state.passengers.length ||
    !state.customerId
  )
    return '';
  try {
    // Quote the unadjusted draft. Payments, receipt information and contact details are not part of this read.
    const input = salesPayload({ ...state, payments: [], paymentTerms: null });
    delete input.buyerContact;
    delete input.pricingNotes;
    input.passengers = input.passengers.map((p, i) => ({
      ...p,
      displayNameSnapshot: 'مسافر ' + (i + 1),
    }));
    return JSON.stringify(input);
  } catch {
    return '';
  } // The normal form validators report incomplete inputs.
}
export function useSalesAgencyPricing(state: SalesFormState, enabled: boolean) {
  const key = enabled ? previewKey(state) : '';
  const [result, setResult] = useState<{
    key: string;
    data?: AgencyCommissionSnapshot | null;
    error?: string;
  }>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void salesApi.agencyPricing(JSON.parse(key), controller.signal).then(
        ({ data }) => {
          if (!controller.signal.aborted) setResult({ key, data });
        },
        (e) => {
          if (!controller.signal.aborted)
            setResult({
              key,
              error:
                e instanceof Error
                  ? e.message
                  : 'دریافت کمیسیون آژانس انجام نشد.',
            });
        },
      );
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, revision]);
  const active = key && result?.key === key ? result : undefined;
  const error = !key
    ? ''
    : !active
      ? 'در حال محاسبه کمیسیون آژانس…'
      : (active.error ?? '');
  const retry = () => {
    setResult(undefined);
    setRevision((n) => n + 1);
  };
  if (!active?.data)
    return { priced: state, error, retry, failed: !!active?.error };
  const priced = { ...state, agencyPricing: active.data };
  if (state.packageSaleQuote && state.packageSaleCommission?.IRR) {
    // If the buyer was changed, undo the old manual commission while retaining the seller discount.
    const previous = state.packageSaleCommission.IRR;
    priced.packageSaleCommission = { ...state.packageSaleCommission, IRR: '0' };
    priced.contractPrices = (
      state.contractPrices ?? state.packageSaleQuote.prices
    ).map((p) =>
      p.currencyCode === 'IRR'
        ? {
            ...p,
            amount: moneyDecimal(moneyUnits(p.amount) + moneyUnits(previous)),
          }
        : p,
    );
  }
  return { priced, error, retry, failed: false };
}

const rial = (v: bigint) => v.toLocaleString('fa-IR') + ' ریال';
export function AgencyPricingSummary({
  pricing,
}: {
  pricing: ReturnType<typeof useSalesAgencyPricing>;
}) {
  if (pricing.error)
    return (
      <div
        role="status"
        className="flex items-center justify-between gap-2 rounded-xl border p-3 text-sm"
      >
        {pricing.error}
        {pricing.failed && (
          <button
            type="button"
            className="font-bold text-primary"
            onClick={pricing.retry}
          >
            استعلام دوباره
          </button>
        )}
      </div>
    );
  const quote = pricing.priced.agencyPricing;
  if (!quote) return null;
  const base = quote.lines.reduce((sum, line) => sum + BigInt(line.base), 0n);
  return (
    <section className="grid gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm sm:grid-cols-3">
      <div>
        <p className="text-muted-foreground">کمیسیون پایه</p>
        <strong>{rial(base)}</strong>
      </div>
      <div>
        <p className="text-muted-foreground">اضافه همکاری</p>
        <strong>{rial(BigInt(quote.total) - base)}</strong>
      </div>
      <div>
        <p className="text-muted-foreground">کسر از مبلغ قرارداد</p>
        <strong className="text-primary">{rial(BigInt(quote.total))}</strong>
        <span className="ms-2 text-xs">{asAgencyToman(quote.total)}</span>
      </div>
      {quote.lines.length > 0 && (
        <details className="border-t pt-2 sm:col-span-3">
          <summary className="cursor-pointer">سهم هر مسافر</summary>
          {quote.lines.map((l) => (
            <div
              key={l.passengerIndex}
              className="flex flex-wrap justify-between gap-2 pt-2"
            >
              <span>
                {pricing.priced.passengers[l.passengerIndex]?.displayName}
              </span>
              <bdi>{rial(BigInt(l.base) + BigInt(l.extra))}</bdi>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
