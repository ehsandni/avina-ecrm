import { BadRequestException } from '@nestjs/common';
import {
  agencyPackageBase,
  validateTourPriceFields,
  type AgencyAmounts,
  type FloatingTourSaleRow,
} from '@nora/contracts';
import { Prisma } from '@nora/database';

/** Resolve the immutable publication used by this sale, never the editable draft. */
export async function publishedAgencyBase(
  tx: Prisma.TransactionClient,
  branchId: string,
  selection: {
    departureId: string;
    publicationIds: readonly string[];
    hotelId: string;
    roomTypeName?: string | undefined;
  },
) {
  const ids = [...new Set(selection.publicationIds)];
  const invalid = () =>
    new BadRequestException('نسخه قیمت و اطلاعات پکیج مطابقت ندارند.');
  const trip = await tx.tourDeparture.findFirst({
    where: { id: selection.departureId, branchId },
    select: { packageId: true, priceGroupId: true },
  });
  if (!trip || !ids.length) throw invalid();
  const departures = [
    selection.departureId,
    ...(trip.priceGroupId ? [trip.priceGroupId] : []),
  ];
  const rows = await tx.packagePricingTourPublishedVersion.findMany({
    where: {
      id: { in: ids },
      draft: { branchId, tourDepartureId: { in: departures } },
    },
    select: {
      id: true,
      priceFields: true,
      commissionMode: true,
      commissionCurrencyCode: true,
      commissionAmount: true,
    },
  });
  const bases: AgencyAmounts[] = rows.map((row) => {
    const field =
      Array.isArray(row.priceFields) && row.priceFields.length
        ? validateTourPriceFields(row.priceFields).find(
            (f) => f.kind === 'commission',
          )
        : undefined;
    return agencyPackageBase(
      field ?? {
        kind: 'commission',
        mode: row.commissionMode,
        amount: row.commissionAmount.toFixed(0),
        currencyCode: row.commissionCurrencyCode,
      },
    );
  });
  const missing = ids.filter((id) => !rows.some((r) => r.id === id));
  if (missing.length) {
    const imports = await tx.packagePricingCharterExcelVersion.findMany({
      where: {
        id: { in: missing },
        tourDepartureId: { in: departures },
        tour: { branchId },
      },
      select: { rows: true },
    });
    if (imports.length !== missing.length) throw invalid();
    for (const entry of imports) {
      const source = entry.rows as unknown as { rows?: FloatingTourSaleRow[] };
      const rates = (source?.rows ?? []).filter(
        (r) => r.stays[0]?.hotelId === selection.hotelId,
      );
      const selected =
        rates.find((r) => r.stays[0]?.room === selection.roomTypeName) ??
        (rates.length === 1 ? rates[0] : undefined);
      const amount =
        selected?.commission?.find((v) => v.currency === 'IRR')?.amount ?? '0';
      bases.push(
        agencyPackageBase({
          kind: 'commission',
          mode: 'fixed',
          currencyCode: 'IRR',
          amount: new Prisma.Decimal(amount).toFixed(0),
        }),
      );
    }
  }
  if (
    !bases.length ||
    bases.some((r) => JSON.stringify(r) !== JSON.stringify(bases[0]))
  )
    throw invalid();
  return { base: bases[0]!, tourId: trip.packageId };
}
