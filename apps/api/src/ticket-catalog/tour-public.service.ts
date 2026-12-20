import { liveCapacityHolds } from './live-capacity-holds';
import { tourDestinationIds } from '@nora/contracts';
import { validatePricePeriods } from './tour-policy';
import { createHash, randomUUID } from 'node:crypto';
import { canSelectForWorkflow } from '../common/workflow-selection.policy';
import { eligibleTicketReturn } from '@nora/contracts';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  TicketOfferV1,
  TourDepartureV1,
  TourPackageV1,
  TourPackageInputV1,
  SalesContractCreateRequest,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import {
  publishedSites,
  removeSitePublication,
} from '../site-commerce/site-deletion';
import { DatabaseService } from '../database/database.service';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';
import { validateTourDeparture, validateTourPackage } from './tour-policy';
import { DocumentsService } from '../documents/documents.service';
import { ProcurementPublicService } from '../procurement/procurement-public.service';

const included = () =>
  ({
    package: true,
    outboundOffer: {
      include: {
        capacityAllocations: { where: { status: 'ACTIVE' } },
        capacityHolds: { where: liveCapacityHolds() },
      },
    },
    returnOffer: {
      include: {
        capacityAllocations: { where: { status: 'ACTIVE' } },
        capacityHolds: { where: liveCapacityHolds() },
      },
    },
  }) as const;
type PackageRow = Prisma.TourPackageGetPayload<object>;
type DepartureRow = Prisma.TourDepartureGetPayload<{
  include: ReturnType<typeof included>;
}>;
type OfferRow = DepartureRow['outboundOffer'];

function packageView(row: PackageRow): TourPackageV1 {
  return {
    ...(row.definition as unknown as TourPackageInputV1),
    id: row.id,
    version: row.version,
    branchId: row.branchId,
    createdAt: row.createdAt.toISOString(),
  };
}
function offerView(row: OfferRow): TicketOfferV1 {
  return {
    ...(row.supplyType
      ? {
          supplyType: row.supplyType as NonNullable<
            TicketOfferV1['supplyType']
          >,
        }
      : {}),
    originAirportId: row.originAirportId,
    destinationAirportId: row.destinationAirportId,
    aircraftTypeId: row.aircraftTypeId,
    economyBaggageKg: row.economyBaggageKg?.toString() ?? null,
    businessBaggageKg: row.businessBaggageKg?.toString() ?? null,
    manifestTemplateId: row.manifestTemplateId,
    returnMinDays: row.returnMinDays ?? null,
    returnMaxDays: row.returnMaxDays ?? null,
    id: row.id,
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
      row.status === 'ACTIVE' && row.departureAt > new Date()
        ? Math.max(
            0,
            row.totalCapacity -
              (row.capacityHolds ?? []).reduce((n, h) => n + h.quantity, 0) -
              row.capacityAllocations.reduce(
                (sum, item) => sum + item.quantity,
                0,
              ),
          )
        : 0,
    status: row.status as TicketOfferV1['status'],
  };
}
function departureView(row: DepartureRow): TourDepartureV1 {
  const outbound = offerView(row.outboundOffer);
  const returning = row.returnOffer ? offerView(row.returnOffer) : undefined;
  return {
    ...(row.priceGroupId ? { priceGroupId: row.priceGroupId } : {}),
    isActive: row.isActive !== false,
    isDeleted: row.isDeleted === true,
    salesVersion: row.salesVersion ?? 1,
    id: row.id,
    version: row.version,
    branchId: row.branchId,
    packageId: row.packageId,
    packageVersion: row.packageVersion,
    package: packageView(row.package),
    startsOn: row.startsOn.toISOString().slice(0, 10),
    endsOn: row.endsOn.toISOString().slice(0, 10),
    outboundOfferId: outbound.id,
    ...(returning ? { returnOfferId: returning.id, returning } : {}),
    outbound,
    remainingCapacity:
      row.isActive === false
        ? 0
        : Math.min(
            outbound.remainingCapacity,
            returning?.remainingCapacity ?? outbound.remainingCapacity,
          ),
  };
}
function fingerprint(branchId: string, input: unknown) {
  return createHash('sha256')
    .update(JSON.stringify({ branchId, input }))
    .digest('hex');
}

@Injectable()
export class TourPublicService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(MasterTravelDirectory)
    private readonly references: MasterTravelDirectory,
    @Inject(DocumentsService) private readonly documents?: DocumentsService,
    @Inject(ProcurementPublicService)
    private readonly purchases?: ProcurementPublicService,
  ) {}

  private authorize(
    actor: AuthenticatedActor,
    manage = false,
    branchId?: string,
  ) {
    const canManageTours = actor.permissions.some((permission) =>
      ['ticket_catalog.manage', 'ticket_catalog.tours.manage'].includes(
        permission,
      ),
    );
    const canReadTours =
      canManageTours || actor.permissions.includes('ticket_catalog.read');
    if (
      !(manage ? canManageTours : canReadTours) ||
      (branchId && !actor.branchIds.includes(branchId))
    )
      throw new ForbiddenException(
        'مجوز دسترسی به تور در این شعبه وجود ندارد.',
      );
  }
  private command(
    actor: AuthenticatedActor,
    branchId?: string,
    key?: string,
    packageManagement = false,
  ): asserts branchId is string {
    if (
      !packageManagement ||
      !canSelectForWorkflow(actor, 'package-management') ||
      (branchId && !actor.branchIds.includes(branchId))
    )
      this.authorize(actor, true, branchId);
    if (!branchId || !key?.trim() || key.length > 160)
      throw new BadRequestException('شعبه و شناسه درخواست لازم است.');
  }

  async packages(actor: AuthenticatedActor) {
    if (!canSelectForWorkflow(actor, 'package-management'))
      this.authorize(actor);
    const rows = await this.database.client.tourPackage.findMany({
      where: { branchId: { in: actor.branchIds }, archivedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return { version: 1 as const, data: rows.map(packageView) };
  }
  /** Public Sales boundary. Stored offer IDs feed the existing atomic reservation ledger. */
  async assertSalesSelection(
    input: SalesContractCreateRequest,
    branchId: string,
    validatedPublishedHotelId?: string,
  ) {
    const links = input.services.filter(
      (service) => service.metadata?.tourDepartureId !== undefined,
    );
    if (!links.length) return;
    if (links.length !== 1 || links[0]!.kind !== 'FLIGHT')
      throw new BadRequestException('مرجع نوبت تور نامعتبر است.');
    const meta = links[0]!.metadata!;
    if (
      typeof meta.tourDepartureId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        meta.tourDepartureId,
      )
    )
      throw new BadRequestException('شناسه نوبت تور معتبر نیست.');
    const row = await this.database.client.tourDeparture.findFirst({
      where: { id: meta.tourDepartureId, branchId },
      include: included(),
    });
    if (!row)
      throw new BadRequestException('نوبت تور در شعبه قرارداد یافت نشد.');
    if (row.isActive === false || row.isDeleted === true)
      throw new ConflictException('فروش این نوبت متوقف شده است.');
    if (packageView(row.package).publicationStatus === 'DRAFT')
      throw new ConflictException('فروش این نوبت متوقف شده است.');
    const tour = departureView(row);
    if (
      meta.tourDepartureVersion !== tour.version ||
      input.originId !== tour.package.originId ||
      input.destinationId !== tour.package.destinationId
    )
      throw new ConflictException(
        'مسیر یا نسخه تور تغییر کرده؛ تور را دوباره انتخاب کنید.',
      );
    const expected = [
      tour.outboundOfferId,
      ...(tour.returnOfferId ? [tour.returnOfferId] : []),
    ];
    const actual =
      input.ticketSelections?.map((ticket) => ticket.offerId) ?? [];
    if (
      actual.length !== expected.length ||
      expected.some((id) => !actual.includes(id))
    )
      throw new BadRequestException(
        'بلیت‌های قرارداد باید همان بلیت‌های نوبت تور باشند؛ برای فروش مستقل انتخاب تور را بردارید.',
      );
    if (
      tour.priceGroupId &&
      (!input.hotelSelection ||
        validatedPublishedHotelId !== input.hotelSelection.hotelId)
    )
      throw new BadRequestException('قیمت فروش معتبر نیست.');
    if (
      tour.package.hotelIds.length &&
      (!input.hotelSelection ||
        (!tour.package.hotelIds.includes(input.hotelSelection.hotelId) &&
          validatedPublishedHotelId !== input.hotelSelection.hotelId))
    )
      throw new BadRequestException('هتل را از هتل‌های همین تور انتخاب کنید.');
    if (
      tour.package.insuranceId &&
      !input.services.some(
        (service) =>
          service.kind === 'INSURANCE' &&
          service.referenceId === tour.package.insuranceId,
      )
    )
      throw new BadRequestException('بیمه قرارداد با بیمه تور مطابقت ندارد.');
    for (const [required, role] of [
      [tour.package.cityTour, 'CITY_TOUR'],
      [tour.package.tourGuide, 'TOUR_GUIDE'],
    ] as const) {
      if (
        required &&
        !input.services.some(
          (service) =>
            service.kind === 'OTHER' &&
            service.metadata?.additionalServiceRole === role,
        )
      )
        throw new BadRequestException(
          'خدمات قرارداد با خدمات تور مطابقت ندارد.',
        );
    }
    if (
      tour.package.visa &&
      !input.services.some((service) => service.kind === 'VISA')
    )
      throw new BadRequestException('ویزای این تور را تکمیل کنید.');
    for (const [required, direction] of [
      [tour.package.transferOutbound, 'OUTBOUND'],
      [tour.package.transferReturn, 'RETURN'],
    ] as const) {
      if (
        required &&
        !input.services.some(
          (service) =>
            service.kind === 'TRANSFER' &&
            service.metadata?.direction === direction,
        )
      )
        throw new BadRequestException(
          'ترانسفر همراه تور از قرارداد حذف شده است.',
        );
    }
  }
  async departures(
    actor: AuthenticatedActor,
    management = false,
    includePast = false,
  ) {
    if (management) {
      if (!canSelectForWorkflow(actor, 'package-management'))
        this.authorize(actor, true);
    } else if (!canSelectForWorkflow(actor, 'sales')) this.authorize(actor);
    const where = {
      branchId: { in: actor.branchIds },
      isDeleted: false,
      ...(management ? {} : { isActive: true }),
      ...(management && includePast
        ? {}
        : { endsOn: { gte: new Date(new Date().toISOString().slice(0, 10)) } }),
    };
    const rows = await this.listDepartureRows(where, management && includePast);
    return {
      version: 1 as const,
      data: rows
        .map(departureView)
        .filter(
          (row) => management || row.package.publicationStatus !== 'DRAFT',
        ),
    };
  }
  /** Public pricing boundary; the consumer authorizes its own permission and branches. */
  async pricingDepartures(branchIds: readonly string[], futureOnly = false) {
    if (!branchIds.length) return { version: 1 as const, data: [] };
    const now = new Date();
    const where: Prisma.TourDepartureWhereInput = {
      branchId: { in: [...branchIds] },
      isDeleted: false,
      isActive: true,
      endsOn: { gte: new Date(now.toISOString().slice(0, 10)) },
      ...(futureOnly ? { outboundOffer: { departureAt: { gt: now } } } : {}),
    };
    const rows = await this.listDepartureRows(where);
    return { version: 1 as const, data: rows.map(departureView) };
  }

  private async listDepartureRows(
    where: Prisma.TourDepartureWhereInput,
    descending = false,
  ) {
    const orderBy: Prisma.TourDepartureOrderByWithRelationInput[] = [
      { startsOn: descending ? 'desc' : 'asc' },
      { id: 'asc' },
    ];
    const rows = await this.database.client.tourDeparture.findMany({
      where,
      include: included(),
      orderBy,
      take: 200,
    });
    // The limit must not truncate the calendar of a group shown in the selector.
    const groups = [
      ...new Set(rows.flatMap((r) => (r.priceGroupId ? [r.priceGroupId] : []))),
    ];
    if (rows.length === 200 && groups.length) {
      rows.push(
        ...(await this.database.client.tourDeparture.findMany({
          where: {
            ...where,
            priceGroupId: { in: groups },
            id: { notIn: rows.map((r) => r.id) },
          },
          include: included(),
          orderBy,
        })),
      );
    }
    return rows;
  }
  async pricingGroup(tour: TourDepartureV1) {
    if (!tour.priceGroupId) return [tour];
    const rows = await this.database.client.tourDeparture.findMany({
      where: {
        priceGroupId: tour.priceGroupId,
        packageId: tour.packageId,
        branchId: tour.branchId,
        isDeleted: false,
        endsOn: { gte: new Date(new Date().toISOString().slice(0, 10)) },
      },
      include: included(),
      orderBy: { startsOn: 'asc' },
    });
    if (!rows.some((row) => row.id === tour.id))
      throw new NotFoundException('نوبت تور در شعبه مجاز پیدا نشد.');
    return rows.map(departureView);
  }
  async pricingDeparture(id: string, branchIds: readonly string[]) {
    const row = await this.database.client.tourDeparture.findFirst({
      where: { id, branchId: { in: [...branchIds] } },
      include: included(),
    });
    if (!row) throw new NotFoundException('نوبت تور در شعبه مجاز پیدا نشد.');
    return departureView(row);
  }
  async previewPackageImage(
    documentId: string,
    branchId: string,
    actor: AuthenticatedActor,
  ) {
    this.authorize(actor, true, branchId);
    if (!this.documents) throw new ForbiddenException();
    const linked = await this.database.client.tourPackage.findFirst({
      where: {
        branchId,
        archivedAt: null,
        definition: {
          path: ['details', 'imageDocumentId'],
          equals: documentId,
        },
      },
      select: { id: true },
    });
    return this.documents.previewTourImage(
      documentId,
      branchId,
      actor,
      Boolean(linked),
    );
  }

  private async validatePackageReferences(
    input: TourPackageInputV1,
    actor: AuthenticatedActor,
    branchId: string,
    previousImageId?: string,
  ) {
    await this.references.assertTourReferences(input);
    if (input.details?.imageDocumentId) {
      const imageId = input.details.imageDocumentId;
      if (
        await this.documents?.canAttachTourImage(
          imageId,
          branchId,
          actor,
          imageId === previousImageId,
        )
      )
        return;
      if (
        !this.documents ||
        !actor.permissions.includes('documents.metadata.read')
      )
        throw new ForbiddenException('مجوز بررسی تصویر تور را ندارید.');
      const { data: image } = await this.documents.detail(
        input.details.imageDocumentId,
        actor,
        {},
      );
      if (
        image.type.domain !== 'BRAND' ||
        image.branchId !== branchId ||
        image.archiveStatus !== 'ACTIVE' ||
        image.currentVersion.scanStatus !== 'CLEAN' ||
        !image.capabilities.viewFile ||
        image.requiresStepUpVerification ||
        !['PUBLIC', 'INTERNAL'].includes(image.confidentiality) ||
        !['image/jpeg', 'image/png'].includes(
          image.currentVersion.detectedMimeType,
        )
      )
        throw new BadRequestException(
          'تصویر باید در همین شعبه، فعال، مجاز و تأییدشده توسط بررسی امنیتی باشد.',
        );
    }
  }

  async updatePackage(
    id: string,
    raw: unknown,
    actor: AuthenticatedActor,
    branchId?: string,
  ) {
    this.authorize(actor, true, branchId);
    if (!branchId || !actor.branchIds.includes(branchId))
      throw new BadRequestException('شعبه لازم است.');
    const expectedVersion = (raw as { expectedVersion?: unknown } | null)
      ?.expectedVersion;
    if (!Number.isSafeInteger(expectedVersion) || Number(expectedVersion) < 1)
      throw new BadRequestException('نسخه تور لازم است.');
    const definition = { ...(raw as Record<string, unknown>) };
    delete definition.expectedVersion;
    const input = validateTourPackage(definition);
    // Authorize the existing row before resolving external references.
    const existing = await this.database.client.tourPackage.findFirst({
      where: { id, branchId, archivedAt: null },
    });
    if (!existing) throw new NotFoundException('تور در شعبه مجاز یافت نشد.');
    if (existing.version !== expectedVersion)
      throw new ConflictException(
        'نسخه تور تغییر کرده است؛ صفحه را به‌روزرسانی کنید.',
      );
    const previous = existing.definition as unknown as TourPackageInputV1;
    await this.validatePackageReferences(
      input,
      actor,
      branchId,
      previous.details?.imageDocumentId,
    );
    return this.database.client.$transaction(async (tx) => {
      // Lock the package before checking departures; creation takes the same lock.
      const changed = await tx.tourPackage.updateMany({
        where: {
          id,
          branchId,
          version: Number(expectedVersion),
          archivedAt: null,
        },
        data: { version: { increment: 1 } },
      });
      if (changed.count !== 1)
        throw new ConflictException(
          'تور توسط کاربر دیگری تغییر کرده است؛ صفحه را به‌روزرسانی کنید.',
        );
      const core = (value: TourPackageInputV1) =>
        JSON.stringify([
          value.originId,
          value.destinationId,
          value.details?.destinations ?? null,
          Boolean(value.details?.isFloating),
          [...value.hotelIds].sort(),
          value.insuranceId ?? null,
          value.transferOutbound,
          value.transferReturn,
          value.visa,
          Boolean(value.cityTour),
          Boolean(value.tourGuide),
        ]);
      if (
        previous.details?.isFloating &&
        core(previous) !== core(input) &&
        (await tx.floatingTourSaleCatalog.count({ where: { packageId: id } }))
      )
        throw new ConflictException(
          'این تور قیمت فروش ثبت‌شده دارد؛ برای تغییر مسیر یا خدمات، تور جدید تعریف کنید.',
        );
      if (
        core(previous) !== core(input) &&
        (await tx.tourDeparture.count({ where: { packageId: id } }))
      )
        throw new ConflictException(
          'این تور نوبت ثبت‌شده دارد؛ برای تغییر مسیر یا خدمات، تور جدید تعریف کنید.',
        );
      const row = await tx.tourPackage.update({
        where: { id },
        data: {
          name: input.name,
          definition: input as unknown as Prisma.InputJsonValue,
        },
      });
      return { data: packageView(row) };
    });
  }

  async deletePackage(
    id: string,
    raw: unknown,
    actor: AuthenticatedActor,
    branchId?: string,
  ) {
    this.authorize(actor, true, branchId);
    const expectedVersion = (raw as { expectedVersion?: unknown } | null)
      ?.expectedVersion;
    const siteCodes = (raw as { siteCodes?: unknown } | null)?.siteCodes;
    if (!branchId || !actor.branchIds.includes(branchId))
      throw new BadRequestException('شعبه لازم است.');
    if (!Number.isSafeInteger(expectedVersion) || Number(expectedVersion) < 1)
      throw new BadRequestException('نسخه تور لازم است.');

    return this.database.client.$transaction(async (tx) => {
      // Serialize deletion with departure creation and package revision.
      const locked = await tx.tourPackage.updateMany({
        where: {
          id,
          branchId,
          version: Number(expectedVersion),
          archivedAt: null,
        },
        data: { version: { increment: 0 } },
      });
      if (locked.count !== 1) {
        const current = await tx.tourPackage.findFirst({
          where: { id, branchId, archivedAt: null },
          select: { id: true },
        });
        if (!current) throw new NotFoundException('تور در شعبه مجاز یافت نشد.');
        throw new ConflictException(
          'نسخه تور تغییر کرده است؛ فهرست را تازه‌سازی کنید.',
        );
      }
      const departures = await this.packageDepartures(tx, id, branchId);
      await removeSitePublication(
        tx,
        this.packageDeletionSubjects(id, branchId, departures),
        siteCodes,
      );
      for (const departure of departures.filter((row) => !row.isDeleted)) {
        const changed = await tx.tourDeparture.updateMany({
          where: {
            id: departure.id,
            branchId,
            isDeleted: false,
            salesVersion: departure.salesVersion,
          },
          data: {
            isActive: false,
            isDeleted: true,
            salesVersion: { increment: 1 },
          },
        });
        if (changed.count !== 1)
          throw new ConflictException('نسخه تغییر کرده است.');
        await tx.tourDepartureLifecycleRevision.create({
          data: {
            departureId: departure.id,
            version: departure.salesVersion + 1,
            status: 'DELETED',
            actorUserId: actor.userId,
          },
        });
      }
      const catalog = await tx.floatingTourSaleCatalog.findUnique({
        where: { packageId: id },
        select: { packageId: true },
      });
      if (catalog || departures.length) {
        await tx.tourPackage.update({
          where: { id },
          data: { archivedAt: new Date(), version: { increment: 1 } },
        });
        return { data: { id, deleted: true as const } };
      }
      const removed = await tx.tourPackage.deleteMany({
        where: { id, branchId, version: Number(expectedVersion) },
      });
      if (removed.count !== 1)
        throw new ConflictException(
          'تور هم‌زمان تغییر کرد؛ فهرست را تازه‌سازی کنید.',
        );
      return { data: { id, deleted: true as const } };
    });
  }

  private packageDepartures(
    tx: Prisma.TransactionClient,
    packageId: string,
    branchId: string,
  ) {
    return tx.tourDeparture.findMany({
      where: { packageId, branchId },
      select: { id: true, salesVersion: true, isDeleted: true },
      orderBy: { id: 'asc' },
    });
  }

  private packageDeletionSubjects(
    id: string,
    branchId: string,
    departures: readonly { id: string }[],
  ) {
    return [
      { branchId, kind: 'floating-tour' as const, resourceId: id },
      ...departures.map((departure) => ({
        branchId,
        kind: 'tour' as const,
        resourceId: departure.id,
      })),
    ];
  }

  async deletionSites(
    id: string,
    kind: string,
    actor: AuthenticatedActor,
    branchId?: string,
  ) {
    this.authorize(actor, true, branchId);
    if (
      !branchId ||
      !actor.branchIds.includes(branchId) ||
      (kind !== 'tour' && kind !== 'floating-tour')
    )
      throw new BadRequestException();
    return {
      data: (
        await publishedSites(
          this.database.client,
          kind === 'floating-tour'
            ? this.packageDeletionSubjects(
                id,
                branchId,
                await this.packageDepartures(
                  this.database.client,
                  id,
                  branchId,
                ),
              )
            : { branchId, kind, resourceId: id },
        )
      ).map((row) => row.siteCode),
    };
  }

  async createPackage(
    raw: unknown,
    actor: AuthenticatedActor,
    branchId?: string,
    key?: string,
  ) {
    this.command(actor, branchId, key);
    const input = validateTourPackage(raw);
    const hash = fingerprint(branchId, input);
    const where = {
      createdByUserId_createKey: {
        createdByUserId: actor.userId,
        createKey: key!,
      },
    };
    const previous = await this.database.client.tourPackage.findUnique({
      where,
    });
    if (previous) {
      if (previous.fingerprint !== hash)
        throw new ConflictException(
          'این درخواست قبلاً با اطلاعات دیگری ثبت شده است.',
        );
      return { data: packageView(previous) };
    }
    await this.validatePackageReferences(input, actor, branchId);
    const row = await this.database.client.tourPackage.upsert({
      where,
      update: {},
      create: {
        branchId,
        name: input.name,
        definition: input as unknown as Prisma.InputJsonValue,
        createdByUserId: actor.userId,
        createKey: key!,
        fingerprint: hash,
      },
    });
    if (row.fingerprint !== hash)
      throw new ConflictException(
        'شناسه درخواست تکراری با اطلاعات متفاوت است.',
      );
    return { data: packageView(row) };
  }
  async setDepartureStatus(
    id: string,
    raw: unknown,
    actor: AuthenticatedActor,
    branchId?: string,
  ) {
    this.authorize(actor, true, branchId);
    const input = raw as {
      isActive?: unknown;
      expectedVersion?: unknown;
      isDeleted?: unknown;
      siteCodes?: unknown;
    };
    if (
      !branchId ||
      !input ||
      typeof input !== 'object' ||
      Object.keys(input).some(
        (key) =>
          !['isActive', 'expectedVersion', 'isDeleted', 'siteCodes'].includes(
            key,
          ),
      ) ||
      typeof input.isActive !== 'boolean' ||
      !Number.isInteger(input.expectedVersion) ||
      Number(input.expectedVersion) < 1 ||
      Number(input.expectedVersion) > 2147483646 ||
      (input.isDeleted !== undefined &&
        (input.isDeleted !== true || input.isActive))
    )
      throw new BadRequestException('اطلاعات معتبر نیست.');
    const expectedVersion = Number(input.expectedVersion);
    const isActive = input.isActive;
    const isDeleted = input.isDeleted === true;
    return this.database.client.$transaction(async (tx) => {
      const row = await tx.tourDeparture.findFirst({ where: { id, branchId } });
      if (!row || row.isDeleted || row.salesVersion !== expectedVersion)
        throw new ConflictException('نسخه تغییر کرده است.');
      const changed = await tx.tourDeparture.updateMany({
        where: {
          id,
          branchId,
          salesVersion: expectedVersion,
          isDeleted: false,
        },
        data: {
          isActive,
          ...(isDeleted ? { isDeleted: true } : {}),
          salesVersion: { increment: 1 },
        },
      });
      if (changed.count !== 1)
        throw new ConflictException('نسخه تغییر کرده است.');
      if (isDeleted)
        await removeSitePublication(
          tx,
          { branchId, kind: 'tour', resourceId: id },
          input.siteCodes,
        );
      await tx.tourDepartureLifecycleRevision.create({
        data: {
          departureId: id,
          version: expectedVersion + 1,
          status: isDeleted ? 'DELETED' : isActive ? 'ACTIVE' : 'PAUSED',
          actorUserId: actor.userId,
        },
      });
      return { data: { id, isActive, salesVersion: expectedVersion + 1 } };
    });
  }

  async createDeparture(
    raw: unknown,
    actor: AuthenticatedActor,
    branchId?: string,
    key?: string,
    verifyRates?: (tours: TourDepartureV1[]) => Promise<void>,
  ) {
    this.command(actor, branchId, key, true);
    const inputs = verifyRates
      ? validatePricePeriods(raw)
      : [validateTourDeparture(raw, new Date('1900-01-01T00:00:00Z'))];
    const input = inputs[0]!;
    const hash = fingerprint(branchId, verifyRates ? inputs : input);
    const where = {
      createdByUserId_createKey: {
        createdByUserId: actor.userId,
        createKey: key!,
      },
    };
    const previous = await this.database.client.tourDeparture.findUnique({
      where,
      include: included(),
    });
    if (previous) {
      if (previous.fingerprint !== hash)
        throw new ConflictException('شناسه درخواست قبلاً استفاده شده است.');
      if (verifyRates && previous.priceGroupId) {
        const members = await this.database.client.tourDeparture.findMany({
          where: { priceGroupId: previous.priceGroupId, branchId },
          include: included(),
        });
        await this.ensurePurchases(members);
      }
      return { data: departureView(previous) };
    }
    inputs.forEach((item) => validateTourDeparture(item));
    const rows = await this.database.client
      .$transaction(
        async (tx) => {
          await tx.tourPackage.updateMany({
            where: { id: input.packageId, branchId, archivedAt: null },
            data: { version: { increment: 0 } },
          });
          const pack = await tx.tourPackage.findFirst({
            where: { id: input.packageId, branchId, archivedAt: null },
          });
          if (!pack) throw new NotFoundException('تور یافت نشد.');
          if (pack.version !== input.packageVersion)
            throw new ConflictException('نسخه تعریف تور تغییر کرده است.');
          const definition = packageView(pack);
          if (!definition.originId || !definition.destinationId)
            throw new BadRequestException(
              'پیش از ثبت نوبت، شهر مبدأ و مقصد تور را تکمیل کنید.',
            );
          const rows: DepartureRow[] = [];
          const groupId = verifyRates ? randomUUID() : undefined;
          const offerIds = [
            ...new Set(
              inputs.flatMap((item) => [
                item.outboundOfferId,
                ...(item.returnOfferId ? [item.returnOfferId] : []),
              ]),
            ),
          ];
          // Serialize all new links with concurrent ticket revisions.
          await tx.$queryRaw(Prisma.sql`
            SELECT "id" FROM "TicketPublishedOffer"
            WHERE "id" IN (${Prisma.join(offerIds.map((id) => Prisma.sql`${id}::uuid`))})
            ORDER BY "id" FOR UPDATE`);
          for (const [index, input] of inputs.entries()) {
            const createKey = index
              ? 'period:' + fingerprint(branchId, [key, index])
              : key!;
            const outbound = await tx.ticketPublishedOffer.findFirst({
              where: { id: input.outboundOfferId, branchId, status: 'ACTIVE' },
            });
            const returning = input.returnOfferId
              ? await tx.ticketPublishedOffer.findFirst({
                  where: {
                    id: input.returnOfferId,
                    branchId,
                    status: 'ACTIVE',
                  },
                })
              : null;
            if (
              [outbound, returning].some(
                (offer) =>
                  offer?.supplyType != null && offer.supplyType !== 'COMPANY',
              )
            )
              throw new BadRequestException(
                'برای ثبت نوبت پکیج، بلیت چارتر انتخاب کنید.',
              );

            const day = (date: Date) =>
              new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Tehran',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
              }).format(date);
            if (
              !outbound ||
              outbound.originId !== definition.originId ||
              !tourDestinationIds(definition).includes(
                outbound.destinationId,
              ) ||
              day(outbound.departureAt) !== input.startsOn ||
              outbound.departureAt <= new Date() ||
              day(outbound.arrivalAt) > input.endsOn
            )
              throw new BadRequestException(
                'بلیت رفت باید با مسیر و روز شروع تور مطابقت داشته باشد.',
              );
            if (
              input.returnOfferId &&
              (!returning ||
                returning.originId !== outbound.destinationId ||
                returning.destinationId !== definition.originId ||
                day(returning.departureAt) !== input.endsOn ||
                returning.departureAt <= outbound.arrivalAt ||
                !eligibleTicketReturn(outbound, returning))
            )
              throw new BadRequestException(
                'بلیت برگشت باید از مقصد و در روز پایان تور باشد.',
              );
            // The package row lock also serializes distinct request keys/users.
            // A request key prevents retries; it is not the identity of a departure.
            const duplicate = await tx.tourDeparture.findFirst({
              where: {
                branchId,
                packageId: input.packageId,
                startsOn: new Date(input.startsOn),
                endsOn: new Date(input.endsOn),
                outboundOfferId: input.outboundOfferId,
                returnOfferId: input.returnOfferId ?? null,
                isDeleted: false,
                OR: [
                  { createdByUserId: { not: actor.userId } },
                  { createKey: { not: createKey } },
                ],
              },
              select: { id: true },
            });
            if (duplicate)
              throw new ConflictException(
                'این نوبت تور با همین تاریخ و بلیت‌ها قبلاً ثبت شده است.',
              );
            const member = await tx.tourDeparture.upsert({
              where: index
                ? {
                    createdByUserId_createKey: {
                      createdByUserId: actor.userId,
                      createKey,
                    },
                  }
                : where,
              update: {},
              create: {
                ...input,
                ...(groupId
                  ? {
                      priceGroupId: rows[0]?.id ?? groupId,
                      ...(!index ? { id: groupId } : {}),
                    }
                  : {}),
                startsOn: new Date(input.startsOn),
                endsOn: new Date(input.endsOn),
                branchId,
                createdByUserId: actor.userId,
                createKey,
                fingerprint: index
                  ? fingerprint(branchId, [hash, index])
                  : hash,
              },
              include: included(),
            });
            if (
              member.fingerprint !==
                (index ? fingerprint(branchId, [hash, index]) : hash) ||
              (index && member.priceGroupId !== rows[0]!.id)
            )
              throw new ConflictException(
                'شناسه درخواست با اطلاعات متفاوت تکرار شده است.',
              );
            rows.push(member);
          }
          if (verifyRates) await verifyRates(rows.map(departureView));
          return rows;
        },
        verifyRates ? { timeout: 60000 } : undefined,
      )
      .catch(async (error: unknown) => {
        if (
          error &&
          typeof error === 'object' &&
          'code' in error &&
          error.code === 'P2002'
        ) {
          const replay = await this.database.client.tourDeparture.findUnique({
            where,
            include: included(),
          });
          if (replay && replay.fingerprint === hash)
            return verifyRates && replay.priceGroupId
              ? this.database.client.tourDeparture.findMany({
                  where: { priceGroupId: replay.priceGroupId, branchId },
                  include: included(),
                  orderBy: { startsOn: 'asc' },
                })
              : [replay];
        }
        throw error;
      });
    const row = rows[0]!;
    if (row.fingerprint !== hash)
      throw new ConflictException(
        'شناسه درخواست با اطلاعات متفاوت تکرار شده است.',
      );
    await this.ensurePurchases(rows);
    return { data: departureView(row) };
  }

  private async ensurePurchases(rows: DepartureRow[]) {
    // Existing offers (created before this bridge) acquire typed Finance requests on tour creation.
    if (!this.purchases)
      throw new ConflictException('مرز عمومی درخواست خرید بلیت متصل نیست.');
    for (const row of rows) {
      await this.purchases.ensureOfferPurchaseRequest(row.outboundOffer);
      if (row.returnOffer)
        await this.purchases.ensureOfferPurchaseRequest(row.returnOffer);
    }
  }
}
