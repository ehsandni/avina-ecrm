import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@nora/database';
import { missionExpensePaymentSource } from '../../hr/hr-mission-expense.public';
import { assertFinancialProofVersion } from '../../documents/financial-proof.public';

export const MISSION_PETTY_KIND = 'PETTY_CASH_ADVANCE';
export const missionPettyWhere = (id: string) => ({
  hrRecordId: id,
  kind: MISSION_PETTY_KIND,
});
export async function lockMissionFinanceSource(
  tx: Prisma.TransactionClient,
  id: string,
) {
  await tx.$queryRaw`SELECT id FROM hr_records WHERE id=${id}::uuid FOR UPDATE`;
}
export async function referMissionExpense(
  tx: Prisma.TransactionClient,
  id: string,
  expectedVersion: number,
  userId: string,
  branches: readonly string[],
) {
  await lockMissionFinanceSource(tx, id);
  const source = await missionExpensePaymentSource(tx, id, branches);
  if (source.version !== expectedVersion)
    throw new ConflictException('نسخه پرونده هزینه تغییر کرده است.');
  const previous = await tx.financeOperationalRequest.findUnique({
    where: { hrRecordId: id },
  });
  if (previous?.sourceVersion === source.version)
    return { id: previous.id, status: previous.status };
  if (
    previous &&
    (previous.kind !== MISSION_PETTY_KIND ||
      previous.status !== 'CORRECTION_REQUIRED')
  )
    throw new ConflictException('پرونده در گردش پرداخت مالی است.');
  const books = await tx.accountingBook.findMany({
    where: {
      branchId: source.branchId,
      active: true,
      legalEntityId: { not: null },
    },
    take: 2,
    select: {
      periods: {
        where: {
          isDefault: true,
          status: 'OPEN',
          fiscalYear: { active: true },
        },
        select: { id: true },
        take: 2,
      },
    },
  });
  const period = books[0]?.periods[0];
  if (books.length !== 1 || !period || books[0]?.periods.length !== 1)
    throw new ConflictException('دفتر و سال مالی معتبر شرکت را مشخص کنید.');
  if (source.receipt)
    await assertFinancialProofVersion(tx, {
      documentId: source.receipt.id,
      versionId: source.receipt.versionId,
      branchId: source.branchId,
    });
  const snapshot = {
    hrRecordId: id,
    sourceVersion: source.version,
    employeeId: source.employee.id,
    claimCode: source.code,
    documentVersionId: source.receipt?.versionId ?? null,
  };
  const data = {
    title: source.title,
    description: source.description,
    party: source.employee.name,
    amount: source.amount,
    currencyCode: source.currencyCode,
    sourceVersion: source.version,
    documentId: source.receipt?.id ?? null,
  };
  const fingerprint = 'mission:' + id + ':' + source.version;
  if (previous) {
    const changed = await tx.financeOperationalRequest.updateMany({
      where: {
        id: previous.id,
        version: previous.version,
        status: 'CORRECTION_REQUIRED',
      },
      data: { ...data, version: { increment: 1 }, status: 'NEW' },
    });
    if (!changed.count)
      throw new ConflictException('وضعیت پرونده تغییر کرده است.');
    await tx.financeOperationalRevision.create({
      data: {
        id: randomUUID(),
        requestId: previous.id,
        actorId: userId,
        version: previous.version + 1,
        action: 'RESUBMIT',
        fromStatus: previous.status,
        toStatus: 'NEW',
        reason: 'اصلاح پرونده از منابع انسانی',
        fingerprint,
        snapshot,
        remainingAmount: source.amount,
      },
    });
    return { id: previous.id, status: 'NEW' };
  }
  const row = await tx.financeOperationalRequest.create({
    data: {
      ...data,
      id: randomUUID(),
      kind: MISSION_PETTY_KIND,
      hrRecordId: id,
      requesterId: userId,
      branchId: source.branchId,
      fiscalPeriodId: period.id,
      reference: source.code,
      dueAt: new Date(),
      createFingerprint: fingerprint,
      revisions: {
        create: {
          id: randomUUID(),
          version: 1,
          actorId: userId,
          action: 'CREATE',
          toStatus: 'NEW',
          reason: 'ارجاع هزینه منابع انسانی به مالی',
          fingerprint,
          snapshot,
          remainingAmount: source.amount,
        },
      },
    },
  });
  return { id: row.id, status: row.status };
}
