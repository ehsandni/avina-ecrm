'use client';
import {
  CombinedPublishedPicker,
  combinedSaleMatchesState,
} from './combined-published-picker';
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import {
  matchingPublishedRooms,
  packageRoomIdentity,
  salesHotelRoomSummary,
  publishedSaleTotals,
  type PackagePublishedSaleV1,
} from '@nora/contracts';
import { salesApi } from '../api/client';
import {
  salesOutboundHotelCheckIn,
  type SalesFormState,
} from '../model/sales-form';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { currencySymbol } from '@/lib/currency-symbol';
import { PublishedRoomFares } from './published-room-fares';
import { PassengerAgeField } from './passenger-age-field';
import { withRoomDrivenGuests } from '../model/contract-guest-stays';

const tariffKey = (
  row: Pick<PackagePublishedSaleV1, 'publicationId' | 'roomCode'>,
) => JSON.stringify([row.publicationId, row.roomCode]);

export function PublishedPackageSale({
  state,
  onChange,
}: {
  state: SalesFormState;
  onChange: Dispatch<SetStateAction<SalesFormState>>;
}) {
  const [catalog, setCatalog] = useState<readonly PackagePublishedSaleV1[]>([]);
  const [loadedTourId, setLoadedTourId] = useState('');
  const [error, setError] = useState('');
  const [choices, setChoices] = useState<Record<number, string>>({});
  const tourId = state.tour?.id ?? '';
  useEffect(() => {
    let alive = true;
    if (!tourId) return;
    void salesApi
      .publishedPackageSales(tourId)
      .then((r) => {
        if (alive) {
          setCatalog(r.data);
          setLoadedTourId(tourId);
          setError('');
          onChange((current) =>
            current.tour?.id === tourId
              ? {
                  ...current,
                  packageSaleAvailable: r.data.length > 0,
                  serviceKinds:
                    r.data.length && !current.serviceKinds.includes('HOTEL')
                      ? [...current.serviceKinds, 'HOTEL']
                      : current.serviceKinds,
                  ...(r.data[0]
                    ? {
                        hotel: {
                          ...current.hotel,
                          ...(current.hotel.checkInManual === false
                            ? {
                                checkIn:
                                  salesOutboundHotelCheckIn(current) ||
                                  r.data[0].checkIn,
                              }
                            : {}),
                          ...(current.hotel.checkOutManual === false
                            ? { checkOut: r.data[0].checkOut }
                            : {}),
                        },
                      }
                    : {}),
                  publishedPackageHotelIds: r.data.length
                    ? [...new Set(r.data.map((p) => p.hotelId))]
                    : undefined,
                }
              : current,
          );
        }
      })
      .catch((e) => {
        if (alive) {
          setCatalog([]);
          setError(e instanceof Error ? e.message : 'قیمت فروش معتبر نیست.');
        }
      });
    return () => {
      alive = false;
    };
  }, [tourId, onChange]);
  const rooms = state.hotel.rooms ?? [];
  const singleHotelRates =
    loadedTourId === tourId
      ? catalog.filter(
          (rate) =>
            combinedSaleMatchesState(rate, state) &&
            rate.hotelId === state.hotel.hotelId &&
            rate.checkIn === state.hotel.checkIn &&
            rate.checkOut === state.hotel.checkOut &&
            packageRoomIdentity(rate.roomCode),
        )
      : [];
  const updateRoom = (
    index: number,
    patch: Partial<(typeof rooms)[number]>,
    picked?: PackagePublishedSaleV1,
  ) => {
    onChange((current) => {
      const currentRooms = current.hotel.rooms ?? [];
      const next = currentRooms.map((r, i) =>
        index === i ? { ...r, ...patch } : r,
      );
      return withRoomDrivenGuests({
        ...current,
        hotel: {
          ...current.hotel,
          ...salesHotelRoomSummary(next),
          roomTypeId: next[0]?.roomTypeId ?? '',
          rooms: next,
          ...(current.hotel.additionalStays
            ? {
                additionalStays: current.hotel.additionalStays.map(
                  (stay, stayIndex) => ({
                    ...stay,
                    rooms: next.map((room, roomIndex) => ({
                      ...room,
                      ...(roomIndex === index && picked?.stays?.[stayIndex + 1]
                        ? {
                            roomTypeId: picked.stays[stayIndex + 1]!.roomTypeId,
                            roomTypeNameSnapshot:
                              picked.stays[stayIndex + 1]!.roomTypeName,
                          }
                        : {
                            roomTypeId:
                              stay.rooms?.find(
                                (value) => value.ordinal === room.ordinal,
                              )?.roomTypeId ??
                              stay.rooms?.[0]?.roomTypeId ??
                              room.roomTypeId,
                            roomTypeNameSnapshot:
                              stay.rooms?.find(
                                (value) => value.ordinal === room.ordinal,
                              )?.roomTypeNameSnapshot ??
                              stay.rooms?.[0]?.roomTypeNameSnapshot ??
                              room.roomTypeNameSnapshot ??
                              '',
                          }),
                    })),
                  }),
                ),
              }
            : {}),
        },
      });
    });
  };
  const matches = rooms.map((room) =>
    room.childAges.some((a) => a === null)
      ? []
      : matchingPublishedRooms(
          loadedTourId === tourId
            ? catalog.filter((p) => combinedSaleMatchesState(p, state))
            : [],
          {
            ...room,
            childAges: room.childAges as number[],
            hotelId: state.hotel.hotelId,
            checkIn: state.hotel.checkIn,
            checkOut: state.hotel.checkOut,
          },
        ),
  );
  const selected = matches.map((rows, index) =>
    rows.length === 1
      ? rows[0]
      : rows.find(
          (r) =>
            tariffKey(r) ===
            (choices[index] ??
              (state.packageSaleQuote?.items[index] &&
                tariffKey(state.packageSaleQuote.items[index]))),
        ),
  );
  const complete = !!tourId && rooms.length > 0 && selected.every(Boolean);
  const snapshot = complete
    ? {
        tourDepartureId: tourId,
        selectionKey: JSON.stringify([
          tourId,
          state.hotel.hotelId,
          state.hotel.checkIn,
          state.hotel.checkOut,
          rooms.map((r) => [r.roomTypeId, r.adults, r.childAges]),
        ]),
        items: selected.map((r) => ({
          publicationId: r!.publicationId,
          roomCode: r!.roomCode,
          prices: [...r!.prices],
        })),
        prices: publishedSaleTotals(selected as PackagePublishedSaleV1[]),
      }
    : undefined;
  const signature = JSON.stringify(snapshot);
  const catalogReady = !tourId || loadedTourId === tourId;
  useEffect(() => {
    if (!catalogReady) return;
    onChange((current) => {
      if (JSON.stringify(current.packageSaleQuote) === signature)
        return current;
      if (!snapshot) return { ...current, packageSaleQuote: undefined };
      const next: SalesFormState = {
        ...current,
        packageSaleQuote: snapshot,
        packageSaleCommission: undefined,
        automaticComponentPricing: false,
        passengerTotalPricing: false,
        hotel: {
          ...current.hotel,
          rooms: (current.hotel.rooms ?? []).map((room, index) => {
            const suggested = snapshot.items[index]?.prices.find(
              (p) => p.currencyCode !== 'IRR',
            );
            return suggested ? { ...room, agreedPrice: suggested } : room;
          }),
        },
        contractPrices: snapshot.prices,
      };
      delete next.passengerHotelPrices;
      delete next.passengerFlightPrices;
      delete next.passengerPrices;
      delete next.passengerDeductions;
      return next;
    });
    // Snapshot contains every quote input; selection changes reset the manual discount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, onChange, catalogReady]);
  if (!tourId) return null;
  return (
    <section className="grid gap-2 rounded-xl border p-3">
      <h3 className="font-bold">قیمت منتشرشده پکیج</h3>
      <CombinedPublishedPicker
        catalog={loadedTourId === tourId ? catalog : []}
        state={state}
        onChange={onChange}
      />
      {error && <p role="alert">{error}</p>}
      {singleHotelRates.length > 0 &&
        rooms.map((room, index) => {
          const rate = singleHotelRates.find(
            (row) =>
              tariffKey(row) ===
              (choices[index] ??
                (selected[index] && tariffKey(selected[index]))),
          );
          const identity = rate && packageRoomIdentity(rate.roomCode);
          return (
            <div
              key={room.ordinal}
              className="grid gap-3 rounded-lg border p-3"
            >
              <PublishedRoomFares
                rates={singleHotelRates}
                current={rate ?? selected[index]}
                onPick={(picked) => {
                  const composition = packageRoomIdentity(picked.roomCode);
                  if (!composition) return;
                  const previousAges = [...room.childAges];
                  setChoices((current) => ({
                    ...current,
                    [index]: tariffKey(picked),
                  }));
                  updateRoom(
                    index,
                    {
                      roomTypeId: composition.roomTypeId,
                      roomTypeNameSnapshot: picked.roomTypeName,
                      roomCategory: undefined,
                      adults: composition.adults,
                      childAges: composition.childAges.map((band) => {
                        const index = previousAges.findIndex(
                          (age) =>
                            age != null &&
                            age >= band.min &&
                            age < band.maxExclusive &&
                            age < 2 === band.maxExclusive <= 2,
                        );
                        if (index >= 0)
                          return previousAges.splice(index, 1)[0]!;
                        // Use the tariff band for quoting until passenger details are entered.
                        return band.maxExclusive <= 2 ? band.min : null;
                      }),
                    },
                    picked,
                  );
                }}
              />
              {identity?.childAges.map((band, childIndex) =>
                band.maxExclusive <= 2 ? null : (
                  <PassengerAgeField
                    key={childIndex}
                    label={`سن کودک ${childIndex + 1}`}
                    allowedAges={Array.from(
                      { length: band.maxExclusive - band.min },
                      (_, i) => band.min + i,
                    )}
                    value={room.childAges[childIndex] ?? null}
                    onChange={(age) =>
                      updateRoom(index, {
                        childAges: room.childAges.map((old, i) =>
                          i === childIndex ? age : old,
                        ),
                      })
                    }
                  />
                ),
              )}
            </div>
          );
        })}
      {!singleHotelRates.length &&
        matches.map((rows, index) =>
          rows.length > 1 ? (
            <NativeSearchSelect
              key={index}
              aria-label={`قیمت پکیج اتاق ${index + 1}`}
              value={choices[index] ?? ''}
              onChange={(e) =>
                setChoices({ ...choices, [index]: e.target.value })
              }
            >
              <option value="">انتخاب تعرفه پکیج</option>
              {rows.map((row) => (
                <option
                  key={JSON.stringify([row.publicationId, row.roomCode])}
                  value={JSON.stringify([row.publicationId, row.roomCode])}
                >
                  {row.roomTypeName} ·{' '}
                  {row.prices
                    .map((p) => p.amount + ' ' + currencySymbol(p.currencyCode))
                    .join(' + ')}
                </option>
              ))}
            </NativeSearchSelect>
          ) : null,
        )}
      {snapshot ? (
        snapshot.prices.map((p) => (
          <p key={p.currencyCode}>
            {p.amount} {currencySymbol(p.currencyCode)}
          </p>
        ))
      ) : (
        <p>برای ترکیب انتخاب‌شده قیمت منتشرشده موجود نیست.</p>
      )}
    </section>
  );
}
