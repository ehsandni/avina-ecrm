import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
  Inject,
} from '@nestjs/common';
import {
  validHotelStay,
  type AuthenticatedActor,
  type CombinedHotelRatePackInputV1,
  type CombinedHotelRatePackV1,
  type CombinedHotelRatePackSummaryV1,
} from '@nora/contracts';
import { createHash } from 'node:crypto';
import Joi from 'joi';
import { DatabaseService } from '../database/database.service';
import { AuthGuard } from '../iam/auth.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';

const uuid = Joi.string().guid().lowercase();
const packInput = Joi.object<CombinedHotelRatePackInputV1>({
  id: uuid.required(),
  expectedVersion: Joi.number().integer().min(0).max(2147483646).required(),
  branchId: uuid.required(),
  firstCityId: uuid.required(),
  secondCityId: uuid.invalid(Joi.ref('firstCityId')).required(),
  title: Joi.string().trim().min(1).max(150).required(),
  checkIn: Joi.string().required(),
  checkOut: Joi.string().required(),
  currencyCode: Joi.string()
    .pattern(/^[A-Z]{3}$/)
    .required(),
  pairs: Joi.array()
    .items(
      Joi.object({
        firstHotelId: uuid.required(),
        secondHotelId: uuid.invalid(Joi.ref('firstHotelId')).required(),
        total: Joi.string()
          .pattern(/^\d{1,15}(?:\.\d{1,2})?$/)
          .required(),
      }),
    )
    .min(1)
    .max(100)
    .unique(
      (left, right) =>
        left.firstHotelId === right.firstHotelId &&
        left.secondHotelId === right.secondHotelId,
    )
    .required(),
}).required();

export function validateCombinedHotelRatePack(raw: unknown) {
  const { value, error } = packInput.validate(raw);
  if (error || !validHotelStay(value.checkIn, value.checkOut))
    throw new BadRequestException(
      'دو شهر متفاوت، بازهٔ معتبر و هتل‌ها و مبلغ هر ترکیب را بررسی کنید.',
    );
  return value;
}

const cities = {
  firstCity: { select: { name: true } },
  secondCity: { select: { name: true } },
} as const;
type PackRecord = Omit<
  CombinedHotelRatePackSummaryV1,
  'checkIn' | 'checkOut' | 'firstCityName' | 'secondCityName'
> & {
  checkIn: Date;
  checkOut: Date;
  firstCity: { name: string };
  secondCity: { name: string };
};

function summary(row: PackRecord): CombinedHotelRatePackSummaryV1 {
  return {
    id: row.id,
    version: row.version,
    branchId: row.branchId,
    firstCityId: row.firstCityId,
    firstCityName: row.firstCity.name,
    secondCityId: row.secondCityId,
    secondCityName: row.secondCity.name,
    title: row.title,
    checkIn: row.checkIn.toISOString().slice(0, 10),
    checkOut: row.checkOut.toISOString().slice(0, 10),
    currencyCode: row.currencyCode,
  };
}

@Injectable()
export class CombinedHotelRatePacksService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(MasterTravelDirectory)
    private readonly directory: MasterTravelDirectory,
  ) {}

  private authorize(
    actor: AuthenticatedActor,
    branchId: string,
    write = false,
  ) {
    if (
      !actor.branchIds.includes(branchId) ||
      !actor.permissions.includes('reservations.read') ||
      !actor.permissions.includes(
        write ? 'reservations.hotel_purchase.write' : 'reservations.read',
      )
    )
      throw new ForbiddenException();
  }

  async list(
    actor: AuthenticatedActor,
    branchId: string,
    page: number,
    route?: { firstCityId: string; secondCityId: string },
  ) {
    this.authorize(actor, branchId);
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > 10000 ||
      (route &&
        (uuid.validate(route.firstCityId).error ||
          uuid.validate(route.secondCityId).error))
    )
      throw new BadRequestException();
    const rows = await this.db.client.reservationCombinedHotelRatePack.findMany(
      {
        where: { branchId, ...route },
        include: cities,
        orderBy: [{ checkIn: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * 50,
        take: 51,
      },
    );
    return { data: rows.slice(0, 50).map(summary), hasMore: rows.length > 50 };
  }

  async detail(
    actor: AuthenticatedActor,
    id: string,
  ): Promise<CombinedHotelRatePackV1> {
    const row = await this.db.client.reservationCombinedHotelRatePack.findFirst(
      {
        where: { id, branchId: { in: actor.branchIds } },
        include: cities,
      },
    );
    if (!row) throw new NotFoundException();
    this.authorize(actor, row.branchId);
    return {
      ...summary(row),
      pairs: row.pairs as unknown as CombinedHotelRatePackV1['pairs'],
    };
  }

  async save(actor: AuthenticatedActor, raw: unknown) {
    const input = validateCombinedHotelRatePack(raw);
    const {
      id,
      branchId,
      expectedVersion,
      pairs,
      checkIn,
      checkOut,
      firstCityId,
      secondCityId,
      currencyCode,
      title,
    } = input;
    this.authorize(actor, branchId, true);
    const pack = this.db.client.reservationCombinedHotelRatePack;
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          id,
          branchId,
          expectedVersion,
          firstCityId,
          secondCityId,
          title,
          checkIn,
          checkOut,
          currencyCode,
          pairs.map(({ firstHotelId, secondHotelId, total }) => [
            firstHotelId,
            secondHotelId,
            total,
          ]),
        ]),
      )
      .digest('hex');
    const scope = { id, branchId };
    const prior = await pack.findFirst({ where: scope });
    if (prior?.fingerprint === fingerprint) return this.detail(actor, id);
    if ((prior?.version ?? 0) !== expectedVersion)
      throw new ConflictException(
        'نسخهٔ بسته تغییر کرده است. بسته را دوباره باز کنید.',
      );
    await Promise.all([
      this.directory.cityReference(firstCityId),
      this.directory.cityReference(secondCityId),
      this.directory.currencyReference(currencyCode),
    ]);
    const names = async (cityId: string, ids: string[]) =>
      new Map(
        await Promise.all(
          [...new Set(ids)].map(
            async (hotelId) =>
              [
                hotelId,
                (
                  await this.directory.hotelRatePackReference(
                    cityId,
                    hotelId,
                    null,
                  )
                ).hotelName,
              ] as const,
          ),
        ),
      );
    const [firstNames, secondNames] = await Promise.all([
      names(
        firstCityId,
        pairs.map((pair) => pair.firstHotelId),
      ),
      names(
        secondCityId,
        pairs.map((pair) => pair.secondHotelId),
      ),
    ]);
    const data = {
      firstCityId,
      secondCityId,
      currencyCode,
      title,
      checkIn: new Date(checkIn),
      checkOut: new Date(checkOut),
      pairs: pairs.map((pair) => ({
        ...pair,
        firstHotelName: firstNames.get(pair.firstHotelId)!,
        secondHotelName: secondNames.get(pair.secondHotelId)!,
      })),
      fingerprint,
      version: expectedVersion + 1,
    };
    try {
      await this.db.client.$transaction(async (tx) => {
        if (expectedVersion === 0)
          await tx.reservationCombinedHotelRatePack.create({
            data: { id, branchId, ...data },
          });
        else {
          const updated = await tx.reservationCombinedHotelRatePack.updateMany({
            where: { ...scope, version: expectedVersion },
            data,
          });
          if (updated.count !== 1)
            throw new ConflictException(
              'نسخهٔ بسته تغییر کرده است. بسته را دوباره باز کنید.',
            );
        }
        await tx.auditEvent.create({
          data: {
            actorUserId: actor.userId,
            action: expectedVersion
              ? 'reservations.combined_hotel_rate_pack.update'
              : 'reservations.combined_hotel_rate_pack.create',
            entityType: 'ReservationCombinedHotelRatePack',
            entityId: id,
            outcome: 'SUCCESS',
            metadata: { branchId, version: data.version, pairs: pairs.length },
          },
        });
      });
    } catch (reason) {
      const current = await pack.findFirst({ where: scope });
      if (current?.fingerprint !== fingerprint) {
        if (current && !expectedVersion)
          throw new ConflictException(
            'نسخهٔ بسته تغییر کرده است. بسته را دوباره باز کنید.',
          );
        throw reason;
      }
    }
    return this.detail(actor, id);
  }
}

@Controller('reservations/hotel-rates/combined-packs')
@UseGuards(AuthGuard)
export class CombinedHotelRatePacksController {
  constructor(
    @Inject(CombinedHotelRatePacksService)
    private readonly packs: CombinedHotelRatePacksService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @Req() req: AuthenticatedRequest,
    @Query('branchId') branchId: string,
    @Query('page') page = '1',
    @Query('firstCityId') firstCityId?: string,
    @Query('secondCityId') secondCityId?: string,
  ) {
    if (Boolean(firstCityId) !== Boolean(secondCityId))
      throw new BadRequestException();
    return this.packs.list(
      req.actor,
      branchId,
      Number(page),
      firstCityId && secondCityId ? { firstCityId, secondCityId } : undefined,
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.packs.detail(req.actor, id);
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  save(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.packs.save(req.actor, body);
  }
}
