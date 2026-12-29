import { beforeEach, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { PublishedRoomFares } from './published-room-fares';
import { canonicalTestTree } from '@/i18n/test-tree';
import { PassengerAgeField } from './passenger-age-field';
import { packageRoomCode } from '@nora/contracts';
import {
  emptySalesForm,
  salesHotelValidationError,
  salesFlightsValid,
  salesPayload,
  withSalesHotelDates,
  type SalesFormState,
} from '../model/sales-form';
import { CityContractPicker } from './city-contract-picker';
import { PublishedPackageSale } from './published-package-sale';
import {
  CombinedPublishedPicker,
  applyCombinedPublishedSale,
} from './combined-published-picker';
import { Input } from '@/components/ui/form-controls';
const hooks = vi.hoisted(() => ({
  states: [] as unknown[],
  index: 0,
  effects: [] as (() => unknown)[],
  deps: [] as unknown[][],
  effectIndex: 0,
  fetch: vi.fn(),
  requestId: { current: 0 },
}));
vi.mock('../api/client', () => ({
  salesApi: { publishedPackageSales: hooks.fetch },
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useRef: () => hooks.requestId,
  useState: (initial: unknown) => {
    const index = hooks.index++;
    if (!(index in hooks.states))
      hooks.states[index] = typeof initial === 'function' ? initial() : initial;
    return [
      hooks.states[index],
      (next: unknown) => {
        hooks.states[index] =
          typeof next === 'function' ? next(hooks.states[index]) : next;
      },
    ];
  },
  useEffect: (effect: () => unknown, deps: unknown[]) => {
    const i = hooks.effectIndex++,
      before = hooks.deps[i];
    if (!before || deps.some((v, j) => v !== before[j])) {
      hooks.effects.push(effect);
      hooks.deps[i] = deps;
    }
  },
}));
let state: SalesFormState;
const onChange = (update: ReactModule.SetStateAction<SalesFormState>) => {
  state = typeof update === 'function' ? update(state) : update;
};
function render() {
  hooks.index = 0;
  hooks.effectIndex = 0;
  const tree = PublishedPackageSale({ state, onChange });
  const pending = hooks.effects.splice(0);
  pending.forEach((f) => f());
  return canonicalTestTree(tree);
}
const price = {
  publicationId: 'pub',
  hotelId: 'hotel',
  hotelName: 'Hotel',
  roomTypeName: 'Standard',
  roomCode: packageRoomCode({
    roomTypeId: 'room',
    adults: 2,
    childAges: [],
    board: 'BB',
  }),
  checkIn: '2026-10-01',
  checkOut: '2026-10-03',
  prices: [
    { currencyCode: 'EUR', amount: '200.00' },
    { currencyCode: 'IRR', amount: '1000' },
  ],
};
beforeEach(() => {
  hooks.states = [];
  hooks.deps = [];
  hooks.effects = [];
  hooks.fetch.mockReset();
  hooks.fetch.mockResolvedValue({ data: [price] });
  state = {
    ...emptySalesForm,
    tour: { id: 'tour' } as SalesFormState['tour'],
    hotel: {
      ...emptySalesForm.hotel,
      hotelId: 'hotel',
      checkIn: '2026-10-02',
      checkOut: '2026-10-02',
      checkInManual: false,
      checkOutManual: false,
      rooms: [
        {
          ordinal: 1,
          roomTypeId: 'room',
          roomTypeNameSnapshot: 'Standard',
          adults: 2,
          childAges: [],
        },
      ],
    },
  };
});
it('fills the exact published composition, keeps later negotiated amounts, and removes stale quotes when occupancy changes', async () => {
  render();
  await Promise.resolve();
  render();
  render();
  expect(state.hotel.checkIn).toBe(price.checkIn);
  expect(state.hotel.checkOut).toBe(price.checkOut);
  expect(state.packageSaleQuote?.items[0]?.publicationId).toBe('pub');
  expect(state.contractPrices).toEqual([
    { currencyCode: 'EUR', amount: '200.00' },
    { currencyCode: 'IRR', amount: '1000' },
  ]);
  expect(state.hotel.rooms?.[0]?.agreedPrice).toEqual({
    currencyCode: 'EUR',
    amount: '200.00',
  });
  state = {
    ...state,
    contractPrices: [{ currencyCode: 'EUR', amount: '180.00' }],
  };
  render();
  expect(state.contractPrices?.[0]?.amount).toBe('180.00');
  state = {
    ...state,
    hotel: {
      ...state.hotel,
      rooms: state.hotel.rooms!.map((r) => ({ ...r, adults: 1 })),
    },
  };
  render();
  render();
  expect(state.packageSaleQuote).toBeUndefined();
  expect(state.contractPrices?.[0]?.amount).toBe('180.00');
});

it('preserves explicitly manual hotel dates instead of silently quoting a different stay', async () => {
  state = {
    ...state,
    hotel: { ...state.hotel, checkInManual: true, checkOutManual: true },
  };
  render();
  await Promise.resolve();
  render();
  render();
  expect(state.hotel.checkIn).toBe('2026-10-02');
  expect(state.packageSaleQuote).toBeUndefined();
});

it('automatically switches the published total for the selected hotel and exact adult/child composition', async () => {
  const family = {
    ...price,
    publicationId: 'family',
    roomCode: packageRoomCode({
      roomTypeId: 'room',
      adults: 2,
      childAges: [{ min: 2, maxExclusive: 6 }],
      board: 'BB',
    }),
    prices: [
      { currencyCode: 'EUR', amount: '260.00' },
      { currencyCode: 'IRR', amount: '1250' },
    ],
  };
  hooks.fetch.mockResolvedValue({
    data: [
      price,
      family,
      {
        ...family,
        hotelId: 'other',
        prices: [{ currencyCode: 'EUR', amount: '999' }],
      },
    ],
  });
  render();
  await Promise.resolve();
  render();
  render();
  expect(state.contractPrices).toEqual(price.prices);
  state = {
    ...state,
    contractPrices: [{ currencyCode: 'EUR', amount: '180' }],
    hotel: {
      ...state.hotel,
      rooms: state.hotel.rooms!.map((r) => ({ ...r, childAges: [4] })),
    },
  };
  render();
  render();
  expect(state.packageSaleQuote?.items[0]?.publicationId).toBe('family');
  expect(state.contractPrices).toEqual(family.prices);
  expect(state.passengerTotalPricing).toBe(false);
  expect(state.passengerHotelPrices).toBeUndefined();
  state = {
    ...state,
    hotel: {
      ...state.hotel,
      rooms: state.hotel.rooms!.map((r) => ({ ...r, childAges: [8] })),
    },
  };
  render();
  render();
  expect(state.packageSaleQuote).toBeUndefined();
});

it('does not replace outbound-day check-in with a next-day published package stay', async () => {
  state = {
    ...state,
    serviceKinds: ['FLIGHT', 'HOTEL'],
    departureDate: '2026-09-30',
    hotelArrivesNextDay: true,
  };
  render();
  await Promise.resolve();
  render();
  render();
  expect(state.hotel.checkIn).toBe('2026-09-30');
  expect(state.hotel.checkOut).toBe(price.checkOut);
  expect(state.packageSaleQuote).toBeUndefined();
});

it('uses the selected hotel published stay for an overnight flight and retains it during contract edits', async () => {
  hooks.fetch.mockResolvedValue({
    data: [{ ...price, hotelId: 'other', checkOut: '2026-10-04' }, price],
  });
  state = {
    ...state,
    serviceKinds: ['FLIGHT', 'HOTEL'],
    departureDate: '2026-10-02',
  };
  render();
  await Promise.resolve();
  render();
  render();
  render();
  expect(state.hotel.checkIn).toBe(price.checkIn);
  expect(state.hotel.checkOut).toBe(price.checkOut);
  expect(state.packageSaleQuote?.items[0]?.publicationId).toBe('pub');
  state = withSalesHotelDates(state, { ...state });
  expect(state.hotel.checkIn).toBe(price.checkIn);
  expect(state.hotel.checkOut).toBe(price.checkOut);
});

it('keeps the published hotel checkout when the return flight is a day later', async () => {
  state = {
    ...state,
    tour: { ...state.tour!, startsOn: '2026-10-01', endsOn: '2026-10-04' },
    serviceKinds: ['FLIGHT', 'HOTEL'],
    departureDate: '2026-10-01',
    returnDate: '2026-10-04',
  };
  render();
  await Promise.resolve();
  render();
  render();
  expect(state.packageSaleQuote?.items[0]?.publicationId).toBe('pub');
  state = withSalesHotelDates(state, {
    ...state,
    hotel: { ...state.hotel, name: 'Hotel' },
  });
  render();
  expect(state.hotel.checkOut).toBe(price.checkOut);
  expect(state.packageSaleQuote?.items[0]?.publicationId).toBe('pub');
});

it('sums each tour room composition once without changing package-owned flights', async () => {
  const childPrice = {
    ...price,
    publicationId: 'child-band',
    roomCode: packageRoomCode({
      roomTypeId: 'room',
      adults: 2,
      childAges: [{ min: 6, maxExclusive: 12 }],
      board: 'BB',
    }),
    prices: [
      { currencyCode: 'EUR', amount: '260.00' },
      { currencyCode: 'IRR', amount: '1250' },
    ],
  };
  hooks.fetch.mockResolvedValue({ data: [price, childPrice] });
  state = {
    ...state,
    ticket: {
      ...state.ticket,
      outboundOfferId: 'package-out',
      returnOfferId: 'package-back',
    },
    hotel: {
      ...state.hotel,
      rooms: [
        state.hotel.rooms![0]!,
        { ...state.hotel.rooms![0]!, ordinal: 2, childAges: [8] },
      ],
    },
  };
  render();
  await Promise.resolve();
  render();
  render();
  expect(
    state.packageSaleQuote?.items.map((item) => item.publicationId),
  ).toEqual(['pub', 'child-band']);
  expect(state.contractPrices).toEqual([
    { currencyCode: 'EUR', amount: '460.00' },
    { currencyCode: 'IRR', amount: '2250' },
  ]);
  expect(state.ticket).toMatchObject({
    outboundOfferId: 'package-out',
    returnOfferId: 'package-back',
  });
});

function allElements(
  tree: ReactModule.ReactNode,
): ReactModule.ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(tree))
    return tree.flatMap((child: ReactModule.ReactNode) => allElements(child));
  if (!tree || typeof tree !== 'object' || !('props' in tree)) return [];
  const node = tree as ReactModule.ReactElement<Record<string, unknown>>;
  return [node, ...allElements(node.props.children as ReactModule.ReactNode)];
}

it('selects a priced double with an extra child bed, then adds an infant without another age field', async () => {
  const withBed = {
    ...price,
    publicationId: 'with-bed',
    roomCode: packageRoomCode({
      roomTypeId: 'room',
      adults: 2,
      childAges: [{ min: 2, maxExclusive: 12 }],
      board: 'BB · کودک با تخت',
    }),
  };
  const withInfant = {
    ...withBed,
    publicationId: 'with-infant',
    roomCode: packageRoomCode({
      roomTypeId: 'room',
      adults: 2,
      childAges: [
        { min: 2, maxExclusive: 12 },
        { min: 0, maxExclusive: 2 },
      ],
      board: 'BB · child bed + infant',
    }),
  };
  hooks.fetch.mockResolvedValue({ data: [price, withBed, withInfant] });
  state = {
    ...state,
    roomDrivenGuests: true,
    serviceKinds: ['FLIGHT', 'HOTEL'],
  };
  render();
  await Promise.resolve();
  const picker = allElements(render()).find(
    (n) => n.type === PublishedRoomFares,
  )!;
  (picker.props.onPick as (rate: typeof withBed) => void)(withBed);
  const age = allElements(render()).find((n) => n.type === PassengerAgeField)!;
  expect(age.props.allowedAges).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  (age.props.onChange as (age: number) => void)(7);
  render();
  expect(state.passengerComposition).toMatchObject({ adults: 2, children: 1 });
  expect(state.packageSaleQuote?.items[0]?.publicationId).toBe('with-bed');
  expect(state.contractPrices).toEqual(withBed.prices);
  const updatedPicker = allElements(render()).find(
    (node) => node.type === PublishedRoomFares,
  )!;
  (updatedPicker.props.onPick as (rate: typeof withInfant) => void)(withInfant);
  const fields = allElements(render()).filter(
    (node) => node.type === PassengerAgeField,
  );
  expect(fields.map((field) => field.props.value)).toEqual([7]);
  expect(state.passengerComposition).toMatchObject({
    adults: 2,
    children: 1,
    infants: 1,
  });
  expect(state.packageSaleQuote?.items[0]?.publicationId).toBe('with-infant');
});

it('synchronizes combined-stay room types and occupants for the selected room only', async () => {
  const combined = {
    ...price,
    stays: [
      {
        hotelId: price.hotelId,
        hotelName: price.hotelName,
        cityId: 'city',
        checkIn: price.checkIn,
        checkOut: price.checkOut,
        roomTypeId: 'room',
        roomTypeName: 'Standard',
        roomCode: price.roomCode,
      },
      {
        hotelId: 'second',
        hotelName: 'Second',
        cityId: 'city2',
        checkIn: price.checkOut,
        checkOut: '2026-10-10',
        roomTypeId: 'second-suite',
        roomTypeName: 'Suite',
        roomCode: price.roomCode,
      },
    ],
  };
  hooks.fetch.mockResolvedValue({ data: [combined] });
  state = {
    ...state,
    tour: {
      id: 'tour',
      package: { details: { isCombined: true } },
    } as SalesFormState['tour'],
    serviceKinds: ['FLIGHT', 'HOTEL'],
    roomDrivenGuests: true,
    hotel: {
      ...state.hotel,
      additionalStays: [
        {
          hotelId: 'second',
          hotelNameSnapshot: 'Second',
          cityId: 'city2',
          checkInDate: price.checkOut,
          checkOutDate: '2026-10-10',
          rooms: [{ ...state.hotel.rooms![0]!, roomTypeId: 'old-type' }],
        },
      ],
    },
  };
  render();
  await Promise.resolve();
  const other = {
    ...combined,
    stays: combined.stays.map((stay, index) => ({
      ...stay,
      hotelId: `other-${index}`,
      hotelName: `Other ${index}`,
    })),
  };
  const renderPicker = () => {
    hooks.index = pickerHookIndex;
    return allElements(
      canonicalTestTree(
        CombinedPublishedPicker({
          catalog: [combined, other],
          state,
          onChange,
        }),
      ),
    );
  };
  const pickerHookIndex = hooks.index;
  const search = renderPicker().find(
    (node) => node.type === Input && node.props.type === 'search',
  )!;
  const setSearch = (value: string) => {
    (search.props.onChange as (event: { target: { value: string } }) => void)({
      target: { value },
    });
    return renderPicker();
  };
  const cards = (nodes: ReturnType<typeof renderPicker>) =>
    nodes.filter((node) => typeof node.props['aria-pressed'] === 'boolean');
  expect(cards(setSearch('')).length).toBe(2);
  expect(cards(setSearch('hotel')).length).toBe(1);
  const noMatches = setSearch('missing');
  expect(cards(noMatches)).toHaveLength(0);
  expect(noMatches.some((node) => node.props.role === 'status')).toBe(true);
  const choice = cards(setSearch('  sEcOnD  '))[0]!;
  expect(choice.props['aria-pressed']).toBe(false);
  expect(cards(renderPicker())).toHaveLength(1);
  expect(state.hotel.additionalStays?.[0]?.rooms?.[0]?.roomTypeId).toBe(
    'old-type',
  );
  expect(cards(setSearch(''))).toHaveLength(2);
  (choice.props.onClick as () => void)();
  render();
  expect(state.packageSaleQuote?.items[0]?.publicationId).toBe('pub');
  expect(state.contractPrices).toEqual(combined.prices);
  expect(
    allElements(render()).some((node) => node.type === PublishedRoomFares),
  ).toBe(true);
  expect(state.hotel.additionalStays?.[0]?.rooms?.[0]).toMatchObject({
    roomTypeId: 'second-suite',
    adults: 2,
    childAges: [],
  });
  const count = allElements(render()).find(
    (node) => node.type === Input && node.props.type === 'number',
  )!;
  (count.props.onChange as (event: { target: { value: string } }) => void)({
    target: { value: '2' },
  });
  render();
  expect(state.passengerComposition.adults).toBe(4);
  expect(state.hotel.additionalStays?.[0]?.rooms).toHaveLength(2);
  expect(state.contractPrices).toEqual([
    { currencyCode: 'EUR', amount: '400.00' },
    { currencyCode: 'IRR', amount: '2000' },
  ]);
});

it.each([false, true])(
  'uses the second departure’s published stay and tickets without standalone pricing (combined %s)',
  async (combined) => {
    const checkIn = '2099-12-01',
      checkOut = '2099-12-08';
    const outbound = {
      id: 'out-2',
      status: 'ACTIVE',
      serviceNumber: 'A2',
      carrierName: 'Test',
      departureAt: '2099-12-01T20:00:00Z',
      arrivalAt: '2099-12-02T03:00:00Z',
      remainingCapacity: 6,
    };
    const returning = {
      ...outbound,
      id: 'back-2',
      serviceNumber: 'B2',
      departureAt: '2099-12-08T10:00:00Z',
      arrivalAt: '2099-12-08T14:00:00Z',
    };
    const tour = {
      id: 'tour-2',
      priceGroupId: 'tour-1',
      version: 1,
      startsOn: checkIn,
      endsOn: checkOut,
      outbound,
      returning,
      package: {
        name: 'Group',
        hotelIds: [],
        details: { isCombined: combined },
      },
    } as unknown as NonNullable<SalesFormState['tour']>;
    const roomTypeId = '11111111-1111-4111-8111-111111111111';
    const roomCode = packageRoomCode({
      roomTypeId,
      adults: 2,
      childAges: [],
      board: 'BB',
    });
    const stays = [
      {
        ...price,
        cityId: 'city',
        roomTypeId,
        roomCode,
        checkIn,
        checkOut: '2099-12-05',
      },
      {
        ...price,
        cityId: 'city-2',
        roomTypeId,
        roomCode,
        hotelId: 'hotel-2',
        checkIn: '2099-12-05',
        checkOut,
      },
    ];
    const second = {
      ...price,
      roomCode,
      publicationId: 'published-2',
      checkIn,
      checkOut: combined ? '2099-12-05' : checkOut,
      ...(combined ? { stays } : {}),
    };
    hooks.fetch.mockResolvedValue({ data: [second] });
    state = withSalesHotelDates(state, {
      ...state,
      tour,
      tripType: 'ROUND_TRIP',
      serviceKinds: ['FLIGHT', 'HOTEL'],
      serviceDirections: { FLIGHT: ['OUTBOUND', 'RETURN'] },
      departureDate: checkIn,
      returnDate: checkOut,
      originId: 'origin',
      destinationId: 'city',
      outboundOffer: tour.outbound,
      returnOffer: tour.returning,
      roomDrivenGuests: true,
      priceEntryMode: 'CONTRACT_TOTAL',
      ticket: {
        ...state.ticket,
        amount: '9999',
        outboundOfferId: outbound.id,
        outboundDepartureAt: outbound.departureAt,
        outboundArrivalAt: outbound.arrivalAt,
        outboundNumber: 'A2',
        returnOfferId: returning.id,
        returnDepartureAt: returning.departureAt,
        returnArrivalAt: returning.arrivalAt,
        returnNumber: 'B2',
      },
      passengers: ['one', 'two'].map((customerId) => ({
        customerId,
        displayName: customerId,
        birthDate: '2070-01-01',
      })) as SalesFormState['passengers'],
      hotel: {
        ...state.hotel,
        roomTypeId,
        rooms: state.hotel.rooms!.map((r) => ({ ...r, roomTypeId })),
        roomCount: 1,
        doubleRoomCount: 1,
        singleRoomCount: 0,
        extraBedCount: 0,
        occupancy: 2,
        cityId: 'city',
        name: 'Hotel',
      },
      passengerFlightPrices: { old: [] },
      passengerHotelPrices: { old: [] },
      passengerTotalPricing: true,
    });
    render();
    await Promise.resolve();
    if (combined) state = applyCombinedPublishedSale(state, second);
    render();
    render();
    expect(hooks.fetch).toHaveBeenCalledWith('tour-2');
    expect(state.packageSaleQuote).toMatchObject({
      tourDepartureId: 'tour-2',
      items: [{ publicationId: 'published-2' }],
    });
    expect(state.passengerHotelPrices).toBeUndefined();
    expect(state.passengerFlightPrices).toBeUndefined();
    expect(salesHotelValidationError(state)).toBeNull();
    expect(salesFlightsValid(state)).toBe(true);
    const payload = salesPayload({
      ...state,
      contractPrices: [
        { currencyCode: 'EUR', amount: '185.00' },
        { currencyCode: 'IRR', amount: '1000' },
      ],
      packageSaleCommission: { EUR: '10' },
    });
    expect(payload.services[0]?.metadata).toMatchObject({
      tourDepartureId: 'tour-2',
      packagePublishedSale: JSON.stringify(state.packageSaleQuote),
    });
    expect(payload.passengers).toHaveLength(2);
    expect(payload.ticketSelections?.map((ticket) => ticket.offerId)).toEqual([
      'out-2',
      'back-2',
    ]);
    expect(
      payload.ticketSelections?.every((ticket) => !ticket.quotedPrice),
    ).toBe(true);
    expect(payload.hotelSelection?.checkInDate).toBe(checkIn);
    expect(
      payload.hotelSelection?.additionalStays?.[0]?.checkOutDate ??
        payload.hotelSelection?.checkOutDate,
    ).toBe(checkOut);
    expect(
      payload.priceComponents
        .filter((p) => p.type === 'DISCOUNT')
        .map((p) => Number(p.amount))
        .sort((a, b) => a - b),
    ).toEqual([5, 10]);
  },
);

it('selects a non-banner pair from the ERP menu, replacing both the room and the previous contract price', async () => {
  state = {
    ...state,
    tour: {
      id: 'tour',
      package: { details: { isCombined: true } },
    } as SalesFormState['tour'],
  };
  const pair = (index: number, total: string) => ({
    ...price,
    roomCode: JSON.stringify({
      combined: 1,
      id: 'pair-' + index,
      cityRooms: [0, index],
      identity: price.roomCode,
    }),
    prices: [{ currencyCode: 'EUR', amount: total }],
    stays: [
      {
        hotelId: price.hotelId,
        hotelName: 'Hotel A',
        cityId: 'KUL',
        roomTypeId: 'room',
        roomTypeName: 'Standard',
        roomCode: price.roomCode,
        checkIn: price.checkIn,
        checkOut: price.checkOut,
      },
      {
        hotelId: 'hotel-' + index,
        hotelName: 'Hotel ' + index,
        cityId: 'SIN',
        roomTypeId: 'type-' + index,
        roomTypeName: 'Suite',
        roomCode: packageRoomCode({
          roomTypeId: 'type-' + index,
          adults: 2,
          childAges: [],
          board: 'BB',
        }),
        checkIn: price.checkOut,
        checkOut: '2026-10-06',
      },
    ],
  });
  const curated = pair(1, '520.00'),
    custom = pair(2, '600.00');
  hooks.fetch
    .mockResolvedValueOnce({
      data: [curated],
      cityMenus: [{ publicationId: 'pub', destinations: [] }],
    })
    .mockResolvedValueOnce({
      data: [curated, { ...curated, stays: custom.stays }, custom],
    });
  render();
  await Promise.resolve();
  const picker = allElements(render()).find(
    (node) => node.type === CityContractPicker,
  )!;
  const selection = { publicationId: 'pub', indexes: [0, 2] };
  (picker.props.onChoose as (s: typeof selection) => void)(selection);
  await Promise.resolve();
  render();
  expect(hooks.fetch).toHaveBeenLastCalledWith('tour', selection);
  expect(state.hotel.additionalStays?.[0]?.hotelId).toBe('hotel-2');
  expect(state.hotel.additionalStays?.[0]?.rooms?.[0]?.roomTypeId).toBe(
    'type-2',
  );
  expect(state.packageSaleQuote?.items[0]?.roomCode).toBe(custom.roomCode);
  expect(state.contractPrices).toEqual(custom.prices);
});
