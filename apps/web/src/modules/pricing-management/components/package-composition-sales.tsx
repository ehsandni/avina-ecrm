'use client';
import { ChildRateFormula } from './child-rate-formula';
import { useState } from 'react';
import {
  childTariffBaseBoard,
  changePackageSale,
  packageRoomTitle,
  packageRoomIdentity,
  type PackageRoomSaleOverrideV1,
} from '@nora/contracts';
import type { PackageSaleRow } from './package-room-sales';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { formatSalesMoney, MoneyInput } from '@/components/ui/money-input';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { currencySymbol } from '@/lib/currency-symbol';

function combinationGroup(price: PackageSaleRow['prices'][number]) {
  const identity = packageRoomIdentity(price.roomCode);
  const fare = price.currencyAmounts[0]?.childFare;
  if (!identity || !fare) return packageRoomTitle(price.roomCode);
  const child = fare === 'WITH_BED' ? 'کودک با تخت' : 'کودک بدون تخت';
  return identity.adults ? `${identity.adults} بزرگسال + ${child}` : child;
}

export const compositionSelectionKey = (
  hotelRateId: string,
  roomCode: string,
) => JSON.stringify([hotelRateId, roomCode]);
export function PackageCompositionSales({
  rows,
  overrides,
  onChange,
  selectedRoomKeys,
  onSelect,
  disabled = false,
}: {
  rows: readonly PackageSaleRow[];
  overrides: readonly PackageRoomSaleOverrideV1[];
  onChange: (value: PackageRoomSaleOverrideV1[]) => void;
  selectedRoomKeys: readonly string[];
  onSelect: (keys: string[]) => void;
  disabled?: boolean;
}) {
  const [kind, setKind] = useState<'PERCENT' | 'AMOUNT' | 'SET'>('PERCENT');
  const [direction, setDirection] = useState<'increase' | 'decrease'>(
    'increase',
  );
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const cells = rows.flatMap((row) =>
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
  for (const row of rows) {
    for (const price of row.prices) {
      const group = combinationGroup(price);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group)!.push(compositionSelectionKey(row.id, price.roomCode));
    }
  }
  const current = (cell: PackageRoomSaleOverrideV1) =>
    overrides.find(
      (v) =>
        v.hotelRateId === cell.hotelRateId &&
        v.roomCode === cell.roomCode &&
        v.currencyCode === cell.currencyCode,
    )?.amount ?? cell.amount;
  const update = (changes: PackageRoomSaleOverrideV1[]) => {
    const key = (c: PackageRoomSaleOverrideV1) =>
      JSON.stringify([c.hotelRateId, c.roomCode, c.currencyCode]);
    const map = new Map(overrides.map((c) => [key(c), c]));
    changes.forEach((c) => map.set(key(c), c));
    onChange([...map.values()]);
  };
  return (
    <section aria-label="قیمت فروش ترکیب‌های پکیج" className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border p-3">
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() =>
            onSelect(
              rows.flatMap((r) =>
                r.prices.map((p) => compositionSelectionKey(r.id, p.roomCode)),
              ),
            )
          }
        >
          انتخاب همه
        </Button>
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() => onSelect([])}
        >
          لغو انتخاب‌ها
        </Button>
        <NativeSearchSelect
          aria-label="انتخاب بر اساس ترکیب"
          value=""
          disabled={disabled}
          onChange={(event) => {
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
        <NativeSearchSelect
          aria-label="نوع تغییر قیمت فروش"
          value={kind}
          disabled={disabled}
          onChange={(e) => setKind(e.target.value as typeof kind)}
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
            onChange={(e) => setValue(e.target.value)}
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
          disabled={disabled || !selectedRoomKeys.length}
          onClick={() => {
            try {
              const changed = cells
                .filter((c) =>
                  selectedRoomKeys.includes(
                    compositionSelectionKey(c.hotelRateId, c.roomCode),
                  ),
                )
                .map((c) => ({
                  ...c,
                  amount: changePackageSale(
                    current(c),
                    c.currencyCode,
                    kind,
                    value,
                    direction,
                  ),
                }));
              update(changed);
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
      {error && <p role="alert">{error}</p>}
      {rows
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
            roomKey,
            prices,
          }));
        })
        .map((row) => (
          <div
            key={row.id + row.roomKey}
            className="overflow-x-auto rounded-xl border"
          >
            <h3 className="bg-muted p-3 font-bold">
              {row.hotelName} · {row.brokerName} · {row.prices[0]?.roomTypeName}{' '}
              · {row.prices[0]?.board}
            </h3>
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th>انتخاب</th>
                  <th>ترکیب اتاق</th>
                  <th>قیمت خرید هتل</th>
                  <th>قیمت فروش</th>
                </tr>
              </thead>
              <tbody>
                {row.prices.map((price) => {
                  const key = compositionSelectionKey(row.id, price.roomCode);
                  const identity = packageRoomIdentity(price.roomCode);
                  const isExtraBed =
                    identity?.adults === 3 && !identity.childAges.length;
                  return (
                    <tr key={key} className="border-t">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          aria-label={`انتخاب ${row.hotelName} ${price.roomTypeName} ${packageRoomTitle(price.roomCode)}`}
                          disabled={disabled}
                          checked={selectedRoomKeys.includes(key)}
                          onChange={(e) =>
                            onSelect(
                              e.target.checked
                                ? [...selectedRoomKeys, key]
                                : selectedRoomKeys.filter((k) => k !== key),
                            )
                          }
                        />
                      </td>
                      <td>
                        {price.currencyAmounts[0]?.childFare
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
                        {formatSalesMoney(price.hotelPurchase)}{' '}
                        {currencySymbol(price.currencyCode)}
                      </td>
                      <td className="p-2">
                        {isExtraBed && (
                          <small className="block text-muted-foreground">
                            جمع قیمت دوتخته و تخت اضافه
                          </small>
                        )}
                        {price.currencyAmounts.map((p) => {
                          const cell = {
                            hotelRateId: row.id,
                            roomCode: price.roomCode,
                            currencyCode: p.currencyCode,
                            amount: p.sale,
                          };
                          return (
                            <div key={p.currencyCode}>
                              <label className="flex gap-2">
                                <MoneyInput
                                  className="w-40"
                                  aria-label={`قیمت فروش ${row.hotelName} ${price.roomTypeName} ${packageRoomTitle(price.roomCode)} ${p.currencyCode}`}
                                  disabled={disabled}
                                  value={current(cell)}
                                  maxWholeDigits={20}
                                  onValueChange={(amount) =>
                                    update([{ ...cell, amount }])
                                  }
                                />
                                {currencySymbol(p.currencyCode)}
                              </label>
                              {(identity?.adults === 0 ||
                                identity?.adults === 2) &&
                                !!p.childFare &&
                                identity.childAges.length === 1 && (
                                  <ChildRateFormula
                                    includesDouble={identity.adults === 2}
                                    current={current(cell)}
                                    currency={p.currencyCode}
                                    disabled={disabled}
                                    double={(() => {
                                      const matches =
                                        rows
                                          .find((item) => item.id === row.id)
                                          ?.prices.filter((candidate) => {
                                            const room = packageRoomIdentity(
                                              candidate.roomCode,
                                            );
                                            return (
                                              room?.adults === 2 &&
                                              !room.childAges.length &&
                                              room.roomTypeId ===
                                                identity.roomTypeId &&
                                              room.board ===
                                                childTariffBaseBoard(
                                                  identity.board,
                                                )
                                            );
                                          }) ?? [];
                                      if (matches.length !== 1)
                                        return undefined;
                                      const part =
                                        matches[0]!.currencyAmounts.find(
                                          (part) =>
                                            part.currencyCode ===
                                            p.currencyCode,
                                        );
                                      return part
                                        ? current({
                                            hotelRateId: row.id,
                                            roomCode: matches[0]!.roomCode,
                                            currencyCode: part.currencyCode,
                                            amount: part.sale,
                                          })
                                        : undefined;
                                    })()}
                                    onApply={(amount) =>
                                      update([{ ...cell, amount }])
                                    }
                                  />
                                )}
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
