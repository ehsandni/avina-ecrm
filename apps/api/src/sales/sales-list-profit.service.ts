import { Inject, Injectable } from '@nestjs/common';
import {
  canViewSalesListProfit,
  moneyDecimal,
  moneyUnits,
  type AuthenticatedActor,
  type SalesContractDetail,
  type SalesContractProfitV1,
  type SalesListProfit,
  type SalesMoney,
} from '@nora/contracts';
import { ReservationsPublicService } from '../reservations/reservations-public.service';
import { FinanceTicketCostService } from '../finance/ticket-cost/finance-ticket-cost.service';
import { PackageTourPricingService } from '../package-pricing/package-tour-pricing.service';
import { contractProfit, type InsuranceCosts } from './sales-profit';

export function listProfit(
  contract: SalesContractDetail,
  result: SalesContractProfitV1,
  hotelPackage?: readonly SalesMoney[],
  insurance?: InsuranceCosts,
): SalesListProfit {
  const unknown = { forecast: null, actual: null };
  if (!contract.priceComponents.length || !contract.servicesDetail.length)
    return unknown;
  const actual = result.complete
    ? result.totals.map(({ currencyCode, profitAmount }) => ({
        currencyCode,
        amount: profitAmount!,
      }))
    : null;
  const hasHotel = contract.servicesDetail.some(
    (service) => service.kind === 'HOTEL',
  );
  // A standalone hotel has no published baseline, even after its invoice arrives.
  if (hasHotel && !hotelPackage?.length) return { ...unknown, actual };
  const replaced = new Set<string>();
  const estimates: SalesMoney[] = [];
  if (hasHotel && hotelPackage?.length) {
    // Stay rates cover the entire stay including transfer, also for combined hotels.
    estimates.push(...hotelPackage);
    for (const service of contract.servicesDetail)
      if (service.kind === 'HOTEL' || service.kind === 'TRANSFER')
        replaced.add(service.clientKey);
    for (const key of [
      ...result.missingServiceKeys,
      ...result.costs.flatMap((cost) => cost.serviceClientKeys),
    ])
      if (key.startsWith('hotel-stay:') || key.startsWith('hotel-transfer:'))
        replaced.add(key);
  }
  for (const [key, { quoted }] of insurance ?? []) {
    if (!quoted.length) continue;
    estimates.push(...quoted);
    replaced.add(key);
  }
  if (!replaced.size) return { actual, forecast: actual };
  if (result.missingServiceKeys.some((key) => !replaced.has(key)))
    return { ...unknown, actual };
  const totals = new Map(
    result.totals
      .filter((row) =>
        contract.priceComponents.some(
          (price) => price.currencyCode === row.currencyCode,
        ),
      )
      .map((row) => [row.currencyCode, moneyUnits(row.salesAmount)]),
  );
  for (const cost of result.costs) {
    // An indivisible purchase spanning estimated and other services cannot be apportioned.
    const keys = cost.serviceClientKeys.filter(
      (key) => key !== 'contract-total-purchase',
    );
    if (keys.some((key) => replaced.has(key))) {
      if (!keys.every((key) => replaced.has(key)))
        return { ...unknown, actual };
      continue;
    }
    estimates.push(cost);
  }
  for (const cost of estimates)
    totals.set(
      cost.currencyCode,
      (totals.get(cost.currencyCode) ?? 0n) - moneyUnits(cost.amount),
    );
  return {
    actual,
    forecast: [...totals].map(([currencyCode, units]) => ({
      currencyCode,
      amount: moneyDecimal(units),
    })),
  };
}

@Injectable()
export class SalesListProfitService {
  constructor(
    @Inject(ReservationsPublicService)
    private readonly reservations: ReservationsPublicService,
    @Inject(FinanceTicketCostService)
    private readonly finance: FinanceTicketCostService,
    @Inject(PackageTourPricingService)
    private readonly pricing: PackageTourPricingService,
  ) {}

  async forPage(
    contracts: readonly SalesContractDetail[],
    actor: AuthenticatedActor,
  ) {
    const profits = new Map<string, SalesListProfit>();
    if (!canViewSalesListProfit(actor.permissions)) return profits;
    const groups = new Map<string, SalesContractDetail[]>();
    for (const contract of contracts) {
      if (
        !actor.branchIds.includes(contract.branchId) ||
        contract.status === 'CANCELLED'
      )
        continue;
      const group = groups.get(contract.branchId) ?? [];
      group.push(contract);
      groups.set(contract.branchId, group);
    }
    for (const [branchId, group] of groups) {
      const offerIds = [
        ...new Set(
          group.flatMap((c) => c.ticketSelections.map((t) => t.offerId)),
        ),
      ];
      const [intakes, insurance, tickets, hotel] = await Promise.all([
        this.reservations.contractPurchaseContexts(
          group.map((c) => c.id),
          branchId,
        ),
        this.reservations.insuranceCosts(group, branchId),
        this.finance.recordedCostContext(offerIds, branchId),
        this.pricing.contractHotelCosts(group, branchId),
      ]);
      const costs = new Map(tickets.costs.map((cost) => [cost.offerId, cost]));
      const company = new Set(tickets.companyIds);
      for (const c of group) {
        const policies = insurance.get(c.id);
        const ids = c.ticketSelections.map((selection) => selection.offerId);
        const actual = contractProfit(
          c,
          intakes.get(c.id) ?? null,
          ids.flatMap((id) => costs.get(id) ?? []),
          ids.filter((id) => company.has(id)),
          policies,
        );
        profits.set(c.id, listProfit(c, actual, hotel.get(c.id), policies));
      }
    }
    return profits;
  }
}
