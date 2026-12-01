import { ForbiddenException } from '@nestjs/common';
import { reservationStayKey, type AuthenticatedActor } from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { boundedSource } from '../common/report-source';
import { floatingSalesServiceWhere } from './sales-supply-filter';

export function documentSalesScope(actor: AuthenticatedActor) {
  if (
    actor.permissions.includes('sales.contracts.read.all') ||
    actor.permissions.includes('sales.contracts.read.branch')
  )
    return 'branch';
  if (actor.permissions.includes('sales.contracts.read.own')) return 'own';
  throw new ForbiddenException();
}

/** Intersect Sales visibility with the Reservations branch scope even for all-read Sales. */
export async function readIssuedDocumentContracts(
  tx: Pick<Prisma.TransactionClient, 'salesContract'>,
  actor: AuthenticatedActor,
  companyId: string | null,
  vouchers: boolean,
) {
  const scope = documentSalesScope(actor);
  const stayFields = {
    hotelId: true,
    hotelNameSnapshot: true,
    checkInDate: true,
    checkOutDate: true,
  } as const;
  const query = {
    where: {
      branchId: { in: actor.branchIds },
      hiddenAt: null,
      reservationHiddenAt: null,
      ...(scope === 'own' ? { ownerUserId: actor.userId } : {}),
      ...(companyId ? { legalEntityId: companyId } : {}),
      ...(vouchers ? { status: { not: 'CANCELLED' as const } } : {}),
    },
    orderBy: { id: 'asc' as const },
    take: 10001,
  };
  const identity = {
    id: true,
    branchId: true,
    contractNumber: true,
    legalEntity: { select: { id: true, persianName: true } },
  } as const;
  const items = vouchers
    ? boundedSource(
        await tx.salesContract.findMany({
          ...query,
          select: {
            ...identity,
            _count: {
              select: { services: { where: floatingSalesServiceWhere } },
            },
            services: {
              where: { kind: 'HOTEL' as const },
              select: { id: true },
              take: 1,
            },
            hotelSelection: {
              select: {
                ...stayFields,
                service: { select: { clientKey: true } },
                additionalStays: {
                  orderBy: { ordinal: 'asc' as const },
                  select: stayFields,
                },
              },
            },
          },
        }),
      )
    : boundedSource(
        await tx.salesContract.findMany({ ...query, select: identity }),
      ).map((row) => ({
        ...row,
        _count: null,
        services: null,
        hotelSelection: null,
      }));
  return items.map(
    ({
      id,
      branchId,
      contractNumber,
      legalEntity,
      hotelSelection: primary,
      services,
      _count,
    }) => ({
      id,
      branchId,
      contractNumber,
      company: legalEntity
        ? { id: legalEntity.id, name: legalEntity.persianName }
        : null,
      floating: Boolean(_count?.services),
      hotelService: Boolean(services?.length),
      stays: primary
        ? [primary, ...primary.additionalStays].map((stay, index) => ({
            key: reservationStayKey(
              primary.service.clientKey,
              index + 1,
              stay.hotelId,
            ),
            hotelId: stay.hotelId,
            hotelName: stay.hotelNameSnapshot,
            checkInDate: stay.checkInDate.toISOString().slice(0, 10),
            checkOutDate: stay.checkOutDate.toISOString().slice(0, 10),
          }))
        : [],
    }),
  );
}
