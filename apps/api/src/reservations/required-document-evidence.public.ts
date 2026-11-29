import {
  reservationHotelStays,
  type SalesReservationRequestV1,
  type TravelWorkflowStateV1,
} from '@nora/contracts';
import { stayVoucherStatus } from './voucher-coverage.public';

type Evidence = 'issued' | 'missing' | 'unknown';

/** Records visible on the current intake. Never issues, downloads or marks a document as delivered. */
export function requiredDocumentEvidence(
  snapshot: SalesReservationRequestV1,
  workflow: TravelWorkflowStateV1,
  tickets: readonly { customerId: string }[],
) {
  const states: Evidence[] = [];
  const passengerIds = new Set(snapshot.passengerIds);
  const flightKeys = snapshot.serviceSelections
    .filter((s) => s.kind === 'FLIGHT')
    .map((s) => s.clientKey);
  const ticketHolders = new Set(tickets.map((d) => d.customerId));
  const assignments = (snapshot.passengerAssignments ?? []).filter((p) =>
    passengerIds.has(p.customerId),
  );
  for (const key of flightKeys) {
    const assigned = assignments.filter((p) =>
      p.serviceClientKeys.includes(key),
    );
    if (!assigned.length) states.push('unknown');
    for (const passenger of assigned)
      states.push(
        ticketHolders.has(passenger.customerId) ? 'issued' : 'missing',
      );
  }

  const stays = reservationHotelStays(snapshot);
  if (
    snapshot.serviceSelections.some((s) => s.kind === 'HOTEL') &&
    !stays.length
  )
    states.push('unknown');
  for (const { key, hotel } of stays) {
    states.push(
      stayVoucherStatus(
        {
          key,
          hotelId: hotel.hotelId,
          checkInDate: hotel.checkInDate,
          checkOutDate: hotel.checkOutDate,
        },
        {
          hasRevision: true,
          issued: String(workflow.voucherIssued),
          coverage: workflow.issuedHotelStays,
        },
      ),
    );
  }

  // Service-specific evidence is required to declare completeness. A workflow
  // flag, an attachment, and a supplier confirmation cannot prove all documents.
  const unverifiedKinds = [
    ...new Set(
      snapshot.serviceSelections
        .map((s) => s.kind)
        .filter((k) => k !== 'FLIGHT' && k !== 'HOTEL'),
    ),
  ];
  if (unverifiedKinds.length || !states.length) states.push('unknown');
  const state: Evidence = states.includes('missing')
    ? 'missing'
    : states.includes('unknown')
      ? 'unknown'
      : 'issued';
  return { state, unverifiedKinds };
}
