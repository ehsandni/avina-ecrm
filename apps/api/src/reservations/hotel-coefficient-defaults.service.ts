import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import {
  calculateManualHotelPrices,
  hotelChildBed,
  type AuthenticatedActor,
  type HotelCoefficientCombinationV1,
  type HotelCoefficientDefaultV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import Joi from 'joi';
import { DatabaseService } from '../database/database.service';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';

const uuid = Joi.string().guid({ version: 'uuidv4' }).required();
const scope = { branchId: uuid, hotelId: uuid };
const combination = Joi.object({
  label: Joi.string().max(160).allow('').required(),
  adults: Joi.number().integer().min(0).max(20).required(),
  childAges: Joi.array()
    .max(10)
    .items(
      Joi.object({
        min: Joi.number().integer().min(0).max(14).required(),
        maxExclusive: Joi.number()
          .integer()
          .greater(Joi.ref('min'))
          .max(15)
          .required(),
      }),
    )
    .required(),
  coefficient: Joi.string()
    .pattern(/^\d{1,3}(?:\.\d{1,3})?$/)
    .allow('')
    .required(),
  amountBasis: Joi.string().valid('PERSON_NIGHT'),
  perPersonDouble: Joi.valid(true),
});

export function validateCoefficientCombinations(
  raw: unknown,
): HotelCoefficientCombinationV1[] {
  const result = Joi.array()
    .min(1)
    .max(100)
    .items(combination)
    .required()
    .validate(raw, { convert: false });
  if (result.error)
    throw new BadRequestException(
      'ترکیب‌ها و ضرایب هتل را کامل و معتبر وارد کنید.',
    );
  const rows = result.value as HotelCoefficientCombinationV1[];
  const keys = rows.map((row) =>
    JSON.stringify([
      row.adults,
      row.adults === 0 ? (hotelChildBed(row.label) ?? 'WITH_BED') : null,
      [...row.childAges].sort(
        (a, b) => a.min - b.min || a.maxExclusive - b.maxExclusive,
      ),
    ]),
  );
  if (
    new Set(keys).size !== rows.length ||
    rows.some(
      (row) =>
        (row.adults === 0 && row.childAges.length !== 1) ||
        (row.perPersonDouble &&
          (row.adults !== 2 ||
            row.childAges.length !== 0 ||
            row.coefficient !== '1')) ||
        (row.coefficient !== '' &&
          !calculateManualHotelPrices(
            '1',
            row.coefficient,
            'EUR',
            { kind: 'AMOUNT', value: '0' },
            row.perPersonDouble,
          )),
    )
  )
    throw new BadRequestException(
      'ترکیب‌ها و ضرایب هتل را کامل و معتبر وارد کنید.',
    );
  return rows;
}

@Injectable()
export class HotelCoefficientDefaultsService {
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
      !actor.permissions.includes(
        write ? 'reservations.hotel_purchase.write' : 'reservations.read',
      )
    )
      throw new ForbiddenException();
  }

  async list(
    actor: AuthenticatedActor,
    raw: unknown,
  ): Promise<{ data: HotelCoefficientDefaultV1[] }> {
    const result = Joi.object(scope)
      .required()
      .validate(raw, { convert: false });
    if (result.error) throw new BadRequestException();
    const input = result.value as { branchId: string; hotelId: string };
    this.authorize(actor, input.branchId);
    const rows =
      await this.db.client.reservationHotelCoefficientDefault.findMany({
        where: input,
      });
    return {
      data: rows.map((row) => ({
        roomTypeId: row.roomTypeId,
        version: row.version,
        combinations: row.combinations as HotelCoefficientCombinationV1[],
      })),
    };
  }

  async save(
    actor: AuthenticatedActor,
    raw: unknown,
  ): Promise<HotelCoefficientDefaultV1> {
    const result = Joi.object({
      ...scope,
      roomTypeId: uuid,
      expectedVersion: Joi.number().integer().min(0).required(),
      combinations: Joi.array().required(),
    })
      .required()
      .validate(raw, { convert: false });
    if (result.error) throw new BadRequestException();
    const input = result.value as {
      branchId: string;
      hotelId: string;
      roomTypeId: string;
      expectedVersion: number;
      combinations: unknown;
    };
    this.authorize(actor, input.branchId, true);
    const combinations = validateCoefficientCombinations(input.combinations);
    // Master Data remains the owner of active hotel/room membership.
    await this.directory.hotelCoefficientReference(
      input.hotelId,
      input.roomTypeId,
    );
    return this.persist(actor, input, combinations);
  }

  private async persist(
    actor: AuthenticatedActor,
    input: {
      branchId: string;
      hotelId: string;
      roomTypeId: string;
      expectedVersion: number;
    },
    combinations: HotelCoefficientCombinationV1[],
  ) {
    const identity = {
      branchId: input.branchId,
      hotelId: input.hotelId,
      roomTypeId: input.roomTypeId,
    };
    try {
      await this.db.client.$transaction(async (tx) => {
        if (input.expectedVersion === 0) {
          await tx.reservationHotelCoefficientDefault.create({
            data: {
              ...identity,
              combinations: combinations as Prisma.InputJsonValue,
              updatedByUserId: actor.userId,
            },
          });
        } else {
          const updated =
            await tx.reservationHotelCoefficientDefault.updateMany({
              where: { ...identity, version: input.expectedVersion },
              data: {
                combinations: combinations as Prisma.InputJsonValue,
                updatedByUserId: actor.userId,
                version: { increment: 1 },
              },
            });
          if (updated.count !== 1)
            throw new ConflictException(
              'ضرایب پیش‌فرض تغییر کرده‌اند؛ صفحه را دوباره باز کنید.',
            );
        }
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException(
          'ضرایب پیش‌فرض تغییر کرده‌اند؛ صفحه را دوباره باز کنید.',
        );
      throw error;
    }
    return {
      roomTypeId: input.roomTypeId,
      version: input.expectedVersion + 1,
      combinations,
    };
  }
}
