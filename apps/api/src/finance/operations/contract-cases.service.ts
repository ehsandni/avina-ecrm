import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@nora/database';
import { createHash, randomUUID } from 'node:crypto';
import { captureApprovedSaleAmendment } from '../accounting/daily-posting-source';
import type { AuthenticatedActor } from '@nora/contracts';
import { DatabaseService } from '../../database/database.service';
import { financialWorkflowFacts } from '../../sales/financial-workflow-facts.public';
import {
  cancellationPurchases,
  reservationFinancePacket,
} from '../../reservations/finance-review-packet.public';
import { applyFinanceContractLifecycle } from '../../sales/finance-contract-lifecycle.public';
import { FinanceContractWorkflow } from './contract-workflow.service';
import { bankScope } from '../payments/broker-transfer';
import * as v from '../accounting/accounting.validation';
export interface CancellationOutcome {
  sourceId: string;
  status: 'CANCELLED' | 'RETAINED' | 'PENDING';
  fee: string;
  currencyCode: string;
  reference: string;
}
function reservationFingerprint(
  packet: Awaited<ReturnType<typeof reservationFinancePacket>>,
) {
  return createHash('sha256').update(JSON.stringify(packet)).digest('hex');
}
export const CONTRACT_CASE_KINDS = [
  'CONTRACT_FINAL_REVIEW',
  'CONTRACT_AMENDMENT',
  'CANCELLATION_RESULT',
] as const;
@Injectable()
export class FinanceContractCases {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(FinanceContractWorkflow)
    private readonly workflow: FinanceContractWorkflow,
  ) {}
  async submit(
    contractId: string,
    input: {
      operationId: string;
      contractVersion: number;
      kind: (typeof CONTRACT_CASE_KINDS)[number];
      reason: string;
      outcomes?: CancellationOutcome[];
    },
    actor: AuthenticatedActor,
  ) {
    if (!actor.permissions.includes('reservations.documents.manage'))
      throw new ForbiddenException();
    const id = v.uuid(input?.operationId)!,
      reason = v.text(input.reason, 500, true);
    if (!CONTRACT_CASE_KINDS.includes(input.kind))
      throw new BadRequestException('نوع ارجاع معتبر نیست.');
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          contractId,
          actor.userId,
          input.contractVersion,
          input.kind,
          reason,
          input.outcomes ?? [],
        ]),
      )
      .digest('hex');
    return this.db.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_contracts WHERE id=${v.uuid(contractId)}::uuid FOR UPDATE`;
      const facts = await financialWorkflowFacts(tx, contractId);
      await this.workflow.assertStaffScope(tx, contractId, actor);
      if (!facts?.legalEntityId || !actor.branchIds.includes(facts.branchId))
        throw new NotFoundException();
      const issuer = await tx.legalEntity.findUnique({
        where: { id: facts.legalEntityId! },
        select: { code: true },
      });
      const code =
        issuer?.code === 'JAHAN_ACADEMIA' ? 'JAHAN_BASTAN' : issuer?.code;
      if (!code) throw new NotFoundException();
      const book = await tx.accountingBook.findFirst({
        where: {
          branchId: facts.branchId,
          legalEntity: { code },
          active: true,
        },
      });
      if (
        !book ||
        (await tx.accountingBook.count({
          where: {
            branchId: facts.branchId,
            active: true,
            legalEntityId: { not: null },
          },
        })) !== 1
      )
        throw new ForbiddenException(
          'دفتر یا مجوز اختصاصی شرکت نیازمند تعیین تکلیف است.',
        );
      const replay = await tx.financeOperationalRequest.findUnique({
        where: { id },
      });
      if (replay) {
        if (replay.createFingerprint !== fingerprint)
          throw new ConflictException();
        return { id, status: replay.status };
      }
      if (facts.version !== input.contractVersion)
        throw new ConflictException('نسخه قرارداد تغییر کرده است.');
      const packet = await reservationFinancePacket(tx, contractId);
      if (!packet.length)
        throw new BadRequestException('پرونده رزرواسیون ثبت نشده است.');
      const currentPacket = packet.filter(
        (p) =>
          p.contractVersion ===
          Math.max(...packet.map((r) => r.contractVersion)),
      );
      if (
        input.kind === 'CANCELLATION_RESULT' &&
        facts.terms.mode !== 'INSTALLMENTS' &&
        !facts.cancellationRequested
      )
        throw new ForbiddenException('درخواست کنسلی ثبت نشده است.');
      let outcomes: CancellationOutcome[] = [];
      if (input.kind === 'CANCELLATION_RESULT') {
        const purchases = cancellationPurchases(packet),
          rows = input.outcomes ?? [];
        if (
          !Array.isArray(rows) ||
          rows.length !== purchases.length ||
          new Set(rows.map((r) => r.sourceId)).size !== rows.length
        )
          throw new BadRequestException(
            'نتیجه هر خدمت و خرید را جداگانه ثبت کنید.',
          );
        outcomes = rows.map((r) => {
          const source = purchases.find((p) => p.id === r.sourceId);
          if (
            !source ||
            !['RETAINED', 'PENDING', 'CANCELLED'].includes(r.status) ||
            !/^\d{1,20}(\.\d{1,4})?$/.test(r.fee) ||
            !/^([A-Z]{3})$/.test(r.currencyCode) ||
            (source.currencyCode && source.currencyCode !== r.currencyCode)
          )
            throw new BadRequestException(
              'هزینه، ارز یا نتیجه خدمت نامعتبر است.',
            );
          return { ...r, reference: v.text(r.reference, 300, true) };
        });
      }
      const issued = currentPacket.every(
        (p) =>
          (
            p.workflowRevisions[0]?.state as
              { voucherIssued?: boolean } | undefined
          )?.voucherIssued || p.ticketDocuments.length > 0,
      );
      if (input.kind === 'CONTRACT_FINAL_REVIEW' && !issued)
        throw new BadRequestException('ابتدا مدارک لازم پرونده تکمیل شوند.');
      if (
        input.kind === 'CANCELLATION_RESULT' &&
        !currentPacket.every(
          (p) =>
            (
              p.workflowRevisions[0]?.state as
                { supplierStatus?: string } | undefined
            )?.supplierStatus === 'CANCELLED',
        )
      )
        throw new BadRequestException(
          'نتیجه کنسلی رزرواسیون هنوز ثبت نشده است.',
        );
      if (
        input.kind === 'CONTRACT_AMENDMENT' &&
        !(await tx.salesContractAuditEvent.count({
          where: {
            contractId,
            action: 'sales.contract.updated',
            afterSnapshot: { path: ['correction'], equals: 'CONTRACT' },
          },
        }))
      )
        throw new BadRequestException('الحاقیه ثبت نشده است.');
      const view = await this.workflow.view(tx, contractId);
      if (
        input.kind === 'CANCELLATION_RESULT' &&
        facts.terms.mode === 'INSTALLMENTS' &&
        !view?.cancellationAuthorized
      )
        throw new ForbiddenException(
          'کنسلی ناشی از چک ابتدا به تصمیم و مجوز مالی نیاز دارد.',
        );
      const period = await tx.accountingPeriod.findFirst({
        where: {
          bookId: book.id,
          isDefault: true,
          fiscalYear: { active: true },
        },
      });
      if (!period)
        throw new BadRequestException('دوره مالی معتبر پرونده تعیین نشده است.');
      const amount = facts.balances.find((b) =>
        new Prisma.Decimal(b.amount).gt(0),
      );
      if (!amount) throw new BadRequestException('مبلغ قرارداد معتبر نیست.');
      const snapshot = JSON.parse(
        JSON.stringify({
          sourceFingerprint: facts.fingerprint,
          contract: facts,
          workflow: view,
          reservations: packet,
          reservationFingerprint: reservationFingerprint(packet),
          outcomes,
          ...(input.kind === 'CANCELLATION_RESULT'
            ? {
                refundReview: {
                  status: facts.terms.cancellationPolicy
                    ? 'FINANCE_REVIEW_REQUIRED'
                    : 'POLICY_UNDETERMINED',
                  acceptedPolicy: facts.terms.cancellationPolicy ?? null,
                },
              }
            : {}),
          reason,
        }),
      );
      const existing = await tx.financeOperationalRequest.findFirst({
        where: { contractId, kind: input.kind, sourceVersion: facts.version },
      });
      if (existing) {
        const retry = await tx.financeOperationalRevision.findUnique({
          where: { id },
        });
        if (
          retry?.requestId === existing.id &&
          retry.fingerprint === fingerprint
        )
          return { id: existing.id, status: existing.status };
        if (existing.status !== 'CORRECTION_REQUIRED')
          throw new ConflictException(
            'این نسخه قبلاً برای بررسی ارسال شده است.',
          );
        const next = existing.version + 1;
        await tx.financeOperationalRequest.update({
          where: { id: existing.id },
          data: { status: 'NEW', version: next, description: reason },
        });
        await tx.financeOperationalRevision.create({
          data: {
            id,
            requestId: existing.id,
            actorId: actor.userId,
            version: next,
            action: 'RESUBMIT',
            fromStatus: existing.status,
            toStatus: 'NEW',
            reason,
            fingerprint,
            snapshot,
            remainingAmount: amount.amount,
          },
        });
        return { id: existing.id, status: 'NEW' };
      }
      await tx.financeOperationalRequest.create({
        data: {
          id,
          contractId,
          branchId: facts.branchId,
          requesterId: actor.userId,
          kind: input.kind,
          title:
            input.kind === 'CONTRACT_FINAL_REVIEW'
              ? 'رسیدگی نهایی پرونده'
              : input.kind === 'CONTRACT_AMENDMENT'
                ? 'بررسی الحاقیه'
                : 'نتیجه واقعی کنسلی خدمات',
          party: facts.customerNameSnapshot ?? facts.customerId,
          description: reason,
          reference: facts.contractNumber,
          amount: amount.amount,
          currencyCode: amount.currencyCode,
          dueAt: facts.departureDate,
          sourceVersion: facts.version,
          fiscalPeriodId: period.id,
          createFingerprint: fingerprint,
          revisions: {
            create: {
              id: randomUUID(),
              actorId: actor.userId,
              version: 1,
              action: 'SUBMIT',
              toStatus: 'NEW',
              reason,
              fingerprint,
              snapshot,
              remainingAmount: amount.amount,
            },
          },
        },
      });
      return { id, status: 'NEW' };
    });
  }
  async decide(
    id: string,
    input: {
      operationId: string;
      expectedVersion: number;
      action: 'APPROVE' | 'REJECT' | 'CORRECTION_REQUIRED';
      reason: string;
    },
    actor: AuthenticatedActor,
  ) {
    if (
      !actor.permissions.includes('finance.read') ||
      !actor.permissions.includes('finance.request.manage')
    )
      throw new ForbiddenException();
    const operationId = v.uuid(input?.operationId)!,
      reason = v.text(input.reason, 500, true);
    if (
      !['APPROVE', 'REJECT', 'CORRECTION_REQUIRED'].includes(input.action) ||
      !Number.isSafeInteger(input.expectedVersion)
    )
      throw new BadRequestException('تصمیم پرونده معتبر نیست.');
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
      const { book, period } = await bankScope(tx, actor);
      const initial = await tx.financeOperationalRequest.findFirst({
        where: {
          id: v.uuid(id)!,
          kind: { in: [...CONTRACT_CASE_KINDS] },
          branchId: { in: actor.branchIds },
          fiscalPeriod: { bookId: book.id, id: period.id },
        },
        include: { revisions: { orderBy: { version: 'asc' } } },
      });
      if (!initial?.contractId) throw new NotFoundException();
      await tx.$queryRaw`SELECT id FROM sales_contracts WHERE id=${initial.contractId}::uuid FOR UPDATE`;
      if (
        (await tx.accountingBook.count({
          where: {
            branchId: initial.branchId,
            active: true,
            legalEntityId: { not: null },
          },
        })) !== 1
      )
        throw new ForbiddenException();
      const replay = await tx.financeOperationalRevision.findUnique({
        where: { id: operationId },
      });
      if (replay) {
        if (replay.requestId !== id || replay.fingerprint !== fingerprint)
          throw new ConflictException();
        return { id, status: replay.toStatus, version: replay.version };
      }
      const fresh = await tx.financeOperationalRequest.findUniqueOrThrow({
        where: { id },
        include: { revisions: { orderBy: { version: 'asc' } } },
      });
      const facts = await financialWorkflowFacts(tx, initial.contractId),
        snapshot = fresh.revisions
          .filter((r) => ['SUBMIT', 'RESUBMIT'].includes(r.action))
          .at(-1)?.snapshot as
          | {
              sourceFingerprint?: string;
              reservationFingerprint?: string;
              outcomes?: CancellationOutcome[];
            }
          | undefined;
      if (
        !facts ||
        (input.action === 'APPROVE' &&
          (snapshot?.sourceFingerprint !== facts.fingerprint ||
            (snapshot.reservationFingerprint &&
              snapshot.reservationFingerprint !==
                reservationFingerprint(
                  await reservationFinancePacket(tx, initial.contractId),
                )) ||
            (initial.kind === 'CANCELLATION_RESULT' &&
              snapshot.outcomes?.some((r) => r.status === 'PENDING')))) ||
        fresh.version !== input.expectedVersion ||
        !['NEW', 'UNDER_REVIEW'].includes(fresh.status)
      )
        throw new ConflictException('پرونده یا نسخه منبع تغییر کرده است.');
      if (
        input.action === 'APPROVE' &&
        initial.kind === 'CANCELLATION_RESULT' &&
        facts.terms.mode === 'INSTALLMENTS' &&
        !(await this.workflow.view(tx, facts.id))?.cancellationAuthorized
      )
        throw new ConflictException('مجوز کنسلی دیگر معتبر نیست.');
      const status =
        input.action === 'APPROVE'
          ? 'APPROVED'
          : input.action === 'REJECT'
            ? 'REJECTED'
            : 'CORRECTION_REQUIRED';
      if (input.action === 'APPROVE' && initial.kind === 'CANCELLATION_RESULT')
        await applyFinanceContractLifecycle(tx, {
          id: facts.id,
          version: facts.version,
          actorId: actor.userId,
          branchId: facts.branchId,
          reason,
          operationId: randomUUID(),
          action: 'CANCEL',
        });
      await tx.financeOperationalRequest.update({
        where: { id },
        data: { status, version: { increment: 1 } },
      });
      await tx.financeOperationalRevision.create({
        data: {
          id: operationId,
          requestId: id,
          actorId: actor.userId,
          version: fresh.version + 1,
          action: input.action,
          fromStatus: fresh.status,
          toStatus: status,
          reason,
          fingerprint,
          snapshot: {
            sourceFingerprint: facts.fingerprint,
            sourceVersion: facts.version,
            bookId: book.id,
            roleIds: actor.assignedRoleIds ?? [],
          },
          remainingAmount: initial.amount,
        },
      });
      if (input.action === 'APPROVE' && initial.kind === 'CONTRACT_AMENDMENT')
        await captureApprovedSaleAmendment(tx, {
          bookId: book.id,
          periodId: period.id,
          branchId: initial.branchId,
          contractId: initial.contractId,
          version: facts.version,
          revisionId: operationId,
          at: new Date(),
          actorId: actor.userId,
          reason,
          totals: facts.balances,
        });
      return { id, status, version: fresh.version + 1 };
    });
  }
}
