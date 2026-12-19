import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type {
  AuthenticatedActor,
  FinanceInboxItemV1,
  FinanceReviewCommandV1,
  FinanceReviewDecision,
  FinanceSourceDecisionV1,
} from '@nora/contracts';
import { Prisma, type DatabaseClient } from '@nora/database';
import {
  ensurePurchasePayable,
  isNewAccountingSource,
} from '../accounting/financial-event.public';
import { captureReviewedPosting } from '../accounting/daily-posting-source';
import { servicePurchaseReviewSource } from '../../reservations/bank-obligation.public';
import {
  bankContractVisible,
  visiblePurchaseContracts,
} from '../../sales/finance-bank-contract.public';
import {
  assertFinanceFiscalWrite,
  currentFinanceFiscalRequest,
  financeIssuerIds,
} from '../fiscal-context/finance-fiscal-storage';
import { ticketBookWhere } from '../ticket-cost/ticket-book-scope';
import { reviewReason } from './validate-source-review';

type SourceType = NonNullable<
  FinanceInboxItemV1['purchaseReview']
>['sourceType'];
const grants = {
  APPROVE: 'finance.purchase.approve',
  REJECT: 'finance.purchase.reject',
  CORRECTION_REQUIRED: 'finance.review.return',
} as const;
const states = {
  APPROVE: 'APPROVED',
  REJECT: 'REJECTED',
  CORRECTION_REQUIRED: 'CORRECTION_REQUIRED',
} as const;

async function sourceFacts(
  tx: Prisma.TransactionClient,
  type: SourceType,
  id: string,
  actor: AuthenticatedActor,
) {
  if (type === 'SERVICE') {
    const row = await servicePurchaseReviewSource(tx, id, actor.branchIds);
    if (
      !row ||
      !(await bankContractVisible(
        tx,
        row.intake.contractId,
        row.intake.branchId,
        financeIssuerIds() ?? [],
      ))
    )
      throw new NotFoundException();
    return {
      branchId: row.intake.branchId,
      assignedBook: true,
      partyId: row.supplierBrokerId ?? row.supplierOrganizationId ?? id,
      creator: row.actorUserId,
      title: row.serviceTitleSnapshot,
      party: row.supplierNameSnapshot,
      amount: row.amount,
      currency: row.currencyCode,
      sourceDate: row.createdAt,
      version: row.version,
      reference: row.intake.contractId,
      superseded: row.superseded,
    };
  }
  const cost = await tx.financeTicketPurchaseCostRevision.findFirst({
    where: { ...ticketBookWhere(), id, branchId: { in: actor.branchIds } },
    include: {
      request: { select: { title: true, supplierDisplaySnapshot: true } },
    },
  });
  if (!cost) throw new NotFoundException();
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${cost.requestId},0))::text`;
  const latest = await tx.financeTicketPurchaseCostRevision.findFirst({
    where: { requestId: cost.requestId },
    orderBy: { version: 'desc' },
    select: { id: true },
  });
  return {
    branchId: cost.branchId,
    assignedBook: !!cost.bookId,
    partyId: cost.requestId,
    creator: cost.actorUserId,
    title: cost.request.title,
    party: cost.request.supplierDisplaySnapshot,
    amount: cost.invoiceAmount,
    currency: cost.currencyCode,
    sourceDate: cost.createdAt,
    version: cost.version,
    reference: cost.requestId,
    superseded: latest?.id !== cost.id,
  };
}

/** The owner purchase is immutable. Corrections produce a new source that needs its own review. */
export async function decidePurchase(
  db: DatabaseClient,
  type: SourceType,
  id: string,
  input: FinanceReviewCommandV1,
  actor: AuthenticatedActor,
) {
  if (type !== 'SERVICE' && type !== 'TICKET')
    throw new BadRequestException('نوع خرید معتبر نیست.');
  if (!actor.permissions.includes('finance.read'))
    throw new ForbiddenException();
  const reason = reviewReason(input, actor, grants);
  const scope = currentFinanceFiscalRequest();
  if (
    !scope ||
    scope.actorId !== actor.userId ||
    scope.isAggregate ||
    !scope.period ||
    !scope.bookId ||
    !scope.company
  )
    throw new ConflictException('دفتر و دوره مالی شرکت لازم است.');
  const { bookId, period, company } = scope;
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        type,
        id,
        bookId,
        period.id,
        actor.userId,
        input.action,
        input.sourceVersion,
        input.expectedFinanceVersion,
        reason,
      ]),
    )
    .digest('hex');
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'purchase-review-command:' + input.operationId},0))::text`;
    const facts = await sourceFacts(tx, type, id, actor);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'bank-obligation:' + id},0))::text`;
    const prior = await tx.financeOperationalRevision.findUnique({
      where: { id: input.operationId },
    });
    if (prior) {
      if (prior.fingerprint !== fingerprint)
        throw new ConflictException(
          'این شناسه برای تصمیم دیگری استفاده شده است.',
        );
      return {
        id: prior.id,
        requestId: prior.requestId,
        status: prior.toStatus,
        financeVersion: prior.version,
      };
    }
    if (
      facts.superseded ||
      input.sourceVersion !== facts.version ||
      input.expectedFinanceVersion !== 0
    )
      throw new ConflictException('نسخه خرید یا تصمیم مالی تغییر کرده است.');
    const source =
      type === 'SERVICE' ? { servicePurchaseId: id } : { ticketCostId: id };
    if (
      await tx.financeOperationalRequest.findUnique({
        where: source,
        select: { id: true },
      })
    )
      throw new ConflictException('تصمیم این نسخه از خرید قبلاً ثبت شده است.');
    await assertFinanceFiscalWrite(tx, facts.sourceDate);
    const status = states[input.action];
    const request = await tx.financeOperationalRequest.create({
      data: {
        ...source,
        id: randomUUID(),
        kind: 'PURCHASE_REVIEW',
        branchId: facts.branchId,
        requesterId: facts.creator,
        fiscalPeriodId: period.id,
        title: facts.title.slice(0, 200),
        party: facts.party ?? '',
        description: facts.title,
        reference: facts.reference,
        amount: facts.amount,
        currencyCode: facts.currency,
        sourceVersion: facts.version,
        dueAt: null,
        status,
        version: 1,
        createFingerprint: fingerprint,
        revisions: {
          create: {
            id: input.operationId,
            actorId: actor.userId,
            version: 1,
            action: input.action,
            fromStatus: 'NEW',
            toStatus: status,
            reason: reason ?? '',
            fingerprint,
            snapshot: {
              sourceId: id,
              sourceType: type,
              sourceVersion: facts.version,
              contractId: type === 'SERVICE' ? facts.reference : null,
              bookId,
              periodId: period.id,
              financialCompanyId: company.id,
              branchId: facts.branchId,
              permission: grants[input.action],
              assignedRoleIds: actor.assignedRoleIds ?? null,
            },
            remainingAmount: facts.amount,
          },
        },
      },
    });
    if (input.action === 'APPROVE') {
      await captureReviewedPosting(
        tx,
        {
          kind: type === 'SERVICE' ? 'RESERVATION_PAYABLE' : 'TICKET_PAYABLE',
          bookId,
          periodId: period.id,
          branchId: facts.branchId,
          decisionId: input.operationId,
          contractId: type === 'SERVICE' ? facts.reference : null,
          amount: new Prisma.Decimal(facts.amount),
          currency: facts.currency,
          sourceVersion: String(facts.version),
          occurredAt: facts.sourceDate,
          facts: {
            source: type === 'SERVICE' ? 'RESERVATIONS' : 'TICKET',
            subtype: type,
            sourceId: id,
            requestId: request.id,
            party: facts.party,
            reference: facts.reference,
          },
        },
        id,
      );
      // Older designations can authorize review without owning a ledger. Never guess a book.
      if (
        facts.assignedBook &&
        (await isNewAccountingSource(tx, facts.sourceDate))
      )
        await capturePayable(tx, type, id, actor.userId, facts);
    }
    return {
      id: input.operationId,
      requestId: request.id,
      status,
      financeVersion: 1,
    };
  });
}

/** Review rows are projections until a decision is recorded. Reading the inbox never writes. */
export async function purchaseReviewRows(
  db: DatabaseClient,
  items: FinanceInboxItemV1[],
  actor: AuthenticatedActor,
) {
  const scope = currentFinanceFiscalRequest();
  if (
    !scope?.period ||
    !scope.bookId ||
    scope.actorId !== actor.userId ||
    scope.isAggregate
  )
    return [];
  const candidates: FinanceInboxItemV1[] = [];
  function append(
    parent: FinanceInboxItemV1,
    type: SourceType,
    id: string,
    version: number | undefined,
    title: string,
    party: string | null,
    amount: FinanceInboxItemV1['amount'],
    settlement: FinanceInboxItemV1['settlement'],
    date: string,
  ) {
    if (!version || !amount) return;
    const base = { ...parent };
    delete base.reservationPurchase;
    candidates.push({
      ...base,
      id: 'purchase-review:' + id,
      kind: 'PURCHASE_REVIEW',
      sourceReference: id,
      sourceContextReference:
        type === 'TICKET'
          ? parent.sourceReference
          : parent.sourceContextReference,
      direction: 'NON_CASH',
      title,
      partyDisplaySnapshot: party,
      sourceVersion: version,
      financeVersion: 0,
      createdAt: date,
      status: 'NEW',
      amount,
      settlement,
      dueAt: null,
      ticketPurchase: null,
      purchaseReview: {
        sourceType: type,
        bookId: scope!.bookId!,
        decisions: [],
      },
    });
  }
  for (const item of items) {
    for (const line of item.reservationPurchase?.lines ?? [])
      append(
        item,
        'SERVICE',
        line.purchaseId,
        line.sourceVersion,
        line.serviceTitle,
        line.supplierName,
        { amount: line.amount, currencyCode: line.currencyCode },
        { paidAmount: line.paidAmount, remainingAmount: line.remainingAmount },
        line.createdAt ?? item.createdAt,
      );
    if (item.ticketPurchase)
      append(
        item,
        'TICKET',
        item.sourceContextReference,
        item.ticketPurchase.costVersion,
        item.title,
        item.partyDisplaySnapshot,
        item.amount,
        item.settlement,
        item.ticketPurchase.costCreatedAt ?? item.createdAt,
      );
  }
  const ids = candidates.map((c) => c.sourceReference);
  const rows = await db.financeOperationalRequest.findMany({
    where: {
      kind: 'PURCHASE_REVIEW',
      branchId: { in: actor.branchIds },
      OR: [
        { fiscalPeriodId: scope.period.id },
        { servicePurchaseId: { in: ids } },
        { ticketCostId: { in: ids } },
      ],
    },
    select: {
      id: true,
      servicePurchaseId: true,
      ticketCostId: true,
      fiscalPeriodId: true,
      status: true,
      version: true,
      sourceVersion: true,
      title: true,
      party: true,
      branchId: true,
      reference: true,
      amount: true,
      currencyCode: true,
      createdAt: true,
      servicePurchase: {
        select: {
          intakeId: true,
          createdAt: true,
          financeRevisions: {
            orderBy: { version: 'desc' },
            take: 1,
            select: {
              status: true,
              cumulativePaid: true,
              remainingAmount: true,
            },
          },
        },
      },
      ticketCost: {
        select: {
          createdAt: true,
          payments: {
            orderBy: { version: 'desc' },
            take: 1,
            select: {
              status: true,
              cumulativePaid: true,
              remainingAmount: true,
            },
          },
        },
      },
      revisions: {
        orderBy: { version: 'asc' },
        select: {
          id: true,
          version: true,
          actorId: true,
          createdAt: true,
          action: true,
          reason: true,
        },
      },
    },
  });
  const byId = new Map(
    rows.map((r) => [r.servicePurchaseId ?? r.ticketCostId, r]),
  );
  // A corrected or completed producer may leave its working queue; retain its audited reviews.
  const known = new Set(ids);
  const contracts = await visiblePurchaseContracts(
    db,
    rows
      .filter(
        (r) =>
          r.servicePurchaseId &&
          !known.has(r.servicePurchaseId) &&
          r.fiscalPeriodId === scope.period!.id,
      )
      .map((r) => r.reference),
    actor.branchIds,
    financeIssuerIds() ?? [],
  );
  for (const row of rows) {
    const id = row.servicePurchaseId ?? row.ticketCostId;
    if (!id || known.has(id) || row.fiscalPeriodId !== scope.period.id)
      continue;
    if (row.servicePurchaseId && contracts.get(row.reference) !== row.branchId)
      continue;
    const payment =
      row.servicePurchase?.financeRevisions[0] ?? row.ticketCost?.payments[0];
    const paid =
      payment?.cumulativePaid?.toString() ??
      (payment?.status === 'PAID' ? row.amount.toString() : '0');
    candidates.push({
      version: 1,
      id: 'purchase-review:' + id,
      kind: 'PURCHASE_REVIEW',
      direction: 'NON_CASH',
      source: row.servicePurchaseId ? 'RESERVATIONS' : 'PURCHASES',
      sourceReference: id,
      sourceContextReference: row.servicePurchase?.intakeId ?? row.reference,
      branchReference: row.branchId,
      sourceVersion: row.sourceVersion!,
      financeVersion: row.version,
      title: row.title,
      partyDisplaySnapshot: row.party,
      amount: { amount: row.amount.toString(), currencyCode: row.currencyCode },
      status: 'CLOSED',
      settlement: {
        paidAmount: paid,
        remainingAmount:
          payment?.remainingAmount?.toString() ??
          row.amount.sub(paid).toString(),
      },
      contractReference: null,
      origin: 'PERSISTED_SOURCE',
      createdAt: (
        row.servicePurchase?.createdAt ??
        row.ticketCost?.createdAt ??
        row.createdAt
      ).toISOString(),
      dueAt: null,
      requesterDisplaySnapshot: null,
      description: 'سابقهٔ بررسی خرید',
      purchaseReview: {
        sourceType: row.servicePurchaseId ? 'SERVICE' : 'TICKET',
        bookId: scope.bookId,
        decisions: [],
      },
    });
  }
  return candidates.flatMap((item) => {
    const row = byId.get(item.sourceReference);
    if (!row) return [item];
    if (row.fiscalPeriodId !== scope.period!.id) return [];
    const decisions: FinanceSourceDecisionV1[] = row.revisions.map((r) => ({
      id: r.id,
      sourceVersion: row.sourceVersion!,
      financeVersion: r.version,
      actorId: r.actorId,
      decidedAt: r.createdAt.toISOString(),
      action: r.action as FinanceReviewDecision,
      reason: r.reason || null,
    }));
    return [
      {
        ...item,
        status:
          item.status === 'CLOSED'
            ? 'CLOSED'
            : (row.status as FinanceInboxItemV1['status']),
        financeVersion: row.version,
        purchaseReview: { ...item.purchaseReview!, decisions },
      },
    ];
  });
}

function capturePayable(
  tx: Prisma.TransactionClient,
  type: SourceType,
  id: string,
  actorId: string,
  facts: Awaited<ReturnType<typeof sourceFacts>>,
) {
  return ensurePurchasePayable(tx, {
    ...(type === 'SERVICE'
      ? {
          source: 'RESERVATIONS' as const,
          kind: 'RESERVATION_PAYABLE' as const,
          requestId: id,
        }
      : {
          source: 'TICKET' as const,
          kind: 'TICKET_PAYABLE' as const,
          requestId: facts.reference,
        }),
    recordId: id,
    branchId: facts.branchId,
    actorId,
    occurredAt: facts.sourceDate,
    amount: facts.amount.toString(),
    currency: facts.currency,
    partyId: facts.partyId,
  });
}

/** Explicit recovery of an approved source. Never manufacture a payment on a read. */
export async function prepareApprovedPurchase(
  db: DatabaseClient,
  type: SourceType,
  id: string,
  actor: AuthenticatedActor,
) {
  if (type !== 'TICKET' && type !== 'SERVICE') throw new BadRequestException();
  const scope = currentFinanceFiscalRequest();
  if (
    !actor.permissions.includes('finance.journal.create') ||
    !actor.permissions.includes('finance.read') ||
    !scope?.period ||
    !scope.bookId ||
    scope.actorId !== actor.userId ||
    scope.isAggregate
  )
    throw new ForbiddenException();
  const periodId = scope.period.id;
  return db.$transaction(async (tx) => {
    const facts = await sourceFacts(tx, type, id, actor);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'bank-obligation:' + id},0))::text`;
    const review = await tx.financeOperationalRequest.findUnique({
      where:
        type === 'SERVICE' ? { servicePurchaseId: id } : { ticketCostId: id },
    });
    if (
      !review ||
      !facts.assignedBook ||
      review.kind !== 'PURCHASE_REVIEW' ||
      review.status !== 'APPROVED' ||
      review.branchId !== facts.branchId ||
      review.fiscalPeriodId !== periodId ||
      review.sourceVersion !== facts.version ||
      facts.superseded ||
      !review.amount.eq(facts.amount) ||
      review.currencyCode !== facts.currency ||
      !(await isNewAccountingSource(tx, facts.sourceDate))
    )
      throw new ConflictException(
        'تأیید معتبر نسخه جاری خرید در این دوره لازم است.',
      );
    await assertFinanceFiscalWrite(tx, facts.sourceDate);
    return { id: await capturePayable(tx, type, id, actor.userId, facts) };
  });
}
