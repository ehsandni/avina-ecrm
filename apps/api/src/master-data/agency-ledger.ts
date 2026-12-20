import { ConflictException } from '@nestjs/common';
import { AuditOutcome, type Prisma } from '@nora/database';
import { provisionAgency } from '../finance/accounting/shared-details.public';

type Tx = Prisma.TransactionClient;
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .replaceAll('ي', 'ی')
    .replaceAll('ك', 'ک')
    .replace(/[\s\u200c\u200fـ]+/g, '');
const excluded = new Set(
  [
    'آژانس آزمایشی',
    'نیایش سیر سحر',
    'آژانس نیایش',
    'نیایش',
    'نیایش سیر',
    'شرکت نیایش سیر سحر',
  ].map(normalize),
);

export function isExcludedAgency(row: {
  legalName: string;
  displayName: string;
}) {
  return [row.legalName, row.displayName].some((name) =>
    excluded.has(normalize(name)),
  );
}

export async function syncAgency(
  tx: Tx,
  id: string,
  actor: string,
  branch: string,
) {
  await tx.$queryRaw`SELECT id FROM master_organizations WHERE id=${id}::uuid FOR UPDATE`;
  const org = await tx.masterOrganization.findFirst({
    where: { id, isActive: true, roles: { some: { roleCode: 'AGENCY' } } },
    select: { id: true, legalName: true, displayName: true, agencyCode: true },
  });
  if (!org) return null;
  if (isExcludedAgency(org)) {
    if (org.agencyCode)
      throw new ConflictException(
        'تبدیل آژانس دارای تفصیلی به سازمان مستثنا مجاز نیست.',
      );
    return null;
  }
  const result = await provisionAgency(tx, org, actor);
  if (!result) return null;
  if (!org.agencyCode)
    await tx.masterOrganization.update({
      where: { id },
      data: { agencyCode: result.code },
    });
  if (result.created)
    await tx.masterDataAuditEvent.create({
      data: {
        actorUserId: actor,
        actorBranchId: branch,
        action: 'master_data.link_agency_detail',
        resource: 'organizations',
        entityId: id,
        outcome: AuditOutcome.SUCCESS,
        afterSnapshot: result,
      },
    });
  return result;
}

/** One transaction for a controlled backfill. The stable order does not use any legacy number. */
export async function reconcileAgencies(
  tx: Tx,
  actor: string,
  branch: string,
  apply: boolean,
) {
  const rows = await tx.masterOrganization.findMany({
    where: { isActive: true, roles: { some: { roleCode: 'AGENCY' } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, displayName: true, legalName: true, agencyCode: true },
  });
  const eligible = rows.filter((row) => !isExcludedAgency(row));
  let created = 0,
    issued = 0;
  if (apply)
    for (const row of eligible) {
      const result = await syncAgency(tx, row.id, actor, branch);
      if (!result)
        throw new ConflictException('دفتر فعال یا آژانس مورد انتظار پیدا نشد.');
      created += result.created;
      if (!row.agencyCode) issued++;
    }
  return {
    eligible: eligible.length,
    excluded: rows.length - eligible.length,
    unlinked: eligible.filter((o) => !o.agencyCode).length,
    created,
    issued,
  };
}
