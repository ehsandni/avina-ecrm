import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  contractPassengerFares,
  hotelAgeOn,
  packageRoomIdentity,
  publishedSaleTotals,
  ticketCalendarDate,
  type AuthenticatedActor,
  type PackagePublishedSaleV1,
  type SalesContractCreateRequest,
  type TicketOfferV1,
  type PricedCommissionPassenger,
  type AgencyCommissionSnapshot,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { CurrencyRateService } from '../master-data/currency-rate.service';
import {
  agencyRoomQuote,
  agencyRialRooms,
  requireAgencyRates,
  validSellRates,
  type AgencyExchange,
} from '../site-commerce/agency-exchange.public';
import { DatabaseService } from '../database/database.service';
import { publishedAgencyBase } from '../package-pricing/agency-base.public';
import {
  passengerAgeCategory,
  validateSalesContract,
  SalesDomainError,
} from '../sales/sales.domain';
import { SiteCommerceService } from '../site-commerce/site-commerce.service';
import {
  datedTourDraft,
  validateDatedTourBooking,
  type DatedTourBooking,
} from '../site-commerce/dated-tour-booking';
import { stableFingerprint } from '../site-commerce/site-commerce.policy';
import {
  websiteFlightQuotes,
  type WebsiteFlightQuote,
} from '../site-commerce/ticket-quote';
import {
  ticketAgencyBases,
  unadjustedTicket,
} from '../ticket-catalog/agency-base.public';
import { AgencyCommissionPublic, agencyBand } from './agency-commission.public';
import {
  validateAgencySelection,
  type AgencySelection,
} from './agency-booking-input';
import type { AgencyPrincipal } from './agency-sign.service';

export type AgencyBookedQuote = {
  input: SalesContractCreateRequest;
  commission: AgencyCommissionSnapshot;
  exchange?: AgencyExchange;
  gross: string;
  net: string;
  quoteId: string;
  international: boolean;
  prices: readonly PackagePublishedSaleV1[];
  fareContext: readonly PackagePublishedSaleV1[];
  targetId: string | null;
};
const changed = () =>
  new ConflictException(
    'قیمت یا ظرفیت سفر تغییر کرده است. دوباره استعلام بگیرید.',
  );
type CatalogRow = Awaited<
  ReturnType<SiteCommerceService['catalog']>
>['data'][number];
const enabled = (row: CatalogRow) =>
  row.enabled && 'salesStopped' in row && !row.salesStopped;
const flightFields = (leg: TicketOfferV1) => ({
  id: leg.id,
  from: leg.originId,
  to: leg.destinationId,
  carrier: leg.carrierName,
  number: leg.serviceNumber,
  departure: leg.departureAt,
  arrival: leg.arrivalAt,
  cabin: leg.cabinClassCode,
  capacity: leg.remainingCapacity,
});
function product(row: CatalogRow, rates: ReturnType<typeof validSellRates>) {
  if (!enabled(row)) return null;
  if ('tour' in row && row.tour) {
    const t = row.tour;
    if (
      t.outbound.remainingCapacity < 1 ||
      (t.returning && t.returning.remainingCapacity < 1)
    )
      return null;
    const rooms = row.rooms.flatMap((sale) => {
      const spec = packageRoomIdentity(sale.roomCode);
      if (!spec || !sale.prices.length) return [];
      const { amount, nativePrices, missingRates } = agencyRoomQuote(
        [sale],
        rates,
      );
      return [
        {
          hotel:
            sale.stays?.map((s) => s.hotelName).join(' + ') || sale.hotelName,
          room:
            sale.stays?.map((s) => s.roomTypeName).join(' + ') ||
            sale.roomTypeName,
          roomCode: sale.roomCode,
          publicationId: sale.publicationId,
          adults: spec.adults,
          children: spec.childAges,
          amount,
          nativePrices,
          missingRates,
        },
      ];
    });
    if (!rooms.length) return null;
    return {
      id: row.id,
      kind: 'tour',
      title: t.package.name,
      from: t.outbound.originName,
      to: t.outbound.destinationName,
      international: t.outbound.international,
      outbound: flightFields(t.outbound),
      returning: t.returning ? flightFields(t.returning) : null,
      rooms,
    };
  }
  if ('flight' in row && row.flight) {
    const f = row.flight;
    return {
      id: row.id,
      kind: 'ticket',
      title: f.carrierName + ' ' + f.serviceNumber,
      from: f.originName,
      to: f.destinationName,
      international: f.international,
      outbound: flightFields(f),
      oneWay: f.standaloneSalePrice?.currencyCode === 'IRR',
      returns:
        f.roundTripSalePrices
          ?.filter((p) => p.currencyCode === 'IRR')
          .map((p) => p.returnOfferId) ?? [],
    };
  }
  return null;
}
function flightInput(
  legs: TicketOfferV1[],
  quotes: WebsiteFlightQuote[],
  person: DatedTourBooking['passengers'],
  buyer: NonNullable<SalesContractCreateRequest['buyerContact']>,
): SalesContractCreateRequest {
  const first = legs[0]!;
  const departureDate = ticketCalendarDate(first.departureAt);
  if (!departureDate) throw changed();
  const ticketSelections = legs.map((l, i) => ({
    serviceClientKey: 'flight-' + i,
    direction: i === 0 ? ('OUTBOUND' as const) : ('RETURN' as const),
    offerId: l.id,
    originId: l.originId,
    destinationId: l.destinationId,
    departureAt: l.departureAt,
    arrivalAt: l.arrivalAt,
    carrierNameSnapshot: l.carrierName,
    serviceNumberSnapshot: l.serviceNumber,
    cabinClassCode: l.cabinClassCode,
  }));
  return {
    customerId: randomUUID(),
    buyerContact: buyer,
    tripType: legs.length === 1 ? 'ONE_WAY' : 'ROUND_TRIP',
    originId: first.originId,
    destinationId: first.destinationId,
    departureDate,
    returnNotBefore: legs[1] ? ticketCalendarDate(legs[1].departureAt) : null,
    services: ticketSelections.map((t, i) => ({
      clientKey: t.serviceClientKey,
      kind: 'FLIGHT',
      referenceId: t.offerId,
      titleSnapshot: t.carrierNameSnapshot + ' ' + t.serviceNumberSnapshot,
      metadata: {
        direction: t.direction,
        catalogSaleQuoteVersion: 1,
        catalogSaleQuoteCurrency: quotes[i]!.currencyCode,
        catalogSaleQuoteAmount: quotes[i]!.amount,
      },
    })),
    ticketSelections,
    passengers: person.map((p) => ({
      ...p,
      ageCategory: passengerAgeCategory(p.birthDate, departureDate),
      serviceClientKeys: ticketSelections.map((t) => t.serviceClientKey),
    })),
    priceComponents: publishedSaleTotals([{ prices: quotes }]).map((q) => ({
      ...q,
      type: 'BASE',
      title: 'قیمت فروش بلیت',
    })),
  };
}
export function netAgencyPrice(
  parts: SalesContractCreateRequest['priceComponents'],
  commission: AgencyCommissionSnapshot,
) {
  if (parts.some((p) => p.type !== 'BASE' || p.currencyCode !== 'IRR'))
    throw new BadRequestException('برای پرداخت، نرخ نهایی ریالی لازم است.');
  const gross = parts.reduce((s, p) => s.add(p.amount), new Prisma.Decimal(0));
  const net = gross.sub(commission.total);
  if (
    !net.isInteger() ||
    !net.isPositive() ||
    net.isZero() ||
    net.gte('10000000000000000')
  )
    throw new BadRequestException(
      'مبلغ قابل پرداخت باید عدد صحیح و مثبت ریالی باشد. نرخ قرارداد را بررسی کنید.',
    );
  return { gross: gross.toFixed(0), net: net.toFixed(0) };
}

@Injectable()
export class AgencyBookingPrice {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(SiteCommerceService) private readonly site: SiteCommerceService,
    @Inject(AgencyCommissionPublic)
    private readonly commissions: AgencyCommissionPublic,
    @Inject(CurrencyRateService)
    private readonly currency: Pick<CurrencyRateService, 'websiteSellRates'>,
  ) {}
  async catalog(p: AgencyPrincipal, actor: AuthenticatedActor) {
    const rows = (await this.site.catalog(p.site, actor, false, false, []))
      .data;
    const rates = validSellRates(
      rows.some(
        (r) =>
          'rooms' in r &&
          r.rooms?.some((room) =>
            room.prices.some((v) => v.currencyCode !== 'IRR'),
          ),
      )
        ? await this.currency.websiteSellRates()
        : [],
    );
    return rows
      .map((row) => product(row, rates))
      .filter((r) => r !== null)
      .sort((a, b) => a.outbound.departure.localeCompare(b.outbound.departure));
  }
  async calculate(
    p: AgencyPrincipal,
    selection: AgencySelection,
    actor: AuthenticatedActor,
  ): Promise<AgencyBookedQuote> {
    if (p.role === 'FINANCE') throw new ForbiddenException();
    validateAgencySelection(selection);
    const rows = (
      await this.site.catalog(p.site, actor, false, false, selection.productIds)
    ).data;
    const ordered = selection.productIds.map((id) =>
      rows.find((r) => r.id === id && enabled(r)),
    );
    const first = ordered[0];
    const people = selection.birthDates.map((birthDate, i) => ({
      birthDate,
      customerId: randomUUID(),
      displayNameSnapshot: 'مسافر ' + (i + 1),
    }));
    const buyerContact = {
      name: p.fullName,
      phone: p.mobile,
      address: 'نشانی محل کار',
      postalCode: '',
    };
    let input: SalesContractCreateRequest,
      passengers: PricedCommissionPassenger[],
      international: boolean,
      tourId: string | undefined;
    let exchange: AgencyExchange | undefined;
    let targetId: string | null = null;
    const prices: PackagePublishedSaleV1[] = [];
    let fareContext: PackagePublishedSaleV1[] = [];
    if (
      first &&
      'tour' in first &&
      first.tour &&
      selection.rooms &&
      ordered.length === 1
    ) {
      const tour = first.tour;
      international = tour.outbound.international;
      for (const room of selection.rooms) {
        const sale = first.rooms.find(
          (r) =>
            r.publicationId === room.publicationId &&
            r.roomCode === room.roomCode,
        );
        if (!sale) throw changed();
        prices.push(sale);
      }
      // Preserve the published components for the hold and use the exact same
      // locked rial prices for the sales contract and its subsequent replay.
      if (
        prices.some((room) => room.prices.some((v) => v.currencyCode !== 'IRR'))
      )
        exchange = requireAgencyRates(
          prices,
          await this.currency.websiteSellRates(),
        );
      const contracted = exchange ? agencyRialRooms(prices, exchange) : prices;
      const booking: DatedTourBooking = {
        publicationId: first.id,
        customerId: randomUUID(),
        buyerContact,
        passengers: people,
        rooms: selection.rooms,
        expectedTotals: publishedSaleTotals(contracted),
      };
      validateDatedTourBooking(booking);
      input = datedTourDraft(booking, tour, contracted);
      if (exchange) {
        const sold = input.services.find(
          (s) => s.metadata?.packagePublishedSale,
        );
        if (!sold) throw changed();
        const metadata = {
          ...sold.metadata,
          agencyExchange: JSON.stringify(exchange),
        };
        input.services = input.services.map((service) =>
          service === sold ? { ...service, metadata } : service,
        );
      }
      input.passengers = input.passengers.map((person) =>
        person.ageCategory === 'CHD' &&
        (hotelAgeOn(person.birthDate, input.hotelSelection!.checkInDate) ?? 6) <
          6
          ? {
              ...person,
              accommodationKind: 'CHILD_WITHOUT_BED',
              childAgeBand: 'AGE_2_6',
            }
          : person,
      );
      // Preserve comparable rates for the actual room(s). Resolving the
      // passenger split again after payment must not depend on later publications.
      fareContext = first.rooms.filter(
        (candidate) =>
          prices.some(
            (sale) =>
              candidate.publicationId === sale.publicationId &&
              candidate.hotelId === sale.hotelId &&
              candidate.roomCode !== sale.roomCode &&
              packageRoomIdentity(candidate.roomCode)?.roomTypeId ===
                packageRoomIdentity(sale.roomCode)?.roomTypeId,
          ) &&
          !prices.includes(candidate) &&
          (!exchange ||
            candidate.prices.every(
              (v) =>
                v.currencyCode === 'IRR' ||
                exchange?.parts.some(
                  (part) => part.currencyCode === v.currencyCode,
                ),
            )),
      );
      const fares = contractPassengerFares(input, prices, [
        ...prices,
        ...fareContext,
      ]);
      const source = await publishedAgencyBase(this.db.client, p.branchId, {
        departureId: tour.id,
        publicationIds: prices.map((r) => r.publicationId),
        hotelId: prices[0]!.hotelId,
        roomTypeName: prices[0]!.roomTypeName,
      });
      tourId = source.tourId;
      passengers = input.passengers.map((person, passengerIndex) => {
        const band = agencyBand(person, input.departureDate);
        const fare = fares[person.customerId];
        const room = selection.rooms!.findIndex((r) =>
          r.passengerIndexes.includes(passengerIndex),
        );
        const sale = prices[room]!;
        const kind = band === 'childNoBed' ? 'childWithoutBed' : band;
        const age = hotelAgeOn(person.birthDate, sale.checkIn);
        const matches = first.passengerRates.filter(
          (r) =>
            r.kind === kind &&
            r.hotelId === sale.hotelId &&
            r.roomTypeName === sale.roomTypeName &&
            r.checkIn === sale.checkIn &&
            r.checkOut === sale.checkOut &&
            (r.childAgeMin === undefined ||
              (age !== null && age >= r.childAgeMin)) &&
            (r.childAgeMaxExclusive === undefined ||
              (age !== null && age < r.childAgeMaxExclusive)),
        );
        // Zero-priced companions must not earn any commission. For rooms
        // without a unique split, only a published positive rate qualifies.
        const priced = fare
          ? fare.some((v) => new Prisma.Decimal(v.amount).gt(0))
          : band === 'adult' ||
            (matches.length > 0 &&
              matches.every((r) =>
                r.total.some((v) => new Prisma.Decimal(v.amount).gt(0)),
              ));
        return { passengerIndex, band, priced, base: source.base[band] };
      });
    } else {
      if (selection.rooms) throw changed();
      const legs = ordered.map((r) => {
        if (!r || !('flight' in r) || !r.flight) throw changed();
        return r.flight;
      });
      international = legs.some((l) => l.international);
      const day = ticketCalendarDate(legs[0]!.departureAt);
      if (!day) throw changed();
      const ages = people.map((person) =>
        passengerAgeCategory(person.birthDate, day),
      );
      const counts = {
        adults: ages.filter((a) => a === 'ADT').length,
        children: ages.filter((a) => a === 'CHD').length,
        infants: ages.filter((a) => a === 'INF').length,
      };
      const quotes = websiteFlightQuotes(
        legs[0]!,
        legs[1],
        counts.adults + counts.children,
        counts,
        true,
      );
      targetId = await this.site.ticketTarget(p.site, p.branchId);
      const original = legs.map(unadjustedTicket);
      const full = websiteFlightQuotes(
        original[0]!,
        original[1],
        counts.adults + counts.children,
        counts,
        true,
      );
      input = flightInput(legs, quotes, people, buyerContact);
      // The inventory hold checks the published destination fare (already net of
      // base commission). The contract shows the original total and one discount.
      input.priceComponents = publishedSaleTotals([{ prices: full }]).map(
        (q) => ({ ...q, type: 'BASE', title: 'قیمت فروش بلیت' }),
      );
      const bases = ticketAgencyBases(full, quotes, ages);
      passengers = input.passengers.map((person, passengerIndex) => ({
        passengerIndex,
        band: agencyBand(person, day),
        ...bases[passengerIndex]!,
      }));
    }
    const commission = await this.commissions.quote(
      p.organizationId,
      {
        tourId,
        departure: input.departureDate,
        destinationId: input.destinationId,
      },
      passengers,
    );
    const { gross, net } = netAgencyPrice(input.priceComponents, commission);
    if (commission.total !== '0')
      input.priceComponents = [
        ...input.priceComponents,
        {
          type: 'DISCOUNT',
          currencyCode: 'IRR',
          amount: commission.total,
          title: 'کمیسیون فروش آژانس',
        },
      ];
    try {
      validateSalesContract(input, true);
    } catch (e) {
      if (e instanceof SalesDomainError)
        throw new BadRequestException(e.message);
      throw e;
    }
    const quoteId = stableFingerprint([
      p.site,
      p.organizationId,
      p.signId,
      selection,
      commission,
      gross,
      net,
      targetId,
      input.ticketSelections,
      input.services,
      input.hotelSelection ?? null,
      ...(exchange ? [exchange, prices] : []),
    ]);
    return {
      quoteId,
      ...(exchange ? { exchange } : {}),
      commission,
      gross,
      net,
      international,
      prices,
      fareContext,
      targetId,
      input,
    };
  }
  async preview(
    p: AgencyPrincipal,
    selection: AgencySelection,
    actor: AuthenticatedActor,
  ) {
    const q = await this.calculate(p, selection, actor);
    return {
      quoteId: q.quoteId,
      exchange: q.exchange,
      gross: q.gross,
      commission: q.commission.total,
      net: q.net,
      international: q.international,
      passengers: q.input.passengers.map((person, i) => ({
        category: person.ageCategory,
        commission: String(
          q.commission.lines
            .filter((l) => l.passengerIndex === i)
            .reduce((n, l) => n + BigInt(l.base) + BigInt(l.extra), 0n),
        ),
      })),
    };
  }
}
