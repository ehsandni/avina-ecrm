import type { DatabaseService } from '../database/database.service';
import type { CommerceSite } from './commerce-sites';

/** Delivery metadata that downstream features can compare with the site's receipt. */
export function catalogDeliveryReceipt(
  db: DatabaseService['client'],
  site: CommerceSite,
) {
  return db.websiteCatalogDelivery.findUnique({
    where: { siteCode: site },
    select: {
      branchId: true,
      revision: true,
      deliveredRevision: true,
      deliveredAt: true,
    },
  });
}
