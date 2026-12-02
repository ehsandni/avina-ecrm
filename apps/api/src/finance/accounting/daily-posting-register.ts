import type { AuthenticatedActor } from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { postingKinds, type Book } from './daily-posting-rules';
import * as v from './accounting.validation';
import { detailFields } from './accounting.detail-levels';

export async function dailyRegister(
  db: Prisma.TransactionClient,
  book: Book,
  actor: AuthenticatedActor,
  periodId: string | undefined,
  q: Record<string, string>,
) {
  const page = Math.max(
    1,
    Math.min(100000, Number.parseInt(q.page ?? '1', 10) || 1),
  );
  const where: Prisma.AccountingPostingEffectWhereInput = {
    bookId: book.id,
    ...(periodId ? { periodId } : {}),
    ...(q.state
      ? {
          state:
            q.state === 'ISSUES'
              ? { in: ['ERROR', 'BLOCKED'] }
              : v.text(q.state, 24, true),
        }
      : {}),
    ...(q.contractId ? { contractId: v.uuid(q.contractId)! } : {}),
    ...(q.lineId ? { lines: { some: { lineId: v.uuid(q.lineId)! } } } : {}),
    ...(q.journalId
      ? {
          AND: [
            {
              state: { in: ['PREPARED', 'POSTED'] },
              slot: { journalId: v.uuid(q.journalId)! },
            },
          ],
        }
      : {}),
    ...(q.category ? { category: v.text(q.category, 12, true) } : {}),
    ...(q.kind ? { kind: v.text(q.kind, 64, true) } : {}),
    ...(q.from || q.to
      ? {
          targetDate: {
            ...(q.from ? { gte: v.date(q.from)! } : {}),
            ...(q.to ? { lte: v.date(q.to)! } : {}),
          },
        }
      : {}),
    ...(q.id ? { id: v.uuid(q.id)! } : {}),
    ...(q.search
      ? {
          OR: [
            { identity: { contains: v.text(q.search, 90) } },
            {
              contract: { contractNumber: { contains: v.text(q.search, 90) } },
            },
          ],
        }
      : {}),
  };
  const items = await db.accountingPostingEffect.findMany({
    where,
    skip: (page - 1) * 50,
    take: 50,
    orderBy: [{ approvedAt: 'desc' }, { id: 'desc' }],
    include: {
      event: {
        select: {
          recordId: true,
          requestId: true,
          trackingNumber: true,
          reference: true,
        },
      },
      decision: { select: { requestId: true } },
      contract: { select: { contractNumber: true } },
      slot: {
        select: {
          journal: {
            select: {
              id: true,
              number: true,
              version: true,
              status: true,
              periodId: true,
              bookId: true,
              documentDate: true,
            },
          },
        },
      },
      rule: { select: { code: true, version: true } },
      lines: {
        orderBy: { position: 'asc' },
        select: { lineId: true, position: true },
      },
      corrections: { select: { id: true, amount: true, state: true } },
    },
  });
  const total = await db.accountingPostingEffect.count({ where });
  const runs = await db.accountingPostingRun.findMany({
    where: {
      slot: {
        bookId: book.id,
        ...(periodId ? { effects: { some: { periodId } } } : {}),
      },
    },
    include: { slot: { select: { documentDate: true, category: true } } },
    orderBy: { startedAt: 'desc' },
    take: 40,
  });
  const policy = await db.accountingPostingPolicy.findUnique({
    where: { bookId: book.id },
  });
  const rules = await db.accountingPostingRule.findMany({
    where: { bookId: book.id },
    orderBy: [{ code: 'asc' }, { version: 'desc' }],
  });
  const journalIds = [
    ...new Set(
      items.flatMap((e) => (e.slot?.journal ? [e.slot.journal.id] : [])),
    ),
  ];
  const rows = journalIds.length
    ? await db.accountingJournalLine.findMany({
        where: { journalId: { in: journalIds } },
        orderBy: { position: 'asc' },
      })
    : [];
  const proposed = new Map<string, typeof rows>();
  for (const row of rows) {
    const id = String(v.attributes(row.attributes).dailyEffectId ?? '');
    const group = proposed.get(id) ?? [];
    group.push(row);
    proposed.set(id, group);
  }
  return {
    page,
    total,
    postingKinds,
    policy,
    rules,
    runs,
    permissions: actor.permissions.filter((p) => p.startsWith('finance.')),
    items: items.map((e) => ({
      id: e.id,
      identity: e.identity,
      kind: e.kind,
      category: e.category,
      periodId: e.periodId,
      amount: e.amount.toString(),
      currency: e.currency,
      sourceVersion: e.sourceVersion,
      contractId: e.contractId,
      contractNumber: e.contract?.contractNumber,
      occurredAt: e.occurredAt,
      approvedAt: e.approvedAt,
      targetDate: e.targetDate,
      postingDate: e.nextDate ?? e.targetDate,
      state: e.state,
      version: e.version,
      error: e.error,
      attempts: e.attempts,
      lastAttemptAt: e.lastAttemptAt,
      eventId: e.eventId,
      decisionId: e.decisionId,
      saleDecisionId: e.saleDecisionId,
      settlementId: e.settlementId,
      checkEventId: e.checkEventId,
      originalId: e.originalId,
      corrections: e.corrections,
      sourceId:
        e.guestReceiptId ??
        e.guestAllocationId ??
        e.event?.recordId ??
        e.decision?.requestId ??
        e.checkEventId ??
        e.settlementId ??
        e.saleDecisionId ??
        e.correctionProofId,
      reference:
        e.event?.trackingNumber ??
        e.event?.reference ??
        String(
          v.object(e.facts).trackingNumber ?? v.object(e.facts).reference ?? '',
        ),
      journal: ['PREPARED', 'POSTED'].includes(e.state)
        ? (e.slot?.journal ?? null)
        : null,
      rule: e.rule,
      lines: e.lines,
      override: e.override,
      proposed: (['PREPARED', 'POSTED'].includes(e.state)
        ? (proposed.get(e.id) ?? [])
        : []
      ).map((row) => ({
        index: Number(v.attributes(row.attributes).dailyRulePosition),
        accountId: row.accountId,
        description: row.description,
        debit: row.debit.toString(),
        credit: row.credit.toString(),
        details: Object.fromEntries(
          detailFields.flatMap((k) => (row[k] ? [[k, row[k]]] : [])),
        ),
      })),
      references: {
        contracts:
          e.contract && e.contractId
            ? [{ id: e.contractId, number: e.contract.contractNumber }]
            : [],
        journals:
          e.slot?.journal && ['PREPARED', 'POSTED'].includes(e.state)
            ? [e.slot.journal]
            : [],
      },
    })),
  };
}
