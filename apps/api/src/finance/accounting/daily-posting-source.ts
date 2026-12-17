import { ConflictException } from '@nestjs/common';
import { Prisma } from '@nora/database';
import { currentFinanceFiscalRequest } from '../fiscal-context/finance-fiscal-storage';
import { financeReservationContractReferences } from '../../reservations/finance-contract-references.public';
import { previousPurchaseCoverage } from '../../reservations/bank-obligation.public';
import { salesReceiptPostingOwner } from '../../sales/finance-bank-contract.public';
import { companyKinds, eventBook, requireSourceBook } from './event-book';

type Tx = Prisma.TransactionClient;
async function lockTradeIdentity(tx: Tx, identity: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${identity},0))::text`;
}
export type PostingCategory = 'TRADE' | 'FUNDS';
export const tradeKinds = new Set([
  'SALES_CONTRACT_CONFIRMED',
  'RESERVATION_PAYABLE',
  'TICKET_PAYABLE',
  'SUPPLIER_INVOICE_APPROVED',
]);
type Capture = {
  identity: string;
  kind: string;
  bookId: string;
  periodId: string;
  branchId: string;
  contractId?: string | null;
  sourceVersion: string;
  occurredAt: Date;
  amount: Prisma.Decimal;
  currency: string;
  facts: Prisma.InputJsonObject;
  eventId?: string;
  decisionId?: string;
  saleDecisionId?: string;
  checkEventId?: string;
  settlementId?: string;
  guestReceiptId?: string;
  guestAllocationId?: string;
  originalId?: string;
  correctionProofId?: string;
  category?: PostingCategory;
};

/** The owner calls only after the actual decision, in its own transaction. Existing sources are never scanned into the queue. */
export async function capturePostingEffect(tx: Tx, input: Capture) {
  const policy = await tx.accountingPostingPolicy.findUnique({
    where: { bookId: input.bookId },
    include: { book: { select: { branchId: true, legalEntityId: true } } },
  });
  const existing = await tx.accountingPostingEffect.findUnique({
    where: { identity: input.identity },
  });
  if (existing) {
    if (
      existing.bookId !== input.bookId ||
      !existing.amount.eq(input.amount) ||
      existing.currency !== input.currency
    ) {
      throw new ConflictException(
        'مبلغ، ارز یا دفتر اثر مالی قبلی تغییر کرده است. اصلاحیه لازم است.',
      );
    }
    if (
      (input.eventId &&
        existing.eventId &&
        input.eventId !== existing.eventId) ||
      ((!input.eventId || input.saleDecisionId || input.decisionId) &&
        (existing.sourceVersion !== input.sourceVersion ||
          (input.decisionId && existing.decisionId !== input.decisionId) ||
          (input.saleDecisionId &&
            existing.saleDecisionId !== input.saleDecisionId)))
    )
      throw new ConflictException(
        'نسخه یا تصمیم مبدأ تغییر کرده است. اصلاحیه لازم است.',
      );
    if (input.eventId && !existing.eventId)
      await tx.accountingPostingEffect.update({
        where: { id: existing.id },
        data: { eventId: input.eventId },
      });
    return existing.id;
  }
  const reserved =
    input.eventId &&
    (await tx.accountingPostingReservation.findUnique({
      where: { eventId: input.eventId },
    }));
  if (
    !policy ||
    (!reserved &&
      !input.originalId &&
      (!policy.enabled || !policy.kinds.includes(input.kind)))
  )
    return null;
  const reviewed = input.saleDecisionId || input.decisionId;
  if (
    !policy.book.legalEntityId ||
    (policy.book.branchId !== input.branchId &&
      !reviewed &&
      !(input.eventId && companyKinds.includes(input.kind)))
  )
    throw new ConflictException(
      'شرکت و شعبه اثر حسابداری با دفتر مطابقت ندارند.',
    );
  if (input.eventId && companyKinds.includes(input.kind))
    await requireSourceBook(tx, input.eventId, input.bookId);
  if (reviewed && policy.book.branchId !== input.branchId) {
    // A reviewer can only bind a purchase or sale to the company checked by its owner.
    const scope = currentFinanceFiscalRequest();
    if (
      !scope ||
      scope.isAggregate ||
      scope.company?.id !== policy.book.legalEntityId ||
      scope.bookId !== input.bookId ||
      scope.period?.id !== input.periodId
    )
      throw new ConflictException('دفتر تصمیم مالی با شرکت مبدأ مطابقت ندارد.');
  }
  const [stamp] = await tx.$queryRaw<
    { approvedMs: bigint; targetDate: string; dueMs: bigint }[]
  >`
    SELECT (extract(epoch from "approvedAt")*1000)::bigint AS "approvedMs","targetDate",
           (extract(epoch from "dueAt")*1000)::bigint AS "dueMs"
    FROM accounting_posting_clock(clock_timestamp()::timestamptz(3),${policy.timeZone},${policy.cutoff}::time)`;
  const category =
    input.category ?? (tradeKinds.has(input.kind) ? 'TRADE' : 'FUNDS');
  const { branchId, ...source } = input;
  const effect = await tx.accountingPostingEffect.create({
    data: {
      ...source,
      targetDate: stamp!.targetDate,
      approvedAt: new Date(Number(stamp!.approvedMs)),
      dueAt: new Date(Number(stamp!.dueMs)),
      category,
      ...(input.originalId && input.amount.isZero()
        ? { state: 'NO_ENTRY' }
        : {}),
      facts: { ...input.facts, branchId },
      settings: {
        timeZone: policy.timeZone,
        cutoff: policy.cutoff,
        automatic: policy.automatic,
        version: policy.version,
        companyId: policy.book.legalEntityId,
      },
    },
  });
  return effect.id;
}

export async function captureEventPosting(
  tx: Tx,
  event: Prisma.FinanceAccountingEventGetPayload<object>,
  verifiedGateway = false,
) {
  const scope = currentFinanceFiscalRequest();
  let bookId = scope?.bookId,
    periodId = event.fiscalPeriodId;
  const receipt =
    event.source === 'SALES' &&
    event.kind === 'CUSTOMER_RECEIPT' &&
    (scope || verifiedGateway)
      ? await salesReceiptPostingOwner(tx, event.recordId, event.branchId)
      : null;
  if (
    verifiedGateway &&
    event.kind === 'CUSTOMER_RECEIPT' &&
    (!receipt ||
      receipt.method !== 'ONLINE_GATEWAY' ||
      receipt.status !== 'FINANCE_CONFIRMED' ||
      !receipt.financeConfirmedAt ||
      receipt.contractId !== event.requestId ||
      !receipt.amount.eq(event.amount) ||
      receipt.currencyCode !== event.currency ||
      !receipt.financeReceiptAccountId ||
      receipt.financeReceiptAccountId !== event.settlementAccountId)
  )
    throw new ConflictException(
      'اطلاعات رویداد با دریافت قطعی درگاه مطابقت ندارد.',
    );
  const routed = companyKinds.includes(event.kind);
  if (scope?.isAggregate)
    throw new ConflictException('دفتر مرکزی فقط برای مشاهده است.');
  if (routed && bookId) await requireSourceBook(tx, event.id, bookId);
  if (
    !scope &&
    (event.kind === 'SALES_CONTRACT_CONFIRMED' ||
      (verifiedGateway &&
        receipt?.method === 'ONLINE_GATEWAY' &&
        receipt.financeConfirmedAt &&
        receipt.contract.legalEntityId &&
        receipt.contract.legalEntity?.isActive))
  ) {
    const owner = await eventBook(tx, event.id);
    if (!owner) return;
    await tx.$queryRaw`SELECT id FROM accounting_books WHERE id=${owner}::uuid FOR SHARE`;
    const books = await tx.accountingPostingPolicy.findMany({
      where: {
        enabled: true,
        kinds: { has: event.kind },
        bookId: owner,
      },
      take: 2,
    });
    if (books.length === 1) {
      const selected = books[0]!;
      const [stamp] = await tx.$queryRaw<
        { day: string }[]
      >`SELECT to_char(${event.occurredAt}::timestamptz AT TIME ZONE ${selected.timeZone},'YYYY-MM-DD') AS day`;
      const periods = await tx.accountingPeriod.findMany({
        where: {
          bookId: selected.bookId,
          status: 'OPEN',
          fiscalYear: { active: true },
          startDate: { lte: stamp!.day },
          endDate: { gte: stamp!.day },
        },
        take: 2,
      });
      if (
        periods.length === 1 &&
        (!event.fiscalPeriodId || event.fiscalPeriodId === periods[0]!.id)
      ) {
        bookId = selected.bookId;
        periodId = periods[0]!.id;
      }
    }
  }
  const sale = event.kind === 'SALES_CONTRACT_CONFIRMED';
  const reviewFirst =
    sale ||
    event.kind === 'TICKET_PAYABLE' ||
    event.kind === 'RESERVATION_PAYABLE';
  const identity = reviewFirst
    ? [
        event.kind,
        sale ? event.requestId : event.recordId,
        event.currency,
      ].join(':')
    : event.sourceKey;
  if (reviewFirst) await lockTradeIdentity(tx, identity);
  const owned = reviewFirst
    ? await tx.accountingPostingEffect.findUnique({
        where: { identity },
        include: { book: { select: { branchId: true } } },
      })
    : null;
  if (owned && routed) await requireSourceBook(tx, event.id, owned.bookId);
  if (owned?.originalId && owned.decisionId) {
    const total = (owned.facts as { approvedTotal?: string }).approvedTotal;
    if (
      !total ||
      !event.amount.eq(total) ||
      owned.currency !== event.currency ||
      (routed
        ? (owned.facts as { branchId?: string }).branchId !== event.branchId
        : owned.book.branchId !== event.branchId) ||
      (scope?.bookId && owned.bookId !== scope.bookId)
    )
      throw new ConflictException(
        'رویداد خرید با مبلغ کامل نسخه اصلاح‌شده مطابقت ندارد.',
      );
    await tx.accountingPostingReservation.upsert({
      where: { eventId: event.id },
      create: { eventId: event.id, bookId: owned.bookId, identity },
      update: {},
    });
    return;
  }
  if (!periodId || !bookId || scope?.isAggregate) {
    if (owned) {
      if (
        (routed
          ? (owned.facts as { branchId?: string }).branchId !== event.branchId
          : owned.book.branchId !== event.branchId) ||
        !owned.amount.eq(event.amount) ||
        owned.currency !== event.currency ||
        (owned.eventId && owned.eventId !== event.id)
      )
        throw new ConflictException(
          'رویداد با اثر مالی تأییدشده مطابقت ندارد.',
        );
      if (!owned.eventId)
        await tx.accountingPostingEffect.update({
          where: { id: owned.id },
          data: { eventId: event.id },
        });
    }
    return;
  }
  const policy = await tx.accountingPostingPolicy.findUnique({
    where: { bookId },
  });
  if (!owned && (!policy?.enabled || !policy.kinds.includes(event.kind)))
    return;
  if (reviewFirst && !owned) {
    if (policy?.enabled && policy.kinds.includes(event.kind)) {
      const historical = await tx.financeAccountingEvent.findFirst({
        where: {
          id: { not: event.id },
          kind: event.kind,
          currency: event.currency,
          ...(sale
            ? { requestId: event.requestId }
            : { recordId: event.recordId }),
          dailyReservation: null,
          postingEffect: null,
        },
      });
      const legacySale =
        sale &&
        (await tx.accountingWorkflow.findFirst({
          where: {
            contractId: event.requestId,
            kind: 'REVENUE',
            currency: event.currency,
            cancelled: false,
          },
        }));
      if (!historical && !legacySale)
        await tx.accountingPostingReservation.create({
          data: { eventId: event.id, bookId, identity },
        });
    }
    return;
  }
  const purchase =
    event.source === 'RESERVATIONS'
      ? (
          await financeReservationContractReferences(
            tx,
            [event.branchId],
            [],
            [event.requestId],
          )
        )[0]
      : null;
  const request =
    event.source === 'OPERATIONAL'
      ? await tx.financeOperationalRequest.findFirst({
          where: { id: event.requestId, branchId: event.branchId },
          select: { contractId: true, payrollEmployeeId: true },
        })
      : null;
  await capturePostingEffect(tx, {
    identity,
    bookId,
    periodId,
    branchId: event.branchId,
    kind: event.kind,
    amount: event.amount,
    currency: event.currency,
    occurredAt: event.occurredAt,
    eventId: event.id,
    sourceVersion: event.fingerprint,
    contractId: sale
      ? event.requestId
      : (receipt?.contractId ??
        purchase?.contractId ??
        request?.contractId ??
        null),
    facts: {
      source: event.source,
      method: receipt?.method ?? null,
      site: receipt?.contract.websiteOrder?.siteCode ?? null,
      issuerId: receipt?.contract.legalEntityId ?? null,
      customerId: receipt?.contract.customerId ?? null,
      recordId: event.recordId,
      requestId: event.requestId,
      partyId: event.partyId,
      accountId: event.settlementAccountId,
      personnelId: request?.payrollEmployeeId ?? null,
      trackingNumber: event.trackingNumber,
      trackingDate: event.trackingDate,
      reference: event.reference,
    },
  });
}

export async function captureReviewedPosting(
  tx: Tx,
  input: Omit<Capture, 'identity'>,
  recordId: string,
) {
  const identity = [input.kind, recordId, input.currency].join(':');
  await lockTradeIdentity(tx, identity);
  const old = await tx.financeAccountingEvent.findFirst({
    where: {
      kind: input.kind,
      currency: input.currency,
      ...(input.saleDecisionId ? { requestId: recordId } : { recordId }),
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, dailyReservation: true },
  });
  if (
    old?.dailyReservation &&
    (old.dailyReservation.bookId !== input.bookId ||
      old.dailyReservation.identity !== identity)
  )
    throw new ConflictException('دفتر رویداد با دفتر تصمیم مالی متفاوت است.');
  if (
    old &&
    !old.dailyReservation &&
    !(await tx.accountingPostingEffect.findUnique({ where: { identity } }))
  )
    return;
  if (
    input.saleDecisionId &&
    (await tx.accountingWorkflow.findFirst({
      where: {
        contractId: recordId,
        currency: input.currency,
        kind: 'REVENUE',
        cancelled: false,
      },
    }))
  )
    return;
  if (
    input.decisionId &&
    (input.kind === 'RESERVATION_PAYABLE' || input.kind === 'TICKET_PAYABLE')
  ) {
    const ticket = input.kind === 'TICKET_PAYABLE';
    const previous = ticket
      ? (
          await tx.financeTicketPurchaseCostRevision.findMany({
            where: {
              requestId: String(input.facts.reference),
              version: { lt: Number(input.sourceVersion) },
            },
            select: { id: true },
          })
        ).map((r) => ({ ...r, exact: true }))
      : await previousPurchaseCoverage(tx, recordId);
    if (previous.length) {
      const ids = previous.map((row) => row.id);
      const origins = await tx.accountingPostingEffect.findMany({
        where: {
          bookId: input.bookId,
          kind: input.kind,
          state: 'POSTED',
          decision: {
            request: ticket
              ? { ticketCostId: { in: ids } }
              : { servicePurchaseId: { in: ids } },
          },
        },
        include: {
          decision: {
            select: {
              request: {
                select: { ticketCostId: true, servicePurchaseId: true },
              },
            },
          },
        },
      });
      const legacy = await tx.financeAccountingEvent.count({
        where: {
          branchId: input.branchId,
          kind: input.kind,
          recordId: { in: ids },
          journal: { status: 'POSTED' },
        },
      });
      const origin = origins[0];
      if (
        origin &&
        origins.length === 1 &&
        !legacy &&
        origin.currency === input.currency &&
        previous.some(
          (row) =>
            row.exact &&
            row.id ===
              (ticket
                ? origin.decision?.request.ticketCostId
                : origin.decision?.request.servicePurchaseId),
        )
      ) {
        await tx.$queryRaw`SELECT id FROM accounting_posting_effects WHERE id=${origin.id}::uuid FOR UPDATE`;
        const earlier = await tx.accountingPostingEffect.findMany({
          where: { originalId: origin.id },
        });
        const net = earlier.reduce(
          (sum, c) =>
            (c.facts as { subtype: string }).subtype === 'DECREASE'
              ? sum.minus(c.amount)
              : sum.plus(c.amount),
          origin.amount,
        );
        const delta = input.amount.minus(net);
        return capturePostingEffect(tx, {
          ...input,
          identity,
          kind: 'TRADE_CORRECTION',
          category: 'TRADE',
          originalId: origin.id,
          amount: delta.abs(),
          facts: {
            ...input.facts,
            originalKind: input.kind,
            approvedTotal: input.amount.toString(),
            priorCorrections: earlier
              .filter((c) => !['POSTED', 'NO_ENTRY'].includes(c.state))
              .map((c) => c.id),
            subtype: delta.isZero()
              ? 'UNCHANGED'
              : delta.isNegative()
                ? 'DECREASE'
                : 'INCREASE',
          },
        });
      }
      if (legacy || origins.length) {
        const id = await capturePostingEffect(tx, {
          ...input,
          identity,
          facts: {
            ...input.facts,
            requiresAllocation: true,
            previousSourceIds: ids,
          },
          ...(old?.dailyReservation ? { eventId: old.id } : {}),
        });
        if (id)
          await tx.accountingPostingEffect.update({
            where: { id },
            data: {
              state: 'BLOCKED',
              error:
                'مبنای قبلی خرید در چند گروه، ارز یا سند تاریخی ثبت شده است. تخصیص اصلاحیه باید به تأیید مالی برسد.',
            },
          });
        return id;
      }
    }
  }
  return capturePostingEffect(tx, {
    ...input,
    identity,
    ...(old?.dailyReservation ? { eventId: old.id } : {}),
  });
}

export async function captureApprovedSaleAmendment(
  tx: Tx,
  source: {
    bookId: string;
    periodId: string;
    branchId: string;
    contractId: string;
    version: number;
    revisionId: string;
    at: Date;
    reason: string;
    actorId: string;
    totals: readonly { currencyCode: string; amount: string }[];
  },
) {
  const originals = await tx.accountingPostingEffect.findMany({
    where: {
      bookId: source.bookId,
      contractId: source.contractId,
      kind: 'SALES_CONTRACT_CONFIRMED',
      state: 'POSTED',
    },
  });
  for (const original of originals) {
    const total = source.totals.find(
      (t) => t.currencyCode === original.currency,
    );
    if (!total) continue;
    await tx.$queryRaw`SELECT id FROM accounting_posting_effects WHERE id=${original.id}::uuid FOR UPDATE`;
    const previous = await tx.accountingPostingEffect.findMany({
      where: { originalId: original.id },
    });
    const net = previous.reduce(
      (sum, c) =>
        (c.facts as { subtype: string }).subtype === 'DECREASE'
          ? sum.minus(c.amount)
          : sum.plus(c.amount),
      original.amount,
    );
    const delta = new Prisma.Decimal(total.amount).minus(net);
    if (delta.isZero()) continue;
    await capturePostingEffect(tx, {
      bookId: source.bookId,
      branchId: source.branchId,
      periodId: source.periodId,
      contractId: source.contractId,
      originalId: original.id,
      decisionId: source.revisionId,
      sourceVersion: String(source.version),
      kind: 'TRADE_CORRECTION',
      category: 'TRADE',
      identity: 'AMENDMENT:' + source.revisionId + ':' + original.id,
      occurredAt: source.at,
      amount: delta.abs(),
      currency: original.currency,
      facts: {
        reference: original.identity,
        subtype: delta.isNegative() ? 'DECREASE' : 'INCREASE',
        reason: source.reason,
        approvedBy: source.actorId,
        approvedTotal: total.amount,
        priorCorrections: previous
          .filter((c) => !['POSTED', 'NO_ENTRY'].includes(c.state))
          .map((c) => c.id),
      },
    });
  }
}
