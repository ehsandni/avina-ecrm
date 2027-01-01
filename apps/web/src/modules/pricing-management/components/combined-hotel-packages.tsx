'use client';
import { tourHotelCheckIn } from '@nora/contracts';
import { useMemo, useState } from 'react';
import {
  combinedHotelOptions,
  quoteCombinedHotels,
  tourStayPeriods,
  packageRoomTitle,
  type CombinedHotelPackageV1,
  type CombinedHotelQuoteV1,
  type PackageTourCostGridV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { browserRandomUuid } from '@/lib/browser-random-uuid';
import { groupCombinedHotelFares } from './combined-hotel-copy-model';

export function CombinedHotelPackages({
  grid,
  value,
  onChange,
  disabled = false,
}: {
  grid: PackageTourCostGridV1;
  value: readonly CombinedHotelPackageV1[];
  onChange: (v: CombinedHotelPackageV1[]) => void;
  disabled?: boolean;
}) {
  const [activeGroup, setActiveGroup] = useState<string>();
  const destinations = useMemo(
    () =>
      tourStayPeriods(
        grid.tour.package,
        tourHotelCheckIn(grid.tour),
        grid.tour.endsOn,
      ).map((stay, index) => ({
        stay,
        name: grid.destinationStays?.[index]?.name ?? `مقصد ${index + 1}`,
        options: combinedHotelOptions(grid, index),
      })),
    [grid],
  );
  const groups = groupCombinedHotelFares(value);

  return (
    <section className="grid gap-4" aria-label="ترکیب‌های هتل تور">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          برای هر ترکیب، هتل هر مقصد را یک‌بار انتخاب کنید و تعرفه‌های اتاق و
          فروش را زیر همان ترکیب بسازید.
        </p>
        <Button
          type="button"
          disabled={disabled || value.length >= 50}
          onClick={() => {
            const id = browserRandomUuid();
            setActiveGroup(id);
            onChange([
              ...value,
              {
                id,
                hotelGroupId: id,
                rooms: destinations.map(() => ({ rateId: '', roomCode: '' })),
              },
            ]);
          }}
        >
          افزودن ترکیب هتل
        </Button>
      </div>
      {groups.map(({ id, fares }, index) => {
        const first = fares[0]!;
        const selections = destinations.map(({ options }, i) =>
          options.find(({ row }) => row.id === first.rooms[i]?.rateId),
        );
        const title = selections
          .map((option, i) => option?.row.hotelName ?? destinations[i]!.name)
          .join(' + ');
        const complete = selections.every(Boolean);
        const expanded = (activeGroup ?? groups[0]?.id) === id;
        const fareIds = new Set(fares.map((fare) => fare.id));
        const updateFare = (
          fareId: string,
          patch: Partial<CombinedHotelPackageV1>,
        ) =>
          onChange(
            value.map((fare) =>
              fare.id === fareId ? { ...fare, ...patch } : fare,
            ),
          );

        return (
          <section
            key={id}
            className="grid gap-3 rounded-xl border bg-surface p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-bold">
                {selections.some(Boolean) ? (
                  <bdi>{title}</bdi>
                ) : (
                  `ترکیب ${index + 1} · انتخاب هتل‌ها`
                )}
              </h3>
              <Button
                type="button"
                variant="outline"
                aria-expanded={expanded}
                onClick={() => setActiveGroup(expanded ? '' : id)}
              >
                {expanded ? 'بستن جزئیات' : 'هتل‌ها و تعرفه‌ها'} ·{' '}
                {fares.length}
              </Button>
            </div>
            {expanded && (
              <fieldset disabled={disabled} className="grid min-w-0 gap-4">
                <div className="grid gap-3 lg:grid-cols-3">
                  {destinations.map(({ stay, name, options }, i) => (
                    <label
                      key={i}
                      className="grid content-start gap-2 rounded-xl border p-3"
                    >
                      <strong>
                        {name} · {stay.nights} شب
                      </strong>
                      <bdi className="text-xs text-muted-foreground">
                        {stay.checkIn} — {stay.checkOut}
                      </bdi>
                      <NativeSearchSelect
                        aria-label={`هتل ${name} ترکیب ${index + 1}`}
                        value={first.rooms[i]?.rateId ?? ''}
                        onChange={(event) => {
                          const rateId = event.target.value;
                          if (rateId === first.rooms[i]?.rateId) return;
                          onChange(
                            value.map((fare) =>
                              fareIds.has(fare.id)
                                ? {
                                    ...fare,
                                    hotelGroupId: id,
                                    rooms: destinations.map((_, j) =>
                                      j === i
                                        ? { rateId, roomCode: '' }
                                        : (fare.rooms[j] ?? {
                                            rateId: '',
                                            roomCode: '',
                                          }),
                                    ),
                                    sales: undefined,
                                  }
                                : fare,
                            ),
                          );
                        }}
                      >
                        <option value="">انتخاب هتل و منبع نرخ</option>
                        {options.map(({ row, prices }) => (
                          <option
                            key={row.id}
                            value={row.id}
                            disabled={!prices.length}
                          >
                            {row.hotelName} · {row.brokerName}
                          </option>
                        ))}
                      </NativeSearchSelect>
                      {!options.some(({ prices }) => prices.length) && (
                        <span className="text-sm text-amber-800">
                          برای این مقصد و مدت اقامت نرخ قابل انتخاب وجود ندارد.
                        </span>
                      )}
                    </label>
                  ))}
                </div>
                {complete && (
                  <div className="overflow-x-auto rounded-xl border">
                    <table className="w-full min-w-[46rem] text-sm">
                      <thead className="bg-muted/80 text-start">
                        <tr>
                          <th scope="col" className="p-3 text-start">
                            ترکیب نفرات
                          </th>
                          {destinations.map(({ name }, i) => (
                            <th scope="col" key={i} className="p-3 text-start">
                              تعرفهٔ اتاق {name}
                            </th>
                          ))}
                          <th scope="col" className="p-3 text-start">
                            خرید و فروش کل اتاق‌ها
                          </th>
                          <th scope="col" className="p-3">
                            <span className="sr-only">عملیات</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {fares.map((fare, fareIndex) => (
                          <CombinedFareRow
                            key={fare.id}
                            grid={grid}
                            fare={fare}
                            names={destinations.map(({ name }) => name)}
                            options={selections}
                            rowNumber={fareIndex + 1}
                            onChange={(patch) => updateFare(fare.id, patch)}
                            onRemove={
                              fares.length > 1
                                ? () =>
                                    onChange(
                                      value.filter(
                                        (item) => item.id !== fare.id,
                                      ),
                                    )
                                : undefined
                            }
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={disabled || !complete || value.length >= 50}
                    onClick={() =>
                      onChange([
                        ...value.map((fare) =>
                          fareIds.has(fare.id)
                            ? { ...fare, hotelGroupId: id }
                            : fare,
                        ),
                        {
                          id: browserRandomUuid(),
                          hotelGroupId: id,
                          rooms: first.rooms.map(({ rateId }) => ({
                            rateId,
                            roomCode: '',
                          })),
                        },
                      ])
                    }
                  >
                    افزودن تعرفه به همین ترکیب
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setActiveGroup(undefined);
                      onChange(value.filter((item) => !fareIds.has(item.id)));
                    }}
                  >
                    حذف ترکیب هتل
                  </Button>
                </div>
              </fieldset>
            )}
          </section>
        );
      })}
    </section>
  );
}

function CombinedFareRow({
  grid,
  fare,
  names,
  options,
  rowNumber,
  onChange,
  onRemove,
}: {
  grid: PackageTourCostGridV1;
  fare: CombinedHotelPackageV1;
  names: readonly string[];
  options: readonly (
    ReturnType<typeof combinedHotelOptions>[number] | undefined
  )[];
  rowNumber: number;
  onChange: (patch: Partial<CombinedHotelPackageV1>) => void;
  onRemove?: (() => void) | undefined;
}) {
  let quote: CombinedHotelQuoteV1 | undefined;
  let error;
  if (fare.rooms.every((room) => room.roomCode)) {
    try {
      quote = quoteCombinedHotels(grid, [{ ...fare, sales: undefined }])[0];
    } catch (e) {
      error = e instanceof Error ? e.message : 'ترکیب را بررسی کنید.';
    }
  }
  const purchase = quote?.purchase ?? [];
  const firstRoom = fare.rooms.find((room) => room.roomCode)?.roomCode;
  return (
    <tr className="border-t align-top">
      <th scope="row" className="p-3 text-start">
        {firstRoom ? packageRoomTitle(firstRoom) : 'انتخاب تعرفه'}
      </th>
      {options.map((option, i) => (
        <td key={i} className="min-w-44 p-3">
          <NativeSearchSelect
            aria-label={`تعرفهٔ اتاق ${names[i]}، ردیف ${rowNumber}`}
            value={fare.rooms[i]?.roomCode ?? ''}
            onChange={(event) =>
              onChange({
                rooms: fare.rooms.map((room, j) =>
                  j === i ? { ...room, roomCode: event.target.value } : room,
                ),
                sales: undefined,
              })
            }
          >
            <option value="">انتخاب اتاق و ترکیب نفرات</option>
            {option?.prices.map((price) => (
              <option key={price.roomCode} value={price.roomCode}>
                {price.roomTypeName} · {packageRoomTitle(price.roomCode)}
                {price.board ? ` · ${price.board}` : ''}
              </option>
            ))}
          </NativeSearchSelect>
        </td>
      ))}
      <td className="min-w-44 p-3">
        {error && <p className="text-amber-800">{error}</p>}
        {purchase.map(({ currencyCode, amount }) => (
          <label key={currencyCode} className="mb-2 grid gap-1">
            <span>
              خرید {amount} {currencyCode}
            </span>
            <span className="flex items-center gap-2">
              فروش مشترک
              <Input
                aria-label={`فروش ردیف ${rowNumber} ${currencyCode}`}
                inputMode="decimal"
                value={
                  fare.sales?.find((sale) => sale.currencyCode === currencyCode)
                    ?.amount ?? amount
                }
                onChange={(event) =>
                  onChange({
                    sales: purchase.map((price) => ({
                      currencyCode: price.currencyCode,
                      amount:
                        price.currencyCode === currencyCode
                          ? event.target.value
                          : (fare.sales?.find(
                              (sale) =>
                                sale.currencyCode === price.currencyCode,
                            )?.amount ?? price.amount),
                    })),
                  })
                }
              />
            </span>
          </label>
        ))}
      </td>
      <td className="p-3">
        {onRemove && (
          <Button type="button" variant="outline" onClick={onRemove}>
            حذف تعرفه
          </Button>
        )}
      </td>
    </tr>
  );
}
