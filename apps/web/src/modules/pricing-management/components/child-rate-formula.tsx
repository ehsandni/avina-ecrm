'use client';
import { useState } from 'react';
import { childSaleFromDouble, changePackageSale } from '@nora/contracts';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { MoneyInput, formatSalesMoney } from '@/components/ui/money-input';
import { currencySymbol } from '@/lib/currency-symbol';

export function ChildRateFormula({
  double,
  current,
  includesDouble = false,
  currency,
  disabled,
  onApply,
}: {
  double: string | undefined;
  current: string;
  includesDouble?: boolean;
  currency: string;
  disabled: boolean;
  onApply: (amount: string) => void;
}) {
  const [basis, setBasis] = useState('DOUBLE');
  const [share, setShare] = useState('100');
  const [increase, setIncrease] = useState('0');
  const [addition, setAddition] = useState('0');
  let amount = '';
  let error = '';
  try {
    if (includesDouble && double === undefined)
      throw Error('قیمت دبل متناظر موجود نیست.');
    const childCurrent = includesDouble
      ? changePackageSale(current, currency, 'AMOUNT', double!, 'decrease')
      : current;
    if (basis === 'CURRENT') {
      amount = changePackageSale(
        changePackageSale(
          childCurrent,
          currency,
          'PERCENT',
          increase,
          'increase',
        ),
        currency,
        'AMOUNT',
        addition,
        'increase',
      );
    } else if (double !== undefined)
      amount = childSaleFromDouble(double, currency, share, increase, addition);
  } catch (e) {
    error = e instanceof Error ? e.message : 'قیمت فروش معتبر نیست.';
  }
  return (
    <details className="mt-2 rounded-lg border p-2 text-sm">
      <summary className="cursor-pointer">محاسبه از دبل</summary>
      <div className="mt-2 grid gap-2">
        <NativeSearchSelect
          aria-label="مبنای قیمت ردیف"
          value={basis}
          disabled={disabled}
          onChange={(e) => setBasis(e.target.value)}
        >
          <option value="DOUBLE">درصدی از بزرگسال دبل</option>
          <option value="CURRENT">افزایش قیمت فعلی ردیف</option>
        </NativeSearchSelect>
        {basis === 'DOUBLE' && (
          <p>مبنای محاسبه، نصف قیمت فروش اتاق دبل همین هتل و نوع اتاق است.</p>
        )}
        {basis === 'DOUBLE' && (
          <label>
            درصد سهم بزرگسال دبل
            <Input
              aria-label="درصد سهم بزرگسال دبل"
              inputMode="decimal"
              value={share}
              disabled={disabled}
              onChange={(e) => setShare(e.target.value)}
            />
          </label>
        )}
        <label>
          افزایش درصدی
          <Input
            aria-label="افزایش درصدی"
            inputMode="decimal"
            value={increase}
            disabled={disabled}
            onChange={(e) => setIncrease(e.target.value)}
          />
        </label>
        <label>
          مبلغ ثابت اضافه
          <MoneyInput
            aria-label="مبلغ ثابت اضافه"
            value={addition}
            disabled={disabled}
            onValueChange={setAddition}
            maxWholeDigits={20}
          />
          {currencySymbol(currency)}
        </label>
        {basis === 'DOUBLE' && double === undefined && (
          <p role="status">قیمت دبل متناظر موجود نیست.</p>
        )}
        {error && <p role="alert">{error}</p>}
        {amount && (
          <p>
            {formatSalesMoney(amount)} {currencySymbol(currency)}
          </p>
        )}
        <Button
          type="button"
          disabled={disabled || !amount || !!error}
          onClick={() =>
            onApply(
              includesDouble
                ? changePackageSale(
                    amount,
                    currency,
                    'AMOUNT',
                    double!,
                    'increase',
                  )
                : amount,
            )
          }
        >
          اعمال قیمت ردیف
        </Button>
      </div>
    </details>
  );
}
