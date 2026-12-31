'use client';

import {
  stayBatch,
  pairSales,
  saleOption,
  updatePairSales,
  type StaySales,
} from '../model/stay-sales';
import { CopySelectedPairs } from './copy-selected-pairs';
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
  type LoginResponse,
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
  props: Parameters<typeof PriceTable>[0] & {
    copyFrom?: { session: LoginResponse; tourId: string };
  },
) {
  const { batch, value, onChange, disabled } = props;
  const source = batch.registeredHotelRates!;
  const [left, setLeft] = useState(''),
    [right, setRight] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  const [pending, setPending] = useState<StaySales>({});

  if (!source.independent) return <PriceTable {...props} />;
  const options = source.independent;
  const [first, second] = options;
  const sales = value.length ? (value[0]?.staySales ?? {}) : pending;
  function changePairs(next: CombinedHotelPackageV1[]) {
    setPending(sales);
    const existing = new Set(value.map((row) => row.id));
    const priced = updatePairSales(options, next, sales, new Set());
    onChange(
      priced.map((row) => {
        if (existing.has(row.id)) return row;
        const rate = pairSales(first, second, row.id, sales).find(
          (r) => r.id === row.id,
        );
        if (!rate) return row;
        return {
          ...row,
          sales: [{ amount: rate.total, currencyCode: rate.currencyCode }],
        };
      }),
    );
  }
  function changeStay(changes: StaySales) {
    const next = { ...sales, ...changes };
    setPending(next);

    if (value.length)
      onChange(
        updatePairSales(options, value, next, new Set(Object.keys(changes))),
      );
  }
  const pairs = new Set([...added, ...value.map((d) => d.id.slice(0, 40))]);
  const lookup = (key: string) => {
    const a = first.find((o) => o.key === key.slice(0, 20)),
      b = second.find((o) => o.key === key.slice(20));
    return a && b ? independentPairRates(a, b) : [];
  };
  const rates = [...pairs].flatMap(lookup);
  const selected = pairSales(first, second, left + right, sales);
  const purchase = lookup(left + right);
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
        {options
          .map((o) => saleOption(o, sales))
          .map((o) => (
            <option key={o.key} value={o.key}>
              {o.hotelName} · {o.roomTypeName} ·{' '}
              {currencySymbol(o.currencyCode)} {o.prices.DBL ?? o.prices.SNG}
            </option>
          ))}
      </NativeSearchSelect>
    </label>
  );
  return (
    <>
      <p className="text-sm text-muted-foreground">
        برای هر مقصد، قیمت فروش هر نفر را برای کل اقامت تعیین کنید. تیک‌ها فقط
        برای تغییر گروهی قیمت هستند. نرخ‌ها همراه پیش‌نویس ترکیب‌های منتخب ذخیره
        می‌شوند.
      </p>
      {options.map((city, i) => (
        <details
          key={city[0]!.key}
          open={i === 0}
          className="rounded-xl border"
        >
          <summary className="cursor-pointer rounded-xl bg-muted/50 px-4 py-3 font-bold">
            {city[0]!.cityName} · {city.length} گزینهٔ اتاق{' '}
            <bdi dir="ltr" className="mx-3 text-xs font-normal">
              {city[0]!.checkIn} — {city[0]!.checkOut}
            </bdi>
          </summary>
          <div className="p-3">
            <PriceTable
              batch={stayBatch(batch, city)}
              buyRates={props.buyRates ?? {}}
              disabled={disabled}
              value={[]}
              onChange={onChange}
              stay={{ sales, change: changeStay }}
            />
          </div>
        </details>
      ))}
      <h3 className="border-t pt-4 font-bold">ترکیب‌های منتخب</h3>
      {props.copyFrom && (
        <CopySelectedPairs
          {...props.copyFrom}
          batch={batch}
          value={value}
          listed={pairs}
          rateCount={rates.length}
          disabled={disabled}
          add={(keys, items) => {
            setAdded([...new Set([...pairs, ...keys])]);
            changePairs([...value, ...items]);
          }}
        />
      )}
      <p className="text-sm text-muted-foreground">
        جمع قیمت فروش دو هتل برای هر نفر نمایش داده می‌شود. فقط ترکیب‌های
        افزوده‌شده و انتخاب‌شده در بنر و سایت نمایش داده می‌شوند.
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {picker(first, left, setLeft)}
        {picker(second, right, setRight)}
      </div>
      {left && right && !selected.length && (
        <p>نرخ مشترک با ارز یکسان وجود ندارد.</p>
      )}
      {selected.length > 0 && (
        <div className="flex min-w-0 max-w-full flex-nowrap gap-1 overflow-x-auto text-center tabular-nums">
          {selected.map((r) => {
            const symbol = currencySymbol(r.currencyCode);
            return (
              <div
                key={r.id}
                className="grid flex-1 shrink-0 basis-[6rem] min-w-fit gap-0.5 whitespace-nowrap rounded-lg border bg-muted/30 px-1.5 py-1"
              >
                <span className="text-xs font-medium">
                  {compositionLabels[r.kind!]}
                </span>
                <bdi dir="ltr" className="text-sm font-bold">
                  {symbol} {r.total}
                </bdi>
                <small className="text-[11px] text-muted-foreground">
                  خرید{' '}
                  <bdi dir="ltr">
                    {symbol} {purchase.find((p) => p.id === r.id)?.total}
                  </bdi>
                </small>
              </div>
            );
          })}
        </div>
      )}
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
          changePairs([
            ...value,
            ...registeredCombinedHotelDefinitions({
              ...batch,
              registeredHotelRates: { ...source, rates: purchase },
            }),
          ]);
        }}
      >
        افزودن ترکیب هتل‌ها
      </Button>
      {rates.length > 0 && (
        <PriceTable
          {...props}
          onChange={changePairs}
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
  stay,
}: {
  batch: PackageTourHotelPurchaseBatchV1;
  value: CombinedHotelPackageV1[];
  onChange: (value: CombinedHotelPackageV1[]) => void;
  disabled: boolean;
  buyRates?: Readonly<Record<string, string>>;
  stay?: {
    sales: StaySales;
    change: (changes: StaySales) => void;
  };
}) {
  const [raw, setRaw] = useState<string | null>(null);
  function editStay(id: string, code: string, amount: string) {
    if (
      !(code === 'IRR' ? /^\d{0,15}$/ : /^\d{0,15}(?:\.\d{0,2})?$/).test(amount)
    )
      return;
    setRaw(amount);
    const normalized = amount.replace(/^\./, '0.').replace(/\.$/, '');
    if (normalized) stay!.change({ [id]: normalized });
  }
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
  const [checked, setChecked] = useState<string[] | null>(null);
  const [query, setQuery] = useState('');
  const rates = batch.registeredHotelRates!.rates;
  const matches = (rate: (typeof rates)[number]) =>
    !stay ||
    rate.stays.some((o) =>
      (o.hotelName + ' ' + o.roomTypeName)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    );
  const visible = rates.filter(matches);
  const definitions = registeredCombinedHotelDefinitions(batch);
  const currencies = [...new Set(rates.map((rate) => rate.currencyCode))];
  const adjustmentCurrency = currencies.length === 1 ? currencies[0] : currency;
  const ratesById = new Map(rates.map((rate) => [rate.id, rate]));
  const all = stay
    ? definitions.map((d) => ({
        ...d,
        sales: [
          {
            currencyCode: ratesById.get(d.id)!.currencyCode,
            amount: stay.sales[d.id] ?? ratesById.get(d.id)!.total,
          },
        ],
      }))
    : value;
  const selected = new Map(all.map((item) => [item.id, item]));
  const ticked = new Set(stay ? (checked ?? selected.keys()) : selected.keys());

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
    if (stay) {
      setChecked([...ids]);
      setError('');
      return;
    }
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
    const ids = new Set(ticked);
    for (const rate of group) {
      if (checked) ids.add(rate.id);
      else ids.delete(rate.id);
    }
    select(ids);
  }

  function toggle(rate: (typeof rates)[number], checked: boolean) {
    setComposition('');
    setShare('');
    const ids = new Set(ticked);
    if (checked) ids.add(rate.id);
    else {
      ids.delete(rate.id);
      if (!stay && rate.kind === 'DBL') {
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
      const changes: StaySales = {};
      const next = all.map((definition) => {
        const rate = ratesById.get(definition.id);
        if (!rate || !matches(rate) || !ticked.has(rate.id) || !eligible(rate))
          return definition;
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
        const updated = {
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
        changes[rate.id] = updated.sales[0]!.amount;
        return updated;
      });
      setError('');
      if (stay) stay.change(changes);
      else onChange(next);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'قیمت فروش معتبر نیست.',
      );
    }
  }

  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-3" disabled={disabled}>
      {stay ? (
        <div className="flex flex-wrap items-center gap-3">
          <Input
            className="max-w-sm"
            placeholder="جست‌وجوی هتل یا اتاق"
            aria-label="جست‌وجوی هتل یا اتاق"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="text-xs text-muted-foreground">
            قیمت هر نفر برای کل اقامت · مبلغ بالا خرید و کادر پایین فروش است.
          </span>
        </div>
      ) : (
        <section className="grid gap-2 rounded-xl border bg-muted/20 p-3">
          <h3 className="font-bold">ترکیب‌های هتل تور</h3>
          <div className="grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">
            {sortedGroups
              .filter(({ group }) => matches(group[0]!))
              .map(({ key, group }) => {
                const names = group[0]!.stays
                  .map((stay) => stay.hotelName)
                  .join(' + ');
                const selectedCount = group.filter((rate) =>
                  ticked.has(rate.id),
                ).length;
                const partial =
                  selectedCount > 0 && selectedCount < group.length;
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
                      onChange={(event) =>
                        toggleGroup(group, event.target.checked)
                      }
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
      )}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border p-3">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setComposition('');
            setShare('');
            select(new Set(visible.map((rate) => rate.id)));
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
            className="w-full sm:w-52"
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
                    visible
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
            !ticked.size ||
            !currentVersion ||
            (!amount.trim() && !useShare) ||
            !visible.some((rate) => ticked.has(rate.id) && eligible(rate))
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
      {stay ? (
        <div className="max-h-[36rem] min-w-0 overflow-auto rounded-xl border">
          <table className="w-full min-w-[40rem] table-fixed text-start text-sm tabular-nums">
            <caption className="sr-only">
              قیمت خرید و فروش اتاق‌های {rates[0]?.stays[0]?.cityName}
            </caption>
            <thead className="sticky top-0 z-10 bg-muted text-xs">
              <tr>
                <th scope="col" className="w-[26%] px-3 py-3 text-start">
                  هتل و نوع اتاق
                </th>
                {hotelStayPriceKinds.map((kind) => (
                  <th key={kind} scope="col" className="px-1 py-3">
                    {compositionLabels[kind]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!visible.length && (
                <tr>
                  <td colSpan={6} className="p-5 text-center">
                    هتل یا اتاقی پیدا نشد.
                  </td>
                </tr>
              )}
              {sortedGroups
                .filter(({ group }) => matches(group[0]!))
                .map(({ key, group }) => {
                  const room = group[0]!.stays[0]!;
                  const name = room.hotelName + ' · ' + room.roomTypeName;
                  const count = group.filter((rate) =>
                    ticked.has(rate.id),
                  ).length;
                  return (
                    <tr
                      key={key}
                      className="border-t even:bg-muted/20 hover:bg-muted/40"
                    >
                      <th scope="row" className="px-2 py-2 text-start">
                        <label className="flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={count === group.length}
                            ref={(el) => {
                              if (el)
                                el.indeterminate =
                                  count > 0 && count < group.length;
                            }}
                            aria-label={name}
                            onChange={(e) =>
                              toggleGroup(group, e.target.checked)
                            }
                          />
                          <span className="grid min-w-0 gap-1 break-words">
                            <bdi>{room.hotelName}</bdi>
                            <bdi className="text-xs font-normal text-muted-foreground">
                              {room.roomTypeName}
                            </bdi>
                          </span>
                        </label>
                      </th>
                      {hotelStayPriceKinds.map((kind) => {
                        const rate = group.find((item) => item.kind === kind);
                        if (!rate)
                          return (
                            <td
                              key={kind}
                              className="text-center text-xs text-muted-foreground"
                            >
                              بدون نرخ
                            </td>
                          );
                        const sale = stay.sales[rate.id] ?? rate.total;
                        const label = name + ' · ' + compositionLabels[kind];
                        return (
                          <td
                            key={kind}
                            className="border-s px-1.5 py-2 align-top"
                          >
                            <label className="mb-1 flex cursor-pointer items-center justify-between gap-1 text-xs text-muted-foreground">
                              <input
                                type="checkbox"
                                aria-label={label}
                                checked={ticked.has(rate.id)}
                                onChange={(e) => toggle(rate, e.target.checked)}
                              />
                              <bdi dir="ltr" className="break-all">
                                {currencySymbol(rate.currencyCode)} {rate.total}
                              </bdi>
                            </label>
                            <MoneyInput
                              className="h-9 w-full max-w-full rounded-lg px-1.5 text-center font-medium [min-inline-size:0]!"
                              aria-label={'فروش ' + label}
                              maxWholeDigits={15}
                              value={
                                editingPrice === rate.id ? (raw ?? sale) : sale
                              }
                              onFocus={() => setEditingPrice(rate.id)}
                              onBlur={() => {
                                setEditingPrice('');
                                setRaw(null);
                              }}
                              onValueChange={(amount) =>
                                editStay(rate.id, rate.currencyCode, amount)
                              }
                            />
                            {stay.sales[rate.id] !== undefined && (
                              <div className="flex">
                                <HotelPriceDifference
                                  purchase={rate.total}
                                  sale={sale}
                                  currency={rate.currencyCode}
                                />
                              </div>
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
      ) : (
        <div className="grid gap-3">
          {sortedGroups
            .filter(({ group }) => matches(group[0]!))
            .map(({ key, group }) => {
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
                          <tr
                            key={rate.id}
                            className="border-t hover:bg-muted/30"
                          >
                            <td className="px-3 py-2">
                              <input
                                type="checkbox"
                                checked={ticked.has(rate.id)}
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
                                    editingPrice === rate.id
                                      ? sale
                                      : wholePrice(sale)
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
                                                  currencyCode:
                                                    rate.currencyCode,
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
        </div>
      )}
    </fieldset>
  );
}
