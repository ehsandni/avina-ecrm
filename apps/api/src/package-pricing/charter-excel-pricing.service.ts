import { tourHotelCheckIn } from '@nora/contracts';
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
import {
  tourStayPeriods,
  packageAmountToRial,
  packageRoomIdentity,
} from '@nora/contracts';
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
  fillKualaHotelRatings,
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

  async read(
    tourId: string,
    actor: AuthenticatedActor,
    publicationId?: string,
  ) {
    const { tour, destinationName } = await this.pricing.tourCostGrid(
      tourId,
      actor,
    );
    const current = publicationId
      ? await this.database.client.packagePricingCharterExcelVersion.findFirst({
          where: { id: publicationId, tourDepartureId: tour.id },
        })
      : await this.latest(tour.id);
    return {
      version: current?.version ?? 0,
      rows:
        current &&
        current.tourVersion === tour.version &&
        usesCharterTickets(tour)
          ? await fillKualaHotelRatings(
              destinationName ?? tour.package.name,
              (current.rows as unknown as StoredPrices).rows,
              (ids) => this.directory.hotelStarRatings(ids),
            )
          : [],
    };
  }

  async catalog(tour: TourDepartureV1) {
    if (!usesCharterTickets(tour)) return [];
    const publication = await this.latest(tour.id);
    if (!publication || publication.tourVersion !== tour.version) return [];
    const stored = publication.rows as unknown as StoredPrices;
    let sales = stored.sales;
    if (stored.rows?.length) {
      const allowed = new Map<string, Set<string>>();
      for (const sale of stored.sales) {
        const rooms = sale.stays ?? [
          {
            hotelId: sale.hotelId,
            roomTypeId: packageRoomIdentity(sale.roomCode)?.roomTypeId,
          },
        ];
        for (const room of rooms) {
          if (!room.roomTypeId) continue;
          const ids = allowed.get(room.hotelId) ?? new Set<string>();
          ids.add(room.roomTypeId);
          allowed.set(room.hotelId, ids);
        }
      }
      const hotels = await this.hotelsFor(
        stored.rows.flatMap((row) => row.stays.map((stay) => stay.cityId)),
      );
      for (const hotel of hotels)
        hotel.roomTypes = hotel.roomTypes.filter((room) =>
          allowed.get(hotel.id)?.has(room.id),
        );
      try {
        const existing = new Set(stored.sales.map((sale) => sale.roomCode));
        sales = [
          ...stored.sales,
          ...charterExcelSales(stored.rows, tour, hotels).filter(
            (sale) => !existing.has(sale.roomCode),
          ),
        ];
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
        // Legacy publications with retired references retain their saved quotes.
      }
    }
    return sales.map((sale) => ({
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
      tour.priceGroupId ||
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
    const periods = tourStayPeriods(
      tour.package,
      tourHotelCheckIn(tour),
      tour.endsOn,
      tour.outbound?.destinationId,
    );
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
      options.combined,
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
    const rows = await fillKualaHotelRatings(
      grid.destinationName ?? tour.package.name,
      parseFloatingRows(workbook, options, tour.package, hotels).map((row) => ({
        ...row,
        // The workbook date is departure. Hotel nights start on arrival.
        endsOn: new Date(
          Date.parse(tourHotelCheckIn(tour)) + row.nights * 86400000,
        )
          .toISOString()
          .slice(0, 10),
      })),
      (ids) => this.directory.hotelStarRatings(ids),
    );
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
    edits?: unknown,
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
    const rows = applyEdits(preview.rows, edits);
    return this.saveVersion(
      tour,
      preview.expectedVersion,
      rows,
      hotels,
      digest,
      actor,
      missingRooms,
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
    rialRates?: Record<string, string>,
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
    let rows = applyEdits(stored.rows, edits);
    if (rialRates) {
      try {
        const convert = (items: { currency: string; amount: string }[]) => [
          {
            currency: 'IRR' as const,
            amount: items
              .reduce(
                (total, item) =>
                  total +
                  BigInt(
                    packageAmountToRial(item.amount, item.currency, rialRates),
                  ),
                0n,
              )
              .toString(),
          },
        ];
        rows = rows.map((row) => ({
          ...row,
          prices: Object.fromEntries(
            Object.entries(row.prices).map(([group, items]) => [
              group,
              items?.length ? convert(items) : items,
            ]),
          ),
          commission: row.commission?.length
            ? convert(row.commission)
            : row.commission,
        }));
      } catch (error) {
        throw new BadRequestException(
          error instanceof Error ? error.message : 'قیمت فروش معتبر نیست.',
        );
      }
    }
    if (rows === stored.rows) return { version: current.version, rows };
    const hotels = await this.hotelsFor(
      rows.flatMap((row) => row.stays.map((stay) => stay.cityId)),
    );
    return this.saveVersion(
      tour,
      current.version,
      rows,
      hotels,
      current.digest,
      actor,
    );
  }

  private saveVersion(
    tour: TourDepartureV1,
    expectedVersion: number,
    rows: FloatingTourSaleRow[],
    hotels: CharterExcelHotel[],
    digest: string,
    actor: AuthenticatedActor,
    missingRooms = new Map<string, { hotelId: string; name: string }>(),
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
      if (missingRooms.size) {
        const assigned = await this.directory.assignImportedRoomTypes(
          tx,
          [...missingRooms.values()].map((room) => ({
            ...room,
            context: rows
              .flatMap((row) =>
                row.stays.some(
                  (stay) =>
                    stay.hotelId === room.hotelId &&
                    stay.room.trim() === room.name,
                )
                  ? [
                      `ردیف ${row.sourceRows.join('، ')}؛ هتل ${row.stays.find((stay) => stay.hotelId === room.hotelId)!.hotelName}`,
                    ]
                  : [],
              )
              .join(' / '),
          })),
          actor.userId,
        );
        for (const [index, [temporaryId, { hotelId }]] of [
          ...missingRooms,
        ].entries()) {
          const hotel = hotels.find(({ id }) => id === hotelId)!;
          const room = hotel.roomTypes.find(({ id }) => id === temporaryId)!;
          room.id = assigned[index]!.id;
        }
      }
      const sales = charterExcelSales(rows, tour, hotels);
      this.assertUniqueSales(sales);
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
