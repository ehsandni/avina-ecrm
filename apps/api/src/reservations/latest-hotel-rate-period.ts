import { Prisma } from '@nora/database';

// Row-based Excel can register several meal plans for the same dates.
const matrixBoards = (pack: Prisma.Sql, version: Prisma.Sql) => Prisma.sql`
  ARRAY(SELECT DISTINCT COALESCE(rate.value->>'board', '') COLLATE "C"
    FROM reservation_hotel_rate_batches batch
    JOIN reservation_hotel_group_rates hotel ON hotel."batchId" = batch.id
    JOIN reservation_hotel_room_rates room ON room."groupRateId" = hotel.id
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(room."occupancyRates") = 'array'
        THEN room."occupancyRates" ELSE '[]'::jsonb END
    ) AS rate(value)
    WHERE batch."packId" = ${pack} AND batch.version = ${version}
      AND (rate.value->>'exactStay') IS DISTINCT FROM 'true'
      AND NOT (rate.value ? 'manualPricing')
    ORDER BY 1)
`;

/** Used with alias p. Compare independent packages only within the same rate period. */
export const latestHotelRatePeriod = Prisma.sql`
  (
    p."tourDepartureId" IS NOT NULL
    OR p."flexibleNights" IS NOT NULL
    OR EXISTS (SELECT 1 FROM reservation_hotel_rate_pack_sources s WHERE s."packId" = p.id)
    OR NOT EXISTS (
      SELECT 1
      FROM reservation_hotel_rate_packs newer
      WHERE newer."branchId" = p."branchId"
        AND newer."cityId" = p."cityId"
        AND newer."checkIn" = p."checkIn"
        AND newer."checkOut" = p."checkOut"
        AND newer.currency = p.currency
        AND newer.method = p.method
        AND newer."tourDepartureId" IS NULL
        AND newer."flexibleNights" IS NULL
        AND newer."archivedAt" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM reservation_hotel_rate_pack_sources s WHERE s."packId" = newer.id
        )
        AND ${matrixBoards(Prisma.sql`newer.id`, Prisma.sql`newer."currentVersion"`)}
            = ${matrixBoards(Prisma.sql`p.id`, Prisma.sql`p."currentVersion"`)}
        AND (newer."updatedAt", newer."currentVersion", newer.id) >
            (p."updatedAt", p."currentVersion", p.id)
    )
  )
`;

export function independentHotelRatePeriod(period: {
  branchId: string;
  cityId: string;
  checkIn: string | Date;
  checkOut: string | Date;
  currency: string;
  method: string;
}) {
  return {
    branchId: period.branchId,
    cityId: period.cityId,
    checkIn: new Date(period.checkIn),
    checkOut: new Date(period.checkOut),
    currency: period.currency,
    method: period.method,
    archivedAt: null,
    tourDepartureId: null,
    sourcePeriods: { none: {} },
  };
}

export async function activeIndependentHotelRatePacks(
  tx: Prisma.TransactionClient,
  input: Parameters<typeof independentHotelRatePeriod>[0],
  boards: readonly string[] | { id: string; version: number },
) {
  const period = independentHotelRatePeriod(input);
  const scope =
    'id' in boards
      ? matrixBoards(
          Prisma.sql`${boards.id}::uuid`,
          Prisma.sql`${boards.version}::int`,
        )
      : Prisma.sql`ARRAY[${boards.length ? Prisma.join(boards) : Prisma.empty}]::text[]`;
  return tx.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM reservation_hotel_rate_packs p
    WHERE p."branchId" = ${period.branchId}::uuid AND p."cityId" = ${period.cityId}::uuid
      AND p."checkIn" = ${period.checkIn}::date AND p."checkOut" = ${period.checkOut}::date
      AND p.currency = ${period.currency} AND p.method = ${period.method}
      AND p."tourDepartureId" IS NULL AND p."archivedAt" IS NULL
      AND p."flexibleNights" IS NULL
      AND NOT EXISTS (SELECT 1 FROM reservation_hotel_rate_pack_sources s WHERE s."packId" = p.id)
      AND ${matrixBoards(Prisma.sql`p.id`, Prisma.sql`p."currentVersion"`)} = ${scope}
    ORDER BY p."updatedAt" DESC, p."currentVersion" DESC, p.id DESC
  `;
}

export async function lockHotelRateCity(
  tx: Prisma.TransactionClient,
  branchId: string,
  cityId: string,
) {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'hotel-rate-city:' + branchId + ':' + cityId}, 0))`;
}
