'use client';

import { wholePrice } from '../model/whole-price';
import { useState } from 'react';
import {
  changePackageSale,
  childSaleFromDouble,
  hotelStayPriceChildAges,
  hotelStayPriceKinds,
  independentPairRates,
  registeredCombinedHotelDefinitions,
  type CombinedHotelPackageV1,
  type HotelStayPriceKind,
  type PackageTourHotelPurchaseBatchV1,
} from '@nora/contracts';
import { Input } from '@/components/ui/form-controls';
import { Button } from '@/components/ui/button';
import { MoneyInput } from '@/components/ui/money-input';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { currencySymbol } from '@/lib/currency-symbol';
import { HotelPriceDifference } from './hotel-price-difference';
import { sortPosterHotels } from '../model/package-generator-data';

const compositionLabels: Record<HotelStayPriceKind, string> = {
  DBL: 'دو تخته',
  SNG: 'یک تخته',
  'EXT ADL': 'بزرگسال اضافه',
  'CHD WB': 'کودک با تخت',
  'CHD NB': 'کودک بدون تخت',
};

export function RegisteredCombinedHotelPrices(
  props: Parameters<typeof PriceTable>[0],
) {
  const { batch, value, onChange, disabled } = props;
  const source = batch.registeredHotelRates!;
  const [left, setLeft] = useState(''),
    [right, setRight] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  if (!source.independent) return <PriceTable {...props} />;
  const [first, second] = source.independent;
  const pairs = new Set([...added, ...value.map((d) => d.id.slice(0, 40))]);
  const lookup = (key: string) => {
    const a = first.find((o) => o.key === key.slice(0, 20)),
      b = second.find((o) => o.key === key.slice(20));
    return a && b ? independentPairRates(a, b) : [];
  };
  const rates = [...pairs].flatMap(lookup);
  const selected = lookup(left + right);
  const picker = (
    options: typeof first,
    id: string,
    set: (v: string) => void,
  ) => (
    <label className="grid gap-1">
      {options[0]?.cityName} · {options[0]?.checkIn} تا {options[0]?.checkOut}
      <NativeSearchSelect
        value={id}
        disabled={disabled}
        onChange={(e) => set(e.target.value)}
      >
        <option value="">انتخاب هتل و اتاق</option>
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.hotelName} · {o.roomTypeName} · {o.prices.DBL ?? o.prices.SNG}{' '}
            {o.currencyCode}
          </option>
        ))}
      </NativeSearchSelect>
    </label>
  );
  return (
    <>
      <div className="grid gap-3 md:grid-cols-2">
        {picker(first, left, setLeft)}
        {picker(second, right, setRight)}
      </div>
      {left && right && !selected.length && (
        <p>نرخ مشترک با ارز یکسان وجود ندارد.</p>
      )}
      <div className="flex flex-wrap gap-3">
        {selected.map((r) => (
          <span key={r.id}>
            {compositionLabels[r.kind!]} {r.total} {r.currencyCode}
          </span>
        ))}
      </div>
      <Button
        type="button"
        disabled={
          disabled ||
          !selected.length ||
          pairs.has(left + right) ||
          rates.length + selected.length > 500
        }
        onClick={() => {
          setAdded([...pairs, left + right]);
          onChange([
            ...value,
            ...registeredCombinedHotelDefinitions({
              ...batch,
              registeredHotelRates: { ...source, rates: selected },
            }),
          ]);
        }}
      >
        افزودن ترکیب هتل‌ها
      </Button>
      {rates.length > 0 && (
        <PriceTable
          {...props}
          batch={{ ...batch, registeredHotelRates: { ...source, rates } }}
        />
      )}
    </>
  );
}
export function PriceTable({
  batch,
  value,
  onChange,
  disabled,
  buyRates = {},
}: {
  batch: PackageTourHotelPurchaseBatchV1;
  value: CombinedHotelPackageV1[];
  onChange: (value: CombinedHotelPackageV1[]) => void;
  disabled: boolean;
  buyRates?: Readonly<Record<string, string>>;
}) {
  const [editingPrice, setEditingPrice] = useState('');
  const [direction, setDirection] = useState<'increase' | 'decrease'>(
    'increase',
  );
  const [mode, setMode] = useState<'PERCENT' | 'AMOUNT' | 'SET'>('PERCENT');
  const [composition, setComposition] = useState<HotelStayPriceKind | ''>('');
  const [amount, setAmount] = useState('');
  const [share, setShare] = useState('');
  const childShare = composition === 'CHD WB' && mode !== 'SET';
  const useShare = childShare && Boolean(share.trim());
  const [currency, setCurrency] = useState(batch.currencyCode);
  const [error, setError] = useState('');
  const [unselected, setUnselected] = useState<CombinedHotelPackageV1[]>([]);
  const rates = batch.registeredHotelRates!.rates;
  const definitions = registeredCombinedHotelDefinitions(batch);
  const currencies = [...new Set(rates.map((rate) => rate.currencyCode))];
  const adjustmentCurrency = currencies.length === 1 ? currencies[0] : currency;
  const selected = new Map(value.map((item) => [item.id, item]));
  const ratesById = new Map(rates.map((rate) => [rate.id, rate]));
  const rateGroups = new Map<string, typeof rates>();
  const availableKinds = hotelStayPriceKinds.filter((kind) =>
    rates.some((rate) => rate.kind === kind),
  );
  for (const rate of rates) {
    const key = rate.hotelGroupId ?? rate.id;
    const group = rateGroups.get(key) ?? [];
    group.push(rate);
    rateGroups.set(key, group);
  }
  const sortedGroups = sortPosterHotels(
    [...rateGroups].map(([key, group]) => {
      const double = group.find((rate) => rate.kind === 'DBL');
      return {
        key,
        group,
        hotels: group[0]!.stays.map((stay) => ({ hotel: stay.hotelName })),
        prices: {
          double: {
            parts: double
              ? [{ amount: double.total, currencyCode: double.currencyCode }]
              : [],
          },
        },
      };
    }),
    buyRates,
  );
  const currentVersion = value.every(
    (item) =>
      item.registeredRate?.version === batch.registeredHotelRates!.version,
  );

  function select(ids: Set<string>) {
    for (const rate of rates) {
      if (
        !ids.has(rate.id) ||
        !rate.kind ||
        rate.kind === 'DBL' ||
        rate.kind === 'SNG'
      )
        continue;
      const double = rateGroups
        .get(rate.hotelGroupId ?? rate.id)
        ?.find((item) => item.kind === 'DBL');
      if (double) ids.add(double.id);
    }
    const saved = new Map(
      [...unselected, ...value]
        .filter(
          (item) =>
            item.registeredRate?.version ===
            batch.registeredHotelRates!.version,
        )
        .map((item) => [item.id, item]),
    );
    setUnselected([...saved.values()].filter((item) => !ids.has(item.id)));
    setError('');
    onChange(
      definitions
        .filter((item) => ids.has(item.id))
        .map((item) => saved.get(item.id) ?? item),
    );
  }

  function toggleGroup(group: typeof rates, checked: boolean) {
    setComposition('');
    setShare('');
    const ids = new Set(selected.keys());
    for (const rate of group) {
      if (checked) ids.add(rate.id);
      else ids.delete(rate.id);
    }
    select(ids);
  }

  function toggle(rate: (typeof rates)[number], checked: boolean) {
    setComposition('');
    setShare('');
    const ids = new Set(selected.keys());
    if (checked) ids.add(rate.id);
    else {
      ids.delete(rate.id);
      if (rate.kind === 'DBL') {
        for (const item of rateGroups.get(rate.hotelGroupId ?? rate.id) ?? [])
          if (item.kind !== 'SNG') ids.delete(item.id);
      }
    }
    select(ids);
  }

  const eligible = (rate: (typeof rates)[number]) =>
    (!composition || rate.kind === composition) &&
    (mode === 'PERCENT' || rate.currencyCode === adjustmentCurrency);

  function adjust() {
    try {
      const next = value.map((definition) => {
        const rate = ratesById.get(definition.id);
        if (!rate || !eligible(rate)) return definition;
        let sale = definition.sales?.[0]?.amount ?? rate.total;
        if (useShare) {
          const double = rateGroups
            .get(rate.hotelGroupId ?? rate.id)
            ?.find(
              (item) =>
                item.kind === 'DBL' && item.currencyCode === rate.currencyCode,
            );
          if (!double) throw Error('قیمت دبل متناظر موجود نیست.');
          const doubleSale =
            selected.get(double.id)?.sales?.[0]?.amount ?? double.total;
          const roomTotal = changePackageSale(
            doubleSale,
            rate.currencyCode,
            'PERCENT',
            '100',
            'increase',
          );
          sale = childSaleFromDouble(
            roomTotal,
            rate.currencyCode,
            share.trim(),
            '0',
            '0',
          );
        }
        return {
          ...definition,
          sales: [
            {
              currencyCode: rate.currencyCode,
              amount:
                useShare && !amount.trim()
                  ? sale
                  : changePackageSale(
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
      <section className="grid gap-2 rounded-xl border bg-muted/20 p-3">
        <h3 className="font-bold">ترکیب‌های هتل تور</h3>
        <div className="grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">
          {sortedGroups.map(({ key, group }) => {
            const names = group[0]!.stays
              .map((stay) => stay.hotelName)
              .join(' + ');
            const selectedCount = group.filter((rate) =>
              selected.has(rate.id),
            ).length;
            const partial = selectedCount > 0 && selectedCount < group.length;
            return (
              <label
                key={key}
                className="flex min-w-0 cursor-pointer items-center gap-3 rounded-lg border bg-background p-3 text-sm"
              >
                <input
                  type="checkbox"
                  checked={selectedCount > 0}
                  aria-checked={partial ? 'mixed' : selectedCount > 0}
                  aria-label={names}
                  ref={(input) => {
                    if (input) input.indeterminate = partial;
                  }}
                  disabled={!currentVersion}
                  onChange={(event) => toggleGroup(group, event.target.checked)}
                />
                <bdi className="min-w-0 flex-1 break-words">{names}</bdi>
                <bdi
                  dir="ltr"
                  className="shrink-0 text-xs tabular-nums text-muted-foreground"
                >
                  {selectedCount}/{group.length}
                </bdi>
              </label>
            );
          })}
        </div>
      </section>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border p-3">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setComposition('');
            setShare('');
            select(new Set(rates.map((rate) => rate.id)));
          }}
        >
          انتخاب همه
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setComposition('');
            setShare('');
            select(new Set());
          }}
        >
          لغو انتخاب‌ها
        </Button>
        {availableKinds.length > 0 && (
          <NativeSearchSelect
            aria-label="انتخاب بر اساس ترکیب"
            value={composition}
            className="w-full sm:w-44"
            onChange={(event) => {
              const kind = event.target.value as typeof composition;
              setComposition(kind);
              setShare('');
              setAmount('');
              setMode('PERCENT');
              setDirection('increase');
              if (kind)
                select(
                  new Set(
                    rates
                      .filter((rate) => rate.kind === kind)
                      .map((rate) => rate.id),
                  ),
                );
            }}
          >
            <option value="">انتخاب بر اساس ترکیب</option>
            {availableKinds.map((kind) => (
              <option key={kind} value={kind}>
                {compositionLabels[kind]}
              </option>
            ))}
          </NativeSearchSelect>
        )}
        {childShare && (
          <label className="grid gap-1 text-sm">
            درصد سهم بزرگسال
            <Input
              className="w-40"
              aria-label="درصد سهم کودک با تخت"
              inputMode="decimal"
              value={share}
              onChange={(event) =>
                setShare(
                  event.target.value
                    .replace(/[۰-۹٠-٩]/g, (digit) =>
                      String(
                        digit.charCodeAt(0) - (digit >= '۰' ? 1776 : 1632),
                      ),
                    )
                    .replace('٫', '.'),
                )
              }
            />
          </label>
        )}
        <NativeSearchSelect
          aria-label="نوع تغییر قیمت"
          className="w-full sm:w-44"
          value={mode}
          onChange={(event) => {
            setMode(event.target.value as typeof mode);
            if (event.target.value === 'SET') setShare('');
          }}
        >
          <option value="PERCENT">درصدی</option>
          <option value="AMOUNT">مبلغ ثابت</option>
          <option value="SET">تعیین قیمت فروش</option>
        </NativeSearchSelect>
        {mode !== 'SET' && (
          <NativeSearchSelect
            aria-label="جهت تغییر قیمت"
            className="w-full sm:w-36"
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
        )}
        {mode !== 'PERCENT' && currencies.length > 1 && (
          <NativeSearchSelect
            aria-label="ارز تغییر قیمت"
            className="w-full sm:w-32"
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
          className="w-full sm:w-32"
          value={amount}
          onValueChange={setAmount}
        />
        <Button
          type="button"
          onClick={adjust}
          disabled={
            !value.length ||
            !currentVersion ||
            (!amount.trim() && !useShare) ||
            !rates.some((rate) => selected.has(rate.id) && eligible(rate))
          }
        >
          اعمال روی ترکیب‌های منتخب
        </Button>
      </div>
      {childShare && (
        <p className="text-sm">
          ابتدا سهم کودک از قیمت یک بزرگسال در اتاق دوتخته محاسبه می‌شود، سپس
          افزایش یا کاهش اعمال می‌شود. اگر سهم را خالی بگذارید، مبنا قیمت فعلی
          کودک است.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {sortedGroups.map(({ key, group }) => {
        const first = group[0]!;
        const hotelNames = first.stays
          .map((stay) => stay.hotelName)
          .join(' + ');
        return (
          <div key={key} className="overflow-x-auto rounded-xl border">
            <div className="grid gap-1 border-b bg-muted/80 px-3 py-2.5">
              <h3 className="font-bold">
                <bdi>{hotelNames}</bdi>
              </h3>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {first.stays.map((stay) => (
                  <span key={stay.cityId}>
                    <bdi>{stay.roomTypeName}</bdi> ·{' '}
                    <bdi dir="ltr">
                      {stay.checkIn} — {stay.checkOut}
                    </bdi>
                  </span>
                ))}
              </div>
            </div>
            <table className="w-full min-w-[36rem] text-sm">
              <thead className="bg-muted/40 text-start">
                <tr>
                  <th scope="col" className="w-16 px-3 py-2 text-start">
                    انتخاب
                  </th>
                  <th scope="col" className="px-3 py-2 text-start">
                    ترکیب اتاق
                  </th>
                  <th scope="col" className="w-1/4 px-3 py-2 text-start">
                    {first.kind ? 'قیمت خرید هتل · هر نفر' : 'خرید'}
                  </th>
                  <th scope="col" className="w-1/4 px-3 py-2 text-start">
                    {first.kind ? 'قیمت فروش · هر نفر' : 'فروش مشترک'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {group.map((rate) => {
                  const definition = selected.get(rate.id);
                  const sale =
                    definition?.sales?.[0]?.amount ??
                    unselected.find(
                      (item) =>
                        item.id === rate.id &&
                        item.registeredRate?.version ===
                          batch.registeredHotelRates!.version,
                    )?.sales?.[0]?.amount ??
                    rate.total;
                  const title = rate.kind
                    ? compositionLabels[rate.kind]
                    : 'جمع این ترکیب';
                  const label = hotelNames + ' · ' + title;
                  return (
                    <tr key={rate.id} className="border-t hover:bg-muted/30">
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={Boolean(definition)}
                          aria-label={label}
                          disabled={!currentVersion}
                          onChange={(event) =>
                            toggle(rate, event.target.checked)
                          }
                        />
                      </td>
                      <th
                        scope="row"
                        className="px-3 py-2 text-start font-medium"
                      >
                        {title}
                        {rate.kind &&
                          hotelStayPriceChildAges(rate.kind).map(
                            ({ min, maxExclusive }) => (
                              <span
                                key={min}
                                className="text-xs text-muted-foreground"
                              >
                                {' '}
                                · {min} تا کمتر از {maxExclusive}
                              </span>
                            ),
                          )}
                      </th>
                      <td className="whitespace-nowrap px-3 py-2">
                        <div className="flex items-center">
                          <bdi dir="ltr" className="shrink-0">
                            {currencySymbol(rate.currencyCode)}{' '}
                            {wholePrice(rate.total)}
                          </bdi>
                          <HotelPriceDifference
                            purchase={rate.total}
                            sale={sale}
                            currency={rate.currencyCode}
                          />
                        </div>
                      </td>
                      <td className="min-w-40 px-3 py-2">
                        <div className="flex items-center gap-2">
                          <MoneyInput
                            aria-label={'فروش ' + label}
                            maxWholeDigits={15}
                            onFocus={() => setEditingPrice(rate.id)}
                            onBlur={() => setEditingPrice('')}
                            value={
                              editingPrice === rate.id ? sale : wholePrice(sale)
                            }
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
                          <bdi>{currencySymbol(rate.currencyCode)}</bdi>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}
    </fieldset>
  );
}
