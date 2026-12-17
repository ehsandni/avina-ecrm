import { ConflictException, ForbiddenException } from '@nestjs/common';
import {
  eligibleTicketReturn,
  ticketCalendarDate,
  tourDestinationIds,
  type TourPackageInputV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';

export async function lockTicketRevisions(
  tx: Prisma.TransactionClient,
  ids: readonly string[],
  branchIds: readonly string[],
) {
  if (!branchIds.length)
    throw new ForbiddenException('بلیط در شعبه مجاز شما نیست.');
  const offers = Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`));
  // Match the reservation lock order. Two separate edits to opposite legs
  // must not both validate against the old schedule.
  const locked = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT "id" FROM "TourDeparture"
    WHERE NOT "isDeleted" AND "branchId" IN (${Prisma.join(branchIds.map((id) => Prisma.sql`${id}::uuid`))})
      AND ("outboundOfferId" IN (${offers}) OR "returnOfferId" IN (${offers}))
    ORDER BY "id" FOR UPDATE
  `);
  await tx.$queryRaw(Prisma.sql`
    SELECT "id" FROM "TicketPublishedOffer" WHERE "id" IN (${offers}) ORDER BY "id" FOR UPDATE
  `);
  return {
    locked,
    affected: new Set<string>(),
    previousArrivals: new Map<string, Date>(),
  };
}

export type TicketRevisions = Awaited<ReturnType<typeof lockTicketRevisions>>;

const leg = {
  branchId: true,
  originId: true,
  destinationId: true,
  supplyType: true,
  departureAt: true,
  arrivalAt: true,
  returnMinDays: true,
  returnMaxDays: true,
} as const;

export async function syncLinkedTourDates(
  tx: Prisma.TransactionClient,
  { locked, affected, previousArrivals }: TicketRevisions,
) {
  if (!affected.size) return;
  const lockedIds = new Set(locked.map(({ id }) => id));
  // A new link may have committed between locking the existing departures
  // and locking their tickets. Retry rather than updating an unlocked tour.
  if ([...affected].some((id) => !lockedIds.has(id)))
    throw new ConflictException(
      'نسخه تغییر کرده است؛ اطلاعات را دوباره دریافت کنید.',
    );
  const departures = await tx.tourDeparture.findMany({
    where: { id: { in: [...affected] }, isDeleted: false },
    select: {
      id: true,
      branchId: true,
      startsOn: true,
      endsOn: true,
      outboundOfferId: true,
      package: { select: { definition: true, branchId: true } },
      outboundOffer: { select: leg },
      returnOffer: { select: leg },
    },
  });
  if (departures.length !== affected.size)
    throw new ConflictException(
      'نسخه تغییر کرده است؛ اطلاعات را دوباره دریافت کنید.',
    );

  for (const tour of departures) {
    const { outboundOffer: out, returnOffer: back, branchId } = tour;
    const definition = tour.package.definition as unknown as TourPackageInputV1;
    if (
      out.branchId !== branchId ||
      (back && back.branchId !== branchId) ||
      tour.package.branchId !== branchId
    )
      throw new ForbiddenException('بلیط در شعبه مجاز شما نیست.');
    if (
      [out, back].some(
        (ticket) =>
          ticket?.supplyType != null && ticket.supplyType !== 'COMPANY',
      )
    )
      throw new ConflictException(
        'برای ثبت نوبت پکیج، بلیت چارتر انتخاب کنید.',
      );
    if (
      out.originId !== definition.originId ||
      !tourDestinationIds(definition).includes(out.destinationId)
    )
      throw new ConflictException('مسیر پرواز با مسیر تور متصل سازگار نیست.');
    if (
      back &&
      (back.departureAt <= out.arrivalAt || !eligibleTicketReturn(out, back))
    )
      throw new ConflictException(
        'مسیر، زمان یا فاصله روزهای برگشت با تور متصل سازگار نیست.',
      );

    const startsOn = new Date(ticketCalendarDate(out.departureAt));
    const arrival = new Date(ticketCalendarDate(out.arrivalAt));
    let endsOn = back
      ? new Date(ticketCalendarDate(back.departureAt))
      : arrival;
    if (!back) {
      // The one-way editor defaults to arrival day. Explicit longer stays
      // retain their duration when the flight is rescheduled.
      const previous =
        previousArrivals.get(tour.outboundOfferId) ?? out.arrivalAt;
      if (tour.endsOn > new Date(ticketCalendarDate(previous))) {
        endsOn = new Date(
          startsOn.getTime() +
            (tour.endsOn.getTime() - tour.startsOn.getTime()),
        );
        if (endsOn < arrival)
          throw new ConflictException(
            'زمان رسیدن پرواز بعد از پایان تور متصل است.',
          );
      }
    }
    if (
      startsOn.getTime() === tour.startsOn.getTime() &&
      endsOn.getTime() === tour.endsOn.getTime()
    )
      continue;
    // The travel version scopes dated prices. Leave lifecycle and creation
    // identity untouched, and do not rewrite previously published prices.
    await tx.tourDeparture.update({
      where: { id: tour.id, branchId, isDeleted: false },
      data: { startsOn, endsOn, version: { increment: 1 } },
    });
  }
}
