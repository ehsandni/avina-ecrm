import { ConflictException } from '@nestjs/common';
import type { MasterDataResource } from '@nora/contracts';
import type { Prisma } from '@nora/database';

export { isForeignKeyDependencyError as isMasterDataDependencyError } from '../database/foreign-key-error';

export function assertMasterDataDeletionAllowed(
  resource: MasterDataResource,
  row: Record<string, unknown>,
) {
  if (resource === 'exchange-rates' && row.status !== 'DRAFT')
    throw new ConflictException({
      code: 'CURRENCY_RATE_IMMUTABLE',
      message:
        'نرخ تأییدشده، ردشده یا منقضی بخشی از تاریخچه است و حذف نمی‌شود.',
    });
}

// Only aggregate-owned association rows may be removed. Referenced entities and
// references owned by consumers are protected by the existing restrictive FKs.
export async function removeOwnedMasterDataLinks(
  tx: Prisma.TransactionClient,
  resource: MasterDataResource,
  id: string,
) {
  switch (resource) {
    case 'organizations':
      // These records are owned by the organization. Consumer references to
      // contacts or to the organization still have restrictive FKs and cause
      // the enclosing transaction to roll back without losing history.
      await tx.masterOrganizationContact.deleteMany({
        where: { organizationId: id },
      });
      await tx.masterOrganizationAddress.deleteMany({
        where: { organizationId: id },
      });
      await tx.masterOrganizationRole.deleteMany({
        where: { organizationId: id },
      });
      break;
    case 'suppliers':
      await tx.masterSupplierService.deleteMany({ where: { supplierId: id } });
      break;
    case 'brokers':
      await tx.masterBrokerCity.deleteMany({ where: { brokerId: id } });
      await tx.masterBrokerService.deleteMany({ where: { brokerId: id } });
      break;
    case 'hotels':
      await tx.masterHotelFacility.deleteMany({ where: { hotelId: id } });
      await tx.masterHotelMealService.deleteMany({ where: { hotelId: id } });
      await tx.masterHotelRoomType.deleteMany({ where: { hotelId: id } });
      break;
    case 'composite-hotels':
      await tx.masterCompositeHotelMember.deleteMany({
        where: { compositeHotelId: id },
      });
      break;
    case 'insurance-plans':
      await tx.masterInsurancePlanCoverage.deleteMany({
        where: { planId: id },
      });
      break;
    case 'bus-types':
      await tx.masterBusTypeFacility.deleteMany({ where: { busTypeId: id } });
      break;
    case 'train-types':
      await tx.masterTrainTypeFacility.deleteMany({
        where: { trainTypeId: id },
      });
      break;
  }
}
