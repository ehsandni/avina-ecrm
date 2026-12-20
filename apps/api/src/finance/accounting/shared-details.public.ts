import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  financeCodingProfiles,
  type FinanceCodingProfile,
} from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { agencyCustomer } from '../../customers/agency-customer.public';
import {
  allocateFinanceAccountingCode,
  assertFinanceCodingTypeUnchanged,
} from './finance-coding-types';
import { attributes } from './accounting.validation';

type Tx = Prisma.TransactionClient;
const companies = ['NIYAYESH_SEIR_SAHAR', 'JAHAN_BASTAN', 'GHESATI_RO'];

// Only the three operational companies share these identities. The ledger FKs
// stay book-local and no journal, bank, account balance or journal metadata travels.
async function destinations(tx: Tx, profile: FinanceCodingProfile) {
  const books = await tx.accountingBook.findMany({
    where: {
      active: true,
      allowsPosting: true,
      legalEntity: { isActive: true, code: { in: companies } },
    },
    select: {
      id: true,
      branchId: true,
      code: true,
      configurations: {
        where: { kind: 'detail-types', code: profile.typeCode, active: true },
        select: { id: true, attributes: true },
      },
    },
    orderBy: { id: 'asc' },
  });
  return books.map((book) => {
    const type = book.configurations[0];
    if (!type || book.configurations.length !== 1)
      throw new ConflictException(
        'نوع تفصیلی ' + profile.title + ' در دفتر ' + book.code + ' فعال نیست.',
      );
    assertFinanceCodingTypeUnchanged(profile, attributes(type.attributes));
    return { bookId: book.id, branchId: book.branchId, typeId: type.id };
  });
}

export async function provisionAgency(
  tx: Tx,
  org: { id: string; legalName: string; agencyCode: string | null },
  actor: string,
) {
  const profile = financeCodingProfiles[1];
  const targets = await destinations(tx, profile);
  if (!targets.length) return null;
  if (org.legalName.length > 160)
    throw new ConflictException(
      'نام آژانس برای عنوان تفصیلی باید حداکثر ۱۶۰ نویسه باشد.',
    );
  const existing = await tx.accountingDetail.findMany({
    where: { agencyOrganizationId: org.id },
  });
  const firstId = randomUUID();
  const code =
    org.agencyCode ??
    (await allocateFinanceAccountingCode(tx, profile, actor, firstId, ''));
  let created = 0;
  for (const target of targets) {
    const current = existing.find((d) => d.bookId === target.bookId);
    if (current) {
      if (current.code !== code || current.typeId !== target.typeId)
        throw new ConflictException('تفصیلی آژانس با کد مشترک مطابقت ندارد.');
      if (current.title !== org.legalName)
        await tx.accountingDetail.update({
          where: { id: current.id, version: current.version },
          data: { title: org.legalName, version: { increment: 1 } },
        });
      continue;
    }
    const customerId = await agencyCustomer(tx, org, target.branchId, actor);
    if (
      await tx.accountingDetail.findFirst({
        where: { customerId, bookId: target.bookId, typeId: target.typeId },
      })
    )
      throw new ConflictException(
        'این شرکت از قبل تفصیلی دارد و نیازمند تطبیق است.',
      );
    await tx.accountingDetail.create({
      data: {
        id: created === 0 ? firstId : randomUUID(),
        bookId: target.bookId,
        typeId: target.typeId,
        agencyOrganizationId: org.id,
        customerId,
        code,
        title: org.legalName,
        attributes: {},
      },
    });
    created++;
  }
  return { code, created };
}

type SharedLine = {
  agencyOrganizationId: string | null;
  id: string;
  bookId: string;
  code: string;
  title: string;
  customerId: string | null;
  sourceConfigurationId: string | null;
  currency: string | null;
  active: boolean;
  parentId: string | null;
};
export async function shareDetail(
  tx: Tx,
  profile: FinanceCodingProfile,
  detail: SharedLine,
) {
  if (profile.prefix === '5') return;
  if (
    !(await tx.accountingBook.findFirst({
      where: {
        id: detail.bookId,
        legalEntity: { isActive: true, code: { in: companies } },
      },
      select: { id: true },
    }))
  )
    return;
  const targets = await destinations(tx, profile);
  if (!targets.some((t) => t.bookId === detail.bookId) || targets.length < 2)
    return;
  if (detail.parentId)
    throw new ConflictException(
      'برای تفصیلی مشترک، تفصیلی پدر محلی مجاز نیست.',
    );
  const source = detail.sourceConfigurationId
    ? await tx.accountingConfiguration.findUniqueOrThrow({
        where: { id: detail.sourceConfigurationId },
      })
    : null;
  for (const t of targets) {
    if (t.bookId === detail.bookId) continue;
    const existing = await tx.accountingDetail.findUnique({
      where: {
        bookId_typeId_code: {
          bookId: t.bookId,
          typeId: t.typeId,
          code: detail.code,
        },
      },
    });
    if (
      existing &&
      (existing.customerId !== detail.customerId ||
        existing.agencyOrganizationId !== detail.agencyOrganizationId)
    )
      throw new ConflictException('مالک کد تفصیلی مشترک یکسان نیست.');
    let sourceConfigurationId: string | null = null;
    if (source) {
      if (source.kind !== 'detail-owner-staff')
        throw new ConflictException('عنوان پرسنل معتبر نیست.');
      const owner = await tx.accountingConfiguration.findFirst({
        where: { bookId: t.bookId, kind: source.kind, code: source.code },
      });
      if (
        owner &&
        (owner.title !== source.title || owner.active !== source.active)
      )
        throw new ConflictException(
          'کد پرسنلی در دفتر مقصد نیازمند تطبیق است.',
        );
      sourceConfigurationId =
        owner?.id ??
        (
          await tx.accountingConfiguration.create({
            data: {
              bookId: t.bookId,
              kind: source.kind,
              code: source.code,
              title: source.title,
              active: source.active,
              attributes: attributes(
                source.attributes,
              ) as Prisma.InputJsonValue,
            },
          })
        ).id;
      if (existing && existing.sourceConfigurationId !== sourceConfigurationId)
        throw new ConflictException('تغییر مالک تفصیلی مشترک مجاز نیست.');
    }
    const data = {
      agencyOrganizationId: detail.agencyOrganizationId,
      title: detail.title,
      active: detail.active,
      currency: detail.currency,
      customerId: detail.customerId,
      sourceConfigurationId,
    };
    if (existing) {
      if (existing.currency !== detail.currency)
        throw new ConflictException('ارز تفصیلی مشترک قابل تغییر نیست.');
      await tx.accountingDetail.update({
        where: { id: existing.id, version: existing.version },
        data: { ...data, version: { increment: 1 } },
      });
    } else {
      await tx.accountingDetail.create({
        data: {
          ...data,
          bookId: t.bookId,
          typeId: t.typeId,
          code: detail.code,
          attributes: {},
        },
      });
    }
  }
}
