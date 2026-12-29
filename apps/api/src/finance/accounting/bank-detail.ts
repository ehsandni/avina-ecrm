import { ConflictException } from '@nestjs/common';
import {
  financeCodingProfileForValue,
  type AccountingDetailV1,
} from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { attributes } from './accounting.validation';

type BankIdentity = {
  id: string;
  treasuryBookId: string | null;
  accountingCode: string | null;
  currencyCode: string | null;
  isActive: boolean;
  title: string;
};

/** The caller owns the transaction and has validated the bank and ledger access. */
export async function syncBankDetail(
  tx: Prisma.TransactionClient,
  account: BankIdentity,
  previousActive?: boolean,
): Promise<AccountingDetailV1> {
  const {
    treasuryBookId: bookId,
    accountingCode: code,
    id: sourceAccountId,
  } = account;
  const profile = code && financeCodingProfileForValue(code);
  if (!bookId || !code || !profile || profile.prefix !== '5')
    throw new ConflictException('کد حساب بانکی دفتر معتبر نیست.');
  const type = await tx.accountingConfiguration.findFirst({
    where: {
      bookId,
      kind: 'detail-types',
      code: profile.typeCode,
      active: true,
    },
    select: { id: true, attributes: true },
  });
  if (!type)
    throw new ConflictException(
      'ابتدا نوع تفصیلی حساب‌های بانکی را در این دفتر فعال کنید.',
    );
  const linked = await tx.accountingDetail.findMany({
    where: { sourceAccountId },
    take: 2,
  });
  const current = linked[0];
  if (
    linked.length > 1 ||
    (current && (current.bookId !== bookId || current.typeId !== type.id))
  )
    throw new ConflictException('اتصال قبلی تفصیلی بانک را بررسی کنید.');
  // Never renumber historical details or replace their parent, notes or other settings.
  let saved;
  if (!current) {
    if (attributes(type.attributes).enforceParent === true)
      throw new ConflictException(
        'برای این نوع تفصیلی، انتخاب تفصیلی پدر لازم است.',
      );
    if (
      await tx.accountingDetail.findFirst({
        where: { bookId, code },
        select: { id: true },
      })
    )
      throw new ConflictException(
        'برای این حساب یا کد در این دفتر تفصیلی ثبت شده است.',
      );
    saved = await tx.accountingDetail.create({
      data: {
        bookId,
        typeId: type.id,
        sourceAccountId,
        code,
        title: account.title,
        currency: account.currencyCode,
        active: account.isActive,
        attributes: { titleEn: '', description: '', classificationNumber: '' },
      },
    });
  } else {
    saved = current;
    const active =
      previousActive === account.isActive ? current.active : account.isActive;
    if (current.title !== account.title || current.active !== active)
      saved = await tx.accountingDetail.update({
        where: { id: current.id, version: current.version },
        data: { title: account.title, active, version: { increment: 1 } },
      });
  }
  return { ...saved, attributes: attributes(saved.attributes) };
}
