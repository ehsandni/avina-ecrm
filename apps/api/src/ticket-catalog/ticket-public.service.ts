import {
  checkoutQuoteFingerprint,
  checkoutHoldIsLive,
} from './checkout-hold-policy';
import { liveCapacityHolds } from './live-capacity-holds';
import { ageFareFields, ageFareTotal } from './ticket-age-fares';
import { websiteTargetOffer } from './website-target-offer';
import { createHash, randomUUID } from 'node:crypto';
import { restoreContractCapacity } from './restore-contract-capacity';
import { canSelectForWorkflow } from '../common/workflow-selection.policy';
import { assertUniqueTicketIdentity } from './ticket-offer-identity';
import {
  lockTicketRevisions,
  syncLinkedTourDates,
  type TicketRevisions,
} from './linked-tour-revision';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import * as Joi from 'joi';
import { priceTierCreate, validatePriceTiers } from './ticket-sale-tiers';
import {
  eligibleTicketReturn,
  ticketOfferMatchesRoute,
  moneyUnits,
  ticketReturnBounds,
  validReturnWindow,
} from '@nora/contracts';
import { saleTargetKey } from '@nora/contracts';
import { Prisma } from '@nora/database';
import type {
  AuthenticatedActor,
  SalesTicketSelectionInput,
  TicketOfferCreateV1,
  TicketOfferSearchV1,
  TicketOfferV1,
  TicketSaleCommissionUpdateV1,
  TicketRoundTripSalePriceUpdateV1,
  TicketSalePriceTargetCreateV1,
  TicketSalePriceTargetV1,
  TicketStandaloneSalePriceUpdateV1,
} from '@nora/contracts';
import { DatabaseService } from '../database/database.service';
import { ProcurementPublicService } from '../procurement/procurement-public.service';
import { MasterDataService } from '../master-data/master-data.service';
import {
  confirmDeletionSites,
  publishedSites,
} from '../site-commerce/site-deletion';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';

import {
  applySaleCommissions,
  commissionAmount,
  scopeKey,
  saveTicketSaleCommission,
  type CommissionRow,
} from './ticket-sale-commissions';

const uuid = Joi.string().guid();
const loadGroupAuditPrefix = 'ticket.offer.load-group:';
export function ticketLoadGroupId(
  createKey: string | null | undefined,
  auditAction?: string | null,
) {
  const match =
    /^ticket-catalog:ticket-load:([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}):\d+(?::return-date:\d{4}-\d{2}-\d{2})?$/i.exec(
      createKey ?? '',
    );
  if (match?.[1]) return match[1];
  const auditGroup = auditAction?.startsWith(loadGroupAuditPrefix)
    ? auditAction.slice(loadGroupAuditPrefix.length)
    : undefined;
  return auditGroup && !uuid.validate(auditGroup).error
    ? auditGroup
    : undefined;
}
function selectedRoutesReverse(
  selections: readonly SalesTicketSelectionInput[],
) {
  const outbound = selections.find((s) => s.direction === 'OUTBOUND'),
    returning = selections.find((s) => s.direction === 'RETURN');
  return (
    !outbound ||
    !returning ||
    (outbound.originId === returning.destinationId &&
      outbound.destinationId === returning.originId)
  );
}
export function scheduledReturnDate(createKey: string | null | undefined) {
  const day = /:return-date:(\d{4}-\d{2}-\d{2})$/.exec(createKey ?? '')?.[1];
  if (!day) return undefined;
  const value = new Date(day + 'T00:00:00Z');
  return Number.isFinite(value.getTime()) &&
    value.toISOString().slice(0, 10) === day
    ? day
    : undefined;
}
const capacityHoldSchema = Joi.object({
  quantity: Joi.number().integer().min(1).max(100000).required(),
  expiresAt: Joi.string().isoDate().required(),
  requesterName: Joi.string().trim().max(160).optional(),
});
type CapacityHoldInput = {
  quantity: number;
  expiresAt: string;
  requesterName?: string;
};
function offerFields(
  value: TicketOfferCreateV1,
): Omit<TicketOfferCreateV1, 'saleRoutes'> {
  const fields = { ...value };
  delete fields.saleRoutes;
  return fields;
}
const routeSelect = { originId: true, destinationId: true } as const;
const createSchema = Joi.object({
  flightClassId: uuid.optional(),
  aircraftTypeId: uuid.allow(null).optional(),
  saleRoutes: Joi.array()
    .items(
      Joi.object({
        originId: uuid.required(),
        destinationId: uuid.invalid(Joi.ref('originId')).required(),
      }),
    )
    .max(20)
    .unique(
      (a, b) =>
        a.originId === b.originId && a.destinationId === b.destinationId,
    )
    .optional(),
  originAirportId: uuid.allow(null).optional(),
  destinationAirportId: uuid.allow(null).optional(),
  supplyType: Joi.string()
    .valid('COMPANY', 'FLOATING', 'API')
    .allow(null)
    .optional(),
  economyBaggageKg: Joi.string()
    .pattern(/^\d{1,4}(\.\d{1,2})?$/)
    .allow(null)
    .optional(),
  businessBaggageKg: Joi.string()
    .pattern(/^\d{1,4}(\.\d{1,2})?$/)
    .allow(null)
    .optional(),
  returnMinDays: Joi.number().integer().min(0).max(365).allow(null).optional(),
  returnMaxDays: Joi.number().integer().min(0).max(365).allow(null).optional(),
  manifestTemplateId: uuid.allow(null).optional(),
  originId: uuid.required(),
  destinationId: uuid.invalid(Joi.ref('originId')).required(),
  departureAt: Joi.string().isoDate().required(),
  arrivalAt: Joi.string().isoDate().required(),
  carrierName: Joi.string().trim().max(160).required(),
  serviceNumber: Joi.string().trim().max(80).required(),
  cabinClassCode: Joi.string().valid('ECONOMY', 'BUSINESS', 'FIRST').required(),
  totalCapacity: Joi.number().integer().min(0).max(100000).required(),
});
const salePriceTargetSchema = Joi.object({
  version: Joi.number().valid(1).required(),
  branchId: uuid.required(),
  name: Joi.string().trim().min(2).max(160).required(),
  code: Joi.string()
    .trim()
    .pattern(/^[A-Za-z0-9][A-Za-z0-9_-]{1,79}$/)
    .allow(null, '')
    .optional(),
});

export function validateTicketOffer(input: unknown): TicketOfferCreateV1 {
  const result = createSchema.validate(input, { convert: false });
  if (result.error) throw new BadRequestException('اطلاعات بلیت معتبر نیست.');
  const value = result.value as TicketOfferCreateV1;
  for (const weight of [value.economyBaggageKg, value.businessBaggageKg])
    if (weight != null && Number(weight) > 9999)
      throw new BadRequestException(
        'بار مجاز باید بین صفر و ۹۹۹۹ کیلوگرم باشد.',
      );
  if (!validReturnWindow(value.returnMinDays, value.returnMaxDays))
    throw new BadRequestException(
      'حداقل روز برگشت نباید از حداکثر بیشتر باشد.',
    );
  if (new Date(value.arrivalAt) <= new Date(value.departureAt))
    throw new BadRequestException('زمان رسیدن باید پس از حرکت باشد.');
  if (
    value.saleRoutes?.some(
      (r) =>
        r.originId === value.originId &&
        r.destinationId === value.destinationId,
    )
  )
    throw new BadRequestException('اطلاعات بلیت معتبر نیست.');
  return value;
}

@Injectable()
export class TicketPublicService {
  /** Server-side commerce boundary. Never returns purchase costs or other branches. */
  async websiteNextCapacityChange(branchIds: readonly string[]) {
    const row = await this.database.client.ticketOfferCapacityHold.aggregate({
      where: {
        branchId: { in: [...branchIds] },
        status: 'ACTIVE',
        paymentPendingAt: null,
        expiresAt: { gt: new Date() },
      },
      _min: { expiresAt: true },
    });
    return row._min.expiresAt;
  }

  async websiteOffer(
    id: string,
    branchIds: readonly string[],
    salePriceTargetId?: string,
    client: Prisma.TransactionClient = this.database.client,
    publishingActorId?: string,
    protectedReturnIds?: ReadonlySet<string>,
    internalAgencyQuote = false,
  ) {
    if (
      salePriceTargetId &&
      !(await client.ticketSalePriceTarget.findFirst({
        where: {
          id: salePriceTargetId,
          branchId: { in: [...branchIds] },
          isActive: true,
        },
        select: { id: true },
      }))
    )
      throw new BadRequestException('بلیت فعال سایت یافت نشد.');
    const row = await client.ticketPublishedOffer.findFirst({
      where: {
        id,
        branchId: { in: [...branchIds] },
        status: 'ACTIVE',
        departureAt: { gt: new Date() },
      },
      include: {
        saleRoutes: { select: routeSelect },
        capacityAllocations: {
          where: { status: 'ACTIVE' },
          select: { quantity: true },
        },
        capacityHolds: {
          where: liveCapacityHolds(),
          select: { quantity: true },
        },
        standaloneSalePrices: {
          where: { salePriceTargetId: null },
          include: {
            salePriceTarget: true,
            tiers: { orderBy: { tierIndex: 'asc' } },
          },
          orderBy: { revision: 'desc' },
          take: 1,
        },
        outboundRoundTripSalePrices: {
          include: { tiers: { orderBy: { tierIndex: 'asc' } } },
          orderBy: { revision: 'desc' },
        },
        saleCommissions: {
          include: { target: true },
          orderBy: { revision: 'desc' },
        },
      },
    });
    if (!row)
      throw new BadRequestException(
        'پرواز غیرفعال است، زمان پرواز گذشته یا پرواز در این شعبه موجود نیست.',
      );
    // Only the explicit publication transaction holds the offer lock. Catalog reads never set rates.
    if (publishingActorId && salePriceTargetId) {
      const base = this.offerView(row);
      const routes = [
        ...(base.baseStandaloneSalePrice ? [null] : []),
        ...(base.baseRoundTripSalePrices ?? []).map(
          (price) => price.returnOfferId,
        ),
      ];
      for (const returnOfferId of routes) {
        if (returnOfferId && protectedReturnIds?.has(returnOfferId)) continue;
        if (
          row.saleCommissions.some(
            (rate) =>
              rate.salePriceTargetId === salePriceTargetId &&
              rate.returnOfferId === returnOfferId,
          )
        )
          continue;
        const scope = scopeKey(id, returnOfferId, salePriceTargetId);
        const saved = await client.ticketSaleCommissionRevision.create({
          data: {
            offerId: id,
            returnOfferId,
            salePriceTargetId,
            actorUserId: publishingActorId,
            percent: new Prisma.Decimal(0),
            revision: 1,
            scopeKey: scope,
            commandKey: 'publication:' + randomUUID(),
            fingerprint: createHash('sha256')
              .update('publication:zero:' + scope)
              .digest('hex'),
          },
          include: { target: true },
        });
        row.saleCommissions.push(saved);
      }
    }
    const offer = salePriceTargetId
      ? websiteTargetOffer(this.offerView(row), salePriceTargetId)
      : this.offerView(row);
    if (
      salePriceTargetId &&
      !offer.standaloneSalePrice &&
      !offer.roundTripSalePrices?.length
    ) {
      const incoming = await client.ticketSaleCommissionRevision.findMany({
        where: {
          returnOfferId: id,
          salePriceTargetId,
          offer: {
            branchId: { in: [...branchIds] },
            status: 'ACTIVE',
            departureAt: { gt: new Date() },
          },
        },
        orderBy: { revision: 'desc' },
      });
      const latest = new Map<string, (typeof incoming)[number]>();
      for (const rate of incoming)
        if (!latest.has(rate.offerId)) latest.set(rate.offerId, rate);
      if (![...latest.values()].some((rate) => rate.percent.lt(100))) {
        const base = this.offerView(row);
        if (
          !base.baseStandaloneSalePrice &&
          !base.baseRoundTripSalePrices?.length
        )
          throw new BadRequestException(
            'برای این پرواز قیمت فروش بزرگسال ثبت نشده است.',
          );
        throw new BadRequestException(
          'نرخ این پرواز برای سایت مقصد قابل فروش نیست. درصد کمیسیون و نرخ فروش را بررسی کنید.',
        );
      }
    }
    delete offer.targetedStandaloneSalePrices;
    if (!internalAgencyQuote) {
      delete offer.baseStandaloneSalePrice;
      delete offer.baseRoundTripSalePrices;
    }
    delete offer.saleCommissions;
    offer.roundTripSalePrices = (offer.roundTripSalePrices ?? []).map(
      (price) => {
        const visible = { ...price };
        delete visible.baseAmount;
        delete visible.baseTiers;
        return visible;
      },
    );
    return offer;
  }
  /** Historical direct-sale commissions only; never substitutes current prices for contract history. */
  async reservationCommissions(
    offerIds: readonly string[],
    returnOfferId: string | null,
    at: Date,
    branchIds: readonly string[],
  ) {
    if (!offerIds.length) return [];
    const rows =
      await this.database.client.ticketSaleCommissionRevision.findMany({
        where: {
          offerId: { in: [...offerIds] },
          salePriceTargetId: null,
          occurredAt: { lte: at },
          OR: [
            { returnOfferId: null },
            ...(returnOfferId ? [{ returnOfferId }] : []),
          ],
          offer: { branchId: { in: [...branchIds] } },
        },
        orderBy: { occurredAt: 'desc' },
        select: {
          scopeKey: true,
          offerId: true,
          returnOfferId: true,
          percent: true,
        },
      });
    const scopes = new Set<string>();
    return rows
      .filter((row) => {
        if (scopes.has(row.scopeKey)) return false;
        scopes.add(row.scopeKey);
        return true;
      })
      .map((row) => ({
        offerId: row.offerId,
        returnOfferId: row.returnOfferId,
        percent: row.percent.toString(),
      }));
  }
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(ProcurementPublicService)
    private readonly purchases: ProcurementPublicService,
    @Inject(MasterTravelDirectory)
    private readonly directory?: MasterTravelDirectory,
    @Optional()
    @Inject(MasterDataService)
    private readonly master?: MasterDataService,
  ) {}

  private async validateSaleRoutes(value: TicketOfferCreateV1) {
    if (!value.saleRoutes?.length) return;
    if (!this.master) throw new BadRequestException('اطلاعات بلیت معتبر نیست.');
    for (const id of new Set(
      value.saleRoutes.flatMap((r) => [r.originId, r.destinationId]),
    )) {
      const { data } = await this.master.detail('cities', id);
      if (data.status !== 'active')
        throw new BadRequestException('اطلاعات بلیت معتبر نیست.');
    }
  }
  private async validateFlightReferences(value: TicketOfferCreateV1) {
    if (value.flightClassId) {
      const cabin = await this.master?.detail(
        'cabin-classes',
        value.flightClassId,
      );
      if (cabin?.data.status !== 'active')
        throw new BadRequestException('اطلاعات بلیت معتبر نیست.');
    }
    if (value.aircraftTypeId) {
      const aircraft = await this.master?.detail(
        'aircraft-types',
        value.aircraftTypeId,
      );
      if (aircraft?.data.status !== 'active')
        throw new BadRequestException('اطلاعات بلیت معتبر نیست.');
    }
    for (const id of [value.originAirportId, value.destinationAirportId]) {
      if (!id) continue;
      if (!this.master)
        throw new BadRequestException('مرجع فرودگاه در دسترس نیست.');
      const { data } = await this.master.detail('airports', id);
      if (data.status !== 'active')
        throw new BadRequestException('مرجع فرودگاه در دسترس نیست.');
    }
  }

  /** Reservations document numbering consumes only the assigned offer's supply type. */
  async purchaseCapacityInventory(
    branchIds: readonly string[],
    transaction?: Prisma.TransactionClient,
    offerIds?: readonly string[],
  ) {
    if (transaction && offerIds?.length)
      await transaction.$queryRaw(
        Prisma.sql`SELECT id FROM "TicketPublishedOffer" WHERE id IN (${Prisma.join([...offerIds].sort().map((id) => Prisma.sql`${id}::uuid`))}) FOR SHARE`,
      );
    const rows = await (
      transaction ?? this.database.client
    ).ticketPublishedOffer.findMany({
      where: {
        branchId: { in: [...branchIds] },
        ...(offerIds ? { id: { in: [...offerIds] } } : {}),
      },
      select: {
        id: true,
        branchId: true,
        supplyType: true,
        version: true,
        carrierName: true,
        serviceNumber: true,
        originId: true,
        destinationId: true,
        originAirportId: true,
        destinationAirportId: true,
        cabinClassCode: true,
        departureAt: true,
        arrivalAt: true,
        totalCapacity: true,
        capacityAllocations: {
          where: { status: 'ACTIVE' },
          select: { quantity: true },
        },
      },
    });
    return rows.map((row) => ({
      ...row,
      allocatedCapacity: row.capacityAllocations.reduce(
        (sum, item) => sum + item.quantity,
        0,
      ),
      capacityAllocations: undefined,
    }));
  }

  /** Current operational facts for already-authorized linked contracts, including sold/stopped offers. */
  async currentSelections(
    selections: readonly SalesTicketSelectionInput[],
    branchId: string,
  ): Promise<SalesTicketSelectionInput[]> {
    if (!selections.length) return [];
    const offers = await this.database.client.ticketPublishedOffer.findMany({
      where: {
        id: { in: [...new Set(selections.map((s) => s.offerId))] },
        branchId,
      },
      select: {
        id: true,
        departureAt: true,
        arrivalAt: true,
        carrierName: true,
        serviceNumber: true,
        cabinClassCode: true,
      },
    });
    const byId = new Map(offers.map((offer) => [offer.id, offer]));
    return selections.map((selection) => {
      const offer = byId.get(selection.offerId);
      return offer
        ? {
            ...selection,
            departureAt: offer.departureAt.toISOString(),
            arrivalAt: offer.arrivalAt.toISOString(),
            carrierNameSnapshot: offer.carrierName,
            serviceNumberSnapshot: offer.serviceNumber,
            cabinClassCode: offer.cabinClassCode,
          }
        : { ...selection };
    });
  }

  async documentSupply(id: string, branchIds: readonly string[]) {
    const row = await this.database.client.ticketPublishedOffer.findFirst({
      where: { id, branchId: { in: [...branchIds] } },
      select: { supplyType: true },
    });
    if (!row) throw new ForbiddenException('بلیط در شعبه مجاز نیست.');
    return row.supplyType;
  }

  async documentDetails(id: string, actor: AuthenticatedActor) {
    // Ticket output consumers need this minimal reference projection, not Catalog administration.
    if (
      !actor.permissions.includes('ticket_catalog.read') &&
      !actor.permissions.includes('reservations.read') &&
      !actor.permissions.includes('sales.contracts.read.own') &&
      !actor.permissions.includes('sales.contracts.read.branch') &&
      !actor.permissions.includes('sales.contracts.read.all')
    )
      throw new ForbiddenException('مجوز مشاهده اطلاعات بلیط وجود ندارد.');
    if (uuid.validate(id).error)
      throw new BadRequestException('شناسه بلیت معتبر نیست.');
    const row = await this.database.client.ticketPublishedOffer.findFirst({
      where: { id, branchId: { in: actor.branchIds } },
      select: {
        id: true,
        originId: true,
        destinationId: true,
        saleRoutes: { select: routeSelect },
        originAirportId: true,
        destinationAirportId: true,
        economyBaggageKg: true,
        businessBaggageKg: true,
      },
    });
    if (!row) throw new ForbiddenException('بلیط در شعبه مجاز شما نیست.');
    return {
      data: {
        ...row,
        economyBaggageKg: row.economyBaggageKg?.toString() ?? null,
        businessBaggageKg: row.businessBaggageKg?.toString() ?? null,
      },
    };
  }

  async manifestInventory(
    offerIds: readonly string[],
    branchIds: readonly string[],
  ) {
    const rows = await this.database.client.ticketPublishedOffer.findMany({
      where: { id: { in: [...offerIds] }, branchId: { in: [...branchIds] } },
      select: {
        id: true,
        totalCapacity: true,
        capacityAllocations: {
          where: { status: 'ACTIVE' },
          select: { quantity: true },
        },
        capacityHolds: {
          where: liveCapacityHolds(),
          select: { quantity: true },
        },
      },
    });
    return rows.map((row) => {
      const allocatedCapacity = row.capacityAllocations.reduce(
        (sum, allocation) => sum + allocation.quantity,
        0,
      );
      const reservedCapacity = row.capacityHolds.reduce(
        (sum, hold) => sum + hold.quantity,
        0,
      );
      return {
        offerId: row.id,
        totalCapacity: row.totalCapacity,
        allocatedCapacity,
        reservedCapacity,
        remainingCapacity: Math.max(
          0,
          row.totalCapacity - allocatedCapacity - reservedCapacity,
        ),
      };
    });
  }

  async manifestSelection(offerId: string, branchIds: readonly string[]) {
    const row = await this.database.client.ticketPublishedOffer.findFirst({
      where: { id: offerId, branchId: { in: [...branchIds] } },
      select: { manifestTemplateId: true },
    });
    if (!row) throw new ForbiddenException('بلیط در شعبه مجاز شما نیست.');
    return row.manifestTemplateId ?? null;
  }

  async manifestTemplateChoices(
    search: string,
    page: number,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'ticket_catalog.manage');
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 10000 ||
      typeof search !== 'string' ||
      search.length > 160
    )
      throw new BadRequestException('فیلتر قالب منیفست معتبر نیست.');
    if (!this.directory)
      throw new BadRequestException('فهرست قالب منیفست آماده نیست.');
    return this.directory.manifestTemplateChoices(search.trim(), page);
  }

  private async validateManifest(value: TicketOfferCreateV1) {
    if (!value.manifestTemplateId) return;
    if (!this.directory)
      throw new BadRequestException('فهرست قالب منیفست آماده نیست.');
    await this.directory.manifestTemplateById(
      value.manifestTemplateId,
      new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Tehran',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(value.departureAt)),
    );
  }

  private require(
    actor: AuthenticatedActor,
    permission: 'ticket_catalog.read' | 'ticket_catalog.manage',
  ) {
    if (!actor.permissions.includes(permission))
      throw new ForbiddenException('مجوز بلیت وجود ندارد.');
  }

  private offerView(row: {
    saleRoutes?: readonly { originId: string; destinationId: string }[];
    originAirportId?: string | null;
    destinationAirportId?: string | null;
    supplyType?: string | null;
    economyBaggageKg?: Prisma.Decimal | null;
    businessBaggageKg?: Prisma.Decimal | null;
    returnMinDays?: number | null;
    returnMaxDays?: number | null;
    id: string;
    manifestTemplateId?: string | null;
    version: number;
    branchId: string;
    originId: string;
    destinationId: string;
    departureAt: Date;
    arrivalAt: Date;
    carrierName: string;
    serviceNumber: string;
    cabinClassCode: string;
    totalCapacity: number;
    status: string;
    capacityAllocations: readonly { quantity: number }[];
    capacityHolds: readonly { quantity: number }[];
    saleCommissions?: readonly CommissionRow[];
    standaloneSalePrices: readonly {
      isCleared?: boolean;
      salePriceTargetId: string | null;
      revision: number;
      amount: Prisma.Decimal;
      childAmount?: Prisma.Decimal | null;
      infantAmount?: Prisma.Decimal | null;
      tiers?: readonly { seatCount: number; amount: Prisma.Decimal }[];
      currencyCode: string;
      salePriceTarget: {
        id: string;
        branchId: string;
        name: string;
        code: string;
        version: number;
        isActive: boolean;
      } | null;
    }[];
    outboundRoundTripSalePrices: readonly {
      isCleared?: boolean;
      returnOfferId: string;
      revision: number;
      amount: Prisma.Decimal;
      childAmount?: Prisma.Decimal | null;
      infantAmount?: Prisma.Decimal | null;
      tiers?: readonly { seatCount: number; amount: Prisma.Decimal }[];
      currencyCode: string;
    }[];
  }): TicketOfferV1 {
    const latestBase = row.standaloneSalePrices.find(
      (price) => !price.salePriceTargetId,
    );
    const directSalePrice = latestBase?.isCleared ? undefined : latestBase;
    return applySaleCommissions(
      {
        saleRoutes: row.saleRoutes ?? [],
        id: row.id,
        originAirportId: row.originAirportId ?? null,
        destinationAirportId: row.destinationAirportId ?? null,
        supplyType: (row.supplyType ?? null) as Exclude<
          TicketOfferV1['supplyType'],
          undefined
        >,
        economyBaggageKg: row.economyBaggageKg?.toString() ?? null,
        businessBaggageKg: row.businessBaggageKg?.toString() ?? null,
        allocatedCapacity: row.capacityAllocations.reduce(
          (sum, item) => sum + item.quantity,
          0,
        ),
        reservedCapacity: row.capacityHolds.reduce(
          (sum, item) => sum + item.quantity,
          0,
        ),
        returnMinDays: row.returnMinDays ?? null,
        returnMaxDays: row.returnMaxDays ?? null,
        manifestTemplateId: row.manifestTemplateId ?? null,
        version: row.version,
        branchId: row.branchId,
        originId: row.originId,
        destinationId: row.destinationId,
        departureAt: row.departureAt.toISOString(),
        arrivalAt: row.arrivalAt.toISOString(),
        carrierName: row.carrierName,
        serviceNumber: row.serviceNumber,
        cabinClassCode: row.cabinClassCode as TicketOfferV1['cabinClassCode'],
        totalCapacity: row.totalCapacity,
        remainingCapacity:
          row.totalCapacity -
          row.capacityAllocations.reduce(
            (sum, allocation) => sum + allocation.quantity,
            0,
          ) -
          row.capacityHolds.reduce((sum, hold) => sum + hold.quantity, 0),
        status: row.status as TicketOfferV1['status'],
        standaloneSalePrice: directSalePrice
          ? {
              revision: directSalePrice.revision,
              amount: directSalePrice.amount.toString(),
              ...ageFareFields(directSalePrice),
              currencyCode: directSalePrice.currencyCode,
              ...(directSalePrice.tiers?.length
                ? {
                    tiers: directSalePrice.tiers.map((tier) => ({
                      seatCount: tier.seatCount,
                      amount: tier.amount.toString(),
                    })),
                  }
                : {}),
            }
          : null,
        targetedStandaloneSalePrices: [
          ...new Map(
            [...row.standaloneSalePrices]
              .reverse()
              .filter((price) => price.salePriceTarget)
              .map((price) => [
                price.salePriceTargetId!,
                {
                  revision: price.revision,
                  amount: price.amount.toString(),
                  ...ageFareFields(price),
                  currencyCode: price.currencyCode,
                  ...(price.tiers?.length
                    ? {
                        tiers: price.tiers.map((tier) => ({
                          seatCount: tier.seatCount,
                          amount: tier.amount.toString(),
                        })),
                      }
                    : {}),
                  salePriceTarget: price.salePriceTarget!,
                },
              ]),
          ).values(),
        ],
        roundTripSalePrices: [
          ...new Map(
            [...(row.outboundRoundTripSalePrices ?? [])]
              .reverse()
              .map((price) => [
                price.returnOfferId,
                price.isCleared
                  ? null
                  : {
                      returnOfferId: price.returnOfferId,
                      revision: price.revision,
                      amount: price.amount.toString(),
                      ...ageFareFields(price),
                      currencyCode: price.currencyCode,
                      ...(price.tiers?.length
                        ? {
                            tiers: price.tiers.map((tier) => ({
                              seatCount: tier.seatCount,
                              amount: tier.amount.toString(),
                            })),
                          }
                        : {}),
                    },
              ]),
          ).values(),
        ].filter((price) => price !== null),
      },
      row.saleCommissions ?? [],
    );
  }

  async charterRoutes(actor: AuthenticatedActor) {
    this.require(actor, 'ticket_catalog.manage');
    const rows = await this.database.client.ticketPublishedOffer.findMany({
      where: {
        branchId: { in: actor.branchIds },
        OR: [{ supplyType: 'COMPANY' }, { supplyType: null }],
      },
      select: {
        originId: true,
        destinationId: true,
        saleRoutes: { select: { originId: true, destinationId: true } },
      },
    });
    const routes = new Map<
      string,
      { originId: string; destinationId: string }
    >();
    for (const row of rows) {
      for (const route of [
        { originId: row.originId, destinationId: row.destinationId },
        ...row.saleRoutes,
      ]) {
        routes.set(
          JSON.stringify([route.originId, route.destinationId]),
          route,
        );
      }
    }
    return { version: 1 as const, data: [...routes.values()] };
  }

  async managed(actor: AuthenticatedActor, page = 1, includePast = false) {
    this.require(actor, 'ticket_catalog.manage');
    if (!Number.isInteger(page) || page < 1 || page > 10000)
      throw new BadRequestException('Invalid management page');
    const now = new Date();

    const rows = await this.database.client.ticketPublishedOffer.findMany({
      where: {
        branchId: { in: actor.branchIds },
        audit: { none: { action: 'ticket.offer.archived' } },
        ...(includePast ? {} : { departureAt: { gt: now } }),
      },
      include: {
        saleRoutes: { select: routeSelect },
        capacityAllocations: {
          where: { status: 'ACTIVE' },
          select: { quantity: true },
        },
        capacityHolds: {
          where: liveCapacityHolds(),
          select: { quantity: true },
        },
        standaloneSalePrices: {
          include: {
            salePriceTarget: true,
            tiers: { orderBy: { tierIndex: 'asc' } },
          },
          orderBy: { revision: 'desc' },
        },
        outboundRoundTripSalePrices: {
          where: {
            returnOffer: {
              audit: { none: { action: 'ticket.offer.archived' } },
            },
          },
          include: { tiers: { orderBy: { tierIndex: 'asc' } } },
          orderBy: { revision: 'desc' },
        },
        saleCommissions: {
          include: { target: true },
          orderBy: { revision: 'desc' },
        },
        audit: {
          where: { action: { startsWith: loadGroupAuditPrefix } },
          orderBy: { occurredAt: 'desc' },
          take: 1,
        },
      },
      orderBy: [{ departureAt: 'asc' }, { id: 'asc' }],
      take: 501,
      skip: (page - 1) * 500,
    });
    const offers = rows.slice(0, 500);
    // Publication is per dated offer, independent of temporary sales stops and stock.
    const publications = offers.length
      ? await this.database.client.websitePublication.findMany({
          where: {
            kind: 'ticket',
            enabled: true,
            branchId: { in: actor.branchIds },
            resourceId: { in: offers.map((offer) => offer.id) },
          },
          select: { branchId: true, resourceId: true },
        })
      : [];
    const published = new Set(
      publications.map((item) => item.branchId + ':' + item.resourceId),
    );
    return {
      version: 1 as const,
      hasMore: rows.length > 500,
      data: offers.map((row) => {
        const loadGroupId = ticketLoadGroupId(
          row.createKey,
          row.audit?.[0]?.action,
        );
        return {
          ...this.offerView(row),
          flightClassId: row.flightClassId ?? null,
          webPublished: published.has(row.branchId + ':' + row.id),
          aircraftTypeId: row.aircraftTypeId ?? null,
          ...(row.createKey?.startsWith('ticket-catalog:')
            ? {
                catalogProductId: row.createKey.slice('ticket-catalog:'.length),
              }
            : {}),
          ...(loadGroupId ? { loadGroupId } : {}),
          ...(scheduledReturnDate(row.createKey)
            ? { scheduledReturnDate: scheduledReturnDate(row.createKey)! }
            : {}),
        };
      }),
    };
  }

  async search(input: TicketOfferSearchV1, actor: AuthenticatedActor) {
    if (
      !actor.permissions.includes('ticket_catalog.read') &&
      !canSelectForWorkflow(actor, 'sales') &&
      !canSelectForWorkflow(actor, 'package-management') &&
      !canSelectForWorkflow(actor, 'reservations') &&
      !canSelectForWorkflow(actor, 'tour-definition')
    )
      throw new ForbiddenException('مجوز بلیت وجود ندارد.');
    const result = Joi.object({
      offerId: uuid.optional(),
      outboundOfferId: uuid.optional(),
      originId: uuid.required(),
      destinationId: uuid.required(),
      departureFrom: Joi.string().isoDate().required(),
      departureTo: Joi.string().isoDate(),
      cabinClassCode: Joi.string().valid('ECONOMY', 'BUSINESS', 'FIRST'),
      page: Joi.number().integer().min(1).max(10000).default(1),
    }).validate(input);
    if (result.error)
      throw new BadRequestException('فیلتر مسیر و تاریخ معتبر لازم است.');
    const query = result.value as TicketOfferSearchV1;
    const from = new Date(query.departureFrom);

    let effectiveFrom = from;
    let to = query.departureTo
      ? new Date(`${query.departureTo.slice(0, 10)}T23:59:59.999Z`)
      : undefined;
    if (to && to < from)
      throw new BadRequestException('بازه تاریخ نامعتبر است.');
    let outboundBranch: string | undefined;
    if (query.outboundOfferId) {
      const outbound =
        await this.database.client.ticketPublishedOffer.findFirst({
          where: {
            id: query.outboundOfferId,
            branchId: { in: actor.branchIds },
            status: 'ACTIVE',
          },
          include: { saleRoutes: { select: routeSelect } },
        });
      if (!outbound)
        throw new ForbiddenException('بلیط رفت در شعبه مجاز یافت نشد.');
      if (
        !ticketOfferMatchesRoute(outbound, {
          originId: query.destinationId,
          destinationId: query.originId,
        })
      )
        throw new BadRequestException('مسیر برگشت باید معکوس بلیط رفت باشد.');
      outboundBranch = outbound.branchId;
      const bounds = ticketReturnBounds(outbound);
      if (bounds.from > effectiveFrom) effectiveFrom = bounds.from;
      if (bounds.to && (!to || bounds.to < to)) to = bounds.to;
      if (to && to < effectiveFrom)
        return { version: 1 as const, data: [], hasMore: false };
    }
    const rows = await this.database.client.ticketPublishedOffer.findMany({
      where: {
        ...(query.offerId ? { id: query.offerId } : {}),
        branchId: outboundBranch ?? { in: actor.branchIds },
        status: 'ACTIVE',
        OR: [
          { originId: query.originId, destinationId: query.destinationId },
          {
            saleRoutes: {
              some: {
                originId: query.originId,
                destinationId: query.destinationId,
              },
            },
          },
        ],
        departureAt: { gte: effectiveFrom, ...(to ? { lte: to } : {}) },
        ...(query.cabinClassCode
          ? { cabinClassCode: query.cabinClassCode }
          : {}),
        totalCapacity: { gt: 0 },
      },
      include: {
        saleRoutes: { select: routeSelect },
        audit: {
          where: { action: { startsWith: loadGroupAuditPrefix } },
          orderBy: { occurredAt: 'desc' },
          take: 1,
          select: { action: true },
        },
        capacityAllocations: {
          where: { status: 'ACTIVE' },
          select: { quantity: true },
        },
        capacityHolds: {
          where: liveCapacityHolds(),
          select: { quantity: true },
        },
        standaloneSalePrices: {
          include: {
            salePriceTarget: true,
            tiers: { orderBy: { tierIndex: 'asc' } },
          },
          orderBy: { revision: 'desc' },
        },
        outboundRoundTripSalePrices: {
          include: { tiers: { orderBy: { tierIndex: 'asc' } } },
          orderBy: { revision: 'desc' },
        },
        saleCommissions: {
          include: { target: true },
          orderBy: { revision: 'desc' },
        },
      },
      orderBy: [{ departureAt: 'asc' }, { id: 'asc' }],
      skip: ((query.page ?? 1) - 1) * 50,
      take: 51,
    });
    return {
      version: 1 as const,
      data: rows.slice(0, 50).map((row) => {
        const loadGroupId = ticketLoadGroupId(
          row.createKey,
          row.audit?.[0]?.action,
        );
        return {
          ...this.offerView(row),
          originId: query.originId,
          destinationId: query.destinationId,
          ...(loadGroupId ? { loadGroupId } : {}),
          ...(scheduledReturnDate(row.createKey)
            ? { scheduledReturnDate: scheduledReturnDate(row.createKey)! }
            : {}),
        };
      }),
      hasMore: rows.length > 50,
    };
  }

  async publish(
    input: TicketOfferCreateV1,
    actor: AuthenticatedActor,
    branchId?: string,
    key?: string,
  ) {
    this.require(actor, 'ticket_catalog.manage');
    if (!branchId || !actor.branchIds.includes(branchId))
      throw new ForbiddenException('شعبه مجاز لازم است.');
    if (!key?.trim() || key.length > 160)
      throw new BadRequestException('کلید درخواست معتبر لازم است.');
    const value = validateTicketOffer(input);
    await this.validateManifest(value);
    await this.validateFlightReferences(value);
    await this.validateSaleRoutes(value);
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ branchId, ...value }))
      .digest('hex');
    const row = await this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`ticket-flight:${branchId}`}))`,
      );
      const replay = await tx.ticketPublishedOffer.findUnique({
        include: { saleRoutes: { select: routeSelect } },
        where: {
          createdByUserId_createKey: {
            createdByUserId: actor.userId,
            createKey: key,
          },
        },
      });
      if (replay) return replay;
      await assertUniqueTicketIdentity(tx, value, branchId);
      return tx.ticketPublishedOffer.upsert({
        include: { saleRoutes: { select: routeSelect } },
        where: {
          createdByUserId_createKey: {
            createdByUserId: actor.userId,
            createKey: key,
          },
        },
        update: {},
        create: {
          ...offerFields(value),
          ...(value.saleRoutes?.length
            ? { saleRoutes: { create: [...value.saleRoutes] } }
            : {}),
          branchId,
          departureAt: new Date(value.departureAt),
          arrivalAt: new Date(value.arrivalAt),
          createdByUserId: actor.userId,
          createKey: key,
          fingerprint,
          audit: {
            create: {
              actorUserId: actor.userId,
              action: 'ticket.offer.published',
              version: 1,
            },
          },
        },
      });
    });
    // Legacy fingerprints depended on JSON field order. Compare stored offer facts
    // before rejecting a retried key so semantically identical requests remain safe.
    const sameOffer =
      JSON.stringify(
        [...(row.saleRoutes ?? [])].sort((a, b) =>
          JSON.stringify(a).localeCompare(JSON.stringify(b)),
        ),
      ) ===
        JSON.stringify(
          [...(value.saleRoutes ?? [])].sort((a, b) =>
            JSON.stringify(a).localeCompare(JSON.stringify(b)),
          ),
        ) &&
      (row.supplyType ?? null) === (value.supplyType ?? null) &&
      (row.economyBaggageKg?.toString() ?? null) ===
        (value.economyBaggageKg == null
          ? null
          : new Prisma.Decimal(value.economyBaggageKg).toString()) &&
      (row.businessBaggageKg?.toString() ?? null) ===
        (value.businessBaggageKg == null
          ? null
          : new Prisma.Decimal(value.businessBaggageKg).toString()) &&
      (row.aircraftTypeId ?? null) === (value.aircraftTypeId ?? null) &&
      (row.originAirportId ?? null) === (value.originAirportId ?? null) &&
      (row.destinationAirportId ?? null) ===
        (value.destinationAirportId ?? null) &&
      row.branchId === branchId &&
      row.originId === value.originId &&
      row.destinationId === value.destinationId &&
      row.departureAt.getTime() === new Date(value.departureAt).getTime() &&
      row.arrivalAt.getTime() === new Date(value.arrivalAt).getTime() &&
      row.carrierName === value.carrierName &&
      row.serviceNumber === value.serviceNumber &&
      row.cabinClassCode === value.cabinClassCode &&
      row.totalCapacity === value.totalCapacity &&
      (row.returnMinDays ?? null) === (value.returnMinDays ?? null) &&
      (row.returnMaxDays ?? null) === (value.returnMaxDays ?? null) &&
      (row.manifestTemplateId ?? null) === (value.manifestTemplateId ?? null);
    if (row.fingerprint !== fingerprint && !sameOffer)
      throw new ConflictException(
        'کلید درخواست قبلاً با اطلاعات متفاوت استفاده شده است.',
      );
    // A failed public-producer call makes this command retriable with the same key.
    await this.purchases.ensureOfferPurchaseRequest(row);
    return { data: { id: row.id, version: row.version } };
  }

  async deletionSites(id: string, actor: AuthenticatedActor) {
    this.require(actor, 'ticket_catalog.manage');
    if (uuid.validate(id).error) throw new BadRequestException();
    const row = await this.database.client.ticketPublishedOffer.findFirst({
      where: { id, branchId: { in: actor.branchIds } },
      select: { branchId: true },
    });
    if (!row) throw new ForbiddenException();
    const sites = await publishedSites(this.database.client, {
      branchId: row.branchId,
      kind: 'ticket',
      resourceId: id,
    });
    return { data: sites.map(({ siteCode }) => siteCode) };
  }

  async archiveExpired(
    id: string,
    expectedVersion: number,
    actor: AuthenticatedActor,
    siteCodes?: unknown,
  ) {
    const result = await this.archiveBatch(
      { items: [{ id, expectedVersion }], siteCodes },
      actor,
    );
    return { data: { id: result.data.ids[0]! } };
  }

  async archiveBatch(
    input: {
      items: readonly { id: string; expectedVersion: number }[];
      siteCodes?: unknown;
    },
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'ticket_catalog.manage');
    const items = input?.items;
    if (
      !Array.isArray(items) ||
      items.length < 1 ||
      items.length > 2500 ||
      items.some(
        (item) =>
          uuid.validate(item?.id).error ||
          !Number.isSafeInteger(item?.expectedVersion) ||
          item.expectedVersion < 1,
      ) ||
      new Set(items.map(({ id }) => id)).size !== items.length
    )
      throw new BadRequestException('فهرست شناسه و نسخه لود معتبر نیست.');
    const versions = new Map(
      items.map(({ id, expectedVersion }) => [id, expectedVersion]),
    );
    const ids = [...versions.keys()].sort();
    return this.database.client.$transaction(
      async (tx) => {
        await tx.$queryRaw(
          Prisma.sql`SELECT "id" FROM "TicketPublishedOffer" WHERE "id" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY "id" FOR UPDATE`,
        );
        const rows = await tx.ticketPublishedOffer.findMany({
          where: {
            id: { in: ids },
            branchId: { in: actor.branchIds },
            audit: { none: { action: 'ticket.offer.archived' } },
          },
          include: {
            capacityHolds: {
              where: liveCapacityHolds(),
            },
            tourOutboundDepartures: {
              where: { isDeleted: false },
              select: { id: true },
            },
            tourReturnDepartures: {
              where: { isDeleted: false },
              select: { id: true },
            },
          },
        });
        if (rows.length !== ids.length)
          throw new ForbiddenException(
            'یک یا چند ردیف لود در شعبه مجاز شما پیدا نشد.',
          );
        if (rows.some((row) => row.version !== versions.get(row.id)))
          throw new ConflictException(
            'یکی از ردیف‌های لود تغییر کرده است؛ فهرست را به‌روزرسانی کنید.',
          );
        const blocked = rows.find(
          (row) =>
            row.capacityHolds.length ||
            row.tourOutboundDepartures.length ||
            row.tourReturnDepartures.length,
        );
        if (blocked)
          throw new ConflictException(
            'حداقل یک ردیف لود رزرو ظرفیت فعال یا تور متصل دارد و قابل حذف نیست؛ هیچ ردیفی حذف نشد.',
          );
        const publicationWhere = {
          kind: 'ticket',
          resourceId: { in: ids },
          branchId: { in: [...new Set(rows.map((row) => row.branchId))] },
          enabled: true,
        };
        const sites = confirmDeletionSites(
          await tx.websitePublication.findMany({
            where: publicationWhere,
            select: { siteCode: true },
            distinct: ['siteCode'],
          }),
          input.siteCodes,
        );
        if (sites.length)
          await tx.websitePublication.updateMany({
            where: { ...publicationWhere, siteCode: { in: sites } },
            data: {
              enabled: false,
              salesStopped: true,
              version: { increment: 1 },
            },
          });
        const archived = await tx.ticketPublishedOffer.updateMany({
          where: { id: { in: ids } },
          data: { status: 'PAUSED', version: { increment: 1 } },
        });
        if (archived.count !== rows.length)
          throw new ConflictException(
            'یکی از ردیف‌های لود هم‌زمان تغییر کرد؛ هیچ ردیفی حذف نشد.',
          );
        await tx.ticketOfferAudit.createMany({
          data: rows.map((row) => ({
            offerId: row.id,
            actorUserId: actor.userId,
            action: 'ticket.offer.archived',
            version: row.version + 1,
          })),
        });
        return { data: { ids } };
      },
      { maxWait: 5_000, timeout: 30_000 },
    );
  }

  async salePriceTargets(actor: AuthenticatedActor) {
    this.require(actor, 'ticket_catalog.manage');
    const rows = await this.database.client.ticketSalePriceTarget.findMany({
      where: { branchId: { in: actor.branchIds }, isActive: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: 500,
    });
    return {
      version: 1 as const,
      data: rows.map((row): TicketSalePriceTargetV1 => ({
        id: row.id,
        branchId: row.branchId,
        name: row.name,
        code: row.code,
        version: row.version,
        isActive: row.isActive,
      })),
    };
  }

  async createSalePriceTarget(
    input: TicketSalePriceTargetCreateV1,
    actor: AuthenticatedActor,
    branchId?: string,
  ) {
    this.require(actor, 'ticket_catalog.manage');
    const validation = salePriceTargetSchema.validate(input, {
      convert: false,
    });
    if (validation.error || !branchId || input.branchId !== branchId)
      throw new BadRequestException('مقصد قیمت یا شعبه معتبر نیست.');
    if (!actor.branchIds.includes(branchId))
      throw new ForbiddenException('شعبه مجاز لازم است.');
    const code = (
      input.code?.trim() || `TARGET-${randomUUID().slice(0, 8)}`
    ).toUpperCase();
    try {
      const key = saleTargetKey(input.name);
      if (!key || key === saleTargetKey('مجموعه'))
        throw new BadRequestException(
          'نام مقصد فروش معتبر نیست یا برای مجموعه رزرو شده است.',
        );
      const row = await this.database.client.$transaction(async (tx) => {
        const lock = 'ticket-target:' + branchId;
        await tx.$queryRaw(
          Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${lock}))`,
        );
        const existing = await tx.ticketSalePriceTarget.findMany({
          where: { branchId, isActive: true },
          select: { name: true },
        });
        if (existing.some((item) => saleTargetKey(item.name) === key))
          throw new ConflictException(
            'این مقصد فروش قبلاً در شعبه ثبت شده است.',
          );
        return tx.ticketSalePriceTarget.create({
          data: {
            branchId,
            name: input.name.trim(),
            code,
            createdByUserId: actor.userId,
          },
        });
      });
      return {
        data: {
          id: row.id,
          branchId: row.branchId,
          name: row.name,
          code: row.code,
          version: row.version,
          isActive: row.isActive,
        } satisfies TicketSalePriceTargetV1,
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException('این کد مقصد قیمت قبلاً ثبت شده است.');
      throw error;
    }
  }

  async removeSalePriceTarget(
    id: string,
    expectedVersion: number,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'ticket_catalog.manage');
    if (
      uuid.validate(id).error ||
      !Number.isSafeInteger(expectedVersion) ||
      expectedVersion < 1
    )
      throw new BadRequestException('شناسه مقصد یا نسخه معتبر نیست.');
    const result = await this.database.client.ticketSalePriceTarget.updateMany({
      where: {
        id,
        branchId: { in: actor.branchIds },
        isActive: true,
        version: expectedVersion,
      },
      data: { isActive: false, version: { increment: 1 } },
    });
    if (!result.count)
      throw new ConflictException(
        'مقصد تغییر کرده یا در شعبه مجاز نیست؛ فهرست را به‌روزرسانی کنید.',
      );
    return { data: { id, isActive: false, version: expectedVersion + 1 } };
  }

  async updateSaleCommission(
    input: TicketSaleCommissionUpdateV1,
    actor: AuthenticatedActor,
    key?: string,
  ) {
    return saveTicketSaleCommission(this.database, input, actor, key);
  }

  async updateStandaloneSalePrice(
    offerId: string,
    input: TicketStandaloneSalePriceUpdateV1,
    actor: AuthenticatedActor,
    key?: string,
  ) {
    this.require(actor, 'ticket_catalog.manage');
    if (uuid.validate(offerId).error || !key?.trim() || key.length > 160)
      throw new BadRequestException('شناسه بلیط یا کلید درخواست معتبر نیست.');
    const validation = Joi.object({
      childAmount: Joi.string()
        .pattern(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,4})?$/)
        .allow(null)
        .optional(),
      infantAmount: Joi.string()
        .pattern(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,4})?$/)
        .allow(null)
        .optional(),
      expectedRevision: Joi.number().integer().min(0).required(),
      amount: Joi.string()
        .allow('')
        .pattern(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,4})?$/)
        .required(),
      currencyCode: Joi.string()
        .pattern(/^[A-Z]{3}$/)
        .required(),
      salePriceTargetId: uuid.allow(null).optional(),
      tiers: Joi.array()
        .items(
          Joi.object({
            seatCount: Joi.number().integer().min(1).required(),
            amount: Joi.string()
              .pattern(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,4})?$/)
              .required(),
          }),
        )
        .min(1)
        .max(40)
        .optional(),
    }).validate(input, { convert: false });
    const clear = input?.amount === '';
    if (
      validation.error ||
      (clear
        ? !input.expectedRevision ||
          input.tiers ||
          input.childAmount != null ||
          input.infantAmount != null ||
          ('salePriceTargetId' in input && input.salePriceTargetId)
        : new Prisma.Decimal(input.amount).lte(0))
    )
      throw new BadRequestException('قیمت فروش تکی یا ارز آن معتبر نیست.');
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ offerId, ...input }))
      .digest('hex');
    try {
      return await this.database.client.$transaction(
        async (tx) => {
          await tx.$queryRaw(
            Prisma.sql`SELECT "id" FROM "TicketPublishedOffer" WHERE "id" = ${offerId}::uuid FOR UPDATE`,
          );
          const offer = await tx.ticketPublishedOffer.findFirst({
            where: { id: offerId, branchId: { in: actor.branchIds } },
            select: { id: true, branchId: true, totalCapacity: true },
          });
          if (!offer)
            throw new ForbiddenException('بلیط در شعبه مجاز یافت نشد.');
          if (!clear)
            validatePriceTiers(input.tiers, input.amount, offer.totalCapacity);
          const salePriceTargetId = input.salePriceTargetId ?? null;
          if (salePriceTargetId) {
            const target = await tx.ticketSalePriceTarget.findFirst({
              where: {
                id: salePriceTargetId,
                branchId: offer.branchId,
                isActive: true,
              },
              select: { id: true },
            });
            if (!target)
              throw new BadRequestException(
                'مقصد قیمت فعالِ همان شعبه لازم است.',
              );
          }
          const replay = await tx.ticketOfferStandaloneSalePrice.findUnique({
            where: { offerId_commandKey: { offerId, commandKey: key } },
          });
          if (replay) {
            if (replay.fingerprint !== fingerprint)
              throw new ConflictException(
                'کلید قبلاً با قیمت متفاوت استفاده شده است.',
              );
            return {
              data: {
                revision: replay.revision,
                amount: replay.isCleared ? '' : replay.amount.toString(),
                ...ageFareFields(replay),
                currencyCode: replay.currencyCode,
              },
            };
          }
          const latest = await tx.ticketOfferStandaloneSalePrice.findFirst({
            where: { offerId, salePriceTargetId },
            orderBy: { revision: 'desc' },
          });
          if (
            (latest?.isCleared ? 0 : (latest?.revision ?? 0)) !==
            input.expectedRevision
          )
            throw new ConflictException(
              'قیمت بلیط تغییر کرده است؛ فهرست را تازه کنید.',
            );
          const price = await tx.ticketOfferStandaloneSalePrice.create({
            data: {
              offerId,
              salePriceTargetId,
              revision: (latest?.revision ?? 0) + 1,
              ...(clear ? { isCleared: true } : {}),
              amount: clear ? latest!.amount : new Prisma.Decimal(input.amount),
              ...(!clear &&
              (input.childAmount !== undefined ||
                (!latest?.isCleared && latest?.childAmount != null))
                ? {
                    childAmount:
                      input.childAmount === undefined
                        ? (latest?.childAmount ?? null)
                        : input.childAmount === null
                          ? null
                          : new Prisma.Decimal(input.childAmount),
                  }
                : {}),
              ...(!clear &&
              (input.infantAmount !== undefined ||
                (!latest?.isCleared && latest?.infantAmount != null))
                ? {
                    infantAmount:
                      input.infantAmount === undefined
                        ? (latest?.infantAmount ?? null)
                        : input.infantAmount === null
                          ? null
                          : new Prisma.Decimal(input.infantAmount),
                  }
                : {}),
              currencyCode: input.currencyCode,
              ...(input.tiers
                ? {
                    tiers: {
                      create: priceTierCreate(input.tiers, input.currencyCode),
                    },
                  }
                : {}),
              actorUserId: actor.userId,
              commandKey: key,
              fingerprint,
            },
          });
          return {
            data: {
              revision: price.revision,
              amount: price.isCleared ? '' : price.amount.toString(),
              ...ageFareFields(price),
              currencyCode: price.currencyCode,
            },
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)
      )
        throw new ConflictException(
          'قیمت بلیط هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',
        );
      throw error;
    }
  }

  async updateRoundTripSalePrice(
    outboundOfferId: string,
    returnOfferId: string,
    input: TicketRoundTripSalePriceUpdateV1,
    actor: AuthenticatedActor,
    key?: string,
  ) {
    this.require(actor, 'ticket_catalog.manage');
    if (
      uuid.validate(outboundOfferId).error ||
      uuid.validate(returnOfferId).error ||
      outboundOfferId === returnOfferId ||
      !key?.trim() ||
      key.length > 160
    )
      throw new BadRequestException(
        'شناسه جفت بلیط یا کلید درخواست معتبر نیست.',
      );
    const validation = Joi.object({
      childAmount: Joi.string()
        .pattern(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,4})?$/)
        .allow(null)
        .optional(),
      infantAmount: Joi.string()
        .pattern(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,4})?$/)
        .allow(null)
        .optional(),
      expectedRevision: Joi.number().integer().min(0).required(),
      amount: Joi.string()
        .allow('')
        .pattern(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,4})?$/)
        .required(),
      currencyCode: Joi.string()
        .pattern(/^[A-Z]{3}$/)
        .required(),
      tiers: Joi.array()
        .items(
          Joi.object({
            seatCount: Joi.number().integer().min(1).required(),
            amount: Joi.string()
              .pattern(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,4})?$/)
              .required(),
          }),
        )
        .min(1)
        .max(40)
        .optional(),
    }).validate(input, { convert: false });
    const clear = input?.amount === '';
    if (
      validation.error ||
      (clear
        ? !input.expectedRevision ||
          input.tiers ||
          input.childAmount != null ||
          input.infantAmount != null ||
          ('salePriceTargetId' in input && input.salePriceTargetId)
        : new Prisma.Decimal(input.amount).lte(0))
    )
      throw new BadRequestException(
        'قیمت فروش رفت‌وبرگشت یا ارز آن معتبر نیست.',
      );
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ outboundOfferId, returnOfferId, ...input }))
      .digest('hex');
    try {
      return await this.database.client.$transaction(
        async (tx) => {
          const ids = [outboundOfferId, returnOfferId].sort();
          await tx.$queryRaw(
            Prisma.sql`SELECT "id" FROM "TicketPublishedOffer" WHERE "id" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY "id" FOR UPDATE`,
          );
          const offers = await tx.ticketPublishedOffer.findMany({
            where: { id: { in: ids }, branchId: { in: actor.branchIds } },
            select: {
              id: true,
              branchId: true,
              originId: true,
              destinationId: true,
              departureAt: true,
              arrivalAt: true,
              returnMinDays: true,
              returnMaxDays: true,
              totalCapacity: true,
              saleRoutes: { select: routeSelect },
            },
          });
          const outbound = offers.find((offer) => offer.id === outboundOfferId);
          const returning = offers.find((offer) => offer.id === returnOfferId);
          if (
            !outbound ||
            !returning ||
            outbound.branchId !== returning.branchId
          )
            throw new ForbiddenException('جفت بلیط در شعبه مجاز یافت نشد.');
          if (!eligibleTicketReturn(outbound, returning))
            throw new BadRequestException(
              'بلیط برگشت باید مسیر معکوس و حرکت پس از بلیط رفت داشته باشد.',
            );
          if (!clear)
            validatePriceTiers(
              input.tiers,
              input.amount,
              Math.min(outbound.totalCapacity, returning.totalCapacity),
            );
          const replay = await tx.ticketOfferRoundTripSalePrice.findUnique({
            where: {
              outboundOfferId_returnOfferId_commandKey: {
                outboundOfferId,
                returnOfferId,
                commandKey: key,
              },
            },
          });
          if (replay) {
            if (replay.fingerprint !== fingerprint)
              throw new ConflictException(
                'کلید قبلاً با قیمت متفاوت استفاده شده است.',
              );
            return {
              data: {
                revision: replay.revision,
                amount: replay.isCleared ? '' : replay.amount.toString(),
                ...ageFareFields(replay),
                currencyCode: replay.currencyCode,
              },
            };
          }
          const latest = await tx.ticketOfferRoundTripSalePrice.findFirst({
            where: { outboundOfferId, returnOfferId },
            orderBy: { revision: 'desc' },
          });
          if (
            (latest?.isCleared ? 0 : (latest?.revision ?? 0)) !==
            input.expectedRevision
          )
            throw new ConflictException(
              'قیمت رفت‌وبرگشت تغییر کرده است؛ فهرست را تازه کنید.',
            );
          const price = await tx.ticketOfferRoundTripSalePrice.create({
            data: {
              outboundOfferId,
              returnOfferId,
              revision: (latest?.revision ?? 0) + 1,
              ...(clear ? { isCleared: true } : {}),
              amount: clear ? latest!.amount : new Prisma.Decimal(input.amount),
              ...(!clear &&
              (input.childAmount !== undefined ||
                (!latest?.isCleared && latest?.childAmount != null))
                ? {
                    childAmount:
                      input.childAmount === undefined
                        ? (latest?.childAmount ?? null)
                        : input.childAmount === null
                          ? null
                          : new Prisma.Decimal(input.childAmount),
                  }
                : {}),
              ...(!clear &&
              (input.infantAmount !== undefined ||
                (!latest?.isCleared && latest?.infantAmount != null))
                ? {
                    infantAmount:
                      input.infantAmount === undefined
                        ? (latest?.infantAmount ?? null)
                        : input.infantAmount === null
                          ? null
                          : new Prisma.Decimal(input.infantAmount),
                  }
                : {}),
              currencyCode: input.currencyCode,
              ...(input.tiers
                ? {
                    tiers: {
                      create: priceTierCreate(input.tiers, input.currencyCode),
                    },
                  }
                : {}),
              actorUserId: actor.userId,
              commandKey: key,
              fingerprint,
            },
          });
          return {
            data: {
              revision: price.revision,
              amount: price.isCleared ? '' : price.amount.toString(),
              ...ageFareFields(price),
              currencyCode: price.currencyCode,
            },
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)
      )
        throw new ConflictException(
          'قیمت رفت‌وبرگشت هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',
        );
      throw error;
    }
  }

  async updateStatus(
    id: string,
    input: { expectedVersion: number; status: 'ACTIVE' | 'PAUSED' },
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'ticket_catalog.manage');
    if (
      uuid.validate(id).error ||
      !input ||
      !Number.isSafeInteger(input.expectedVersion) ||
      input.expectedVersion < 1 ||
      !['ACTIVE', 'PAUSED'].includes(input.status)
    )
      throw new BadRequestException('شناسه، نسخه یا وضعیت بلیت معتبر نیست.');
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT "id" FROM "TicketPublishedOffer" WHERE "id" = ${id}::uuid FOR UPDATE`,
      );
      const row = await tx.ticketPublishedOffer.findFirst({
        where: {
          id,
          branchId: { in: actor.branchIds },
          audit: { none: { action: 'ticket.offer.archived' } },
        },
        select: { id: true, version: true, status: true, departureAt: true },
      });
      if (!row) throw new ForbiddenException('بلیت در شعبه مجاز شما نیست.');
      if (row.version !== input.expectedVersion)
        throw new ConflictException('بلیت تغییر کرده؛ فهرست را تازه کنید.');
      if (row.status === input.status)
        return { data: { id, version: row.version, status: input.status } };
      const updated = await tx.ticketPublishedOffer.update({
        where: { id },
        data: { status: input.status, version: { increment: 1 } },
        select: { version: true, status: true },
      });
      await tx.ticketOfferAudit.create({
        data: {
          offerId: id,
          actorUserId: actor.userId,
          action:
            input.status === 'ACTIVE'
              ? 'ticket.offer.activated'
              : 'ticket.offer.paused',
          version: updated.version,
        },
      });
      return {
        data: {
          id,
          version: updated.version,
          status: updated.status as 'ACTIVE' | 'PAUSED',
        },
      };
    });
  }

  async revise(
    id: string,
    input: { expectedVersion: number; offer: TicketOfferCreateV1 },
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'ticket_catalog.manage');
    if (
      !input ||
      !Number.isSafeInteger(input.expectedVersion) ||
      input.expectedVersion < 1 ||
      uuid.validate(id).error
    )
      throw new BadRequestException('شناسه یا نسخه بلیط معتبر نیست.');
    const value = validateTicketOffer(input.offer);
    await this.validateManifest(value);
    await this.validateFlightReferences(value);
    await this.validateSaleRoutes(value);
    return this.database.client.$transaction(async (tx) => {
      const revisions = await lockTicketRevisions(tx, [id], actor.branchIds);
      const result = await this.reviseInTransaction(
        tx,
        id,
        input.expectedVersion,
        value,
        actor,
        [id],
        revisions,
      );
      await syncLinkedTourDates(tx, revisions);
      return result;
    });
  }

  async reviseBatch(
    input: {
      items: readonly {
        id: string;
        expectedVersion: number;
        offer: TicketOfferCreateV1;
      }[];
    },
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'ticket_catalog.manage');
    const items = input?.items;
    if (
      !Array.isArray(items) ||
      items.length < 1 ||
      items.length > 2500 ||
      items.some(
        (item) =>
          uuid.validate(item?.id).error ||
          !Number.isSafeInteger(item?.expectedVersion) ||
          item.expectedVersion < 1,
      ) ||
      new Set(items.map(({ id }) => id)).size !== items.length
    )
      throw new BadRequestException('فهرست ویرایش لود معتبر نیست.');
    const validated = items.map((item) => ({
      ...item,
      offer: validateTicketOffer(item.offer),
    }));
    await Promise.all(
      validated.flatMap(({ offer }) => [
        this.validateManifest(offer),
        this.validateFlightReferences(offer),
        this.validateSaleRoutes(offer),
      ]),
    );
    const identity = (offer: TicketOfferCreateV1) =>
      [
        offer.originId,
        offer.destinationId,
        new Date(offer.departureAt).toISOString(),
        offer.cabinClassCode,
        offer.carrierName.trim().replace(/\s+/g, ' ').toLowerCase(),
        offer.serviceNumber.trim().replace(/\s+/g, ' ').toLowerCase(),
        offer.supplyType ?? 'COMPANY',
      ].join('|');
    if (
      new Set(validated.map(({ offer }) => identity(offer))).size !==
      validated.length
    )
      throw new ConflictException('ویرایش لود ردیف تکراری ایجاد می‌کند.');
    const ids = validated.map(({ id }) => id).sort();
    return this.database.client.$transaction(
      async (tx) => {
        const revisions = await lockTicketRevisions(tx, ids, actor.branchIds);
        const results = [] as { id: string; version: number }[];
        for (const item of validated) {
          const result = await this.reviseInTransaction(
            tx,
            item.id,
            item.expectedVersion,
            item.offer,
            actor,
            ids,
            revisions,
          );
          results.push(result.data);
        }
        await syncLinkedTourDates(tx, revisions);
        return { data: { items: results } };
      },
      { maxWait: 5_000, timeout: 30_000 },
    );
  }

  async resizeBatch(
    input: {
      current: readonly { id: string; expectedVersion: number }[];
      offers: readonly TicketOfferCreateV1[];
    },
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'ticket_catalog.manage');
    const current = input?.current;
    const offers = input?.offers;
    if (
      !Array.isArray(current) ||
      current.length < 1 ||
      current.length > 2500 ||
      !Array.isArray(offers) ||
      offers.length < 1 ||
      offers.length > 2500 ||
      current.some(
        (item) =>
          uuid.validate(item?.id).error ||
          !Number.isSafeInteger(item?.expectedVersion) ||
          item.expectedVersion < 1,
      ) ||
      new Set(current.map(({ id }) => id)).size !== current.length
    )
      throw new BadRequestException('اطلاعات تغییر اندازه لود معتبر نیست.');
    if (offers.length === current.length)
      throw new BadRequestException(
        'برای ویرایش بدون تغییر تعداد، از ویرایش عادی لود استفاده کنید.',
      );
    const validated = offers.map((offer) => validateTicketOffer(offer));
    await Promise.all(
      validated.flatMap((offer) => [
        this.validateManifest(offer),
        this.validateFlightReferences(offer),
        this.validateSaleRoutes(offer),
      ]),
    );
    const identity = (offer: TicketOfferCreateV1) =>
      [
        offer.originId,
        offer.destinationId,
        new Date(offer.departureAt).toISOString(),
        offer.cabinClassCode,
        offer.carrierName.trim().replace(/\s+/g, ' ').toLowerCase(),
        offer.serviceNumber.trim().replace(/\s+/g, ' ').toLowerCase(),
        offer.supplyType ?? 'COMPANY',
      ].join('|');
    if (new Set(validated.map(identity)).size !== validated.length)
      throw new ConflictException('ویرایش لود ردیف تکراری ایجاد می‌کند.');
    const versions = new Map(
      current.map(({ id, expectedVersion }) => [id, expectedVersion]),
    );
    const ids = current.map(({ id }) => id);
    const lockedIds = [...ids].sort();
    const transactionResult = await this.database.client.$transaction(
      async (tx) => {
        const revisions = await lockTicketRevisions(
          tx,
          lockedIds,
          actor.branchIds,
        );
        const found = await tx.ticketPublishedOffer.findMany({
          where: {
            id: { in: lockedIds },
            branchId: { in: actor.branchIds },
            audit: { none: { action: 'ticket.offer.archived' } },
          },
          include: {
            capacityHolds: {
              where: liveCapacityHolds(),
            },
            tourOutboundDepartures: { select: { id: true } },
            tourReturnDepartures: { select: { id: true } },
            audit: {
              where: { action: { startsWith: loadGroupAuditPrefix } },
              orderBy: { occurredAt: 'desc' },
              take: 1,
              select: { action: true },
            },
          },
        });
        if (found.length !== ids.length)
          throw new ForbiddenException(
            'یک یا چند ردیف لود در شعبه مجاز شما پیدا نشد.',
          );
        const byId = new Map(found.map((row) => [row.id, row]));
        const rows = ids.map((id) => byId.get(id)!);
        if (rows.some((row) => row.version !== versions.get(row.id)))
          throw new ConflictException(
            'یکی از ردیف‌های لود تغییر کرده است؛ فهرست را به‌روزرسانی کنید.',
          );
        const branchIds = new Set(rows.map(({ branchId }) => branchId));
        const groupIds = new Set(
          rows
            .map((row) =>
              ticketLoadGroupId(row.createKey, row.audit?.[0]?.action),
            )
            .filter((value): value is string => Boolean(value)),
        );
        if (branchIds.size !== 1 || groupIds.size > 1)
          throw new ConflictException(
            'ردیف‌های انتخاب‌شده متعلق به یک لود واحد نیستند؛ فهرست را به‌روزرسانی کنید.',
          );
        const branchId = rows[0]!.branchId;
        const legacyGroup = groupIds.size === 0;
        const groupId = [...groupIds][0] ?? randomUUID();
        for (const offer of validated)
          await assertUniqueTicketIdentity(tx, offer, branchId, ids);

        const removed = rows.slice(validated.length);
        const blocked = removed.find(
          (row) =>
            row.capacityHolds.length ||
            row.tourOutboundDepartures.length ||
            row.tourReturnDepartures.length,
        );
        if (blocked)
          throw new ConflictException(
            'یکی از ردیف‌های حذف‌شونده رزرو ظرفیت فعال یا تور متصل دارد؛ هیچ تغییری ذخیره نشد.',
          );
        const retainedCount = Math.min(rows.length, validated.length);
        const revised: { id: string; version: number }[] = [];
        for (let index = 0; index < retainedCount; index++) {
          const row = rows[index]!;
          const result = await this.reviseInTransaction(
            tx,
            row.id,
            row.version,
            validated[index]!,
            actor,
            ids,
            revisions,
          );
          revised.push(result.data);
        }

        await syncLinkedTourDates(tx, revisions);

        if (removed.length) {
          const removedIds = removed.map(({ id }) => id);
          const sites = await tx.websitePublication.findMany({
            where: {
              branchId,
              kind: 'ticket',
              resourceId: { in: removedIds },
              enabled: true,
            },
            select: { siteCode: true },
            take: 1,
          });
          if (sites.length)
            throw new ConflictException(
              'ردیف‌های منتشرشده را از گزینهٔ حذف بلیت و با تأیید همهٔ سایت‌ها حذف کنید.',
            );
          const archived = await tx.ticketPublishedOffer.updateMany({
            where: { id: { in: removedIds } },
            data: { status: 'PAUSED', version: { increment: 1 } },
          });
          if (archived.count !== removed.length)
            throw new ConflictException(
              'یکی از ردیف‌های لود هم‌زمان تغییر کرد؛ هیچ تغییری ذخیره نشد.',
            );
          await tx.ticketOfferAudit.createMany({
            data: removed.map((row) => ({
              offerId: row.id,
              actorUserId: actor.userId,
              action: 'ticket.offer.archived',
              version: row.version + 1,
            })),
          });
        }

        const additions = validated.slice(rows.length);
        const usedIndexes = rows
          .map(({ createKey }) => Number(createKey.split(':').at(-1)))
          .filter(Number.isSafeInteger);
        const firstIndex =
          (usedIndexes.length ? Math.max(...usedIndexes) : -1) + 1;
        const createRows = additions.map((offer, offset) => {
          const createKey = `ticket-catalog:ticket-load:${groupId}:${firstIndex + offset}`;
          return {
            ...offerFields(offer),
            branchId,
            departureAt: new Date(offer.departureAt),
            arrivalAt: new Date(offer.arrivalAt),
            createdByUserId: actor.userId,
            createKey,
            fingerprint: createHash('sha256')
              .update(JSON.stringify({ branchId, ...offer }))
              .digest('hex'),
          };
        });
        if (createRows.length)
          await tx.ticketPublishedOffer.createMany({ data: createRows });
        const created = createRows.length
          ? await tx.ticketPublishedOffer.findMany({
              where: {
                createdByUserId: actor.userId,
                createKey: { in: createRows.map(({ createKey }) => createKey) },
              },
            })
          : [];
        for (const row of created) {
          const index = createRows.findIndex(
            (r) => r.createKey === row.createKey,
          );
          const routes = additions[index]?.saleRoutes;
          if (routes?.length)
            await tx.ticketOfferSaleRoute.createMany({
              data: routes.map((r) => ({ ...r, offerId: row.id })),
            });
        }
        if (created.length !== createRows.length)
          throw new ConflictException(
            'ثبت ردیف‌های جدید لود کامل نشد؛ هیچ تغییری ذخیره نشد.',
          );
        if (created.length)
          await tx.ticketOfferAudit.createMany({
            data: created.flatMap((row) => [
              {
                offerId: row.id,
                actorUserId: actor.userId,
                action: 'ticket.offer.published',
                version: row.version,
              },
              ...(legacyGroup
                ? [
                    {
                      offerId: row.id,
                      actorUserId: actor.userId,
                      action: loadGroupAuditPrefix + groupId,
                      version: row.version,
                    },
                  ]
                : []),
            ]),
          });
        if (legacyGroup && revised.length)
          await tx.ticketOfferAudit.createMany({
            data: revised.map((row) => ({
              offerId: row.id,
              actorUserId: actor.userId,
              action: loadGroupAuditPrefix + groupId,
              version: row.version,
            })),
          });
        return {
          data: {
            items: [
              ...revised,
              ...created.map(({ id, version }) => ({ id, version })),
            ],
            createdIds: created.map(({ id }) => id),
            archivedIds: removed.map(({ id }) => id),
          },
          created,
        };
      },
      { maxWait: 5_000, timeout: 30_000 },
    );
    for (const row of transactionResult.created)
      await this.purchases.ensureOfferPurchaseRequest(row);
    return { data: transactionResult.data };
  }

  private async reviseInTransaction(
    tx: Prisma.TransactionClient,
    id: string,
    expectedVersion: number,
    value: TicketOfferCreateV1,
    actor: AuthenticatedActor,
    excludedIds: readonly string[],
    revisions: TicketRevisions,
  ) {
    const row = await tx.ticketPublishedOffer.findFirst({
      where: {
        id,
        branchId: { in: actor.branchIds },
        audit: { none: { action: 'ticket.offer.archived' } },
      },
      include: {
        saleRoutes: { select: routeSelect },
        capacityAllocations: { where: { status: 'ACTIVE' } },
        capacityHolds: {
          where: liveCapacityHolds(),
        },
        tourOutboundDepartures: {
          where: { isDeleted: false },
          select: { id: true },
        },
        tourReturnDepartures: {
          where: { isDeleted: false },
          select: { id: true },
        },
        audit: {
          where: { action: { not: { startsWith: loadGroupAuditPrefix } } },
          orderBy: { occurredAt: 'desc' },
          take: 1,
          select: { action: true },
        },
      },
    });
    if (!row) throw new ForbiddenException('بلیط در شعبه مجاز شما نیست.');
    if (row.version !== expectedVersion)
      throw new ConflictException('بلیط تغییر کرده؛ فهرست را تازه کنید.');
    await assertUniqueTicketIdentity(
      tx,
      {
        ...value,
        supplyType:
          value.supplyType === undefined
            ? ((row.supplyType ?? null) as Exclude<
                TicketOfferCreateV1['supplyType'],
                undefined
              >)
            : value.supplyType,
      },
      row.branchId,
      excludedIds,
    );
    const linkedSale = row.capacityAllocations.length > 0;
    const supplyType =
      value.supplyType === undefined ? row.supplyType : value.supplyType;
    const economyBaggageKg =
      value.economyBaggageKg === undefined
        ? row.economyBaggageKg
        : value.economyBaggageKg;
    const businessBaggageKg =
      value.businessBaggageKg === undefined
        ? row.businessBaggageKg
        : value.businessBaggageKg;
    const baggageValue = (value: Prisma.Decimal | string | null | undefined) =>
      value == null ? null : new Prisma.Decimal(value).toString();
    const min =
      value.returnMinDays === undefined
        ? row.returnMinDays
        : value.returnMinDays;
    const max =
      value.returnMaxDays === undefined
        ? row.returnMaxDays
        : value.returnMaxDays;
    if (!validReturnWindow(min, max))
      throw new BadRequestException('بازه روزهای برگشت معتبر نیست.');
    const originAirportId =
      value.originAirportId === undefined
        ? row.originAirportId
        : value.originAirportId;
    const destinationAirportId =
      value.destinationAirportId === undefined
        ? row.destinationAirportId
        : value.destinationAirportId;
    const routesEqual =
      value.saleRoutes === undefined ||
      JSON.stringify(
        [...value.saleRoutes].sort((a, b) =>
          JSON.stringify(a).localeCompare(JSON.stringify(b)),
        ),
      ) ===
        JSON.stringify(
          [...(row.saleRoutes ?? [])].sort((a, b) =>
            JSON.stringify(a).localeCompare(JSON.stringify(b)),
          ),
        );
    const inventoryIdentityUnchanged =
      routesEqual &&
      (row.supplyType ?? null) === (supplyType ?? null) &&
      row.originId === value.originId &&
      row.destinationId === value.destinationId &&
      row.cabinClassCode === value.cabinClassCode;
    const committedCapacity =
      row.capacityAllocations.reduce(
        (sum, allocation) => sum + allocation.quantity,
        0,
      ) + row.capacityHolds.reduce((sum, hold) => sum + hold.quantity, 0);
    if (value.totalCapacity < committedCapacity)
      throw new ConflictException(
        'ظرفیت کل نمی‌تواند از تعداد صندلی‌های فروخته‌شده و رزروشده کمتر باشد.',
      );
    if (linkedSale && !inventoryIdentityUnchanged)
      throw new ConflictException(
        'تغییر مسیر، کلاس یا نوع تأمین بلیط فروخته‌شده نیازمند اصلاح قراردادهای متصل است.',
      );
    const flightFactsUnchanged =
      inventoryIdentityUnchanged &&
      baggageValue(row.economyBaggageKg) === baggageValue(economyBaggageKg) &&
      baggageValue(row.businessBaggageKg) === baggageValue(businessBaggageKg) &&
      (row.returnMinDays ?? null) === (min ?? null) &&
      (row.returnMaxDays ?? null) === (max ?? null) &&
      row.carrierName === value.carrierName &&
      row.serviceNumber === value.serviceNumber;
    const manifestChanged =
      value.manifestTemplateId !== undefined &&
      (value.manifestTemplateId ?? null) !== (row.manifestTemplateId ?? null);
    const capacityChanged = row.totalCapacity !== value.totalCapacity;
    const flightTimesUnchanged = () =>
      row.departureAt.getTime() === new Date(value.departureAt).getTime() &&
      row.arrivalAt.getTime() === new Date(value.arrivalAt).getTime();
    const loadDetailsOnly =
      inventoryIdentityUnchanged &&
      !capacityChanged &&
      !manifestChanged &&
      (row.originAirportId ?? null) === (originAirportId ?? null) &&
      (row.destinationAirportId ?? null) === (destinationAirportId ?? null) &&
      (value.aircraftTypeId === undefined ||
        value.aircraftTypeId === row.aircraftTypeId) &&
      (row.returnMinDays ?? null) === (min ?? null) &&
      (row.returnMaxDays ?? null) === (max ?? null) &&
      row.carrierName === value.carrierName &&
      row.serviceNumber === value.serviceNumber &&
      flightTimesUnchanged();
    const capacityOnlyRevision =
      capacityChanged &&
      !manifestChanged &&
      flightFactsUnchanged &&
      row.originAirportId === originAirportId &&
      row.destinationAirportId === destinationAirportId &&
      (value.aircraftTypeId === undefined ||
        value.aircraftTypeId === row.aircraftTypeId) &&
      flightTimesUnchanged();
    const templateOnlyRevision =
      !capacityChanged &&
      manifestChanged &&
      flightFactsUnchanged &&
      (row.originAirportId == null ||
        row.originAirportId === originAirportId) &&
      (row.destinationAirportId == null ||
        row.destinationAirportId === destinationAirportId) &&
      flightTimesUnchanged();
    if (
      !capacityOnlyRevision &&
      !templateOnlyRevision &&
      !loadDetailsOnly &&
      row.capacityHolds.length
    )
      throw new ConflictException(
        'رزرو ظرفیت فعال بلیط باید ابتدا تعیین تکلیف شود.',
      );
    if (
      !flightTimesUnchanged() ||
      row.originId !== value.originId ||
      row.destinationId !== value.destinationId ||
      (row.supplyType ?? null) !== (supplyType ?? null) ||
      (row.returnMinDays ?? null) !== (min ?? null) ||
      (row.returnMaxDays ?? null) !== (max ?? null)
    ) {
      revisions.previousArrivals.set(id, row.arrivalAt);
      for (const tour of [
        ...row.tourOutboundDepartures,
        ...row.tourReturnDepartures,
      ])
        revisions.affected.add(tour.id);
    }
    const updated = await tx.ticketPublishedOffer.update({
      where: { id },
      data: {
        ...offerFields(value),
        ...(value.saleRoutes === undefined ||
        capacityOnlyRevision ||
        loadDetailsOnly
          ? {}
          : { saleRoutes: { deleteMany: {}, create: [...value.saleRoutes] } }),
        originAirportId,
        destinationAirportId,
        supplyType,
        economyBaggageKg,
        businessBaggageKg,
        returnMinDays: min,
        returnMaxDays: max,
        manifestTemplateId:
          value.manifestTemplateId === undefined
            ? row.manifestTemplateId
            : value.manifestTemplateId,
        departureAt: new Date(value.departureAt),
        arrivalAt: new Date(value.arrivalAt),
        fingerprint: createHash('sha256')
          .update(JSON.stringify({ branchId: row.branchId, ...value }))
          .digest('hex'),
        version: { increment: 1 },
        ...(new Date(value.departureAt) > new Date() &&
        (row.status === 'EXPIRED' ||
          (row.status === 'PAUSED' &&
            row.audit[0]?.action === 'ticket.offer.expired'))
          ? { status: 'ACTIVE' }
          : {}),
      },
    });
    await tx.ticketOfferAudit.create({
      data: {
        offerId: id,
        actorUserId: actor.userId,
        action: 'ticket.offer.revised',
        version: updated.version,
      },
    });
    return { data: { id, version: updated.version } };
  }

  /** Public module service; caller supplies the contract's authorized branch. This is revalidation, not a capacity hold. */
  async revalidate(
    offerIds: readonly string[],
    branchId: string,
    selections: readonly SalesTicketSelectionInput[] = [],
  ) {
    const available = await this.database.client.ticketPublishedOffer.findMany({
      include: { saleRoutes: { select: routeSelect } },
      where: {
        id: { in: [...offerIds] },
        branchId,
        status: 'ACTIVE',
        totalCapacity: { gt: 0 },
      },
    });
    const found = new Set(
      available
        .filter((offer) =>
          selections
            .filter((selection) => selection.offerId === offer.id)
            .every(
              (selection) =>
                ticketOfferMatchesRoute(offer, selection) &&
                new Date(selection.departureAt).getTime() ===
                  offer.departureAt.getTime() &&
                new Date(selection.arrivalAt).getTime() ===
                  offer.arrivalAt.getTime() &&
                selection.cabinClassCode === offer.cabinClassCode &&
                selection.carrierNameSnapshot === offer.carrierName &&
                selection.serviceNumberSnapshot === offer.serviceNumber,
            ),
        )
        .map(({ id }) => id),
    );
    const outbound = available.find(
      (offer) =>
        offer.id ===
        selections.find((s) => s.direction === 'OUTBOUND')?.offerId,
    );
    const returning = available.find(
      (offer) =>
        offer.id === selections.find((s) => s.direction === 'RETURN')?.offerId,
    );
    if (
      outbound &&
      returning &&
      (!selectedRoutesReverse(selections) ||
        !eligibleTicketReturn(outbound, returning))
    )
      found.delete(returning.id);
    const unavailableOfferIds = offerIds.filter((id) => !found.has(id));
    return { available: unavailableOfferIds.length === 0, unavailableOfferIds };
  }

  /** Public boundary: replace capacity in the same transaction as the Sales amendment. */
  async amend(
    tx: Prisma.TransactionClient,
    selections: readonly SalesTicketSelectionInput[],
    branchId: string,
    contractId: string,
    seatCount: number,
    counts?: Readonly<Record<string, number>>,
  ) {
    if (
      !Number.isInteger(seatCount) ||
      seatCount < 0 ||
      (selections.length > 0 && seatCount < 1) ||
      selections.length > 2 ||
      new Set(selections.map((s) => s.direction)).size !== selections.length ||
      new Set(selections.map((s) => s.offerId)).size !== selections.length
    )
      throw new BadRequestException('تعداد مسافر یا انتخاب بلیت معتبر نیست.');
    if (
      counts &&
      selections.some(
        (s) =>
          !Number.isSafeInteger(counts[s.serviceClientKey]) ||
          counts[s.serviceClientKey]! < 1,
      )
    )
      throw new BadRequestException('Invalid service seat count');
    const existing = await tx.ticketOfferCapacityAllocation.findMany({
      where: { contractId },
    });
    const ids = [
      ...new Set([
        ...existing.map((a) => a.offerId),
        ...selections.map((s) => s.offerId),
      ]),
    ].sort();
    if (ids.length)
      await tx.$queryRaw(
        Prisma.sql`SELECT "id" FROM "TicketPublishedOffer" WHERE "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`,
      );
    const offers = await tx.ticketPublishedOffer.findMany({
      where: { id: { in: ids }, branchId },
      include: {
        saleRoutes: { select: routeSelect },
        capacityAllocations: { where: { status: 'ACTIVE' } },
        capacityHolds: {
          where: liveCapacityHolds(),
        },
      },
    });
    for (const selection of selections) {
      const quantity = counts?.[selection.serviceClientKey] ?? seatCount;
      const offer = offers.find((o) => o.id === selection.offerId);
      const previous = existing.find(
        (a) => a.direction === selection.direction && a.status === 'ACTIVE',
      );
      const unchanged =
        previous?.offerId === selection.offerId &&
        previous.quantity === quantity;
      if (
        !offer ||
        (!unchanged && offer.status !== 'ACTIVE') ||
        !ticketOfferMatchesRoute(offer, selection) ||
        new Date(selection.departureAt).getTime() !==
          offer.departureAt.getTime() ||
        new Date(selection.arrivalAt).getTime() !== offer.arrivalAt.getTime() ||
        selection.cabinClassCode !== offer.cabinClassCode ||
        selection.carrierNameSnapshot !== offer.carrierName ||
        selection.serviceNumberSnapshot !== offer.serviceNumber
      )
        throw new ConflictException(
          'بلیط انتخاب‌شده تغییر کرده یا قابل رزرو نیست.',
        );
      const used =
        offer.capacityAllocations
          .filter((a) => a.contractId !== contractId)
          .reduce((n, a) => n + a.quantity, 0) +
        offer.capacityHolds.reduce((n, h) => n + h.quantity, 0);
      if (!unchanged && offer.totalCapacity - used < quantity)
        throw new ConflictException(
          'ظرفیت باقی‌مانده برای این تعداد نفر کافی نیست.',
        );
    }
    const outbound = selections.find((s) => s.direction === 'OUTBOUND');
    const returning = selections.find((s) => s.direction === 'RETURN');
    if (
      returning &&
      outbound &&
      (returning.originId !== outbound.destinationId ||
        returning.destinationId !== outbound.originId ||
        new Date(returning.departureAt) <= new Date(outbound.arrivalAt))
    )
      throw new BadRequestException('مسیر یا تاریخ بلیت برگشت معتبر نیست.');
    const outboundOffer = offers.find((o) => o.id === outbound?.offerId);
    const returnOffer = offers.find((o) => o.id === returning?.offerId);
    if (
      outboundOffer &&
      returnOffer &&
      !eligibleTicketReturn(outboundOffer, returnOffer)
    )
      throw new BadRequestException('مسیر یا تاریخ بلیت برگشت معتبر نیست.');
    await tx.ticketOfferCapacityAllocation.updateMany({
      where: {
        contractId,
        status: 'ACTIVE',
        direction: { notIn: selections.map((s) => s.direction) },
      },
      data: { status: 'RELEASED', releasedAt: new Date() },
    });
    for (const selection of selections)
      await tx.ticketOfferCapacityAllocation.upsert({
        where: {
          contractId_direction: { contractId, direction: selection.direction },
        },
        create: {
          contractId,
          direction: selection.direction,
          offerId: selection.offerId,
          quantity: counts?.[selection.serviceClientKey] ?? seatCount,
        },
        update: {
          offerId: selection.offerId,
          quantity: counts?.[selection.serviceClientKey] ?? seatCount,
          status: 'ACTIVE',
          releasedAt: null,
        },
      });
  }

  /** Atomically reserves one seat per non-infant passenger for every selected direction. */
  async reserve(
    selections: readonly SalesTicketSelectionInput[],
    branchId: string,
    contractId: string,
    seatCount: number,
    expectedTicketTotals?: Readonly<
      Record<
        string,
        {
          amount: string;
          currencyCode: string;
          salePriceTargetId?: string;
          passengerCounts?: {
            adults: number;
            children: number;
            infants: number;
          };
        }
      >
    >,
    counts?: Readonly<Record<string, number>>,
    tourDepartureId?: string,
    outerTransaction?: Prisma.TransactionClient,
  ) {
    if (
      counts &&
      selections.some(
        (s) =>
          !Number.isSafeInteger(counts[s.serviceClientKey]) ||
          counts[s.serviceClientKey]! < 1 ||
          counts[s.serviceClientKey]! > 100000,
      )
    )
      throw new BadRequestException('Invalid service seat count');
    if (!selections.length)
      return {
        available: true,
        unavailableOfferIds: [] as string[],
        createdAllocationIds: [] as string[],
      };
    const validation = Joi.object({
      branchId: uuid.required(),
      contractId: uuid.required(),
      seatCount: Joi.number().integer().min(1).max(100000).required(),
      selections: Joi.array()
        .items(
          Joi.object({
            offerId: uuid.required(),
            direction: Joi.string().valid('OUTBOUND', 'RETURN').required(),
          }).unknown(true),
        )
        .min(1)
        .max(2)
        .required(),
    }).validate(
      { branchId, contractId, seatCount, selections },
      { convert: false },
    );
    if (validation.error)
      throw new BadRequestException('تعداد مسافر یا انتخاب بلیت معتبر نیست.');
    if (
      new Set(selections.map(({ direction }) => direction)).size !==
      selections.length
    )
      throw new BadRequestException('برای هر جهت فقط یک بلیت قابل رزرو است.');

    const reserve = async (transaction: Prisma.TransactionClient) => {
      if (tourDepartureId) {
        await transaction.$queryRaw(
          Prisma.sql`SELECT "id" FROM "TourDeparture" WHERE "id" = ${tourDepartureId}::uuid FOR UPDATE`,
        );
        const departure = await transaction.tourDeparture.findFirst({
          where: { id: tourDepartureId, branchId, isActive: true },
        });
        const expected = departure
          ? [
              departure.outboundOfferId,
              ...(departure.returnOfferId ? [departure.returnOfferId] : []),
            ]
          : [];
        if (
          !departure ||
          selections.length !== expected.length ||
          selections.some((s) => !expected.includes(s.offerId))
        )
          throw new ConflictException('فروش این نوبت متوقف شده است.');
      }
      const offerIds = [
        ...new Set(selections.map(({ offerId }) => offerId)),
      ].sort();
      await transaction.$queryRaw(
        Prisma.sql`SELECT "id" FROM "TicketPublishedOffer" WHERE "id" IN (${Prisma.join(
          offerIds,
        )}) ORDER BY "id" FOR UPDATE`,
      );
      const offers = await transaction.ticketPublishedOffer.findMany({
        where: {
          id: { in: offerIds },
          branchId,
          status: 'ACTIVE',
        },
        include: {
          saleRoutes: { select: routeSelect },
          capacityAllocations: {
            where: { status: 'ACTIVE' },
            select: { contractId: true, direction: true, quantity: true },
          },
          capacityHolds: {
            where: {
              OR: [liveCapacityHolds(), { checkoutContractId: contractId }],
            },
            select: {
              id: true,
              quantity: true,
              status: true,
              expiresAt: true,
              paymentPendingAt: true,
              checkoutContractId: true,
              checkoutQuoteFingerprint: true,
            },
          },
        },
      });
      const ownHolds = new Map(
        offers.flatMap((offer) =>
          offer.capacityHolds
            .filter((h) => h.checkoutContractId === contractId)
            .map((h) => [offer.id, h] as const),
        ),
      );
      // The owning lease is converted, not added to the inventory demand a second time.
      for (const offer of offers)
        offer.capacityHolds = offer.capacityHolds.filter(
          (h) => h.checkoutContractId !== contractId,
        );
      const byId = new Map(offers.map((offer) => [offer.id, offer]));
      const existing = await transaction.ticketOfferCapacityAllocation.findMany(
        {
          where: { contractId },
        },
      );
      const existingByDirection = new Map(
        existing.map((allocation) => [allocation.direction, allocation]),
      );
      if (
        ownHolds.size &&
        (ownHolds.size !== selections.length ||
          selections.some((selection) => {
            const hold = ownHolds.get(selection.offerId);
            const allocation = existingByDirection.get(selection.direction);
            if (
              !hold ||
              hold.quantity !==
                (counts?.[selection.serviceClientKey] ?? seatCount)
            )
              return true;
            if (
              !allocation &&
              (!checkoutHoldIsLive(hold, new Date()) || !hold.paymentPendingAt)
            )
              return true;
            const quoted = expectedTicketTotals?.[selection.serviceClientKey];
            return (
              quoted !== undefined &&
              hold.checkoutQuoteFingerprint !== checkoutQuoteFingerprint(quoted)
            );
          }))
      )
        throw new ConflictException('رزرو پرداخت با قرارداد مطابقت ندارد.');
      const unavailableOfferIds = selections
        .filter((selection) => {
          const quantity = counts?.[selection.serviceClientKey] ?? seatCount;
          const offer = byId.get(selection.offerId);
          const replay = existingByDirection.get(selection.direction);
          if (
            !offer ||
            (expectedTicketTotals?.[selection.serviceClientKey]
              ?.salePriceTargetId &&
              offer.departureAt <= new Date())
          )
            return true;
          if (replay)
            return (
              replay.status !== 'ACTIVE' ||
              replay.offerId !== offer.id ||
              replay.quantity !== quantity ||
              !ticketOfferMatchesRoute(offer, selection) ||
              selection.cabinClassCode !== offer.cabinClassCode ||
              selection.carrierNameSnapshot !== offer.carrierName ||
              selection.serviceNumberSnapshot !== offer.serviceNumber
            );
          if (
            !ticketOfferMatchesRoute(offer, selection) ||
            new Date(selection.departureAt).getTime() !==
              offer.departureAt.getTime() ||
            new Date(selection.arrivalAt).getTime() !==
              offer.arrivalAt.getTime() ||
            selection.cabinClassCode !== offer.cabinClassCode ||
            selection.carrierNameSnapshot !== offer.carrierName ||
            selection.serviceNumberSnapshot !== offer.serviceNumber
          )
            return true;
          const allocated =
            offer.capacityAllocations.reduce(
              (sum, allocation) => sum + allocation.quantity,
              0,
            ) +
            offer.capacityHolds.reduce((sum, hold) => sum + hold.quantity, 0);
          return offer.totalCapacity - allocated < quantity;
        })
        .map(({ offerId }) => offerId);
      const outbound = byId.get(
        selections.find((s) => s.direction === 'OUTBOUND')?.offerId ?? '',
      );
      const returning = byId.get(
        selections.find((s) => s.direction === 'RETURN')?.offerId ?? '',
      );
      if (
        outbound &&
        returning &&
        (!selectedRoutesReverse(selections) ||
          !eligibleTicketReturn(outbound, returning)) &&
        !unavailableOfferIds.includes(returning.id)
      )
        unavailableOfferIds.push(returning.id);
      if (unavailableOfferIds.length)
        return {
          available: false,
          unavailableOfferIds,
          createdAllocationIds: [] as string[],
        };
      if (expectedTicketTotals && ownHolds.size === 0) {
        const quoted = (selection: SalesTicketSelectionInput) =>
          expectedTicketTotals[selection.serviceClientKey];
        const verify = (
          tiers: readonly { seatCount: number; amount: Prisma.Decimal }[],
          currencyCode: string,
          commissionPercent: Prisma.Decimal | undefined,
          consumed: number,
          selection: SalesTicketSelectionInput,
          half?: 'OUTBOUND' | 'RETURN',
          ageFare?: {
            amount: Prisma.Decimal;
            childAmount?: Prisma.Decimal | null;
            infantAmount?: Prisma.Decimal | null;
          },
        ) => {
          if (!tiers.length) return;
          if (commissionPercent?.eq(100))
            throw new ConflictException('نرخ مرجع پرواز تغییر کرده است.');
          const current = quoted(selection);
          if (!current)
            throw new ConflictException(
              'قیمت پله‌ای بلیت در قرارداد ثبت نشده است؛ قرارداد را تازه کنید.',
            );
          const quantity = counts?.[selection.serviceClientKey] ?? seatCount;
          if (
            current.passengerCounts &&
            current.passengerCounts.adults +
              current.passengerCounts.children !==
              quantity
          )
            throw new ConflictException('ترکیب مسافران تغییر کرده است.');
          let first = 0;
          let units = 0n;
          for (const tier of tiers) {
            const count = Math.max(
              0,
              Math.min(consumed + quantity, first + tier.seatCount) -
                Math.max(consumed, first),
            );
            const net = commissionPercent
              ? commissionAmount(
                  tier.amount.toString(),
                  commissionPercent.toString(),
                )
              : tier.amount.toString();
            units += moneyUnits(net) * BigInt(count);
            first += tier.seatCount;
          }
          if (consumed + quantity > first)
            throw new ConflictException({
              code: 'TICKET_CAPACITY_INSUFFICIENT',
              message: 'ظرفیت پله‌های قیمت کافی نیست؛ فهرست را تازه کنید.',
            });
          if (current.passengerCounts && ageFare) {
            const net = (v: Prisma.Decimal) =>
              commissionPercent
                ? commissionAmount(v.toString(), commissionPercent.toString())
                : v.toString();
            units = moneyUnits(
              ageFareTotal(
                {
                  amount: net(ageFare.amount),
                  childAmount:
                    ageFare.childAmount == null
                      ? null
                      : net(ageFare.childAmount),
                  infantAmount:
                    ageFare.infantAmount == null
                      ? null
                      : net(ageFare.infantAmount),
                  tiers: tiers.map((t) => ({
                    seatCount: t.seatCount,
                    amount: net(t.amount),
                  })),
                },
                current.passengerCounts,
                consumed,
              ).toFixed(4),
            );
          }
          // Website checkout quotes at two decimals; split the outbound half down,
          // then round the remaining half, exactly as websiteFlightQuotes does.
          const targetQuote = current.salePriceTargetId !== undefined;
          const firstHalf = targetQuote ? (units / 200n) * 100n : units / 2n;
          const rawUnits =
            half === 'OUTBOUND'
              ? firstHalf
              : half === 'RETURN'
                ? units - firstHalf
                : units;
          const expectedUnits =
            targetQuote && half !== 'OUTBOUND'
              ? ((rawUnits + 50n) / 100n) * 100n
              : rawUnits;
          if (
            current.currencyCode !== currencyCode ||
            moneyUnits(current.amount) !== expectedUnits
          )
            throw new ConflictException(
              'قیمت صندلی‌ها تغییر کرده است؛ قیمت قرارداد را تازه کنید.',
            );
        };
        const targets = new Set(
          selections.map((s) => quoted(s)?.salePriceTargetId ?? null),
        );
        if (targets.size !== 1)
          throw new ConflictException('نرخ مرجع پرواز تغییر کرده است.');
        const salePriceTargetId = [...targets][0] ?? null;
        if (
          salePriceTargetId &&
          !(await transaction.ticketSalePriceTarget.findFirst({
            where: { id: salePriceTargetId, branchId, isActive: true },
            select: { id: true },
          }))
        )
          throw new ConflictException('نرخ مرجع پرواز تغییر کرده است.');
        const pairPrice =
          outbound && returning
            ? await transaction.ticketOfferRoundTripSalePrice.findFirst({
                where: {
                  outboundOfferId: outbound.id,
                  returnOfferId: returning.id,
                },
                orderBy: { revision: 'desc' },
                include: { tiers: { orderBy: { tierIndex: 'asc' } } },
              })
            : null;
        const pairCommission =
          pairPrice && outbound && returning
            ? await transaction.ticketSaleCommissionRevision.findFirst({
                where: {
                  offerId: outbound.id,
                  returnOfferId: returning.id,
                  salePriceTargetId,
                },
                orderBy: { revision: 'desc' },
              })
            : null;
        // A raw pair base is not a saved target fare. Match the public projection's
        // standalone fallback when that destination has no visible paired rate.
        if (
          pairPrice &&
          !pairPrice.isCleared &&
          outbound &&
          returning &&
          (!salePriceTargetId ||
            (pairCommission && pairCommission.percent.lt(100)))
        ) {
          const commission = pairCommission;
          const consumed = Math.max(
            ...[outbound, returning].map(
              (offer) =>
                offer.capacityAllocations.reduce(
                  (sum, allocation) => sum + allocation.quantity,
                  0,
                ) +
                offer.capacityHolds.reduce(
                  (sum, hold) => sum + hold.quantity,
                  0,
                ),
            ),
          );
          for (const selection of selections)
            verify(
              pairPrice.tiers.length
                ? pairPrice.tiers
                : salePriceTargetId ||
                    pairPrice.childAmount != null ||
                    pairPrice.infantAmount != null
                  ? [
                      {
                        seatCount: Number.MAX_SAFE_INTEGER,
                        amount: pairPrice.amount,
                      },
                    ]
                  : [],
              pairPrice.currencyCode,
              commission?.percent,
              consumed,
              selection,
              selection.direction,
              pairPrice,
            );
        } else {
          for (const selection of selections) {
            const offer = byId.get(selection.offerId)!;
            const fare =
              await transaction.ticketOfferStandaloneSalePrice.findFirst({
                where: { offerId: offer.id, salePriceTargetId: null },
                orderBy: { revision: 'desc' },
                include: { tiers: { orderBy: { tierIndex: 'asc' } } },
              });
            if (!fare || fare.isCleared) {
              if (salePriceTargetId)
                throw new ConflictException('نرخ مرجع پرواز تغییر کرده است.');
              continue;
            }
            const commission =
              await transaction.ticketSaleCommissionRevision.findFirst({
                where: {
                  offerId: offer.id,
                  returnOfferId: null,
                  salePriceTargetId,
                },
                orderBy: { revision: 'desc' },
              });
            if (salePriceTargetId && !commission)
              throw new ConflictException('نرخ مرجع پرواز تغییر کرده است.');
            const consumed =
              offer.capacityAllocations.reduce(
                (sum, allocation) => sum + allocation.quantity,
                0,
              ) +
              offer.capacityHolds.reduce((sum, hold) => sum + hold.quantity, 0);
            verify(
              fare.tiers.length
                ? fare.tiers
                : salePriceTargetId ||
                    fare.childAmount != null ||
                    fare.infantAmount != null
                  ? [
                      {
                        seatCount: Number.MAX_SAFE_INTEGER,
                        amount: fare.amount,
                      },
                    ]
                  : [],
              fare.currencyCode,
              commission?.percent,
              consumed,
              selection,
              undefined,
              fare,
            );
          }
        }
      }
      const createdAllocationIds: string[] = [];
      for (const selection of selections) {
        if (existingByDirection.has(selection.direction)) continue;
        const created = await transaction.ticketOfferCapacityAllocation.create({
          data: {
            offerId: selection.offerId,
            contractId,
            direction: selection.direction,
            quantity: counts?.[selection.serviceClientKey] ?? seatCount,
          },
          select: { id: true },
        });
        createdAllocationIds.push(created.id);
      }
      if (ownHolds.size)
        await transaction.ticketOfferCapacityHold.updateMany({
          where: {
            id: { in: [...ownHolds.values()].map((h) => h.id) },
            checkoutContractId: contractId,
            status: 'ACTIVE',
          },
          data: { status: 'CONSUMED', releasedAt: new Date() },
        });
      return { available: true, unavailableOfferIds: [], createdAllocationIds };
    };
    return outerTransaction
      ? reserve(outerTransaction)
      : this.database.client.$transaction(reserve);
  }

  async holdTemporary(
    offerId: string,
    input: CapacityHoldInput,
    actor: AuthenticatedActor,
    branchId?: string,
    key?: string,
  ) {
    this.require(actor, 'ticket_catalog.manage');
    if (
      !uuid.validate(offerId).error &&
      branchId &&
      actor.branchIds.includes(branchId) &&
      key?.trim() &&
      key.length <= 160
    ) {
      // Valid envelope; detailed input validation and transaction follow.
    } else throw new ForbiddenException('شعبه یا کلید درخواست معتبر لازم است.');
    const validation = capacityHoldSchema.validate(input, { convert: false });
    if (validation.error)
      throw new BadRequestException('تعداد یا زمان انقضای رزرو معتبر نیست.');
    const value = validation.value as CapacityHoldInput;
    const expiresAt = new Date(value.expiresAt);
    const now = new Date();
    if (
      expiresAt <= now ||
      expiresAt.getTime() > now.getTime() + 30 * 86_400_000
    )
      throw new BadRequestException(
        'انقضای رزرو باید حداکثر تا ۳۰ روز آینده باشد.',
      );
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          offerId,
          branchId,
          quantity: value.quantity,
          expiresAt: expiresAt.toISOString(),
          ...(value.requesterName
            ? { requesterName: value.requesterName }
            : {}),
        }),
      )
      .digest('hex');
    return this.database.client.$transaction(async (transaction) => {
      const replay = await transaction.ticketOfferCapacityHold.findUnique({
        where: {
          createdByUserId_idempotencyKey: {
            createdByUserId: actor.userId,
            idempotencyKey: key!,
          },
        },
      });
      if (replay) {
        if (replay.fingerprint !== fingerprint)
          throw new ConflictException(
            'کلید درخواست قبلاً با اطلاعات متفاوت استفاده شده است.',
          );
        return {
          data: {
            id: replay.id,
            quantity: replay.quantity,
            expiresAt: replay.expiresAt.toISOString(),
            status: replay.status,
          },
        };
      }
      await transaction.ticketOfferCapacityHold.updateMany({
        where: {
          offerId,
          status: 'ACTIVE',
          paymentPendingAt: null,
          expiresAt: { lte: now },
        },
        data: { status: 'EXPIRED', releasedAt: now },
      });
      await transaction.$queryRaw(
        Prisma.sql`SELECT "id" FROM "TicketPublishedOffer" WHERE "id" = ${offerId} FOR UPDATE`,
      );
      const offer = await transaction.ticketPublishedOffer.findFirst({
        where: {
          id: offerId,
          branchId,
          status: 'ACTIVE',
        },
        include: {
          saleRoutes: { select: routeSelect },
          capacityAllocations: {
            where: { status: 'ACTIVE' },
            select: { quantity: true },
          },
          capacityHolds: {
            where: liveCapacityHolds(now),
            select: { quantity: true },
          },
        },
      });
      if (!offer) throw new BadRequestException('بلیط قابل رزرو نیست.');
      const used =
        offer.capacityAllocations.reduce(
          (sum, item) => sum + item.quantity,
          0,
        ) + offer.capacityHolds.reduce((sum, item) => sum + item.quantity, 0);
      if (offer.totalCapacity - used < value.quantity)
        throw new ConflictException(
          'ظرفیت باقی‌مانده برای این تعداد نفر کافی نیست.',
        );
      const hold = await transaction.ticketOfferCapacityHold.create({
        data: {
          offerId,
          branchId: branchId!,
          quantity: value.quantity,
          requesterName: value.requesterName ?? null,
          expiresAt,
          createdByUserId: actor.userId,
          idempotencyKey: key!,
          fingerprint,
        },
      });
      return {
        data: {
          id: hold.id,
          quantity: hold.quantity,
          expiresAt: hold.expiresAt.toISOString(),
          status: hold.status,
        },
      };
    });
  }
  async release(allocationIds: readonly string[]) {
    if (!allocationIds.length) return;
    // Sales confirmation compensation must not free seats already paid for.
    // A retry reuses this allocation; explicit contract cancellation uses releaseContract.
    const allocations =
      await this.database.client.ticketOfferCapacityAllocation.findMany({
        where: { id: { in: [...allocationIds] }, status: 'ACTIVE' },
        select: { id: true, contractId: true, offerId: true },
      });
    const paidHolds =
      await this.database.client.ticketOfferCapacityHold.findMany({
        where: {
          status: 'CONSUMED',
          checkoutSessionId: { not: null },
          paymentPendingAt: { not: null },
          checkoutContractId: { in: allocations.map((row) => row.contractId) },
        },
        select: { checkoutContractId: true, offerId: true },
      });
    const releasable = allocations
      .filter(
        (row) =>
          !paidHolds.some(
            (hold) =>
              hold.checkoutContractId === row.contractId &&
              hold.offerId === row.offerId,
          ),
      )
      .map((row) => row.id);
    if (!releasable.length) return;
    await this.database.client.ticketOfferCapacityAllocation.updateMany({
      where: { id: { in: releasable }, status: 'ACTIVE' },
      data: { status: 'RELEASED', releasedAt: new Date() },
    });
  }
  restoreContract(
    tx: Prisma.TransactionClient,
    contractId: string,
    branchId: string,
    selections: readonly SalesTicketSelectionInput[],
  ) {
    return restoreContractCapacity(tx, contractId, branchId, selections);
  }
  async releaseContract(contractId: string, tx?: Prisma.TransactionClient) {
    await (tx ?? this.database.client).ticketOfferCapacityAllocation.updateMany(
      {
        where: { contractId, status: 'ACTIVE' },
        data: { status: 'RELEASED', releasedAt: new Date() },
      },
    );
  }
}
