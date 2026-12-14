import type { SalesTicketDirection } from '@nora/contracts';
import { searchTickets } from '../api/ticket-search';
import {
  salesDirections,
  salesFlightSeats,
  salesFlightSelection,
  salesPassengerCompositionMatches,
  salesPassengerCounts,
  type SalesFormState,
} from './sales-form';

export const insufficientTicketCapacity =
  'ظرفیت باقی‌مانده بلیت برای تعداد بزرگسال و کودک کافی نیست.';

type FlightCapacityTarget = {
  direction: SalesTicketDirection;
  offerId: string;
  originId: string;
  destinationId: string;
  departureFrom: string;
  seats: number;
  snapshotCapacity: number;
};

export function salesFlightCapacityTargets(state: SalesFormState) {
  const hasAssignedParty = salesPassengerCompositionMatches(state);
  return salesDirections(state, 'FLIGHT').flatMap((direction) => {
    const selection = salesFlightSelection(state, direction);
    const offer =
      direction === 'OUTBOUND' ? state.outboundOffer : state.returnOffer;
    const seats =
      !state.tour && hasAssignedParty
        ? salesFlightSeats(state, direction)
        : salesPassengerCounts(state).seated;
    if (selection?.source !== 'CATALOG' || !offer || seats === 0) return [];
    return [
      {
        direction,
        offerId: offer.id,
        originId: selection.originId,
        destinationId: selection.destinationId,
        departureFrom: selection.departureAt,
        seats,
        snapshotCapacity: offer.remainingCapacity,
      },
    ];
  });
}

export function flightCapacityShortages(
  targets: readonly FlightCapacityTarget[],
  current: Readonly<Record<string, number>> = {},
) {
  return targets.flatMap((target) => {
    const remaining = current[target.offerId] ?? target.snapshotCapacity;
    return target.seats > remaining ? [{ ...target, remaining }] : [];
  });
}

export async function readSelectedFlightCapacity(
  targets: readonly FlightCapacityTarget[],
  signal: AbortSignal,
): Promise<Record<string, number>> {
  return Object.fromEntries(
    await Promise.all(
      targets.map(
        async ({ offerId, originId, destinationId, departureFrom }) => {
          const result = await searchTickets(
            { offerId, originId, destinationId, departureFrom },
            signal,
          );
          const offer = result.data.find((item) => item.id === offerId);
          return [offerId, offer?.remainingCapacity ?? 0];
        },
      ),
    ),
  );
}
