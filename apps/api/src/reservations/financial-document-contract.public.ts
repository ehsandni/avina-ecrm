import type { Prisma } from '@nora/database';
export async function reservationDocumentContract(
  tx: Prisma.TransactionClient,
  type: string,
  id: string,
) {
  if (['ReservationIntake', 'reservation_intake'].includes(type))
    return (
      await tx.reservationIntake.findUnique({
        where: { id },
        select: { contractId: true },
      })
    )?.contractId;
  if (type === 'ReservationTicketDocument')
    return (
      await tx.reservationTicketDocument.findUnique({
        where: { id },
        select: { intake: { select: { contractId: true } } },
      })
    )?.intake.contractId;
  if (type === 'ReservationInsurancePolicy')
    return (
      (
        await tx.reservationInsurancePolicy.findUnique({
          where: { id },
          select: { contractId: true },
        })
      )?.contractId ?? undefined
    );
  return undefined;
}
