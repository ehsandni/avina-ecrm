import { BadRequestException } from '@nestjs/common';
import type { CustomerMutationRequest } from '@nora/contracts';
import * as Joi from 'joi';
import type { DatedTourBooking } from '../site-commerce/dated-tour-booking';
import { uuid, validateAgency } from './agency-operations';

export interface AgencyPassenger {
  firstName: string;
  lastName: string;
  birthDate: string;
  nationalId?: string;
  passportNumber?: string;
  passportFirstName?: string;
  passportLastName?: string;
  passportExpiryDate?: string;
  gender: 'M' | 'F';
  nationalityCode: string;
}
export interface AgencySelection {
  productIds: string[];
  birthDates: string[];
  rooms?: DatedTourBooking['rooms'];
}
export interface AgencyPurchase {
  selection: AgencySelection;
  people: AgencyPassenger[];
  address: string;
  postalCode: string;
  payment: 'WALLET' | 'DIRECT';
  quoteId: string;
  key: string;
}
const day = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);
const selection = {
  productIds: Joi.array()
    .items(uuid.required())
    .unique()
    .min(1)
    .max(2)
    .required(),
  birthDates: Joi.array().items(day.required()).min(1).max(30).required(),
  rooms: Joi.array()
    .items(
      Joi.object({
        publicationId: uuid.required(),
        roomCode: Joi.string().max(2000).required(),
        passengerIndexes: Joi.array()
          .items(Joi.number().integer().min(0).max(29))
          .unique()
          .min(1)
          .max(30)
          .required(),
      }),
    )
    .min(1)
    .max(20),
};
const latin = Joi.string()
  .trim()
  .pattern(/^[A-Za-z][A-Za-z '-]{0,89}$/);
const name = Joi.string()
  .trim()
  .min(1)
  .max(90)
  .pattern(/^[^<>]+$/);
const validDay = (v: string) =>
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
export function validateAgencySelection(s: AgencySelection) {
  validateAgency(s, selection, 'تاریخ تولد و ترکیب اتاق‌ها را بررسی کنید.');
  if (
    s.birthDates.some(
      (d) => !validDay(d) || d > new Date().toISOString().slice(0, 10),
    )
  )
    throw new BadRequestException('تاریخ تولد معتبر نیست.');
}
export function validateAgencyPurchase(input: AgencyPurchase) {
  validateAgency(
    input,
    {
      selection: Joi.object(selection).required(),
      people: Joi.array()
        .min(1)
        .max(30)
        .required()
        .items(
          Joi.object({
            firstName: name.required(),
            lastName: name.required(),
            birthDate: day.required(),
            gender: Joi.string().valid('M', 'F').required(),
            nationalityCode: Joi.string()
              .pattern(/^[A-Z]{3}$/)
              .required(),
            nationalId: Joi.string().pattern(/^\d{10}$/),
            passportNumber: Joi.string().pattern(/^[A-Z0-9-]{4,24}$/),
            passportFirstName: latin,
            passportLastName: latin,
            passportExpiryDate: day,
          })
            .or('nationalId', 'passportNumber')
            .and(
              'passportNumber',
              'passportFirstName',
              'passportLastName',
              'passportExpiryDate',
            ),
        ),
      address: Joi.string().trim().min(3).max(450).required(),
      postalCode: Joi.string()
        .pattern(/^\d{10}$/)
        .allow('')
        .required(),
      key: uuid.required(),
      payment: Joi.string().valid('WALLET', 'DIRECT').required(),
      quoteId: Joi.string().hex().length(64).required(),
    },
    'مشخصات مسافران، آدرس و اطلاعات خرید را کامل کنید.',
  );
  validateAgencySelection(input.selection);
  if (
    input.people.length !== input.selection.birthDates.length ||
    input.people.some(
      (p, i) =>
        p.birthDate !== input.selection.birthDates[i] ||
        (p.passportExpiryDate && !validDay(p.passportExpiryDate)),
    )
  )
    throw new BadRequestException('تاریخ‌های مسافران و استعلام تطابق ندارند.');
  for (const field of ['nationalId', 'passportNumber'] as const) {
    const ids = input.people.map((p) => p[field]).filter(Boolean);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('مدرک تکراری بین مسافران ثبت شده است.');
  }
}
export function agencyPassenger(p: AgencyPassenger): CustomerMutationRequest {
  return {
    ...p,
    kind: 'person',
    roles: ['passenger'],
    displayName: p.firstName + ' ' + p.lastName,
  };
}
