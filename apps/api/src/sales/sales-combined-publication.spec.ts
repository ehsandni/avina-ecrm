import { expect, it, vi } from 'vitest';
import {
  packageRoomCode,
  type CombinedHotelStayV1,
  type AuthenticatedActor,
  type SalesContractCreateRequest,
} from '@nora/contracts';
import { PackageTourPricingService } from '../package-pricing/package-tour-pricing.service';
import { SalesService } from './sales.service';

it('accepts the published names of both stays after a rename, without trusting client labels or skipping live checks', async () => {
  const actor: AuthenticatedActor = {
    userId: 'owner',
    sessionId: 'session',
    branchIds: ['branch'],
    permissions: [
      'sales.contracts.create',
      'sales.contracts.confirm',
      'sales.reservation_request.create',
    ],
  };
  const id = (n: number) =>
    '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const stayFor = (n: number): CombinedHotelStayV1 => ({
    hotelId: id(n),
    cityId: id(n + 2),
    hotelName: 'Published ' + n,
    roomTypeId: id(n + 4),
    roomTypeName: 'Standard',
    roomCode: packageRoomCode({
      roomTypeId: id(n + 4),
      adults: 1,
      childAges: [],
      board: '',
    }),
    checkIn: n === 1 ? '2099-01-01' : '2099-01-05',
    checkOut: n === 1 ? '2099-01-05' : '2099-01-08',
  });
  const first = stayFor(1),
    second = stayFor(2);
  const selection = (s: CombinedHotelStayV1) => ({
    hotelId: s.hotelId,
    cityId: s.cityId,
    hotelNameSnapshot: s.hotelName,
    checkInDate: s.checkIn,
    checkOutDate: s.checkOut,
    rooms: [
      {
        ordinal: 1,
        adults: 1,
        childAges: [],
        roomTypeId: s.roomTypeId,
        roomTypeNameSnapshot: s.roomTypeName,
      },
    ],
  });
  const prices = [
    { currencyCode: 'IRR', amount: '2010000' },
    { currencyCode: 'USD', amount: '1802.85' },
  ];
  const item = { publicationId: 'pub', roomCode: first.roomCode };
  const quote = { tourDepartureId: 'tour', items: [item], prices };
  const request: SalesContractCreateRequest = {
    customerId: id(7),
    originId: id(8),
    destinationId: first.cityId,
    tripType: 'ROUND_TRIP',
    departureDate: first.checkIn,
    returnNotBefore: second.checkOut,
    services: [
      {
        clientKey: 'stay',
        kind: 'HOTEL',
        titleSnapshot: 'Combined',
        metadata: {
          tourDepartureId: 'tour',
          packagePublishedSale: JSON.stringify(quote),
        },
      },
    ],
    ticketSelections: [],
    passengers: [
      {
        customerId: id(9),
        displayNameSnapshot: 'Sample',
        birthDate: '1990-01-01',
        serviceClientKeys: ['stay'],
      },
    ],
    priceComponents: prices.map((p) => ({
      ...p,
      type: 'BASE',
      title: 'Published',
    })),
    hotelSelection: {
      ...selection(first),
      serviceClientKey: 'stay',
      roomTypeId: first.roomTypeId,
      roomCount: 1,
      occupancy: 1,
      inventoryStatus: 'NEEDS_RESERVATION_CONFIRMATION',
      additionalStays: [selection(second)],
    },
  };
  const pricing = new PackageTourPricingService({} as never, {} as never);
  vi.spyOn(pricing, 'saleCatalog').mockResolvedValue({
    data: [{ ...first, ...item, prices, stays: [first, second] }],
  });
  const create = vi.fn().mockResolvedValue({
    id: 'contract',
    contractNumber: 'Sample',
    departureDate: new Date(first.checkIn),
    createdAt: new Date(),
    updatedAt: new Date(),
    services: [],
    passengers: [],
    priceComponents: [],
    payments: [],
    ticketSelections: [],
    reservationRequests: [],
  });
  let active = true;
  const detail = async (resource: string, key: string) => {
    const stay = key === first.hotelId ? first : second;
    return {
      data: {
        id: key,
        name: resource === 'hotels' ? 'Local ' + key : 'Standard',
        status: active || key !== second.hotelId ? 'active' : 'inactive',
        attributes: {
          cityId: stay.cityId,
          englishName: 'Renamed ' + key,
          roomTypeIds: stay.roomTypeId,
        },
      },
    };
  };
  const service = new SalesService(
    { findByCreateKey: vi.fn(), create } as never,
    {
      resolveSnapshot: async () => ({ displayName: 'Sample' }),
      assertPassengers: vi.fn(),
    } as never,
    {} as never,
    { assertSalesSelection: vi.fn() } as never,
    { roomAvailability: vi.fn() } as never,
    undefined,
    { detail } as never,
    undefined,
    pricing,
  );
  const submit = () =>
    service.create(
      request,
      actor,
      'branch',
      'combined-package-key',
      undefined,
      undefined,
      undefined,
      true,
    );
  const result = await submit();
  expect(result.meta.idempotentReplay).toBe(false);
  expect(create.mock.calls[0]![0].hotelSelection).toEqual(
    request.hotelSelection,
  );
  expect(create.mock.calls[0]![5]).toBeTypeOf('function');
  const extra = request.hotelSelection!.additionalStays![0]!;
  extra.hotelNameSnapshot = first.hotelName;
  await expect(submit()).rejects.toThrow(/هتل/);
  extra.hotelNameSnapshot = second.hotelName;
  active = false;
  await expect(submit()).rejects.toThrow('Invalid hotel itinerary');
  expect(create).toHaveBeenCalledTimes(1);
});
