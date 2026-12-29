import { ConflictException } from '@nestjs/common';
import type { SalesPassengerAgeCategory, TicketOfferV1 } from '@nora/contracts';
import { Prisma } from '@nora/database';

const changed = () =>
  new ConflictException('نرخ پایه و قیمت منتشرشده بلیت مطابقت ندارند.');
/** Keep only the itineraries actually published to this company. */
export function unadjustedTicket(leg: TicketOfferV1): TicketOfferV1 {
  const returns = new Set(leg.roundTripSalePrices?.map((p) => p.returnOfferId));
  return {
    ...leg,
    standaloneSalePrice: leg.standaloneSalePrice
      ? (leg.baseStandaloneSalePrice ?? null)
      : null,
    roundTripSalePrices: (leg.baseRoundTripSalePrices ?? []).filter((p) =>
      returns.has(p.returnOfferId),
    ),
  };
}
type Fare = {
  currencyCode: string;
  pricingBreakdown?: {
    coverage: string;
    passengers: readonly {
      category: SalesPassengerAgeCategory;
      amount: string;
    }[];
  };
};
/** Destination prices have the base commission deducted already. Use the actual fare
 * difference, including tier rounding and paired tickets, never a second percentage. */
export function ticketAgencyBases(
  full: readonly Fare[],
  published: readonly Fare[],
  ages: readonly SalesPassengerAgeCategory[],
) {
  if (!full.length || published.length !== full.length) throw changed();
  const totals = ages.map(() => ({
    amount: new Prisma.Decimal(0),
    fare: new Prisma.Decimal(0),
  }));
  for (const [index, leg] of full.entries()) {
    const raw = leg.pricingBreakdown,
      net = published[index]?.pricingBreakdown;
    if (
      leg.currencyCode !== 'IRR' ||
      published[index]?.currencyCode !== 'IRR' ||
      raw?.coverage !== net?.coverage
    )
      throw changed();
    if (!raw || !net) {
      if (index === 1 && full[0]?.pricingBreakdown?.coverage === 'round_trip')
        continue;
      throw changed();
    }
    const original = [...raw.passengers],
      target = [...net.passengers];
    for (const [i, category] of ages.entries()) {
      const at = original.findIndex((p) => p.category === category);
      if (at < 0 || target[at]?.category !== category) throw changed();
      const fare = new Prisma.Decimal(original.splice(at, 1)[0]!.amount);
      const diff = fare.sub(target.splice(at, 1)[0]!.amount);
      if (diff.lt(0)) throw changed();
      totals[i]!.fare = totals[i]!.fare.add(fare);
      totals[i]!.amount = totals[i]!.amount.add(diff);
    }
    if (original.length || target.length) throw changed();
  }
  return totals.map((p) => ({
    base: p.amount.toFixed(0),
    priced: p.fare.gt(0),
  }));
}
