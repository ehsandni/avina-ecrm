import type { AuthenticatedActor } from '@nora/contracts';
import { FinanceContractWorkflow } from '../operations/contract-workflow.service';
import { FinanceContractWorkflowModule } from '../operations/contract-workflow.module';
import { verifyTransferProofReplay } from '../payments/transfer-proof';
import {
  validatePaymentKey,
  verifyPaymentReplay,
} from '../payments/payment-replay';
import { financeIssuerIds } from '../fiscal-context/finance-fiscal-storage';
import { bankContractVisible } from '../../sales/finance-bank-contract.public';
import {
  assertPurchaseReturnable,
  verifyBankPayment,
} from '../payments/broker-transfer';
import type { CustomerFinancialReleaseFacts } from './financial-release.public';
import { financialDate } from '../accounting/accounting.financial-events';
import {
  recordFinancialEvent,
  ensurePurchasePayable,
  isNewAccountingSource,
} from '../accounting/financial-event.public';
import { isOptionalOperationReason } from '@nora/contracts';
import { hotelPurchaseSavingsEvidence } from '@nora/contracts';
import {
  paymentSource,
  purchasePaymentCashMoney,
} from '../payments/payment-source';
import { MasterProcurementDirectory } from '../../master-data/master-procurement-directory';
import { MasterDataModule } from '../../master-data/master-data.module';
import { NotificationsModule } from '../../notifications/notifications.module';
import { NotificationsService } from '../../notifications/notifications.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type {
  FinanceSupplierPaymentCommandV1,
  FinanceCustomerDocumentDeliveryAuthorizationV1,
  FinanceCustomerDocumentDeliveryCommandV1,
  ReservationServicePurchaseV1,
  SalesReservationRequestV1,
  SupplierPurchaseGateV1,
  TravelDeliveryAuthorizationV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { DatabaseService } from '../../database/database.service';
import { evaluateFinancialRelease } from '../finance.domain';

const brokerPurchaseServices = (snapshot: SalesReservationRequestV1) =>
  snapshot.serviceSelections.filter(
    (service) => service.kind === 'HOTEL' || service.kind === 'TRANSFER',
  );

function supplierPaymentResult(
  row: Prisma.FinanceSupplierPaymentRevisionGetPayload<object>,
  accountTitle: string | null,
  methodName: string | null,
  purchaseAmount: Prisma.Decimal,
) {
  return {
    id: row.id,
    version: row.version,
    status: row.status,
    bankId: row.bankId,
    accountId: row.accountId,
    accountTitle:
      row.exchangeOfficeName ?? row.payingSupplierName ?? accountTitle,
    paymentMethodId: row.paymentMethodId,
    paymentMethodName: methodName,
    paidAmount: row.cumulativePaid?.toString() ?? '0',
    remainingAmount:
      row.remainingAmount?.toString() ?? purchaseAmount.toString(),
    exchangeRateToIrr: row.exchangeRateToIrr?.toString() ?? null,
    rialEquivalent: row.rialEquivalent?.toString() ?? null,
    transferAt: row.transferAt?.toISOString() ?? null,
    paymentReference: row.paymentReference,
    reason: row.reason,
    updatedAt: row.createdAt.toISOString(),
    updatedByUserId: row.actorUserId,
  };
}

@Injectable()
export class FinanceDeliveryService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
    @Optional()
    @Inject(MasterProcurementDirectory)
    private readonly supplierDirectory?: MasterProcurementDirectory,
    @Optional()
    @Inject(FinanceContractWorkflow)
    private readonly contractWorkflow?: FinanceContractWorkflow,
  ) {}

  private presentPurchase(row: {
    id: string;
    batchId?: string | null;
    coveredServiceClientKeys?: unknown;
    version: number;
    serviceClientKey: string;
    serviceKind: string;
    serviceTitleSnapshot: string;
    supplierOrganizationId: string | null;
    supplierBrokerId?: string | null;
    supplierNameSnapshot: string;
    amount: { toString(): string };
    currencyCode: string;
    passengerPrices: unknown;
    actorUserId: string;
    createdAt: Date;
    financeRevisions: Array<{
      payingSupplierName?: string | null;
      exchangeOfficeName?: string | null;
      version: number;
      status: 'PARTIALLY_PAID' | 'PAID' | 'REJECTED';
      bankId: string | null;
      accountId: string | null;
      account: { title: string; bankId: string | null } | null;
      paymentMethodId: string | null;
      paymentMethod: { name: string } | null;
      cumulativePaid: { toString(): string } | null;
      remainingAmount: { toString(): string } | null;
      exchangeRateToIrr: { toString(): string } | null;
      rialEquivalent: { toString(): string } | null;
      transferAt: Date | null;
      paymentReference: string | null;
      reason: string;
      actorUserId: string;
      createdAt: Date;
    }>;
  }): ReservationServicePurchaseV1 {
    const finance = row.financeRevisions[0];
    const legacyPaid = finance?.status === 'PAID' && !finance.cumulativePaid;
    return {
      id: row.id,
      batchId: row.batchId ?? null,
      coveredServiceClientKeys: Array.isArray(row.coveredServiceClientKeys)
        ? row.coveredServiceClientKeys.filter(
            (key): key is string => typeof key === 'string',
          )
        : [row.serviceClientKey],
      version: row.version,
      serviceClientKey: row.serviceClientKey,
      serviceKind: row.serviceKind,
      serviceTitle: row.serviceTitleSnapshot,
      supplierOrganizationId:
        row.supplierBrokerId ?? row.supplierOrganizationId!,
      supplierName: row.supplierNameSnapshot,
      amount: row.amount.toString(),
      currencyCode: row.currencyCode,
      ...(hotelPurchaseSavingsEvidence(row.passengerPrices)
        ? { hotelSavings: hotelPurchaseSavingsEvidence(row.passengerPrices)! }
        : {}),
      passengerPrices: Array.isArray(row.passengerPrices)
        ? (row.passengerPrices as ReservationServicePurchaseV1['passengerPrices'])
        : ((
            row.passengerPrices as {
              passengers?: ReservationServicePurchaseV1['passengerPrices'];
            } | null
          )?.passengers ?? []),
      actorUserId: row.actorUserId,
      createdAt: row.createdAt.toISOString(),
      finance: finance
        ? {
            version: finance.version,
            status: finance.status,
            bankId: finance.account?.bankId ?? finance.bankId,
            accountId: finance.accountId,
            accountTitle:
              finance.exchangeOfficeName ??
              finance.payingSupplierName ??
              finance.account?.title ??
              null,
            paymentMethodId: finance.paymentMethodId,
            paymentMethodName: finance.paymentMethod?.name ?? null,
            paidAmount: legacyPaid
              ? row.amount.toString()
              : (finance.cumulativePaid?.toString() ?? '0'),
            remainingAmount: legacyPaid
              ? '0'
              : (finance.remainingAmount?.toString() ?? row.amount.toString()),
            exchangeRateToIrr: finance.exchangeRateToIrr?.toString() ?? null,
            rialEquivalent: finance.rialEquivalent?.toString() ?? null,
            transferAt: finance.transferAt?.toISOString() ?? null,
            paymentReference: finance.paymentReference,
            reason: finance.reason,
            updatedAt: finance.createdAt.toISOString(),
            updatedByUserId: finance.actorUserId,
          }
        : {
            version: 0,
            status: 'PENDING',
            bankId: null,
            accountId: null,
            accountTitle: null,
            paymentMethodId: null,
            paymentMethodName: null,
            paidAmount: '0',
            remainingAmount: row.amount.toString(),
            exchangeRateToIrr: null,
            rialEquivalent: null,
            transferAt: null,
            paymentReference: null,
            reason: '',
            updatedAt: null,
            updatedByUserId: null,
          },
    };
  }

  async supplierPurchaseGate(
    intakeId: string,
  ): Promise<SupplierPurchaseGateV1> {
    const intake = await this.database.client.reservationIntake.findUnique({
      where: { id: intakeId },
      include: {
        servicePurchases: {
          orderBy: { version: 'desc' },
          include: {
            financeRevisions: {
              orderBy: { version: 'desc' },
              include: {
                account: { select: { title: true, bankId: true } },
                paymentMethod: { select: { name: true } },
              },
            },
          },
        },
      },
    });
    if (!intake) throw new NotFoundException('درخواست رزرواسیون یافت نشد.');
    const snapshot = intake.snapshot as unknown as SalesReservationRequestV1;
    const latest = new Map<string, (typeof intake.servicePurchases)[number]>();
    for (const purchase of intake.servicePurchases)
      for (const key of Array.isArray(purchase.coveredServiceClientKeys)
        ? purchase.coveredServiceClientKeys.filter(
            (value): value is string => typeof value === 'string',
          )
        : [purchase.serviceClientKey])
        if (!latest.has(key)) latest.set(key, purchase);
    const requiredServices = brokerPurchaseServices(snapshot);
    const requiredKeys = new Set(
      requiredServices.map((service) => service.clientKey),
    );
    const missingServiceTitles = requiredServices
      .filter((service) => !latest.has(service.clientKey))
      .map((service) => service.titleSnapshot);
    const purchases = [
      ...new Map([...latest.values()].map((row) => [row.id, row])).values(),
    ].map((row) => this.presentPurchase(row));
    const unpaidServiceTitles = purchases
      .filter(
        (purchase) =>
          requiredKeys.has(purchase.serviceClientKey) &&
          purchase.finance.status !== 'PAID',
      )
      .map((purchase) => purchase.serviceTitle);
    return {
      complete:
        missingServiceTitles.length === 0 && unpaidServiceTitles.length === 0,
      requiredServiceCount: requiredServices.length,
      missingServiceTitles,
      unpaidServiceTitles,
      purchases,
    };
  }

  async updateSupplierPayment(
    intakeId: string,
    purchaseId: string,
    command: FinanceSupplierPaymentCommandV1,
    actorUserId: string,
    branchIds?: readonly string[],
  ) {
    validatePaymentKey(command?.operationId);
    const paid = command?.status === 'PAID';
    const transferAt = paid ? new Date(command.transferAt ?? '') : null;
    let paidAmount: Prisma.Decimal | null = null;
    let exchangeRate: Prisma.Decimal | null = null;
    try {
      paidAmount = paid ? new Prisma.Decimal(command.paidAmount ?? '') : null;
      exchangeRate = paid
        ? new Prisma.Decimal(command.exchangeRateToIrr || '1')
        : null;
    } catch {
      throw new BadRequestException('مبلغ یا نرخ ارز معتبر نیست.');
    }
    if (
      !command ||
      !Number.isSafeInteger(command.expectedVersion) ||
      command.expectedVersion < 0 ||
      !['PAID', 'REJECTED'].includes(command.status) ||
      (command.reason !== undefined &&
        !isOptionalOperationReason(command.reason)) ||
      (command.reason?.trim().length ?? 0) > 500 ||
      (!paid && !command.reason?.trim()) ||
      (paid &&
        ((!command.accountId &&
          !command.payingSupplierId &&
          !command.exchangeOfficeId) ||
          !command.paymentMethodId ||
          !paidAmount ||
          paidAmount.lte(0) ||
          !exchangeRate ||
          exchangeRate.lte(0) ||
          Number.isNaN(transferAt?.getTime()) ||
          (command.paymentReference?.trim().length ?? 0) > 160))
    )
      throw new BadRequestException('اطلاعات پرداخت کارگزار معتبر نیست.');
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${purchaseId}, 0))`,
      );
      const purchase = await tx.reservationServicePurchase.findFirst({
        where: { id: purchaseId, intakeId },
        include: { intake: { select: { branchId: true, contractId: true } } },
      });
      if (!purchase) throw new NotFoundException('خرید خدمت یافت نشد.');
      const issuers = financeIssuerIds();
      if (
        issuers &&
        !(await bankContractVisible(
          tx,
          purchase.intake.contractId,
          purchase.intake.branchId,
          issuers,
        ))
      )
        throw new NotFoundException('خرید در شرکت فعال یافت نشد.');
      if (branchIds && !branchIds.includes(purchase.intake.branchId))
        throw new NotFoundException('خرید خدمت در شعب مجاز یافت نشد.');
      if (command.operationId) {
        const key = 'supplier-payment:' + command.operationId.toLowerCase();
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key},0))`;
        const row = await tx.financeSupplierPaymentRevision.findUnique({
          where: { id: command.operationId },
          include: {
            brokerTransfer: { select: { receiptId: true } },
            account: { select: { title: true } },
            paymentMethod: { select: { name: true } },
          },
        });
        if (row) {
          await verifyTransferProofReplay(
            tx,
            row.id,
            row.beneficiaryId,
            command.transferProofId,
          );
          verifyPaymentReplay(
            row,
            command,
            paid,
            actorUserId,
            row.purchaseId === purchaseId,
          );
          return supplierPaymentResult(
            row,
            row.account?.title ?? null,
            row.paymentMethod?.name ?? null,
            purchase.amount,
          );
        }
      }
      if (paid && purchase.serviceKind === 'INSURANCE')
        throw new BadRequestException(
          'پرداخت از اعتبار حساب بیمه انجام می‌شود.',
        );
      let account: {
        id: string;
        title: string;
        bankId: string | null;
        currencyCode: string;
      } | null = null;
      let paymentMethod: { id: string; name: string; channel?: string } | null =
        null;
      let payingSupplierId: string | null = null;
      let payingSupplierName: string | null = null;
      let exchangeOfficeId: string | null = null;
      let exchangeOfficeName: string | null = null;
      if (paid) {
        const source = await paymentSource(
          tx,
          this.supplierDirectory,
          command,
          purchase.currencyCode,
          purchase.intake.branchId,
          'ACCOUNT_OR_SUPPLIER',
        );
        account = source.account;
        payingSupplierId = source.payingSupplierId;
        payingSupplierName = source.payingSupplierName;
        exchangeOfficeId = source.exchangeOfficeId;
        exchangeOfficeName = source.exchangeOfficeName;
        paymentMethod = await tx.masterPaymentMethod.findFirst({
          where: {
            id: command.paymentMethodId!,
            isActive: true,
            direction: { in: ['PAYMENT', 'BOTH'] },
          },
          select: { id: true, name: true, channel: true },
        });
        if (!paymentMethod)
          throw new BadRequestException('روش پرداخت انتخاب‌شده معتبر نیست.');
        if (purchase.currencyCode !== 'IRR' && !command.exchangeRateToIrr)
          throw new BadRequestException(
            'نرخ روز ارز برای پرداخت ارزی الزامی است.',
          );
      }
      const current = await tx.financeSupplierPaymentRevision.findFirst({
        where: { purchaseId },
        orderBy: { version: 'desc' },
      });
      if ((current?.version ?? 0) !== command.expectedVersion)
        throw new ConflictException('وضعیت پرداخت هم‌زمان تغییر کرده است.');
      const alreadyPaid = current?.cumulativePaid
        ? new Prisma.Decimal(current.cumulativePaid)
        : current?.status === 'PAID'
          ? new Prisma.Decimal(purchase.amount)
          : new Prisma.Decimal(0);
      if (!paid) await assertPurchaseReturnable(tx, purchaseId);
      if (!paid && alreadyPaid.gt(0))
        throw new ConflictException(
          'خریدی که بخشی از آن پرداخت شده قابل برگشت نیست.',
        );
      const remainingBefore = new Prisma.Decimal(purchase.amount).sub(
        alreadyPaid,
      );
      if (paidAmount?.gt(remainingBefore))
        throw new BadRequestException('مبلغ پرداخت از مانده خرید بیشتر است.');
      const cumulativePaid = paid ? alreadyPaid.add(paidAmount!) : alreadyPaid;
      const remainingAmount = new Prisma.Decimal(purchase.amount).sub(
        cumulativePaid,
      );
      const nextStatus = paid
        ? remainingAmount.eq(0)
          ? 'PAID'
          : 'PARTIALLY_PAID'
        : 'REJECTED';
      const verified = paid
        ? await verifyBankPayment(
            tx,
            command,
            { purchaseId },
            {
              amount: paidAmount!.toString(),
              rate: exchangeRate!.toString(),
              remaining: remainingBefore.toString(),
              currency: purchase.currencyCode,
              actorId: actorUserId,
              branchId: purchase.intake.branchId,
              date: transferAt!,
              payeeCurrency: account?.currencyCode,
              channel: account ? paymentMethod?.channel : undefined,
              party: {
                brokerId: purchase.supplierBrokerId,
                organizationId: purchase.supplierOrganizationId,
                name: purchase.supplierNameSnapshot,
              },
            },
          )
        : {};
      const row = await tx.financeSupplierPaymentRevision.create({
        data: {
          purchaseId,
          ...(command.operationId ? { id: command.operationId } : {}),
          ...verified,
          version: command.expectedVersion + 1,
          status: nextStatus,
          bankId: paid ? (account?.bankId ?? null) : null,
          accountId: paid ? (account?.id ?? null) : null,
          payingSupplierId,
          payingSupplierName,
          exchangeOfficeId,
          exchangeOfficeName,
          paymentMethodId: paid ? paymentMethod!.id : null,
          paidAmount: paid ? paidAmount : null,
          exchangeRateToIrr: paid ? exchangeRate : null,
          rialEquivalent: paid ? paidAmount!.mul(exchangeRate!) : null,
          cumulativePaid,
          remainingAmount,
          transferAt: paid ? transferAt : null,
          paymentReference: paid
            ? command.paymentReference?.trim() || null
            : null,
          reason: command.reason?.trim() || '',
          actorUserId,
        },
      });
      if (
        paid &&
        alreadyPaid.isZero() &&
        transferAt &&
        (await isNewAccountingSource(tx, purchase.createdAt))
      )
        await ensurePurchasePayable(tx, {
          source: 'RESERVATIONS',
          recordId: purchaseId,
          requestId: purchaseId,
          kind: 'RESERVATION_PAYABLE',
          ...(purchase.createdAt
            ? { trackingDate: financialDate(purchase.createdAt) }
            : {}),
          branchId: purchase.intake.branchId,
          actorId: actorUserId,
          occurredAt: purchase.createdAt,
          amount: purchase.amount.toString(),
          currency: purchase.currencyCode,
          partyId:
            purchase.supplierBrokerId ??
            purchase.supplierOrganizationId ??
            purchaseId,
        });
      if (paid && paidAmount && transferAt)
        await recordFinancialEvent(tx, {
          source: 'RESERVATIONS',
          recordId: row.id,
          requestId: purchaseId,
          kind: 'RESERVATION_PAYMENT',
          ...(purchase.createdAt
            ? { trackingDate: financialDate(purchase.createdAt) }
            : {}),
          branchId: purchase.intake.branchId,
          actorId: actorUserId,
          occurredAt: transferAt,
          ...purchasePaymentCashMoney(
            account,
            purchase.currencyCode,
            paidAmount.toString(),
            row.rialEquivalent?.toString(),
          ),
          settlementAccountId: account?.id ?? null,
          partyId: exchangeOfficeId
            ? (purchase.supplierBrokerId ??
              purchase.supplierOrganizationId ??
              purchaseId)
            : `${purchase.supplierBrokerId ?? purchase.supplierOrganizationId ?? purchaseId}:${payingSupplierId ?? ''}`,
          reference: row.paymentReference,
        });
      return supplierPaymentResult(
        row,
        account?.title ?? null,
        paymentMethod?.name ?? null,
        purchase.amount,
      );
    });
  }
  async approvedCustomerContractIds(
    contractIds: readonly string[],
  ): Promise<string[]> {
    if (!contractIds.length) return [];
    if (this.contractWorkflow) {
      const result: string[] = [];
      for (const id of [...new Set(contractIds)])
        if ((await this.readCustomerContract(id)).approved) result.push(id);
      return result;
    }
    const latest =
      await this.database.client.financeCustomerDocumentDeliveryRevision.findMany(
        {
          where: { contractId: { in: [...new Set(contractIds)] } },
          orderBy: { version: 'desc' },
          distinct: ['contractId'],
          select: { contractId: true, approved: true },
        },
      );
    return latest.filter((row) => row.approved).map((row) => row.contractId);
  }

  async readCustomerContract(
    contractId: string,
    actor?: AuthenticatedActor,
  ): Promise<FinanceCustomerDocumentDeliveryAuthorizationV1> {
    const row =
      await this.database.client.financeCustomerDocumentDeliveryRevision.findFirst(
        {
          where: { contractId },
          orderBy: { version: 'desc' },
        },
      );
    const workflow = await this.contractWorkflow?.view(
      this.database.client,
      contractId,
      new Date(),
      false,
    );
    if (workflow && actor)
      await this.contractWorkflow!.assertStaffScope(
        this.database.client,
        contractId,
        actor,
      );
    if (workflow)
      return {
        version: row?.version ?? 0,
        approved: workflow.releaseAllowed,
        basis: !workflow.releaseAllowed
          ? null
          : workflow.balances.every((b) =>
                new Prisma.Decimal(b.outstanding).lte(0),
              )
            ? 'FULL_SETTLEMENT'
            : workflow.guaranteeStatus === 'COMPLETE'
              ? 'AFTER_RECEIPT'
              : 'MANAGER_EXCEPTION',
        reason: workflow.releaseAllowed
          ? 'شرایط معتبر تحویل مدارک احراز شد.'
          : workflow.blockers.join(' '),
        exceptionExpiresAt: null,
        updatedAt: row?.createdAt.toISOString() ?? null,
        updatedByUserId: row?.actorUserId ?? null,
      };
    return row
      ? {
          version: row.version,
          approved: row.approved,
          basis:
            row.basis as FinanceCustomerDocumentDeliveryAuthorizationV1['basis'],
          reason: row.reason,
          exceptionExpiresAt: row.exceptionExpiresAt?.toISOString() ?? null,
          updatedAt: row.createdAt.toISOString(),
          updatedByUserId: row.actorUserId,
        }
      : {
          version: 0,
          approved: false,
          basis: null,
          reason: '',
          exceptionExpiresAt: null,
          updatedAt: null,
          updatedByUserId: null,
        };
  }

  async updateCustomerContract(
    command: FinanceCustomerDocumentDeliveryCommandV1,
    facts: CustomerFinancialReleaseFacts,
    actor: { userId: string; permissions: readonly string[] },
    refreshFacts?: (
      tx: Prisma.TransactionClient,
    ) => Promise<CustomerFinancialReleaseFacts>,
  ): Promise<FinanceCustomerDocumentDeliveryAuthorizationV1> {
    const reason = command?.reason?.trim() ?? '';
    const basis = command?.basis;
    const workflow = await this.contractWorkflow?.view(
      this.database.client,
      facts.contractId,
    );
    if (
      workflow &&
      (!command.approved ||
        basis === 'RESERVATION_PERMISSION' ||
        !workflow.releaseAllowed)
    )
      throw new ConflictException(
        'برای این قرارداد از مجوز مستقل صدور یا آزادسازی در گردش مالی استفاده کنید.',
      );
    const isUuid = (value: string | null | undefined) =>
      !!value &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value,
      );
    if (
      !command ||
      !Number.isSafeInteger(command.expectedVersion) ||
      command.expectedVersion < 0 ||
      typeof command.approved !== 'boolean' ||
      ![
        'AFTER_RECEIPT',
        'FULL_SETTLEMENT',
        'MANAGER_EXCEPTION',
        'RESERVATION_PERMISSION',
      ].includes(basis) ||
      !isOptionalOperationReason(reason) ||
      (reason ?? '').length > 500
    )
      throw new BadRequestException('مجوز تحویل مدارک مشتری معتبر نیست.');
    if (basis === 'RESERVATION_PERMISSION') {
      if (
        !actor.permissions.includes('reservations.documents.manage') &&
        !(
          command.approved === false &&
          actor.permissions.includes('finance.financial_release.approve')
        )
      )
        throw new ForbiddenException('مجوز صدور رزرواسیون لازم است.');
      if (reason.length < 5 || reason.length > 500)
        throw new BadRequestException(
          'دلیل مجوز رزرواسیون باید بین ۵ تا ۵۰۰ نویسه باشد.',
        );
    }
    const validateFinancialFacts = () => {
      if (command.approved && facts.cancelled)
        throw new BadRequestException('قرارداد لغوشده مجوز تحویل نمی‌گیرد.');
      if (
        command.approved &&
        basis === 'AFTER_RECEIPT' &&
        !facts.hasConfirmedPayment
      )
        throw new BadRequestException(
          'ابتدا حداقل یک پرداخت مشتری باید توسط مالی تأیید شود.',
        );
      if (
        command.approved &&
        basis === 'FULL_SETTLEMENT' &&
        !facts.fullySettled
      )
        throw new BadRequestException(
          'صدور مجوز بر مبنای تسویه کامل فقط پس از تسویه کامل قرارداد ممکن است.',
        );
      if (command.approved && basis === 'MANAGER_EXCEPTION') {
        if (!isUuid(command.secondApproverReference))
          throw new BadRequestException('تأییدکننده دوم استثنا معتبر نیست.');
        const evaluation = evaluateFinancialRelease(
          {
            fullySettled: facts.fullySettled,
            approvedCreditAvailable: false,
            approvedPaymentPlanActive: false,
            validCheckAvailable: false,
          },
          {
            requestedStatus: 'CONDITIONAL',
            basis: 'MANAGER_EXCEPTION',
            reason,
            makerReference: actor.userId,
            secondApproverReference: command.secondApproverReference ?? null,
            exceptionExpiresAt: command.exceptionExpiresAt ?? null,
            now: new Date().toISOString(),
            makerPermissions: actor.permissions,
          },
        );
        if (!evaluation.allowed)
          throw new BadRequestException(
            'مجوز استثنایی مدیر معتبر نیست: ' + evaluation.reasons.join(' '),
          );
      }
    };
    validateFinancialFacts();
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${facts.contractId}, 0))`,
      );
      if (refreshFacts) {
        const fresh = await refreshFacts(tx);
        if (
          fresh.contractId !== facts.contractId ||
          fresh.branchId !== facts.branchId
        )
          throw new ConflictException('مرجع قرارداد تغییر کرده است.');
        facts = fresh;
        validateFinancialFacts();
      }
      const current =
        await tx.financeCustomerDocumentDeliveryRevision.findFirst({
          where: { contractId: facts.contractId },
          orderBy: { version: 'desc' },
        });
      if ((current?.version ?? 0) !== command.expectedVersion)
        throw new ConflictException('مجوز تحویل مدارک هم‌زمان تغییر کرده است.');
      if (
        basis === 'RESERVATION_PERMISSION' &&
        current?.approved &&
        current.basis !== basis
      )
        throw new ConflictException('مجوز فعلی از مسیر دیگری صادر شده است.');
      if (
        basis === 'RESERVATION_PERMISSION' &&
        !command.approved &&
        current?.basis !== basis
      )
        throw new ForbiddenException(
          'رزرواسیون فقط مجوز ثبت‌شدهٔ خودش را لغو می‌کند.',
        );
      const expiry =
        basis === 'MANAGER_EXCEPTION' && command.exceptionExpiresAt
          ? new Date(command.exceptionExpiresAt)
          : null;
      const row = await tx.financeCustomerDocumentDeliveryRevision.create({
        data: {
          contractId: facts.contractId,
          branchId: facts.branchId,
          version: command.expectedVersion + 1,
          approved: command.approved,
          basis,
          reason,
          secondApproverRef:
            basis === 'MANAGER_EXCEPTION'
              ? (command.secondApproverReference ?? null)
              : null,
          exceptionExpiresAt: expiry,
          actorUserId: actor.userId,
        },
      });
      await this.notifications.createWithinTransaction(tx, {
        recipientUserIds: [facts.salesOwnerUserId],
        actorUserId: actor.userId,
        sourceModule: 'finance',
        eventType: command.approved
          ? 'CUSTOMER_DOCUMENT_DELIVERY_APPROVED'
          : 'CUSTOMER_DOCUMENT_DELIVERY_REVOKED',
        title: command.approved
          ? 'مجوز تحویل مدارک مشتری صادر شد'
          : 'مجوز تحویل مدارک مشتری لغو شد',
        message: reason,
        entityType: 'sales_contract',
        entityId: facts.contractId,
        href: '/sales',
      });
      return {
        version: row.version,
        approved: row.approved,
        basis:
          row.basis as FinanceCustomerDocumentDeliveryAuthorizationV1['basis'],
        reason: row.reason,
        exceptionExpiresAt: row.exceptionExpiresAt?.toISOString() ?? null,
        updatedAt: row.createdAt.toISOString(),
        updatedByUserId: row.actorUserId,
      };
    });
  }
  async read(
    intakeId: string,
    actor?: AuthenticatedActor,
  ): Promise<TravelDeliveryAuthorizationV1> {
    if (this.contractWorkflow) {
      const intake = await this.database.client.reservationIntake.findUnique({
        where: { id: intakeId },
        select: { contractId: true },
      });
      if (
        intake &&
        (await this.contractWorkflow.view(
          this.database.client,
          intake.contractId,
          new Date(),
          false,
        ))
      ) {
        const { version, approved, reason, updatedAt, updatedByUserId } =
          await this.readCustomerContract(intake.contractId, actor);
        return { version, approved, reason, updatedAt, updatedByUserId };
      }
    }
    const row = await this.database.client.financeDeliveryRevision.findFirst({
      where: { intakeId },
      orderBy: { version: 'desc' },
    });
    return row
      ? {
          version: row.version,
          approved: row.approved,
          reason: row.reason,
          updatedAt: row.createdAt.toISOString(),
          updatedByUserId: row.actorUserId,
        }
      : {
          version: 0,
          approved: false,
          reason: '',
          updatedAt: null,
          updatedByUserId: null,
        };
  }
  /** Called only after the requesting module verifies branch and finance authorization. */
  async update(
    intakeId: string,
    command: { expectedVersion: number; approved: boolean; reason: string },
    actorUserId: string,
    salesOwnerUserId: string | null,
    contractId: string,
  ) {
    if (
      !command ||
      !Number.isSafeInteger(command.expectedVersion) ||
      command.expectedVersion < 0 ||
      typeof command.approved !== 'boolean' ||
      !isOptionalOperationReason(command.reason) ||
      !isOptionalOperationReason(command.reason) ||
      (command.reason ?? '').trim().length > 500
    )
      throw new BadRequestException(
        'وضعیت، نسخه و دلیل تحویل مدارک معتبر نیست.',
      );
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${intakeId}, 0))`,
      );
      if (await this.contractWorkflow?.view(tx, contractId, new Date(), false))
        throw new ConflictException(
          'مجوز تحویل این قرارداد را در گردش مالی قرارداد ثبت کنید.',
        );
      const current = await tx.financeDeliveryRevision.findFirst({
        where: { intakeId },
        orderBy: { version: 'desc' },
      });
      if ((current?.version ?? 0) !== command.expectedVersion)
        throw new ConflictException('مجوز مالی هم‌زمان تغییر کرده است.');
      if (command.approved) {
        const intake = await tx.reservationIntake.findUnique({
          where: { id: intakeId },
          include: {
            servicePurchases: {
              orderBy: { version: 'desc' },
              include: {
                financeRevisions: { orderBy: { version: 'desc' }, take: 1 },
              },
            },
          },
        });
        if (!intake) throw new NotFoundException('درخواست رزرواسیون یافت نشد.');
        const snapshot =
          intake.snapshot as unknown as SalesReservationRequestV1;
        const latest = new Map<
          string,
          (typeof intake.servicePurchases)[number]
        >();
        for (const purchase of intake.servicePurchases)
          for (const key of Array.isArray(purchase.coveredServiceClientKeys)
            ? purchase.coveredServiceClientKeys.filter(
                (value): value is string => typeof value === 'string',
              )
            : [purchase.serviceClientKey])
            if (!latest.has(key)) latest.set(key, purchase);
        const requiredServices = brokerPurchaseServices(snapshot);
        const requiredKeys = new Set(
          requiredServices.map((service) => service.clientKey),
        );
        const missingServiceTitles = requiredServices
          .filter((service) => !latest.has(service.clientKey))
          .map((service) => service.titleSnapshot);
        const unpaidServiceTitles = [...latest.values()]
          .filter(
            (purchase) =>
              requiredKeys.has(purchase.serviceClientKey) &&
              purchase.financeRevisions[0]?.status !== 'PAID',
          )
          .map((purchase) => purchase.serviceTitleSnapshot);
        if (missingServiceTitles.length || unpaidServiceTitles.length) {
          const details = [
            missingServiceTitles.length
              ? `خرید ثبت‌نشده: ${missingServiceTitles.join('، ')}`
              : '',
            unpaidServiceTitles.length
              ? `پرداخت‌نشده: ${unpaidServiceTitles.join('، ')}`
              : '',
          ]
            .filter(Boolean)
            .join('؛ ');
          throw new BadRequestException(
            `تحویل مدارک پس از ثبت و پرداخت خرید همه خدمات ممکن است. ${details}`,
          );
        }
      }
      const row = await tx.financeDeliveryRevision.create({
        data: {
          intakeId,
          version: command.expectedVersion + 1,
          approved: command.approved,
          reason: (command.reason ?? '').trim(),
          actorUserId,
        },
      });
      if (salesOwnerUserId)
        await this.notifications.createWithinTransaction(tx, {
          recipientUserIds: [salesOwnerUserId],
          actorUserId,
          sourceModule: 'finance',
          eventType: command.approved
            ? 'DOCUMENT_DELIVERY_APPROVED'
            : 'DOCUMENT_DELIVERY_REVOKED',
          title: command.approved
            ? 'مجوز تحویل مدارک صادر شد'
            : 'مجوز تحویل مدارک لغو شد',
          message: (command.reason ?? '').trim(),
          entityType: 'sales_contract',
          entityId: contractId,
          href: '/sales',
        });
      return {
        version: row.version,
        approved: row.approved,
        reason: row.reason,
        updatedAt: row.createdAt.toISOString(),
        updatedByUserId: row.actorUserId,
      };
    });
  }
}
@Module({
  imports: [
    FinanceContractWorkflowModule,
    NotificationsModule,
    MasterDataModule,
  ],
  providers: [FinanceDeliveryService],
  exports: [FinanceDeliveryService],
})
export class FinanceDeliveryModule {}
