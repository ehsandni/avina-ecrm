import { createHash, randomUUID } from 'node:crypto';
import {
  hotelRateBrokerFields,
  hotelRateBrokerId,
} from './hotel-rate-broker-reference';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  sharedHotelCandidates,
  validHotelStay,
  type HotelRatePeriodV1,
  type HotelOccupancyRateV1,
  type AuthenticatedActor,
} from '@nora/contracts';
import Joi from 'joi';
import type { Prisma } from '@nora/database';
import { DatabaseService } from '../database/database.service';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';
import { TourPublicService } from '../ticket-catalog/tour-public.service';
import {
  roomPrices,
  validateRatePack,
  type RatePackInput,
  type RoomKind,
} from './hotel-rates.validation';

const dateOnly = (date: Date) => date.toISOString().slice(0, 10);
const requestKey = (value: string | undefined) => {
  if (
    !value ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  )
    throw new BadRequestException('کلید ثبت نامعتبر است.');
  return value;
};
const fingerprint = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const rangeSchema = Joi.object<{ checkIn: string; checkOut: string }>({
  checkIn: Joi.string().isoDate().required(),
  checkOut: Joi.string().isoDate().required(),
}).required();
const multiRangeSchema = Joi.object<{
  pack: unknown;
  additionalRanges: { checkIn: string; checkOut: string }[];
}>({
  pack: Joi.object().required(),
  additionalRanges: Joi.array().items(rangeSchema).min(1).max(11).required(),
});

function rangeRequestKey(key: string, index: number) {
  if (!index) return key;
  const hash = fingerprint(['hotel-rate-pack-range', key, index]);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(12, 15)}-8${hash.slice(15, 18)}-${hash.slice(18, 30)}`;
}

@Injectable()
export class HotelRatePacksService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(MasterTravelDirectory)
    private readonly directory: MasterTravelDirectory,
    @Inject(TourPublicService) private readonly tours?: TourPublicService,
  ) {}

  require(actor: AuthenticatedActor, write = false) {
    if (
      !actor.permissions.includes(
        write ? 'reservations.hotel_purchase.write' : 'reservations.read',
      )
    )
      throw new ForbiddenException();
  }

  private async references(input: RatePackInput) {
    if (input.tourDepartureId) {
      if (!this.tours)
        throw new BadRequestException('سرویس نوبت تور در دسترس نیست.');
      const tour = await this.tours.pricingDeparture(input.tourDepartureId, [
        input.branchId,
      ]);
      if (
        input.cityId !== tour.package.destinationId ||
        input.checkIn < tour.startsOn ||
        input.checkOut > tour.endsOn
      ) {
        throw new BadRequestException(
          'شهر و بازه اقامت باید در مقصد و تاریخ نوبت انتخاب‌شده باشد.',
        );
      }
    }
    await this.directory.cityReference(input.cityId);
    return Promise.all(
      input.rows.map(async (row) => {
        const reference = await this.directory.hotelRatePackReference(
          input.cityId,
          row.hotelId,
          row.brokerId,
          row.roomRates.map((room) => room.roomTypeId),
        );
        const roomNames = new Map(
          (reference.roomTypes ?? []).map((room) => [room.id, room.name]),
        );
        const { roomRates, ...rate } = row;
        return {
          ...rate,
          ...hotelRateBrokerFields(row.brokerId, reference.brokerSource),
          hotelName: reference.hotelName,
          brokerName: reference.brokerName,
          roomRates: {
            create: (roomRates ?? []).map((room) => ({
              roomTypeId: room.roomTypeId,
              roomTypeName: roomNames.get(room.roomTypeId)!,
              factor: room.factor,
              maxAdults: room.maxAdults,
              maxChildren: room.maxChildren,
              maxChildren2To6: room.maxChildren2To6,
              maxChildren6To12: room.maxChildren6To12,
              maxInfants: room.maxInfants,
              ...(room.occupancyRates
                ? {
                    occupancyRates:
                      room.occupancyRates as unknown as Prisma.InputJsonValue,
                  }
                : {}),
            })),
          },
        };
      }),
    );
  }

  private async replay(
    actor: AuthenticatedActor,
    key: string,
    hash: string,
    packId?: string,
  ) {
    const prior = await this.db.client.reservationHotelRateBatch.findUnique({
      where: { actorId_requestKey: { actorId: actor.userId, requestKey: key } },
    });
    if (!prior) return null;
    if (
      prior.fingerprint !== hash ||
      !prior.packId ||
      (packId && prior.packId !== packId)
    )
      throw new ConflictException(
        'این کلید ثبت برای اطلاعات دیگری استفاده شده است.',
      );
    return {
      id: prior.packId,
      version: prior.version,
      batchId: prior.id,
      idempotentReplay: true,
    };
  }

  async create(
    raw: unknown,
    rawKey: string | undefined,
    actor: AuthenticatedActor,
  ) {
    return this.persist(raw, rawKey, actor);
  }

  async createRanges(
    raw: unknown,
    rawKey: string | undefined,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, true);
    const { error, value } = multiRangeSchema.validate(raw, { convert: false });
    if (error || !value)
      throw new BadRequestException(
        'بازه‌های اقامت را کامل و معتبر وارد کنید.',
      );
    const input = validateRatePack(value.pack);
    if (input.expectedVersion !== undefined || input.tourDepartureId)
      throw new BadRequestException('ثبت چند بازه برای بستهٔ مستقل جدید است.');
    if (!actor.branchIds.includes(input.branchId))
      throw new ForbiddenException();
    const periods = [
      { checkIn: input.checkIn, checkOut: input.checkOut },
      ...value.additionalRanges,
    ];
    if (
      periods.some(
        ({ checkIn, checkOut }) => !validHotelStay(checkIn, checkOut),
      ) ||
      new Set(periods.map(({ checkIn, checkOut }) => `${checkIn}/${checkOut}`))
        .size !== periods.length
    )
      throw new BadRequestException(
        'بازه‌های اقامت باید معتبر و غیرتکراری باشند.',
      );
    if (
      input.rows.some((row) =>
        row.roomRates.some((room) =>
          room.occupancyRates?.some(
            (rate) => !rate.exactStay && !rate.manualPricing,
          ),
        ),
      )
    )
      throw new BadRequestException(
        'نرخ‌های تاریخ‌دار هر شب را جداگانه ثبت کنید.',
      );
    const key = requestKey(rawKey);
    const hash = fingerprint({ action: 'create-pack-ranges', input, periods });
    const prior = await this.replay(actor, key, hash);
    if (prior) return prior;
    const rows = await this.references(input);
    try {
      return await this.db.client.$transaction(
        async (tx) => {
          const result = await this.insertPack(
            tx,
            input,
            actor,
            key,
            hash,
            rows,
          );
          for (const [index, period] of value.additionalRanges.entries()) {
            const retimed = rows.map((row) => ({
              ...row,
              roomRates: {
                create: row.roomRates.create.map((room) => ({
                  ...room,
                  ...(room.occupancyRates
                    ? {
                        occupancyRates: (
                          room.occupancyRates as unknown as HotelOccupancyRateV1[]
                        ).map((rate) => ({
                          ...rate,
                          startsOn: period.checkIn,
                          endsOnExclusive: period.checkOut,
                        })) as unknown as Prisma.InputJsonValue,
                      }
                    : {}),
                })),
              },
            }));
            await this.insertPack(
              tx,
              { ...input, ...period },
              actor,
              rangeRequestKey(key, index + 1),
              hash,
              retimed,
            );
          }
          return result;
        },
        { timeout: 30_000 },
      );
    } catch (error) {
      const saved = await this.replay(actor, key, hash);
      if (saved) return saved;
      throw error;
    }
  }

  private async persist(
    raw: unknown,
    rawKey: string | undefined,
    actor: AuthenticatedActor,
    shared?: { hash: string; periods: HotelRatePeriodV1[] },
  ) {
    this.require(actor, true);
    const input = validateRatePack(raw, !!shared);
    if (input.expectedVersion !== undefined)
      throw new BadRequestException('برای بستهٔ جدید نسخهٔ قبلی نفرستید.');
    if (!actor.branchIds.includes(input.branchId))
      throw new ForbiddenException();
    const key = requestKey(rawKey);
    const hash = shared?.hash ?? fingerprint({ action: 'create-pack', input });
    const prior = await this.replay(actor, key, hash);
    if (prior) return prior;
    const rows = await this.references(input);
    try {
      return await this.db.client.$transaction(
        async (tx) => {
          if (shared) {
            for (const period of shared.periods) {
              const current = await tx.reservationHotelRatePack.findFirst({
                where: {
                  id: period.id,
                  branchId: input.branchId,
                  currentVersion: period.version,
                  archivedAt: null,
                },
                select: { id: true },
              });
              if (!current)
                throw new ConflictException(
                  'نرخ‌های مبدأ تغییر کرده‌اند؛ بازه را تازه‌سازی کنید.',
                );
            }
          }
          return this.insertPack(
            tx,
            input,
            actor,
            key,
            hash,
            rows,
            shared?.periods,
          );
        },
        shared ? { isolationLevel: 'Serializable' } : undefined,
      );
    } catch (error) {
      const saved = await this.replay(actor, key, hash);
      if (saved) return saved;
      throw error;
    }
  }

  private async insertPack(
    tx: Prisma.TransactionClient,
    input: RatePackInput,
    actor: AuthenticatedActor,
    key: string,
    hash: string,
    rows: Awaited<ReturnType<HotelRatePacksService['references']>>,
    sourcePeriods?: HotelRatePeriodV1[],
  ) {
    const id = randomUUID();
    await tx.reservationHotelRatePack.create({
      data: {
        id,
        branchId: input.branchId,
        tourDepartureId: input.tourDepartureId ?? null,
        cityId: input.cityId,
        checkIn: new Date(input.checkIn),
        checkOut: new Date(input.checkOut),
        currency: input.currency,
        method: input.method,
        ...(sourcePeriods
          ? {
              sourcePeriods: {
                create: sourcePeriods.map((period) => ({
                  sourceBatchId: period.batchId,
                })),
              },
            }
          : {}),
      },
    });
    const batch = await tx.reservationHotelRateBatch.create({
      data: {
        branchId: input.branchId,
        actorId: actor.userId,
        requestKey: key,
        fingerprint: hash,
        packId: id,
        tourDepartureId: input.tourDepartureId ?? null,
        cityId: input.cityId,
        version: 1,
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
        action: 'reservations.hotel_rate_pack.create',
        entityType: 'ReservationHotelRatePack',
        entityId: id,
        outcome: 'SUCCESS',
        metadata: {
          branchId: input.branchId,
          cityId: input.cityId,
          version: 1,
          batchId: batch.id,
          count: rows.length,
        },
      },
    });
    return { id, version: 1, batchId: batch.id, idempotentReplay: false };
  }

  async periods(
    actor: AuthenticatedActor,
    branchId: string,
    cityId: string,
  ): Promise<HotelRatePeriodV1[]> {
    this.require(actor);
    if (!actor.branchIds.includes(branchId)) throw new ForbiddenException();
    if (Joi.string().uuid().required().validate(cityId).error)
      throw new BadRequestException();
    const packs = await this.db.client.reservationHotelRatePack.findMany({
      where: {
        branchId,
        cityId,
        archivedAt: null,
        tourDepartureId: null,
        sourcePeriods: { none: {} },
      },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          take: 1,
          include: { rows: { include: { roomRates: true } } },
        },
      },
      orderBy: [{ checkIn: 'asc' }, { id: 'asc' }],
      take: 501,
    });
    if (packs.length > 500)
      throw new BadRequestException(
        'تعداد دوره‌های این شهر بیش از حد مجاز است.',
      );
    return packs.map((pack) => {
      const batch = pack.versions[0];
      if (!batch || batch.version !== pack.currentVersion)
        throw new ConflictException('نسخهٔ بسته ناقص است.');
      return {
        id: pack.id,
        batchId: batch.id,
        version: batch.version,
        checkIn: dateOnly(batch.checkIn),
        checkOut: dateOnly(batch.checkOut),
        method: batch.method,
        rows: batch.rows.map((row) => ({
          hotelId: row.hotelId,
          hotelName: row.hotelName,
          brokerId: hotelRateBrokerId(row),
          brokerName: row.brokerName,
          currency: row.currency,
          roomRates: row.roomRates.map((room) => ({
            roomTypeId: room.roomTypeId,
            roomTypeName: room.roomTypeName,
            factor: room.factor.toString(),
            maxAdults: room.maxAdults,
            maxChildren: room.maxChildren,
            maxChildren2To6: room.maxChildren2To6,
            maxChildren6To12: room.maxChildren6To12,
            maxInfants: room.maxInfants,
            ...(Array.isArray(room.occupancyRates)
              ? {
                  occupancyRates:
                    room.occupancyRates as unknown as HotelOccupancyRateV1[],
                }
              : {}),
          })),
        })),
      };
    });
  }

  async createShared(
    raw: unknown,
    rawKey: string | undefined,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, true);
    const schema = Joi.object({
      branchId: Joi.string().uuid().required(),
      cityId: Joi.string().uuid().required(),
      checkIn: Joi.string().required(),
      checkOut: Joi.string().required(),
      selections: Joi.array()
        .min(1)
        .max(50)
        .unique('key')
        .items(
          Joi.object({
            key: Joi.string().max(100).required(),
            sourceBatchIds: Joi.array()
              .min(1)
              .max(500)
              .unique()
              .items(Joi.string().uuid())
              .required(),
          }).unknown(false),
        )
        .required(),
    }).unknown(false);
    const parsed = schema.validate(raw, { convert: false });
    if (parsed.error)
      throw new BadRequestException('بازه و هتل‌های منتخب را مشخص کنید.');
    const input = parsed.value as {
      branchId: string;
      cityId: string;
      checkIn: string;
      checkOut: string;
      selections: { key: string; sourceBatchIds: string[] }[];
    };
    if (!actor.branchIds.includes(input.branchId))
      throw new ForbiddenException();
    if (!validHotelStay(input.checkIn, input.checkOut))
      throw new BadRequestException('بازهٔ اقامت معتبر نیست.');
    const key = requestKey(rawKey);
    const hash = fingerprint({ action: 'shared-period', input });
    const prior = await this.replay(actor, key, hash);
    if (prior) return prior;
    const periods = await this.periods(actor, input.branchId, input.cityId);
    const candidates = sharedHotelCandidates(
      periods,
      input.checkIn,
      input.checkOut,
    );
    const selected = input.selections.map((selection) => {
      const candidate = candidates.find((item) => item.key === selection.key);
      if (
        !candidate?.available ||
        JSON.stringify(candidate.sourceBatchIds) !==
          JSON.stringify([...selection.sourceBatchIds].sort())
      )
        throw new ConflictException(
          'نرخ‌های مبدأ تغییر کرده‌اند؛ بازه را تازه‌سازی کنید.',
        );
      return candidate;
    });
    const ids = new Set(selected.flatMap((item) => item.sourceBatchIds));
    return this.persist(
      {
        branchId: input.branchId,
        cityId: input.cityId,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        currency: selected[0]!.currency,
        method: 'STAY',
        rows: selected.map((row) => ({
          hotelId: row.hotelId,
          brokerId: row.brokerId,
          base: '1',
          currency: row.currency,
          factors: {},
          roomRates: row.roomRates.map((room) => ({
            roomTypeId: room.roomTypeId,
            factor: room.factor,
            maxAdults: room.maxAdults,
            maxChildren: room.maxChildren,
            maxChildren2To6: room.maxChildren2To6,
            maxChildren6To12: room.maxChildren6To12,
            maxInfants: room.maxInfants,
            occupancyRates: room.occupancyRates,
          })),
        })),
      },
      key,
      actor,
      { hash, periods: periods.filter((period) => ids.has(period.batchId)) },
    );
  }

  async update(
    id: string,
    raw: unknown,
    rawKey: string | undefined,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, true);
    const input = validateRatePack(raw);
    const expectedVersion = input.expectedVersion;
    if (!expectedVersion)
      throw new BadRequestException('نسخهٔ فعلی بسته را مشخص کنید.');
    if (!actor.branchIds.includes(input.branchId))
      throw new ForbiddenException();
    const key = requestKey(rawKey);
    const hash = fingerprint({ action: 'update-pack', id, input });
    const prior = await this.replay(actor, key, hash, id);
    if (prior) return prior;
    const pack = await this.db.client.reservationHotelRatePack.findFirst({
      where: { id, branchId: { in: actor.branchIds } },
      include: {
        sourcePeriods: true,
        versions: {
          where: { version: expectedVersion },
          include: { rows: { include: { roomRates: true } } },
        },
      },
    });
    if (pack?.archivedAt)
      throw new ConflictException('بسته کنار گذاشته شده است.');
    if (pack?.sourcePeriods?.length)
      throw new BadRequestException(
        'برای اصلاح بازهٔ مشترک، دوره‌های مبدأ را ویرایش و بازهٔ مشترک تازه ثبت کنید.',
      );
    if (!pack) throw new NotFoundException('بستهٔ نرخ پیدا نشد.');
    if (pack.branchId !== input.branchId) throw new ForbiddenException();
    if (
      input.tourDepartureId &&
      pack.tourDepartureId &&
      pack.tourDepartureId !== input.tourDepartureId
    )
      throw new BadRequestException(
        'نوبت تور بسته ثبت‌شده قابل تغییر نیست؛ بسته جدید بسازید.',
      );
    if (pack.currentVersion !== expectedVersion)
      throw new ConflictException(
        'این بسته هم‌زمان تغییر کرده است؛ نسخهٔ تازه را باز کنید.',
      );
    for (const previous of pack.versions?.[0]?.rows ?? []) {
      const next = input.rows.find((row) => row.hotelId === previous.hotelId);
      if (
        next &&
        !next.roomRates.length &&
        previous.roomRates.some((room) => Array.isArray(room.occupancyRates))
      )
        throw new BadRequestException(
          'نرخ‌های ترکیبی با ویرایشگر قدیمی حذف نمی‌شوند؛ نسخه تازهٔ بسته را باز کنید.',
        );
      for (const room of previous.roomRates) {
        const submitted = next?.roomRates.find(
          (r) => r.roomTypeId === room.roomTypeId,
        );
        if (
          Array.isArray(room.occupancyRates) &&
          submitted &&
          !submitted.occupancyRates
        )
          throw new BadRequestException(
            'برای حفظ نرخ‌های ترکیبی، نسخه تازهٔ ویرایشگر را باز کنید؛ نرخ‌های قبلی حذف نشدند.',
          );
      }
    }
    const rows = await this.references(input);
    try {
      return await this.db.client.$transaction(async (tx) => {
        const changed = await tx.reservationHotelRatePack.updateMany({
          where: { id, currentVersion: expectedVersion, archivedAt: null },
          data: {
            cityId: input.cityId,
            tourDepartureId: input.tourDepartureId ?? null,
            checkIn: new Date(input.checkIn),
            checkOut: new Date(input.checkOut),
            currency: input.currency,
            method: input.method,
            currentVersion: { increment: 1 },
          },
        });
        if (!changed.count)
          throw new ConflictException(
            'این بسته هم‌زمان تغییر کرده است؛ نسخهٔ تازه را باز کنید.',
          );
        const version = expectedVersion + 1;
        const batch = await tx.reservationHotelRateBatch.create({
          data: {
            branchId: input.branchId,
            actorId: actor.userId,
            requestKey: key,
            fingerprint: hash,
            packId: id,
            cityId: input.cityId,
            version,
            tourDepartureId: input.tourDepartureId ?? null,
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
            action: 'reservations.hotel_rate_pack.update',
            entityType: 'ReservationHotelRatePack',
            entityId: id,
            outcome: 'SUCCESS',
            metadata: {
              branchId: input.branchId,
              cityId: input.cityId,
              version,
              batchId: batch.id,
              count: rows.length,
            },
          },
        });
        return { id, version, batchId: batch.id, idempotentReplay: false };
      });
    } catch (error) {
      const saved = await this.replay(actor, key, hash, id);
      if (saved) return saved;
      throw error;
    }
  }

  async archive(
    id: string,
    expectedVersion: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, true);
    if (!Number.isSafeInteger(expectedVersion) || Number(expectedVersion) < 1)
      throw new BadRequestException();
    return this.db.client.$transaction(async (tx) => {
      const pack = await tx.reservationHotelRatePack.findFirst({
        where: { id, branchId: { in: actor.branchIds } },
      });
      if (!pack) throw new NotFoundException();
      if (pack.archivedAt)
        return { id, archivedAt: pack.archivedAt.toISOString() };
      const archivedAt = new Date();
      const changed = await tx.reservationHotelRatePack.updateMany({
        where: {
          id,
          currentVersion: Number(expectedVersion),
          archivedAt: null,
        },
        data: { archivedAt },
      });
      if (changed.count !== 1)
        throw new ConflictException(
          'نسخهٔ بسته تغییر کرده است؛ تازه‌سازی کنید.',
        );
      await tx.auditEvent.create({
        data: {
          actorUserId: actor.userId,
          action: 'reservations.hotel_rate_pack.archive',
          entityType: 'ReservationHotelRatePack',
          entityId: id,
          outcome: 'SUCCESS',
          metadata: { branchId: pack.branchId, version: pack.currentVersion },
        },
      });
      return { id, archivedAt: archivedAt.toISOString() };
    });
  }

  async list(
    actor: AuthenticatedActor,
    branchId?: string,
    page = 1,
    includeArchived = false,
  ) {
    this.require(actor);
    if (branchId && !actor.branchIds.includes(branchId))
      throw new ForbiddenException();
    if (!Number.isInteger(page) || page < 1 || page > 10000)
      throw new BadRequestException();
    const where = {
      branchId: { in: branchId ? [branchId] : actor.branchIds },
      ...(includeArchived ? {} : { archivedAt: null }),
    };
    const [packs, total] = await this.db.client.$transaction([
      this.db.client.reservationHotelRatePack.findMany({
        where,
        include: {
          city: { select: { name: true } },
          sourcePeriods: { select: { sourceBatchId: true } },
        },
        orderBy: [{ checkIn: 'asc' }, { checkOut: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * 50,
        take: 50,
      }),
      this.db.client.reservationHotelRatePack.count({ where }),
    ]);
    if (!packs.length) return { data: [], total, page };
    const batches = await this.db.client.reservationHotelRateBatch.findMany({
      where: {
        OR: packs.map((pack) => ({
          packId: pack.id,
          version: pack.currentVersion,
        })),
      },
      select: { packId: true, _count: { select: { rows: true } } },
    });
    const counts = new Map(
      batches.map((batch) => [batch.packId, batch._count.rows]),
    );
    return {
      data: packs.map((pack) => ({
        id: pack.id,
        archivedAt: pack.archivedAt?.toISOString() ?? null,
        tourDepartureId: pack.tourDepartureId,
        sharedPeriod: !!pack.sourcePeriods?.length,
        branchId: pack.branchId,
        cityId: pack.cityId,
        cityName: pack.city.name,
        checkIn: dateOnly(pack.checkIn),
        checkOut: dateOnly(pack.checkOut),
        currency: pack.currency,
        method: pack.method,
        version: pack.currentVersion,
        hotelCount: counts.get(pack.id) ?? 0,
        updatedAt: pack.updatedAt.toISOString(),
      })),
      total,
      page,
    };
  }

  async detail(id: string, actor: AuthenticatedActor) {
    this.require(actor);
    const pack = await this.db.client.reservationHotelRatePack.findFirst({
      where: { id, branchId: { in: actor.branchIds } },
      include: {
        city: { select: { name: true } },
        sourcePeriods: { select: { sourceBatchId: true } },
        versions: {
          orderBy: { version: 'desc' },
          take: 1,
          include: {
            rows: {
              orderBy: { hotelName: 'asc' },
              include: { roomRates: { orderBy: { roomTypeName: 'asc' } } },
            },
          },
        },
      },
    });
    if (!pack) throw new NotFoundException('بستهٔ نرخ پیدا نشد.');
    const batch = pack.versions[0];
    if (!batch || batch.version !== pack.currentVersion)
      throw new ConflictException('نسخهٔ بسته ناقص است.');
    return {
      id: pack.id,
      branchId: pack.branchId,
      sharedPeriod: !!pack.sourcePeriods?.length,
      tourDepartureId: batch.tourDepartureId,
      cityId: batch.cityId,
      cityName: pack.city.name,
      checkIn: dateOnly(batch.checkIn),
      checkOut: dateOnly(batch.checkOut),
      currency: batch.currency,
      method: batch.method,
      version: batch.version,
      batchId: batch.id,
      rows: batch.rows.map((row) => ({
        id: row.id,
        hotelId: row.hotelId,
        hotelName: row.hotelName,
        brokerId: hotelRateBrokerId(row),
        brokerName: row.brokerName,
        base: row.base.toString(),
        currency: row.currency,
        factors: row.factors as Partial<Record<RoomKind, string>>,
        roomRates: row.roomRates.map((room) => ({
          roomTypeId: room.roomTypeId,
          roomTypeName: room.roomTypeName,
          factor: room.factor.toString(),
          maxAdults: room.maxAdults,
          maxChildren: room.maxChildren,
          maxChildren2To6: room.maxChildren2To6,
          maxChildren6To12: room.maxChildren6To12,
          maxInfants: room.maxInfants,
          ...(room.occupancyRates
            ? { occupancyRates: room.occupancyRates }
            : {}),
        })),
        prices: roomPrices(
          row.base.toString(),
          row.factors as Partial<Record<RoomKind, string>>,
          row.currency,
        ),
      })),
    };
  }
}
