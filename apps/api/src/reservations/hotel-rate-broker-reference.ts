/** Persist at most one real FK while retaining the public brokerId contract. */
export function hotelRateBrokerFields(
  brokerId: string | null,
  source?: 'BROKER' | 'ORGANIZATION',
) {
  return source === 'BROKER'
    ? { brokerId: null, registeredBrokerId: brokerId }
    : { brokerId, registeredBrokerId: null };
}

export function hotelRateBrokerId(row: {
  brokerId: string | null;
  registeredBrokerId?: string | null;
}): string | null {
  const id = row.registeredBrokerId ?? row.brokerId;
  return id ?? null;
}
