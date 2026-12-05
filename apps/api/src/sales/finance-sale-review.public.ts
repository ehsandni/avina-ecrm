import { captureReviewedPosting } from '../finance/accounting/daily-posting-source';
import { reviewReason } from '../finance/operations/validate-source-review';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  FinanceInboxItemV1,
  FinanceReviewCommandV1,
  FinanceReviewDecision,
  FinanceSourceDecisionV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { ContractCompanyScope } from './contract-company-scope.public';
import { calculateSalesBalances } from './sales.domain';
import {
  FinanceFiscalStorage,
  assertFinanceFiscalWrite,
} from '../finance/fiscal-context/finance-fiscal-storage';

const actionName = 'finance.sale.review';
const select = {
  id: true,
  contractNumber: true,
  version: true,
  branchId: true,
  legalEntityId: true,
  legalEntity: { select: { persianName: true } },
  websiteOrder: { select: { siteCode: true } },
  confirmedAt: true,
  status: true,
  settlementStatus: true,
  customerId: true,
  payerCustomerId: true,
  customerNameSnapshot: true,
  assignedUserId: true,
  ownerUserId: true,
  originId: true,
  destinationId: true,
  tripType: true,
  departureDate: true,
  returnNotBefore: true,
  paymentTerms: true,
  fxRate: true,
  passengers: {
    orderBy: { customerId: 'asc' },
    select: {
      customerId: true,
      ageCategory: true,
      agreedPrices: {
        orderBy: { currencyCode: 'asc' },
        select: { amount: true, currencyCode: true },
      },
    },
  },
  services: {
    orderBy: { clientKey: 'asc' },
    select: {
      clientKey: true,
      kind: true,
      referenceId: true,
      titleSnapshot: true,
      pricing: true,
      allocations: {
        orderBy: { passengerId: 'asc' },
        select: { passengerId: true },
      },
    },
  },
  priceComponents: {
    orderBy: { id: 'asc' },
    select: { type: true, title: true, amount: true, currencyCode: true },
  },
  auditEvents: {
    where: { action: actionName },
    orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      actorUserId: true,
      occurredAt: true,
      reason: true,
      afterSnapshot: true,
    },
  },
} satisfies Prisma.SalesContractSelect;
type Row = Prisma.SalesContractGetPayload<{ select: typeof select }>;
const grants = {
  APPROVE: 'finance.sale.approve',
  REJECT: 'finance.sale.reject',
  CORRECTION_REQUIRED: 'finance.review.return',
} as const;
const states = {
  APPROVE: 'APPROVED',
  REJECT: 'REJECTED',
  CORRECTION_REQUIRED: 'CORRECTION_REQUIRED',
} as const;
function facts(row: Row) {
  const prices = row.priceComponents.map((p) => ({
    ...p,
    amount: p.amount.toString(),
  }));
  const totals = calculateSalesBalances(prices, []).map(
    ({ amount, currencyCode }) => ({ amount, currencyCode }),
  );
  const snapshot = {
    contractId: row.id,
    issuerId: row.legalEntityId,
    branchId: row.branchId,
    customerId: row.customerId,
    payerId: row.payerCustomerId,
    salespersonId: row.assignedUserId,
    site: row.websiteOrder?.siteCode ?? null,
    prices,
    commercialTermsHash: createHash('sha256')
      .update(
        JSON.stringify([
          row.originId,
          row.destinationId,
          row.tripType,
          row.departureDate,
          row.returnNotBefore,
          row.paymentTerms,
          row.fxRate,
          row.passengers,
          row.services,
        ]),
      )
      .digest('hex'),
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
  };
  return {
    totals,
    snapshot,
    fingerprint: createHash('sha256')
      .update(JSON.stringify(snapshot))
      .digest('hex'),
  };
}
function decisions(row: Row, bookId: string | null) {
  return row.auditEvents
    .flatMap((event) => {
      const s = event.afterSnapshot as {
        action: FinanceReviewDecision;
        sourceVersion: number;
        financeVersion: number;
        fingerprint: string;
        bookId: string | null;
      } | null;
      if (!s || s.bookId !== bookId || !Object.hasOwn(grants, s.action))
        return [];
      return [
        {
          id: event.id,
          actorId: event.actorUserId,
          decidedAt: event.occurredAt.toISOString(),
          reason: event.reason,
          sourceVersion: s.sourceVersion,
          financeVersion: s.financeVersion,
          action: s.action,
          fingerprint: s.fingerprint,
        },
      ];
    })
    .sort((a, b) => a.financeVersion - b.financeVersion);
}
export async function assertCurrentApprovedSale(
  tx: Prisma.TransactionClient,
  contractId: string,
  bookId: string,
  decisionId: string,
) {
  const row = await tx.salesContract.findUnique({
    where: { id: contractId },
    select,
  });
  const latest = row && decisions(row, bookId).at(-1);
  if (
    !row ||
    row.status === 'CANCELLED' ||
    latest?.id !== decisionId ||
    latest.action !== 'APPROVE' ||
    latest.fingerprint !== facts(row).fingerprint
  )
    throw new ConflictException('نسخه فروش تأییدشده تغییر کرده است.');
}
@Injectable()
export class SalesFinanceReview {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(ContractCompanyScope)
    private readonly companies: ContractCompanyScope,
  ) {}
  private fiscal = new FinanceFiscalStorage();
  private async where(
    actor: AuthenticatedActor,
  ): Promise<Prisma.SalesContractWhereInput> {
    if (!actor.permissions.includes('finance.read'))
      throw new ForbiddenException();
    const range = this.fiscal.range();
    return {
      AND: [
        await this.companies.where(actor, false, 'financeHiddenAt'),
        {
          branchId: { in: actor.branchIds },
          confirmedAt: range ?? { not: null },
          OR: [
            {
              status: 'CANCELLED',
              paymentTerms: { path: ['version'], equals: 2 },
            },
            {
              status: {
                in: [
                  'CONFIRMED',
                  'SENT_TO_RESERVATIONS',
                  'IN_PROGRESS',
                  'COMPLETED',
                ],
              },
            },
          ],
        },
      ],
    };
  }
  private present(row: Row): FinanceInboxItemV1 {
    const scope = this.fiscal.current(),
      bookId = scope?.bookId ?? null;
    const { fingerprint, totals } = facts(row);
    const history = decisions(row, bookId),
      latest = history.at(-1);
    const status =
      latest &&
      latest.fingerprint === fingerprint &&
      (latest.action === 'APPROVE' || latest.sourceVersion === row.version)
        ? states[latest.action]
        : 'NEW';
    return {
      version: 1,
      id: 'sale:' + row.id,
      kind: 'SALE_REVIEW',
      source: 'SALES',
      direction: 'NON_CASH',
      sourceReference: row.id,
      sourceContextReference: row.id,
      contractReference: row.contractNumber,
      branchReference: row.branchId,
      sourceVersion: row.version,
      financeVersion: latest?.financeVersion ?? 0,
      title: 'بررسی فروش قرارداد ' + row.contractNumber,
      partyDisplaySnapshot: row.customerNameSnapshot,
      description: row.websiteOrder
        ? 'فروش سایت ' + row.websiteOrder.siteCode
        : 'فروش ثبت‌شده در قرارداد',
      settlement: null,
      amount:
        totals.length === 1 && !totals[0]!.amount.startsWith('-')
          ? totals[0]!
          : null,
      createdAt: row.confirmedAt!.toISOString(),
      dueAt: null,
      requesterDisplaySnapshot: null,
      origin: 'PERSISTED_SOURCE',
      status,
      saleReview: {
        ...((row.paymentTerms as { version?: number } | null)?.version === 2
          ? { workflowVersion: 2 as const }
          : {}),
        issuerId: row.legalEntityId,
        issuerName: row.legalEntity?.persianName ?? null,
        financialCompany: scope?.company?.title ?? null,
        bookId,
        site: row.websiteOrder?.siteCode ?? null,
        customerId: row.customerId,
        payerId: row.payerCustomerId,
        salespersonId: row.assignedUserId,
        sourceStatus: row.status,
        settlementStatus: row.settlementStatus,
        totals,
        decisions: history.map(
          ({
            id,
            actorId,
            decidedAt,
            reason,
            sourceVersion,
            financeVersion,
            action,
          }): FinanceSourceDecisionV1 => ({
            id,
            actorId,
            decidedAt,
            reason,
            sourceVersion,
            financeVersion,
            action,
          }),
        ),
      },
    };
  }
  async list(actor: AuthenticatedActor) {
    const rows = await this.db.client.salesContract.findMany({
      where: await this.where(actor),
      select,
    });
    return rows.map((row) => this.present(row));
  }
  async decide(
    id: string,
    input: FinanceReviewCommandV1,
    actor: AuthenticatedActor,
  ) {
    const reason = reviewReason(input, actor, grants);
    const where = await this.where(actor);
    const scope = this.fiscal.current();
    if (
      !scope ||
      scope.actorId !== actor.userId ||
      scope.isAggregate ||
      !scope.bookId ||
      !scope.company ||
      !scope.period
    )
      throw new ConflictException('شرکت، دفتر و سال مالی را انتخاب کنید.');
    const { bookId, period, company } = scope;
    return this.db.client.$transaction(async (tx) => {
      const key = 'finance.sale.review:' + input.operationId;
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))::text`;
      await tx.$queryRaw`SELECT id FROM sales_contracts WHERE id=${id}::uuid FOR UPDATE`;
      const row = await tx.salesContract.findFirst({
        where: { AND: [where, { id }] },
        select,
      });
      if (!row)
        throw new NotFoundException(
          'فروش در شرکت، شعبه و سال مالی انتخاب‌شده یافت نشد.',
        );
      const signature = createHash('sha256')
        .update(
          JSON.stringify([
            id,
            actor.userId,
            bookId,
            period.id,
            input.action,
            input.sourceVersion,
            input.expectedFinanceVersion,
            reason,
          ]),
        )
        .digest('hex');
      const previous = await tx.salesContractAuditEvent.findUnique({
        where: { id: input.operationId },
        select: { contractId: true, action: true, afterSnapshot: true },
      });
      if (previous) {
        const recorded = previous.afterSnapshot as {
          signature?: string;
          financeVersion?: number;
        } | null;
        if (
          previous.action !== actionName ||
          previous.contractId !== id ||
          recorded?.signature !== signature
        )
          throw new ConflictException(
            'شناسه عملیات قبلاً برای تصمیم دیگری ثبت شده است.',
          );
        return {
          id: input.operationId,
          financeVersion: recorded.financeVersion,
          status: states[input.action],
        };
      }
      await assertFinanceFiscalWrite(tx, row.confirmedAt!);
      const current = this.present(row);
      if (
        row.version !== input.sourceVersion ||
        current.financeVersion !== input.expectedFinanceVersion ||
        current.status !== 'NEW'
      )
        throw new ConflictException(
          'نسخه یا وضعیت فروش تغییر کرده است. کارتابل را به‌روز کنید.',
        );
      const { totals, snapshot, fingerprint } = facts(row);
      if (
        input.action === 'APPROVE' &&
        (!row.legalEntityId ||
          !totals.length ||
          totals.some(
            (t) => !/^\d+(?:\.\d+)?$/.test(t.amount) || !/[1-9]/.test(t.amount),
          ))
      )
        throw new BadRequestException(
          'مبلغ و ارز معتبر و صادرکننده فروش لازم است.',
        );
      const financeVersion = input.expectedFinanceVersion + 1;
      await tx.salesContractAuditEvent.create({
        data: {
          id: input.operationId,
          action: actionName,
          outcome: 'SUCCESS',
          actorUserId: actor.userId,
          actorBranchId: row.branchId,
          contractId: id,
          reason,
          beforeSnapshot: {
            status: current.status,
            financeVersion: current.financeVersion ?? 0,
          },
          afterSnapshot: {
            status: states[input.action],
            permission: grants[input.action],
            assignedRoleIds: actor.assignedRoleIds ?? null,
            action: input.action,
            sourceVersion: row.version,
            financeVersion,
            signature,
            fingerprint,
            bookId,
            periodId: period.id,
            financialCompanyId: company.id,
            source: snapshot,
            totals,
          },
        },
      });
      if (input.action === 'APPROVE')
        for (const total of totals) {
          await captureReviewedPosting(
            tx,
            {
              kind: 'SALES_CONTRACT_CONFIRMED',
              bookId,
              periodId: period.id,
              branchId: row.branchId,
              contractId: id,
              saleDecisionId: input.operationId,
              sourceVersion: String(row.version),
              occurredAt: row.confirmedAt!,
              amount: new Prisma.Decimal(total.amount),
              currency: total.currencyCode,
              facts: {
                ...snapshot,
                source: 'SALES',
                subtype:
                  (row.paymentTerms as { mode?: string } | null)?.mode ?? null,
                trackingNumber: row.contractNumber,
                partyId: row.payerCustomerId,
              },
            },
            id,
          );
        }
      return {
        id: input.operationId,
        financeVersion,
        status: states[input.action],
      };
    });
  }
}
