import { assertRateEditable } from './hotel-rate-lock';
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
  combinedRateEndDate,
  hotelStayPriceKinds,
  maxCombinedRateStays,
  validCombinedPersonPrices,
  validHotelStay,
  validHotelRateWindow,
  type AuthenticatedActor,
  type CombinedHotelRatePackInputV1,
  type CombinedHotelRatePackV1,
  type CombinedHotelRatePackSummaryV1,
  type CombinedRateItineraryInputV1,
  type CombinedRateItineraryV1,
} from '@nora/contracts';
import { createHash } from 'node:crypto';
import Joi from 'joi';
import { DatabaseService } from '../database/database.service';
import { AuthGuard } from '../iam/auth.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';

const uuid = Joi.string().guid().lowercase();
const currency = Joi.string().pattern(/^[A-Z]{3}$/);
const total = Joi.string().pattern(/^\d{1,15}(?:\.\d{1,2})?$/);
const itineraryInput = Joi.object<CombinedRateItineraryInputV1>({
  id: uuid.required(),
  branchId: uuid.required(),
  expectedVersion: Joi.number().integer().min(0).max(2147483646).required(),
  checkIn: Joi.string().required(),
  validUntil: Joi.string(),
  currencyCode: currency.required(),
  additionalStays: Joi.array()
    .items(
      Joi.object({
        id: uuid.required(),
        checkIn: Joi.string().required(),
        validUntil: Joi.string(),
      }),
    )
    .min(1)
    .max(maxCombinedRateStays - 1),
  destinations: Joi.array()
    .items(
      Joi.object({
        cityId: uuid.required(),
        nights: Joi.number().integer().min(1).max(365).required(),
      }),
    )
    .min(2)
    .max(10)
    .unique('cityId')
    .required(),
  rates: Joi.array()
    .items(
      Joi.object({
        hotelIds: Joi.array().items(uuid).min(2).max(10).unique().required(),
        roomTypeIdsByHotel: Joi.object().pattern(uuid, uuid).max(10),
        currencyCode: currency.required(),
        total,
        personPrices: Joi.object(
          Object.fromEntries(hotelStayPriceKinds.map((kind) => [kind, total])),
        ),
      })
        .xor('total', 'personPrices')
        .custom((rate, helpers) =>
          !rate.personPrices ||
          validCombinedPersonPrices(rate.personPrices, rate.currencyCode)
            ? rate
            : helpers.error('any.invalid'),
        ),
    )
    .min(1)
    .max(100)
    .required(),
}).required();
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
  'checkIn' | 'checkOut' | 'firstCityName' | 'secondCityName' | 'flexibleNights'
> & {
  flexibleNights: number | null;
  checkIn: Date;
  checkOut: Date;
  firstCity: { name: string };
  secondCity: { name: string };
  pairs: unknown;
};

function storedItinerary(pairs: unknown) {
  return pairs && typeof pairs === 'object' && 'destinations' in pairs
    ? (pairs as CombinedRateItineraryV1)
    : undefined;
}

function summary(row: PackRecord): CombinedHotelRatePackSummaryV1 {
  const itinerary = storedItinerary(row.pairs);
  return {
    id: row.id,
    ...(row.flexibleNights ? { flexibleNights: row.flexibleNights } : {}),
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
    ...(itinerary ? { destinations: itinerary.destinations } : {}),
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
        where: { branchId, archivedAt: null, ...route },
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
        where: { id, archivedAt: null, branchId: { in: actor.branchIds } },
        include: cities,
      },
    );
    if (!row) throw new NotFoundException();
    this.authorize(actor, row.branchId);
    const itinerary = storedItinerary(row.pairs);
    return {
      ...summary(row),
      pairs: itinerary
        ? []
        : (row.pairs as unknown as CombinedHotelRatePackV1['pairs']),
      ...(itinerary ? { itinerary } : {}),
    };
  }

  /** Purchase sources are scoped by the authorized pricing departure's branch. */
  async forPricing(branchId: string, departureDay: string) {
    const date = new Date(departureDay);
    const rows = await this.db.client.reservationCombinedHotelRatePack.findMany(
      {
        where: {
          branchId,
          archivedAt: null,
          checkIn: { lte: date },
          checkOut: { gte: date },
        },
        include: cities,
        orderBy: [{ checkIn: 'desc' }, { id: 'asc' }],
      },
    );
    const roomLookups = new Map<
      string,
      Promise<{ id: string; name: string } | undefined>
    >();
    const resolveRoom = (cityId: string, hotelId: string) => {
      const key = cityId + ':' + hotelId;
      let lookup = roomLookups.get(key);
      if (!lookup) {
        lookup = this.directory
          .hotelRatePackReference(cityId, hotelId, null)
          .then((hotel) => hotel.availableRoomTypes[0])
          .catch((error: unknown) => {
            if (
              error instanceof BadRequestException ||
              error instanceof NotFoundException
            )
              return undefined;
            throw error;
          });
        roomLookups.set(key, lookup);
      }
      return lookup;
    };
    const packs = await Promise.all(
      rows.map(async (row) => {
        const itinerary = storedItinerary(row.pairs);
        if (!itinerary) return null;
        const rates = await Promise.all(
          itinerary.rates.map(async (rate) => ({
            ...rate,
            hotels: await Promise.all(
              rate.hotels.map(async (hotel, index) => {
                if (hotel.roomTypeId && hotel.roomTypeName) return hotel;
                const room = await resolveRoom(
                  itinerary.destinations[index]!.cityId,
                  rate.hotelIds[index]!,
                );
                return room
                  ? { ...hotel, roomTypeId: room.id, roomTypeName: room.name }
                  : hotel;
              }),
            ),
          })),
        );
        return { ...summary(row), itinerary: { ...itinerary, rates } };
      }),
    );
    return packs.filter((pack) => pack !== null);
  }

  async archive(actor: AuthenticatedActor, id: string, raw: unknown) {
    const expectedVersion = (raw as { expectedVersion?: unknown } | null)
      ?.expectedVersion;
    if (
      typeof expectedVersion !== 'number' ||
      !Number.isSafeInteger(expectedVersion) ||
      expectedVersion < 1
    )
      throw new BadRequestException();

    return this.db.client.$transaction(async (tx) => {
      const row = await tx.reservationCombinedHotelRatePack.findFirst({
        where: { id, branchId: { in: actor.branchIds } },
        select: {
          branchId: true,
          archivedAt: true,
          version: true,
          checkIn: true,
        },
      });
      if (!row) throw new NotFoundException();
      this.authorize(actor, row.branchId, true);
      if (row.archivedAt && row.version === expectedVersion + 1) return { id };
      assertRateEditable(row.checkIn);
      const updated = await tx.reservationCombinedHotelRatePack.updateMany({
        where: {
          id,
          branchId: row.branchId,
          archivedAt: null,
          version: expectedVersion,
        },
        data: { archivedAt: new Date(), version: { increment: 1 } },
      });
      if (updated.count !== 1)
        throw new ConflictException(
          'نسخهٔ بسته تغییر کرده است. بسته را دوباره باز کنید.',
        );
      await tx.auditEvent.create({
        data: {
          actorUserId: actor.userId,
          action: 'reservations.combined_hotel_rate_pack.archive',
          entityType: 'ReservationCombinedHotelRatePack',
          entityId: id,
          outcome: 'SUCCESS',
          metadata: { branchId: row.branchId, version: expectedVersion + 1 },
        },
      });
      return { id };
    });
  }

  async save(actor: AuthenticatedActor, raw: unknown) {
    const modern = raw && typeof raw === 'object' && 'destinations' in raw;
    const itinerary = modern
      ? itineraryInput.validate(raw, { convert: false })
      : undefined;
    if (itinerary?.error)
      throw new BadRequestException(
        'مقصدها، تعداد شب و نرخ هر ترکیب را بررسی کنید.',
      );
    const input = itinerary?.value ?? validateCombinedHotelRatePack(raw);
    const route = itinerary?.value.destinations;
    const end = route ? combinedRateEndDate(input.checkIn, route) : '';
    if (
      itinerary &&
      (!route ||
        !end ||
        itinerary.value.rates.some(
          ({ hotelIds, roomTypeIdsByHotel }) =>
            hotelIds.length !== route.length ||
            Object.keys(roomTypeIdsByHotel ?? {}).some(
              (hotelId) => !hotelIds.includes(hotelId),
            ),
        ) ||
        new Set(itinerary.value.rates.map(({ hotelIds }) => hotelIds.join(':')))
          .size !== itinerary.value.rates.length)
    )
      throw new BadRequestException(
        'مقصدها، تعداد شب و نرخ هر ترکیب را بررسی کنید.',
      );
    const { id, branchId, expectedVersion, checkIn, currencyCode } = input;
    this.authorize(actor, branchId, true);
    const legacy = itinerary
      ? undefined
      : (input as CombinedHotelRatePackInputV1);
    const validUntil = itinerary?.value.validUntil;
    const flexibleNights =
      validUntil && route
        ? route.reduce((sum, item) => sum + item.nights, 0)
        : null;
    const checkOut = validUntil ?? (end || legacy!.checkOut);
    const additionalStays = (itinerary?.value.additionalStays ?? []).map(
      (stay) => ({
        ...stay,
        checkOut:
          stay.validUntil ?? combinedRateEndDate(stay.checkIn, route ?? []),
      }),
    );
    const stays = [{ id, checkIn, checkOut }, ...additionalStays];
    if (
      additionalStays.some(
        (stay) => Boolean(stay.validUntil) !== Boolean(validUntil),
      ) ||
      (flexibleNights &&
        stays.some(
          (stay) =>
            !validHotelRateWindow(stay.checkIn, stay.checkOut, flexibleNights),
        ))
    ) {
      throw new BadRequestException(
        'هر بازهٔ اعتبار باید تمام شب‌های اقامت را پوشش دهد.',
      );
    }
    if (
      additionalStays.length &&
      (expectedVersion !== 0 ||
        additionalStays.some((stay) => !stay.checkOut) ||
        new Set(stays.map((stay) => stay.checkIn + '/' + stay.checkOut))
          .size !== stays.length ||
        new Set(stays.map((stay) => stay.id)).size !== stays.length)
    )
      throw new BadRequestException(
        'بازه‌های اقامت باید معتبر و غیرتکراری باشند.',
      );
    const pack = this.db.client.reservationCombinedHotelRatePack;
    const firstCityId = route?.[0]?.cityId ?? legacy!.firstCityId;
    const secondCityId = route?.[1]?.cityId ?? legacy!.secondCityId;
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify(
          itinerary
            ? itinerary.value
            : [
                id,
                branchId,
                expectedVersion,
                firstCityId,
                secondCityId,
                legacy!.title,
                checkIn,
                checkOut,
                currencyCode,
                legacy!.pairs.map(({ firstHotelId, secondHotelId, total }) => [
                  firstHotelId,
                  secondHotelId,
                  total,
                ]),
              ],
        ),
      )
      .digest('hex');
    const scope = { id, branchId, archivedAt: null };
    const prior = await pack.findFirst({ where: scope });
    if (prior?.fingerprint === fingerprint) return this.detail(actor, id);
    if ((prior?.version ?? 0) !== expectedVersion)
      throw new ConflictException(
        'نسخهٔ بسته تغییر کرده است. بسته را دوباره باز کنید.',
      );
    if (prior) {
      assertRateEditable(prior.checkIn);
      assertRateEditable(checkIn);
    }
    const routeIds = route?.map(({ cityId }) => cityId) ?? [
      firstCityId,
      secondCityId,
    ];
    const rates =
      itinerary?.value.rates ??
      legacy!.pairs.map<CombinedRateItineraryInputV1['rates'][number]>(
        (pair) => ({
          hotelIds: [pair.firstHotelId, pair.secondHotelId],
          currencyCode,
          total: pair.total,
        }),
      );
    const lookupHotels = async (cityId: string, ids: string[]) =>
      new Map(
        await Promise.all(
          [...new Set(ids)].map(
            async (hotelId) =>
              [
                hotelId,
                await this.directory.hotelRatePackReference(
                  cityId,
                  hotelId,
                  null,
                ),
              ] as const,
          ),
        ),
      );
    const [cityRefs, hotelsByDestination] = await Promise.all([
      Promise.all(routeIds.map((id) => this.directory.cityReference(id))),
      Promise.all(
        routeIds.map((cityId, index) =>
          lookupHotels(
            cityId,
            rates.map((rate) => rate.hotelIds[index]!),
          ),
        ),
      ),
      Promise.all(
        [
          ...new Set([currencyCode, ...rates.map((rate) => rate.currencyCode)]),
        ].map((code) => this.directory.currencyReference(code)),
      ),
    ]);
    const stored = route
      ? ({
          destinations: route.map((stay, index) => ({
            ...stay,
            name: cityRefs[index]!.name,
          })),
          rates: rates.map(({ roomTypeIdsByHotel, ...rate }) => ({
            ...rate,
            hotels: rate.hotelIds.map((hotelId, index) => {
              const hotel = hotelsByDestination[index]!.get(hotelId)!;
              const selectedRoomId = roomTypeIdsByHotel?.[hotelId];
              const room = selectedRoomId
                ? hotel.availableRoomTypes.find(
                    ({ id }) => id === selectedRoomId,
                  )
                : hotel.availableRoomTypes[0];
              if (selectedRoomId && !room)
                throw new BadRequestException(
                  'نوع اتاق انتخاب‌شده باید فعال و به همین هتل متصل باشد.',
                );
              return {
                name: hotel.hotelName,
                ...(room
                  ? { roomTypeId: room.id, roomTypeName: room.name }
                  : {}),
              };
            }),
          })),
        } satisfies CombinedRateItineraryV1)
      : undefined;
    const data = {
      firstCityId,
      flexibleNights,
      secondCityId,
      currencyCode,
      title:
        stored?.destinations
          .map(({ name }) => name)
          .join(' / ')
          .slice(0, 150) ?? legacy!.title,
      checkIn: new Date(checkIn),
      checkOut: new Date(checkOut),
      pairs:
        stored ??
        legacy!.pairs.map((pair) => ({
          ...pair,
          firstHotelName: hotelsByDestination[0]!.get(pair.firstHotelId)!
            .hotelName,
          secondHotelName: hotelsByDestination[1]!.get(pair.secondHotelId)!
            .hotelName,
        })),
      fingerprint,
      version: expectedVersion + 1,
    };
    try {
      await this.db.client.$transaction(async (tx) => {
        if (expectedVersion === 0) {
          for (const stay of stays) {
            await tx.reservationCombinedHotelRatePack.create({
              data: {
                ...data,
                id: stay.id,
                branchId,
                checkIn: new Date(stay.checkIn),
                checkOut: new Date(stay.checkOut),
              },
            });
          }
        } else {
          const updated = await tx.reservationCombinedHotelRatePack.updateMany({
            where: { ...scope, version: expectedVersion },
            data,
          });
          if (updated.count !== 1)
            throw new ConflictException(
              'نسخهٔ بسته تغییر کرده است. بسته را دوباره باز کنید.',
            );
        }
        for (const stay of stays) {
          await tx.auditEvent.create({
            data: {
              actorUserId: actor.userId,
              action: expectedVersion
                ? 'reservations.combined_hotel_rate_pack.update'
                : 'reservations.combined_hotel_rate_pack.create',
              entityType: 'ReservationCombinedHotelRatePack',
              entityId: stay.id,
              outcome: 'SUCCESS',
              metadata: {
                branchId,
                version: data.version,
                pairs: rates.length,
              },
            },
          });
        }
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

  @Post(':id/archive')
  @Header('Cache-Control', 'private, no-store')
  archive(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ) {
    return this.packs.archive(req.actor, id, body);
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  save(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.packs.save(req.actor, body);
  }
}
