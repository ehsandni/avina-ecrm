import { isFloatingSalesContract } from '@nora/contracts';
import { describe, expect, it } from 'vitest';
import type { MasterDataRecord } from '@nora/contracts';

import {
  emptySalesForm,
  salesInternationalTravel,
  salesPayload,
  salesPassengerAgeLabel,
  salesAccommodationOptions,
  salesAccommodationsComplete,
  salesPassengerCompositionMatches,
  salesPassengerCounts,
  salesHotelGuestIds,
  salesOfferHasCapacity,
  salesSteps,
  salesDirections,
  salesDetailSteps,
  salesReturnSearchFrom,
  salesRequiresPassportIdentity,
  withSalesRouteDefaults,
  normalizeRouteSearch,
  toggleSalesDirectionalService,
  salesTravelDate,
  salesStandaloneDateServiceKeys,
  salesStandaloneServiceDatesValid,
} from './sales-form';

describe('sales contract form payload', () => {
  it('persists each flight and hotel calendar without converting ISO dates', () => {
    const payload = salesPayload({
      ...emptySalesForm,
      serviceKinds: ['FLIGHT', 'HOTEL'],
      tripType: 'ROUND_TRIP',
      departureDate: '2026-10-01',
      returnDate: '2026-10-07',
      flightCalendarSystems: { OUTBOUND: 'gregorian', RETURN: 'persian' },
      hotel: { ...emptySalesForm.hotel, calendarSystem: 'persian' },
    });
    const calendar = (key: string) =>
      payload.services.find((service) => service.clientKey === key)?.metadata
        ?.dateCalendarSystem;
    expect(calendar('flight-outbound')).toBe('gregorian');
    expect(calendar('flight-return')).toBe('persian');
    expect(calendar('hotel')).toBe('persian');
  });
  it('keeps only explicit current hotel guest accommodation and requires an age-compatible selection', () => {
    const state = {
      ...emptySalesForm,
      departureDate: '2026-10-01',
      serviceKinds: ['HOTEL' as const],
      hotel: { ...emptySalesForm.hotel, guestCustomerIds: ['person'] },
      passengers: [
        {
          customerId: 'person',
          displayName: 'Sample',
          birthDate: '1990-01-01',
        },
      ],
      passengerAccommodations: { person: 'SINGLE' as const },
    };
    expect(
      salesAccommodationOptions('2025-01-01', '2026-10-01').map((x) => x.id),
    ).toEqual(['INFANT']);
    expect(
      salesAccommodationOptions('2020-01-01', '2026-10-01').map((x) => x.id),
    ).toEqual(['CHILD_WITH_BED', 'CHILD_WITHOUT_BED']);
    expect(salesAccommodationsComplete(state)).toBe(true);
    expect(
      salesAccommodationsComplete({
        ...state,
        passengerAccommodations: { person: 'INFANT' },
      }),
    ).toBe(false);
    expect(salesPayload(state).passengers[0]?.accommodationKind).toBe('SINGLE');
    expect(
      salesPayload({ ...state, serviceKinds: ['OTHER'] }).passengers[0]
        ?.accommodationKind,
    ).toBeUndefined();
  });
  it('sends only entered package amounts for current passengers, without allocating by age', () => {
    const prices = [{ amount: '12500000.25', currencyCode: 'IRR' }];
    const payload = salesPayload({
      ...emptySalesForm,
      passengers: [
        {
          customerId: 'person-1',
          displayName: 'Test',
          birthDate: '1990-01-01',
        },
      ],
      passengerPrices: {
        'person-1': prices,
        'removed-person': [{ amount: '999', currencyCode: 'USD' }],
      },
    });
    expect(payload.passengers[0]?.agreedPrices).toEqual(prices);
    expect(JSON.stringify(payload.passengers)).not.toContain('removed-person');
    expect(JSON.stringify(payload.passengers)).not.toContain('999');
  });
  it('removes stale transfer draft prices while preserving included directions and assignments', () => {
    const price = {
      version: 1 as const,
      currencyCode: 'IRR',
      daySale: { basis: 'TOTAL' as const, amount: '100' },
      agreed: { basis: 'TOTAL' as const, amount: '90' },
    };
    const payload = salesPayload({
      ...emptySalesForm,
      serviceKinds: ['OTHER', 'TRANSFER'],
      serviceDirections: { TRANSFER: ['OUTBOUND', 'RETURN'] },
      servicePricing: {
        other: [price],
        'transfer-outbound': [price],
        'transfer-return': [price],
      },
    });
    expect(
      payload.services.filter((service) => service.kind === 'TRANSFER'),
    ).toMatchObject([
      {
        pricing: [],
        metadata: { direction: 'OUTBOUND', includedWithoutCharge: true },
      },
      {
        pricing: [],
        metadata: { direction: 'RETURN', includedWithoutCharge: true },
      },
    ]);
    expect(payload.priceComponents).toHaveLength(2);
    expect(payload.priceComponents.map((item) => item.amount)).toEqual([
      '100',
      '10',
    ]);
  });
  it('enabling flight clears bus/train and transfer has no detail step', () => {
    const base = {
      ...emptySalesForm,
      serviceKinds: ['BUS', 'TRAIN', 'TRANSFER'] as (
        'BUS' | 'TRAIN' | 'TRANSFER'
      )[],
    };
    const state = { ...base, ...toggleSalesDirectionalService(base, 'FLIGHT') };
    expect(state.serviceKinds).toEqual(['TRANSFER', 'FLIGHT']);
    expect(salesDetailSteps(state)).toEqual(['FLIGHT']);
    expect(
      salesDetailSteps({ ...emptySalesForm, serviceKinds: ['TRANSFER'] }),
    ).toEqual([]);
  });
  it('uses hotel check-in as the travel date when no flight is selected', () => {
    const state = {
      ...emptySalesForm,
      serviceKinds: ['HOTEL' as const],
      hotel: { ...emptySalesForm.hotel, checkIn: '2026-10-10' },
    };
    expect(salesTravelDate(state)).toBe('2026-10-10');
    expect(salesPayload(state).departureDate).toBe('2026-10-10');
  });
  it('stores business as output metadata without changing selected inventory cabin', () => {
    const state = {
      ...emptySalesForm,
      businessOutput: true,
      serviceKinds: ['FLIGHT' as const],
      ticket: {
        ...emptySalesForm.ticket,
        outboundOfferId: 'offer',
        outboundDepartureAt: '2026-09-10T07:00:00Z',
        outboundArrivalAt: '2026-09-10T10:00:00Z',
      },
    };
    const payload = salesPayload(state);
    expect(payload.services[0]?.metadata?.businessOutput).toBe(true);
    expect(payload.ticketSelections?.[0]?.cabinClassCode).toBe('ECONOMY');
    expect(salesDetailSteps({ ...state, tripType: 'ROUND_TRIP' })).toEqual([
      'FLIGHT',
    ]);
  });
  it('snapshots a combined round-trip fare even when neither leg has a one-way fare', () => {
    const baseOffer = {
      version: 1,
      branchId: 'branch',
      originId: 'teh',
      destinationId: 'ant',
      departureAt: '2026-10-01T08:00:00Z',
      arrivalAt: '2026-10-01T11:00:00Z',
      carrierName: 'Sample',
      cabinClassCode: 'ECONOMY' as const,
      totalCapacity: 20,
      remainingCapacity: 20,
      status: 'ACTIVE' as const,
      standaloneSalePrice: null,
    };
    const outboundOffer = {
      ...baseOffer,
      id: 'out',
      serviceNumber: 'OUT',
      roundTripSalePrices: [
        {
          returnOfferId: 'ret',
          revision: 1,
          amount: '5000001',
          currencyCode: 'IRR',
        },
      ],
    };
    const returnOffer = {
      ...baseOffer,
      id: 'ret',
      originId: 'ant',
      destinationId: 'teh',
      departureAt: '2026-10-08T08:00:00Z',
      arrivalAt: '2026-10-08T11:00:00Z',
      serviceNumber: 'RET',
    };
    const payload = salesPayload({
      ...emptySalesForm,
      originId: 'teh',
      destinationId: 'ant',
      tripType: 'ROUND_TRIP',
      serviceKinds: ['FLIGHT'],
      serviceDirections: { FLIGHT: ['OUTBOUND', 'RETURN'] },
      outboundOffer,
      returnOffer,
      ticket: {
        ...emptySalesForm.ticket,
        outboundOfferId: 'out',
        outboundDepartureAt: outboundOffer.departureAt,
        outboundArrivalAt: outboundOffer.arrivalAt,
        outboundNumber: 'OUT',
        returnOfferId: 'ret',
        returnDepartureAt: returnOffer.departureAt,
        returnArrivalAt: returnOffer.arrivalAt,
        returnNumber: 'RET',
        carrier: 'Sample',
      },
    });
    expect(payload.ticketSelections?.map((item) => item.quotedPrice)).toEqual([
      { amount: '2500000.5', currencyCode: 'IRR' },
      { amount: '2500000.5', currencyCode: 'IRR' },
    ]);
  });
  it.each(['FLIGHT', 'TRANSFER'] as const)(
    'selects both directions when enabling %s and clears them when disabling it',
    (kind) => {
      const enabled = {
        ...emptySalesForm,
        ...toggleSalesDirectionalService(emptySalesForm, kind),
      };
      expect(salesDirections(enabled, kind)).toEqual(['OUTBOUND', 'RETURN']);
      expect(enabled.tripType).toBe('ROUND_TRIP');
      const disabled = {
        ...enabled,
        ...toggleSalesDirectionalService(enabled, kind),
      };
      expect(salesDirections(disabled, kind)).toEqual([]);
      expect(disabled.serviceKinds).not.toContain(kind);
      expect(disabled.tripType).toBe('ONE_WAY');
    },
  );
  it('preserves the independent directions of the other service', () => {
    const state = {
      ...emptySalesForm,
      serviceKinds: ['TRANSFER' as const],
      serviceDirections: { TRANSFER: ['RETURN' as const] },
    };
    const enabled = {
      ...state,
      ...toggleSalesDirectionalService(state, 'FLIGHT'),
    };
    const disabled = {
      ...enabled,
      ...toggleSalesDirectionalService(enabled, 'FLIGHT'),
    };
    expect(salesDirections(disabled, 'TRANSFER')).toEqual(['RETURN']);
    expect(disabled.tripType).toBe('ROUND_TRIP');
  });
  const reference = (
    id: string,
    name: string,
    attributes: MasterDataRecord['attributes'],
    resource: MasterDataRecord['resource'] = 'cities',
  ): MasterDataRecord => ({
    id,
    name,
    attributes,
    resource,
    code: id,
    status: 'active',
    version: 1,
    createdAt: '',
    updatedAt: '',
  });
  const countries = [
    reference('ir', 'ایران', { iso2Code: 'IR' }, 'countries'),
    reference('tr', 'ترکیه', { iso2Code: 'TR' }, 'countries'),
  ];
  const cities = [
    reference('teh', 'تهران', { countryId: 'ir' }),
    reference('ant', 'آنتالیا', { countryId: 'tr' }),
    reference('other', 'شهر دیگر', { countryId: 'ir' }),
  ];
  it('resolves real Tehran/Antalya IDs under their respective countries', () => {
    expect(
      withSalesRouteDefaults(emptySalesForm, countries, cities),
    ).toMatchObject({
      originCountryId: 'ir',
      originId: 'teh',
      destinationCountryId: 'tr',
      destinationId: 'ant',
    });
    expect(withSalesRouteDefaults(emptySalesForm, [], [])).toMatchObject({
      originId: '',
      destinationId: '',
    });
  });
  it('preserves an existing draft route and infers its country', () => {
    expect(
      withSalesRouteDefaults(
        { ...emptySalesForm, originId: 'other' },
        countries,
        cities,
      ),
    ).toMatchObject({ originId: 'other', originCountryId: 'ir' });
    expect(normalizeRouteSearch('آنتاليا')).toBe(
      normalizeRouteSearch('انتالیا'),
    );
  });
  it('uses the same international identity fields for hotel stays and flights', () => {
    const internationalRoute = {
      ...emptySalesForm,
      originCountryCode: 'IRN',
      destinationCountryCode: 'TUR',
    };
    expect(
      salesRequiresPassportIdentity({
        ...internationalRoute,
        serviceKinds: ['HOTEL'],
      }),
    ).toBe(true);
    expect(
      salesRequiresPassportIdentity({
        ...internationalRoute,
        serviceKinds: ['FLIGHT'],
      }),
    ).toBe(true);
    expect(
      salesRequiresPassportIdentity({
        ...internationalRoute,
        originCountryCode: 'IRN',
        destinationCountryCode: 'IRN',
        serviceKinds: ['FLIGHT'],
      }),
    ).toBe(false);
  });
  it('sends outbound flight and independent return transfer with distinct passenger assignments', () => {
    const state = {
      ...emptySalesForm,
      tripType: 'ROUND_TRIP' as const,
      departureDate: '2027-01-01',
      originId: 'teh',
      destinationId: 'ant',
      serviceKinds: ['FLIGHT', 'TRANSFER'] as const,
      serviceDirections: {
        FLIGHT: ['OUTBOUND'] as const,
        TRANSFER: ['RETURN'] as const,
      },
    };
    const input = {
      ...state,
      serviceKinds: [...state.serviceKinds],
      serviceDirections: {
        FLIGHT: [...state.serviceDirections.FLIGHT],
        TRANSFER: [...state.serviceDirections.TRANSFER],
      },
      ticket: {
        ...emptySalesForm.ticket,
        outboundOfferId: 'out',
        outboundDepartureAt: '2027-01-01T08:00:00Z',
        outboundArrivalAt: '2027-01-01T10:00:00Z',
      },
      passengers: [
        {
          customerId: 'p',
          displayName: 'مسافر آزمون',
          birthDate: '2000-01-01',
        },
      ],
      serviceDetails: {
        'TRANSFER-RETURN': {
          date: '2027-01-10',
          pickup: 'هتل',
          dropoff: 'فرودگاه',
        },
      },
    };
    const payload = salesPayload(input);
    expect(payload.ticketSelections?.map((item) => item.direction)).toEqual([
      'OUTBOUND',
    ]);
    expect(payload.services[1]).toMatchObject({
      clientKey: 'transfer-return',
      metadata: {
        direction: 'RETURN',
      },
    });
    expect(payload.passengers[0]?.serviceClientKeys).toEqual([
      'flight-outbound',
      'transfer-return',
    ]);
    expect(salesDetailSteps(input)).toEqual(['FLIGHT']);
    expect(payload.services[1]?.metadata).not.toHaveProperty('pickup');
  });
  it('supports a return-only flight without an outbound offer', () => {
    const input = {
      ...emptySalesForm,
      tripType: 'ROUND_TRIP' as const,
      departureDate: '2027-01-01',
      serviceKinds: ['FLIGHT' as const],
      serviceDirections: { FLIGHT: ['RETURN' as const] },
      originId: 'teh',
      destinationId: 'ant',
      ticket: {
        ...emptySalesForm.ticket,
        returnOfferId: 'back',
        returnDepartureAt: '2027-03-01T08:00:00Z',
        returnArrivalAt: '2027-03-01T10:00:00Z',
      },
    };
    expect(salesPayload(input).ticketSelections).toEqual([
      expect.objectContaining({
        direction: 'RETURN',
        originId: 'ant',
        destinationId: 'teh',
      }),
    ]);
    expect(salesReturnSearchFrom(input)).toBe('2027-01-01');
    expect(
      salesDirections(
        { ...input, serviceDirections: { FLIGHT: ['RETURN', 'OUTBOUND'] } },
        'FLIGHT',
      ),
    ).toEqual(['OUTBOUND', 'RETURN']);
  });
  it('keeps legacy round-trip drafts compatible and only shows selected services', () => {
    expect(
      salesDetailSteps({
        ...emptySalesForm,
        tripType: 'ROUND_TRIP',
        serviceKinds: ['FLIGHT', 'VISA'],
      }),
    ).toEqual(['FLIGHT', 'VISA']);
    expect(
      salesDetailSteps({ ...emptySalesForm, serviceKinds: ['HOTEL'] }),
    ).toEqual(['HOTEL']);
  });
  it('starts with route/services and derives age at travel date', () => {
    expect(salesSteps[0]).toBe('مسیر، خدمات و مسافران');
    expect(salesSteps).toHaveLength(3);
    expect(salesPassengerAgeLabel('2025-10-02', '2027-10-01')).toBe('نوزاد');
    expect(salesPassengerAgeLabel('2025-10-01', '2027-10-01')).toBe('کودک');
    expect(salesPassengerAgeLabel('2015-10-01', '2027-10-01')).toBe('بزرگسال');
  });
  it('builds a mixed-currency contract and UTC payment schedule', () => {
    const payload = salesPayload({
      ...emptySalesForm,
      customerId: '10000000-0000-4000-8000-000000000001',
      customerName: 'مشتری آزمون',
      originId: '10000000-0000-4000-8000-000000000002',
      destinationId: '10000000-0000-4000-8000-000000000003',
      departureDate: '2026-10-01',
      serviceKinds: ['VISA', 'HOTEL'],
      hotel: {
        ...emptySalesForm.hotel,
        guestCustomerIds: ['10000000-0000-4000-8000-000000000004'],
      },
      passengers: [
        {
          customerId: '10000000-0000-4000-8000-000000000004',
          displayName: 'مسافر آزمون',
          birthDate: '1990-01-01',
        },
      ],
      priceComponents: [
        {
          type: 'BASE',
          title: 'ریالی',
          amount: '1000000',
          currencyCode: 'IRR',
        },
        { type: 'BASE', title: 'ارزی', amount: '100', currencyCode: 'USD' },
      ],
      payments: [
        {
          amount: '500000',
          currencyCode: 'IRR',
          dueAt: '2026-09-10T10:30',
          method: 'BANK_TRANSFER',
        },
      ],
    });
    expect(payload.services).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'VISA',
          metadata: expect.objectContaining({ applicantCount: 1 }),
        }),
      ]),
    );
    expect(
      payload.priceComponents.map(({ currencyCode }) => currencyCode),
    ).toEqual(['IRR', 'USD']);
    expect(payload.payments?.[0]?.dueAt).toMatch(/Z$/);
    expect(payload.passengers[0]?.serviceClientKeys).toEqual(['hotel']);
  });
  it('counts adults and children as seats while keeping infants in the traveller total', () => {
    const state = {
      ...emptySalesForm,
      passengerComposition: { adults: 2, children: 1, infants: 1 },
      departureDate: '2027-10-01',
      passengers: [
        { customerId: 'adult-1', displayName: 'A1', birthDate: '1990-01-01' },
        { customerId: 'adult-2', displayName: 'A2', birthDate: '2000-01-01' },
        { customerId: 'child', displayName: 'C', birthDate: '2020-01-01' },
        { customerId: 'infant', displayName: 'I', birthDate: '2026-01-01' },
      ],
    };
    expect(salesPassengerCounts(state)).toEqual({
      adults: 2,
      children: 1,
      infants: 1,
      seated: 3,
      total: 4,
    });
    expect(salesPassengerCompositionMatches(state)).toBe(true);
    expect(
      salesOfferHasCapacity(
        {
          id: 'offer',
          version: 1,
          branchId: 'branch',
          originId: 'origin',
          destinationId: 'destination',
          departureAt: '2027-10-01T08:00:00Z',
          arrivalAt: '2027-10-01T10:00:00Z',
          carrierName: 'Carrier',
          serviceNumber: '1',
          cabinClassCode: 'ECONOMY',
          totalCapacity: 10,
          remainingCapacity: 2,
          status: 'ACTIVE',
        },
        salesPassengerCounts(state).seated,
      ),
    ).toBe(false);
  });
  it('assigns only selected hotel guests and derives occupancy from those members', () => {
    const state = {
      ...emptySalesForm,
      destinationId: 'city',
      departureDate: '2027-10-01',
      serviceKinds: ['HOTEL' as const],
      passengers: [
        { customerId: 'guest', displayName: 'Guest', birthDate: '1990-01-01' },
        {
          customerId: 'visitor',
          displayName: 'Visitor',
          birthDate: '1990-01-01',
        },
      ],
      hotel: {
        ...emptySalesForm.hotel,
        hotelId: 'hotel',
        name: 'Hotel',
        checkIn: '2027-10-01',
        checkOut: '2027-10-03',
        roomTypeId: 'room',
        guestCustomerIds: ['guest'],
      },
    };
    const payload = salesPayload(state);
    expect(salesHotelGuestIds(state)).toEqual(['guest']);
    expect(payload.hotelSelection?.occupancy).toBe(1);
    expect(payload.passengers[0]?.serviceClientKeys).toEqual(['hotel']);
    expect(payload.passengers[1]?.serviceClientKeys).toEqual([]);
  });
});

describe('per passenger insurance surcharge payload', () => {
  it('counts a toman surcharge once in service, passenger and contract totals', () => {
    const state = {
      ...emptySalesForm,
      departureDate: '2026-10-01',
      serviceKinds: ['INSURANCE' as const],
      insurancePlan: {
        id: 'plan',
        name: 'Sample',
        code: 'P',
        recordVersion: 1,
        insurerId: 'insurer',
        insurerName: 'Sample',
      },
      passengers: [
        { customerId: 'older', displayName: 'Older', birthDate: '1960-01-01' },
        {
          customerId: 'younger',
          displayName: 'Younger',
          birthDate: '1990-01-01',
        },
      ],
      insuranceExtraToman: { older: '100', younger: '500' },
      servicePricing: {
        insurance: [
          {
            version: 1 as const,
            currencyCode: 'IRR',
            daySale: { basis: 'TOTAL' as const, amount: '2000' },
            agreed: { basis: 'TOTAL' as const, amount: '2000' },
          },
        ],
      },
      passengerPrices: {
        older: [{ currencyCode: 'IRR', amount: '1000' }],
        younger: [{ currencyCode: 'IRR', amount: '1000' }],
      },
    };
    const payload = salesPayload(state);
    expect(payload.services).toHaveLength(2);
    expect(payload.passengers[0]?.agreedPrices).toEqual([
      { currencyCode: 'IRR', amount: '2000' },
    ]);
    expect(payload.passengers[1]?.agreedPrices).toEqual([
      { currencyCode: 'IRR', amount: '1000' },
    ]);
    expect(payload.passengers[1]?.serviceClientKeys).toEqual(['insurance']);
    expect(
      payload.priceComponents.reduce((sum, p) => sum + Number(p.amount), 0),
    ).toBe(3000);
    expect(salesPayload(state)).toEqual(payload);
    expect(state.passengerPrices.older[0]?.amount).toBe('1000');
  });
});

it('carries the sales reservation note once in public service metadata', () => {
  const payload = salesPayload({
    ...emptySalesForm,
    departureDate: '2026-10-01',
    serviceKinds: ['OTHER'],
    reservationNote: ' Quiet room please ',
  });
  expect(payload.services[0]?.metadata?.reservationNote).toBe(
    'Quiet room please',
  );
  expect(payload.pricingNotes).toBeNull();
});

it.each([
  ['', '', false],
  ['IR', 'IR', false],
  ['IR', 'TR', true],
  ['TR', 'IR', true],
  ['DE', 'TR', true],
])(
  'uses foreign-calendar default for endpoints %s / %s',
  (origin, destination, expected) => {
    expect(
      salesInternationalTravel({
        ...emptySalesForm,
        originCountryCode: origin,
        destinationCountryCode: destination,
      }),
    ).toBe(expected);
  },
);

import { salesTransferCount } from './sales-form';
it('derives each transfer leg count from selected people, excluding infant seats', () => {
  const state = {
    ...emptySalesForm,
    serviceKinds: ['TRANSFER'] as typeof emptySalesForm.serviceKinds,
    tripType: 'ROUND_TRIP' as const,
    departureDate: '2026-10-01',
    passengers: ['1990-01-01', '1991-01-01', '2020-01-01', '2026-01-01'].map(
      (birthDate, i) => ({
        customerId: `p${i}`,
        displayName: `P${i}`,
        birthDate,
      }),
    ),
    passengerTransferDirections: {
      p0: ['OUTBOUND'] as ['OUTBOUND'],
      p1: ['RETURN'] as ['RETURN'],
      p2: [],
    },
  };
  expect(salesTransferCount(state)).toBe(2);
  expect(salesTransferCount(state, 'OUTBOUND')).toBe(1);
  expect(salesTransferCount(state, 'RETURN')).toBe(1);
  const input = salesPayload(state);
  expect(
    input.services
      .filter((s) => s.kind === 'TRANSFER')
      .map((s) => s.metadata?.passengerCount),
  ).toEqual([1, 1]);
  expect(input.passengers.map((p) => p.serviceClientKeys)).toEqual([
    ['transfer-outbound'],
    ['transfer-return'],
    [],
    ['transfer-outbound', 'transfer-return'],
  ]);
});

describe('contract-only visa count', () => {
  const state = {
    ...emptySalesForm,
    departureDate: '2026-10-01',
    serviceKinds: ['VISA' as const],
    passengerComposition: { adults: 1, children: 1, infants: 1 },
    passengers: [
      { customerId: 'a', displayName: 'A', birthDate: '1990-01-01' },
      { customerId: 'b', displayName: 'B', birthDate: '2020-01-01' },
      { customerId: 'c', displayName: 'C', birthDate: '2026-05-01' },
    ],
  };

  it('defaults to all travelers and stores a manually selected subset as a count', () => {
    expect(salesPayload(state).services[0]?.metadata).toMatchObject({
      applicantCount: 3,
    });
    const payload = salesPayload({ ...state, visaApplicantCount: 2 });
    expect(payload.services[0]?.metadata).toMatchObject({ applicantCount: 2 });
    expect(payload.passengers.map((p) => p.serviceClientKeys)).toEqual([
      [],
      [],
      [],
    ]);
  });
});

describe('legacy contract payload', () => {
  it('keeps manually agreed totals and omits personal passenger rows for aggregate legacy services', () => {
    const state = {
      ...emptySalesForm,
      legacyContract: true,
      customerId: 'buyer',
      customerName: 'Buyer',
      originId: 'origin',
      destinationId: 'destination',
      departureDate: '2026-10-01',
      serviceKinds: ['OTHER' as const],
      passengerTotalPricing: true,
      automaticComponentPricing: true,
      contractPrices: [
        { amount: '100', currencyCode: 'IRR' },
        { amount: '50', currencyCode: 'USD' },
      ],
      passengers: [
        {
          customerId: 'old-person',
          displayName: 'Old person',
          birthDate: '1990-01-01',
        },
      ],
      payments: [
        {
          amount: '40',
          currencyCode: 'IRR',
          method: 'CASH' as const,
          dueAt: '2026-10-01',
        },
        {
          amount: '60',
          currencyCode: 'IRR',
          method: 'BANK_TRANSFER' as const,
          dueAt: '2026-10-02',
        },
      ],
    };
    const payload = salesPayload(state);
    expect(payload.customerId).toBe('buyer');
    expect(payload.passengers).toEqual([]);
    expect(payload.ticketSelections).toEqual([]);
    expect(payload.hotelSelection).toBeNull();
    expect(payload.services[0]?.metadata?.legacyServicePartiesV2).toBeDefined();
    expect(
      payload.priceComponents.map((p) => [p.currencyCode, p.amount]),
    ).toEqual([
      ['IRR', '100'],
      ['USD', '50'],
    ]);
    expect(payload.payments).toHaveLength(2);
  });
});

describe('historical customer total pricing', () => {
  const state = {
    ...emptySalesForm,
    legacyContract: true,
    customerId: 'buyer',
    customerName: 'Buyer',
    originId: 'origin',
    destinationId: 'destination',
    departureDate: '2026-10-01',
    serviceKinds: ['OTHER' as const],
    contractPrices: [
      { currencyCode: 'IRR', amount: '100000000' },
      { currencyCode: 'EUR', amount: '915.125' },
    ],
    legacyDeductions: {
      discount: { currencyCode: 'EUR', amount: '15.125' },
      commission: { currencyCode: 'IRR', amount: '10000000' },
    },
    servicePricing: {
      other: [
        {
          version: 1 as const,
          currencyCode: 'USD',
          daySale: { basis: 'TOTAL' as const, amount: '999' },
          agreed: { basis: 'TOTAL' as const, amount: '999' },
        },
      ],
    },
  };
  it('persists one customer total with separate-currency deductions and ignores stale service prices', () => {
    const payload = salesPayload(state);
    expect(payload.passengers).toEqual([]);
    expect(
      payload.priceComponents.map((p) => [p.type, p.currencyCode, p.amount]),
    ).toEqual([
      ['BASE', 'IRR', '100000000'],
      ['BASE', 'EUR', '915.125'],
      ['DISCOUNT', 'EUR', '15.125'],
      ['DISCOUNT', 'IRR', '10000000'],
    ]);
    expect(payload.services[0]?.pricing).toBeUndefined();
    expect(payload.services[0]?.metadata?.contractPackagePricingVersion).toBe(
      1,
    );
  });
  it('accepts foreign-only totals and refuses over-deduction or deduction in an absent currency', () => {
    expect(
      salesPayload({
        ...state,
        contractPrices: [
          { currencyCode: 'IRR', amount: '' },
          { currencyCode: 'EUR', amount: '20' },
        ],
        legacyDeductions: {},
      }).priceComponents,
    ).toHaveLength(1);
    expect(() =>
      salesPayload({
        ...state,
        legacyDeductions: {
          discount: { currencyCode: 'EUR', amount: '900' },
          commission: { currencyCode: 'EUR', amount: '16' },
        },
      }),
    ).toThrow();
    expect(() =>
      salesPayload({
        ...state,
        legacyDeductions: { discount: { currencyCode: 'USD', amount: '1' } },
      }),
    ).toThrow();
  });
});

describe('service dates replace the extra trip-start field', () => {
  it('uses hotel or tour dates without a separate departure date and ignores deselected services', () => {
    expect(
      salesTravelDate({
        ...emptySalesForm,
        serviceKinds: ['HOTEL'],
        hotel: { ...emptySalesForm.hotel, checkIn: '2026-10-05' },
      }),
    ).toBe('2026-10-05');
    expect(
      salesTravelDate({
        ...emptySalesForm,
        serviceKinds: ['TOUR'],
        tour: { startsOn: '2026-10-06' } as never,
      }),
    ).toBe('2026-10-06');
    const standalone = {
      ...emptySalesForm,
      serviceKinds: ['VISA' as const],
      serviceDetails: {
        VISA: { date: '2026-10-10' },
        OTHER: { date: '2020-01-01' },
      },
    };
    expect(salesTravelDate(standalone)).toBe('2026-10-10');
    expect(salesStandaloneServiceDatesValid(standalone)).toBe(true);
  });
  it('requires dates only within standalone services and keeps flight/hotel date controls authoritative', () => {
    expect(
      salesStandaloneDateServiceKeys({
        ...emptySalesForm,
        serviceKinds: ['FLIGHT', 'TRANSFER'],
      }),
    ).toEqual([]);
    expect(
      salesStandaloneDateServiceKeys({
        ...emptySalesForm,
        serviceKinds: ['HOTEL', 'INSURANCE'],
      }),
    ).toEqual([]);
    expect(
      salesStandaloneServiceDatesValid({
        ...emptySalesForm,
        serviceKinds: ['OTHER'],
      }),
    ).toBe(false);
    expect(
      salesStandaloneServiceDatesValid({
        ...emptySalesForm,
        serviceKinds: ['OTHER'],
        serviceDetails: { OTHER: { date: '2026-02-30' } },
      }),
    ).toBe(false);
    const transfers = {
      ...emptySalesForm,
      tripType: 'ROUND_TRIP' as const,
      serviceKinds: ['TRANSFER' as const],
      serviceDetails: {
        'TRANSFER-OUTBOUND': { date: '2026-10-01' },
        'TRANSFER-RETURN': { date: '2026-10-08' },
      },
    };
    expect(salesStandaloneServiceDatesValid(transfers)).toBe(true);
    expect(salesTravelDate(transfers)).toBe('2026-10-01');
  });
});

it('persists explicit floating hotel ownership and infers it from a floating ticket', () => {
  const base = {
    ...emptySalesForm,
    serviceKinds: ['HOTEL' as const],
    hotel: { ...emptySalesForm.hotel, floatingPurchase: true },
  };
  expect(
    salesPayload(base).services.find((s) => s.kind === 'HOTEL')?.metadata
      ?.purchaseSupplyType,
  ).toBe('FLOATING');
  expect(
    salesPayload({
      ...base,
      hotel: { ...base.hotel, floatingPurchase: false },
    }).services.find((s) => s.kind === 'HOTEL')?.metadata?.purchaseSupplyType,
  ).toBeUndefined();
  const paired = {
    ...base,
    serviceKinds: ['FLIGHT' as const, 'HOTEL' as const],
    hotel: { ...base.hotel, floatingPurchase: false },
    outboundOffer: {
      id: 'offer',
      supplyType: 'FLOATING',
      departureAt: '2026-10-01T10:00:00Z',
      arrivalAt: '2026-10-01T12:00:00Z',
      carrierName: 'SYNTH',
      serviceNumber: 'TEST',
      originId: 'o',
      destinationId: 'd',
      cabinClassCode: 'ECONOMY',
      version: 1,
    } as never,
  };
  const payload = salesPayload(paired);
  expect(isFloatingSalesContract(payload.services)).toBe(true);
  expect(
    payload.services.find((s) => s.kind === 'FLIGHT')?.metadata
      ?.purchaseSupplyType,
  ).toBe('FLOATING');
  expect(
    salesPayload({
      ...paired,
      outboundOffer: {
        id: 'company',
        supplyType: 'COMPANY',
        departureAt: '2026-10-01T10:00:00Z',
        arrivalAt: '2026-10-01T12:00:00Z',
        carrierName: 'SYNTH',
        serviceNumber: 'TEST',
        originId: 'o',
        destinationId: 'd',
        cabinClassCode: 'ECONOMY',
        version: 1,
      } as never,
    }).services.find((s) => s.kind === 'HOTEL')?.metadata?.purchaseSupplyType,
  ).not.toBe('FLOATING');
});
