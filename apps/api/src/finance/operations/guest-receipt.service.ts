import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { AuthenticatedActor } from '@nora/contracts';
import { Prisma } from '@nora/database';
import { DatabaseService } from '../../database/database.service';
import { assertFinancialProofVersion } from '../../documents/financial-proof.public';
import {
  allocateGuestToContract,
  guestAllocationTargets,
  receiptAllocationReplay,
} from '../../sales/sales-receipt-allocation.public';
import {
  nativeGatewayOwnsReceipt,
  nativeGatewayIdentities,
} from '../../sales/gateway-settlement-source.public';
import {
  lockReceiptForMatch,
  reviewReceipts,
  reviewReceipt as receipt,
  type Receipt,
  gatewayBankIdentity,
} from '../../site-commerce/guest-receipt-source.public';
import { bankScope } from '../payments/broker-transfer';
import {
  FinanceFiscalStorage,
  assertFinanceFiscalWrite,
} from '../fiscal-context/finance-fiscal-storage';
import {
  captureGuestPosting,
  guestCompany,
  guestDestinationMatches,
} from '../accounting/guest-receipt-posting';
import * as v from '../accounting/accounting.validation';

type Tx = Prisma.TransactionClient;
const fiscal = new FinanceFiscalStorage();
async function scope(tx: Tx, actor: AuthenticatedActor, write = false) {
  const request = fiscal.current();
  if (
    !actor.permissions.includes('finance.read') ||
    (write && !actor.permissions.includes('finance.receipt.approve')) ||
    !request ||
    request.actorId !== actor.userId ||
    request.isAggregate ||
    request.companySelection !== guestCompany
  )
    throw new ForbiddenException();
  const { book } = await bankScope(tx, actor);
  const companyId = book.legalEntityId;
  if (
    !companyId ||
    request.company?.id !== companyId ||
    !(await tx.legalEntity.findFirst({
      where: { id: companyId, code: guestCompany, isActive: true },
    }))
  )
    throw new NotFoundException();
  return { book, companyId, range: fiscal.range(book.id)! };
}

function sum(rows: { amount: Prisma.Decimal }[]) {
  return rows.reduce(
    (total, row) => total.plus(row.amount),
    new Prisma.Decimal(0),
  );
}
function serialize(row: Receipt, nativeSettled: Prisma.Decimal | undefined) {
  const native = nativeSettled !== undefined;
  const free = native
    ? new Prisma.Decimal(0)
    : row.amountRial.minus(sum(row.contractAllocations));
  return {
    id: row.id,
    number: 'NSS-P-' + row.receiptNumber.toString().padStart(8, '0'),
    branchId: row.branchId,
    payer: row.customerName,
    declared: row.contractNumber,
    site: 'nss',
    currency: 'IRR',
    terminal: row.terminalId,
    bankReference: row.bankReference,
    tracking: row.trackingNumber,
    verifiedAt: row.verifiedAt,
    amount: row.amountRial.toFixed(0),
    free: free.toFixed(0),
    bankSettled: sum(row.gatewayAllocations)
      .plus(nativeSettled ?? 0)
      .toFixed(0),
    status: native
      ? 'NATIVE'
      : free.isZero()
        ? 'ALLOCATED'
        : free.eq(row.amountRial)
          ? 'PENDING'
          : 'PARTIAL',
    accounting: row.guestPosting?.state ?? null,
    allocations: row.contractAllocations.map((a) => ({
      id: a.id,
      number: a.targetContract.contractNumber,
      customer: a.matchedCustomer?.displayName,
      amount: a.amount.toFixed(0),
      reason: a.reason,
      reviewer: a.actor.displayName,
      accounting: a.guestPosting?.state ?? null,
      at: a.createdAt,
    })),
  };
}

@Injectable()
export class GuestReceiptService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}
  list(
    actor: AuthenticatedActor,
    search: unknown,
    page: number,
    prior: boolean,
  ) {
    const q = v.text(search, 100);
    return this.db.client.$transaction(async (tx) => {
      const { book, range } = await scope(tx, actor);
      const rows = await reviewReceipts(
        tx,
        book,
        prior ? { lt: range.gte } : range,
        q,
        page,
      );
      const visible = rows.slice(0, 25);
      const identities = visible.map((r) =>
        gatewayBankIdentity(r.terminalId, r.bankReference),
      );
      const owned = await nativeGatewayIdentities(tx, identities, book.id);
      const data = visible.map((r, index) =>
        serialize(r, owned.get(identities[index]!)),
      );
      return { data, more: rows.length > 25 };
    });
  }
  targets(actor: AuthenticatedActor, id: string, number: unknown) {
    return this.db.client.$transaction(async (tx) => {
      const { book, range, companyId } = await scope(tx, actor, true);
      await receipt(tx, id, book, range.lt);
      return guestAllocationTargets(
        tx,
        book.branchId,
        companyId,
        v.text(number, 40, true),
      );
    });
  }
  sync(actor: AuthenticatedActor, id: string) {
    return this.db.client.$transaction(async (tx) => {
      const { book, range } = await scope(tx, actor, true);
      await receipt(tx, id, book, range.lt);
      await captureGuestPosting(tx, id);
      return {
        state:
          (
            await tx.accountingPostingEffect.findUnique({
              where: { guestReceiptId: id },
            })
          )?.state ?? null,
      };
    });
  }
  async allocate(actor: AuthenticatedActor, id: string, input: unknown) {
    const p = v.object(input),
      operationId = v.uuid(p.operationId)!,
      targetContractId = v.uuid(p.contractId)!,
      matchedCustomerId = v.uuid(p.customerId)!,
      reason = v.text(p.reason, 500, true);
    const amountText = v.text(p.amount, 18, true),
      expectedFree = v.text(p.expectedFree, 18, true);
    if (
      !/^[1-9][0-9]*$/.test(amountText) ||
      !/^[1-9][0-9]*$/.test(expectedFree) ||
      p.currency !== 'IRR' ||
      !Number.isSafeInteger(p.version) ||
      p.evidenceReviewed !== true ||
      reason.length < 10
    )
      throw new BadRequestException(
        'تأیید مدرک، علت تطبیق، نسخه قرارداد و مبلغ صحیح ریالی لازم است.',
      );
    const proofVersionId = p.documentVersionId
      ? v.uuid(p.documentVersionId)!
      : null;
    const documentId = p.documentId ? v.uuid(p.documentId)! : null;
    if (!!proofVersionId !== !!documentId) throw new BadRequestException();
    const version = Number(p.version),
      amount = new Prisma.Decimal(amountText);
    return this.db.client.$transaction(async (tx) => {
      const { book, range, companyId } = await scope(tx, actor, true);
      if (p.bookId !== book.id)
        throw new ConflictException('دفتر انتخاب‌شده تغییر کرده است.');
      const identity = await lockReceiptForMatch(tx, id, book, range.lt);
      const fingerprint = createHash('sha256')
        .update(
          JSON.stringify([
            id,
            book.id,
            targetContractId,
            matchedCustomerId,
            amountText,
            expectedFree,
            version,
            reason,
            proofVersionId,
            documentId,
          ]),
        )
        .digest('hex');
      const replay = await receiptAllocationReplay(
        tx,
        operationId,
        actor.branchIds,
        actor.userId,
        fingerprint,
      );
      if (replay) return { id: replay.id };
      const row = await receipt(tx, id, book, range.lt);
      const free = row.amountRial.minus(sum(row.contractAllocations));
      if (!free.eq(expectedFree) || amount.gt(free))
        throw new ConflictException(
          'مانده آزاد رسید کافی نیست یا تغییر کرده است.',
        );
      if (
        (await nativeGatewayOwnsReceipt(tx, identity)) ||
        !(await guestDestinationMatches(tx, book.id, row))
      )
        throw new ConflictException(
          'این تراکنش به دریافت سفارش یا دفتر دیگری تعلق دارد.',
        );
      await assertFinanceFiscalWrite(tx, new Date());
      if (documentId && proofVersionId) {
        const proof = await assertFinancialProofVersion(tx, {
          documentId,
          versionId: proofVersionId,
          branchId: book.branchId,
        });
        if (
          proof.sourceModule !== 'FINANCE' ||
          proof.sourceEntityType !== 'guest_receipt' ||
          proof.sourceEntityId !== id
        )
          throw new BadRequestException('مدرک به این رسید تعلق ندارد.');
      }
      const result = await allocateGuestToContract(tx, {
        id: operationId,
        websiteReceiptId: id,
        branchId: book.branchId,
        bookId: book.id,
        legalEntityId: companyId,
        actorId: actor.userId,
        targetContractId,
        matchedCustomerId,
        amount,
        reason,
        version,
        fingerprint,
        proofVersionId,
      });
      await captureGuestPosting(tx, id);
      return { id: result.id };
    });
  }
}
