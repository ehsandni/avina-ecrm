import { readChildRebate } from './child-rebate';
import { verifyTransferProofReplay } from '../payments/transfer-proof';
import {
  ticketBookWhere,
  purchaseCostBook,
  companyTicketRequests,
} from './ticket-book-scope';
import { verifyBankPayment } from '../payments/broker-transfer';
import { recordPurchaseGroup } from './record-purchase-group';
import { purchaseFlightGroup, readPurchasePool } from './ticket-purchase-group';
import { financialDate } from '../accounting/accounting.financial-events';
import {
  recordFinancialEvent,
  ensurePurchasePayable,
  isNewAccountingSource,
} from '../accounting/financial-event.public';
import { PurchaseFxService } from '../purchase-fx/purchase-fx.service';
import { TicketPublicService } from '../../ticket-catalog/ticket-public.service';
import { moneyUnits, moneyDecimal } from '@nora/contracts';
import { createHash, randomUUID } from 'node:crypto';
import {
  paymentSource,
  purchasePaymentCashMoney,
} from '../payments/payment-source';
import { MasterProcurementDirectory } from '../../master-data/master-procurement-directory';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  PurchaseReviewOutcomeV1,
  FinancePaidTicketCostV1,
  FinanceTicketCostCommandV1,
  FinanceTicketPaymentCommandV1,
  TicketPurchaseInboxItemV1,
  TicketPurchaseGroupCommandV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { DatabaseService } from '../../database/database.service';
import { ProcurementPublicService } from '../../procurement/procurement-public.service';

const money = (value: string, allowZero = false) => {
  if (!/^(?:0|[1-9]\d{0,19})(?:\.\d{1,4})?$/.test(value))
    throw new BadRequestException('مبلغ با حداکثر چهار رقم اعشار لازم است.');
  const decimal = new Prisma.Decimal(value);
  if (allowZero ? decimal.lt(0) : decimal.lte(0))
    throw new BadRequestException('مبلغ نامعتبر است.');
  return decimal;
};

type TicketQueueRow = {
  reviewStatus: string | null;
  reviewReason: string | null;
  decidedAt: Date | null;
  requestId: string;
  id: string;
  version: number;
  createdAt: Date;
  invoiceAmount: Prisma.Decimal;
  currencyCode: string;
  seatCount: number | null;
  childRebate: Prisma.Decimal;
  unitCost: Prisma.Decimal | null;
  reason: string;
  cumulativePaid: Prisma.Decimal | null;
  remainingAmount: Prisma.Decimal | null;
  paymentCount: number;
};

@Injectable()
export class FinanceTicketCostService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(ProcurementPublicService)
    private readonly procurement: ProcurementPublicService,
    @Optional()
    @Inject(MasterProcurementDirectory)
    private readonly supplierDirectory?: MasterProcurementDirectory,
    @Optional()
    @Inject(TicketPublicService)
    private readonly tickets?: TicketPublicService,
    @Optional()
    @Inject(PurchaseFxService)
    private readonly purchaseFx?: PurchaseFxService,
  ) {}

  recordGroupCost(
    input: TicketPurchaseGroupCommandV1,
    actor: AuthenticatedActor,
  ) {
    return recordPurchaseGroup(
      this.database,
      this.procurement,
      this.tickets,
      this.purchaseFx,
      input,
      actor,
    );
  }

  async recordCost(
    requestId: string,
    input: FinanceTicketCostCommandV1,
    actor: AuthenticatedActor,
  ) {
    if (!actor.permissions.includes('procurement.quote.manage'))
      throw new ForbiddenException(
        'مجوز ثبت قیمت خرید در خرید و تأمین لازم است.',
      );
    if (input?.version !== 1 || !/^[A-Z]{3}$/.test(input.currencyCode ?? ''))
      throw new BadRequestException('جزئیات قیمت خرید معتبر نیست.');
    const savedRequest = await this.procurement.forFinance(
      requestId,
      actor.branchIds,
    );
    const offers = savedRequest.offerId
      ? await this.tickets?.purchaseCapacityInventory?.(
          actor.branchIds,
          undefined,
          [savedRequest.offerId],
        )
      : undefined;
    const currentOffer = offers?.find((o) => o.id === savedRequest.offerId);
    const request = currentOffer
      ? { ...savedRequest, seatCount: currentOffer.totalCapacity }
      : savedRequest;
    if (
      input.operationId !== undefined &&
      (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        input.operationId,
      ) ||
        !Number.isSafeInteger(input.expectedCostVersion) ||
        input.expectedCostVersion! < 0)
    )
      throw new BadRequestException(
        'شناسه عملیات و نسخه قیمت خرید معتبر لازم است.',
      );
    if (input.operationId && !request.supplierDisplaySnapshot?.trim())
      throw new BadRequestException(
        'تأمین‌کننده پرواز باید در درخواست خرید مشخص باشد.',
      );
    const isSeatPricing =
      input.seatCount !== undefined ||
      input.unitCost !== undefined ||
      input.totalCost !== undefined;
    const seatCount = isSeatPricing
      ? (input.seatCount ?? request.seatCount)
      : null;
    let adult: Prisma.Decimal;
    let child: Prisma.Decimal;
    let invoice: Prisma.Decimal;
    let unitCost: Prisma.Decimal | null = null;
    if (isSeatPricing) {
      if (
        seatCount === null ||
        !Number.isSafeInteger(seatCount) ||
        seatCount < 1 ||
        seatCount > 100000 ||
        (request.seatCount !== null &&
          request.seatCount !== undefined &&
          seatCount > request.seatCount)
      )
        throw new BadRequestException(
          'تعداد صندلی خریداری‌شده معتبر لازم است.',
        );
      if (input.totalCost !== undefined) {
        if (input.unitCost !== undefined)
          throw new BadRequestException(
            'Specify either total cost or unit cost.',
          );
        invoice = money(input.totalCost);
        unitCost = invoice.div(seatCount).toDecimalPlaces(4);
        if (unitCost.lte(0))
          throw new BadRequestException('Purchase cost per seat is too small.');
      } else {
        if (!input.unitCost)
          throw new BadRequestException('قیمت خرید هر صندلی لازم است.');
        unitCost = money(input.unitCost);
        invoice = unitCost.mul(seatCount).toDecimalPlaces(4);
      }
      if (request.offerId && this.tickets) {
        const type = await this.tickets.documentSupply(
          request.offerId,
          actor.branchIds,
        );
        if (type === 'FLOATING')
          throw new BadRequestException(
            'خرید پرواز شناور را برای قرارداد مربوط ثبت کنید.',
          );
        if (
          type === 'COMPANY' &&
          request.seatCount !== null &&
          seatCount !== request.seatCount
        )
          throw new BadRequestException(
            'خرید ظرفیت شرکت باید برای تمام صندلی‌های همان خرید ثبت شود.',
          );
      }
      adult = unitCost;
      child = new Prisma.Decimal(0);
      money(invoice.toString());
    } else {
      if (!input.adultUnitCost || !input.childUnitCost || !input.invoiceAmount)
        throw new BadRequestException('جزئیات قیمت خرید معتبر نیست.');
      adult = money(input.adultUnitCost, true);
      child = money(input.childUnitCost, true);
      invoice = money(input.invoiceAmount);
      if (adult.isZero() && child.isZero())
        throw new BadRequestException(
          'حداقل یکی از نرخ‌های بزرگسال یا کودک لازم است.',
        );
    }
    const childRebate = readChildRebate(input.childRebate, invoice, seatCount);
    const reason = input.operationId
      ? 'purchase-operation:' +
        input.operationId +
        ':' +
        createHash('sha256')
          .update(
            JSON.stringify({
              requestId,
              seatCount,
              unitCost: unitCost?.toString() ?? null,
              ...(childRebate.isZero()
                ? {}
                : { childRebate: childRebate.toString() }),
              adult: adult.toString(),
              child: child.toString(),
              invoice: invoice.toString(),
              currencyCode: input.currencyCode,
              expectedCostVersion: input.expectedCostVersion,
              ...(input.purchaseRateToIrr !== undefined
                ? { purchaseRateToIrr: input.purchaseRateToIrr }
                : {}),
            }),
          )
          .digest('hex')
      : '';
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${requestId}, 0))`,
      );
      if (input.operationId) {
        const replay = await tx.financeTicketPurchaseCostRevision.findFirst({
          where: {
            requestId,
            reason: {
              startsWith: 'purchase-operation:' + input.operationId + ':',
            },
          },
        });
        if (replay) {
          if (
            (replay.bookId &&
              purchaseCostBook(replay.bookId) !== replay.bookId) ||
            replay.reason !== reason
          )
            throw new ConflictException(
              'شناسه عملیات قبلاً با قیمت دیگری استفاده شده است.',
            );
          return this.costSnapshot(replay);
        }
      }
      await companyTicketRequests(tx, [{ ...request, id: requestId }], true);
      const previous = await tx.financeTicketPurchaseCostRevision.findFirst({
        where: { requestId },
        orderBy: { version: 'desc' },
        include: {
          payments: { take: 1 },
          brokerTransfers: { take: 1, select: { id: true } },
        },
      });
      if (
        input.expectedCostVersion !== undefined &&
        input.expectedCostVersion !== (previous?.version ?? 0)
      )
        throw new ConflictException(
          'قیمت خرید هم‌زمان تغییر کرده؛ کارتابل را به‌روز کنید.',
        );
      if (readPurchasePool(previous?.reason))
        throw new ConflictException(
          'Edit the complete original purchase group.',
        );
      if (previous?.payments.length || previous?.brokerTransfers?.length)
        throw new ConflictException(
          'پس از آغاز پرداخت، اصلاح قیمت خرید مجاز نیست.',
        );
      const row = await tx.financeTicketPurchaseCostRevision.create({
        data: {
          id: randomUUID(),
          requestId,
          branchId: request.branchId,
          bookId: purchaseCostBook(previous?.bookId),
          offerId: request.offerId,
          offerVersion: request.offerVersion,
          version: (previous?.version ?? 0) + 1,
          adultUnitCost: adult,
          childRebate,
          childUnitCost: child,
          invoiceAmount: invoice,
          seatCount,
          unitCost,
          currencyCode: input.currencyCode,
          reason,
          actorUserId: actor.userId,
        },
      });
      await this.purchaseFx?.capture(tx, {
        ticketCostId: row.id,
        branchId: row.branchId,
        actorUserId: actor.userId,
        currencyCode: row.currencyCode,
        amount: row.invoiceAmount.toString(),
        ...(input.purchaseRateToIrr
          ? { rateToIrr: input.purchaseRateToIrr }
          : {}),
        baselineAt: row.createdAt,
      });
      return this.costSnapshot(row);
    });
  }

  private costSnapshot(row: {
    id: string;
    requestId: string;
    version: number;
    adultUnitCost: Prisma.Decimal;
    childRebate?: Prisma.Decimal;
    childUnitCost: Prisma.Decimal;
    seatCount: number | null;
    unitCost: Prisma.Decimal | null;
    invoiceAmount: Prisma.Decimal;
    currencyCode: string;
  }) {
    return {
      id: row.id,
      requestId: row.requestId,
      version: row.version,
      adultUnitCost: row.adultUnitCost.toString(),
      childUnitCost: row.childUnitCost.toString(),
      childRebate: row.childRebate?.toString() ?? '0',
      seatCount: row.seatCount,
      unitCost: row.unitCost?.toString() ?? null,
      invoiceAmount: row.invoiceAmount.toString(),
      currencyCode: row.currencyCode,
    };
  }

  async purchaseInbox(actor: AuthenticatedActor): Promise<{
    data: TicketPurchaseInboxItemV1[];
    meta: { canPrice: boolean };
  }> {
    const requests = await companyTicketRequests(
      this.database.client,
      await this.procurement.listTicketPurchaseInbox(actor),
    );
    const states = await this.queueStates(requests.map((r) => r.id));
    const inventory = await this.tickets?.purchaseCapacityInventory(
      actor.branchIds,
    );
    const now = Date.now();
    return {
      meta: {
        canPrice: actor.permissions.includes('procurement.quote.manage'),
      },
      data: requests
        .filter(
          (request) =>
            !inventory?.some(
              (offer) =>
                offer.id === request.offerId && offer.supplyType === 'FLOATING',
            ),
        )
        .map((request) => {
          const state = states.get(request.id);
          const offer = inventory?.find((item) => item.id === request.offerId);
          const purchasedSeats = state?.seatCount;
          const pool = state?.purchaseGroup;
          const grouping = purchaseFlightGroup(request, offer);
          const unsoldSeats =
            purchasedSeats && offer
              ? purchasedSeats - offer.allocatedCapacity
              : -1;
          const capacityCost =
            state &&
            offer?.supplyType === 'COMPANY' &&
            purchasedSeats &&
            unsoldSeats >= 0
              ? {
                  purchasedSeats,
                  allocatedSeats: offer.allocatedCapacity,
                  unsoldSeats,
                  amount: moneyDecimal(
                    (moneyUnits(pool?.totalCost ?? state.invoiceAmount) *
                      BigInt(unsoldSeats) +
                      BigInt(pool?.seatCount ?? purchasedSeats) / 2n) /
                      BigInt(pool?.seatCount ?? purchasedSeats),
                  ),
                  currencyCode: state.currencyCode,
                  status:
                    offer.arrivalAt.getTime() <= now
                      ? ('FINAL_LOSS' as const)
                      : ('REMAINING_CAPACITY' as const),
                }
              : null;
          return {
            request:
              !state && offer
                ? { ...request, seatCount: offer.totalCapacity }
                : request,
            ...(offer
              ? {
                  currentCapacity: {
                    total: offer.totalCapacity,
                    allocated: offer.allocatedCapacity,
                    destinationId: offer.destinationId,
                  },
                }
              : {}),
            ...(grouping ? { flightGroup: grouping } : {}),
            capacityCost,
            cost: state
              ? {
                  ...(pool &&
                  actor.permissions.some((p) =>
                    [
                      'procurement.quote.manage',
                      'procurement.read.all',
                      'procurement.read.unit',
                    ].includes(p),
                  )
                    ? {
                        purchaseGroup: {
                          id: pool.id,
                          seatCount: pool.seatCount,
                          totalCost: pool.totalCost,
                        },
                      }
                    : {}),
                  ...(state.purchaseReview
                    ? { purchaseReview: state.purchaseReview }
                    : {}),
                  id: state.costRevisionId,
                  createdAt: state.createdAt,
                  version: state.costVersion,
                  seatCount: state.seatCount,
                  childRebate: state.childRebate ?? '0',
                  unitCost: state.unitCost,
                  invoiceAmount: state.invoiceAmount,
                  currencyCode: state.currencyCode,
                  paidAmount: state.paidAmount,
                  remainingAmount: state.remainingAmount,
                  paymentCount: state.paymentCount,
                }
              : null,
            stage:
              request.status === 'PAID'
                ? 'PAID'
                : (state?.status ?? 'UNPRICED'),
          };
        }),
    };
  }

  async recordPayment(
    requestId: string,
    input: FinanceTicketPaymentCommandV1,
    actor: AuthenticatedActor,
  ) {
    this.assertPaymentPermission(actor);
    if (
      input?.version !== 1 ||
      !/^[0-9a-f-]{36}$/i.test(input.costRevisionId ?? '') ||
      (input.operationId !== undefined &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          input.operationId,
        )) ||
      (input.expectedPaymentVersion !== undefined &&
        (!Number.isSafeInteger(input.expectedPaymentVersion) ||
          input.expectedPaymentVersion < 0)) ||
      (!/^[0-9a-f-]{36}$/i.test(input.accountId ?? '') &&
        !/^[0-9a-f-]{36}$/i.test(input.payingSupplierId ?? '') &&
        !/^[0-9a-f-]{36}$/i.test(input.exchangeOfficeId ?? '')) ||
      !/^[0-9a-f-]{36}$/i.test(input.paymentMethodId ?? '') ||
      (input.paymentReference?.length ?? 0) > 160
    )
      throw new BadRequestException('اطلاعات پرداخت معتبر نیست.');
    const transferAt = new Date(input.transferAt);
    if (Number.isNaN(transferAt.getTime()) || !/Z$/.test(input.transferAt))
      throw new BadRequestException('زمان انتقال باید UTC باشد.');
    const amount = money(input.paidAmount);
    if (
      !/^(?:0|[1-9]\d*)(?:\.\d{1,8})?$/.test(input.exchangeRateToIrr) ||
      new Prisma.Decimal(input.exchangeRateToIrr).lte(0)
    )
      throw new BadRequestException('نرخ تسعیر معتبر نیست.');
    const rate = new Prisma.Decimal(input.exchangeRateToIrr);
    // Public Procurement reads use its own connection. Never request another
    // connection while holding the Finance transaction/advisory lock.
    const replayExists = () =>
      input.operationId
        ? this.database.client.financeTicketPurchasePaymentRevision.findUnique({
            where: { id: input.operationId },
            select: { id: true },
          })
        : Promise.resolve(null);
    let request: Awaited<
      ReturnType<ProcurementPublicService['forFinance']>
    > | null = null;
    if (!(await replayExists())) {
      try {
        request = await this.procurement.forFinance(requestId, actor.branchIds);
      } catch (error) {
        // A concurrent full settlement may have closed the producer after our
        // first lookup. Its immutable payment can still be replayed below.
        if (!(await replayExists())) throw error;
      }
    }
    return this.database.client.$transaction(async (tx) => {
      if (input.operationId)
        await tx.$queryRaw(
          Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`finance-payment:${input.operationId.toLowerCase()}`}, 0))`,
        );
      await tx.$queryRaw(
        Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${requestId}, 0))`,
      );
      const book = ticketBookWhere();
      if (
        book &&
        !(await tx.financeTicketPurchaseCostRevision.findFirst({
          where: {
            ...book,
            id: input.costRevisionId,
            requestId,
            branchId: { in: actor.branchIds },
          },
          select: { id: true },
        }))
      )
        throw new NotFoundException('خرید بلیت در دفتر فعال یافت نشد.');
      if (input.operationId) {
        const replay = await tx.financeTicketPurchasePaymentRevision.findUnique(
          {
            where: { id: input.operationId },
            include: {
              cost: true,
              brokerTransfer: { select: { receiptId: true } },
            },
          },
        );
        if (replay) {
          if (
            replay.cost.requestId !== requestId ||
            (input.expectedPaymentVersion !== undefined &&
              replay.version !== input.expectedPaymentVersion + 1) ||
            !actor.branchIds.includes(replay.cost.branchId) ||
            replay.costRevisionId !== input.costRevisionId ||
            replay.actorUserId !== actor.userId ||
            replay.accountId !== (input.accountId || null) ||
            (replay.payingSupplierId ?? null) !==
              (input.payingSupplierId || null) ||
            (replay.exchangeOfficeId ?? null) !==
              (input.exchangeOfficeId || null) ||
            (replay.beneficiaryId ?? null) !== (input.beneficiaryId ?? null) ||
            (replay.brokerTransferId ?? null) !==
              (input.brokerTransferId ?? null) ||
            (replay.brokerTransfer?.receiptId ?? null) !==
              (input.brokerReceiptId ?? null) ||
            replay.paymentMethodId !== input.paymentMethodId ||
            !replay.paidAmount.equals(amount) ||
            !replay.exchangeRateToIrr.equals(rate) ||
            replay.transferAt.getTime() !== transferAt.getTime() ||
            replay.paymentReference !== (input.paymentReference?.trim() || null)
          )
            throw new ConflictException(
              'شناسه عملیات قبلاً برای پرداخت دیگری استفاده شده است.',
            );
          await verifyTransferProofReplay(
            tx,
            replay.id,
            replay.beneficiaryId,
            input.transferProofId,
          );
          return {
            id: replay.id,
            costRevisionId: replay.costRevisionId,
            version: replay.version,
            status: replay.status,
            cumulativePaid: replay.cumulativePaid.toString(),
            remainingAmount: replay.remainingAmount.toString(),
          };
        }
      }
      if (!request)
        throw new ConflictException(
          'نتیجه پرداخت تغییر کرده است؛ دوباره تلاش کنید.',
        );
      const cost = await tx.financeTicketPurchaseCostRevision.findFirst({
        where: {
          id: input.costRevisionId,
          requestId,
          branchId: request.branchId,
        },
      });
      if (!cost) throw new NotFoundException('قیمت خرید قطعی یافت نشد.');
      const latest = await tx.financeTicketPurchaseCostRevision.findFirst({
        where: { requestId },
        orderBy: { version: 'desc' },
        select: { id: true },
      });
      if (latest?.id !== cost.id)
        throw new ConflictException('نسخه قیمت خرید تغییر کرده است.');
      const {
        account,
        payingSupplierId,
        payingSupplierName,
        exchangeOfficeId,
        exchangeOfficeName,
      } = await paymentSource(
        tx,
        this.supplierDirectory,
        input,
        cost.currencyCode,
        request.branchId,
        'ACCOUNT_OR_SUPPLIER',
      );
      const method = await tx.masterPaymentMethod.findFirst({
        where: {
          id: input.paymentMethodId,
          isActive: true,
          direction: { in: ['PAYMENT', 'BOTH'] },
        },
      });
      if (!method) throw new BadRequestException('روش پرداخت خروجی فعال نیست.');
      const previous = await tx.financeTicketPurchasePaymentRevision.findFirst({
        where: { costRevisionId: cost.id },
        orderBy: { version: 'desc' },
      });
      if (
        input.expectedPaymentVersion !== undefined &&
        input.expectedPaymentVersion !== (previous?.version ?? 0)
      )
        throw new ConflictException(
          'پرداخت هم‌زمان تغییر کرده است؛ کارتابل را به‌روز کنید.',
        );
      const cumulative = (
        previous?.cumulativePaid ?? new Prisma.Decimal(0)
      ).add(amount);
      const remaining = cost.invoiceAmount.sub(cumulative);
      if (remaining.lt(0))
        throw new BadRequestException('پرداخت بیش از مبلغ فاکتور است.');
      const verified = await verifyBankPayment(
        tx,
        input,
        { costId: cost.id },
        {
          amount: amount.toString(),
          rate: rate.toString(),
          remaining: cost.invoiceAmount
            .sub(previous?.cumulativePaid ?? 0)
            .toString(),
          currency: cost.currencyCode,
          actorId: actor.userId,
          branchId: request.branchId,
          date: transferAt,
          payeeCurrency: account?.currencyCode,
          channel: account ? method.channel : undefined,
          party: { name: request.supplierDisplaySnapshot },
        },
      );
      const rialEquivalent = amount.mul(rate).toDecimalPlaces(4);
      const row = await tx.financeTicketPurchasePaymentRevision.create({
        data: {
          ...verified,
          id: input.operationId ?? randomUUID(),
          costRevisionId: cost.id,
          version: (previous?.version ?? 0) + 1,
          status: remaining.isZero() ? 'PAID' : 'PARTIALLY_PAID',
          accountId: account?.id ?? null,
          payingSupplierId,
          payingSupplierName,
          exchangeOfficeId,
          exchangeOfficeName,
          paymentMethodId: method.id,
          paidAmount: amount,
          cumulativePaid: cumulative,
          remainingAmount: remaining,
          exchangeRateToIrr: rate,
          rialEquivalent,
          transferAt,
          paymentReference: input.paymentReference?.trim() || null,
          reason: '',
          actorUserId: actor.userId,
        },
      });
      if (!previous && (await isNewAccountingSource(tx, cost.createdAt)))
        await ensurePurchasePayable(tx, {
          source: 'TICKET',
          recordId: cost.id,
          requestId,
          kind: 'TICKET_PAYABLE',
          ...(cost.createdAt
            ? { trackingDate: financialDate(cost.createdAt) }
            : {}),
          branchId: request.branchId,
          actorId: actor.userId,
          occurredAt: cost.createdAt,
          amount: cost.invoiceAmount.toString(),
          currency: cost.currencyCode,
          partyId: requestId,
        });
      await recordFinancialEvent(tx, {
        source: 'TICKET',
        recordId: row.id,
        requestId,
        kind: 'TICKET_PAYMENT',
        ...(cost.createdAt
          ? { trackingDate: financialDate(cost.createdAt) }
          : {}),
        branchId: request.branchId,
        actorId: actor.userId,
        occurredAt: transferAt,
        ...purchasePaymentCashMoney(
          account,
          cost.currencyCode,
          amount.toString(),
          row.rialEquivalent?.toString(),
        ),
        settlementAccountId: account?.id ?? null,
        partyId: `${requestId}:${exchangeOfficeId ?? payingSupplierId ?? ''}`,
        reference: row.paymentReference,
      });
      if (remaining.isZero())
        await this.procurement.markFinancePaid(
          tx,
          requestId,
          request.branchId,
          request.requestVersion,
        );
      return {
        id: row.id,
        costRevisionId: cost.id,
        version: row.version,
        status: row.status,
        cumulativePaid: cumulative.toString(),
        remainingAmount: remaining.toString(),
      };
    });
  }

  /** Recorded actual cost, independent of settlement; never a catalog sale quote. */
  async companyCapacityOfferIds(offerIds: readonly string[], branchId: string) {
    const inventory = await this.tickets?.purchaseCapacityInventory([branchId]);
    return (
      inventory
        ?.filter(
          (offer) =>
            offer.supplyType === 'COMPANY' && offerIds.includes(offer.id),
        )
        .map((offer) => offer.id) ?? []
    );
  }

  async recordedCostsForOffers(offerIds: readonly string[], branchId: string) {
    return (await this.recordedCostContext(offerIds, branchId)).costs;
  }

  /** Read supply once for the requested offers, including those still missing an invoice. */
  async recordedCostContext(
    offerIds: readonly string[],
    branchId: string,
    cutoff?: Date,
  ) {
    if (!offerIds.length)
      return { costs: [], companyIds: [], originalCosts: [] };
    const rows =
      await this.database.client.financeTicketPurchaseCostRevision.findMany({
        where: { branchId, offerId: { in: [...new Set(offerIds)] } },
        orderBy: [{ version: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
        select: {
          createdAt: true,
          reason: true,
          id: true,
          offerId: true,
          currencyCode: true,
          adultUnitCost: true,
          childRebate: true,
          childUnitCost: true,
          unitCost: true,
          seatCount: true,
          invoiceAmount: true,
        },
      });
    const inventory = await this.tickets?.purchaseCapacityInventory(
      [branchId],
      undefined,
      offerIds,
    );
    const supply = new Map(
      inventory?.map((offer) => [offer.id, offer.supplyType]),
    );
    const companyIds = [...supply]
      .filter(([, type]) => type === 'COMPANY')
      .map(([id]) => id);
    // Both views use the same inventory and immutable revision history.
    const latest = (asOf?: Date) => {
      const seen = new Set<string>();
      return rows.flatMap((row) => {
        if (asOf && row.createdAt > asOf) return [];
        if (!row.offerId) return [];
        const type = supply.get(row.offerId);
        if (seen.has(row.offerId) || type === 'FLOATING') return [];
        seen.add(row.offerId);
        const poolCost = readPurchasePool(row.reason);
        return [
          {
            ...(poolCost ? { poolCost } : {}),
            id: row.id,
            supplyType: type,
            offerId: row.offerId,
            currencyCode: row.currencyCode,
            adultUnitCost: row.adultUnitCost.toString(),
            childUnitCost: row.childUnitCost.toString(),
            childRebate: row.childRebate?.toString() ?? '0',
            unitCost: row.unitCost?.toString() ?? null,
            seatCount: row.seatCount,
            invoiceAmount: row.invoiceAmount?.toString() ?? null,
          },
        ];
      });
    };
    return {
      costs: latest(),
      companyIds,
      originalCosts: cutoff ? latest(cutoff) : [],
    };
  }

  /** Only a fully paid, offer-linked, immutable cost is visible to package pricing. */
  async paidCostsForOffers(
    offerIds: readonly string[],
    branchId: string,
  ): Promise<readonly FinancePaidTicketCostV1[]> {
    if (!offerIds.length) return [];
    const costs =
      await this.database.client.financeTicketPurchaseCostRevision.findMany({
        where: { offerId: { in: [...offerIds] }, branchId },
        include: {
          payments: {
            where: { status: 'PAID' },
            orderBy: { version: 'desc' },
            take: 1,
          },
        },
        orderBy: { version: 'desc' },
      });
    const seen = new Set<string>();
    return costs.flatMap((cost): FinancePaidTicketCostV1[] => {
      if (
        !cost.offerId ||
        !cost.offerVersion ||
        !cost.payments[0] ||
        seen.has(cost.offerId)
      )
        return [];
      seen.add(cost.offerId);
      return [
        {
          version: 1,
          requestId: cost.requestId,
          offerId: cost.offerId,
          offerVersion: cost.offerVersion,
          costRevisionId: cost.id,
          adultUnitCost: cost.adultUnitCost.toString(),
          childUnitCost: cost.childUnitCost.toString(),
          childRebate: cost.childRebate?.toString() ?? '0',
          seatCount: cost.seatCount,
          unitCost: cost.unitCost?.toString() ?? null,
          invoiceAmount: cost.invoiceAmount.toString(),
          currencyCode: cost.currencyCode,
          paidAt: cost.payments[0].transferAt.toISOString(),
        },
      ];
    });
  }

  async queueStates(requestIds: readonly string[]) {
    const states = new Map<
      string,
      {
        purchaseReview?: PurchaseReviewOutcomeV1;
        purchaseGroup?: { id: string; seatCount: number; totalCost: string };
        createdAt: string | null;
        costVersion: number;
        costRevisionId: string;
        childRebate?: string;
        invoiceAmount: string;
        currencyCode: string;
        seatCount: number | null;
        unitCost: string | null;
        paymentCount: number;
        paidAmount: string;
        remainingAmount: string;
        status: 'READY_FOR_PAYMENT' | 'PAYING';
      }
    >();
    if (!requestIds.length) return states;
    const uniqueIds = [...new Set(requestIds)];
    const rows = await this.database.client.$queryRaw<TicketQueueRow[]>`
      SELECT selected.id AS "requestId", cost.id, cost.version,
             cost."createdAt", cost."invoiceAmount", cost."currencyCode",
             cost."seatCount", cost."unitCost", cost."childRebate", cost.reason,
             review."toStatus" AS "reviewStatus",review.reason AS "reviewReason",review."createdAt" AS "decidedAt",
             payment."cumulativePaid", payment."remainingAmount",
             (SELECT count(*)::int
              FROM "FinanceTicketPurchasePaymentRevision" AS history
              WHERE history."costRevisionId" = cost.id) AS "paymentCount"
      FROM unnest(${uniqueIds}::uuid[]) AS selected(id)
      JOIN LATERAL (
        SELECT id, version, "createdAt", "invoiceAmount", "currencyCode",
               "seatCount", "unitCost", "childRebate", reason
        FROM "FinanceTicketPurchaseCostRevision"
        WHERE "requestId" = selected.id
        ORDER BY version DESC
        LIMIT 1
      ) AS cost ON true
      LEFT JOIN LATERAL (
        SELECT r."toStatus",r.reason,r."createdAt" FROM finance_operational_requests p
        JOIN finance_operational_revisions r ON r."requestId"=p.id
        WHERE p."ticketCostId"=cost.id ORDER BY r.version DESC LIMIT 1
      ) AS review ON true
      LEFT JOIN LATERAL (
        SELECT "cumulativePaid", "remainingAmount"
        FROM "FinanceTicketPurchasePaymentRevision"
        WHERE "costRevisionId" = cost.id
        ORDER BY version DESC
        LIMIT 1
      ) AS payment ON true
    `;
    const book = ticketBookWhere();
    const visibleCosts =
      book &&
      new Set(
        (
          await this.database.client.financeTicketPurchaseCostRevision.findMany(
            {
              where: { ...book, id: { in: rows.map((row) => row.id) } },
              select: { id: true },
            },
          )
        ).map((cost) => cost.id),
      );
    for (const row of rows) {
      if (visibleCosts && !visibleCosts.has(row.id)) continue;
      const purchaseGroup = readPurchasePool(row.reason);
      states.set(row.requestId, {
        ...(row.decidedAt &&
        (row.reviewStatus === 'APPROVED' ||
          row.reviewStatus === 'REJECTED' ||
          row.reviewStatus === 'CORRECTION_REQUIRED')
          ? {
              purchaseReview: {
                status: row.reviewStatus,
                reason: row.reviewReason ?? '',
                decidedAt: row.decidedAt.toISOString(),
              },
            }
          : {}),
        ...(purchaseGroup ? { purchaseGroup } : {}),
        createdAt: row.createdAt.toISOString(),
        costVersion: row.version,
        costRevisionId: row.id,
        childRebate: row.childRebate?.toString() ?? '0',
        invoiceAmount: row.invoiceAmount.toString(),
        currencyCode: row.currencyCode,
        seatCount: row.seatCount,
        unitCost: row.unitCost?.toString() ?? null,
        paymentCount: row.paymentCount,
        paidAmount: row.cumulativePaid?.toString() ?? '0',
        remainingAmount:
          row.remainingAmount?.toString() ?? row.invoiceAmount.toString(),
        status: row.paymentCount ? 'PAYING' : 'READY_FOR_PAYMENT',
      });
    }
    return states;
  }

  private assertPaymentPermission(actor: AuthenticatedActor) {
    if (!actor.permissions.includes('finance.payment.create'))
      throw new ForbiddenException(
        'دسترسی ثبت قیمت خرید و پرداخت مالی وجود ندارد.',
      );
  }
}
