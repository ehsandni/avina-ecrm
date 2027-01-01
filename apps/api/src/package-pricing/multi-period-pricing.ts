import {
  hotelStayPriceKinds,
  tourHotelCheckIn,
  type IndependentStayOption,
} from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type {
  PackageTourCostGridV1 as Grid,
  PackageTourHotelPurchaseBatchV1 as Batch,
  PackageTourDraftSaveV1 as Draft,
  TourDepartureV1,
} from '@nora/contracts';

export const periodDetails = (tours: TourDepartureV1[]) =>
  tours.map(
    ({
      id,
      startsOn,
      endsOn,
      outboundOfferId,
      returnOfferId,
      outbound,
      returning,
      remainingCapacity,
    }) => ({
      id,
      startsOn,
      endsOn,
      outboundOfferId,
      returnOfferId: returnOfferId!,
      remainingCapacity,
      outboundService: outbound.serviceNumber,
      returnService: returning!.serviceNumber,
    }),
  );
const invalid = () =>
  new BadRequestException(
    'برای همه بازه‌ها نرخ یکسان و معتبر هتل توتال یا ترکیبی با تعداد شب یکسان لازم است.',
  );
const numeric = (s: string) =>
  s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
type Source = { batch: Batch; entries: Map<string, number[]> };

/** Each key represents a whole tariff, including child bands, meals and the ordered rooms.
 * Window and source IDs may differ, but each projection must cover its own ticket dates. */
function sources(grid: Grid): Source[] {
  const { endsOn } = grid.tour;
  const startsOn = tourHotelCheckIn(grid.tour);
  return grid.purchaseBatches.flatMap((batch) => {
    const registered = batch.registeredHotelRates;
    const entries = new Map<string, number[]>();
    if (
      batch.branchId !== grid.tour.branchId ||
      Boolean(registered) !== Boolean(grid.tour.package.details?.isCombined)
    )
      return [];
    if (registered?.independent) {
      // Align the two option lists separately. Never materialize every hotel pair.
      registered.independent.forEach((leg, side) => {
        leg.forEach((o, index) => {
          if (side === 0 ? o.checkIn !== startsOn : o.checkOut !== endsOn)
            return;
          const nights = Date.parse(o.checkOut) - Date.parse(o.checkIn);
          if (!(nights > 0)) return;
          const key = JSON.stringify([
            side,
            o.cityId,
            o.hotelId,
            o.roomTypeId,
            nights,
            o.currencyCode,
            hotelStayPriceKinds.map((k) => {
              const price = o.prices[k];
              return price === undefined ? null : numeric(price);
            }),
          ]);
          if (!entries.has(key)) entries.set(key, [side, index]);
        });
      });
    } else if (registered) {
      const groups = new Map<string, number[]>();
      registered.rates.forEach((rate, i) => {
        const group = rate.hotelGroupId ?? rate.id;
        const indices = groups.get(group) ?? [];
        indices.push(i);
        groups.set(group, indices);
      });
      for (const indices of groups.values()) {
        const rates = indices.map((i) => registered.rates[i]!);
        if (
          rates.some(
            (r) =>
              r.stays[0]?.checkIn !== startsOn ||
              r.stays.at(-1)?.checkOut !== endsOn,
          )
        )
          continue;
        entries.set(
          JSON.stringify(
            rates
              .map((r) =>
                JSON.stringify([
                  r.id,
                  r.kind,
                  r.currencyCode,
                  numeric(r.total),
                  r.stays.map((s) => [
                    s.cityId,
                    s.hotelId,
                    s.roomTypeId,
                    s.roomCode,
                    Date.parse(s.checkOut) - Date.parse(s.checkIn),
                  ]),
                ]),
              )
              .sort(),
          ),
          indices,
        );
      }
    } else {
      batch.rows.forEach((row, i) => {
        if (!row.roomRates.length) return;
        const rooms = [];
        for (const room of row.roomRates) {
          const rates = room.occupancyRates?.filter(
            (rate) =>
              rate.startsOn === startsOn &&
              rate.endsOnExclusive === endsOn &&
              rate.amountBasis === 'PERSON_STAY',
          );
          if (!rates?.length || rates.length !== room.occupancyRates?.length)
            return;
          rooms.push(
            JSON.stringify([
              room.roomTypeId,
              room.maxAdults,
              room.maxChildren,
              room.maxInfants,
              rates
                .map((r) =>
                  JSON.stringify([
                    r.adults,
                    r.childAges.map((age) => [age.min, age.maxExclusive]),
                    r.board,
                    r.composition,
                    r.currencyCode,
                    numeric(r.amount),
                    r.saleAmount && numeric(r.saleAmount),
                  ]),
                )
                .sort(),
            ]),
          );
        }
        entries.set(
          JSON.stringify([
            row.hotelId,
            row.brokerId,
            row.currencyCode ?? batch.currencyCode,
            rooms.sort(),
          ]),
          [i],
        );
      });
    }
    return entries.size ? [{ batch, entries }] : [];
  });
}
function select(source: Source, keys: string[]): Batch {
  const { batch, entries } = source;
  const indices = keys.flatMap((key) => entries.get(key)!);
  const registered = batch.registeredHotelRates;
  if (registered?.independent) {
    const independent: [IndependentStayOption[], IndependentStayOption[]] = [
      [],
      [],
    ];
    for (const key of keys) {
      const [side, index] = entries.get(key)! as [0 | 1, number];
      independent[side].push(registered.independent[side][index]!);
    }
    const [first, second] = independent;
    const compatible = first.some((a) =>
      second.some(
        (b) =>
          a.checkOut === b.checkIn &&
          a.currencyCode === b.currencyCode &&
          ((Number(a.prices.DBL) > 0 && Number(b.prices.DBL) > 0) ||
            (Number(a.prices.SNG) > 0 && Number(b.prices.SNG) > 0)),
      ),
    );
    if (!compatible) throw invalid();
    return { ...batch, registeredHotelRates: { ...registered, independent } };
  }
  return registered
    ? {
        ...batch,
        registeredHotelRates: {
          ...registered,
          rates: indices.map((i) => registered.rates[i]!),
        },
      }
    : { ...batch, rows: indices.map((i) => batch.rows[i]!) };
}

/** Pair each source once, in chronological order, even when opened from a later departure. */
export function commonPriceGrids(grids: Grid[]): Grid[] {
  const first = grids[0]!;
  if (
    !first ||
    first.nights <= 0 ||
    grids.some(
      (g) =>
        g.tour.package.details?.isFloating ||
        !g.tour.returning ||
        g.nights !== first.nights ||
        g.tour.branchId !== first.tour.branchId ||
        g.tour.packageId !== first.tour.packageId ||
        g.tour.outbound.destinationId !== first.tour.outbound.destinationId ||
        (g.tour.outbound.cabinClassCode === 'BUSINESS' ||
          g.tour.returning?.cabinClassCode === 'BUSINESS') !==
          (first.tour.outbound.cabinClassCode === 'BUSINESS' ||
            first.tour.returning?.cabinClassCode === 'BUSINESS'),
    )
  )
    throw invalid();
  const periods = periodDetails(
    grids.map((g) => g.tour).filter((tour) => tour.isActive !== false),
  );
  const options = grids.map(sources);
  const batches = grids.map(() => [] as Batch[]);
  for (const source of options[0]!) {
    const compatible = (s: Source) =>
      s.batch.currencyCode === source.batch.currencyCode &&
      !!s.batch.flexibleNights === !!source.batch.flexibleNights;
    let keys = [...source.entries.keys()].filter((key) =>
      options
        .slice(1)
        .every((pool) => pool.some((s) => compatible(s) && s.entries.has(key))),
    );
    const matches = [source];
    for (const candidates of options.slice(1)) {
      const best = candidates
        .filter(compatible)
        .map((s) => ({ s, common: keys.filter((k) => s.entries.has(k)) }))
        .sort(
          (a, b) =>
            b.common.length - a.common.length ||
            Number(b.s.batch.id === source.batch.id) -
              Number(a.s.batch.id === source.batch.id),
        )[0];
      if (!best?.common.length) {
        keys = [];
        break;
      }
      keys = best.common;
      matches.push(best.s);
    }
    if (!keys.length) continue;
    matches.forEach((match, i) => {
      batches[i]!.push(select(match, keys));
      if (i) options[i]!.splice(options[i]!.indexOf(match), 1);
    });
  }
  if (!batches[0]?.length) throw invalid();
  return grids.map((grid, i) => ({
    ...grid,
    tour: { ...grid.tour, pricePeriods: periods },
    purchaseBatches: batches[i]!,
  }));
}

export function pairedBatch(from: Grid, to: Grid, id: string) {
  const batch =
    to.purchaseBatches[from.purchaseBatches.findIndex((b) => b.id === id)];
  if (!batch) throw invalid();
  return batch;
}

export function pairedDraft(input: Draft, from: Grid, to: Grid): Draft {
  const batch = pairedBatch(from, to, input.batchId);
  // Option keys include the actual check-in/out. Translate both the pair and
  // per-hotel overrides to the aligned options of the target departure.
  const optionKeys = new Map<string, string>();
  if (batch.registeredHotelRates?.independent) {
    const target = batch.registeredHotelRates.independent;
    const source = from.purchaseBatches.find((b) => b.id === input.batchId)
      ?.registeredHotelRates?.independent;
    if (!source) throw invalid();
    source.forEach((leg, side) =>
      leg.forEach((option, i) => {
        const peer = target[side]?.[i];
        if (!peer) throw invalid();
        optionKeys.set(option.key, peer.key);
      }),
    );
  }
  const optionKey = (key: string) => {
    const mapped = optionKeys.get(key);
    if (!mapped) throw invalid();
    return mapped;
  };
  const mapping = new Map<string, string>();
  from.purchaseBatches.forEach((b, index) =>
    b.rows.forEach((row, i) =>
      mapping.set(row.id, to.purchaseBatches[index]!.rows[i]!.id),
    ),
  );
  const mapId = (id: string) => {
    const key = mapping.get(id);
    if (!key) throw invalid();
    return key;
  };
  return {
    ...input,
    tourDepartureId: to.tour.id,
    batchId: batch.id,
    adjustments: input.adjustments.map((item) => ({
      ...item,
      hotelRateId: mapId(item.hotelRateId),
    })),
    ...(input.hotelEvent
      ? {
          hotelEvent: {
            ...input.hotelEvent,
            hotelRateIds: input.hotelEvent.hotelRateIds.map(mapId),
          },
        }
      : {}),
    ...(input.selectedHotelRateIds
      ? { selectedHotelRateIds: input.selectedHotelRateIds.map(mapId) }
      : {}),
    ...(input.roomSaleOverrides
      ? {
          roomSaleOverrides: input.roomSaleOverrides.map((item) => ({
            ...item,
            hotelRateId: mapId(item.hotelRateId),
          })),
        }
      : {}),
    ...(input.selectedRoomKeys
      ? {
          selectedRoomKeys: input.selectedRoomKeys.map((key) => {
            try {
              const [id, room] = JSON.parse(key) as [string, string];
              return JSON.stringify([mapId(id), room]);
            } catch {
              throw invalid();
            }
          }),
        }
      : {}),
    ...(input.hotelCombinations
      ? {
          hotelCombinations: input.hotelCombinations.map((item) => {
            if (!item.registeredRate || !batch.registeredHotelRates)
              throw invalid();
            if (batch.registeredHotelRates.independent) {
              if (item.id !== item.registeredRate.rateId) throw invalid();
              const pair =
                optionKey(item.id.slice(0, 20)) +
                optionKey(item.id.slice(20, 40));
              const id = pair + item.id.slice(40);
              return {
                ...item,
                id,
                rooms: [],
                ...(item.hotelGroupId ? { hotelGroupId: pair } : {}),
                ...(item.staySales
                  ? {
                      staySales: Object.fromEntries(
                        Object.entries(item.staySales).map(([key, value]) => [
                          optionKey(key.slice(0, 20)) + key.slice(20),
                          value,
                        ]),
                      ),
                    }
                  : {}),
                registeredRate: {
                  rateId: id,
                  packId: batch.id,
                  version: batch.registeredHotelRates.version,
                },
              };
            }
            return {
              ...item,
              registeredRate: {
                ...item.registeredRate,
                packId: batch.id,
                version: batch.registeredHotelRates.version,
              },
            };
          }),
        }
      : {}),
  };
}

// Called under the same advisory lock as group save and publication.
// Compare the exact preview membership before writing any sibling drafts.
export async function checkPriceGroup(
  tx: Prisma.TransactionClient,
  tour: Pick<TourDepartureV1, 'id' | 'priceGroupId' | 'packageId' | 'branchId'>,
  peerIds: readonly string[],
  detach: readonly string[] = [],
) {
  if (!tour.priceGroupId) return;
  const where = {
    branchId: tour.branchId,
    packageId: tour.packageId,
    priceGroupId: tour.priceGroupId,
    isDeleted: false,
    endsOn: { gte: new Date(new Date().toISOString().slice(0, 10)) },
  };
  const members = await tx.tourDeparture.findMany({
    where,
    select: { id: true },
    orderBy: [{ startsOn: 'asc' }, { id: 'asc' }],
  });
  const expected = new Set([tour.id, ...peerIds]);
  if (
    members.length !== expected.size ||
    members.some((row) => !expected.has(row.id))
  )
    throw new ConflictException(
      'بازه‌های گروه تغییر کرده‌اند. نوبت را دوباره انتخاب کنید.',
    );
  if (!detach.length) return;
  const selected = new Set(detach);
  if (selected.size !== detach.length || detach.some((id) => !expected.has(id)))
    throw new BadRequestException('نسخه در دسترس نیست.');
  const rest = members.filter((row) => !selected.has(row.id));
  const leader = rest.find((row) => row.id === tour.priceGroupId) ?? rest[0];
  const detached = await tx.tourDeparture.updateMany({
    where: { ...where, id: { in: [...selected] } },
    data: { priceGroupId: null },
  });
  if (detached.count !== selected.size)
    throw new ConflictException('نسخه در دسترس نیست.');
  if (rest.length && (rest.length === 1 || leader?.id !== tour.priceGroupId)) {
    const remaining = await tx.tourDeparture.updateMany({
      where: { ...where, id: { in: rest.map((row) => row.id) } },
      data: { priceGroupId: rest.length === 1 ? null : leader!.id },
    });
    if (remaining.count !== rest.length)
      throw new ConflictException('نسخه در دسترس نیست.');
  }
}
