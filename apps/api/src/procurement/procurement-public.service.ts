import { financeIssuerIds } from '../finance/fiscal-context/finance-fiscal-storage';
import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as Joi from 'joi';
import type {
  AuthenticatedActor,
  PartnerPurchaseSourceV1,
  ProcurementFinanceSourceV1,
  ProcurementFinanceCorrectionResultV1,
  ProcurementFinanceCorrectionSourceV1,
  ProcurementFinanceResultV1,
  ProcurementSupplierInboundEventV1,
  TicketCatalogPurchaseCreateV1,
  TicketCatalogPurchaseV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';

import { collectCursorPages } from '../database/collect-cursor-pages';
import { DatabaseService } from '../database/database.service';

const purchaseSchema = Joi.object({
  version: Joi.number().valid(1).required(),
  catalogProductReference: Joi.string().trim().max(160).required(),
  title: Joi.string().trim().max(160).required(),
  serviceDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .allow(null)
    .optional(),
  supplierDisplaySnapshot: Joi.string().trim().max(160).allow(null),
  amount: Joi.string()
    .pattern(/^(0*[1-9]\d*)(\.\d{1,6})?$/)
    .allow(null)
    .optional(),
  currencyCode: Joi.string()
    .pattern(/^[A-Z]{3}$/)
    .allow(null)
    .optional(),
  seatCount: Joi.number().integer().min(1).max(100000).allow(null).optional(),
});

const financeSourcePageSize = 500;

@Injectable()
export class ProcurementPublicService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  async registerTicketPurchase(
    input: TicketCatalogPurchaseCreateV1,
    actor: AuthenticatedActor,
    branchId?: string,
    key?: string,
  ): Promise<TicketCatalogPurchaseV1> {
    if (!actor.permissions.includes('ticket_catalog.manage'))
      throw new ForbiddenException('مجوز مدیریت بلیط وجود ندارد.');
    if (!branchId || !actor.branchIds.includes(branchId))
      throw new ForbiddenException('شعبه مجاز لازم است.');
    if (!key?.trim() || key.length > 160)
      throw new BadRequestException('کلید درخواست معتبر لازم است.');
    const validation = purchaseSchema.validate(input, { convert: false });
    if (validation.error)
      throw new BadRequestException('اطلاعات قیمت خرید بلیط معتبر نیست.');
    const value = validation.value as TicketCatalogPurchaseCreateV1;
    if (Boolean(value.amount) !== Boolean(value.currencyCode))
      throw new BadRequestException('مبلغ برآوردی و ارز باید با هم ثبت شوند.');
    const serviceDate = value.serviceDate
      ? new Date(value.serviceDate + 'T00:00:00.000Z')
      : null;
    if (
      serviceDate &&
      (Number.isNaN(serviceDate.getTime()) ||
        serviceDate.toISOString().slice(0, 10) !== value.serviceDate)
    )
      throw new BadRequestException('تاریخ اولین بلیط معتبر نیست.');
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ branchId, ...value }))
      .digest('hex');
    const row = await this.database.client.$transaction(async (transaction) => {
      const existing =
        await transaction.procurementTicketPurchaseRequest.findUnique({
          where: {
            branchId_catalogProductReference: {
              branchId,
              catalogProductReference: value.catalogProductReference,
            },
          },
        });
      if (existing?.fingerprint === fingerprint) return existing;
      if (existing?.offerId)
        throw new ConflictException(
          'درخواست بلیت تور از تعریف پرواز مدیریت می‌شود.',
        );
      if (existing && existing.status !== 'PENDING')
        throw new ConflictException(
          'قیمت خرید پس از رسیدگی مالی قابل ویرایش نیست.',
        );
      if (existing)
        return transaction.procurementTicketPurchaseRequest.update({
          where: { id: existing.id },
          data: {
            version: { increment: 1 },
            title: value.title,
            serviceDate,
            supplierDisplaySnapshot: value.supplierDisplaySnapshot,
            amount: value.amount
              ? new Prisma.Decimal(value.amount)
              : existing.amount,
            currencyCode: value.currencyCode ?? existing.currencyCode,
            seatCount: value.seatCount ?? existing.seatCount,
            createKey: key,
            fingerprint,
          },
        });
      return transaction.procurementTicketPurchaseRequest.create({
        data: {
          branchId,
          catalogProductReference: value.catalogProductReference,
          title: value.title,
          serviceDate,
          supplierDisplaySnapshot: value.supplierDisplaySnapshot,
          amount: value.amount ? new Prisma.Decimal(value.amount) : null,
          currencyCode: value.currencyCode ?? null,
          seatCount: value.seatCount ?? null,
          createdByUserId: actor.userId,
          createKey: key,
          fingerprint,
        },
      });
    });
    return this.toTicketPurchase(row);
  }

  /** Public Ticket boundary: only a real persisted offer may create this pending envelope. */
  async ensureOfferPurchaseRequest(input: {
    id: string;
    version: number;
    branchId: string;
    departureAt: Date;
    carrierName: string;
    serviceNumber: string;
    totalCapacity: number;
    createdByUserId: string;
  }): Promise<TicketCatalogPurchaseV1> {
    const serviceDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(input.departureAt);
    const reference = 'offer:' + input.id;
    const row =
      await this.database.client.procurementTicketPurchaseRequest.upsert({
        where: { offerId: input.id },
        update: {},
        create: {
          branchId: input.branchId,
          catalogProductReference: reference,
          title: (input.carrierName + ' ' + input.serviceNumber).slice(0, 160),
          serviceDate: new Date(serviceDate + 'T00:00:00.000Z'),
          supplierDisplaySnapshot: input.carrierName,
          amount: null,
          currencyCode: null,
          seatCount: input.totalCapacity > 0 ? input.totalCapacity : null,
          offerId: input.id,
          offerVersion: input.version,
          createdByUserId: input.createdByUserId,
          createKey: reference,
          fingerprint: createHash('sha256').update(reference).digest('hex'),
        },
      });
    // The request is keyed by the stable offer ID. Its version records the
    // original purchase snapshot, even after the offer is revised or reused.
    if (row.branchId !== input.branchId || row.offerVersion === null)
      throw new ConflictException('مرجع درخواست خرید پرواز تغییر کرده است.');
    return this.toTicketPurchase(row);
  }

  async forFinance(
    requestId: string,
    branchIds: readonly string[],
    transaction?: Prisma.TransactionClient,
  ) {
    if (transaction)
      await transaction.$queryRaw(
        Prisma.sql`SELECT id FROM "ProcurementTicketPurchaseRequest" WHERE id = ${requestId}::uuid FOR SHARE`,
      );
    const row = await (
      transaction ?? this.database.client
    ).procurementTicketPurchaseRequest.findFirst({
      where: {
        id: requestId,
        branchId: { in: [...branchIds] },
        status: 'PENDING',
      },
    });
    if (!row)
      throw new NotFoundException('درخواست خرید بلیت در شعب مجاز یافت نشد.');
    return this.toTicketPurchase(row);
  }

  /** Finance passes its transaction; only this producer mutates its envelope. */
  async markFinancePaid(
    transaction: Prisma.TransactionClient,
    requestId: string,
    branchId: string,
    expectedVersion: number,
  ) {
    const changed =
      await transaction.procurementTicketPurchaseRequest.updateMany({
        where: {
          id: requestId,
          branchId,
          version: expectedVersion,
          status: 'PENDING',
        },
        data: { status: 'PAID', version: { increment: 1 } },
      });
    if (changed.count !== 1)
      throw new ConflictException('نسخه درخواست خرید بلیت تغییر کرده است.');
  }

  /** Branch-scoped public travel-purchase inbox; general requests/orders are separate. */
  async listTicketPurchaseInbox(actor: AuthenticatedActor) {
    const broad = actor.permissions.some((p) =>
      [
        'procurement.read.all',
        'procurement.read.unit',
        'procurement.quote.manage',
      ].includes(p),
    );
    if (!broad && !actor.permissions.includes('procurement.read.own'))
      throw new ForbiddenException('مجوز مشاهده کارتابل خرید وجود ندارد.');
    const rows =
      await this.database.client.procurementTicketPurchaseRequest.findMany({
        where: {
          branchId: { in: [...actor.branchIds] },
          status: { in: ['PENDING', 'PAID'] },
          ...(broad ? {} : { createdByUserId: actor.userId }),
        },
        orderBy: [{ serviceDate: 'asc' }, { createdAt: 'asc' }],
      });
    return rows.map((row) => this.toTicketPurchase(row));
  }

  async listFinanceTicketPurchases(
    branchIds: readonly string[],
  ): Promise<readonly TicketCatalogPurchaseV1[]> {
    const rows =
      await this.database.client.procurementTicketPurchaseRequest.findMany({
        where: { branchId: { in: [...branchIds] }, status: 'PENDING' },
        orderBy: [{ serviceDate: 'asc' }, { createdAt: 'asc' }],
      });
    return rows.map((row) => this.toTicketPurchase(row));
  }

  /** Finance reads the immutable, already-matched invoice source via this boundary. */
  async partnerFinanceSources(branchId: string, supplierId: string) {
    const rows = await this.database.client.procurementFinanceHandoff.findMany({
      where: { procurementFinanceHandoffRequestid: { branchId } },
      select: { payload: true, createdAt: true, status: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 10001,
    });
    if (rows.length > 10000)
      throw new ConflictException('گزارش مالی از سقف خواندن امن بیشتر است.');
    const latest = new Map<
      string,
      { value: ProcurementFinanceSourceV1; at: Date; status: string }
    >();
    const mine = new Map<
      string,
      {
        value: ProcurementFinanceSourceV1;
        at: Date;
        status: string;
        versions: number[];
      }
    >();
    for (const row of rows) {
      const value = row.payload as unknown as ProcurementFinanceSourceV1;
      if (value.branchId !== branchId) continue;
      const before = latest.get(value.sourceId);
      if (!before || before.value.sourceVersion < value.sourceVersion)
        latest.set(value.sourceId, {
          value,
          at: row.createdAt,
          status: row.status,
        });
      if (value.supplier.id === supplierId) {
        const previous = mine.get(value.sourceId);
        const versions = [
          ...new Set([...(previous?.versions ?? []), value.sourceVersion]),
        ];
        if (!previous || previous.value.sourceVersion <= value.sourceVersion)
          mine.set(value.sourceId, {
            value,
            at: row.createdAt,
            status: row.status,
            versions,
          });
        else previous.versions = versions;
      }
    }
    return [...mine.values()].map(
      ({ value, at, status, versions }) =>
        ({
          id: value.sourceId,
          source: 'PROCUREMENT',
          sourceVersion: value.sourceVersion,
          title: 'فاکتور خرید',
          reference: value.orderId,
          amount: value.amount,
          currencyCode: value.currencyCode,
          createdAt: at.toISOString(),
          dueAt: value.dueAt,
          current:
            status !== 'CANCELLED' &&
            latest.get(value.sourceId)?.value.sourceVersion ===
              value.sourceVersion,
          ownedVersions: versions,
        }) satisfies PartnerPurchaseSourceV1,
    );
  }

  /** Finance reads the immutable, already-matched invoice source via this boundary. */
  async listFinanceInvoiceSources(
    branchIds: readonly string[],
  ): Promise<
    readonly (ProcurementFinanceSourceV1 & { handoffCreatedAt: string })[]
  > {
    if (!branchIds.length) return [];
    const issuers = financeIssuerIds();
    const rows = await this.database.client.$queryRaw<
      { payload: Prisma.JsonValue; createdAt: Date }[]
    >`
      WITH scoped AS (
        SELECT handoff.id, handoff."invoiceId", handoff."invoiceVersion",
               first_value(handoff."invoiceVersion") OVER oldest AS first_version,
               first_value(handoff."createdAt") OVER oldest AS first_created,
               first_value(handoff.id) OVER oldest AS first_id
        FROM procurement_finance_handoff AS handoff
        JOIN procurement_request AS request ON request.id = handoff."requestId"
        JOIN procurement_invoice AS invoice ON invoice.id=handoff."invoiceId"
        WHERE request."branchId" = ANY(${[...branchIds]}::uuid[])
          ${issuers ? Prisma.sql`AND invoice."issuerLegalEntityId"=ANY(${issuers}::uuid[])` : Prisma.empty}
          AND handoff.status IN ('NOT_CONNECTED', 'PENDING', 'ACCEPTED', 'PARTIALLY_PAID')
        WINDOW oldest AS (
          PARTITION BY handoff."invoiceId"
          ORDER BY handoff."invoiceVersion", handoff."createdAt", handoff.id
        )
      ), latest AS (
        SELECT DISTINCT ON ("invoiceId") id, first_version, first_created, first_id
        FROM scoped
        ORDER BY "invoiceId", "invoiceVersion" DESC
      )
      SELECT handoff.payload, handoff."createdAt"
      FROM latest
      JOIN procurement_finance_handoff AS handoff ON handoff.id = latest.id
      ORDER BY latest.first_version, latest.first_created, latest.first_id
    `;
    return rows.map((row) => ({
      ...(row.payload as unknown as ProcurementFinanceSourceV1),
      handoffCreatedAt: row.createdAt.toISOString(),
    }));
  }

  async financeInvoiceSource(sourceId: string, branchIds: readonly string[]) {
    const issuers = financeIssuerIds();
    const row = await this.database.client.procurementFinanceHandoff.findFirst({
      where: {
        invoiceId: sourceId,
        ...(issuers
          ? {
              procurementFinanceHandoffInvoiceidRequestid: {
                issuerLegalEntityId: { in: issuers },
              },
            }
          : {}),
        procurementFinanceHandoffRequestid: {
          branchId: { in: [...branchIds] },
        },
      },
      orderBy: [{ invoiceVersion: 'desc' }, { createdAt: 'desc' }],
      select: { payload: true, createdAt: true, status: true, version: true },
    });
    return row
      ? {
          ...(row.payload as unknown as ProcurementFinanceSourceV1),
          handoffCreatedAt: row.createdAt.toISOString(),
          handoffStatus: row.status,
          handoffVersion: row.version,
        }
      : null;
  }

  /** A return has no issuer of its own. Its order must have an unambiguous invoicing company. */
  private async scopedReturnOrders(
    tx: Prisma.TransactionClient,
    branchIds: readonly string[],
    orderId?: string,
  ) {
    const issuers = financeIssuerIds();
    if (!issuers) return null;
    const invoices = await tx.procurementInvoice.findMany({
      where: {
        issuerLegalEntityId: { in: issuers },
        procurementInvoiceRequestid: { branchId: { in: [...branchIds] } },
        ...(orderId ? { orderId } : {}),
        procurementInvoiceOrderidRequestid: {
          procurementInvoiceOrderidRequestidRows: {
            none: { issuerLegalEntityId: { notIn: issuers } },
          },
        },
      },
      distinct: ['orderId'],
      select: { orderId: true },
    });
    return new Set(invoices.map((row) => row.orderId));
  }

  /** Finance reads accepted-return corrections without accessing Procurement tables. */
  async listFinanceCorrections(
    branchIds: readonly string[],
  ): Promise<readonly ProcurementFinanceCorrectionSourceV1[]> {
    if (!branchIds.length) return [];
    return this.database.client.$transaction(
      async (tx) => {
        const orders = await this.scopedReturnOrders(tx, branchIds);
        const rows = await collectCursorPages(
          financeSourcePageSize,
          (page) =>
            tx.procurementOutbox.findMany({
              where: {
                eventType: 'procurement.finance-correction.v1',
                status: { in: ['PENDING', 'RETRY'] },
                procurementOutboxRequestid: {
                  branchId: { in: [...branchIds] },
                },
              },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
              select: { id: true, payload: true },
              ...page,
            }),
          (row) =>
            row.payload as unknown as ProcurementFinanceCorrectionSourceV1,
        );
        return orders ? rows.filter((row) => orders.has(row.orderId)) : rows;
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  /** Finance returns its decision through the public contract; Procurement remains owner. */
  async applyFinanceCorrectionResult(
    result: ProcurementFinanceCorrectionResultV1,
    branchIds: readonly string[],
  ) {
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${result.eventId},0))`;
      const event = await tx.procurementOutbox.findFirst({
        where: {
          eventId: result.eventId,
          eventType: 'procurement.finance-correction.v1',
          procurementOutboxRequestid: { branchId: { in: [...branchIds] } },
        },
      });
      if (!event) return 'not-found' as const;
      const source =
        event.payload as unknown as ProcurementFinanceCorrectionSourceV1 & {
          financeResult?: ProcurementFinanceCorrectionResultV1;
        };
      const orders = await this.scopedReturnOrders(
        tx,
        branchIds,
        source.orderId,
      );
      if (orders && !orders.has(source.orderId)) return 'not-found' as const;
      if (!['PENDING', 'RETRY'].includes(event.status)) {
        const prior = source.financeResult;
        return prior &&
          prior.status === result.status &&
          prior.reason === result.reason &&
          prior.actorUserId === result.actorUserId &&
          prior.sourceVersion === result.sourceVersion
          ? ('applied' as const)
          : ('conflict' as const);
      }
      if (source.sourceVersion !== result.sourceVersion)
        return 'conflict' as const;
      const returned = await tx.procurementReturn.findUnique({
        where: { id: source.returnId },
      });
      if (!returned) return 'not-found' as const;
      await tx.procurementReturn.update({
        where: { id: returned.id },
        data: {
          data: {
            ...(returned.data as Prisma.JsonObject),
            financeCorrectionStatus: result.status,
            financeCorrection: result,
          },
        },
      });
      await tx.procurementOutbox.update({
        where: { id: event.id },
        data: {
          status: 'DELIVERED',
          deliveredAt: new Date(result.occurredAt),
          payload: {
            ...(event.payload as Prisma.JsonObject),
            financeResult: result,
          },
        },
      });
      return 'applied' as const;
    });
  }

  async applyFinanceResult(
    result: ProcurementFinanceResultV1,
    transaction?: Prisma.TransactionClient,
  ) {
    const work = async (tx: Prisma.TransactionClient) => {
      const handoff = await tx.procurementFinanceHandoff.findFirst({
        where: {
          invoiceId: result.sourceId,
          invoiceVersion: result.sourceVersion,
        },
      });
      if (!handoff) return 'not-found' as const;
      const allowed: Record<string, readonly string[]> = {
        PENDING: ['APPROVED', 'CORRECTION_REQUIRED'],
        NOT_CONNECTED: ['APPROVED', 'CORRECTION_REQUIRED'],
        ACCEPTED: ['PARTIALLY_PAID', 'PAID'],
        PARTIALLY_PAID: ['PARTIALLY_PAID', 'PAID'],
      };
      if (!(allowed[handoff.status] ?? []).includes(result.status))
        return 'conflict' as const;
      await tx.procurementFinanceHandoff.update({
        where: { id: handoff.id },
        data: {
          status: result.status === 'APPROVED' ? 'ACCEPTED' : result.status,
          version: { increment: 1 },
          acceptedSourceId: result.financeReference,
          lastErrorCode:
            result.status === 'CORRECTION_REQUIRED'
              ? 'FINANCE_CORRECTION_REQUIRED'
              : null,
        },
      });
      await tx.procurementInvoice.update({
        where: { id: handoff.invoiceId },
        data: {
          status:
            result.status === 'APPROVED' || result.status === 'PARTIALLY_PAID'
              ? 'ACCEPTED'
              : result.status,
          data: {
            ...((
              await tx.procurementInvoice.findUniqueOrThrow({
                where: { id: handoff.invoiceId },
                select: { data: true },
              })
            ).data as Prisma.JsonObject),
            finance: result,
          },
        },
      });
      await tx.procurementOutbox.updateMany({
        where: {
          handoffId: handoff.id,
          status: { in: ['PENDING', 'PROCESSING'] },
        },
        data: { status: 'DELIVERED', deliveredAt: new Date() },
      });
      return 'applied' as const;
    };
    return transaction
      ? work(transaction)
      : this.database.client.$transaction((tx) => work(tx));
  }

  /** Owner-scoped outbox projections for Tasks and Integrations adapters. */
  async listPendingConnectionEvents(
    branchIds: readonly string[],
    contract:
      'procurement.workflow-event.v1' | 'procurement.supplier-order-intent.v1',
  ) {
    if (!branchIds.length) return [];
    const rows = await this.database.client.procurementOutbox.findMany({
      where: {
        eventType: contract,
        status: { in: ['PENDING', 'RETRY'] },
        availableAt: { lte: new Date() },
        procurementOutboxRequestid: { branchId: { in: [...branchIds] } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 500,
      select: { eventId: true, payload: true, createdAt: true },
    });
    return rows.map((row) => ({
      eventId: row.eventId,
      payload: row.payload,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async claimConnectionEvents(
    branchIds: readonly string[],
    contract: 'procurement.supplier-order-intent.v1',
    limit = 25,
  ) {
    if (!branchIds.length) return [];
    return this.database.client.$transaction(async (tx) => {
      const candidates = await tx.procurementOutbox.findMany({
        where: {
          eventType: contract,
          status: { in: ['PENDING', 'RETRY'] },
          availableAt: { lte: new Date() },
          procurementOutboxRequestid: { branchId: { in: [...branchIds] } },
        },
        orderBy: [{ availableAt: 'asc' }, { createdAt: 'asc' }],
        take: Math.max(1, Math.min(limit, 100)),
      });
      const claimed = [];
      for (const event of candidates) {
        const update = await tx.procurementOutbox.updateMany({
          where: {
            id: event.id,
            status: { in: ['PENDING', 'RETRY'] },
            availableAt: { lte: new Date() },
          },
          data: { status: 'PROCESSING', attempts: { increment: 1 } },
        });
        if (update.count === 1)
          claimed.push({
            eventId: event.eventId,
            payload: event.payload,
            attempts: event.attempts + 1,
          });
      }
      return claimed;
    });
  }

  async settleConnectionEvent(
    eventId: string,
    result: { delivered: boolean; errorCode?: string },
  ) {
    const event = await this.database.client.procurementOutbox.findUnique({
      where: { eventId },
    });
    if (!event || event.eventType !== 'procurement.supplier-order-intent.v1')
      return 'not-found' as const;
    if (event.status !== 'PROCESSING') return 'conflict' as const;
    const terminal = !result.delivered && event.attempts >= 8;
    await this.database.client.procurementOutbox.update({
      where: { id: event.id },
      data: result.delivered
        ? { status: 'DELIVERED', deliveredAt: new Date() }
        : {
            status: terminal ? 'FAILED' : 'RETRY',
            availableAt: new Date(
              Date.now() + Math.min(60, 2 ** event.attempts) * 60_000,
            ),
            payload: {
              ...(event.payload as Prisma.JsonObject),
              lastErrorCode: result.errorCode ?? 'SUPPLIER_DELIVERY_FAILED',
            },
          },
    });
    return result.delivered ? ('delivered' as const) : ('retry' as const);
  }

  async applySupplierInboundEvent(event: ProcurementSupplierInboundEventV1) {
    const order = await this.database.client.procurementOrder.findUnique({
      where: { id: event.orderReference },
    });
    if (!order) return 'not-found' as const;
    const data = order.data as Prisma.JsonObject;
    const status =
      event.eventType === 'ORDER_REJECTED' ? 'SUPPLIER_REJECTED' : order.status;
    await this.database.client.procurementOrder.update({
      where: { id: order.id },
      data: {
        status,
        data: {
          ...data,
          supplierConnection: {
            eventType: event.eventType,
            externalMessageId: event.externalMessageId,
            occurredAt: event.occurredAt,
            payload: event.payload,
          },
        } as Prisma.InputJsonValue,
      },
    });
    return 'applied' as const;
  }

  private toTicketPurchase(row: {
    id: string;
    version: number;
    branchId: string;
    catalogProductReference: string;
    title: string;
    serviceDate: Date | null;
    supplierDisplaySnapshot: string | null;
    amount: Prisma.Decimal | null;
    currencyCode: string | null;
    seatCount: number | null;
    offerId: string | null;
    offerVersion: number | null;
    status: string;
    createdByUserId: string;
    createdAt: Date;
    updatedAt: Date;
  }): TicketCatalogPurchaseV1 {
    return {
      version: 1,
      id: row.id,
      branchId: row.branchId,
      catalogProductReference: row.catalogProductReference,
      title: row.title,
      serviceDate: row.serviceDate?.toISOString().slice(0, 10) ?? null,
      supplierDisplaySnapshot: row.supplierDisplaySnapshot,
      amount: row.amount?.toString() ?? null,
      currencyCode: row.currencyCode,
      seatCount: row.seatCount,
      offerId: row.offerId,
      offerVersion: row.offerVersion,
      requestVersion: row.version,
      status: row.status as TicketCatalogPurchaseV1['status'],
      createdByUserId: row.createdByUserId,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
