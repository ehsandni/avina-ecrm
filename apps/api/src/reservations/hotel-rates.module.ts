import { NotificationsModule } from '../notifications/notifications.module';
import { HotelRateImportSources } from './hotel-rate-import-sources';
import { FileInterceptor } from '@nestjs/platform-express';
import { UseInterceptors, UploadedFile } from '@nestjs/common';
import { HotelRateDrafts } from './hotel-rate-drafts';
import {
  CombinedHotelRatePacksController,
  CombinedHotelRatePacksService,
} from './combined-hotel-rate-packs';
import {
  hotelRateBrokerFields,
  hotelRateBrokerId,
} from './hotel-rate-broker-reference';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Inject,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { AuthenticatedActor } from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { DatabaseService } from '../database/database.service';
import { AuthGuard } from '../iam/auth.guard';
import { IamModule } from '../iam/iam.module';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { MasterDataModule } from '../master-data/master-data.module';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';
import {
  roomPrices,
  validateRateBatch,
  type RoomKind,
} from './hotel-rates.validation';
import { HotelPurchaseRatesPublicService } from './hotel-purchase-rates.public';
import { HotelRatePacksService } from './hotel-rate-packs.service';
import { TicketRuntimeModule } from '../ticket-catalog/ticket-runtime.module';
import { TourPublicService } from '../ticket-catalog/tour-public.service';
import { HotelCoefficientDefaultsService } from './hotel-coefficient-defaults.service';

@Injectable()
export class HotelRatesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(MasterTravelDirectory)
    private readonly directory: MasterTravelDirectory,
  ) {}
  importSources() {
    return new HotelRateImportSources(this.db);
  }
  require(actor: AuthenticatedActor, write = false) {
    if (
      !actor.permissions.includes(
        write ? 'reservations.hotel_purchase.write' : 'reservations.read',
      )
    )
      throw new ForbiddenException();
  }
  hotelDrafts(actor: AuthenticatedActor, raw: unknown, save: boolean) {
    this.require(actor, true);
    return new HotelRateDrafts(this.db).handle(actor, raw, save);
  }
  async save(raw: unknown, key: string | undefined, actor: AuthenticatedActor) {
    this.require(actor, true);
    const input = validateRateBatch(raw);
    if (!actor.branchIds.includes(input.branchId))
      throw new ForbiddenException();
    if (
      !key ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        key,
      )
    )
      throw new BadRequestException('کلید ثبت نامعتبر است.');
    const fingerprint = createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');
    const where = {
      actorId_requestKey: { actorId: actor.userId, requestKey: key },
    };
    const replay = (row: { id: string; fingerprint: string }) => {
      if (row.fingerprint !== fingerprint)
        throw new ConflictException('اطلاعات این درخواست ثبت تغییر کرده است.');
      return { id: row.id };
    };
    const prior = await this.db.client.reservationHotelRateBatch.findUnique({
      where,
    });
    if (prior) return replay(prior);
    const rows: (Omit<(typeof input.rows)[number], 'brokerId'> &
      ReturnType<typeof hotelRateBrokerFields> & {
        hotelName: string;
        brokerName: string;
      })[] = [];
    for (const row of input.rows) {
      const reference = await this.directory.hotelRateReference(
        row.hotelId,
        row.brokerId,
      );
      rows.push({
        ...row,
        ...hotelRateBrokerFields(row.brokerId, reference.brokerSource),
        hotelName: reference.hotelName,
        brokerName: reference.brokerName,
      });
    }
    try {
      return await this.db.client.$transaction(async (tx) => {
        const batch = await tx.reservationHotelRateBatch.create({
          data: {
            branchId: input.branchId,
            actorId: actor.userId,
            requestKey: key,
            fingerprint,
            checkIn: new Date(input.checkIn),
            checkOut: new Date(input.checkOut),
            currency: input.currency,
            method: input.method,
            rows: { create: rows },
          },
        });
        await tx.auditEvent.create({
          data: {
            actorUserId: actor.userId,
            action: 'reservations.hotel_rates.create',
            entityType: 'ReservationHotelRateBatch',
            entityId: batch.id,
            outcome: 'SUCCESS',
            metadata: { branchId: input.branchId, count: rows.length },
          },
        });
        return { id: batch.id };
      });
    } catch (error) {
      const saved = await this.db.client.reservationHotelRateBatch.findUnique({
        where,
      });
      if (saved) return replay(saved);
      throw error;
    }
  }
  async history(
    actor: AuthenticatedActor,
    query: { hotelId?: string; from?: string; to?: string; page?: string },
  ) {
    this.require(actor);
    const page = Number(query.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 10000)
      throw new BadRequestException();
    if (query.hotelId && !/^[0-9a-f-]{36}$/i.test(query.hotelId))
      throw new BadRequestException();
    for (const value of [query.from, query.to])
      if (
        value &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
          !Number.isFinite(new Date(value).getTime()) ||
          new Date(value).toISOString().slice(0, 10) !== value)
      )
        throw new BadRequestException();
    if (query.from && query.to && query.from > query.to)
      throw new BadRequestException('بازه فیلتر نامعتبر است.');
    const where: Prisma.ReservationHotelGroupRateWhereInput = {
      ...(query.hotelId ? { hotelId: query.hotelId } : {}),
      batch: {
        OR: [{ packId: null }, { pack: { archivedAt: null } }],
        branchId: { in: actor.branchIds },
        ...(query.from ? { checkOut: { gt: new Date(query.from) } } : {}),
        ...(query.to ? { checkIn: { lte: new Date(query.to) } } : {}),
      },
    };
    const [records, total] = await this.db.client.$transaction([
      this.db.client.reservationHotelGroupRate.findMany({
        where,
        include: { batch: true },
        orderBy: [{ batch: { createdAt: 'desc' } }, { id: 'asc' }],
        skip: (page - 1) * 50,
        take: 50,
      }),
      this.db.client.reservationHotelGroupRate.count({ where }),
    ]);
    return {
      data: records.map((r) => ({
        ...r,
        brokerId: hotelRateBrokerId(r),
        base: r.base.toString(),
        prices: roomPrices(
          r.base.toString(),
          r.factors as Record<RoomKind, string>,
          r.currency,
        ),
      })),
      total,
      page,
    };
  }
}
@Controller('reservations/hotel-rates')
@UseGuards(AuthGuard)
export class HotelRatesController {
  constructor(
    @Inject(HotelCoefficientDefaultsService)
    private readonly coefficientDefaults: HotelCoefficientDefaultsService,
    @Inject(HotelRatesService) private readonly rates: HotelRatesService,
    @Inject(HotelRatePacksService)
    private readonly packs: HotelRatePacksService,
    @Inject(MasterTravelDirectory)
    private readonly directory: MasterTravelDirectory,
  ) {}
  @Get('import-source-files')
  @Header('Cache-Control', 'private, no-store')
  latestImport(
    @Req() req: AuthenticatedRequest,
    @Query('branchId') branchId: string,
    @Query('cityId') cityId: string,
  ) {
    return this.rates.importSources().latest(req.actor, branchId, cityId);
  }
  @Get('import-source-files/history')
  @Header('Cache-Control', 'private, no-store')
  importHistory(
    @Req() req: AuthenticatedRequest,
    @Query('branchId') branchId: string,
    @Query('cityId') cityId: string,
    @Query('page') page = '1',
  ) {
    return this.rates
      .importSources()
      .history(req.actor, branchId, cityId, Number(page));
  }
  @Get('import-source-files/:id/download')
  @Header('Cache-Control', 'private, no-store')
  downloadImport(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.rates.importSources().download(req.actor, id);
  }
  @Post('import-source-files')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 15728640, files: 1 } }),
  )
  saveImport(
    @Req() req: AuthenticatedRequest,
    @Body('branchId') branchId: string,
    @Body('cityId') cityId: string,
    @UploadedFile() file: { buffer: Buffer; originalname: string },
  ) {
    return this.rates.importSources().save(req.actor, branchId, cityId, file);
  }
  @Get('hotel-drafts')
  @Header('Cache-Control', 'private, no-store')
  listHotelDrafts(
    @Req() req: AuthenticatedRequest,
    @Query() query: Record<string, string>,
  ) {
    return this.rates.hotelDrafts(req.actor, query, false);
  }
  @Post('hotel-drafts')
  @Header('Cache-Control', 'private, no-store')
  saveHotelDraft(@Req() req: AuthenticatedRequest, @Body() input: unknown) {
    return this.rates.hotelDrafts(req.actor, input, true);
  }
  @Get('coefficient-defaults')
  @Header('Cache-Control', 'private, no-store')
  listCoefficientDefaults(
    @Req() req: AuthenticatedRequest,
    @Query('branchId') branchId: string,
    @Query('hotelId') hotelId: string,
  ) {
    return this.coefficientDefaults.list(req.actor, { branchId, hotelId });
  }

  @Post('coefficient-defaults')
  @Header('Cache-Control', 'private, no-store')
  saveCoefficientDefaults(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ) {
    return this.coefficientDefaults.save(req.actor, body);
  }

  @Get('tour-departures')
  @Header('Cache-Control', 'private, no-store')
  tourDepartures(@Req() req: AuthenticatedRequest) {
    this.packs.require(req.actor);
    return this.tours.pricingDepartures(req.actor.branchIds);
  }

  @Inject(TourPublicService) private readonly tours!: TourPublicService;
  @Get('pack-options')
  @Header('Cache-Control', 'private, no-store')
  packOptions(
    @Req() req: AuthenticatedRequest,
    @Query('kind') kind: string,
    @Query('search') search = '',
    @Query('page') page = '1',
    @Query('cityId') cityId?: string,
    @Query('countryId') countryId?: string,
  ) {
    this.packs.require(req.actor);
    if (
      !['countries', 'cities', 'hotels'].includes(kind) ||
      search.length > 100 ||
      !/^\d+$/.test(page) ||
      Number(page) < 1 ||
      Number(page) > 10000 ||
      (cityId &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          cityId,
        )) ||
      (countryId &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          countryId,
        ))
    )
      throw new BadRequestException();
    return this.directory.hotelRatePackChoices(
      kind as 'countries' | 'cities' | 'hotels',
      search,
      Number(page),
      cityId,
      countryId,
    );
  }

  @Get('packs')
  @Header('Cache-Control', 'private, no-store')
  packsList(
    @Req() req: AuthenticatedRequest,
    @Query('branchId') branchId?: string,
    @Query('page') page = '1',
    @Query('includeArchived') includeArchived?: string,
  ) {
    return this.packs.list(
      req.actor,
      branchId,
      Number(page),
      includeArchived === 'true',
    );
  }

  @Get('periods')
  @Header('Cache-Control', 'private, no-store')
  periods(
    @Req() req: AuthenticatedRequest,
    @Query('branchId') branchId: string,
    @Query('cityId') cityId: string,
  ) {
    return this.packs.periods(req.actor, branchId, cityId);
  }

  @Post('shared-periods')
  @Header('Cache-Control', 'private, no-store')
  createSharedPeriod(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.packs.createShared(body, key, req.actor);
  }

  @Get('packs/:id')
  @Header('Cache-Control', 'private, no-store')
  packDetail(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.packs.detail(id, req.actor);
  }

  @Post('packs')
  @Header('Cache-Control', 'private, no-store')
  createPack(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.packs.create(body, key, req.actor);
  }

  @Post('packs/ranges')
  @Header('Cache-Control', 'private, no-store')
  createPackRanges(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.packs.createRanges(body, key, req.actor);
  }

  @Post('packs/:id/archive')
  archivePack(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: { expectedVersion?: unknown },
  ) {
    return this.packs.archive(id, body?.expectedVersion, req.actor);
  }

  @Patch('packs/:id')
  @Header('Cache-Control', 'private, no-store')
  updatePack(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.packs.update(id, body, key, req.actor);
  }
  @Get('options')
  @Header('Cache-Control', 'private, no-store')
  options(
    @Req() req: AuthenticatedRequest,
    @Query('kind') kind: string,
    @Query('search') search = '',
    @Query('page') page = '1',
  ) {
    this.rates.require(req.actor);
    if (
      !['hotels', 'organizations', 'brokers', 'currencies'].includes(kind) ||
      search.length > 100 ||
      !/^\d+$/.test(page) ||
      Number(page) < 1 ||
      Number(page) > 10000
    )
      throw new BadRequestException();
    return this.directory.hotelRateChoices(
      kind as 'hotels' | 'organizations' | 'brokers' | 'currencies',
      search,
      Number(page),
    );
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  history(
    @Req() req: AuthenticatedRequest,
    @Query()
    query: { hotelId?: string; from?: string; to?: string; page?: string },
  ) {
    return this.rates.history(req.actor, query);
  }
  @Post()
  @Header('Cache-Control', 'private, no-store')
  save(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.rates.save(body, key, req.actor);
  }
}
@Module({
  imports: [
    IamModule,
    MasterDataModule,
    TicketRuntimeModule,
    NotificationsModule,
  ],
  controllers: [HotelRatesController, CombinedHotelRatePacksController],
  providers: [
    HotelCoefficientDefaultsService,
    CombinedHotelRatePacksService,
    AuthGuard,
    HotelRatesService,
    HotelRatePacksService,
    HotelPurchaseRatesPublicService,
  ],
  exports: [HotelPurchaseRatesPublicService, CombinedHotelRatePacksService],
})
export class HotelRatesModule {}
