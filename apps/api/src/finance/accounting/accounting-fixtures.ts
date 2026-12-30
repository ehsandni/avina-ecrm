import type { Prisma } from '@nora/database';
import * as v from './accounting.validation';

// Reserved automation namespaces. Never infer test data from a customer's name,
// the operator's role, a small amount, a particular year or a non-default period.
const fixtureKey = /^(?:qa|fixture|e2e)(?:[0-9]+)?[-_:]/i;

export function assertOperationalCommand(key: string) {
  if (fixtureKey.test(key))
    v.rule(
      'اجرای فرمان آزمایشی در دفتر حسابداری مجاز نیست. از پایگاه آزمایشی جداگانه استفاده کنید.',
    );
}

type Reader = Pick<Prisma.TransactionClient, 'accountingCommand'>;

export async function legacyFixtures(db: Reader, bookId: string) {
  const commands = await db.accountingCommand.findMany({
    where: {
      bookId,
      key: { startsWith: 'qa' },
      action: { in: ['save-period', 'save-configuration'] },
    },
    select: { action: true, key: true, result: true },
  });
  const periods = new Map<string, string>();
  const types = new Set<string>();
  for (const { key, action, result } of commands) {
    if (
      !result ||
      typeof result !== 'object' ||
      Array.isArray(result) ||
      result.bookId !== bookId ||
      typeof result.id !== 'string' ||
      result.version !== 1
    )
      continue;
    // The historical acceptance runner used one numbered run per test.
    // Require the matching operation and immutable result, never a title search.
    if (
      action === 'save-period' &&
      /^qa[0-9]+-period-/.test(key) &&
      result.isDefault === false &&
      typeof result.fiscalYearId === 'string'
    )
      periods.set(result.id, result.fiscalYearId);
    if (
      action === 'save-configuration' &&
      result.kind === 'detail-types' &&
      typeof result.code === 'string' &&
      /^QA[0-9]+$/i.test(result.code) &&
      key.startsWith(result.code.toLowerCase() + '-save-configuration-')
    )
      types.add(result.id);
  }
  return { periods, types };
}

export async function assertOperationalTypes(
  db: Reader,
  bookId: string,
  ids: string[],
) {
  if (!ids.length) return;
  const { types } = await legacyFixtures(db, bookId);
  if (ids.some((id) => types.has(id)))
    v.rule('نوع تفصیلی آزمایشی برای عملیات دفتر قابل انتخاب نیست.');
}
