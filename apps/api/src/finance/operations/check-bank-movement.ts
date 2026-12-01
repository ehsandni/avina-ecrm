import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@nora/database';
import type { FinanceCheckCommand } from '@nora/contracts';
import { collectChequeReceipt } from '../../sales/cheque-clearing.public';
import {
  assertFinanceFiscalWrite,
  financeFiscalDay,
  settlementAccountBookWhere,
} from '../fiscal-context/finance-fiscal-storage';
import { uuid } from '../accounting/accounting.validation';

type Tx = Prisma.TransactionClient;
type FinanceCheck = Prisma.FinanceCheckGetPayload<object>;
export function checkBankAccounts(
  bookId: string,
  branchId: string,
): Prisma.FinanceSettlementAccountWhereInput {
  return {
    ...settlementAccountBookWhere(bookId),
    branchId,
    kind: 'BANK',
    isActive: true,
    isExternal: false,
    deletedAt: null,
  };
}
export function supplierChequePayments(
  check: FinanceCheck,
): Prisma.FinanceSupplierPaymentRevisionWhereInput {
  return {
    purchaseId: check.purchaseId!,
    status: { in: ['PARTIALLY_PAID', 'PAID'] },
    checkDebit: null,
    brokerTransfer: null,
    transferAt: { not: null },
    paidAmount: { gt: 0 },
    account: {
      ...checkBankAccounts(check.bookId, check.branchId),
      bankId: check.bankId,
      currencyCode: check.currencyCode,
    },
    paymentReference: {
      in: [
        check.number,
        ...(check.secureIdentifier ? [check.secureIdentifier] : []),
      ],
    },
  };
}
export async function postCheckMovement(
  tx: Tx,
  check: FinanceCheck,
  command: FinanceCheckCommand,
  at: Date,
  amount: Prisma.Decimal,
  actorId: string,
  fingerprint: string,
) {
  await assertFinanceFiscalWrite(tx, at);
  if (check.type === 'PAYABLE') {
    if (!command.supplierPaymentId || command.bankAccountId)
      throw new BadRequestException('پرداخت واقعی خرید را انتخاب کنید.');
    const paid = await tx.financeSupplierPaymentRevision.findFirst({
      where: {
        ...supplierChequePayments(check),
        id: uuid(command.supplierPaymentId)!,
        paidAmount: amount,
      },
    });
    if (
      !paid?.accountId ||
      !paid.transferAt ||
      financeFiscalDay(paid.transferAt) !== financeFiscalDay(at)
    )
      throw new ConflictException(
        'پرداخت باید متعلق به همین خرید، مبلغ، تاریخ و شماره چک باشد.',
      );
    return {
      bankAccountId: paid.accountId,
      bankAmount: amount.negated(),
      supplierPaymentId: paid.id,
    };
  }
  if (!command.bankAccountId || command.supplierPaymentId)
    throw new BadRequestException('حساب بانکی دریافت‌کننده را انتخاب کنید.');
  const account = await tx.financeSettlementAccount.findFirst({
    where: {
      ...checkBankAccounts(check.bookId, check.branchId),
      currencyCode: check.currencyCode,
      id: uuid(command.bankAccountId)!,
    },
  });
  if (!account)
    throw new BadRequestException('حساب بانکی در دفتر و ارز چک معتبر نیست.');
  let source = check;
  while (!source.paymentId && source.replacementOfId)
    source = await tx.financeCheck.findUniqueOrThrow({
      where: { id: source.replacementOfId },
    });
  if (!source.paymentId || !check.contractId)
    throw new ConflictException('ردیف دریافت چک یافت نشد.');
  const receiptId = await collectChequeReceipt(tx, {
    contractId: check.contractId,
    sourceId: source.paymentId,
    eventId: command.operationId,
    fingerprint,
    amount,
    accountId: account.id,
    actorId,
    at,
    checkNumber: check.number,
    bankId: check.bankId,
    secureIdentifier: check.secureIdentifier,
    issuer: check.issuer,
    dueDate: check.dueDate,
    reason: command.reason,
    documentVersionId: command.documentVersionId!,
  });
  return { bankAccountId: account.id, bankAmount: amount, receiptId };
}
