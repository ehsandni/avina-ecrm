import { expect, it, vi } from 'vitest';
import type {
  AuthenticatedActor,
  HotelOccupancyRateV1,
  HotelRoomRateV1,
} from '@nora/contracts';
import { StandaloneHotelSalesService } from './standalone-hotel-sales.service';

const actor = { userId: 'user', branchIds: ['branch'] } as AuthenticatedActor;
const tariff: HotelOccupancyRateV1 = {
  adults: 2,
  childAges: [],
  startsOn: '2027-01-01',
  endsOnExclusive: '2027-01-07',
  amount: '50.00',
  currencyCode: 'EUR',
  composition: 'DBL',
  board: 'BB',
  amountBasis: 'PERSON_NIGHT',
};
const room: HotelRoomRateV1 = {
  roomTypeId: 'standard',
  roomTypeName: 'Standard',
  factor: '1',
  maxAdults: 2,
  maxChildren: 0,
  occupancyRates: [tariff],
};
function fixture() {
  const source = { hotelName: 'Hotel', roomRates: [{ id: 'room', ...room }] };
  const raw = vi.fn().mockResolvedValue([]);
  const execute = vi.fn().mockResolvedValue(1);
  const purchase = {
    standaloneSaleSource: vi.fn().mockResolvedValue(source),
    forTour: vi
      .fn()
      .mockResolvedValue([
        { rows: [{ id: 'hotel-rate', hotelId: 'hotel', roomRates: [room] }] },
      ]),
  };
  const tx = { $queryRaw: raw, $executeRaw: execute };
  const client = {
    ...tx,
    $transaction: vi.fn(async (fn: (value: typeof tx) => unknown) => fn(tx)),
  };
  return {
    service: new StandaloneHotelSalesService(
      { client } as never,
      purchase as never,
    ),
    raw,
    execute,
    purchase,
  };
}
it('publishes the new hotel sale independently of the purchase tariff and checks the revision', async () => {
  const f = fixture();
  const original = await f.service.detail('hotel-rate', actor);
  expect(original.rates[0]?.saleAmount).toBe('50.00');
  const data = await f.service.publish(
    'hotel-rate',
    { expectedRevision: 0, prices: [{ key: 'room:0', saleAmount: '65' }] },
    actor,
  );
  expect(data).toMatchObject({
    revision: 1,
    rates: [{ saleAmount: '65.00', tariff: { amount: '50.00' } }],
  });
  expect(f.execute).toHaveBeenCalledTimes(1);
  expect(tariff.amount).toBe('50.00');
  f.raw.mockResolvedValue([
    { revision: 1, publishedAt: new Date(), prices: data.rates },
  ]);
  await expect(
    f.service.publish(
      'hotel-rate',
      { expectedRevision: 0, prices: [{ key: 'room:0', saleAmount: '70' }] },
      actor,
    ),
  ).rejects.toThrow();
  expect(f.execute).toHaveBeenCalledTimes(1);
});
it('rejects unknown rates and sources outside the permitted active rate list', async () => {
  const f = fixture();
  await expect(
    f.service.publish(
      'hotel-rate',
      { expectedRevision: 0, prices: [{ key: 'unknown', saleAmount: '65' }] },
      actor,
    ),
  ).rejects.toThrow();
  f.purchase.standaloneSaleSource.mockResolvedValue(null);
  await expect(f.service.detail('hotel-rate', actor)).rejects.toThrow();
  expect(f.execute).not.toHaveBeenCalled();
});
it('returns the published standalone rate as the contract sale quote while leaving purchase data intact', async () => {
  const f = fixture();
  const data = await f.service.publish(
    'hotel-rate',
    { expectedRevision: 0, prices: [{ key: 'room:0', saleAmount: '65' }] },
    actor,
  );
  f.raw.mockResolvedValue([
    {
      hotelRateId: 'hotel-rate',
      revision: 1,
      publishedAt: new Date(),
      prices: data.rates,
    },
  ]);
  const rates = await f.service.available(
    {
      branchId: 'branch',
      hotelId: 'hotel',
      checkIn: '2027-01-01',
      checkOut: '2027-01-07',
    },
    [room],
  );
  expect(rates[0]?.occupancyRates?.[0]).toMatchObject({
    amount: '65.00',
    saleAmount: '65.00',
    amountBasis: 'PERSON_NIGHT',
  });
  expect(room.occupancyRates?.[0]?.amount).toBe('50.00');
});
