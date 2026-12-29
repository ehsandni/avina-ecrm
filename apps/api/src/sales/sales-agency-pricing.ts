import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import {
  parseAgencyRials,
  readPassengerDeductions,
  readPassengerTotalPrices,
  moneyUnits,
  type SalesContractCreateRequest,
  type SalesMoney,
  type AgencyCommissionSnapshot,
  type AgencyAmounts,
} from '@nora/contracts';
import {
  AgencyCommissionPublic,
  agencyBand,
} from '../b2b/agency-commission.public';
import { DatabaseService } from '../database/database.service';
import { MasterOrganizationDirectory } from '../master-data/master-organization-directory';
import { publishedAgencyBase } from '../package-pricing/agency-base.public';

type Fares = Record<string, readonly SalesMoney[]>;
const changed = () =>
  new ConflictException(
    'کمیسیون آژانس تغییر کرده است. مبلغ نهایی را دوباره بررسی کنید.',
  );
const isPriced = (fares?: readonly SalesMoney[]) =>
  !!fares?.some((f) => moneyUnits(f.amount) > 0n);
const baseRials = (amount: string) => {
  const raw = amount.replace(/\.0+$/, '');
  try {
    return parseAgencyRials(raw).toString();
  } catch {
    throw new BadRequestException('کمیسیون پایه باید مبلغ صحیح ریالی باشد.');
  }
};

/** The operator may enter the base for a standalone service. The grade and all
 * published package amounts are resolved again at submission, before charging. */
@Injectable()
export class SalesAgencyPricing {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(MasterOrganizationDirectory)
    private readonly directory: MasterOrganizationDirectory,
    @Inject(AgencyCommissionPublic)
    private readonly commissions: AgencyCommissionPublic,
  ) {}
  async calculate(
    input: SalesContractCreateRequest,
    branchId: string,
    organizationId: string | undefined,
    fares: Fares | undefined,
    submit: boolean,
  ) {
    const agency =
      organizationId && input.passengers.length
        ? await this.directory.agencyReference(organizationId)
        : null;
    if (!agency) {
      if (input.agencyPricing) throw changed();
      return null;
    }
    if (!agency.isActive)
      throw new BadRequestException('آژانس طرف حساب غیرفعال است.');
    const source = input.services.find((s) => s.metadata?.packagePublishedSale)
      ?.metadata?.packagePublishedSale;
    let base: AgencyAmounts | undefined, tourId: string | undefined;
    if (typeof source === 'string' && input.hotelSelection) {
      // Already checked by PackageTourPricingService.assertContractSale.
      const quote = JSON.parse(source) as {
        tourDepartureId: string;
        items: { publicationId: string }[];
      };
      const rates = await publishedAgencyBase(this.db.client, branchId, {
        departureId: quote.tourDepartureId,
        publicationIds: quote.items.map((i) => i.publicationId),
        hotelId: input.hotelSelection.hotelId,
        roomTypeName: input.hotelSelection.rooms?.[0]?.roomTypeNameSnapshot,
      });
      base = rates.base;
      tourId = rates.tourId;
    }
    const gross = readPassengerTotalPrices(input.services, input.passengers);
    const deductions = readPassengerDeductions(
      input.services,
      input.passengers,
    );
    const submitted = input.agencyPricing;
    if (
      submitted &&
      (!Array.isArray(submitted.lines) ||
        submitted.lines.some((l) => !l || typeof l.base !== 'string'))
    )
      throw changed();
    const passengers = input.passengers.map((p, passengerIndex) => {
      const band = agencyBand(p, input.departureDate);
      const manual = deductions[p.customerId]?.commission;
      const priced = base
        ? fares?.[p.customerId]
          ? isPriced(fares[p.customerId])
          : band === 'adult' || isPriced(p.agreedPrices)
        : isPriced(gross?.[p.customerId]);
      const raw = manual?.currencyCode === 'IRR' ? manual.amount : '0';
      const original = submit
        ? (submitted?.lines.find((l) => l.passengerIndex === passengerIndex)
            ?.base ?? raw)
        : raw;
      return {
        passengerIndex,
        band,
        priced,
        base: base?.[band] ?? baseRials(original),
      };
    });
    const result = await this.commissions.quote(
      agency.id,
      {
        departure: input.departureDate,
        tourId,
        destinationId: input.destinationId,
      },
      passengers,
    );
    if (submit) verifySalesAgencyDeductions(input, result, !!base);
    return result;
  }
}
export function verifySalesAgencyDeductions(
  input: SalesContractCreateRequest,
  expected: AgencyCommissionSnapshot,
  published: boolean,
) {
  if (
    (input.agencyPricing || expected.total !== '0') &&
    !isDeepStrictEqual(input.agencyPricing, expected)
  )
    throw changed();
  const discounts = input.priceComponents.filter(
    (p) =>
      p.type === 'DISCOUNT' &&
      p.currencyCode === 'IRR' &&
      ['کمیسیون فروش آژانس', 'کمیسیون فروش'].includes(p.title),
  );
  if (
    discounts.length !== (published && expected.total !== '0' ? 1 : 0) ||
    discounts.some((p) => moneyUnits(p.amount) !== moneyUnits(expected.total))
  )
    throw changed();
  if (published) return;
  const deductions = readPassengerDeductions(input.services, input.passengers);
  for (const [i, p] of input.passengers.entries()) {
    const amount = deductions[p.customerId]?.commission;
    const line = expected.lines.find((l) => l.passengerIndex === i);
    const total = line
      ? parseAgencyRials(line.base) + parseAgencyRials(line.extra)
      : 0n;
    if (
      moneyUnits(amount?.currencyCode === 'IRR' ? amount.amount : '0') !==
      moneyUnits(total.toString())
    )
      throw changed();
  }
}
