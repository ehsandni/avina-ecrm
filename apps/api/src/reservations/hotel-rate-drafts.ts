import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import { Prisma } from '@nora/database';
import Joi from 'joi';
import type { DatabaseService } from '../database/database.service';

const id = Joi.string().guid().required();
const date = Joi.string()
  .pattern(/^\d{4}-\d{2}-\d{2}$/)
  .required();
const scope = {
  branchId: id,
  cityId: id,
  checkIn: date,
  checkOut: date,
  nights: Joi.number().integer().min(1).max(365).required(),
  mode: Joi.string().valid('manual', 'total', 'flexible').required(),
};
const listSchema = Joi.object(scope).required();
const saveSchema = Joi.object({
  ...scope,
  hotelId: id,
  expectedVersion: Joi.number().integer().min(0).required(),
  content: Joi.object({
    currency: Joi.string().valid('EUR', 'USD', 'IRR').required(),
    broker: Joi.object({ id, name: Joi.string().max(512).required() })
      .allow(null)
      .required(),
    base: Joi.string().max(64).required(),
    factors: Joi.object()
      .pattern(/^.{1,60}$/, Joi.string().max(40).allow(''))
      .required(),
    roomRates: Joi.array()
      .max(250)
      .items(
        Joi.object({
          roomTypeId: id,
          roomTypeName: Joi.string().max(512).required(),
          occupancyRates: Joi.array()
            .items(
              Joi.object({ amount: Joi.string().max(64).required() }).unknown(),
            )
            .max(250),
        }).unknown(),
      )
      .unique('roomTypeId')
      .required(),
  }).required(),
}).required();

type Scope = {
  branchId: string;
  cityId: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  mode: string;
};
type DraftInput = Scope & {
  hotelId: string;
  expectedVersion: number;
  content: Prisma.InputJsonObject & {
    roomRates: { occupancyRates?: unknown[] }[];
  };
};

export class HotelRateDrafts {
  constructor(private readonly db: DatabaseService) {}
  async handle(actor: AuthenticatedActor, raw: unknown, save: boolean) {
    const { value, error } = (save ? saveSchema : listSchema).validate(raw, {
      convert: !save,
    });
    if (error) throw new BadRequestException('مشخصات پیش‌نویس هتل معتبر نیست.');
    const { branchId, cityId, checkIn, checkOut, nights, mode } =
      value as Scope;
    if (!actor.branchIds.includes(branchId)) throw new ForbiddenException();
    const days = (Date.parse(checkOut) - Date.parse(checkIn)) / 86400000;
    if (
      ![checkIn, checkOut].every(
        (value) =>
          Number.isFinite(Date.parse(value)) &&
          new Date(value).toISOString().slice(0, 10) === value,
      ) ||
      !(days >= nights) ||
      (mode !== 'flexible' && days !== nights)
    )
      throw new BadRequestException('بازه و تعداد شب معتبر نیست.');
    const where = {
      userId: actor.userId,
      branchId,
      cityId,
      checkIn,
      checkOut,
      nights,
      mode,
    };
    const drafts = this.db.client.reservationHotelRateDraft;
    const select = { hotelId: true, version: true, content: true };
    if (!save) return { data: await drafts.findMany({ where, select }) };
    const { hotelId, content, expectedVersion } = value as DraftInput;
    if (
      !content.roomRates.some((room) => room.occupancyRates?.length) ||
      JSON.stringify(content).length > 300000
    )
      throw new BadRequestException('قیمت اتاق را کامل وارد کنید.');
    const hotel = await this.db.client.masterHotel.findFirst({
      where: { id: hotelId, cityId },
      select: { id: true },
    });
    if (!hotel) throw new BadRequestException('هتل در شهر انتخابی پیدا نشد.');
    const conflict = () =>
      new ConflictException(
        'پیش‌نویس این هتل تغییر کرده است. بازه را دوباره بارگذاری کنید.',
      );
    if (expectedVersion) {
      const updated = await drafts.updateMany({
        where: { ...where, hotelId, version: expectedVersion },
        data: { content, version: { increment: 1 } },
      });
      if (!updated.count) throw conflict();
      return { data: { hotelId, version: expectedVersion + 1 } };
    }
    try {
      return {
        data: await drafts.create({
          data: { ...where, hotelId, content },
          select: { hotelId: true, version: true },
        }),
      };
    } catch (reason) {
      if (
        reason instanceof Prisma.PrismaClientKnownRequestError &&
        reason.code === 'P2002'
      )
        throw conflict();
      throw reason;
    }
  }
}
