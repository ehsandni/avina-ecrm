import { gatewayBankIdentity } from '../../site-commerce/guest-receipt-source.public';
import { capturePostingEffect } from '../accounting/daily-posting-source';
import {
  standaloneReceiptChoices,
  standaloneReceiptsForBankIdentity,
  standaloneGatewayReceipt,
} from '../../site-commerce/gateway-settlement-source.public';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@nora/database';
import type { AuthenticatedActor } from '@nora/contracts';
import { DatabaseService } from '../../database/database.service';
import {
  gatewayReceiptChoices,
  gatewaySettlementSource,
} from '../../sales/gateway-settlement-source.public';
import { assertFinancialProofVersion } from '../../documents/financial-proof.public';
import { bankScope } from '../payments/broker-transfer';
import {
  assertFinanceFiscalWrite,
  FinanceFiscalStorage,
  financeIssuerIds,
  settlementAccountBookWhere,
} from '../fiscal-context/finance-fiscal-storage';
import * as v from '../accounting/accounting.validation';
export interface GatewayBankSettlementCommand {
  operationId: string;
  accountId: string;
  reference: string;
  amount: string;
  currencyCode: string;
  fee?: string | null;
  occurredAt: string;
  documentId: string;
  documentVersionId: string;
  reason: string;
  allocations: {
    paymentId?: string;
    websiteReceiptId?: string;
    amount: string;
  }[];
}
// An unassigned site receipt cannot identify a book on a shared branch.
async function singleBookBranch(
  tx: Prisma.TransactionClient,
  branchId: string,
) {
  return (await tx.accountingBook.count({ where: { branchId } })) === 1;
}

@Injectable()
export class GatewayBankSettlementService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}
  private async scope(tx: Prisma.TransactionClient, actor: AuthenticatedActor) {
    const fiscal = new FinanceFiscalStorage().current();
    if (!fiscal || fiscal.isAggregate || fiscal.actorId !== actor.userId)
      throw new ForbiddenException();
    const { book } = await bankScope(tx, actor);
    if (
      !book.legalEntityId ||
      fiscal.company?.id !== book.legalEntityId ||
      fiscal.bookId !== book.id
    )
      throw new ForbiddenException();
    return book;
  }

  private permission(actor: AuthenticatedActor) {
    if (
      !actor.permissions.includes('finance.read') ||
      !actor.permissions.includes('finance.receipt.approve')
    )
      throw new ForbiddenException();
  }
  async choices(accountId: string, search: string, actor: AuthenticatedActor) {
    this.permission(actor);
    return this.db.client.$transaction(async (tx) => {
      const book = await this.scope(tx, actor);
      const account = await tx.financeSettlementAccount.findFirst({
        where: {
          id: v.uuid(accountId)!,
          ...settlementAccountBookWhere(book.id),
          branchId: book.branchId,
          isActive: true,
          isExternal: false,
          deletedAt: null,
          kind: 'BANK',
        },
      });
      if (!account?.branchId) throw new NotFoundException();
      const q = (search ?? '').trim().slice(0, 100);
      const native = await gatewayReceiptChoices(
        tx,
        account.branchId,
        financeIssuerIds() ?? [],
        account.id,
        q,
      );
      const standalone =
        book.legalEntityId &&
        (await tx.legalEntity.count({
          where: { id: book.legalEntityId, code: 'NIYAYESH_SEIR_SAHAR' },
        })) &&
        account.currencyCode === 'IRR'
          ? await standaloneReceiptChoices(
              tx,
              account.branchId,
              q,
              account.id,
              await singleBookBranch(tx, book.branchId),
            )
          : [];
      return [
        ...native.map((r) => ({
          paymentId: r.id,
          contract: r.contract.contractNumber,
          reference: r.paymentReference,
          amount: r.amount.toString(),
        })),
        ...standalone.map((r) => ({
          websiteReceiptId: r.id,
          contract: r.contractNumber,
          reference: r.bankReference,
          amount: r.amountRial.toString(),
        })),
      ];
    });
  }
  async list(actor: AuthenticatedActor) {
    if (!actor.permissions.includes('finance.read'))
      throw new ForbiddenException();
    return this.db.client.$transaction(async (tx) => {
      const book = await this.scope(tx, actor);
      const rows = await tx.financeGatewaySettlement.findMany({
        where: {
          bookId: book.id,
          occurredAt: new FinanceFiscalStorage().range(book.id)!,
          account: {
            branchId: book.branchId,
            ...settlementAccountBookWhere(book.id),
          },
        },
        include: { allocations: true },
        orderBy: { occurredAt: 'desc' },
        take: 200,
      });
      return rows.map((r) => ({
        ...r,
        amount: r.amount.toString(),
        fee: r.fee?.toString() ?? null,
        allocations: r.allocations.map((a) => ({
          ...a,
          amount: a.amount.toString(),
        })),
        occurredAt: r.occurredAt.toISOString(),
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }
  async register(
    input: GatewayBankSettlementCommand,
    actor: AuthenticatedActor,
  ) {
    this.permission(actor);
    const id = v.uuid(input?.operationId)!,
      accountId = v.uuid(input.accountId)!,
      documentId = v.uuid(input.documentId)!,
      documentVersionId = v.uuid(input.documentVersionId)!;
    const amount = new Prisma.Decimal(v.decimalAtScale(input.amount, 4)),
      fee =
        input.fee === undefined || input.fee === null || input.fee === ''
          ? null
          : new Prisma.Decimal(v.decimalAtScale(input.fee, 4));
    const reference = v.text(input.reference, 160, true),
      reason = v.text(input.reason, 2000, true),
      occurredAt = new Date(input.occurredAt);
    if (
      !amount.gt(0) ||
      (fee && fee.lt(0)) ||
      !/^[A-Z]{3}$/.test(input.currencyCode) ||
      !Number.isFinite(occurredAt.getTime()) ||
      occurredAt > new Date() ||
      !Array.isArray(input.allocations) ||
      !input.allocations.length ||
      input.allocations.length > 200
    )
      throw new BadRequestException('اطلاعات تسویه بانکی معتبر نیست.');
    const keys = input.allocations.map(
      (r) => r.paymentId ?? r.websiteReceiptId,
    );
    if (new Set(keys).size !== keys.length)
      throw new BadRequestException('هر پرداخت یک‌بار تخصیص داده شود.');
    const allocations = input.allocations
      .map((row) => {
        if (Boolean(row.paymentId) === Boolean(row.websiteReceiptId))
          throw new BadRequestException(
            'یک منبع پرداخت معتبر برای هر ردیف لازم است.',
          );
        const value = new Prisma.Decimal(v.decimalAtScale(row.amount, 4));
        if (!value.gt(0))
          throw new BadRequestException('مبلغ تخصیص باید مثبت باشد.');
        return {
          paymentId: row.paymentId ? v.uuid(row.paymentId)! : null,
          websiteReceiptId: row.websiteReceiptId
            ? v.uuid(row.websiteReceiptId)!
            : null,
          amount: value,
        };
      })
      .sort((a, b) =>
        (a.paymentId ?? a.websiteReceiptId!).localeCompare(
          b.paymentId ?? b.websiteReceiptId!,
        ),
      );
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          actor.userId,
          id,
          accountId,
          reference,
          amount.toString(),
          input.currencyCode,
          fee?.toString() ?? null,
          occurredAt,
          documentId,
          documentVersionId,
          reason,
          allocations,
        ]),
      )
      .digest('hex');
    return this.db.client.$transaction(async (tx) => {
      const book = await this.scope(tx, actor);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'gateway-settlement:' + id},0))::text`;
      const replay = await tx.financeGatewaySettlement.findUnique({
        where: { id },
      });
      if (replay) {
        if (replay.bookId !== book.id || replay.fingerprint !== fingerprint)
          throw new ConflictException(
            'شناسه تسویه با اطلاعات دیگری ثبت شده است.',
          );
        return {
          id: replay.id,
          status: replay.status,
          version: replay.version,
        };
      }
      await assertFinanceFiscalWrite(tx, occurredAt);
      const account = await tx.financeSettlementAccount.findFirst({
        where: {
          ...settlementAccountBookWhere(book.id),
          id: accountId,
          branchId: book.branchId,
          currencyCode: input.currencyCode,
          kind: 'BANK',
          isActive: true,
          deletedAt: null,
          isExternal: false,
        },
      });
      if (!account?.branchId)
        throw new NotFoundException('حساب بانکی هم‌ارز در دفتر فعال یافت نشد.');
      await assertFinancialProofVersion(tx, {
        documentId,
        versionId: documentVersionId,
        branchId: account.branchId,
      });
      if (
        !(await tx.document.count({
          where: {
            id: documentId,
            sourceModule: 'FINANCE',
            sourceEntityType: 'gateway_bank_settlement',
            sourceEntityId: id,
            documentType: { domain: 'FINANCE' },
          },
        }))
      )
        throw new BadRequestException('مدرک به همین تسویه بانکی تعلق ندارد.');
      const identities = new Set<string>();
      for (const allocation of allocations) {
        const sourceId = allocation.paymentId ?? allocation.websiteReceiptId!;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'gateway-allocation:' + sourceId},0))::text`;
        let sourceAmount: Prisma.Decimal,
          sourceCurrency: string,
          bankIdentity: string;
        if (allocation.paymentId) {
          const source = await gatewaySettlementSource(
            tx,
            allocation.paymentId,
            [book.branchId],
            financeIssuerIds() ?? [],
          );
          if (!source || source.financeReceiptAccountId !== accountId)
            throw new NotFoundException(
              'دریافت درگاه معتبر با حساب انتخابی یافت نشد.',
            );
          bankIdentity = source.financePaymentReference ?? source.id;
          sourceAmount = source.amount;
          sourceCurrency = source.currencyCode;
        } else {
          const company = await tx.legalEntity.findUnique({
            where: { id: book.legalEntityId! },
            select: { code: true },
          });
          if (company?.code !== 'NIYAYESH_SEIR_SAHAR')
            throw new NotFoundException();
          const source = await standaloneGatewayReceipt(
            tx,
            allocation.websiteReceiptId!,
            account.branchId,
          );
          if (
            !source ||
            (source.destinationAccountId
              ? source.destinationAccountId !== accountId
              : !(await singleBookBranch(tx, book.branchId)))
          )
            throw new NotFoundException();
          bankIdentity = gatewayBankIdentity(
            source.terminalId,
            source.bankReference,
          );
          sourceAmount = source.amountRial;
          sourceCurrency = 'IRR';
        }
        if (identities.has(bankIdentity))
          throw new ConflictException(
            'این تراکنش بانکی بیش از یک بار در تسویه انتخاب شده است.',
          );
        identities.add(bankIdentity);
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'gateway-identity:' + bankIdentity},0))::text`;
        const counterparts = bankIdentity.startsWith('SEP-')
          ? await standaloneReceiptsForBankIdentity(tx, bankIdentity)
          : [];
        const previous = await tx.financeGatewaySettlementAllocation.aggregate({
          where: {
            OR: [
              ...(allocation.paymentId
                ? [{ paymentId: allocation.paymentId }]
                : []),
              { payment: { financePaymentReference: bankIdentity } },
              {
                websiteReceiptId: {
                  in: [
                    ...counterparts.map((r) => r.id),
                    ...(allocation.websiteReceiptId
                      ? [allocation.websiteReceiptId]
                      : []),
                  ],
                },
              },
            ],

            settlement: { status: { not: 'REJECTED' } },
          },
          _sum: { amount: true },
        });
        if (
          sourceCurrency !== input.currencyCode ||
          (previous._sum.amount ?? new Prisma.Decimal(0))
            .add(allocation.amount)
            .gt(sourceAmount)
        )
          throw new ConflictException(
            'جمع تخصیص‌ها از مبلغ پرداخت معتبر بیشتر است یا ارز متفاوت است.',
          );
      }
      const gross = allocations.reduce(
        (sum, r) => sum.add(r.amount),
        new Prisma.Decimal(0),
      );
      if (fee && !gross.sub(fee).eq(amount))
        throw new BadRequestException(
          'مبلغ و کارمزد اظهارشده با تخصیص‌ها برابر نیست.',
        );
      await tx.financeGatewaySettlement.create({
        data: {
          id,
          bookId: book.id,
          accountId,
          reference,
          amount,
          fee,
          currencyCode: input.currencyCode,
          occurredAt,
          documentId,
          documentVersionId,
          actorId: actor.userId,
          reason,
          fingerprint,
          allocations: {
            create: allocations.map((a) => ({ ...a, id: randomUUID() })),
          },
        },
      });
      return {
        id,
        status: 'NEW',
        version: 1,
        gross: gross.toString(),
        difference: gross.sub(amount).toString(),
      };
    });
  }
  async decide(
    id: string,
    input: {
      operationId: string;
      expectedVersion: number;
      action: 'APPROVE' | 'REJECT';
      reason: string;
    },
    actor: AuthenticatedActor,
  ) {
    this.permission(actor);
    const operationId = v.uuid(input?.operationId)!,
      reason = v.text(input.reason, 2000, true);
    if (
      !['APPROVE', 'REJECT'].includes(input.action) ||
      input.expectedVersion !== 1
    )
      throw new BadRequestException('تصمیم تسویه معتبر نیست.');
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          id,
          actor.userId,
          input.expectedVersion,
          input.action,
          reason,
        ]),
      )
      .digest('hex');
    return this.db.client.$transaction(async (tx) => {
      const book = await this.scope(tx, actor);
      await tx.$queryRaw`SELECT id FROM finance_gateway_settlements WHERE id=${v.uuid(id)}::uuid FOR UPDATE`;
      const row = await tx.financeGatewaySettlement.findFirst({
        where: {
          id,
          bookId: book.id,
          account: {
            branchId: book.branchId,
            ...settlementAccountBookWhere(book.id),
          },
        },
        include: { account: { select: { branchId: true } } },
      });
      if (!row?.account.branchId) throw new NotFoundException();
      const replay = await tx.auditEvent.findUnique({
        where: { id: operationId },
      });
      if (replay) {
        if (
          replay.entityId !== id ||
          (replay.metadata as Record<string, unknown> | null)?.fingerprint !==
            fingerprint
        )
          throw new ConflictException();
        return { id, status: row.status, version: row.version };
      }
      const period = await assertFinanceFiscalWrite(tx, row.occurredAt);
      if (row.status !== 'NEW' || row.version !== input.expectedVersion)
        throw new ConflictException('تسویه قبلاً بررسی شده است.');
      if (input.action === 'APPROVE')
        await assertFinancialProofVersion(tx, {
          documentId: row.documentId,
          versionId: row.documentVersionId,
          branchId: row.account.branchId,
        });
      const status = input.action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      if (period && input.action === 'APPROVE') {
        const totals = await tx.financeGatewaySettlementAllocation.aggregate({
          where: { settlementId: id },
          _sum: { amount: true },
        });
        await capturePostingEffect(tx, {
          identity: 'GATEWAY_SETTLEMENT:' + id,
          kind: 'GATEWAY_SETTLEMENT',
          bookId: book.id,
          periodId: period.id,
          branchId: row.account.branchId,
          settlementId: id,
          sourceVersion: '2',
          occurredAt: row.occurredAt,
          amount: row.amount,
          currency: row.currencyCode,
          facts: {
            accountId: row.accountId,
            reference: row.reference,
            gross: totals._sum.amount?.toString() ?? null,
            net: row.amount.toString(),
            fee: row.fee?.toString() ?? null,
            documentVersionId: row.documentVersionId,
          },
        });
      }
      await tx.financeGatewaySettlement.update({
        where: { id },
        data: { status, version: 2 },
      });
      await tx.auditEvent.create({
        data: {
          id: operationId,
          actorUserId: actor.userId,
          action: 'FINANCE_GATEWAY_SETTLEMENT_DECISION',
          entityType: 'gateway_bank_settlement',
          entityId: id,
          outcome: 'SUCCESS',
          metadata: {
            fingerprint,
            reason,
            fromStatus: row.status,
            toStatus: status,
            bookId: book.id,
            documentVersionId: row.documentVersionId,
          },
        },
      });
      return { id, status, version: 2 };
    });
  }
}
