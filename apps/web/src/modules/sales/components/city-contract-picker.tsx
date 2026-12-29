'use client';
import { useState } from 'react';
import { formatSalesMoney } from '@/components/ui/money-input';
import { wholePrice } from '@/modules/pricing-management/model/whole-price';
import {
  type CityMenu,
  type CitySelection,
  type PackagePublishedSaleV1,
} from '@nora/contracts';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { Button } from '@/components/ui/button';

export function savedCitySelection(
  item?: Pick<PackagePublishedSaleV1, 'publicationId' | 'roomCode'>,
): CitySelection | undefined {
  if (!item) return;
  try {
    const indexes = JSON.parse(item.roomCode)?.cityRooms;
    if (Array.isArray(indexes) && indexes.every(Number.isSafeInteger))
      return { publicationId: item.publicationId, indexes };
  } catch {
    return;
  }
}
export function CityContractPicker({
  menu,
  initial,
  busy,
  onChoose,
}: {
  menu: CityMenu;
  initial: CitySelection | undefined;
  busy: boolean;
  onChoose: (selection: CitySelection) => void;
}) {
  const [values, setValues] = useState(() =>
    menu.destinations.map((_, i) =>
      initial?.publicationId === menu.publicationId
        ? String(initial.indexes[i] ?? '')
        : '',
    ),
  );
  return (
    <fieldset
      disabled={busy}
      className="grid gap-3 rounded-xl border border-primary/25 bg-primary/5 p-3"
    >
      <legend className="px-1 text-sm font-bold">
        انتخاب جداگانهٔ هتل هر شهر
      </legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {menu.destinations.map((stay, i) => (
          <label key={i} className="grid min-w-0 gap-1 text-sm">
            <span>
              {stay.name} ·{' '}
              <bdi dir="ltr">
                {stay.checkIn} — {stay.checkOut}
              </bdi>
            </span>
            <NativeSearchSelect
              value={values[i] ?? ''}
              aria-label={'هتل و اتاق ' + stay.name}
              onChange={(event) => {
                const next = event.target.value;
                setValues((current) =>
                  current.map((v, j) => (j === i ? next : v)),
                );
              }}
            >
              <option value="">انتخاب هتل و نوع اتاق</option>
              {stay.options.map((option) => (
                <option key={option.index} value={String(option.index)}>
                  {[
                    option.hotelName,
                    option.roomTypeName,
                    option.board,
                    option.doubleSale &&
                      'دوتخته ' +
                        formatSalesMoney(wholePrice(option.doubleSale.amount)) +
                        ' ' +
                        option.doubleSale.currencyCode,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </option>
              ))}
            </NativeSearchSelect>
          </label>
        ))}
      </div>
      <Button
        className="justify-self-start"
        type="button"
        disabled={busy || values.some((v) => !v)}
        onClick={() =>
          onChoose({
            publicationId: menu.publicationId,
            indexes: values.map(Number),
          })
        }
      >
        {busy ? 'در حال بررسی نرخ…' : 'انتخاب ترکیب و محاسبه قیمت'}
      </Button>
    </fieldset>
  );
}
