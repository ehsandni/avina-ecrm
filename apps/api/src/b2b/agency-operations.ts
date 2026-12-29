import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import { Prisma } from '@nora/database';
import * as Joi from 'joi';

export type AgencyTx = Prisma.TransactionClient;
export const uuid = Joi.string().guid();
export const rials = Joi.string().pattern(/^(?:0|[1-9]\d{0,19})$/);
export const mobile = Joi.string().pattern(/^09\d{9}$/);
export const asMobile = (s: string) =>
  s
    .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
    .replace(/[\s()-]/g, '')
    .replace(/^(?:\+98|0098|98)(?=9\d{9}$)/, '0');
export const agencyVersion = Joi.number().integer().min(0).max(2147483646);
export const shortName = Joi.string()
  .trim()
  .min(2)
  .max(120)
  .pattern(/^[^<>\p{Cc}]+$/u);
export function validateAgency<T>(
  input: T,
  shape: Record<string, Joi.Schema>,
  message = 'اطلاعات ارسالی معتبر نیست.',
) {
  if (
    Joi.object(shape)
      .required()
      .validate(input, { convert: false, allowUnknown: false }).error
  )
    throw new BadRequestException(message);
  return input;
}
export function agencyStaffScope(
  actor: AuthenticatedActor,
  branchId: string,
  write = false,
) {
  if (
    !actor.branchIds.includes(branchId) ||
    !actor.permissions.includes(write ? 'b2b.agency.manage' : 'b2b.agency.read')
  )
    throw new ForbiddenException('دسترسی به این بخش یا شعبه مجاز نیست.');
}
export function assertAgencyVersion(valid: boolean) {
  if (!valid)
    throw new ConflictException(
      'اطلاعات هم‌زمان تغییر کرده است. صفحه را تازه‌سازی کنید.',
    );
}
export function agencyConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  )
    throw new ConflictException(
      'این اطلاعات قبلاً ثبت شده است. فهرست را تازه‌سازی کنید.',
    );
  throw error;
}
export const asAgencyJson = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

export async function auditAgency(
  tx: AgencyTx,
  actor: AuthenticatedActor,
  branchId: string,
  action: string,
  entityId: string,
  after: unknown,
  before?: unknown,
) {
  await tx.b2bAuditEvent.create({
    data: {
      branchId,
      actorUserId: actor.userId,
      entityType: 'AGENCY_SALES',
      entityId,
      action,
      afterSnapshot: asAgencyJson(after),
      ...(before ? { beforeSnapshot: asAgencyJson(before) } : {}),
    },
  });
}
