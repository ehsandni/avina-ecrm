'use client';
import { wholePrice } from '../model/whole-price';
import { Search, X } from 'lucide-react';
import { useState } from 'react';
import {
  changePackageSale,
  packageRoomTitle,
  packageRoomIdentity,
  type PackageHotelEventV1,
  type PackageTourHotelPurchaseBatchV1,
  type PackageRoomSaleOverrideV1,
} from '@nora/contracts';
import type { PackageSaleRow } from './package-room-sales';
import {
  purchaseDifference,
  relativeSalePolicy,
  compositionStoredSale,
  compositionPersonAmount,
  compositionPersonSale,
  compositionChildShare,
  updateCompositionPersonSales,
} from './composition-person-prices';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { formatSalesMoney, MoneyInput } from '@/components/ui/money-input';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { currencySymbol } from '@/lib/currency-symbol';
import { HotelPriceDifference } from './hotel-price-difference';

const normalizePercent = (input: string) =>
  input
    .replace(/[۰-۹٠-٩]/g, (digit) =>
      String(digit.charCodeAt(0) - (digit >= '۰' ? 1776 : 1632)),
    )
    .replace('٫', '.');

const compositionDisplayOrder = new Map([
  ['دو تخته', 0],
  ['یک تخته', 1],
  ['کودک با تخت', 2],
]);

function combinationGroup(price: PackageSaleRow['prices'][number]) {
  if (price.roomCode === 'doubleChild') return 'کودک با تخت';
  const identity = packageRoomIdentity(price.roomCode);
  const fare = price.currencyAmounts[0]?.childFare;
  if (!identity || !fare) return packageRoomTitle(price.roomCode);
  const child = fare === 'WITH_BED' ? 'کودک با تخت' : 'کودک بدون تخت';
  return child;
}

function doublePurchase(row: PackageSaleRow) {
  const price = row.prices.find((item) => combinationGroup(item) === 'دو تخته');
  if (!price) return null;
  try {
    const amount = Number(
      compositionPersonAmount(
        row,
        price,
        price.hotelPurchase,
        price.currencyCode,
        (double) => double.hotelPurchase,
      ),
    );
    return Number.isFinite(amount)
      ? { currency: price.currencyCode, amount }
      : null;
  } catch {
    return null;
  }
}

export const compositionSelectionKey = (
  hotelRateId: string,
  roomCode: string,
) => JSON.stringify([hotelRateId, roomCode]);
type SalesRow = PackageSaleRow & {
  previousPrices?: PackageSaleRow['prices'] | undefined;
};

type HotelChanges = NonNullable<
  PackageTourHotelPurchaseBatchV1['hotelChanges']
>;
function HotelPurchaseChanges({
  rows,
  hotelChanges,
}: {
  rows: readonly SalesRow[];
  hotelChanges: HotelChanges;
}) {
  const changes = rows.flatMap((row) => {
    if (!row.previousPrices?.length) return [];
    const previous = { ...row, prices: row.previousPrices };
    const key = (price: PackageSaleRow['prices'][number]) =>
      JSON.stringify([price.roomCode, price.board, price.currencyCode]);
    const prior = new Map(previous.prices.map((price) => [key(price), price]));
    return row.prices.flatMap((price) => {
      const before = prior.get(key(price));
      if (!before) return [];
      const delta = purchaseDifference(row, previous, price, before);
      if (!delta) return [];
      return [
        <li
          key={row.id + key(price)}
          className="flex flex-wrap items-center gap-x-2 py-1"
        >
          <bdi className="font-semibold">{row.hotelName}</bdi>
          <bdi>{row.brokerName}</bdi>
          <bdi>
            {price.roomTypeName} · {price.board}
          </bdi>
          <span>{packageRoomTitle(price.roomCode)}</span>
          <strong
            className={delta.increase ? 'text-red-700' : 'text-emerald-700'}
          >
            <bdi dir="ltr">
              {formatSalesMoney(delta.amount)}{' '}
              {currencySymbol(price.currencyCode)}
            </bdi>{' '}
            {delta.increase ? 'افزایش' : 'کاهش'}
          </strong>
        </li>,
      ];
    });
  });
  if (!changes.length && !hotelChanges.length) return null;
  return (
    <section className="rounded-lg border bg-muted/40 px-3 py-2 text-xs">
      <h3 className="font-semibold">
        تغییرات قیمت خرید نسبت به نسخهٔ قبل (
        {changes.length + hotelChanges.length})
      </h3>
      <ul className="mt-1 max-h-32 divide-y overflow-y-auto">
        {hotelChanges.map((change, index) => (
          <li
            className="flex flex-wrap items-center gap-2 py-1"
            key={change.hotelId + change.kind + index}
          >
            <bdi className="font-semibold">{change.hotelName}</bdi>
            <span
              className={
                change.kind === 'ADDED' ? 'text-emerald-700' : 'text-red-700'
              }
            >
              {change.kind === 'ADDED' ? 'هتل اضافه شده' : 'هتل حذف شده'}
            </span>
          </li>
        ))}
        {changes}
      </ul>
    </section>
  );
}

export function PackageCompositionSales({
  rows,
  hotelChanges = [],
  overrides,
  onChange,
  selectedRoomKeys,
  onSelect,
  hotelEvent,
  onEventChange,
  disabled = false,
}: {
  rows: readonly SalesRow[];
  hotelChanges?: HotelChanges;
  overrides: readonly PackageRoomSaleOverrideV1[];
  onChange: (value: PackageRoomSaleOverrideV1[]) => void;
  selectedRoomKeys: readonly string[];
  onSelect: (keys: string[]) => void;
  hotelEvent?: PackageHotelEventV1 | null;
  onEventChange?: (event: PackageHotelEventV1) => void;
  disabled?: boolean;
}) {
  const [editingPrice, setEditingPrice] = useState('');
  const [chosenGroup, setGroup] = useState('');
  const group = !hotelEvent && chosenGroup === 'ایونتی‌ها' ? '' : chosenGroup;
  const [share, setShare] = useState('');
  const isChildWithBed = group === 'کودک با تخت';
  const [kind, setKind] = useState<'PERCENT' | 'AMOUNT' | 'SET'>('PERCENT');
  const childShare = isChildWithBed && kind !== 'SET';
  const [direction, setDirection] = useState<'increase' | 'decrease'>(
    'increase',
  );
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const normalize = (text: string) =>
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[\s\u200c]+/g, '');
  const term = normalize(query);
  const visible = term
    ? rows.filter((row) => normalize(row.hotelName).includes(term))
    : rows;
  const cells = visible.flatMap((row) =>
    row.prices.flatMap((price) =>
      price.currencyAmounts.map((part) => ({
        hotelRateId: row.id,
        roomCode: price.roomCode,
        currencyCode: part.currencyCode,
        amount: part.sale,
      })),
    ),
  );
  const groups = new Map<string, string[]>();
  for (const row of visible) {
    for (const price of row.prices) {
      const group = combinationGroup(price);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group)!.push(compositionSelectionKey(row.id, price.roomCode));
    }
  }
  const eventKeys = (ids: readonly string[]) =>
    visible
      .filter((r) => ids.includes(r.id))
      .flatMap((r) =>
        r.prices.map((p) => compositionSelectionKey(r.id, p.roomCode)),
      );
  if (hotelEvent) groups.set('ایونتی‌ها', eventKeys(hotelEvent.hotelRateIds));
  const current = (cell: PackageRoomSaleOverrideV1) => {
    const row = rows.find((row) => row.id === cell.hotelRateId)!;
    const price = row.prices.find((price) => price.roomCode === cell.roomCode)!;
    return compositionPersonSale(row, price, cell, overrides);
  };
  const update = (
    changes: PackageRoomSaleOverrideV1[],
    rebaseMode: 'fixed' | 'delta' = 'fixed',
  ) =>
    onChange(
      updateCompositionPersonSales(
        rows,
        overrides,
        changes.map((cell) => ({
          ...cell,
          rebaseMode:
            rebaseMode === 'fixed' ||
            overrides.find(
              (old) =>
                old.hotelRateId === cell.hotelRateId &&
                old.roomCode === cell.roomCode &&
                old.currencyCode === cell.currencyCode,
            )?.rebaseMode === 'fixed'
              ? ('fixed' as const)
              : ('delta' as const),
        })),
      ),
    );
  return (
    <section aria-label="قیمت فروش ترکیب‌های پکیج" className="grid gap-3">
      <div className="flex h-9 w-full max-w-md items-center gap-2 rounded-xl border bg-background px-3 text-muted-foreground shadow-sm focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15">
        <Search size={16} aria-hidden="true" />
        <input
          aria-label="جست‌وجوی هتل"
          placeholder="جست‌وجوی هتل"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault();
            if (event.key === 'Escape' && query) {
              event.stopPropagation();
              setQuery('');
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        {query && (
          <>
            <span
              role="status"
              className="whitespace-nowrap text-xs text-primary"
            >
              {visible.length ? (
                <bdi dir="ltr">
                  {visible.length} / {rows.length}
                </bdi>
              ) : (
                'نتیجه‌ای پیدا نشد'
              )}
            </span>
            <button
              type="button"
              aria-label="پاک‌کردن جست‌وجو"
              className="grid size-7 place-items-center rounded-full hover:bg-muted"
              onClick={() => setQuery('')}
            >
              <X size={15} />
            </button>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border p-3">
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() => {
            setGroup('');
            setShare('');
            onSelect(
              visible.flatMap((r) =>
                r.prices.map((p) => compositionSelectionKey(r.id, p.roomCode)),
              ),
            );
          }}
        >
          انتخاب همه
        </Button>
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() => {
            setGroup('');
            setShare('');
            onSelect([]);
          }}
        >
          لغو انتخاب‌ها
        </Button>
        <NativeSearchSelect
          aria-label="انتخاب بر اساس ترکیب"
          value={group}
          disabled={disabled}
          onChange={(event) => {
            setGroup(event.target.value);
            setShare('');
            setValue('');
            setKind('PERCENT');
            setDirection('increase');
            setError('');
            const keys = groups.get(event.target.value);
            if (keys) onSelect(keys);
          }}
        >
          <option value="">انتخاب بر اساس ترکیب</option>
          {[...groups.keys()].map((group) => (
            <option key={group} value={group}>
              {group}
            </option>
          ))}
        </NativeSearchSelect>
        {childShare && (
          <label className="grid gap-1 text-sm">
            درصد سهم بزرگسال
            <Input
              className="w-40"
              aria-label="درصد سهم کودک با تخت"
              inputMode="decimal"
              value={share}
              disabled={disabled}
              onChange={(event) =>
                setShare(normalizePercent(event.target.value))
              }
            />
          </label>
        )}
        <NativeSearchSelect
          aria-label="نوع تغییر قیمت فروش"
          value={kind}
          disabled={disabled}
          onChange={(e) => {
            setKind(e.target.value as typeof kind);
            setValue('');
            if (e.target.value === 'SET') setShare('');
          }}
        >
          <option value="PERCENT">درصدی</option>
          <option value="AMOUNT">مبلغ ثابت</option>
          <option value="SET">تعیین قیمت فروش</option>
        </NativeSearchSelect>

        {kind !== 'SET' && (
          <NativeSearchSelect
            aria-label="افزایش یا کاهش"
            value={direction}
            disabled={disabled}
            onChange={(e) => setDirection(e.target.value as typeof direction)}
          >
            <option value="increase">افزایش</option>
            <option value="decrease">کاهش</option>
          </NativeSearchSelect>
        )}
        {kind === 'PERCENT' ? (
          <Input
            className="w-28"
            aria-label="مقدار تغییر قیمت فروش"
            value={value}
            disabled={disabled}
            onChange={(e) => setValue(normalizePercent(e.target.value))}
          />
        ) : (
          <MoneyInput
            className="w-40"
            aria-label="مقدار تغییر قیمت فروش"
            value={value}
            disabled={disabled}
            maxWholeDigits={20}
            onValueChange={setValue}
          />
        )}

        <Button
          disabled={
            disabled ||
            !cells.some((c) =>
              selectedRoomKeys.includes(
                compositionSelectionKey(c.hotelRateId, c.roomCode),
              ),
            )
          }
          onClick={() => {
            try {
              const changed = cells
                .filter(
                  (c) =>
                    (group !== 'ایونتی‌ها' ||
                      hotelEvent?.hotelRateIds.includes(c.hotelRateId)) &&
                    selectedRoomKeys.includes(
                      compositionSelectionKey(c.hotelRateId, c.roomCode),
                    ),
                )
                .map((c) => {
                  let base = current(c);
                  if (childShare && share.trim()) {
                    const row = rows.find((row) => row.id === c.hotelRateId)!;
                    const price = row.prices.find(
                      (p) => p.roomCode === c.roomCode,
                    )!;
                    if (combinationGroup(price) !== 'کودک با تخت')
                      throw Error('فقط کودک با تخت را انتخاب کنید.');
                    base = compositionChildShare(
                      row,
                      price,
                      c.currencyCode,
                      share.trim(),
                      overrides,
                    );
                    if (!value.trim())
                      return {
                        ...c,
                        amount: base,
                        rebasePolicy: {
                          initial: '0',
                          baseline: '0',
                          doubleSharePercent: share.trim(),
                          steps: [
                            {
                              mode: 'AMOUNT' as const,
                              value: '0',
                              direction: 'increase' as const,
                            },
                          ],
                        },
                      };
                  }
                  return {
                    ...c,
                    ...(childShare && share.trim()
                      ? {
                          rebasePolicy: {
                            initial: '0',
                            baseline: '0',
                            doubleSharePercent: share.trim(),
                            steps: [{ mode: kind, value, direction }],
                          },
                        }
                      : {}),
                    ...(!(childShare && share.trim())
                      ? {
                          rebasePolicy: relativeSalePolicy(
                            c,
                            overrides,
                            compositionPersonSale(
                              rows.find((r) => r.id === c.hotelRateId)!,
                              rows
                                .find((r) => r.id === c.hotelRateId)!
                                .prices.find((p) => p.roomCode === c.roomCode)!,
                              c,
                              [],
                            ),
                            current(c),
                            kind,
                            value,
                            direction,
                          ),
                        }
                      : {}),
                    amount: changePackageSale(
                      base,
                      c.currencyCode,
                      kind,
                      value,
                      direction,
                    ),
                  };
                });
              update(changed, kind === 'SET' ? 'fixed' : 'delta');
              setError('');
            } catch (e) {
              setError(
                e instanceof Error ? e.message : 'قیمت فروش معتبر نیست.',
              );
            }
          }}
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
      <HotelPurchaseChanges
        rows={visible}
        hotelChanges={
          term
            ? hotelChanges.filter((change) =>
                normalize(change.hotelName).includes(term),
              )
            : hotelChanges
        }
      />
      {visible
        .flatMap((row) => {
          const groups = new Map<string, typeof row.prices>();
          for (const price of row.prices) {
            const identity = packageRoomIdentity(price.roomCode);
            const key = JSON.stringify([
              identity?.roomTypeId ?? price.roomTypeName,
              price.board,
            ]);
            groups.set(key, [...(groups.get(key) ?? []), price]);
          }
          return [...groups].map(([roomKey, prices]) => ({
            ...row,
            sourceRow: row,
            roomKey,
            prices: [...prices].sort(
              (left, right) =>
                (compositionDisplayOrder.get(combinationGroup(left)) ??
                  compositionDisplayOrder.size) -
                (compositionDisplayOrder.get(combinationGroup(right)) ??
                  compositionDisplayOrder.size),
            ),
          }));
        })
        .map((row) => ({ row, purchase: doublePurchase(row) }))
        .sort((left, right) => {
          if (!left.purchase) return right.purchase ? 1 : 0;
          if (!right.purchase) return -1;
          return (
            left.purchase.currency.localeCompare(right.purchase.currency) ||
            left.purchase.amount - right.purchase.amount
          );
        })
        .map(({ row }) => (
          <div
            key={row.id + row.roomKey}
            className="overflow-x-auto rounded-xl border"
          >
            <div className="flex items-center justify-between gap-2 bg-muted p-3 font-bold">
              <h3>
                {row.hotelName} · {row.brokerName} ·{' '}
                {row.prices[0]?.roomTypeName} · {row.prices[0]?.board}
              </h3>
              {hotelEvent && (
                <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap">
                  <input
                    type="checkbox"
                    aria-label={`ایونتی ${row.hotelName}`}
                    disabled={disabled || !onEventChange}
                    checked={hotelEvent.hotelRateIds.includes(row.id)}
                    onChange={(e) => {
                      const hotelRateIds = e.target.checked
                        ? [...hotelEvent.hotelRateIds, row.id]
                        : hotelEvent.hotelRateIds.filter((id) => id !== row.id);
                      onEventChange?.({ ...hotelEvent, hotelRateIds });
                      if (group === 'ایونتی‌ها')
                        onSelect(eventKeys(hotelRateIds));
                    }}
                  />
                  {hotelEvent.kind === 'CHRISTMAS' ? '🎄' : '🎃'} ایونتی
                </label>
              )}
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th>انتخاب</th>
                  <th>ترکیب اتاق</th>
                  <th>قیمت خرید هتل · هر نفر</th>
                  <th>قیمت فروش · هر نفر</th>
                </tr>
              </thead>
              <tbody>
                {row.prices.map((price) => {
                  const key = compositionSelectionKey(row.id, price.roomCode);
                  const identity = packageRoomIdentity(price.roomCode);
                  const isExtraBed =
                    identity?.adults === 3 && !identity.childAges.length;
                  let totalComposition =
                    !!identity?.adults &&
                    !!identity.childAges.length &&
                    !(identity.adults === 2 && identity.childAges.length === 1);
                  let purchaseAmount = price.hotelPurchase;
                  let comparablePurchase = true;
                  try {
                    purchaseAmount = compositionPersonAmount(
                      row.sourceRow,
                      price,
                      price.hotelPurchase,
                      price.currencyCode,
                      (double) => double.hotelPurchase,
                    );
                  } catch {
                    totalComposition = true;
                    comparablePurchase = false;
                  }
                  const sales = price.currencyAmounts.map((part) => {
                    const cell = {
                      hotelRateId: row.id,
                      roomCode: price.roomCode,
                      currencyCode: part.currencyCode,
                      amount: part.sale,
                    };
                    try {
                      const sale = compositionPersonSale(
                        row.sourceRow,
                        price,
                        cell,
                        overrides,
                      );
                      return { cell, sale, comparable: true };
                    } catch {
                      return {
                        cell,
                        sale: compositionStoredSale(cell, overrides),
                        comparable: false,
                      };
                    }
                  });
                  const matchingSale = sales.find(
                    ({ cell, comparable }) =>
                      comparable && cell.currencyCode === price.currencyCode,
                  );
                  return (
                    <tr key={key} className="border-t">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          aria-label={`انتخاب ${row.hotelName} ${price.roomTypeName} ${packageRoomTitle(price.roomCode)}`}
                          disabled={disabled}
                          checked={selectedRoomKeys.includes(key)}
                          onChange={(e) => {
                            if (
                              e.target.checked &&
                              combinationGroup(price) !== group
                            ) {
                              setGroup('');
                              setShare('');
                            }
                            onSelect(
                              e.target.checked
                                ? [...selectedRoomKeys, key]
                                : selectedRoomKeys.filter((k) => k !== key),
                            );
                          }}
                        />
                      </td>
                      <td>
                        {price.roomCode === 'doubleChild'
                          ? 'کودک با تخت'
                          : price.currencyAmounts[0]?.childFare
                            ? `${combinationGroup(price)} · ${packageRoomIdentity(
                                price.roomCode,
                              )
                                ?.childAges.map(
                                  (age) =>
                                    `${age.min} تا کمتر از ${age.maxExclusive}`,
                                )
                                .join('، ')}`
                            : packageRoomTitle(price.roomCode)}
                      </td>
                      <td>
                        {totalComposition && (
                          <small className="block">جمع این ترکیب</small>
                        )}
                        <div className="flex items-center">
                          <span className="shrink-0">
                            {formatSalesMoney(wholePrice(purchaseAmount))}{' '}
                            {currencySymbol(price.currencyCode)}
                          </span>
                          {comparablePurchase && matchingSale && (
                            <HotelPriceDifference
                              purchase={purchaseAmount}
                              sale={matchingSale.sale}
                              currency={price.currencyCode}
                            />
                          )}
                        </div>
                      </td>
                      <td className="p-2">
                        {totalComposition && (
                          <small className="block">جمع این ترکیب</small>
                        )}
                        {isExtraBed && (
                          <small className="block text-muted-foreground">
                            سهم یک نفر در تخت اضافه
                          </small>
                        )}
                        {sales.map(({ cell, sale }) => {
                          return (
                            <div key={cell.currencyCode}>
                              <label className="flex gap-2">
                                <MoneyInput
                                  className="w-40"
                                  aria-label={`قیمت فروش ${row.hotelName} ${price.roomTypeName} ${packageRoomTitle(price.roomCode)} ${cell.currencyCode}`}
                                  disabled={disabled}
                                  onFocus={() =>
                                    setEditingPrice(
                                      JSON.stringify([
                                        row.id,
                                        cell.roomCode,
                                        cell.currencyCode,
                                      ]),
                                    )
                                  }
                                  onBlur={() => setEditingPrice('')}
                                  value={
                                    editingPrice ===
                                    JSON.stringify([
                                      row.id,
                                      cell.roomCode,
                                      cell.currencyCode,
                                    ])
                                      ? sale
                                      : wholePrice(sale)
                                  }
                                  maxWholeDigits={20}
                                  onValueChange={(amount) => {
                                    try {
                                      update([{ ...cell, amount }]);
                                      setError('');
                                    } catch (cause) {
                                      try {
                                        changePackageSale(
                                          '0',
                                          cell.currencyCode,
                                          'SET',
                                          amount,
                                          'increase',
                                        );
                                      } catch {
                                        const other = overrides.filter(
                                          (item) =>
                                            item.hotelRateId !==
                                              cell.hotelRateId ||
                                            item.roomCode !== cell.roomCode ||
                                            item.currencyCode !==
                                              cell.currencyCode,
                                        );
                                        onChange([
                                          ...other,
                                          { ...cell, amount },
                                        ]);
                                      }
                                      setError(
                                        cause instanceof Error
                                          ? cause.message
                                          : 'قیمت فروش معتبر نیست.',
                                      );
                                    }
                                  }}
                                />
                                {currencySymbol(cell.currencyCode)}
                              </label>
                            </div>
                          );
                        })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
    </section>
  );
}
