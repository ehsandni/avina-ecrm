import { recordPostingCheck } from '../accounting/daily-posting-check';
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
import type {
  AuthenticatedActor,
  FinanceAuthorizationCommand,
  FinanceAuthorizationType,
  FinanceCheckCommand,
  FinanceContractWorkflowView,
  FinanceWorkflowCheckInput,
} from '@nora/contracts';
import { contractChequeReceipts } from '../../sales/financial-workflow-facts.public';
import {
  reservationFinancePacket,
  cancellationPurchases,
  contractChequePurchases,
} from '../../reservations/finance-review-packet.public';
import type { TreasuryCheckRegistration } from '@nora/contracts';
import {
  BANK_CHECK_ACTIONS,
  FINANCE_AUTHORIZATION_TYPES,
} from '@nora/contracts';
import { DatabaseService } from '../../database/database.service';
import {
  financialWorkflowFacts,
  salesDocumentContract,
} from '../../sales/financial-workflow-facts.public';
import { reservationDocumentContract } from '../../reservations/financial-document-contract.public';
import { applyFinanceContractLifecycle } from '../../sales/finance-contract-lifecycle.public';
import { LegalEntitiesService } from '../../legal-entities/legal-entities.service';
import { MasterProcurementDirectory } from '../../master-data/master-procurement-directory';
import { assertFinancialProofVersion } from '../../documents/financial-proof.public';
import { bankScope } from '../payments/broker-transfer';
import {
  checkBankAccounts,
  postCheckMovement,
  supplierChequePayments,
} from './check-bank-movement';
import {
  evaluateContractWorkflow,
  hasDeferredTravelBalance,
} from './contract-workflow-policy';
import * as v from '../accounting/accounting.validation';

function text(value: unknown, label: string, max: number, optional = false) {
  const result = v.text(value, max, !optional);
  if (!optional && !result)
    throw new BadRequestException(label + ' الزامی است.');
  return result;
}
const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
type Tx = Prisma.TransactionClient;

@Injectable()
export class FinanceContractWorkflow {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(LegalEntitiesService)
    private readonly entities: LegalEntitiesService,
    @Inject(MasterProcurementDirectory)
    private readonly directory: MasterProcurementDirectory,
  ) {}

  async documentAccess(
    row: {
      sourceEntityType: string | null;
      sourceEntityId: string | null;
      branchId?: string | null;
      createdByUserId?: string;
      documentType: { domain: string };
      relations?: { sourceEntityType: string; sourceEntityId: string }[];
    },
    actor: AuthenticatedActor,
  ) {
    const sources = [
      { type: row.sourceEntityType, id: row.sourceEntityId },
      ...(row.relations ?? []).map((r) => ({
        type: r.sourceEntityType,
        id: r.sourceEntityId,
      })),
    ];
    for (const source of sources) {
      if (!source.type || !source.id || !/^[0-9a-f-]{36}$/i.test(source.id))
        continue;
      if (source.type === 'gateway_bank_settlement') {
        if (
          !actor.permissions.includes('finance.read') ||
          !row.branchId ||
          !actor.branchIds.includes(row.branchId)
        )
          throw new ForbiddenException();
        const context = (await this.entities.current(actor)).data;
        const books = await this.db.client.accountingBook.findMany({
          where: {
            branchId: row.branchId,
            active: true,
            legalEntityId: { not: null },
          },
          take: 2,
          select: { id: true, legalEntityId: true },
        });
        const settlement =
          await this.db.client.financeGatewaySettlement.findUnique({
            where: { id: source.id },
            select: { bookId: true },
          });
        if (
          context.isAggregate ||
          books.length !== 1 ||
          context.legalEntity?.id !== books[0]?.legalEntityId ||
          (settlement
            ? settlement.bookId !== books[0]?.id
            : actor.userId !== row.createdByUserId ||
              !actor.permissions.includes('finance.receipt.approve'))
        )
          throw new ForbiddenException();
      }
      if (source.type === 'finance_mission_payment') {
        if (
          !actor.permissions.includes('finance.read') ||
          !row.branchId ||
          !actor.branchIds.includes(row.branchId)
        )
          throw new ForbiddenException();
        const request =
          await this.db.client.financeOperationalRequest.findFirst({
            where: {
              id: source.id,
              branchId: row.branchId,
              kind: 'PETTY_CASH_ADVANCE',
              hrRecordId: { not: null },
            },
            select: {
              fiscalPeriod: {
                select: { book: { select: { legalEntityId: true } } },
              },
            },
          });
        const context = (await this.entities.current(actor)).data;
        if (
          !request?.fiscalPeriod?.book.legalEntityId ||
          context.isAggregate ||
          context.legalEntity?.id !== request.fiscalPeriod.book.legalEntityId
        )
          throw new ForbiddenException();
      }
      if (source.type === 'finance_check') {
        if (!actor.permissions.includes('finance.read'))
          throw new ForbiddenException();
        const check = await this.db.client.financeCheck.findUnique({
          where: { id: source.id },
          include: { book: { select: { legalEntityId: true } } },
        });
        if (!check || !actor.branchIds.includes(check.branchId))
          throw new NotFoundException();
        const context = (await this.entities.current(actor)).data;
        if (
          context.isAggregate ||
          context.legalEntity?.id !== check.book.legalEntityId
        )
          throw new ForbiddenException('مدرک چک در شرکت مجاز در دسترس نیست.');
        if (
          (await this.db.client.accountingBook.count({
            where: {
              branchId: check.branchId,
              active: true,
              legalEntityId: { not: null },
            },
          })) !== 1
        )
          throw new ForbiddenException(
            'دسترسی شرکت در شعبه مشترک تعیین نشده است.',
          );
      }
      if (row.documentType.domain !== 'TRAVEL') continue;
      const contractId =
        (await salesDocumentContract(this.db.client, source.type, source.id)) ??
        (await reservationDocumentContract(
          this.db.client,
          source.type,
          source.id,
        ));
      if (!contractId) continue;
      const facts = await financialWorkflowFacts(this.db.client, contractId);
      if (!facts) continue;
      if (
        !facts.legalEntityId ||
        !actor.branchIds.includes(facts.branchId) ||
        (await this.db.client.accountingBook.count({
          where: {
            branchId: facts.branchId,
            active: true,
            legalEntityId: { not: null },
          },
        })) !== 1
      )
        throw new NotFoundException();
      const context = (await this.entities.current(actor)).data;
      const selected =
        context.legalEntity?.code === 'JAHAN_ACADEMIA'
          ? 'JAHAN_BASTAN'
          : context.legalEntity?.code;
      const issuer = await this.db.client.legalEntity.findUnique({
        where: { id: facts.legalEntityId! },
        select: { code: true },
      });
      const expected =
        issuer?.code === 'JAHAN_ACADEMIA' ? 'JAHAN_BASTAN' : issuer?.code;
      if (
        (!context.isAggregate && selected !== expected) ||
        (context.isAggregate &&
          !actor.permissions.includes('legal-entity.aggregate.read'))
      )
        throw new ForbiddenException();
      if (
        actor.permissions.includes('reservations.documents.manage') ||
        actor.permissions.includes('finance.financial_release.read')
      )
        continue;
      const salesReader =
        actor.permissions.includes('sales.contracts.read.branch') ||
        actor.permissions.includes('sales.contracts.read.all') ||
        (actor.permissions.includes('sales.contracts.read.own') &&
          facts.ownerUserId === actor.userId);
      if (!salesReader) throw new ForbiddenException();
      await this.assertOperation(this.db.client, contractId, 'RELEASE');
    }
  }

  private async instruments(tx: Tx, contractId: string) {
    const [receipts, purchases] = await Promise.all([
      contractChequeReceipts(tx, contractId),
      contractChequePurchases(tx, contractId),
    ]);
    return [
      ...receipts.map((r) => ({
        id: r.id,
        type: 'RECEIVABLE' as const,
        label: r.paymentReference ?? r.checkSecureIdentifier ?? r.id,
        amount: r.amount.toString(),
        currencyCode: r.currencyCode,
      })),
      ...purchases.map((p) => ({
        id: p.id,
        type: 'PAYABLE' as const,
        label: p.serviceTitleSnapshot + ' · ' + p.supplierNameSnapshot,
        amount: p.amount.toString(),
        currencyCode: p.currencyCode,
      })),
    ];
  }

  async registerInstrument(
    contractId: string,
    input: TreasuryCheckRegistration,
    actor: AuthenticatedActor,
  ) {
    const id = v.uuid(input?.operationId)!,
      sourceId = v.uuid(input.sourceId)!;
    if (!['RECEIVABLE', 'PAYABLE'].includes(input.type))
      throw new BadRequestException('نوع چک معتبر نیست.');
    const fingerprint = hash([contractId, actor.userId, input]);
    return this.db.client.$transaction(async (tx) => {
      const { facts, book } = await this.authorized(
        tx,
        contractId,
        actor,
        'finance.request.manage',
      );
      const replay = await tx.financeCheckEvent.findUnique({ where: { id } });
      if (replay) {
        if (replay.fingerprint !== fingerprint) throw new ConflictException();
        return this.view(tx, contractId);
      }
      if (
        facts.version !== input.contractVersion ||
        facts.status === 'CANCELLED'
      )
        throw new ConflictException('قرارداد تغییر کرده است.');
      const data = await this.checkData(tx, input.check);
      const source = (await this.instruments(tx, contractId)).find(
        (r) => r.id === sourceId && r.type === input.type,
      );
      if (!source || source.currencyCode !== data.currencyCode)
        throw new BadRequestException(
          'منبع چک و ارز آن باید متعلق به همین قرارداد باشند.',
        );
      if (input.type === 'RECEIVABLE') {
        const receipt = (await contractChequeReceipts(tx, contractId)).find(
          (r) => r.id === sourceId,
        );
        if (
          !receipt ||
          !data.amount.eq(receipt.amount) ||
          (receipt.bankId && receipt.bankId !== data.bankId) ||
          (receipt.checkSecureIdentifier &&
            receipt.checkSecureIdentifier !== data.secureIdentifier) ||
          (receipt.checkDueDate &&
            receipt.checkDueDate.getTime() !== data.dueDate.getTime())
        )
          throw new ConflictException('مشخصات چک با ردیف دریافت مطابقت ندارد.');
      } else {
        const committed = await tx.financeCheck.aggregate({
          where: {
            contractId,
            purchaseId: sourceId,
            status: { notIn: ['REPLACED', 'RETURNED', 'CANCELLED'] },
          },
          _sum: { amount: true },
        });
        const closedDebits = await tx.financeCheckEvent.aggregate({
          where: {
            check: {
              contractId,
              purchaseId: sourceId,
              status: { in: ['RETURNED', 'CANCELLED'] },
            },
            bankAmount: { lt: 0 },
          },
          _sum: { bankAmount: true },
        });
        if (
          data.amount
            .add(committed._sum.amount ?? 0)
            .sub(closedDebits._sum.bankAmount ?? 0)
            .gt(source.amount)
        )
          throw new ConflictException(
            'مبلغ چک‌های خرید از مبلغ خرید بیشتر است.',
          );
      }
      const check = await tx.financeCheck.create({
        data: {
          ...data,
          id: randomUUID(),
          contractId,
          branchId: facts.branchId,
          bookId: book.id,
          type: input.type,
          settlesByMovement: true,
          ...(input.type === 'PAYABLE'
            ? { purchaseId: sourceId }
            : { paymentId: sourceId }),
        },
      });
      await recordPostingCheck(tx, {
        data: {
          id,
          checkId: check.id,
          version: 1,
          action: 'REGISTERED',
          actorId: actor.userId,
          reason: data.description,
          fingerprint,
          occurredAt: new Date(),
          snapshot: {
            sourceId,
            contractNumber: facts.contractNumber,
            contractVersion: facts.version,
          },
        },
      });
      return this.view(tx, contractId);
    });
  }
  async view(
    tx: Tx,
    contractId: string,
    now = new Date(),
    includeInstruments = true,
    includeBankChoices = false,
  ): Promise<FinanceContractWorkflowView | null> {
    const facts = await financialWorkflowFacts(tx, contractId);
    if (!facts) return null;
    const [cycle, history] = await Promise.all([
      tx.financeGuaranteeCycle.findUnique({
        where: {
          contractId_sourceFingerprint: {
            contractId,
            sourceFingerprint: facts.fingerprint,
          },
        },
        include: { checks: { orderBy: { createdAt: 'asc' } } },
      }),
      tx.financeContractAuthorization.findMany({
        where: { contractId },
        orderBy: [{ version: 'desc' }, { id: 'asc' }],
      }),
    ]);
    const latest = new Map<string, (typeof history)[number]>();
    for (const row of history)
      if (!latest.has(row.type)) latest.set(row.type, row);
    const active = [...latest.values()].filter(
      (r) =>
        r.sourceFingerprint === facts.fingerprint &&
        (r.type === 'CHECK_DEADLINE_EXTENSION' ||
          !r.expiresAt ||
          r.expiresAt > now),
    );
    const grants = active
      .filter((r) => r.action === 'GRANT')
      .map((r) => r.type as FinanceAuthorizationType);
    const revoked = active
      .filter((r) => r.action === 'REVOKE')
      .map((r) => r.type as FinanceAuthorizationType);
    const extension = active.find(
      (r) => r.type === 'CHECK_DEADLINE_EXTENSION' && r.action === 'GRANT',
    );
    const deadlineAt = cycle?.deadlineAt
      ? (extension?.expiresAt ?? cycle.deadlineAt)
      : null;
    const checks = cycle?.checks ?? [];
    const allChecks = includeInstruments
      ? await tx.financeCheck.findMany({
          where: { contractId },
          include: {
            events: {
              orderBy: { version: 'asc' },
              include: { statementRow: { select: { seq: true } } },
            },
          },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    const movementCheck = includeBankChoices
      ? allChecks.find((c) => c.settlesByMovement)
      : undefined;
    const collectionAccounts = movementCheck
      ? await tx.financeSettlementAccount.findMany({
          where: checkBankAccounts(
            movementCheck.bookId,
            movementCheck.branchId,
          ),
          select: { id: true, title: true, currencyCode: true },
          orderBy: { title: 'asc' },
        })
      : [];
    const payableChecks = includeBankChoices
      ? allChecks.filter(
          (c) =>
            c.settlesByMovement &&
            c.purchaseId &&
            !['REPLACED', 'CLEARED', 'CANCELLED', 'RETURNED'].includes(
              c.status,
            ),
        )
      : [];
    const supplierPayments = payableChecks.length
      ? await tx.financeSupplierPaymentRevision.findMany({
          where: { OR: payableChecks.map(supplierChequePayments) },
          orderBy: { transferAt: 'desc' },
          select: {
            id: true,
            purchaseId: true,
            accountId: true,
            paymentReference: true,
            transferAt: true,
            paidAmount: true,
            account: { select: { bankId: true, currencyCode: true } },
          },
        })
      : [];
    const amendment = await tx.financeOperationalRequest.findFirst({
      where: { contractId, kind: 'CONTRACT_AMENDMENT' },
      orderBy: { createdAt: 'desc' },
      select: {
        status: true,
        revisions: {
          where: { action: { in: ['SUBMIT', 'RESUBMIT'] } },
          take: 1,
          orderBy: { version: 'desc' },
          select: { snapshot: true },
        },
      },
    });
    const pendingAmendment =
      !!amendment &&
      (
        amendment.revisions[0]?.snapshot as
          { sourceFingerprint?: string } | undefined
      )?.sourceFingerprint === facts.fingerprint &&
      amendment.status !== 'APPROVED';
    return {
      version: 2,
      contractId,
      branchId: facts.branchId,
      contractVersion: facts.version,
      fingerprint: facts.fingerprint,
      bookId: cycle?.bookId ?? history[0]?.bookId ?? null,
      canRegisterGuarantees:
        !cycle &&
        (facts.terms.mode === 'INSTALLMENTS' ||
          hasDeferredTravelBalance(
            facts.terms,
            facts.departureDate,
            facts.balances,
          )),
      ...evaluateContractWorkflow({
        terms: facts.terms,
        status: pendingAmendment ? 'PENDING_CONFIRMATION' : facts.status,
        departureDate: facts.departureDate,
        balances: facts.balances,
        checks,
        grants,
        revoked,
        deadlineAt,
        now,
      }),
      deadlineAt: deadlineAt?.toISOString() ?? null,
      balances: facts.balances,
      authorizations: history.map((r) => ({
        id: r.id,
        type: r.type as FinanceAuthorizationType,
        action: r.action as 'GRANT' | 'REVOKE',
        version: r.version,
        reason: r.reason,
        expiresAt: r.expiresAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
      checkSources: includeInstruments
        ? await this.instruments(tx, contractId)
        : [],
      checks: allChecks.map((r) => ({
        settlesByMovement: r.settlesByMovement,
        supplierPayments: supplierPayments
          .filter(
            (p) =>
              p.purchaseId === r.purchaseId &&
              p.account?.bankId === r.bankId &&
              p.account.currencyCode === r.currencyCode &&
              (p.paymentReference === r.number ||
                p.paymentReference === r.secureIdentifier),
          )
          .map((p) => ({
            id: p.id,
            accountId: p.accountId!,
            amount: p.paidAmount!.toString(),
            transferAt: p.transferAt!.toISOString(),
            reference: p.paymentReference!,
          })),
        type: r.type,
        description: r.description,
        location: r.location,
        dueDate: r.dueDate.toISOString().slice(0, 10),
        history: r.events.map((e) => ({
          version: e.version,
          action: e.action,
          reason: e.reason,
          occurredAt: e.occurredAt.toISOString(),
          amount: (e.snapshot as { amount?: string })?.amount ?? null,
          statementSequence: e.statementRow?.seq ?? null,
        })),
        id: r.id,
        number: r.number,
        amount: r.amount.toString(),
        currencyCode: r.currencyCode,
        required: r.required && r.cycleId === cycle?.id,
        version: r.version,
        imageStatus: r.imageStatus,
        originalStatus: r.originalStatus,
        originalReceivedAt: r.originalReceivedAt?.toISOString() ?? null,
        originalApprovedAt: r.originalApprovedAt?.toISOString() ?? null,
        status: r.status,
        replacementOfId: r.replacementOfId,
      })),
      collectionAccounts: collectionAccounts.flatMap((a) =>
        a.currencyCode ? [{ ...a, currencyCode: a.currencyCode }] : [],
      ),
    };
  }

  async followups(actor: AuthenticatedActor) {
    if (!actor.permissions.includes('finance.read'))
      throw new ForbiddenException();
    return this.db.client.$transaction(
      async (tx) => {
        const { book } = await bankScope(tx, actor);
        if (
          (await tx.accountingBook.count({
            where: {
              branchId: book.branchId,
              active: true,
              legalEntityId: { not: null },
            },
          })) !== 1
        )
          throw new ForbiddenException();
        const cycles = await tx.financeGuaranteeCycle.findMany({
          where: {
            bookId: book.id,
            contract: { status: { not: 'CANCELLED' } },
            OR: [
              { deadlineAt: { lte: new Date() } },
              {
                checks: {
                  some: {
                    required: true,
                    OR: [
                      { imageStatus: 'REJECTED' },
                      { originalStatus: 'REJECTED' },
                      { status: { in: ['RETURNED', 'CANCELLED'] } },
                    ],
                  },
                },
              },
            ],
          },
          orderBy: { deadlineAt: 'asc' },
          select: {
            contractId: true,
            sourceFingerprint: true,
            contract: { select: { contractNumber: true } },
          },
        });
        const alerts: {
          contractId: string;
          contractNumber: string;
          reason: string;
        }[] = [];
        for (const c of cycles) {
          const state = await this.view(tx, c.contractId, new Date(), false);
          if (!state || state.fingerprint !== c.sourceFingerprint) continue;
          if (
            state.guaranteeStatus === 'OVERDUE' ||
            state.guaranteeStatus === 'CORRECTION_REQUIRED'
          )
            alerts.push({
              contractId: c.contractId,
              contractNumber: c.contract.contractNumber,
              reason:
                state.guaranteeStatus === 'OVERDUE'
                  ? 'مهلت دریافت اصل چک پایان یافته'
                  : 'تضمین نیازمند اصلاح است',
            });
        }
        return alerts;
      },
      { timeout: 20000 },
    );
  }
  async assertStaffScope(
    tx: Tx,
    contractId: string,
    actor: AuthenticatedActor,
  ) {
    const facts = await financialWorkflowFacts(tx, contractId);
    if (!facts) return;
    if (!facts.legalEntityId || !actor.branchIds.includes(facts.branchId))
      throw new NotFoundException();
    const books = await tx.accountingBook.findMany({
      where: {
        branchId: facts.branchId,
        active: true,
        legalEntityId: { not: null },
      },
      select: { legalEntity: { select: { code: true } } },
      take: 2,
    });
    const owner = await tx.legalEntity.findUniqueOrThrow({
      where: { id: facts.legalEntityId },
      select: { code: true },
    });
    const ledger = (code: string | undefined) =>
      code === 'JAHAN_ACADEMIA' ? 'JAHAN_BASTAN' : code;
    const selected = (await this.entities.current(actor)).data;
    if (
      books.length !== 1 ||
      books[0]?.legalEntity?.code !== ledger(owner.code) ||
      selected.isAggregate ||
      ledger(selected.legalEntity?.code) !== ledger(owner.code)
    )
      throw new ForbiddenException(
        'شرکت و دفتر مجاز این قرارداد را انتخاب کنید.',
      );
  }
  async reservationCaseContext(contractId: string, actor: AuthenticatedActor) {
    const facts = await financialWorkflowFacts(this.db.client, contractId);
    if (!facts) return null;
    if (
      !actor.branchIds.includes(facts.branchId) ||
      (await this.db.client.accountingBook.count({
        where: {
          branchId: facts.branchId,
          active: true,
          legalEntityId: { not: null },
        },
      })) !== 1
    )
      throw new ForbiddenException();
    await this.assertStaffScope(this.db.client, contractId, actor);
    const last = await this.db.client.financeOperationalRequest.findMany({
      where: { contractId },
      select: {
        title: true,
        status: true,
        revisions: {
          take: 1,
          orderBy: { version: 'desc' },
          select: { reason: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return {
      purchaseSources: cancellationPurchases(
        await reservationFinancePacket(this.db.client, contractId),
      ),
      version: facts.version,
      cancellationRequested: facts.cancellationRequested,
      cancellationReason: facts.cancellationReason,
      cases: last.map((x) => ({
        title: x.title,
        status: x.status,
        reason: x.revisions[0]?.reason ?? '',
      })),
    };
  }
  async assertReservationCancellation(
    tx: Tx,
    id: string,
    action: 'CANCEL' | 'REOPEN',
  ) {
    const facts = await financialWorkflowFacts(tx, id);
    if (!facts) return;
    if (
      action === 'REOPEN' &&
      (facts.status === 'CANCELLED' ||
        facts.cancellationRequested ||
        (await this.view(tx, id))?.cancellationAuthorized)
    )
      throw new ForbiddenException('فعال‌سازی مجدد به تصمیم مالی نیاز دارد.');
    if (
      action === 'CANCEL' &&
      !(facts.terms.mode === 'INSTALLMENTS'
        ? (await this.view(tx, id))?.cancellationAuthorized
        : facts.cancellationRequested)
    )
      throw new ForbiddenException(
        'ابتدا درخواست کنسلی یا مجوز مالی لازم را ثبت کنید.',
      );
  }
  /** Public operation boundary. Existing callers authorize the native contract before calling it. */
  async assertOperation(
    tx: Tx,
    contractId: string,
    action: 'RESERVATION' | 'ISSUE' | 'RELEASE',
    actor?: AuthenticatedActor,
  ) {
    await tx.$queryRaw`SELECT id FROM sales_contracts WHERE id=${contractId}::uuid FOR SHARE`;
    const current = await this.view(tx, contractId, new Date(), false);
    if (current && actor) await this.assertStaffScope(tx, contractId, actor);
    if (
      current &&
      !(action === 'RESERVATION'
        ? current.reservationAllowed
        : action === 'ISSUE'
          ? current.issueAllowed
          : current.releaseAllowed)
    )
      throw new ForbiddenException('شرایط یا مجوز مالی این عملیات کامل نیست.');
    return current;
  }

  private async authorized(
    tx: Tx,
    id: string,
    actor: AuthenticatedActor,
    permission: string,
  ) {
    if (
      !actor.permissions.includes('finance.read') ||
      !actor.permissions.includes(permission as never)
    )
      throw new ForbiddenException();
    const { book } = await bankScope(tx, actor);
    const facts = await financialWorkflowFacts(tx, id);
    if (
      !facts?.legalEntityId ||
      !book.legalEntityId ||
      book.branchId !== facts.branchId ||
      !actor.branchIds.includes(facts.branchId)
    )
      throw new NotFoundException();
    const issuer = await tx.legalEntity.findUnique({
      where: { id: facts.legalEntityId },
      select: { code: true },
    });
    const ledgerCode =
      issuer?.code === 'JAHAN_ACADEMIA' ? 'JAHAN_BASTAN' : issuer?.code;
    if (
      !ledgerCode ||
      !(await tx.legalEntity.count({
        where: { id: book.legalEntityId, code: ledgerCode },
      }))
    )
      throw new NotFoundException();
    // A user-to-company write matrix is still an owner decision for shared branches.
    if (
      (await tx.accountingBook.count({
        where: {
          branchId: facts.branchId,
          active: true,
          legalEntityId: { not: null },
        },
      })) !== 1
    )
      throw new ForbiddenException(
        'دسترسی اختصاصی شرکت در شعبه مشترک باید تعیین شود.',
      );
    await tx.$queryRaw`SELECT id FROM sales_contracts WHERE id=${id}::uuid FOR UPDATE`;
    const fresh = await financialWorkflowFacts(tx, id);
    if (!fresh || fresh.fingerprint !== facts.fingerprint)
      throw new ConflictException('نسخه قرارداد تغییر کرده است.');
    return { facts: fresh, book };
  }

  async read(contractId: string, actor: AuthenticatedActor) {
    return this.db.client.$transaction(async (tx) => {
      await this.authorized(tx, v.uuid(contractId)!, actor, 'finance.read');
      return this.view(
        tx,
        contractId,
        new Date(),
        true,
        actor.permissions.includes('finance.receipt.approve') &&
          actor.permissions.includes('finance.request.manage'),
      );
    });
  }

  async authorize(
    contractId: string,
    command: FinanceAuthorizationCommand,
    actor: AuthenticatedActor,
  ) {
    const id = v.uuid(command?.operationId)!,
      reason = text(command?.reason, 'علت مجوز', 2000);
    if (
      !FINANCE_AUTHORIZATION_TYPES.includes(command.type) ||
      !['GRANT', 'REVOKE'].includes(command.action) ||
      !Number.isSafeInteger(command.expectedVersion) ||
      command.expectedVersion < 0 ||
      !Number.isSafeInteger(command.contractVersion)
    )
      throw new BadRequestException('مجوز مالی معتبر نیست.');
    const expiresAt = command.expiresAt ? new Date(command.expiresAt) : null;
    if (
      expiresAt &&
      (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date())
    )
      throw new BadRequestException('پایان اعتبار مجوز باید در آینده باشد.');
    if (
      command.type === 'CHECK_DEADLINE_EXTENSION' &&
      command.action === 'GRANT' &&
      !expiresAt
    )
      throw new BadRequestException('مهلت جدید را مشخص کنید.');
    const fingerprint = hash([
      contractId,
      actor.userId,
      command.type,
      command.action,
      command.contractVersion,
      command.expectedVersion,
      reason,
      expiresAt,
    ]);
    return this.db.client.$transaction(async (tx) => {
      const { facts, book } = await this.authorized(
        tx,
        contractId,
        actor,
        'finance.financial_release.approve',
      );
      const replay = await tx.financeContractAuthorization.findUnique({
        where: { id },
      });
      if (replay) {
        if (replay.fingerprint !== fingerprint)
          throw new ConflictException('شناسه برای مجوز دیگری استفاده شده است.');
        return this.view(tx, contractId);
      }
      if (facts.version !== command.contractVersion)
        throw new ConflictException('نسخه قرارداد تغییر کرده است.');
      const last = await tx.financeContractAuthorization.findFirst({
        where: { contractId, type: command.type },
        orderBy: { version: 'desc' },
      });
      if ((last?.version ?? 0) !== command.expectedVersion)
        throw new ConflictException('نسخه مجوز تغییر کرده است.');
      if (
        command.type === 'CHECK_DEADLINE_EXTENSION' &&
        command.action === 'GRANT'
      ) {
        const cycle = await tx.financeGuaranteeCycle.findUnique({
          where: {
            contractId_sourceFingerprint: {
              contractId,
              sourceFingerprint: facts.fingerprint,
            },
          },
          select: { deadlineAt: true },
        });
        if (!cycle?.deadlineAt)
          throw new ConflictException(
            'تمدید مهلت پس از تأیید تصاویر همه چک‌های الزامی امکان‌پذیر است.',
          );
      }
      if (
        command.type === 'CHECK_DEADLINE_EXTENSION' &&
        expiresAt &&
        expiresAt >= facts.departureDate
      ) {
        const afterTravelGrant =
          await tx.financeContractAuthorization.findFirst({
            where: { contractId, type: 'TRAVEL_WITHOUT_ORIGINAL' },
            orderBy: { version: 'desc' },
          });
        if (
          !afterTravelGrant ||
          afterTravelGrant.sourceFingerprint !== facts.fingerprint ||
          afterTravelGrant.action !== 'GRANT' ||
          (afterTravelGrant.expiresAt &&
            new Date(afterTravelGrant.expiresAt) < expiresAt)
        )
          throw new BadRequestException(
            'تمدید تا پس از سفر به مجوز مستقل ادامه سفر نیاز دارد.',
          );
      }
      if (
        command.action === 'GRANT' &&
        command.type === 'REACTIVATION' &&
        reason.length > 500
      )
        throw new BadRequestException('علت باید حداکثر ۵۰۰ نویسه باشد.');
      if (command.action === 'GRANT' && command.type === 'REACTIVATION')
        await applyFinanceContractLifecycle(tx, {
          id: contractId,
          version: facts.version,
          actorId: actor.userId,
          branchId: facts.branchId,
          reason,
          operationId: randomUUID(),
          action: 'REACTIVATE',
        });
      await tx.financeContractAuthorization.create({
        data: {
          id,
          contractId,
          bookId: book.id,
          actorId: actor.userId,
          type: command.type,
          action: command.action,
          version: command.expectedVersion + 1,
          contractVersion: facts.version,
          sourceFingerprint: facts.fingerprint,
          fingerprint,
          reason,
          expiresAt,
        },
      });
      await tx.auditEvent.create({
        data: {
          action: 'FINANCE_CONTRACT_AUTHORIZATION',
          entityType: 'sales_contract',
          entityId: contractId,
          actorUserId: actor.userId,
          outcome: 'SUCCESS',
          metadata: {
            operationId: id,
            type: command.type,
            action: command.action,
            sourceVersion: facts.version,
            sourceFingerprint: facts.fingerprint,
            bookId: book.id,
            reason,
            permissions: ['finance.financial_release.approve'],
            roleIds: actor.assignedRoleIds ?? [],
          },
        },
      });
      return this.view(tx, contractId);
    });
  }

  async registerGuarantees(
    contractId: string,
    input: {
      operationId: string;
      contractVersion: number;
      checks: FinanceWorkflowCheckInput[];
    },
    actor: AuthenticatedActor,
  ) {
    const id = v.uuid(input?.operationId)!;
    if (
      !Array.isArray(input.checks) ||
      !input.checks.length ||
      input.checks.length > 100
    )
      throw new BadRequestException('چک‌های الزامی را مشخص کنید.');
    const fingerprint = hash([
      contractId,
      input.contractVersion,
      input.checks,
      actor.userId,
    ]);
    return this.db.client.$transaction(async (tx) => {
      const { facts, book } = await this.authorized(
        tx,
        contractId,
        actor,
        'finance.request.manage',
      );
      const replay = await tx.financeCheckEvent.findUnique({ where: { id } });
      if (replay) {
        if (replay.fingerprint !== fingerprint)
          throw new ConflictException('اطلاعات این ثبت متفاوت است.');
        return this.view(tx, contractId);
      }
      if (
        (facts.terms.mode !== 'INSTALLMENTS' &&
          !hasDeferredTravelBalance(
            facts.terms,
            facts.departureDate,
            facts.balances,
          )) ||
        facts.version !== input.contractVersion
      )
        throw new ConflictException('نسخه یا روش فروش قرارداد معتبر نیست.');
      if (facts.terms.channel === 'WEBSITE') {
        const rule = facts.terms.websiteGuarantee;
        if (
          !facts.websiteOrder ||
          !rule ||
          input.checks.length !== rule.count ||
          input.checks.some(
            (c) =>
              c.currencyCode !== rule.currencyCode ||
              !/^\d{1,20}(\.\d{1,4})?$/.test(c.amount),
          ) ||
          !input.checks
            .reduce((s, c) => s.add(c.amount), new Prisma.Decimal(0))
            .eq(rule.amount)
        )
          throw new ConflictException(
            'تعداد، مبلغ و ارز چک‌ها با سیاست ثبت‌شده قرارداد سایت مطابقت ندارد.',
          );
      }
      if (
        await tx.financeGuaranteeCycle.count({
          where: { contractId, sourceFingerprint: facts.fingerprint },
        })
      )
        throw new ConflictException('تضامین این نسخه قبلاً ثبت شده است.');
      const cycle = await tx.financeGuaranteeCycle.create({
        data: {
          id,
          contractId,
          bookId: book.id,
          sourceFingerprint: facts.fingerprint,
          contractVersion: facts.version,
        },
      });
      for (const [index, raw] of input.checks.entries()) {
        const data = await this.checkData(tx, raw);
        const check = await tx.financeCheck.create({
          data: {
            ...data,
            id: randomUUID(),
            branchId: facts.branchId,
            bookId: book.id,
            contractId,
            cycleId: cycle.id,
            type: 'GUARANTEE',
            required: true,
          },
        });
        await recordPostingCheck(tx, {
          data: {
            id: index === 0 ? id : randomUUID(),
            checkId: check.id,
            version: 1,
            action: 'REGISTERED',
            actorId: actor.userId,
            reason: data.description,
            fingerprint,
            occurredAt: new Date(),
            snapshot: JSON.parse(JSON.stringify(data)),
          },
        });
      }
      return this.view(tx, contractId);
    });
  }

  private async checkData(tx: Tx, raw: FinanceWorkflowCheckInput) {
    const bankId = v.uuid(raw?.bankId)!,
      bankBranchId = raw.bankBranchId ? v.uuid(raw.bankBranchId)! : null;
    await this.directory.assertBank(bankId, tx);
    if (bankBranchId)
      await this.directory.assertBankBranch(bankBranchId, bankId, tx);
    if (
      typeof raw.amount !== 'string' ||
      !/^\d{1,20}(\.\d{1,4})?$/.test(raw.amount) ||
      !new Prisma.Decimal(raw.amount).gt(0) ||
      !/^[A-Z]{3}$/.test(raw.currencyCode)
    )
      throw new BadRequestException('مبلغ و ارز چک معتبر نیست.');
    v.date(raw.issueDate);
    v.date(raw.dueDate);
    if (raw.dueDate < raw.issueDate)
      throw new BadRequestException('سررسید یا ارز چک معتبر نیست.');
    await this.directory.assertCurrency(raw.currencyCode, tx);
    return {
      bankId,
      bankBranchId,
      number: text(raw.number, 'شماره چک', 160),
      secureIdentifier:
        text(raw.secureIdentifier, 'شناسه صیادی', 160, true) || null,
      issuer: text(raw.issuer, 'صادرکننده', 200),
      beneficiary: text(raw.beneficiary, 'ذی‌نفع', 200),
      amount: new Prisma.Decimal(raw.amount),
      currencyCode: raw.currencyCode,
      issueDate: new Date(raw.issueDate + 'T00:00:00Z'),
      dueDate: new Date(raw.dueDate + 'T00:00:00Z'),
      location: text(raw.location, 'محل نگهداری', 250),
      description: text(raw.description, 'شرح چک', 2000),
    };
  }

  async decideCheck(
    checkId: string,
    command: FinanceCheckCommand,
    actor: AuthenticatedActor,
  ) {
    const id = v.uuid(command?.operationId)!,
      reason = text(command?.reason, 'علت اقدام', 2000);
    if (
      [
        'IMAGE_APPROVED',
        'IMAGE_REJECTED',
        'ORIGINAL_APPROVED',
        'ORIGINAL_REJECTED',
      ].includes(command.action) &&
      !actor.permissions.includes('finance.receipt.approve')
    )
      throw new ForbiddenException('مجوز بررسی مالی چک لازم است.');
    if (
      !Number.isSafeInteger(command.expectedVersion) ||
      command.expectedVersion < 1 ||
      ![
        'IMAGE_APPROVED',
        'IMAGE_REJECTED',
        'ORIGINAL_RECEIVED',
        'ORIGINAL_APPROVED',
        'ORIGINAL_REJECTED',
        ...BANK_CHECK_ACTIONS,
        'RETURNED',
        'CANCELLED',
      ].includes(command.action)
    )
      throw new BadRequestException('عملیات چک معتبر نیست.');
    const occurredAt = command.occurredAt ? new Date(command.occurredAt) : null;
    if (
      occurredAt &&
      (!Number.isFinite(occurredAt.getTime()) || occurredAt > new Date())
    )
      throw new BadRequestException('زمان واقعی اقدام معتبر نیست.');
    const fingerprint = hash([
      checkId,
      actor.userId,
      command.expectedVersion,
      command.action,
      reason,
      occurredAt,
      command.documentId ?? null,
      command.documentVersionId ?? null,
      command.amount ?? null,
      ...(command.bankAccountId || command.supplierPaymentId
        ? [command.bankAccountId ?? null, command.supplierPaymentId ?? null]
        : []),
    ]);
    return this.db.client.$transaction(async (tx) => {
      let check = await tx.financeCheck.findUnique({
        where: { id: v.uuid(checkId)! },
        include: { cycle: true },
      });
      if (!check?.contractId) throw new NotFoundException();
      const { facts } = await this.authorized(
        tx,
        check.contractId,
        actor,
        'finance.request.manage',
      );
      check = await tx.financeCheck.findUnique({
        where: { id: checkId },
        include: { cycle: true },
      });
      if (!check?.contractId) throw new NotFoundException();
      const replay = await tx.financeCheckEvent.findUnique({ where: { id } });
      if (replay) {
        if (replay.fingerprint !== fingerprint)
          throw new ConflictException('شناسه عملیات قبلاً استفاده شده است.');
        return this.view(tx, check.contractId);
      }
      if (
        check.version !== command.expectedVersion ||
        (check.cycle && check.cycle.sourceFingerprint !== facts.fingerprint) ||
        ['REPLACED', 'RETURNED', 'CANCELLED', 'CLEARED'].includes(check.status)
      )
        throw new ConflictException('چک یا شرایط قرارداد تغییر کرده است.');
      const changed: Prisma.FinanceCheckUpdateInput = {
        version: { increment: 1 },
      };
      const bankAction = BANK_CHECK_ACTIONS.some((a) => a === command.action);
      let movement: Awaited<ReturnType<typeof postCheckMovement>> | undefined;
      if (
        bankAction &&
        (!actor.permissions.includes('finance.receipt.approve') ||
          check.type === 'GUARANTEE')
      )
        throw new ForbiddenException(
          'عملیات بانکی مخصوص چک دریافتنی یا پرداختنی است.',
        );
      if (bankAction || command.action.startsWith('IMAGE_')) {
        if (!command.documentId || !command.documentVersionId)
          throw new BadRequestException('مدرک معتبر همین چک لازم است.');
        await assertFinancialProofVersion(tx, {
          documentId: command.documentId,
          versionId: command.documentVersionId,
          branchId: check.branchId,
        });
        if (
          !(await tx.document.count({
            where: {
              id: command.documentId,
              sourceModule: 'FINANCE',
              sourceEntityType: 'finance_check',
              sourceEntityId: check.id,
              documentType: { domain: 'FINANCE' },
            },
          }))
        )
          throw new BadRequestException('مدرک به همین چک تعلق ندارد.');
      }
      if (bankAction) {
        if (
          !occurredAt ||
          occurredAt < check.issueDate ||
          check.originalStatus !== 'APPROVED'
        )
          throw new BadRequestException(
            'مدرک و زمان واقعی رخداد پس از بررسی اصل لازم است.',
          );
        const history = await tx.financeCheckEvent.findMany({
          where: { checkId },
          orderBy: { version: 'asc' },
        });
        const previous = history.filter((e) =>
          BANK_CHECK_ACTIONS.some((a) => a === e.action),
        );
        if (previous.some((e) => e.occurredAt > occurredAt))
          throw new ConflictException(
            'زمان رخداد پیش از آخرین اقدام بانکی است.',
          );
        const last = previous.at(-1)?.action;
        const sameProof = previous.some(
          (e) =>
            (e.action === command.action ||
              (check.settlesByMovement &&
                e.bankAmount !== null &&
                ['PARTIALLY_CLEARED', 'CLEARED', 'BANK_DEBIT'].includes(
                  command.action,
                ))) &&
            (e.snapshot as { documentVersionId?: string })
              ?.documentVersionId === command.documentVersionId,
        );
        if (sameProof)
          throw new ConflictException('این مدرک برای همین رخداد ثبت شده است.');
        switch (command.action) {
          case 'ISSUED':
            if (check.type !== 'PAYABLE' || last) throw new ConflictException();
            break;
          case 'HANDED_OVER':
            if (check.type !== 'PAYABLE' || last !== 'ISSUED')
              throw new ConflictException();
            break;
          case 'DEPOSITED':
            if (check.type !== 'RECEIVABLE' || (last && last !== 'BOUNCED'))
              throw new ConflictException();
            changed.status = 'DEPOSITED';
            break;
          case 'BOUNCED':
            if (
              ![
                'DEPOSITED',
                'PARTIALLY_CLEARED',
                'HANDED_OVER',
                'BANK_DEBIT',
              ].includes(last ?? '')
            )
              throw new ConflictException();
            changed.status = 'BOUNCED';
            break;
          case 'BANK_DEBIT':
          case 'PARTIALLY_CLEARED':
          case 'CLEARED': {
            if (
              check.type === 'PAYABLE'
                ? command.action !== 'BANK_DEBIT' ||
                  !['HANDED_OVER', 'BANK_DEBIT'].includes(last ?? '')
                : command.action === 'BANK_DEBIT' ||
                  !['DEPOSITED', 'PARTIALLY_CLEARED'].includes(last ?? '')
            )
              throw new ConflictException('ترتیب عملیات بانکی معتبر نیست.');
            const amount = new Prisma.Decimal(
              v.decimalAtScale(command.amount, 4),
            );
            const total = history
              .filter((e) =>
                ['BANK_DEBIT', 'CLEARED', 'PARTIALLY_CLEARED'].includes(
                  e.action,
                ),
              )
              .reduce(
                (s, e) => s.add((e.snapshot as { amount: string }).amount),
                amount,
              );
            if (
              !amount.gt(0) ||
              total.gt(check.amount) ||
              (command.action === 'CLEARED' && !total.eq(check.amount)) ||
              (command.action === 'PARTIALLY_CLEARED' && total.eq(check.amount))
            )
              throw new ConflictException(
                'مبلغ با مانده واقعی چک سازگار نیست.',
              );
            if (check.settlesByMovement)
              movement = await postCheckMovement(
                tx,
                check,
                command,
                occurredAt,
                amount,
                actor.userId,
                fingerprint,
              );
            changed.status = total.eq(check.amount)
              ? 'CLEARED'
              : 'PARTIALLY_CLEARED';
            break;
          }
        }
      } else if (command.action.startsWith('IMAGE_')) {
        changed.imageDocument = { connect: { id: command.documentId! } };
        changed.imageVersion = { connect: { id: command.documentVersionId! } };
        changed.imageStatus =
          command.action === 'IMAGE_APPROVED' ? 'APPROVED' : 'REJECTED';
        changed.imageApprovedAt =
          command.action === 'IMAGE_APPROVED' ? new Date() : null;
        if (check.imageVersionId !== command.documentVersionId) {
          changed.originalStatus = 'PENDING';
          changed.originalApprovedAt = null;
        }
      } else if (command.action === 'ORIGINAL_RECEIVED') {
        if (
          check.originalReceivedAt ||
          !occurredAt ||
          occurredAt < check.issueDate
        )
          throw new BadRequestException(
            'زمان دریافت فیزیکی معتبر و مستقل لازم است.',
          );
        changed.originalReceivedAt = occurredAt;
      } else if (command.action.startsWith('ORIGINAL_')) {
        if (!check.originalReceivedAt || check.imageStatus !== 'APPROVED')
          throw new BadRequestException(
            'ابتدا تصویر معتبر و دریافت اصل چک ثبت شود.',
          );
        changed.originalStatus =
          command.action === 'ORIGINAL_APPROVED' ? 'APPROVED' : 'REJECTED';
        changed.originalApprovedAt =
          command.action === 'ORIGINAL_APPROVED' ? new Date() : null;
      } else {
        if (
          !['RETURNED', 'CANCELLED'].includes(command.action) ||
          !['REGISTERED', 'BOUNCED'].includes(check.status)
        )
          throw new ConflictException();
        changed.status = command.action;
        changed.originalStatus = 'PENDING';
      }
      await tx.financeCheck.update({ where: { id: checkId }, data: changed });
      await recordPostingCheck(tx, {
        data: {
          id,
          checkId,
          version: check.version + 1,
          ...movement,
          action: command.action,
          actorId: actor.userId,
          reason,
          fingerprint,
          occurredAt: occurredAt ?? new Date(),
          snapshot: {
            documentId: command.documentId ?? null,
            documentVersionId: command.documentVersionId ?? null,
            amount: command.amount ?? null,
            previousVersion: check.version,
            contractVersion: facts.version,
          },
        },
      });
      if (!check.cycle) return this.view(tx, check.contractId);
      const required = await tx.financeCheck.findMany({
        where: {
          cycleId: check.cycleId,
          required: true,
          status: { not: 'REPLACED' },
        },
      });
      if (
        !check.cycle.startedAt &&
        required.length &&
        required.every(
          (r) =>
            r.status === 'REGISTERED' &&
            r.imageStatus === 'APPROVED' &&
            r.imageApprovedAt,
        )
      ) {
        const startedAt = new Date(
          Math.max(...required.map((r) => r.imageApprovedAt!.getTime())),
        );
        await tx.financeGuaranteeCycle.update({
          where: { id: check.cycleId! },
          data: {
            startedAt,
            deadlineAt: new Date(startedAt.getTime() + 86400000),
            version: { increment: 1 },
          },
        });
      }
      return this.view(tx, check.contractId);
    });
  }

  async replaceCheck(
    checkId: string,
    input: {
      operationId: string;
      expectedVersion: number;
      reason: string;
      check: FinanceWorkflowCheckInput;
    },
    actor: AuthenticatedActor,
  ) {
    const id = v.uuid(input?.operationId)!,
      reason = text(input?.reason, 'علت تعویض', 2000);
    const fingerprint = hash([
      checkId,
      input.expectedVersion,
      reason,
      input.check,
      actor.userId,
    ]);
    return this.db.client.$transaction(async (tx) => {
      const reference = await tx.financeCheck.findUnique({
        where: { id: v.uuid(checkId)! },
        select: { contractId: true },
      });
      if (!reference?.contractId) throw new NotFoundException();
      const { facts } = await this.authorized(
        tx,
        reference.contractId,
        actor,
        'finance.request.manage',
      );
      const replay = await tx.financeCheckEvent.findUnique({ where: { id } });
      if (replay) {
        if (replay.fingerprint !== fingerprint) throw new ConflictException();
        return this.view(tx, reference.contractId);
      }
      const original = await tx.financeCheck.findUnique({
        where: { id: checkId },
        include: { cycle: true },
      });
      if (
        !original ||
        original.version !== input.expectedVersion ||
        !['REGISTERED', 'BOUNCED'].includes(original.status) ||
        (original.cycle &&
          original.cycle.sourceFingerprint !== facts.fingerprint)
      )
        throw new ConflictException('نسخه یا وضعیت چک برای تعویض معتبر نیست.');
      const data = await this.checkData(tx, input.check);
      if (
        !data.amount.eq(original.amount) ||
        data.currencyCode !== original.currencyCode ||
        (await tx.financeCheckEvent.count({
          where: {
            checkId: original.id,
            action: { in: ['BANK_DEBIT', 'CLEARED', 'PARTIALLY_CLEARED'] },
          },
        }))
      )
        throw new ConflictException(
          'تعویض به همان مبلغ و ارز و قبل از وصول انجام می‌شود.',
        );
      await tx.financeCheck.update({
        where: { id: checkId },
        data: {
          status: 'REPLACED',
          required: false,
          version: { increment: 1 },
        },
      });
      const replacement = await tx.financeCheck.create({
        data: {
          ...data,
          id: randomUUID(),
          branchId: original.branchId,
          bookId: original.bookId,
          contractId: original.contractId,
          cycleId: original.cycleId,
          type: original.type,
          settlesByMovement: original.settlesByMovement,
          required: original.required,
          purchaseId: original.purchaseId,
          replacementOfId: original.id,
        },
      });
      await recordPostingCheck(tx, {
        data: {
          id,
          checkId,
          version: original.version + 1,
          action: 'REPLACED',
          actorId: actor.userId,
          reason,
          fingerprint,
          occurredAt: new Date(),
          snapshot: {
            replacementId: replacement.id,
            sourceFingerprint: facts.fingerprint,
          },
        },
      });
      await recordPostingCheck(tx, {
        data: {
          id: randomUUID(),
          checkId: replacement.id,
          version: 1,
          action: 'REGISTERED',
          actorId: actor.userId,
          reason,
          fingerprint,
          occurredAt: new Date(),
          snapshot: { replacementOfId: original.id },
        },
      });
      return this.view(tx, reference.contractId);
    });
  }
}
