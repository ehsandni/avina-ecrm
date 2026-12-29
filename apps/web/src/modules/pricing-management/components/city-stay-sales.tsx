'use client';
import { useState } from 'react';
import {
  changePackageSale,
  hotelStayPriceKinds,
  resolveCityPricing,
  type CityStayOption,
  type CityStayPricing,
  type HotelStayPriceKind,
  type PackageTourCostGridV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { MoneyInput, formatSalesMoney } from '@/components/ui/money-input';
import { wholePrice } from '../model/whole-price';

const titles: Record<HotelStayPriceKind, string> = {
  DBL: 'دوتخته',
  SNG: 'یک‌تخته',
  'EXT ADL': 'تخت اضافه',
  'CHD WB': 'کودک با تخت',
  'CHD NB': 'کودک بدون تخت',
};
type Rule = {
  city: string;
  kind: HotelStayPriceKind;
  mode: 'PERCENT' | 'AMOUNT' | 'SET';
  direction: 'increase' | 'decrease';
  amount: string;
  currency: string;
};
export function adjustCitySales(
  value: CityStayPricing,
  options: CityStayOption[],
  rule: Rule,
) {
  const source = new Map(options.map((o) => [o.key, o]));
  let count = 0;
  const rooms = value.rooms.map((room) => {
    const option = source.get(room.key);
    const sale = room.sales[rule.kind];
    if (
      !option ||
      sale === undefined ||
      (rule.city && String(option.ordinal) !== rule.city) ||
      (rule.mode !== 'PERCENT' && rule.currency !== option.currencyCode)
    )
      return room;
    count++;
    return {
      ...room,
      sales: {
        ...room.sales,
        [rule.kind]: changePackageSale(
          sale,
          option.currencyCode,
          rule.mode,
          rule.amount,
          rule.direction,
        ),
      },
    };
  });
  if (!count) throw Error('تعرفه‌ای برای این انتخاب وجود ندارد.');
  return { value: { ...value, rooms }, count };
}

export function CityStaySales({
  options,
  stays,
  value,
  onChange,
  disabled,
}: {
  options: CityStayOption[];
  stays: NonNullable<PackageTourCostGridV1['destinationStays']>;
  value: CityStayPricing;
  onChange: (next: CityStayPricing) => void;
  disabled: boolean;
}) {
  const currencies = [...new Set(options.map((o) => o.currencyCode))];
  const [rule, setRule] = useState<Rule>({
    city: '',
    kind: 'DBL',
    direction: 'increase',
    mode: 'PERCENT',
    amount: '',
    currency: currencies[0] ?? '',
  });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [focused, setFocused] = useState('');
  const active = new Map(value.rooms.map((r) => [r.key, r.sales]));
  const byCity = stays.map((_, i) => options.filter((o) => o.ordinal === i));
  const stale = value.rooms.filter(
    (r) => !options.some((o) => o.key === r.key),
  );
  function apply() {
    try {
      const next = adjustCitySales(value, options, rule);
      onChange(next.value);
      setError('');
      setMessage(
        'قیمت فروش ' + next.count.toLocaleString('fa-IR') + ' تعرفه تغییر کرد.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'مبلغ معتبر وارد کنید.');
      setMessage('');
    }
  }
  const remove = (keys: string[]) =>
    onChange({
      ...value,
      rooms: value.rooms.filter((row) => !keys.includes(row.key)),
      pairs: value.pairs.filter((pair) => !pair.some((k) => keys.includes(k))),
    });
  const validOptions = byCity.map((rows) =>
    rows.filter((r) => active.has(r.key)),
  );
  return (
    <fieldset disabled={disabled} className="grid min-w-0 gap-4">
      <div className="rounded-xl border bg-muted/20 p-3">
        <h3 className="mb-2 font-bold">تغییر گروهی قیمت فروش هر نفر</h3>
        <div className="grid items-end gap-2 sm:grid-cols-3 xl:grid-cols-6">
          <NativeSearchSelect
            aria-label="مقصد تغییر قیمت"
            value={rule.city}
            onChange={(e) => setRule({ ...rule, city: e.target.value })}
          >
            <option value="">همهٔ شهرها</option>
            {stays.map((stay, i) => (
              <option key={i} value={i}>
                {stay.name}
              </option>
            ))}
          </NativeSearchSelect>
          <NativeSearchSelect
            aria-label="تعرفهٔ اقامت"
            value={rule.kind}
            onChange={(e) =>
              setRule({ ...rule, kind: e.target.value as Rule['kind'] })
            }
          >
            {hotelStayPriceKinds.map((k) => (
              <option key={k} value={k}>
                {titles[k]}
              </option>
            ))}
          </NativeSearchSelect>
          <NativeSearchSelect
            aria-label="روش تغییر"
            value={rule.mode}
            onChange={(e) =>
              setRule({ ...rule, mode: e.target.value as Rule['mode'] })
            }
          >
            <option value="PERCENT">درصدی</option>
            <option value="AMOUNT">مبلغ ثابت</option>
            <option value="SET">تعیین قیمت</option>
          </NativeSearchSelect>
          {rule.mode !== 'SET' && (
            <NativeSearchSelect
              aria-label="جهت تغییر"
              value={rule.direction}
              onChange={(e) =>
                setRule({
                  ...rule,
                  direction: e.target.value as Rule['direction'],
                })
              }
            >
              <option value="increase">افزایش</option>
              <option value="decrease">کاهش</option>
            </NativeSearchSelect>
          )}
          {rule.mode !== 'PERCENT' && currencies.length > 1 && (
            <NativeSearchSelect
              aria-label="ارز تغییر قیمت"
              value={rule.currency}
              onChange={(e) => setRule({ ...rule, currency: e.target.value })}
            >
              {currencies.map((code) => (
                <option key={code}>{code}</option>
              ))}
            </NativeSearchSelect>
          )}
          <MoneyInput
            aria-label="مقدار تغییر قیمت"
            placeholder={rule.mode === 'PERCENT' ? 'درصد' : rule.currency}
            value={rule.amount}
            onValueChange={(amount) => setRule({ ...rule, amount })}
          />
          <Button type="button" disabled={!rule.amount} onClick={apply}>
            اعمال تغییر
          </Button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="mt-2 text-sm">
            {message}
          </p>
        )}
      </div>
      {stale.length > 0 && (
        <div role="alert">
          برخی نرخ‌های قبلی دیگر معتبر نیستند.{' '}
          <Button
            type="button"
            variant="outline"
            onClick={() => remove(stale.map((r) => r.key))}
          >
            حذف نرخ‌های نامعتبر و ترکیب‌های وابسته
          </Button>
        </div>
      )}
      {stays.map((stay, i) => {
        const rows = byCity[i]!;
        const kinds = hotelStayPriceKinds.filter((kind) =>
          rows.some((r) => r.purchase[kind] !== undefined),
        );
        return (
          <section
            key={i}
            className="min-w-0 overflow-hidden rounded-xl border"
          >
            <header className="flex flex-wrap items-center justify-between gap-2 bg-primary/5 p-3">
              <h3 className="font-bold">
                {stay.name} · {stay.nights} شب
              </h3>
              <span dir="ltr" className="text-sm">
                {stay.checkIn} — {stay.checkOut}
              </span>
              <span className="text-xs">
                {validOptions[i]!.length} از {rows.length} گزینه در فروش داخلی
              </span>
            </header>
            {!rows.length ? (
              <p role="status" className="p-3 text-amber-700">
                نرخ توتال منطبق با تاریخ و تعداد شب این مقصد وجود ندارد.
              </p>
            ) : (
              <div className="max-h-96 overflow-auto">
                <table className="w-full text-start text-sm">
                  <thead className="sticky top-0 z-10 bg-surface">
                    <tr>
                      <th className="p-2 text-start">هتل و نوع اتاق</th>
                      {kinds.map((k) => (
                        <th key={k} className="min-w-28 p-2 text-start">
                          {titles[k]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((option) => {
                      const {
                        key,
                        purchase,
                        hotelName,
                        roomTypeName,
                        currencyCode,
                      } = option;
                      const prices = active.get(key);
                      const linked = value.pairs.some((pair) =>
                        pair.includes(key),
                      );
                      return (
                        <tr key={key} className="border-t">
                          <th scope="row" className="min-w-52 p-3 text-start">
                            <label className="flex items-start gap-2">
                              <input
                                type="checkbox"
                                className="mt-1"
                                checked={!!prices}
                                disabled={linked}
                                onChange={() =>
                                  prices
                                    ? remove([key])
                                    : onChange({
                                        ...value,
                                        rooms: [
                                          ...value.rooms,
                                          { key, sales: { ...purchase } },
                                        ],
                                      })
                                }
                              />
                              <span>
                                <bdi>{hotelName}</bdi>
                                <span className="block text-xs font-normal">
                                  <bdi>
                                    {[
                                      roomTypeName,
                                      option.board,
                                      option.brokerName,
                                      currencyCode,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </bdi>
                                </span>
                                {linked && (
                                  <span className="text-xs text-primary">
                                    منتخب بنر و سایت
                                  </span>
                                )}
                              </span>
                            </label>
                          </th>
                          {kinds.map((k) => {
                            const cost = purchase[k],
                              field = key + k;
                            const sale = prices?.[k];
                            return (
                              <td key={k} className="p-2">
                                {cost === undefined ? (
                                  '—'
                                ) : (
                                  <>
                                    <div className="mb-1 text-xs text-muted-foreground">
                                      خرید{' '}
                                      <bdi>
                                        {formatSalesMoney(wholePrice(cost))}
                                      </bdi>
                                    </div>
                                    <MoneyInput
                                      className="h-9"
                                      aria-label={[
                                        'فروش',
                                        titles[k],
                                        hotelName,
                                        roomTypeName,
                                      ].join(' ')}
                                      disabled={!prices}
                                      value={
                                        sale === undefined
                                          ? ''
                                          : focused === field
                                            ? sale
                                            : wholePrice(sale)
                                      }
                                      onFocus={() => setFocused(field)}
                                      onBlur={() => setFocused('')}
                                      onValueChange={(amount) =>
                                        onChange({
                                          ...value,
                                          rooms: value.rooms.map((r) =>
                                            r.key === key
                                              ? {
                                                  ...r,
                                                  sales: {
                                                    ...r.sales,
                                                    [k]: amount,
                                                  },
                                                }
                                              : r,
                                          ),
                                        })
                                      }
                                    />
                                  </>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
      <section className="grid gap-3 rounded-xl border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">ترکیب‌های پیشنهادی برای بنر و سایت</h3>
          <Button
            type="button"
            variant="outline"
            disabled={
              validOptions.some((rows) => !rows.length) ||
              value.pairs.length >= 100
            }
            onClick={() =>
              onChange({
                ...value,
                pairs: [...value.pairs, stays.map(() => '')],
              })
            }
          >
            افزودن ترکیب
          </Button>
        </div>
        {value.pairs.map((pair, n) => {
          let summary = '';
          if (pair.every(Boolean)) {
            try {
              summary = resolveCityPricing(options, stays.length, {
                rooms: value.rooms,
                pairs: [pair],
              })
                .quotes.map(
                  (q) =>
                    titles[q.kind!] +
                    ' ' +
                    q
                      .personSale!.map(
                        (p) =>
                          formatSalesMoney(wholePrice(p.amount)) +
                          ' ' +
                          p.currencyCode,
                      )
                      .join(' + '),
                )
                .join('  ·  ');
            } catch (e) {
              summary = e instanceof Error ? e.message : '';
            }
          }
          return (
            <div key={n} className="grid gap-2 border-t pt-3">
              <div className="grid gap-2 md:grid-cols-2">
                {stays.map((stay, i) => (
                  <label key={i} className="grid min-w-0 gap-1 text-sm">
                    {stay.name}
                    <NativeSearchSelect
                      value={pair[i] ?? ''}
                      aria-label={'ترکیب ' + (n + 1) + ' ' + stay.name}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          pairs: value.pairs.map((p, j) =>
                            j === n
                              ? p.map((key, pos) =>
                                  pos === i ? e.target.value : key,
                                )
                              : p,
                          ),
                        })
                      }
                    >
                      <option value="">انتخاب هتل و نوع اتاق</option>
                      {validOptions[i]!.map((o) => (
                        <option key={o.key} value={o.key}>
                          {[
                            o.hotelName,
                            o.roomTypeName,
                            o.board,
                            o.brokerName,
                            o.currencyCode,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </option>
                      ))}
                    </NativeSearchSelect>
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold" aria-live="polite">
                  {summary}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    onChange({
                      ...value,
                      pairs: value.pairs.filter((_, j) => j !== n),
                    })
                  }
                >
                  حذف ترکیب
                </Button>
              </div>
            </div>
          );
        })}
      </section>
    </fieldset>
  );
}
