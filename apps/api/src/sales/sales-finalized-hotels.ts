type Hotel = { hotelId: string; hotelNameSnapshot: string };
type Selection = Hotel & { additionalStays?: readonly Hotel[] };

// The Sales dashboard counts each contract and hotel pair once.
export function finalizedHotels(status: string, selection?: Selection | null) {
  if (
    !selection ||
    !['CONFIRMED', 'SENT_TO_RESERVATIONS', 'IN_PROGRESS', 'COMPLETED'].includes(
      status,
    )
  )
    return [];
  const hotels = new Map<string, Hotel>();
  for (const stay of [selection, ...(selection.additionalStays ?? [])]) {
    if (!hotels.has(stay.hotelId))
      hotels.set(stay.hotelId, {
        hotelId: stay.hotelId,
        hotelNameSnapshot: stay.hotelNameSnapshot,
      });
  }
  return [...hotels.values()];
}
