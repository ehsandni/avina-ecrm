import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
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
  floatingHotelKey,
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
const stayOptionsSchema = Joi.object({
  mode: Joi.string().valid('DATED'),
  nights: Joi.number().integer().min(1).max(365).required(),
  combined: Joi.boolean().required(),
  destinationNights: Joi.when('combined', {
    is: true,
    then: Joi.array()
      .items(Joi.number().integer().min(1).max(365))
      .min(2)
      .max(10)
      .required(),
    otherwise: Joi.forbidden(),
  }),
});
type StoredPrices = { rows: FloatingTourSaleRow[]; sales: CharterExcelSale[] };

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

  async template(tourId: string, actor: AuthenticatedActor, count?: string) {
    const { tour } = await this.pricing.tourCostGrid(tourId, actor);
    const destinations = count === undefined ? undefined : Number(count);
    if (
      destinations !== undefined &&
      (!Number.isInteger(destinations) || destinations < 1 || destinations > 10)
    )
      throw new BadRequestException('تعداد مقصد معتبر نیست.');
    return buildFloatingTourTemplate(tour.package, destinations, true);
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

  private async prepare(
    id: string,
    bytes: Buffer,
    selections: unknown,
    actor: AuthenticatedActor,
    rawOptions?: unknown,
  ): Promise<{
    tour: TourDepartureV1;
    preview: FloatingTourImportPreview;
    hotels: CharterExcelHotel[];
    missingRooms: Map<string, { hotelId: string; name: string }>;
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
    const supplied =
      rawOptions === undefined
        ? undefined
        : stayOptionsSchema.validate(rawOptions, { convert: false });
    if (supplied?.error)
      throw new BadRequestException('تعداد شب و ترکیب مقصدها معتبر نیست.');
    const options: FloatingTourImportOptions = supplied
      ? { ...supplied.value, mode: 'DATED' }
      : {
          mode: 'DATED',
          nights: grid.nights,
          combined: periods.length > 1,
          ...(periods.length > 1
            ? { destinationNights: periods.map((stay) => stay.nights) }
            : {}),
        };
    if (
      options.nights !== grid.nights ||
      (options.combined &&
        options.destinationNights?.reduce((sum, n) => sum + n, 0) !==
          options.nights)
    )
      throw new BadRequestException(
        'مجموع شب‌های اقامت باید با فاصله رفت و برگشت بلیت برابر باشد.',
      );
    const hotels: CharterExcelHotel[] = [];
    if (options.combined) {
      for (let page = 1; page <= 100; page++) {
        const result = await this.directory.floatingHotelReferences(page);
        hotels.push(
          ...result.data
            .filter((hotel) => hotel.cityId)
            .map((hotel) => ({ ...hotel, roomTypes: [] })),
        );
        if (page * result.meta.pageSize >= result.meta.total) break;
        if (page === 100)
          throw new BadRequestException('تعداد هتل‌ها از سقف مجاز بیشتر است.');
      }
    }
    for (const cityId of new Set(
      options.combined ? [] : [tour.package.destinationId],
    )) {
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
    const workbook = readFloatingWorkbook(bytes);
    workbook[0] = Array.from(
      workbook[0] ?? [],
      (cell) => cell ?? { value: '', format: '', numeric: false },
    );
    // Charter travel dates are owned by the selected tickets, never by Excel.
    let dateColumn =
      workbook[0]?.findIndex(
        (cell) => cell?.value.trim().toLowerCase() === 'departure_date',
      ) ?? -1;
    if (dateColumn < 0) {
      workbook.forEach((row) =>
        row.unshift({ value: '', format: '', numeric: false }),
      );
      dateColumn = 0;
      workbook[0]![0]!.value = 'departure_date';
    }
    workbook.slice(1).forEach((row) => {
      const hasData = row.some(
        (cell, index) => index !== dateColumn && cell?.value.trim(),
      );
      row[dateColumn] = {
        ...row[dateColumn],
        value: hasData ? tour.startsOn : '',
        format: '',
        numeric: false,
      };
    });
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
      return {
        tour,
        preview: { ...preview, hotelMatches },
        hotels,
        missingRooms: new Map(),
      };
    const rows = parseFloatingRows(workbook, options, tour.package, hotels);
    if (options.combined) {
      for (const cityId of new Set(
        rows.flatMap((row) => row.stays.map((stay) => stay.cityId)),
      )) {
        for (let page = 1; page <= 100; page++) {
          const result = await this.directory.hotelRatePackChoices(
            'hotels',
            '',
            page,
            cityId,
          );
          for (const detail of result.data) {
            const hotel = hotels.find((hotel) => hotel.id === detail.id);
            if (hotel)
              hotel.roomTypes =
                ('roomTypes' in detail && detail.roomTypes) || [];
          }
          if (page * result.meta.pageSize >= result.meta.total) break;
          if (page === 100)
            throw new BadRequestException(
              'تعداد هتل‌ها از سقف مجاز بیشتر است.',
            );
        }
      }
    }
    const missingRooms = new Map<string, { hotelId: string; name: string }>();
    for (const { stays } of rows) {
      for (const stay of stays) {
        const hotel = hotels.find(({ id }) => id === stay.hotelId)!;
        const key = floatingHotelKey(stay.room);
        if (
          hotel.roomTypes.some(
            (room) =>
              floatingHotelKey(room.name) === key ||
              floatingHotelKey(room.code) === key,
          )
        )
          continue;
        const name = stay.room.normalize('NFKC').trim().replace(/\s+/g, ' ');
        if (!name || name.length > 160)
          throw new BadRequestException(
            'نام نوع اتاق باید بین ۱ تا ۱۶۰ نویسه باشد.',
          );
        const id = JSON.stringify([stay.hotelId, key]);
        missingRooms.set(id, { hotelId: stay.hotelId, name });
        hotel.roomTypes.push({ id, name, code: '' });
      }
    }
    const sales = charterExcelSales(rows, tour, hotels);
    if (sales.length > 1500)
      throw new BadRequestException(
        'تعداد ترکیب‌های قیمت از سقف مجاز بیشتر است.',
      );
    this.assertUniqueSales(sales);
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
          options,
          rows,
          sales,
        }),
      )
      .digest('hex');
    return { tour, preview, hotels, missingRooms };
  }

  private assertUniqueSales(sales: CharterExcelSale[]) {
    const keys = sales.map((sale) =>
      JSON.stringify([sale.hotelId, sale.roomCode]),
    );
    if (new Set(keys).size !== keys.length)
      throw new BadRequestException('ترکیب اتاق تکراری در فایل مجاز نیست.');
  }

  async preview(
    id: string,
    bytes: Buffer,
    selections: unknown,
    actor: AuthenticatedActor,
    options?: unknown,
  ) {
    return (await this.prepare(id, bytes, selections, actor, options)).preview;
  }

  async commit(
    id: string,
    bytes: Buffer,
    selections: unknown,
    digest: string,
    actor: AuthenticatedActor,
    options?: unknown,
  ) {
    if (!/^[a-f0-9]{64}$/.test(digest))
      throw new BadRequestException('ابتدا پیش‌نمایش معتبر دریافت کنید.');
    const { tour, preview, hotels, missingRooms } = await this.prepare(
      id,
      bytes,
      selections,
      actor,
      options,
    );
    if (preview.digest !== digest)
      throw new ConflictException(
        'اطلاعات تغییر کرده است؛ پیش‌نمایش را دوباره دریافت کنید.',
      );
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'charter-excel:' + id}, 0))`,
      );
      const current = await tx.packagePricingCharterExcelVersion.findFirst({
        where: { tourDepartureId: id },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      if ((current?.version ?? 0) !== preview.expectedVersion)
        throw new ConflictException(
          'اطلاعات تغییر کرده است؛ پیش‌نمایش را دوباره دریافت کنید.',
        );
      if (missingRooms.size) {
        const assigned = await this.directory.assignImportedRoomTypes(
          tx,
          [...missingRooms.values()],
          actor.userId,
        );
        for (const [index, [temporaryId, { hotelId }]] of [
          ...missingRooms,
        ].entries()) {
          const hotel = hotels.find(({ id }) => id === hotelId)!;
          const room = hotel.roomTypes.find(({ id }) => id === temporaryId)!;
          // Keep the workbook name as the matching key, even when it matched a catalog code.
          room.id = assigned[index]!.id;
        }
      }
      const sales = charterExcelSales(preview.rows, tour, hotels);
      this.assertUniqueSales(sales);
      const version = preview.expectedVersion + 1;
      await tx.packagePricingCharterExcelVersion.create({
        data: {
          tourDepartureId: id,
          tourVersion: tour.version,
          version,
          digest,
          rows: {
            rows: preview.rows,
            sales,
          } as unknown as Prisma.InputJsonObject,
          publishedByUserId: actor.userId,
        },
      });
      return { version, rows: preview.rows };
    });
  }
}
