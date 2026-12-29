'use client';
import {
  CombinedPublishedPicker,
  applyCombinedPublishedSale,
  combinedSaleMatchesState,
  defaultCombinedSale,
  usesPublishedCombinedHotels,
} from './combined-published-picker';
import { CityContractPicker, savedCitySelection } from './city-contract-picker';
import type { CityMenu, CitySelection } from '@nora/contracts';
import {
  useEffect,
  useState,
  useRef,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  matchingPublishedRooms,
  packageRoomIdentity,
  salesHotelRoomSummary,
  publishedSaleTotals,
  type PackagePublishedSaleV1,
} from '@nora/contracts';
import type { PublishedPackageCatalog } from '../model/contract-review';
import { salesApi } from '../api/client';
import {
  salesOutboundHotelCheckIn,
  type SalesFormState,
} from '../model/sales-form';
import { Input } from '@/components/ui/form-controls';
import { wholePrice } from '@/modules/pricing-management/model/whole-price';
import { formatSalesMoney } from '@/components/ui/money-input';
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
  onCatalog,
}: {
  state: SalesFormState;
  onChange: Dispatch<SetStateAction<SalesFormState>>;
  onCatalog?: (catalog: PublishedPackageCatalog) => void;
}) {
  const [catalog, setCatalog] = useState<readonly PackagePublishedSaleV1[]>([]);
  const [loadedTourId, setLoadedTourId] = useState('');
  const [error, setError] = useState('');
  const [choices, setChoices] = useState<Record<number, string>>({});
  const tourId = state.tour?.id ?? '';
  const combinedTour = usesPublishedCombinedHotels(state);
  const [menus, setMenus] = useState<CityMenu[]>([]);
  const [initial] = useState(() => ({
    tourId,
    selection: savedCitySelection(state.packageSaleQuote?.items[0]),
  }));
  const [checking, setChecking] = useState(false);
  const requestId = useRef(0);
  async function chooseCityRooms(selection: CitySelection) {
    const id = ++requestId.current;
    setChecking(true);
    setError('');
    try {
      const answer = await salesApi.publishedPackageSales(tourId, selection);
      if (id !== requestId.current) return;
      const matching = answer.data.filter(
        (rate) =>
          rate.publicationId === selection.publicationId &&
          JSON.stringify(savedCitySelection(rate)?.indexes) ===
            JSON.stringify(selection.indexes),
      );
      const picked =
        matching.find((rate) => {
          const room = packageRoomIdentity(rate.roomCode);
          return room?.adults === 2 && !room.childAges.length;
        }) ?? defaultCombinedSale(matching);
      if (!picked)
        throw Error(
          'این اتاق‌ها تعرفهٔ مشترک ندارند یا نسخهٔ قیمت تغییر کرده است. ترکیب قبلی تغییر نکرد.',
        );
      // Keep another supplier's identical hotel/room from taking over the chosen price.
      const stayKey = (rate: PackagePublishedSaleV1) =>
        JSON.stringify(
          rate.stays?.map((stay) => [stay.hotelId, stay.roomTypeId]),
        );
      const chosenStay = stayKey(picked);
      const next = [
        ...matching,
        ...answer.data.filter((r) => stayKey(r) !== chosenStay),
      ];
      setCatalog(next);
      setChoices({});
      onCatalog?.({ tourDepartureId: tourId, rates: next });
      onChange((current) =>
        current.tour?.id === tourId
          ? applyCombinedPublishedSale(
              {
                ...current,
                publishedPackageHotelIds: [
                  ...new Set(next.map((p) => p.hotelId)),
                ],
              },
              picked,
            )
          : current,
      );
    } catch (cause) {
      if (id === requestId.current)
        setError(
          cause instanceof Error ? cause.message : 'محاسبه قیمت ناموفق بود.',
        );
    } finally {
      if (id === requestId.current) setChecking(false);
    }
  }

  useEffect(() => {
    let alive = true;
    const cancelLookup = () => {
      requestId.current += 1;
    };
    if (!tourId) return;
    const request =
      initial.tourId === tourId && initial.selection
        ? salesApi.publishedPackageSales(tourId, initial.selection)
        : salesApi.publishedPackageSales(tourId);
    void request
      .then((r) => {
        if (alive) {
          setMenus(r.cityMenus ?? []);
          setChecking(false);
          setCatalog(r.data);
          onCatalog?.({ tourDepartureId: tourId, rates: r.data });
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
      cancelLookup();
    };
  }, [tourId, onChange, onCatalog, initial]);
  // Published stays may cover the first booked night before an overnight flight arrives.
  // Retain manual dates and never invent a different stay or a price from a different hotel.
  useEffect(() => {
    if (
      loadedTourId !== tourId ||
      !tourId ||
      combinedTour ||
      !state.hotel.hotelId
    )
      return;
    onChange((current) => {
      if (
        current.tour?.id !== tourId ||
        current.hotel.hotelId !== state.hotel.hotelId
      )
        return current;
      const hotel = current.hotel;
      const arrival = salesOutboundHotelCheckIn(current);
      const stays = new Map<string, { checkIn: string; checkOut: string }>();
      for (const rate of catalog) {
        if (
          rate.hotelId !== hotel.hotelId ||
          rate.stays?.length ||
          (hotel.checkInManual !== false && rate.checkIn !== hotel.checkIn) ||
          (hotel.checkOutManual !== false &&
            rate.checkOut !== hotel.checkOut) ||
          (arrival && (rate.checkIn > arrival || rate.checkOut < arrival))
        )
          continue;
        stays.set(rate.checkIn + '/' + rate.checkOut, {
          checkIn: rate.checkIn,
          checkOut: rate.checkOut,
        });
      }
      const stay =
        stays.get(hotel.checkIn + '/' + hotel.checkOut) ??
        (stays.size === 1 ? [...stays.values()][0] : undefined);
      if (!stay) return current;
      const publishedPackageStay = {
        tourDepartureId: tourId,
        hotelId: hotel.hotelId,
        ...stay,
      };
      if (
        JSON.stringify(current.publishedPackageStay) ===
          JSON.stringify(publishedPackageStay) &&
        hotel.checkIn === stay.checkIn &&
        hotel.checkOut === stay.checkOut
      )
        return current;
      return { ...current, publishedPackageStay, hotel: { ...hotel, ...stay } };
    });
  }, [
    catalog,
    loadedTourId,
    tourId,
    combinedTour,
    state.hotel.hotelId,
    state.hotel.checkIn,
    state.hotel.checkOut,
    state.hotel.checkInManual,
    state.hotel.checkOutManual,
    onChange,
  ]);
  const rooms = state.hotel.rooms ?? [];
  const availableRates =
    loadedTourId === tourId
      ? catalog.filter((rate) => !combinedTour || (rate.stays?.length ?? 0) > 1)
      : [];
  const ratesForRoom = (index: number) =>
    availableRates.filter(
      (rate) =>
        combinedSaleMatchesState(rate, state, index) &&
        rate.hotelId === state.hotel.hotelId &&
        rate.checkIn === state.hotel.checkIn &&
        rate.checkOut === state.hotel.checkOut &&
        packageRoomIdentity(rate.roomCode),
    );
  const combinedRate = defaultCombinedSale(
    ratesForRoom(0).filter((rate) => rate.stays?.length),
  );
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
  const ratesByRoom = rooms.map((_, index) => ratesForRoom(index));
  const matches = rooms.map((room, index) =>
    room.childAges.some((a) => a === null)
      ? []
      : matchingPublishedRooms(ratesByRoom[index] ?? [], {
          ...room,
          childAges: room.childAges as number[],
          hotelId: state.hotel.hotelId,
          checkIn: state.hotel.checkIn,
          checkOut: state.hotel.checkOut,
        }),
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
          ...(r!.stays
            ? { stayRoomCodes: r!.stays.map((stay) => stay.roomCode) }
            : {}),
        })),
        prices: publishedSaleTotals(selected as PackagePublishedSaleV1[]),
      }
    : undefined;
  const signature = JSON.stringify(snapshot);
  const catalogReady = !tourId || loadedTourId === tourId;
  useEffect(() => {
    if (!catalogReady) return;
    onChange((current) => {
      if (current.tour?.id !== state.tour?.id) return current;
      if (JSON.stringify(current.packageSaleQuote) === signature)
        return current;
      if (!snapshot) return { ...current, packageSaleQuote: undefined };
      const previous = current.packageSaleQuote;
      if (
        previous &&
        previous.selectionKey === snapshot.selectionKey &&
        JSON.stringify(previous.prices) === JSON.stringify(snapshot.prices) &&
        previous.items.length === snapshot.items.length &&
        previous.items.every((item, index) => {
          const next = snapshot.items[index];
          return (
            next &&
            item.publicationId === next.publicationId &&
            item.roomCode === next.roomCode &&
            JSON.stringify(item.prices) === JSON.stringify(next.prices)
          );
        })
      )
        return { ...current, packageSaleQuote: snapshot };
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
  }, [signature, onChange, catalogReady, tourId]);
  if (!tourId) return null;
  return (
    <section className="grid gap-2 rounded-xl border p-3">
      <h3 className="font-bold">قیمت منتشرشده پکیج</h3>
      {combinedTour &&
        loadedTourId === tourId &&
        menus.map((menu) => (
          <CityContractPicker
            key={menu.publicationId}
            menu={menu}
            initial={initial.selection}
            busy={checking}
            onChoose={(selection) => void chooseCityRooms(selection)}
          />
        ))}
      <CombinedPublishedPicker
        catalog={availableRates}
        state={state}
        onChange={onChange}
        onSelect={() => {
          requestId.current++;
          setChecking(false);
          setError('');
          setChoices({});
        }}
      />
      {error && <p role="alert">{error}</p>}
      {combinedRate && (
        <label className="grid w-32 gap-1">
          تعداد اتاق
          <Input
            type="number"
            min={1}
            max={50}
            value={rooms.length}
            onChange={(event) => {
              const count = Math.max(
                1,
                Math.min(50, Math.trunc(Number(event.target.value)) || 1),
              );
              setChoices((current) =>
                Object.fromEntries(
                  Object.entries(current).filter(
                    ([index]) => Number(index) < count,
                  ),
                ),
              );
              onChange((current) =>
                applyCombinedPublishedSale(current, combinedRate, count),
              );
            }}
          />
        </label>
      )}
      {rooms.map((room, index) => {
        const roomRates = ratesByRoom[index] ?? [];
        if (!roomRates.length) return null;
        const rate = roomRates.find(
          (row) =>
            tariffKey(row) ===
            (choices[index] ?? (selected[index] && tariffKey(selected[index]))),
        );
        const identity = rate && packageRoomIdentity(rate.roomCode);
        return (
          <div key={room.ordinal} className="grid gap-3 rounded-lg border p-3">
            {combinedRate && rooms.length > 1 && (
              <strong>اتاق {room.ordinal}</strong>
            )}
            <PublishedRoomFares
              rates={roomRates}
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
                    roomTypeNameSnapshot:
                      picked.stays?.[0]?.roomTypeName ?? picked.roomTypeName,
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
                      if (index >= 0) return previousAges.splice(index, 1)[0]!;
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
      {snapshot ? (
        <p
          className="flex flex-wrap justify-between gap-2 rounded-lg bg-primary/10 p-3 font-semibold"
          aria-live="polite"
        >
          <span>مبلغ کل پکیج</span>
          <bdi>
            {snapshot.prices
              .map(
                (p) =>
                  `${formatSalesMoney(wholePrice(p.amount))} ${currencySymbol(p.currencyCode)}`,
              )
              .join(' + ')}
          </bdi>
        </p>
      ) : !catalogReady ? (
        !error && <p role="status">در حال دریافت قیمت‌ها…</p>
      ) : combinedTour && !availableRates.length ? (
        <p role="status">
          برای این نوبت هنوز قیمت فروش ترکیب هتل‌ها منتشر نشده است.
        </p>
      ) : combinedTour && !combinedRate ? (
        <p role="status">انتخاب ترکیب کامل هتل‌ها</p>
      ) : (
        <p>برای ترکیب انتخاب‌شده قیمت منتشرشده موجود نیست.</p>
      )}
    </section>
  );
}
