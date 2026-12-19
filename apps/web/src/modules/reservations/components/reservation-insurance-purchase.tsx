'use client';
import type { ReservationIntakeV1 } from '@nora/contracts';
import { formatSalesMoney } from '@/components/ui/money-input';
import { currencySymbol } from '@/lib/currency-symbol';

export function ReservationInsurancePurchase({
  request,
  serviceClientKey,
}: {
  request: ReservationIntakeV1;
  onSaved: () => void;
  serviceClientKey?: string | undefined;
}) {
  const service = request.snapshot.serviceSelections.find(
    (s) =>
      s.kind === 'INSURANCE' &&
      (!serviceClientKey || s.clientKey === serviceClientKey),
  );
  if (!service) return null;
  const cost = request.insurancePurchaseCosts?.find(
    (item) => item.serviceClientKey === service.clientKey,
  );
  return (
    <section className="space-y-3 rounded-xl border bg-surface p-4">
      <h4 className="font-bold">هزینه خرید بیمه — {service.titleSnapshot}</h4>
      <div className="rounded-lg bg-muted/40 p-3">
        <p className="text-sm text-muted-foreground">هزینه کل خرید بیمه</p>
        {cost?.prices.length ? (
          cost.prices.map((price) => (
            <p key={price.currencyCode} className="font-semibold">
              <bdi>
                {formatSalesMoney(price.amount)}{' '}
                {currencySymbol(price.currencyCode)}
              </bdi>
            </p>
          ))
        ) : (
          <p>در انتظار دریافت هزینه از API بیمه</p>
        )}
        {cost?.prices.length && !cost.complete ? (
          <p className="text-xs text-muted-foreground">
            هزینه بخشی از مسافران دریافت شده است.
          </p>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">
        پرداخت از اعتبار حساب بیمه انجام می‌شود.
      </p>
    </section>
  );
}
