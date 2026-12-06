import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@nora/database';
import type { FinanceSupplierPaymentCommandV1 } from '@nora/contracts';

type Input = Omit<FinanceSupplierPaymentCommandV1, 'reason' | 'status'> & {
  reason?: string | null;
};
type Revision = {
  actorUserId: string;
  version: number;
  status: string;
  reason: string;
  accountId: string | null;
  payingSupplierId: string | null;
  exchangeOfficeId: string | null;
  paymentMethodId: string | null;
  beneficiaryId: string | null;
  brokerTransferId: string | null;
  brokerTransfer: { receiptId: string | null } | null;
  paidAmount: Prisma.Decimal | null;
  exchangeRateToIrr: Prisma.Decimal | null;
  transferAt: Date | null;
  paymentReference: string | null;
};

export function validatePaymentKey(id: string | undefined) {
  if (
    id !== undefined &&
    (typeof id !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
  )
    throw new BadRequestException('شناسه عملیات پرداخت معتبر نیست.');
}
export function verifyPaymentReplay(
  row: Revision,
  command: Input,
  paid: boolean,
  actorId: string,
  sameSource: boolean,
) {
  if (
    !sameSource ||
    row.version !== command.expectedVersion + 1 ||
    row.actorUserId !== actorId ||
    row.reason !== (command.reason?.trim() ?? '') ||
    !(paid
      ? ['PAID', 'PARTIALLY_PAID'].includes(row.status)
      : row.status === 'REJECTED') ||
    row.accountId !== (command.accountId || null) ||
    row.paymentMethodId !== (command.paymentMethodId || null) ||
    row.beneficiaryId !== (command.beneficiaryId || null) ||
    row.exchangeOfficeId !== (command.exchangeOfficeId || null) ||
    row.payingSupplierId !== (command.payingSupplierId || null) ||
    row.brokerTransferId !== (command.brokerTransferId || null) ||
    (row.brokerTransfer?.receiptId ?? null) !==
      (command.brokerReceiptId || null) ||
    (paid &&
      (!row.paidAmount?.eq(command.paidAmount!) ||
        !row.exchangeRateToIrr?.eq(command.exchangeRateToIrr || '1') ||
        row.transferAt?.getTime() !==
          new Date(command.transferAt!).getTime())) ||
    row.paymentReference !== (command.paymentReference?.trim() || null)
  )
    throw new ConflictException(
      'این شناسه عملیات قبلاً با مشخصات دیگری ثبت شده است.',
    );
}
