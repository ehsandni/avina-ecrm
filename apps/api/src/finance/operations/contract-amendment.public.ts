import { ConflictException } from '@nestjs/common';
import { Prisma } from '@nora/database';
import { randomUUID } from 'node:crypto';
import { financialWorkflowFacts } from '../../sales/financial-workflow-facts.public';
import { reservationFinancePacket } from '../../reservations/finance-review-packet.public';
export async function queueContractAmendment(
  tx: Prisma.TransactionClient,
  id: string,
  actorId: string,
  reason: string,
) {
  const facts = await financialWorkflowFacts(tx, id);
  if (!facts?.legalEntityId)
    throw new ConflictException('شرکت قرارداد تعیین نشده است.');
  const owner = await tx.legalEntity.findUniqueOrThrow({
    where: { id: facts.legalEntityId },
    select: { code: true },
  });
  const books = await tx.accountingBook.findMany({
    where: {
      branchId: facts.branchId,
      active: true,
      legalEntityId: { not: null },
    },
    include: {
      legalEntity: { select: { code: true } },
      periods: {
        where: { isDefault: true, fiscalYear: { active: true } },
        select: { id: true },
      },
    },
    take: 2,
  });
  const book = books[0],
    period = book?.periods[0];
  if (
    books.length !== 1 ||
    book?.legalEntity?.code !==
      (owner.code === 'JAHAN_ACADEMIA' ? 'JAHAN_BASTAN' : owner.code) ||
    !period
  )
    throw new ConflictException(
      'دفتر و دوره شرکت برای ارجاع الحاقیه باید مشخص باشند.',
    );
  const first = facts.balances.find((b) => new Prisma.Decimal(b.amount).gt(0));
  if (!first) throw new ConflictException('مبلغ الحاقیه تعیین نشده است.');
  const snapshot = JSON.parse(
    JSON.stringify({
      sourceFingerprint: facts.fingerprint,
      contract: facts,
      workflow: { balances: facts.balances },
      reservations: await reservationFinancePacket(tx, id),
      reason,
    }),
  );
  await tx.financeOperationalRequest.create({
    data: {
      id: randomUUID(),
      contractId: id,
      kind: 'CONTRACT_AMENDMENT',
      sourceVersion: facts.version,
      branchId: facts.branchId,
      fiscalPeriodId: period.id,
      requesterId: actorId,
      title: 'بررسی الحاقیه قرارداد',
      party: facts.customerNameSnapshot,
      reference: facts.contractNumber,
      amount: first.amount,
      currencyCode: first.currencyCode,
      description: reason,
      dueAt: facts.departureDate,
      createFingerprint: facts.fingerprint,
      revisions: {
        create: {
          id: randomUUID(),
          actorId,
          version: 1,
          action: 'SUBMIT',
          toStatus: 'NEW',
          reason,
          fingerprint: facts.fingerprint,
          remainingAmount: first.amount,
          snapshot,
        },
      },
    },
  });
}
