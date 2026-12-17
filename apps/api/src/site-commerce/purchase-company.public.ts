import type { Prisma } from '@nora/database';
import { siteContractIssuer } from './site-commerce.policy';
import { ledgerCompanyCode } from '../legal-entities/contract-issuer.public';

export async function publishedTicketCompanies(
  tx: Prisma.TransactionClient,
  offers: string[],
) {
  const companies = new Map<string, Set<string>>();
  if (!offers.length) return companies;
  const publications = await tx.websitePublication.findMany({
    where: { resourceId: { in: offers }, kind: 'ticket', enabled: true },
    select: { siteCode: true, resourceId: true, branchId: true },
  });
  for (const item of publications) {
    const key = item.branchId + ':' + item.resourceId;
    const set = companies.get(key) ?? new Set<string>();
    set.add(ledgerCompanyCode(siteContractIssuer(item.siteCode)));
    companies.set(key, set);
  }
  return companies;
}
