import { BadRequestException } from '@nestjs/common';
import {
  LEGAL_ENTITY_CODES,
  type LegalEntitySelection,
  type LegalEntityCode,
} from '@nora/contracts';
import type { Prisma } from '@nora/database';

export function ledgerCompanyCode(
  code: LegalEntityCode,
): Exclude<LegalEntityCode, 'JAHAN_ACADEMIA'>;
export function ledgerCompanyCode(
  code: LegalEntitySelection,
): LegalEntitySelection;
export function ledgerCompanyCode(code: LegalEntitySelection) {
  return code === 'JAHAN_ACADEMIA' ? 'JAHAN_BASTAN' : code;
}

/** Sales already resolved the permitted issuer. Use its stable code at issuance. */
export async function contractIssuerCode(
  tx: Prisma.TransactionClient,
  issuerId: string,
) {
  const issuer = await tx.legalEntity.findFirst({
    where: { id: issuerId, isActive: true },
    select: { code: true },
  });
  if (!issuer) throw new BadRequestException('ابتدا شرکت فعال را انتخاب کنید.');
  const code = LEGAL_ENTITY_CODES.find((item) => item === issuer.code);
  if (!code) throw new BadRequestException('کد شرکت صادرکننده معتبر نیست.');
  return code;
}
