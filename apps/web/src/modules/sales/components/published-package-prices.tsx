'use client';
import { useState } from 'react';
import { moneyDecimal, moneyUnits, type SalesMoney } from '@nora/contracts';
import { MoneyInput } from '@/components/ui/money-input';
import { currencySymbol } from '@/lib/currency-symbol';
import type { SalesFormState } from '../model/sales-form';

function packageNet(state: SalesFormState, price: SalesMoney) {
  const net =
    state.contractPrices?.find((p) => p.currencyCode === price.currencyCode)
      ?.amount ?? price.amount;
  if (!state.agencyPricing || price.currencyCode !== 'IRR' || !net) return net;
  const amount = moneyUnits(net) - moneyUnits(state.agencyPricing.total);
  return amount < 0n ? '—' : moneyDecimal(amount);
}

/** Discount and sales commission reduce the contract total in their own currencies. */
export function PublishedPackagePrices({
  state,
  onChange,
}: {
  state: SalesFormState;
  onChange: (prices: SalesMoney[], commission?: Record<string, string>) => void;
}) {
  const prices = state.packageSaleQuote?.prices ?? [];
  const [discounts, setDiscounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      prices.map((p) => {
        const net = state.contractPrices?.find(
          (n) => n.currencyCode === p.currencyCode,
        );
        const difference =
          moneyUnits(p.amount) - moneyUnits(net?.amount || p.amount);
        return [
          p.currencyCode,
          moneyDecimal(
            difference > 0n
              ? difference -
                  moneyUnits(
                    state.packageSaleCommission?.[p.currencyCode] || '0',
                  )
              : 0n,
          ),
        ];
      }),
    ),
  );
  const [commissions, setCommissions] = useState(
    state.packageSaleCommission ?? {},
  );
  const [error, setError] = useState('');
  const adjust = (code: string, value: string, commission: boolean) => {
    const nextDiscounts = commission
      ? discounts
      : { ...discounts, [code]: value };
    const nextCommissions: Record<string, string> = {
      ...commissions,
      ...(commission ? { [code]: value } : {}),
      ...(state.agencyPricing ? { IRR: '0' } : {}),
    };
    setDiscounts(nextDiscounts);
    setCommissions(nextCommissions);
    let invalid = false;
    const net = prices.map((price) => {
      const currency = price.currencyCode;
      try {
        const amount =
          moneyUnits(price.amount) -
          moneyUnits(nextDiscounts[currency] || '0') -
          moneyUnits(nextCommissions[currency] || '0');
        if (amount < 0n) throw Error();
        return { ...price, amount: moneyDecimal(amount) };
      } catch {
        invalid = true;
        return { ...price, amount: '' };
      }
    });
    setError(
      invalid ? 'مجموع تخفیف و کمیسیون نمی‌تواند از قیمت پکیج بیشتر باشد.' : '',
    );
    onChange(net, nextCommissions);
  };
  return (
    <section className="space-y-3 rounded-xl border p-4">
      <h3 className="font-bold">قیمت منتشرشده پکیج</h3>
      {!prices.length && (
        <p role="status">برای ترکیب انتخاب‌شده قیمت منتشرشده موجود نیست.</p>
      )}
      {prices.map((price) => (
        <div key={price.currencyCode} className="grid gap-3 sm:grid-cols-4">
          <div>
            <span>قیمت منتشرشده پکیج</span>
            <p>
              <bdi>
                {price.amount} {currencySymbol(price.currencyCode)}
              </bdi>
            </p>
          </div>
          <label>
            تخفیف فروشنده
            <MoneyInput
              aria-label={`تخفیف فروشنده ${price.currencyCode}`}
              value={discounts[price.currencyCode] ?? '0'}
              onValueChange={(value) =>
                adjust(price.currencyCode, value, false)
              }
            />
          </label>
          {state.agencyPricing && price.currencyCode === 'IRR' ? (
            <div>
              <span>کمیسیون آژانس</span>
              <p>
                <bdi>
                  {state.agencyPricing.total}{' '}
                  {currencySymbol(price.currencyCode)}
                </bdi>
              </p>
            </div>
          ) : (
            <label>
              کمیسیون فروش
              <MoneyInput
                aria-label={`کمیسیون فروش ${price.currencyCode}`}
                value={commissions[price.currencyCode] ?? '0'}
                onValueChange={(value) =>
                  adjust(price.currencyCode, value, true)
                }
              />
            </label>
          )}
          <div>
            <span>مبلغ کل قرارداد</span>
            <p>
              <bdi>
                {packageNet(state, price)} {currencySymbol(price.currencyCode)}
              </bdi>
            </p>
          </div>
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
