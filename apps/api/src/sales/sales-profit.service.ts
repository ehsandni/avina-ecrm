import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import { SalesService } from './sales.service';
import { ReservationsPublicService } from '../reservations/reservations-public.service';
import { FinanceTicketCostService } from '../finance/ticket-cost/finance-ticket-cost.service';
import { PackageTourPricingService } from '../package-pricing/package-tour-pricing.service';
import { listProfit } from './sales-list-profit.service';
import { compareProfit } from './compare-profit';
import { contractProfit } from './sales-profit';

@Injectable()
export class SalesProfitService {
  constructor(
    @Inject(SalesService) private readonly sales: SalesService,
    @Inject(ReservationsPublicService)
    private readonly reservations: ReservationsPublicService,
    @Inject(FinanceTicketCostService)
    private readonly finance: FinanceTicketCostService,
    @Inject(PackageTourPricingService)
    private readonly pricing: PackageTourPricingService,
  ) {}
  async detail(id: string, actor: AuthenticatedActor) {
    if (!actor.permissions.includes('finance.read'))
      throw new ForbiddenException(
        'مجوز مشاهده هزینه و سود قرارداد وجود ندارد.',
      );
    const { data: contract } = await this.sales.detailForProfit(id, actor);
    if (!actor.branchIds.includes(contract.branchId))
      throw new ForbiddenException('شعبه قرارداد در دسترس نیست.');
    const cutoff = new Date(contract.confirmedAt ?? contract.createdAt);
    const { branchId } = contract;
    const [intake, tickets, hotels, insurance] = await Promise.all([
      this.reservations.contractPurchaseContext(id, branchId),
      this.finance.recordedCostContext(
        contract.ticketSelections.map((s) => s.offerId),
        branchId,
        cutoff,
      ),
      this.pricing.contractHotelCosts([contract], branchId),
      this.reservations.insuranceCosts([contract], branchId, cutoff),
    ]);
    const policies = insurance.get(id);
    const actual = contractProfit(
      contract,
      intake,
      tickets.costs,
      tickets.companyIds,
      policies,
    );
    // Never let an invoice or a later ticket revision fill a gap in the original quote.
    const original = contractProfit(
      contract,
      null,
      tickets.originalCosts,
      tickets.companyIds,
    );
    const { forecast } = listProfit(
      contract,
      original,
      hotels.get(id),
      policies,
    );
    return { data: compareProfit(actual, forecast) };
  }
}
