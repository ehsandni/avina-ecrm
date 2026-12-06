import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  FloatingTourGroup,
  FloatingTourImportOptions,
  FloatingTourImportPreview,
  FloatingTourSaleRow,
  TourDepartureV1,
} from '@nora/contracts';
import { tourStayPeriods } from '@nora/contracts';
import { Prisma } from '@nora/database';
import Joi from 'joi';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';
import {
  charterExcelSales,
  usesCharterTickets,
  type CharterExcelHotel,
  type CharterExcelSale,
} from './charter-excel-pricing';
import {
  parseFloatingRows,
  readFloatingWorkbook,
  resolveFloatingHotelCells,
} from './floating-tour-import';
import { PackagePricingService } from './package-pricing.service';
import { buildFloatingTourTemplate } from './floating-tour-template';

const selectionsSchema = Joi.object()
  .pattern(Joi.string().max(300), Joi.string().guid())
  .max(500)
  .required();
type StoredPrices = { rows: FloatingTourSaleRow[]; sales: CharterExcelSale[] };

const editsSchema = Joi.array()
  .items(
    Joi.object({
      row: Joi.number().integer().min(0).required(),
      group: Joi.string()
        .valid('double', 'single', 'extra', 'childBed', 'childNoBed', 'infant')
        .required(),
      index: Joi.number().integer().min(0).required(),
      amount: Joi.string()
        .pattern(/^\d{1,15}(?:\.\d{1,4})?$/)
        .required(),
    }),
  )
  .max(24000);

function applyEdits(rows: FloatingTourSaleRow[], input: unknown) {
  const { error, value } = editsSchema.validate(input, { convert: false });
  if (error) throw new BadRequestException('قیمت فروش معتبر نیست.');
  const edits = value as
    | { row: number; group: FloatingTourGroup; index: number; amount: string }[]
    | undefined;
  if (!edits?.length) return rows;
  const updated = structuredClone(rows);
  for (const { row, group, index, amount } of edits) {
    const price = updated[row]?.prices[group]?.[index];
    if (!price) throw new BadRequestException('ردیف‌های قیمت معتبر نیستند.');
    price.amount = amount;
  }
  return updated;
}

@Injectable()
export class CharterExcelPricingService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(PackagePricingService)
    private readonly pricing: PackagePricingService,
    @Inject(MasterTravelDirectory)
    private readonly directory: MasterTravelDirectory,
  ) {}

  private async latest(tourId: string) {
    return this.database.client.packagePricingCharterExcelVersion.findFirst({
      where: { tourDepartureId: tourId },
      orderBy: { version: 'desc' },
    });
  }

  async template(tourId: string, actor: AuthenticatedActor) {
    const { tour } = await this.pricing.tourCostGrid(tourId, actor);
    return buildFloatingTourTemplate(tour.package);
  }

  async read(tourId: string, actor: AuthenticatedActor) {
    const { tour } = await this.pricing.tourCostGrid(tourId, actor);
    const current = await this.latest(tour.id);
    return {
      version: current?.version ?? 0,
      rows:
        current &&
        current.tourVersion === tour.version &&
        usesCharterTickets(tour)
          ? (current.rows as unknown as StoredPrices).rows
          : [],
    };
  }

  async catalog(tour: TourDepartureV1) {
    if (!usesCharterTickets(tour)) return [];
    const publication = await this.latest(tour.id);
    if (!publication || publication.tourVersion !== tour.version) return [];
    return (publication.rows as unknown as StoredPrices).sales.map((sale) => ({
      ...sale,
      publicationId: publication.id,
    }));
  }

  async websiteCandidateIds(branchIds: readonly string[]) {
    const versions =
      await this.database.client.packagePricingCharterExcelVersion.findMany({
        where: {
          tour: {
            branchId: { in: [...branchIds] },
            isActive: true,
            isDeleted: false,
          },
        },
        distinct: ['tourDepartureId'],
        orderBy: [{ tourDepartureId: 'asc' }, { version: 'desc' }],
        select: {
          tourDepartureId: true,
          tourVersion: true,
          tour: { select: { version: true } },
        },
      });
    return versions
      .filter((entry) => entry.tourVersion === entry.tour.version)
      .map((entry) => entry.tourDepartureId);
  }

  private async prepare(
    id: string,
    bytes: Buffer,
    selections: unknown,
    actor: AuthenticatedActor,
  ): Promise<{
    tour: TourDepartureV1;
    preview: FloatingTourImportPreview;
    sales: CharterExcelSale[];
    hotels: CharterExcelHotel[];
  }> {
    if (!actor.permissions.includes('package_pricing.period.manage'))
      throw new ForbiddenException();
    const parsed = selectionsSchema.validate(selections, { convert: false });
    if (parsed.error)
      throw new BadRequestException('انتخاب هتل‌های اکسل معتبر نیست.');
    const grid = await this.pricing.tourCostGrid(id, actor);
    const { tour } = grid;
    if (
      tour.isDeleted ||
      tour.isActive === false ||
      tour.package.publicationStatus === 'DRAFT' ||
      !usesCharterTickets(tour) ||
      tour.remainingCapacity < 1
    )
      throw new BadRequestException(
        'نوبت فعال با بلیت چارتر و ظرفیت فروش لازم است.',
      );
    if (grid.purchaseBatches.some((batch) => batch.rows.length > 0))
      throw new BadRequestException('برای این نوبت نرخ خرید هتل ثبت شده است.');
    const periods = tourStayPeriods(tour.package, tour.startsOn, tour.endsOn);
    const hotels = await this.hotelsFor(periods.map((stay) => stay.cityId));
    const options: FloatingTourImportOptions = {
      mode: 'DATED',
      nights: grid.nights,
      combined: periods.length > 1,
      ...(periods.length > 1
        ? { destinationNights: periods.map((stay) => stay.nights) }
        : {}),
    };
    const workbook = readFloatingWorkbook(bytes);
    const hotelMatches = resolveFloatingHotelCells(
      workbook,
      hotels,
      parsed.value,
    );
    const current = await this.latest(id);
    const preview: FloatingTourImportPreview = {
      options,
      exchangeRates: {},
      packageVersion: tour.package.version,
      expectedVersion: current?.version ?? 0,
      rows: [],
      warnings: [],
      digest: '',
    };
    if (hotelMatches.length)
      return { tour, preview: { ...preview, hotelMatches }, sales: [], hotels };
    const rows = parseFloatingRows(workbook, options, tour.package, hotels);
    const sales = charterExcelSales(rows, tour, hotels);
    if (sales.length > 1500)
      throw new BadRequestException(
        'تعداد ترکیب‌های قیمت از سقف مجاز بیشتر است.',
      );
    const keys = sales.map((sale) =>
      JSON.stringify([sale.hotelId, sale.roomCode]),
    );
    if (new Set(keys).size !== keys.length)
      throw new BadRequestException('ترکیب اتاق تکراری در فایل مجاز نیست.');
    preview.rows = rows;
    preview.warnings = rows.flatMap((row) =>
      row.stays
        .filter((stay) => !stay.service)
        .map(
          (stay) =>
            `Row ${row.sourceRows.join(', ')}: خدمات «${stay.hotelName}» وارد نشده است.`,
        ),
    );
    preview.digest = createHash('sha256')
      .update(
        JSON.stringify({
          id,
          tourVersion: tour.version,
          ticketVersions: [tour.outbound.version, tour.returning?.version],
          expectedVersion: preview.expectedVersion,
          rows,
          sales,
        }),
      )
      .digest('hex');
    return { tour, preview, sales, hotels };
  }

  async preview(
    id: string,
    bytes: Buffer,
    selections: unknown,
    actor: AuthenticatedActor,
  ) {
    return (await this.prepare(id, bytes, selections, actor)).preview;
  }

  async commit(
    id: string,
    bytes: Buffer,
    selections: unknown,
    digest: string,
    actor: AuthenticatedActor,
    edits?: unknown,
  ) {
    if (!/^[a-f0-9]{64}$/.test(digest))
      throw new BadRequestException('ابتدا پیش‌نمایش معتبر دریافت کنید.');
    const { tour, preview, sales, hotels } = await this.prepare(
      id,
      bytes,
      selections,
      actor,
    );
    if (preview.digest !== digest)
      throw new ConflictException(
        'اطلاعات تغییر کرده است؛ پیش‌نمایش را دوباره دریافت کنید.',
      );
    const rows = applyEdits(preview.rows, edits);
    return this.saveVersion(
      tour,
      preview.expectedVersion,
      rows,
      rows === preview.rows ? sales : charterExcelSales(rows, tour, hotels),
      digest,
      actor,
    );
  }

  private async hotelsFor(cityIds: readonly string[]) {
    const hotels: CharterExcelHotel[] = [];
    for (const cityId of new Set(cityIds)) {
      for (let page = 1; page <= 100; page++) {
        const result = await this.directory.hotelRatePackChoices(
          'hotels',
          '',
          page,
          cityId,
        );
        hotels.push(
          ...result.data.map((hotel) => ({
            ...hotel,
            cityId,
            roomTypes: ('roomTypes' in hotel && hotel.roomTypes) || [],
          })),
        );
        if (page * result.meta.pageSize >= result.meta.total) break;
        if (page === 100)
          throw new BadRequestException('تعداد هتل‌ها از سقف مجاز بیشتر است.');
      }
    }
    return hotels;
  }

  async edit(
    id: string,
    version: unknown,
    edits: unknown,
    actor: AuthenticatedActor,
  ) {
    if (!actor.permissions.includes('package_pricing.period.manage'))
      throw new ForbiddenException();
    const { tour } = await this.pricing.tourCostGrid(id, actor);
    const current = await this.latest(id);
    if (
      !current ||
      version !== current.version ||
      current.tourVersion !== tour.version ||
      !usesCharterTickets(tour) ||
      tour.isDeleted ||
      tour.isActive === false
    )
      throw new ConflictException(
        'اطلاعات تغییر کرده است؛ پیش‌نمایش را دوباره دریافت کنید.',
      );
    const stored = current.rows as unknown as StoredPrices;
    const rows = applyEdits(stored.rows, edits);
    if (rows === stored.rows) return { version: current.version, rows };
    const hotels = await this.hotelsFor(
      rows.flatMap((row) => row.stays.map((stay) => stay.cityId)),
    );
    return this.saveVersion(
      tour,
      current.version,
      rows,
      charterExcelSales(rows, tour, hotels),
      current.digest,
      actor,
    );
  }

  private saveVersion(
    tour: TourDepartureV1,
    expectedVersion: number,
    rows: FloatingTourSaleRow[],
    sales: CharterExcelSale[],
    digest: string,
    actor: AuthenticatedActor,
  ) {
    const id = tour.id;
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'charter-excel:' + id}, 0))`,
      );
      const current = await tx.packagePricingCharterExcelVersion.findFirst({
        where: { tourDepartureId: id },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      if ((current?.version ?? 0) !== expectedVersion)
        throw new ConflictException(
          'اطلاعات تغییر کرده است؛ پیش‌نمایش را دوباره دریافت کنید.',
        );
      const version = expectedVersion + 1;
      await tx.packagePricingCharterExcelVersion.create({
        data: {
          tourDepartureId: id,
          tourVersion: tour.version,
          version,
          digest,
          rows: {
            rows,
            sales,
          } as unknown as Prisma.InputJsonObject,
          publishedByUserId: actor.userId,
        },
      });
      return { version, rows };
    });
  }
}
