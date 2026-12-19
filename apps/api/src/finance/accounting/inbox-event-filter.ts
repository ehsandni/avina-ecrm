import { BadRequestException, ConflictException } from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { financeContractOffers } from '../../sales/finance-bank-contract.public';
import { contractServicePurchaseIds } from '../../reservations/finance-contract-references.public';
import {
  previousPurchaseCoverage,
  servicePurchaseReviewSource,
} from '../../reservations/bank-obligation.public';
import { uuid } from './accounting.validation';

type Tx = Prisma.TransactionClient;

/** Intersection with the existing book, issuer, actor and fiscal predicates, before pagination. */
export async function inboxEventFilter(
  tx: Tx,
  bookId: string,
  actor: AuthenticatedActor,
  query: Record<string, string>,
  authorize: (id: string) => Promise<void>,
): Promise<Prisma.FinanceAccountingEventWhereInput | undefined> {
  const { inboxSource: source, inboxIds } = query;
  if (source === undefined && inboxIds === undefined) return;
  if (typeof inboxIds !== 'string' || !inboxIds || inboxIds.length > 8000)
    throw new BadRequestException();
  const ids = inboxIds.split(',').map((id) => uuid(id)!);
  if (source === 'SERVICE')
    return {
      source: 'RESERVATIONS',
      requestId: { in: ids },
      kind: { in: ['RESERVATION_PAYABLE', 'RESERVATION_PAYMENT'] },
    };
  if (ids.length !== 1) throw new BadRequestException();
  const id = ids[0]!;
  if (source === 'INVOICE')
    return {
      source,
      requestId: id,
      kind: { in: ['SUPPLIER_INVOICE_APPROVED', 'SUPPLIER_PAYMENT'] },
    };
  const branches = [...actor.branchIds];
  if (source === 'TICKET') {
    const payments = await tx.financeTicketPurchasePaymentRevision.findMany({
      where: {
        costRevisionId: id,
        cost: { bookId, branchId: { in: branches } },
      },
      select: { id: true },
    });
    return {
      source,
      OR: [
        { kind: 'TICKET_PAYABLE', recordId: id },
        { kind: 'TICKET_PAYMENT', recordId: { in: payments.map((p) => p.id) } },
      ],
    };
  }
  if (source !== 'SALES') throw new BadRequestException();
  await authorize(id);
  const [services, offers] = await Promise.all([
    contractServicePurchaseIds(tx, id, branches),
    financeContractOffers(tx, id, branches),
  ]);
  const costs = offers.length
    ? await tx.financeTicketPurchaseCostRevision.findMany({
        where: { bookId, branchId: { in: branches }, offerId: { in: offers } },
        select: { id: true, payments: { select: { id: true } } },
      })
    : [];
  return {
    OR: [
      {
        source: 'SALES',
        requestId: id,
        kind: {
          in: [
            'SALES_CONTRACT_CONFIRMED',
            'CUSTOMER_RECEIPT',
            'RECEIPT_ALLOCATION',
            'RECEIPT_ALLOCATION_REVERSAL',
          ],
        },
      },
      {
        source: 'RESERVATIONS',
        requestId: { in: services },
        kind: { in: ['RESERVATION_PAYABLE', 'RESERVATION_PAYMENT'] },
      },
      {
        source: 'TICKET',
        kind: 'TICKET_PAYABLE',
        recordId: { in: costs.map((c) => c.id) },
      },
      {
        source: 'TICKET',
        kind: 'TICKET_PAYMENT',
        recordId: { in: costs.flatMap((c) => c.payments.map((p) => p.id)) },
      },
    ],
  };
}

export async function validatePurchaseRevision(
  tx: Tx,
  event: {
    kind: string;
    recordId: string;
    requestId: string;
    branchId: string;
  },
) {
  const ticket = event.kind === 'TICKET_PAYABLE';
  if (!ticket && event.kind !== 'RESERVATION_PAYABLE') return;
  let previous: { id: string }[];
  if (ticket) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${event.requestId},0))::text`;
    const revisions = await tx.financeTicketPurchaseCostRevision.findMany({
      where: { requestId: event.requestId },
      select: { id: true },
      orderBy: { version: 'desc' },
    });
    if (revisions[0]?.id !== event.recordId)
      throw new ConflictException('نسخه جدیدتر خرید بلیت را بررسی کنید.');
    previous = revisions.slice(1);
  } else {
    const purchase = await servicePurchaseReviewSource(tx, event.recordId, [
      event.branchId,
    ]);
    if (!purchase || purchase.superseded)
      throw new ConflictException('نسخه جاری خرید خدمت را بررسی کنید.');
    previous = await previousPurchaseCoverage(tx, event.recordId);
  }
  if (
    previous.length &&
    (await tx.financeAccountingEvent.findFirst({
      where: {
        kind: event.kind,
        recordId: { in: previous.map((p) => p.id) },
        OR: [
          {
            journal: {
              status: { notIn: ['CANCELLED', 'REVERSED'] },
              NOT: { reversal: { status: 'POSTED' } },
            },
          },
          { postingEffect: { state: 'POSTED' } },
        ],
      },
      select: { id: true },
    }))
  )
    throw new ConflictException(
      'خرید قبلی سند دارد. ابتدا اصلاحیه و تطبیق مالی آن را بررسی کنید.',
    );
}
