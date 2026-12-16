'use client';
import {
  packageRoomIdentity,
  packageRoomTitle,
  salesHotelRoomSummary,
  type PackagePublishedSaleV1,
} from '@nora/contracts';
import { useState, type Dispatch, type SetStateAction } from 'react';
import type { SalesFormState } from '../model/sales-form';
import { Input } from '@/components/ui/form-controls';
import { normalizeOptionSearch } from '@/components/ui/search-combobox';
import { formatSalesMoney } from '@/components/ui/money-input';
import { currencySymbol } from '@/lib/currency-symbol';
import { Check } from 'lucide-react';
import { withRoomDrivenGuests } from '../model/contract-guest-stays';

export function usesPublishedCombinedHotels(state: SalesFormState) {
  return (
    !state.legacyContract && state.tour?.package?.details?.isCombined === true
  );
}

export function combinedHotelSaleOptions(
  catalog: readonly PackagePublishedSaleV1[],
) {
  const groups = new Map<string, PackagePublishedSaleV1[]>();
  for (const price of catalog) {
    if (
      !price.stays ||
      price.stays.length < 2 ||
      !packageRoomIdentity(price.roomCode)
    )
      continue;
    const key = JSON.stringify(
      price.stays.map((stay) => [
        stay.hotelId,
        stay.roomTypeId,
        stay.checkIn,
        stay.checkOut,
      ]),
    );
    const group = groups.get(key);
    if (group) group.push(price);
    else groups.set(key, [price]);
  }
  return groups;
}

export function defaultCombinedSale(rates: readonly PackagePublishedSaleV1[]) {
  const standard = (adults: number) =>
    rates.find((price) => {
      const room = packageRoomIdentity(price.roomCode);
      return room?.adults === adults && !room.childAges.length;
    });
  return standard(1) ?? standard(2) ?? rates[0];
}

export function combinedSaleMatchesState(
  price: PackagePublishedSaleV1,
  state: SalesFormState,
  roomIndex = 0,
) {
  if (!price.stays) return !state.hotel.additionalStays?.length;
  const stays = [
    {
      hotelId: state.hotel.hotelId,
      checkInDate: state.hotel.checkIn,
      checkOutDate: state.hotel.checkOut,
      rooms: state.hotel.rooms,
    },
    ...(state.hotel.additionalStays ?? []),
  ];
  return (
    stays.length === price.stays.length &&
    price.stays.every(
      (s, i) =>
        s.hotelId === stays[i]?.hotelId &&
        s.checkIn === stays[i]?.checkInDate &&
        s.checkOut === stays[i]?.checkOutDate &&
        s.roomTypeId === stays[i]?.rooms?.[roomIndex]?.roomTypeId,
    )
  );
}
export function CombinedPublishedPicker({
  catalog,
  state,
  onChange,
  onSelect,
}: {
  catalog: readonly PackagePublishedSaleV1[];
  state: SalesFormState;
  onChange: Dispatch<SetStateAction<SalesFormState>>;
  onSelect?: () => void;
}) {
  const [hotelSearch, setHotelSearch] = useState('');
  const groups = combinedHotelSaleOptions(catalog);
  if (!groups.size) return null;

  const search = normalizeOptionSearch(hotelSearch);
  const choices = [...groups].flatMap(([key, rates]) => {
    const price = defaultCombinedSale(rates)!;
    const matches = price.stays!.some((stay) =>
      normalizeOptionSearch(stay.hotelName).includes(search),
    );
    return matches ? [{ key, price }] : [];
  });
  return (
    <div className="grid gap-3">
      <strong>انتخاب هتل‌های تور ترکیبی</strong>
      <label className="grid gap-1 text-sm">
        جست‌وجوی هتل
        <Input
          type="search"
          value={hotelSearch}
          onChange={(event) => setHotelSearch(event.target.value)}
        />
      </label>
      {!choices.length && (
        <p role="status" className="text-sm text-muted-foreground">
          بستهٔ ترکیبی پیدا نشد.
        </p>
      )}
      <div
        role="group"
        aria-label="پکیج هتل‌های تور ترکیبی"
        className="grid max-h-80 gap-3 overflow-y-auto p-1 sm:grid-cols-2"
      >
        {choices.map(({ key, price }) => {
          const selected = combinedSaleMatchesState(price, state);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                if (selected) return;
                onSelect?.();
                onChange((current) =>
                  applyCombinedPublishedSale(current, price),
                );
              }}
              className={`grid h-full gap-3 rounded-xl border p-3 text-start outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${selected ? 'border-primary bg-primary/10' : 'bg-surface hover:border-primary/50 hover:bg-secondary/30'}`}
            >
              <span className="grid gap-2">
                {price.stays!.map((stay, index) => (
                  <span key={index} className="flex items-start gap-2">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                      {index + 1}
                    </span>
                    <span className="grid min-w-0 gap-0.5">
                      <strong className="break-words text-sm">
                        <bdi>{stay.hotelName}</bdi>
                      </strong>
                      <bdi className="text-xs text-muted-foreground">
                        {stay.roomTypeName.split(' · ')[0]}
                      </bdi>
                      <bdi className="text-xs text-muted-foreground">
                        {stay.checkIn} — {stay.checkOut}
                      </bdi>
                    </span>
                    {selected && index === 0 && (
                      <Check
                        aria-hidden
                        className="ms-auto size-4 shrink-0 text-primary"
                      />
                    )}
                  </span>
                ))}
              </span>
              <span className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm">
                <span>{packageRoomTitle(price.roomCode)}</span>
                <bdi className="font-bold text-primary">
                  {price.prices
                    .map(
                      (part) =>
                        `${formatSalesMoney(part.amount)} ${currencySymbol(part.currencyCode)}`,
                    )
                    .join(' + ')}
                </bdi>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
export function applyCombinedPublishedSale(
  current: SalesFormState,
  price: PackagePublishedSaleV1,
  count?: number,
): SalesFormState {
  const identity = packageRoomIdentity(price.roomCode),
    first = price.stays?.[0];
  if (!identity || !first || !price.stays) return current;
  const source = current.hotel.rooms ?? [];
  const sameCombination = combinedSaleMatchesState(price, current);
  const rooms = Array.from(
    { length: count ?? Math.max(1, source.length) },
    (_, index) =>
      (sameCombination ? source[index] : undefined) ?? {
        ordinal: index + 1,
        roomTypeId: first.roomTypeId,
        roomTypeNameSnapshot: first.roomTypeName,
        adults: identity.adults,
        childAges: identity.childAges.map((band) =>
          band.maxExclusive <= 2 ? band.min : null,
        ),
      },
  );
  return withRoomDrivenGuests({
    ...current,
    packageSaleQuote: undefined,
    ...(sameCombination ? {} : { hotelChildAssignments: {} }),
    hotel: {
      ...current.hotel,
      hotelId: first.hotelId,
      name: first.hotelName,
      cityId: first.cityId,
      roomTypeId: first.roomTypeId,
      checkIn: first.checkIn,
      checkOut: first.checkOut,
      checkInManual: true,
      checkOutManual: true,
      multiHotel: true,
      ...salesHotelRoomSummary(rooms),
      rooms,
      ...(sameCombination ? {} : { journeys: [] }),
      additionalStays: price.stays.slice(1).map((s) => ({
        hotelId: s.hotelId,
        hotelNameSnapshot: s.hotelName,
        cityId: s.cityId,
        checkInDate: s.checkIn,
        checkOutDate: s.checkOut,
        rooms: rooms.map((r) => ({
          ...r,
          roomTypeId: s.roomTypeId,
          roomTypeNameSnapshot: s.roomTypeName,
        })),
      })),
    },
  });
}
