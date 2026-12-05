import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@nora/database';

export const salesNumberingScheme = 'SALES-CONTRACT-YY-COMPANY';

/** Retain the high-water mark even when a contract is archived or removed.
 * The caller owns the contract lookup and the Serializable creation transaction. */
export async function reserveSalesSerial(
  tx: Prisma.TransactionClient,
  prefix: string,
  existingMax: number,
  actorUserId: string,
) {
  const schemeKey = {
    code_scopeKey: { code: salesNumberingScheme, scopeKey: 'GLOBAL' },
  };
  const scheme =
    (await tx.systemNumberingScheme.findUnique({ where: schemeKey })) ??
    (await tx.systemNumberingScheme.upsert({
      where: schemeKey,
      update: { code: salesNumberingScheme },
      create: {
        code: salesNumberingScheme,
        scope: 'GLOBAL',
        scopeKey: 'GLOBAL',
        prefix: '',
        calendar: 'JALALI',
        padding: 5,
        resetPolicy: 'YEARLY',
        reason: 'Sales contract company and Persian year serial',
        createdByUserId: actorUserId,
      },
    }));
  const where = {
    schemeId_periodKey: { schemeId: scheme.id, periodKey: prefix },
  };
  // Increment through an upsert so concurrent first writers contend on the same key.
  const sequence = await tx.systemNumberingSequence.upsert({
    where,
    create: {
      schemeId: scheme.id,
      periodKey: prefix,
      lastValue: BigInt(existingMax + 1),
    },
    update: { lastValue: { increment: 1n }, version: { increment: 1 } },
  });
  const serial = Math.max(Number(sequence.lastValue), existingMax + 1);
  if (serial > 99_999)
    throw new ConflictException(
      'شماره‌های قرارداد این شرکت برای این سال تکمیل شده است.',
    );
  if (BigInt(serial) !== sequence.lastValue)
    await tx.systemNumberingSequence.update({
      where,
      data: { lastValue: BigInt(serial) },
    });
  return serial.toString().padStart(5, '0');
}
