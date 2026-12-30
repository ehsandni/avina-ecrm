import { IamReservationsDirectory } from '../iam/iam-reservations-directory';
import { NotificationsService } from '../notifications/notifications.service';
import { assertRateEditable } from './hotel-rate-lock';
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
  Optional,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  sharedHotelCandidates,
  validHotelStay,
  validHotelRateWindow,
  type HotelRatePeriodV1,
  type HotelOccupancyRateV1,
  type AuthenticatedActor,
} from '@nora/contracts';
import Joi from 'joi';
import { Prisma } from '@nora/database';
import {
  activeIndependentHotelRatePacks,
  independentHotelRatePeriod,
  latestHotelRatePeriod,
  lockHotelRateCity,
} from './latest-hotel-rate-period';
import { DatabaseService } from '../database/database.service';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';
import { TourPublicService } from '../ticket-catalog/tour-public.service';
import {
  roomPrices,
  validateRatePack,
  type RatePackInput,
  type RoomKind,
} from './hotel-rates.validation';

type PreparedRows = Awaited<ReturnType<HotelRatePacksService['references']>>;
const matrixBoards = (input: RatePackInput) =>
  [
    ...new Set(
      input.rows.flatMap(({ roomRates }) =>
        roomRates.flatMap(({ occupancyRates }) =>
          (occupancyRates ?? []).flatMap((rate) =>
            !rate.exactStay && !rate.manualPricing ? [rate.board] : [],
          ),
        ),
      ),
    ),
  ].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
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
    @Optional()
    @Inject(IamReservationsDirectory)
    private readonly rateRecipients?: IamReservationsDirectory,
    @Optional()
    @Inject(NotificationsService)
    private readonly rateNotifications?: NotificationsService,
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
      periods.some(({ checkIn, checkOut }) =>
        input.flexibleNights
          ? !validHotelRateWindow(checkIn, checkOut, input.flexibleNights)
          : !validHotelStay(checkIn, checkOut),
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
    if (sourcePeriods || input.tourDepartureId || input.flexibleNights)
      return this.writePack(tx, input, actor, key, hash, rows, {
        sourcePeriods,
      });

    await lockHotelRateCity(tx, input.branchId, input.cityId);
    const [active] = await activeIndependentHotelRatePacks(
      tx,
      input,
      matrixBoards(input),
    );
    if (!active) return this.writePack(tx, input, actor, key, hash, rows);
    const current = await tx.reservationHotelRatePack.findFirst({
      where: { id: active.id, archivedAt: null },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          take: 1,
          include: { rows: { include: { roomRates: true } } },
        },
      },
    });
    if (!current) throw new ConflictException('نسخهٔ بسته ناقص است.');
    const batch = current.versions[0];
    if (!batch || batch.version !== current.currentVersion)
      throw new ConflictException('نسخهٔ بسته ناقص است.');

    // A repeat form save replaces the hotels submitted in this request.
    // Carry forward all other hotels from the current snapshot.
    const submittedHotels = new Set(rows.map(({ hotelId }) => hotelId));
    const retained: PreparedRows = batch.rows
      .filter(({ hotelId }) => !submittedHotels.has(hotelId))
      .map((row) => ({
        hotelId: row.hotelId,
        hotelName: row.hotelName,
        ...hotelRateBrokerFields(
          hotelRateBrokerId(row),
          row.registeredBrokerId ? 'BROKER' : 'ORGANIZATION',
        ),
        brokerName: row.brokerName,
        base: row.base.toString(),
        currency: row.currency as PreparedRows[number]['currency'],
        factors: row.factors as PreparedRows[number]['factors'],
        roomRates: {
          create: row.roomRates.map((room) => ({
            roomTypeId: room.roomTypeId,
            roomTypeName: room.roomTypeName,
            factor: room.factor.toString(),
            maxAdults: room.maxAdults,
            maxChildren: room.maxChildren,
            maxChildren2To6: room.maxChildren2To6,
            maxChildren6To12: room.maxChildren6To12,
            maxInfants: room.maxInfants,
            ...(room.occupancyRates != null
              ? { occupancyRates: room.occupancyRates as Prisma.InputJsonValue }
              : {}),
          })),
        },
      }));
    return this.writePack(tx, input, actor, key, hash, [...retained, ...rows], {
      current,
    });
  }

  private async writePack(
    tx: Prisma.TransactionClient,
    input: RatePackInput,
    actor: AuthenticatedActor,
    key: string,
    hash: string,
    rows: PreparedRows,
    options?: {
      current?: { id: string; currentVersion: number };
      sourcePeriods?: HotelRatePeriodV1[] | undefined;
    },
  ) {
    const current = options?.current;
    const sourcePeriods = options?.sourcePeriods;
    const id = current?.id ?? randomUUID();
    const version = (current?.currentVersion ?? 0) + 1;
    const attributes = {
      flexibleNights: input.flexibleNights ?? null,
      cityId: input.cityId,
      tourDepartureId: input.tourDepartureId ?? null,
      checkIn: new Date(input.checkIn),
      checkOut: new Date(input.checkOut),
      currency: input.currency,
      method: input.method,
    };
    if (current) {
      assertRateEditable(input.checkIn);
      const changed = await tx.reservationHotelRatePack.updateMany({
        where: { id, currentVersion: current.currentVersion, archivedAt: null },
        data: { ...attributes, currentVersion: version },
      });
      if (!changed.count)
        throw new ConflictException(
          'این بسته هم‌زمان تغییر کرده است؛ نسخهٔ تازه را باز کنید.',
        );
    } else
      await tx.reservationHotelRatePack.create({
        data: {
          id,
          branchId: input.branchId,
          ...attributes,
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
      select: { id: true, city: { select: { name: true } } },
      data: {
        branchId: input.branchId,
        actorId: actor.userId,
        requestKey: key,
        fingerprint: hash,
        packId: id,
        ...attributes,
        version,
        rows: { create: rows },
      },
    });
    await tx.auditEvent.create({
      data: {
        actorUserId: actor.userId,
        action: current
          ? 'reservations.hotel_rate_pack.update'
          : 'reservations.hotel_rate_pack.create',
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
    if (this.rateRecipients && this.rateNotifications) {
      const city = batch.city?.name.trim();
      const title = 'نرخ خرید هتل به‌روز شد';
      await this.rateNotifications.createWithinTransaction(tx, {
        recipientUserIds: await this.rateRecipients.recipients(
          input.branchId,
          tx,
          '/sales/pricing/management',
        ),
        actorUserId: actor.userId,
        sourceModule: 'reservations',
        eventType: 'reservations.hotel-rates.updated',
        title: city ? `${title} — ${city}` : title,
        message:
          'نرخ جدید هتل‌ها ثبت شد. تغییرات را در بخش بستن پکیج بررسی کنید.',
        entityType: 'ReservationHotelRatePack',
        entityId: batch.id,
        href: '/sales/pricing/management',
      });
    }
    return { id, version, batchId: batch.id, idempotentReplay: false };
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
    const current = await this.db.client.$queryRaw<{ id: string }[]>`
      SELECT p.id FROM reservation_hotel_rate_packs p
      WHERE p."branchId" = ${branchId}::uuid AND p."cityId" = ${cityId}::uuid
        AND p."archivedAt" IS NULL AND p."tourDepartureId" IS NULL AND p."flexibleNights" IS NULL
        AND NOT EXISTS (SELECT 1 FROM reservation_hotel_rate_pack_sources s WHERE s."packId" = p.id)
        AND ${latestHotelRatePeriod}
      LIMIT 501
    `;
    const packs = await this.db.client.reservationHotelRatePack.findMany({
      where: {
        id: { in: current.map(({ id }) => id) },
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
    assertRateEditable(pack.checkIn);
    assertRateEditable(input.checkIn);
    const rows = await this.references(input);
    try {
      return await this.db.client.$transaction(async (tx) => {
        if (!pack.tourDepartureId && !input.tourDepartureId) {
          for (const cityId of [...new Set([pack.cityId, input.cityId])].sort())
            await lockHotelRateCity(tx, input.branchId, cityId);
          const previousPeriod = independentHotelRatePeriod(pack);
          // Flexible offers coexist, even for identical windows. Fixed periods retain their version chain.
          const [latest, ...siblings] = pack.flexibleNights
            ? [{ id }]
            : await activeIndependentHotelRatePacks(tx, pack, {
                id,
                version: expectedVersion,
              });
          if (latest?.id !== id)
            throw new ConflictException(
              'این بسته هم‌زمان تغییر کرده است؛ نسخهٔ تازه را باز کنید.',
            );
          const targetPeriod = independentHotelRatePeriod(input);
          if (
            !!pack.flexibleNights !== !!input.flexibleNights ||
            JSON.stringify(previousPeriod) !== JSON.stringify(targetPeriod)
          ) {
            const [target] = input.flexibleNights
              ? []
              : await activeIndependentHotelRatePacks(
                  tx,
                  input,
                  matrixBoards(input),
                );
            if (target)
              throw new ConflictException(
                'این بسته هم‌زمان تغییر کرده است؛ نسخهٔ تازه را باز کنید.',
              );
            if (siblings.length)
              await tx.reservationHotelRatePack.updateMany({
                where: {
                  ...previousPeriod,
                  id: { in: siblings.map(({ id }) => id) },
                },
                data: { archivedAt: new Date() },
              });
          }
        }
        return this.writePack(tx, input, actor, key, hash, rows, {
          current: { id, currentVersion: expectedVersion },
        });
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
        include: { sourcePeriods: { select: { sourceBatchId: true } } },
      });
      if (!pack) throw new NotFoundException();
      if (pack.archivedAt)
        return { id, archivedAt: pack.archivedAt.toISOString() };
      assertRateEditable(pack.checkIn);
      const archivedAt = new Date();
      const independent =
        !pack.flexibleNights &&
        !pack.tourDepartureId &&
        !pack.sourcePeriods.length;
      let siblings;
      if (independent) {
        await lockHotelRateCity(tx, pack.branchId, pack.cityId);
        const period = independentHotelRatePeriod(pack);
        const [latest, ...older] = await activeIndependentHotelRatePacks(
          tx,
          pack,
          { id, version: pack.currentVersion },
        );
        if (latest?.id === id && older.length)
          siblings = { ...period, id: { in: older.map(({ id }) => id) } };
      }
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
      if (siblings)
        await tx.reservationHotelRatePack.updateMany({
          where: siblings,
          data: { archivedAt },
        });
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
    const branches = branchId ? [branchId] : actor.branchIds;
    if (!branches.length) return { data: [], total: 0, page };
    const include = {
      city: { select: { name: true } },
      sourcePeriods: { select: { sourceBatchId: true } },
    } as const;
    const orderBy = [
      { checkIn: 'asc' },
      { checkOut: 'asc' },
      { id: 'asc' },
    ] satisfies Prisma.ReservationHotelRatePackOrderByWithRelationInput[];
    const [packs, total] = includeArchived
      ? await this.db.client.$transaction([
          this.db.client.reservationHotelRatePack.findMany({
            where,
            include,
            orderBy,
            skip: (page - 1) * 50,
            take: 50,
          }),
          this.db.client.reservationHotelRatePack.count({ where }),
        ])
      : await this.db.client.$transaction(async (tx) => {
          const [current] = await tx.$queryRaw<
            { total: number; ids: string[] }[]
          >`
            WITH current_packs AS (
              SELECT p.id, p."checkIn", p."checkOut"
              FROM reservation_hotel_rate_packs p
              WHERE p."branchId" IN (${Prisma.join(branches.map((id) => Prisma.sql`${id}::uuid`))})
                AND p."archivedAt" IS NULL AND ${latestHotelRatePeriod}
            )
            SELECT count(*)::int AS total,
              ARRAY(SELECT id FROM current_packs ORDER BY "checkIn", "checkOut", id
                LIMIT 50 OFFSET ${(page - 1) * 50}) AS ids
            FROM current_packs
          `;
          const ids = current?.ids ?? [];
          const active = ids.length
            ? await tx.reservationHotelRatePack.findMany({
                where: { ...where, id: { in: ids } },
                include,
                orderBy,
              })
            : [];
          return [active, current?.total ?? 0] as const;
        });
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
        ...(pack.flexibleNights ? { flexibleNights: pack.flexibleNights } : {}),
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
              include: {
                hotel: { select: { name: true, englishName: true } },
                roomRates: { orderBy: { roomTypeName: 'asc' } },
              },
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
      ...(batch.flexibleNights ? { flexibleNights: batch.flexibleNights } : {}),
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
        hotelName:
          row.hotel?.englishName?.trim() || row.hotel?.name || row.hotelName,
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
