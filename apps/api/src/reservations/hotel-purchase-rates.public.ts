import {
  hotelRoomCapacityCombinations,
  matchesFlexibleHotelStay,
} from '@nora/contracts';
import { hotelRateBrokerId } from './hotel-rate-broker-reference';
import { latestHotelRatePeriod } from './latest-hotel-rate-period';
import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import type {
  HotelRegisteredPeriodsQueryV1,
  HotelRegisteredPeriodsPageV1,
  HotelRoomRateV1,
  HotelOccupancyRateV1,
  PackageTourHotelPurchaseBatchV1,
} from '@nora/contracts';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';
import { Prisma } from '@nora/database';
import { DatabaseService } from '../database/database.service';

const dateOnly = (value: Date) => value.toISOString().slice(0, 10);

/** Public Reservations projection. Sales never reads the rate tables directly. */
@Injectable()
export class HotelPurchaseRatesPublicService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Optional()
    @Inject(MasterTravelDirectory)
    private readonly directory?: MasterTravelDirectory,
  ) {}

  async registeredPeriods(
    branchIds: readonly string[],
    query: HotelRegisteredPeriodsQueryV1,
  ): Promise<HotelRegisteredPeriodsPageV1> {
    const page = query.page ?? 1;
    if (!branchIds.length)
      return { version: 1 as const, data: [], total: 0, page, pageSize: 50 };
    const cityIds =
      await this.database.client.reservationHotelRatePack.findMany({
        where: {
          branchId: { in: [...branchIds] },
          archivedAt: null,
          ...(query.from ? { checkOut: { gt: new Date(query.from) } } : {}),
          ...(query.to ? { checkIn: { lte: new Date(query.to) } } : {}),
        },
        select: { cityId: true },
        distinct: ['cityId'],
        take: 501,
      });
    if (cityIds.length > 500)
      throw new BadRequestException(
        'برای نمایش بازه‌ها، شعبه یا تاریخ را محدودتر کنید.',
      );
    if (cityIds.length && !this.directory)
      throw new BadRequestException('سرویس اطلاعات شهر در دسترس نیست.');
    const cities = cityIds.length
      ? await this.directory!.hotelRatePeriodCityNames(
          cityIds.map((row) => row.cityId),
        )
      : [];
    const cityNames = new Map(cities.map((city) => [city.id, city.name]));
    const search = (query.search ?? '').trim();
    const predicates = [
      Prisma.sql`p."branchId" IN (${Prisma.join(branchIds.map((id) => Prisma.sql`${id}::uuid`))})`,
      Prisma.sql`p."archivedAt" IS NULL`,
      latestHotelRatePeriod,
    ];
    if (query.standaloneOnly)
      predicates.push(
        Prisma.sql`p."tourDepartureId" IS NULL AND NOT EXISTS (SELECT 1 FROM reservation_hotel_rate_pack_sources s WHERE s."packId"=p.id)`,
      );
    if (query.cityId)
      predicates.push(Prisma.sql`p."cityId" = ${query.cityId}::uuid`);
    if (query.from)
      predicates.push(Prisma.sql`b."checkOut" > ${query.from}::date`);
    if (query.to) predicates.push(Prisma.sql`b."checkIn" <= ${query.to}::date`);
    const cityMatches = cities
      .filter((city) =>
        [city.name, city.englishName].some((name) =>
          name.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
        ),
      )
      .map((city) => city.id);
    if (search)
      predicates.push(
        Prisma.sql`(strpos(lower(h.name),lower(${search}))>0 OR strpos(lower(h."englishName"),lower(${search}))>0 OR strpos(lower(r."brokerName"),lower(${search}))>0 OR ${cityMatches.length ? Prisma.sql`p."cityId" IN (${Prisma.join(cityMatches.map((id) => Prisma.sql`${id}::uuid`))})` : Prisma.sql`FALSE`})`,
      );
    const result = await this.database.client.$queryRaw<
      { total: number; data: HotelRegisteredPeriodsPageV1['data'] }[]
    >(Prisma.sql`
      WITH filtered AS (
        SELECT r.id AS "hotelRateId", p.id AS "packId", b.id AS "batchId", p."branchId",p."cityId",
          r."hotelId",COALESCE(NULLIF(trim(h."englishName"),''),h.name) AS "hotelName",r."brokerName",r.currency AS "currencyCode",
          to_char(b."checkIn",'YYYY-MM-DD') AS "checkIn",to_char(b."checkOut",'YYYY-MM-DD') AS "checkOut",b.version, b."flexibleNights",
          b."tourDepartureId", EXISTS(SELECT 1 FROM reservation_hotel_rate_pack_sources s WHERE s."packId"=p.id) AS "sharedPeriod"
        FROM reservation_hotel_rate_packs p
        JOIN reservation_hotel_rate_batches b ON b."packId"=p.id AND b.version=p."currentVersion" AND b."branchId"=p."branchId" AND b."cityId"=p."cityId"
        JOIN reservation_hotel_group_rates r ON r."batchId"=b.id
        JOIN master_hotels h ON h.id=r."hotelId"
        WHERE ${Prisma.join(predicates, ' AND ')}
      )
      SELECT count(*)::int AS total,coalesce((SELECT json_agg(rows) FROM (
        SELECT * FROM filtered ORDER BY "checkIn" DESC,"checkOut" DESC,"hotelName","hotelRateId" LIMIT 50 OFFSET ${(page - 1) * 50}
      ) rows),'[]'::json) AS data FROM filtered
    `);
    return {
      version: 1 as const,
      data: (result[0]?.data ?? []).map((row) => ({
        ...row,
        cityName: cityNames.get(row.cityId) ?? row.cityId,
      })),
      total: result[0]?.total ?? 0,
      page,
      pageSize: 50,
      cities: cities.map(({ id, name }) => ({ id, name })),
    };
  }

  /** Exact source version for independent hotel pricing. */
  async standaloneSaleSource(
    hotelRateId: string,
    branchIds: readonly string[],
  ) {
    if (!branchIds.length) return null;
    const active = await this.database.client.$queryRaw<{ id: string }[]>`
      SELECT r.id FROM reservation_hotel_group_rates r
      JOIN reservation_hotel_rate_batches b ON b.id=r."batchId"
      JOIN reservation_hotel_rate_packs p ON p.id=b."packId" AND p."currentVersion"=b.version
      WHERE r.id=${hotelRateId}::uuid AND p."branchId" IN (${Prisma.join(branchIds.map((id) => Prisma.sql`${id}::uuid`))})
        AND p."archivedAt" IS NULL AND p."tourDepartureId" IS NULL
        AND NOT EXISTS (SELECT 1 FROM reservation_hotel_rate_pack_sources s WHERE s."packId"=p.id)
        AND ${latestHotelRatePeriod}
    `;
    if (!active.length) return null;
    return this.database.client.reservationHotelGroupRate.findUnique({
      where: { id: hotelRateId },
      include: { roomRates: { orderBy: { id: 'asc' } }, batch: true },
    });
  }

  // Discover possible changeover dates without loading every tariff for each
  // possible night. forTour still checks the active revision and exact rate.
  async combinedStaySplits(
    branchId: string,
    first: string,
    second: string,
    arrival: string,
    departure: string,
  ) {
    const start = new Date(arrival),
      end = new Date(departure);
    const packs = await this.database.client.reservationHotelRatePack.findMany({
      where: {
        branchId,
        archivedAt: null,
        tourDepartureId: null,
        OR: [
          { cityId: first, checkIn: { lte: start }, checkOut: { gt: start } },
          { cityId: second, checkIn: { lt: end }, checkOut: { gte: end } },
        ],
      },
      select: {
        cityId: true,
        checkIn: true,
        checkOut: true,
        flexibleNights: true,
      },
    });
    const outgoing = new Set<number>(),
      incoming = new Set<number>();
    for (const pack of packs) {
      const arrivalLeg = pack.cityId === first;
      const delta = pack.flexibleNights && pack.flexibleNights * 86400000;
      const split = arrivalLeg
        ? delta
          ? +start + delta
          : +pack.checkOut
        : delta
          ? +end - delta
          : +pack.checkIn;
      if (
        split <= +start ||
        split >= +end ||
        split < +pack.checkIn ||
        split > +pack.checkOut
      )
        continue;
      (arrivalLeg ? outgoing : incoming).add(split);
    }
    return [...outgoing]
      .filter((s) => incoming.has(s))
      .sort((a, b) => a - b)
      .map((s) => dateOnly(new Date(s)));
  }

  async forTour(
    branchId: string,
    hotelIds: readonly string[],
    startsOn: string,
    endsOn: string,
    tourDepartureId?: string,
    cityId?: string,
    includeOccupancy = false,
    allMatches = false,
    includeContainedStays = false,
    includePreviousPurchase = false,
  ): Promise<readonly PackageTourHotelPurchaseBatchV1[]> {
    if (!hotelIds.length && !tourDepartureId && !cityId) return [];
    const start = new Date(`${startsOn}T00:00:00.000Z`);
    const end = new Date(`${endsOn}T00:00:00.000Z`);
    const batches =
      await this.database.client.reservationHotelRateBatch.findMany({
        where: {
          branchId,

          // Shared snapshots belong to package selection, not the source-rate
          // directory used by Sales to choose room tariffs.
          AND: [
            { OR: [{ packId: null }, { pack: { archivedAt: null } }] },
            ...(!cityId && !tourDepartureId
              ? [
                  {
                    OR: [
                      { packId: null },
                      { pack: { sourcePeriods: { none: {} } } },
                    ],
                  },
                ]
              : []),
          ],
          ...(cityId
            ? { cityId }
            : tourDepartureId
              ? { tourDepartureId }
              : { rows: { some: { hotelId: { in: [...hotelIds] } } } }),
          ...(!cityId && tourDepartureId
            ? {}
            : {
                OR: [
                  {
                    method: 'CHECK_IN',
                    checkIn: { lte: start },
                    checkOut: { gt: start },
                  },
                  {
                    method: 'STAY',
                    checkIn: { lte: start },
                    checkOut: { gte: end },
                  },
                  ...(includeContainedStays
                    ? [
                        {
                          method: 'STAY' as const,
                          checkIn: { gte: start, lt: end },
                          checkOut: { gt: start, lte: end },
                        },
                      ]
                    : []),
                ],
              }),
        },
        include: {
          pack: {
            select: {
              currentVersion: true,
              sourcePeriods: { select: { sourceBatchId: true } },
            },
          },
          rows: {
            include: {
              roomRates: { orderBy: { roomTypeName: 'asc' } },
              hotel: {
                select: {
                  name: true,
                  englishName: true,
                  sourceDestination: true,
                  starRating: true,
                  address: true,
                },
              },
            },
            ...(cityId || tourDepartureId
              ? {}
              : { where: { hotelId: { in: [...hotelIds] } } }),
            orderBy: [{ hotelName: 'asc' }, { brokerName: 'asc' }],
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...(allMatches ? {} : { take: 200 }),
      });
    const current = batches.filter(
      (batch) =>
        (!batch.pack || batch.version === batch.pack.currentVersion) &&
        (batch.flexibleNights == null ||
          matchesFlexibleHotelStay(
            dateOnly(batch.checkIn),
            dateOnly(batch.checkOut),
            batch.flexibleNights,
            startsOn,
            endsOn,
          )),
    );
    const ids = [
      ...new Set(current.flatMap(({ packId }) => (packId ? [packId] : []))),
    ];
    const active = ids.length
      ? await this.database.client.$queryRaw<{ id: string }[]>`
          SELECT p.id FROM reservation_hotel_rate_packs p
          WHERE p."branchId" = ${branchId}::uuid AND p."archivedAt" IS NULL
            AND p.id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
            AND ${latestHotelRatePeriod}
        `
      : [];
    const activeIds = new Set(active.map(({ id }) => id));
    // The branch-scoped query already contains earlier revisions. Never compare
    // unrelated packs, stay windows or currencies, even for an identical hotel.
    const revisionKey = (batch: (typeof batches)[number], version: number) =>
      JSON.stringify([
        batch.packId,
        version,
        batch.cityId,
        batch.tourDepartureId,
        batch.checkIn,
        batch.checkOut,
        batch.flexibleNights,
        batch.method,
        batch.currency,
      ]);
    const revisions = new Map(
      includePreviousPurchase
        ? batches.map(
            (batch) => [revisionKey(batch, batch.version), batch] as const,
          )
        : [],
    );
    return current
      .filter(({ packId }) => !packId || activeIds.has(packId))
      .slice(0, allMatches ? undefined : 100)
      .map((batch) => {
        const checkIn = dateOnly(batch.checkIn);
        const checkOut = dateOnly(batch.checkOut);
        const stayStart =
          includeContainedStays && batch.method === 'STAY' && checkIn > startsOn
            ? checkIn
            : startsOn;
        const stayEnd =
          includeContainedStays && batch.method === 'STAY' && checkOut < endsOn
            ? checkOut
            : endsOn;
        const matchesStay = (rate: HotelOccupancyRateV1) =>
          batch.flexibleNights
            ? rate.amountBasis === 'PERSON_STAY' &&
              rate.exactStay &&
              rate.startsOn === checkIn &&
              rate.endsOnExclusive === checkOut
            : (!rate.exactStay ||
                (rate.startsOn === stayStart &&
                  rate.endsOnExclusive === stayEnd)) &&
              rate.startsOn < stayEnd &&
              rate.endsOnExclusive > stayStart;
        // Bind a whole-stay tariff to the selected ticket dates only in this quote.
        const projectedRates = (rates: HotelOccupancyRateV1[]) =>
          batch.flexibleNights
            ? rates.filter(matchesStay).map((rate) => ({
                ...rate,
                startsOn,
                endsOnExclusive: endsOn,
              }))
            : rates;
        const purchase = (row: (typeof batch.rows)[number]) => ({
          basePerNight: row.base.toString(),
          currencyCode: row.currency,
          factors: row.factors as Record<string, string>,
          roomRates: (row.roomRates ?? [])
            .filter(
              (room) =>
                !includeOccupancy ||
                !Array.isArray(room.occupancyRates) ||
                (room.occupancyRates as unknown as HotelOccupancyRateV1[]).some(
                  matchesStay,
                ),
            )
            .map((room) => ({
              roomTypeId: room.roomTypeId,
              roomTypeName: room.roomTypeName,
              factor: room.factor.toString(),
              maxAdults: room.maxAdults,
              maxChildren: room.maxChildren,
              maxChildren2To6: room.maxChildren2To6,
              maxChildren6To12: room.maxChildren6To12,
              maxInfants: room.maxInfants,
              ...(Array.isArray(room.occupancyRates)
                ? {
                    occupancyRates: projectedRates(
                      room.occupancyRates as unknown as HotelOccupancyRateV1[],
                    ),
                  }
                : {}),
            })),
        });
        const previous =
          includePreviousPurchase && batch.packId && batch.version > 1
            ? revisions.get(revisionKey(batch, batch.version - 1))
            : undefined;
        const hotelKey = (row: (typeof batch.rows)[number]) =>
          JSON.stringify([row.hotelId, hotelRateBrokerId(row), row.currency]);
        const priorRows = new Map(
          previous?.rows.map((row) => [hotelKey(row), row] as const),
        );
        const currentHotels = new Map(
          (batch.rows ?? []).map((row) => [row.hotelId, row]),
        );
        const previousHotels = new Map(
          (previous?.rows ?? []).map((row) => [row.hotelId, row]),
        );
        const hotelChanges = previous
          ? [
              ...[...currentHotels]
                .filter(([id]) => id && !previousHotels.has(id))
                .map(([hotelId, row]) => ({
                  hotelId,
                  hotelName:
                    row.hotel?.englishName?.trim() ||
                    row.hotel?.name ||
                    row.hotelName,
                  kind: 'ADDED' as const,
                })),
              ...[...previousHotels]
                .filter(([id]) => id && !currentHotels.has(id))
                .map(([hotelId, row]) => ({
                  hotelId,
                  hotelName:
                    row.hotel?.englishName?.trim() ||
                    row.hotel?.name ||
                    row.hotelName,
                  kind: 'REMOVED' as const,
                })),
            ]
          : [];
        return {
          id: batch.id,
          ...(hotelChanges.length ? { hotelChanges } : {}),
          ...(batch.flexibleNights
            ? { flexibleNights: batch.flexibleNights }
            : {}),
          sharedPeriod: !!batch.pack?.sourcePeriods?.length,
          cityId: batch.cityId ?? undefined,
          version: 1 as const,
          branchId: batch.branchId,
          tourDepartureId: batch.tourDepartureId,
          checkIn: dateOnly(batch.checkIn),
          checkOut: dateOnly(batch.checkOut),
          method: batch.method as 'CHECK_IN' | 'STAY',
          currencyCode: batch.currency,
          observedAt: batch.createdAt.toISOString(),
          // Prisma loads this relation as an array, but a public projection must
          // also tolerate a minimal fixture or consumer response that omits it.
          rows: (batch.rows ?? [])
            .filter(
              (row) =>
                includeOccupancy ||
                !(row.roomRates ?? []).some((room) =>
                  Array.isArray(room.occupancyRates),
                ),
            )
            .filter(
              (row) =>
                !includeOccupancy ||
                !(row.roomRates ?? []).some((room) =>
                  Array.isArray(room.occupancyRates),
                ) ||
                (row.roomRates ?? []).some(
                  (room) =>
                    !Array.isArray(room.occupancyRates) ||
                    (
                      room.occupancyRates as unknown as HotelOccupancyRateV1[]
                    ).some(matchesStay),
                ),
            )
            .map((row) => {
              const pricing = purchase(row);
              const prior = row.hotelId && priorRows.get(hotelKey(row));
              const previousPurchase = prior ? purchase(prior) : undefined;
              return {
                id: row.id,
                version: 1 as const,
                batchId: row.batchId,
                hotelId: row.hotelId,
                hotelName:
                  row.hotel?.englishName?.trim() ||
                  row.hotel?.name ||
                  row.hotelName,
                ...(row.hotel?.sourceDestination
                  ? { sourceDestination: row.hotel.sourceDestination }
                  : {}),
                ...(row.hotel?.address
                  ? { hotelAddress: row.hotel.address }
                  : {}),
                ...(row.hotel?.starRating
                  ? { starRating: row.hotel.starRating }
                  : {}),
                brokerId: hotelRateBrokerId(row),
                brokerName: row.brokerName,
                ...pricing,
                ...(previousPurchase &&
                JSON.stringify(previousPurchase) !== JSON.stringify(pricing)
                  ? { previousPurchase }
                  : {}),
              };
            }),
        };
      })
      .filter(
        (batch) =>
          !includeOccupancy ||
          batch.rows.length > 0 ||
          !!batch.hotelChanges?.length,
      );
  }

  async availableRoomRates(input: {
    branchId: string;
    hotelId: string;
    checkIn: string;
    checkOut: string;
  }): Promise<readonly HotelRoomRateV1[]> {
    const batches = await this.forTour(
      input.branchId,
      [input.hotelId],
      input.checkIn,
      input.checkOut,
      undefined,
      undefined,
      true,
      true,
    );
    const result = new Map<string, HotelRoomRateV1>();
    for (const batch of batches)
      for (const row of batch.rows)
        if (row.hotelId === input.hotelId)
          for (const room of row.roomRates) {
            const existing = result.get(room.roomTypeId);
            const combinations = hotelRoomCapacityCombinations(
              room.occupancyRates
                ? {
                    ...room,
                    occupancyRates: room.occupancyRates.filter(
                      (rate) =>
                        rate.startsOn < input.checkOut &&
                        rate.endsOnExclusive > input.checkIn,
                    ),
                  }
                : room,
            );
            const distinct = new Map(
              [...(existing?.capacityCombinations ?? []), ...combinations].map(
                (row) => {
                  const value = {
                    adults: row.adults,
                    childAges: [...row.childAges].sort(
                      (a, b) =>
                        a.min - b.min || a.maxExclusive - b.maxExclusive,
                    ),
                  };
                  return [JSON.stringify(value), value] as const;
                },
              ),
            );
            result.set(room.roomTypeId, {
              ...(existing ?? room),
              capacityCombinations: [...distinct.values()],
            });
          }
    return [...result.values()];
  }
  async roomAvailability(input: {
    branchId: string;
    hotelId: string;
    roomTypeId: string;
    checkIn: string;
    checkOut: string;
  }): Promise<HotelRoomRateV1 | null> {
    const rooms = await this.availableRoomRates(input);
    return (
      rooms.find((candidate) => candidate.roomTypeId === input.roomTypeId) ??
      null
    );
  }
}
