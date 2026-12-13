'use client';

import { useState } from 'react';
import {
  changePackageSale,
  registeredCombinedHotelDefinitions,
  type CombinedHotelPackageV1,
  type PackageTourHotelPurchaseBatchV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { MoneyInput } from '@/components/ui/money-input';
import { NativeSearchSelect } from '@/components/ui/native-search-select';

export function RegisteredCombinedHotelPrices({
  batch,
  value,
  onChange,
  disabled,
}: {
  batch: PackageTourHotelPurchaseBatchV1;
  value: CombinedHotelPackageV1[];
  onChange: (value: CombinedHotelPackageV1[]) => void;
  disabled: boolean;
}) {
  const [direction, setDirection] = useState<'increase' | 'decrease'>(
    'increase',
  );
  const [mode, setMode] = useState<'PERCENT' | 'AMOUNT'>('PERCENT');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(batch.currencyCode);
  const [error, setError] = useState('');
  const rates = batch.registeredHotelRates!.rates;
  const definitions = registeredCombinedHotelDefinitions(batch);
  const currencies = [...new Set(rates.map((rate) => rate.currencyCode))];
  const selected = new Map(value.map((item) => [item.id, item]));
  const ratesById = new Map(rates.map((rate) => [rate.id, rate]));
  const currentVersion = value.every(
    (item) =>
      item.registeredRate?.version === batch.registeredHotelRates!.version,
  );

  function toggle(index: number, checked: boolean) {
    const rate = rates[index]!;
    if (checked) {
      const doubleIndex =
        rate.kind && rate.kind !== 'DBL' && rate.kind !== 'SNG'
          ? rates.findIndex(
              (item) =>
                item.hotelGroupId === rate.hotelGroupId && item.kind === 'DBL',
            )
          : -1;
      const double = definitions[doubleIndex];
      onChange([
        ...value,
        ...(double && !selected.has(double.id) ? [double] : []),
        definitions[index]!,
      ]);
      return;
    }
    const removed = new Set([rate.id]);
    if (rate.kind === 'DBL') {
      for (const item of rates) {
        if (item.hotelGroupId === rate.hotelGroupId && item.kind !== 'SNG')
          removed.add(item.id);
      }
    }
    onChange(value.filter((item) => !removed.has(item.id)));
  }

  function adjust() {
    try {
      const next = value.map((definition) => {
        const rate = ratesById.get(definition.id);
        if (!rate || (mode === 'AMOUNT' && rate.currencyCode !== currency))
          return definition;
        const sale = definition.sales?.[0]?.amount ?? rate.total;
        return {
          ...definition,
          sales: [
            {
              currencyCode: rate.currencyCode,
              amount: changePackageSale(
                sale,
                rate.currencyCode,
                mode,
                amount,
                direction,
              ),
            },
          ],
        };
      });
      setError('');
      onChange(next);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'قیمت فروش معتبر نیست.',
      );
    }
  }

  return (
    <fieldset className="grid min-w-0 gap-3" disabled={disabled}>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            onChange(
              definitions.map((item) =>
                currentVersion ? (selected.get(item.id) ?? item) : item,
              ),
            )
          }
        >
          استفاده از همهٔ نرخ‌های بسته
        </Button>
        <NativeSearchSelect
          aria-label="نوع تغییر قیمت"
          value={mode}
          onChange={(event) =>
            setMode(event.target.value === 'AMOUNT' ? 'AMOUNT' : 'PERCENT')
          }
        >
          <option value="PERCENT">درصدی</option>
          <option value="AMOUNT">مبلغ ثابت</option>
        </NativeSearchSelect>
        <NativeSearchSelect
          aria-label="جهت تغییر قیمت"
          value={direction}
          onChange={(event) =>
            setDirection(
              event.target.value === 'decrease' ? 'decrease' : 'increase',
            )
          }
        >
          <option value="increase">افزایش</option>
          <option value="decrease">کاهش</option>
        </NativeSearchSelect>
        {mode === 'AMOUNT' && (
          <NativeSearchSelect
            aria-label="ارز تغییر قیمت"
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
          >
            <option value="">انتخاب ارز</option>
            {currencies.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </NativeSearchSelect>
        )}
        <MoneyInput
          aria-label="مقدار تغییر قیمت"
          value={amount}
          onValueChange={setAmount}
        />
        <Button
          type="button"
          onClick={adjust}
          disabled={
            !value.length ||
            !currentVersion ||
            !amount ||
            (mode === 'AMOUNT' &&
              !value.some(
                (item) => ratesById.get(item.id)?.currencyCode === currency,
              ))
          }
        >
          اعمال روی ترکیب‌های منتخب
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[36rem] text-sm">
          <thead className="bg-muted/80 text-start">
            <tr>
              <th className="p-3 text-start">انتخاب</th>
              <th className="p-3 text-start">هتل‌ها و تاریخ اقامت</th>
              <th className="p-3 text-start">خرید</th>
              <th className="p-3 text-start">فروش مشترک</th>
            </tr>
          </thead>
          <tbody>
            {rates.map((rate, index) => {
              const definition = selected.get(rate.id);
              const hotelNames = rate.stays
                .map((stay) => stay.hotelName)
                .join(' / ');
              const label = rate.kind
                ? hotelNames + ' · ' + rate.kind
                : hotelNames;
              return (
                <tr key={rate.id} className="border-t">
                  <td className="p-3">
                    <input
                      type="checkbox"
                      checked={Boolean(definition)}
                      aria-label={label}
                      disabled={!currentVersion}
                      onChange={(event) => toggle(index, event.target.checked)}
                    />
                  </td>
                  <td className="p-3">
                    {rate.kind && (
                      <strong>
                        <bdi>{rate.kind}</bdi> · مبلغ هر نفر برای کل اقامت
                      </strong>
                    )}
                    {rate.stays.map((stay) => (
                      <div key={stay.cityId}>
                        {stay.hotelName} ·{' '}
                        <bdi>
                          {stay.checkIn} — {stay.checkOut}
                        </bdi>
                      </div>
                    ))}
                  </td>
                  <td className="whitespace-nowrap p-3">
                    <bdi>
                      {rate.total} {rate.currencyCode}
                    </bdi>
                  </td>
                  <td className="min-w-40 p-3">
                    <MoneyInput
                      aria-label={'فروش ' + label}
                      maxWholeDigits={15}
                      value={definition?.sales?.[0]?.amount ?? rate.total}
                      disabled={!definition || !currentVersion}
                      onValueChange={(sale) =>
                        onChange(
                          value.map((item) =>
                            item.id === rate.id
                              ? {
                                  ...item,
                                  sales: [
                                    {
                                      currencyCode: rate.currencyCode,
                                      amount: sale,
                                    },
                                  ],
                                }
                              : item,
                          ),
                        )
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </fieldset>
  );
}
