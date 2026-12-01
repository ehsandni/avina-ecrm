import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  canViewScreen,
  type AuthenticatedActor,
  type SalesReservationRequestV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { boundedSource } from '../common/report-source';
import { DatabaseService } from '../database/database.service';
import { AuthGuard } from '../iam/auth.guard';
import { IamService } from '../iam/iam.service';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { LegalEntitiesService } from '../legal-entities/legal-entities.service';
import {
  documentSalesScope,
  readIssuedDocumentContracts,
} from '../sales/issued-document-scope.public';
import { issuedRows } from './issued-ticket-report';
import {
  readVoucherCoverage,
  stayVoucherStatus,
} from './voucher-coverage.public';

type Contracts = Awaited<ReturnType<typeof readIssuedDocumentContracts>>;
type Kind = 'tickets' | 'vouchers';
type ReportRow = {
  id: string;
  label: string;
  branch: string;
  contractId: string;
  company: Contracts[number]['company'];
};
type Ticket = Parameters<typeof issuedRows>[0] & {
  intake: { contractId: string; branchId: string; snapshot: Prisma.JsonValue };
};

export function issuedTicketEvidence(contracts: Contracts, tickets: Ticket[]) {
  const byContract = new Map(contracts.map((c) => [c.id, c]));
  const rows: ReportRow[] = [];
  const unresolved = new Set<string>();
  for (const ticket of tickets) {
    const contract = byContract.get(ticket.intake.contractId);
    if (!contract || contract.branchId !== ticket.intake.branchId)
      throw new ForbiddenException();
    // Issuance is historical. A booking's current supplier status cannot void a passenger's individual leg.
    const segments = issuedRows(
      ticket,
      ticket.intake.snapshot as unknown as SalesReservationRequestV1,
      false,
    );
    if (!segments.length) unresolved.add(contract.id);
    for (const segment of segments) {
      rows.push({
        id: segment.id,
        label:
          ticket.number +
          ' — ' +
          (segment.direction === 'OUTBOUND' ? 'رفت' : 'برگشت') +
          ' — ' +
          contract.contractNumber,
        branch: ticket.intake.branchId,
        contractId: contract.id,
        company: contract.company,
      });
    }
  }
  return {
    rows: boundedSource(rows),
    unknownStays: 0,
    unknownCases: unresolved.size,
  };
}

export function issuedVoucherEvidence(
  contracts: Contracts,
  evidence: Awaited<ReturnType<typeof readVoucherCoverage>>,
) {
  const byContract = new Map(evidence.map((e) => [e.contractId, e]));
  const rows: ReportRow[] = [];
  let unknownStays = 0;
  let unknownCases = 0;
  for (const contract of contracts) {
    const e = byContract.get(contract.id);
    if (
      !e ||
      e.branchId !== contract.branchId ||
      e.supplierStatus === 'CANCELLED'
    )
      continue;
    if (
      !contract.stays.length &&
      (e.issued === 'true' || contract.hotelService)
    ) {
      unknownCases++;
      continue;
    }
    for (const stay of contract.stays) {
      const state = stayVoucherStatus(stay, e);
      if (state === 'unknown' || (contract.floating && state === 'missing'))
        unknownStays++;
      if (state !== 'issued') continue;
      rows.push({
        id: e.intakeId + ':' + stay.key,
        label: contract.contractNumber + ' — ' + stay.hotelName,
        branch: contract.branchId,
        contractId: contract.id,
        company: contract.company,
      });
    }
  }
  return { rows: boundedSource(rows), unknownStays, unknownCases };
}

@Controller('reservations/reports')
@UseGuards(AuthGuard)
export class IssuedDocumentReportController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(IamService) private readonly iam: IamService,
    @Inject(LegalEntitiesService)
    private readonly entities: LegalEntitiesService,
  ) {}

  private async scope(actor: AuthenticatedActor, kind: Kind) {
    if (
      !actor.permissions.includes('reservations.read') ||
      !canViewScreen(actor.permissions, 'sales.home') ||
      !canViewScreen(actor.permissions, 'reservations.home') ||
      (kind === 'tickets' &&
        !canViewScreen(actor.permissions, 'ticket-catalog.tab.issued'))
    )
      throw new ForbiddenException();
    const sales = documentSalesScope(actor);
    const { data } = await this.entities.current(actor);
    if (
      data.isAggregate
        ? !actor.permissions.includes('legal-entity.aggregate.read')
        : !data.legalEntity
    )
      throw new ForbiddenException();
    return { companyId: data.isAggregate ? null : data.legalEntity!.id, sales };
  }

  @Get('issued-documents')
  @Header('Cache-Control', 'private, no-store')
  async report(@Query('kind') kind: Kind, @Req() req: AuthenticatedRequest) {
    if (kind !== 'tickets' && kind !== 'vouchers')
      throw new BadRequestException();
    const actor = req.actor;
    const scope = await this.scope(actor, kind);
    const result = await this.database.client.$transaction(
      async (tx) => {
        const contracts = await readIssuedDocumentContracts(
          tx,
          actor,
          scope.companyId,
          kind === 'vouchers',
        );
        const ids = contracts.map((c) => c.id);
        const observedAt = (
          await tx.$queryRaw<
            { at: Date }[]
          >`SELECT transaction_timestamp() AS at`
        )[0]!.at.toISOString();
        const evidence =
          kind === 'vouchers'
            ? issuedVoucherEvidence(
                contracts,
                await readVoucherCoverage(tx, ids),
              )
            : issuedTicketEvidence(
                contracts,
                boundedSource(
                  await tx.reservationTicketDocument.findMany({
                    where: {
                      intake: {
                        contractId: { in: ids },
                        branchId: { in: actor.branchIds },
                      },
                    },
                    select: {
                      id: true,
                      number: true,
                      customerId: true,
                      source: true,
                      issuedAt: true,
                      intake: {
                        select: {
                          contractId: true,
                          branchId: true,
                          snapshot: true,
                        },
                      },
                    },
                    orderBy: { id: 'asc' },
                    take: 10001,
                  }),
                ),
              );
        return {
          version: 1,
          kind,
          observedAt,
          total: evidence.rows.length,
          ...evidence,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const current = await this.iam.authenticateSessionReferenceV1(
      actor.userId,
      actor.sessionId,
    );
    const fresh = await this.scope(current, kind);
    if (
      scope.companyId !== fresh.companyId ||
      scope.sales !== fresh.sales ||
      actor.branchIds.some((id) => !current.branchIds.includes(id))
    )
      throw new ForbiddenException();
    return result;
  }
}
