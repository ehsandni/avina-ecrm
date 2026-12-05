import { ConflictException } from '@nestjs/common';
import { Prisma } from '@nora/database';
import type { HrWorkflowData } from '@nora/contracts';

/** HR is the source of the approved claim and guards its prepaid cash route. */
export async function missionExpensePaymentSource(
  tx: Prisma.TransactionClient,
  id: string,
  branches: readonly string[],
) {
  const row = await tx.hrRecord.findFirst({
    where: {
      id,
      branchId: { in: [...branches] },
      section: 'expenses',
      tab: { in: ['mission', 'claims'] },
      deletedAt: null,
    },
    include: { employee: { select: { id: true, name: true } } },
  });
  if (!row || !row.employee || !['تأییدشده', 'تاییدشده'].includes(row.status))
    throw new ConflictException(
      'پرونده هزینه تأییدشده و پرسنل معتبر لازم است.',
    );
  const data = row.data as HrWorkflowData,
    expense = data.missionExpense;
  if (!expense || data.pettyRegistrationId || expense.referToPetty)
    throw new ConflictException(
      'این پرونده از مسیر صندوق موجود ثبت شده یا هزینه قابل پرداخت ندارد.',
    );
  const amount = new Prisma.Decimal(expense.amount).add(expense.fee || '0'),
    currencyCode = data.currency;
  if (!amount.gt(0) || !currencyCode || !/^[A-Z]{3}$/.test(currencyCode))
    throw new ConflictException('مبلغ و ارز هزینه معتبر نیست.');
  return {
    id: row.id,
    version: row.version,
    branchId: row.branchId,
    code: row.code,
    employee: row.employee,
    title: expense.title,
    description: expense.description,
    amount: amount.toString(),
    currencyCode,
    receipt: expense.receipt,
  };
}
