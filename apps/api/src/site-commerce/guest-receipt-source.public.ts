import { createHash } from 'node:crypto';
import type { Prisma } from '@nora/database';
import { ConflictException, NotFoundException } from '@nestjs/common';

export function gatewayBankIdentity(terminal: string, reference: string) {
  return (
    'SEP-' +
    createHash('sha256')
      .update(terminal + ':' + reference)
      .digest('hex')
      .slice(0, 40)
  );
}

export async function lockGatewayIdentity(
  tx: Prisma.TransactionClient,
  identity: string,
) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${identity},0))`;
}

// Only the first owner of a verified bank transaction may affect a contract or the ledger.
export async function assertGuestHasNoEffect(
  tx: Prisma.TransactionClient,
  identity: string,
) {
  const claimed = await tx.$queryRaw<{ id: string }[]>`
    SELECT r.id FROM website_contract_payments r
    WHERE 'SEP-' || substr(encode(sha256(convert_to(r."terminalId" || ':' || r."bankReference",'UTF8')),'hex'),1,40)=${identity}
    AND (EXISTS (SELECT 1 FROM sales_receipt_allocations a WHERE a."websiteReceiptId"=r.id)
      OR EXISTS (SELECT 1 FROM accounting_posting_effects e WHERE e."guestReceiptId"=r.id)) LIMIT 1`;
  if (claimed.length)
    throw new ConflictException(
      'این تراکنش بانکی قبلاً در مسیر رسید مهمان استفاده شده است.',
    );
}

type Tx = Prisma.TransactionClient;
const select = {
  id: true,
  branchId: true,
  receiptNumber: true,
  customerName: true,
  contractNumber: true,
  amountRial: true,
  terminalId: true,
  bankReference: true,
  trackingNumber: true,
  verifiedAt: true,
  destinationAccountId: true,
  contractAllocations: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      amount: true,
      createdAt: true,
      reason: true,
      actor: { select: { displayName: true } },
      targetContract: { select: { contractNumber: true } },
      matchedCustomer: { select: { displayName: true } },
      guestPosting: { select: { state: true } },
    },
  },
  gatewayAllocations: {
    where: { settlement: { status: 'APPROVED' } },
    select: { amount: true },
  },
  guestPosting: { select: { state: true } },
} satisfies Prisma.WebsiteContractPaymentSelect;
export type Receipt = Prisma.WebsiteContractPaymentGetPayload<{
  select: typeof select;
}>;
function visibleInBook(book: {
  id: string;
  branchId: string;
}): Prisma.WebsiteContractPaymentWhereInput {
  return {
    branchId: book.branchId,
    contractAllocations: { every: { bookId: book.id } },
    AND: [
      { OR: [{ guestPosting: null }, { guestPosting: { bookId: book.id } }] },
    ],
  };
}
export async function reviewReceipt(
  tx: Tx,
  id: string,
  book: { id: string; branchId: string },
  end: Date,
) {
  const row = await tx.websiteContractPayment.findFirst({
    where: { id, ...visibleInBook(book), verifiedAt: { lt: end } },
    select,
  });
  if (!row)
    throw new NotFoundException(
      'رسید تأییدشده در شرکت، شعبه و دوره انتخابی یافت نشد.',
    );
  return row;
}
export function reviewReceipts(
  tx: Tx,
  book: { id: string; branchId: string },
  verifiedAt: Prisma.DateTimeFilter,
  q: string,
  page: number,
) {
  return tx.websiteContractPayment.findMany({
    where: {
      ...visibleInBook(book),
      verifiedAt,
      ...(q
        ? {
            OR: [
              'contractNumber',
              'bankReference',
              'trackingNumber',
              'customerName',
            ].map((key) => ({
              [key]: { contains: q, mode: 'insensitive' },
            })),
          }
        : {}),
    },
    orderBy: [{ verifiedAt: 'desc' }, { id: 'asc' }],
    skip: (page - 1) * 25,
    take: 26,
    select,
  });
}

export function verifiedGuestReceipt(tx: Tx, id: string) {
  return tx.websiteContractPayment.findUniqueOrThrow({
    where: { id },
    select: {
      id: true,
      branchId: true,
      amountRial: true,
      verifiedAt: true,
      terminalId: true,
      bankReference: true,
      trackingNumber: true,
      destinationAccountId: true,
      attempt: true,
    },
  });
}
export async function lockReceiptForMatch(
  tx: Tx,
  id: string,
  book: { id: string; branchId: string },
  end: Date,
) {
  const where = { id, ...visibleInBook(book), verifiedAt: { lt: end } };
  const ref = await tx.websiteContractPayment.findFirst({
    where,
    select: { terminalId: true, bankReference: true },
  });
  if (!ref) throw new NotFoundException();
  const identity = gatewayBankIdentity(ref.terminalId, ref.bankReference);
  await lockGatewayIdentity(tx, identity);
  await tx.$queryRaw`SELECT id FROM website_contract_payments WHERE id=${id}::uuid FOR UPDATE`;
  return identity;
}
