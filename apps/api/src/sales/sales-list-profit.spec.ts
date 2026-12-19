import { describe, expect, it, vi } from 'vitest';
import {
  packageRoomCode,
  type SalesContractDetail,
  type ReservationIntakeV1,
  type AuthenticatedActor,
} from '@nora/contracts';
import { SalesProfitService } from './sales-profit.service';
import { compareProfit } from './compare-profit';
import { contractProfit } from './sales-profit';
import {
  listProfit,
  SalesListProfitService,
} from './sales-list-profit.service';
import {
  contractRoomQuote,
  publishedHotelCosts,
} from '../package-pricing/contract-hotel-cost';
import { contractInsuranceCosts } from '../reservations/insurance/contract-insurance-costs';
import { PackageTourPricingService } from '../package-pricing/package-tour-pricing.service';
import { ReservationsPublicService } from '../reservations/reservations-public.service';

const usd = (amount: string) => ({ currencyCode: 'USD', amount });
const tour = {
  id: 'c1',
  branchId: 'b1',
  status: 'CONFIRMED',
  departureDate: '2026-03-01',
  returnNotBefore: '2026-03-07',
  servicesDetail: ['FLIGHT', 'HOTEL', 'TRANSFER', 'INSURANCE'].map((kind) => ({
    kind,
    clientKey: kind,
    referenceId: 'plan',
    titleSnapshot: kind,
  })),
  passengersDetail: [
    {
      ageCategory: 'ADT',
      customerId: 'adult',
      birthDate: '1999-03-01',
      serviceClientKeys: ['FLIGHT', 'HOTEL', 'TRANSFER', 'INSURANCE'],
    },
  ],
  priceComponents: [
    { type: 'BASE', ...usd('210') },
    { type: 'DISCOUNT', ...usd('10') },
  ],
  ticketSelections: [
    {
      serviceClientKey: 'FLIGHT',
      offerId: 'offer',
      direction: 'OUTBOUND',
      departureAt: '2026-03-01T10:00:00Z',
      arrivalAt: '2026-03-01T14:00:00Z',
    },
  ],
  hotelSelection: {
    serviceClientKey: 'HOTEL',
    hotelId: 'hotel',
    checkOutDate: '2026-03-07',
    rooms: [{ roomTypeId: 'room' }],
  },
} as unknown as SalesContractDetail;
const flight = {
  ...tour,
  servicesDetail: tour.servicesDetail.slice(0, 1),
  hotelSelection: null,
};
const ticket = {
  id: 'finance',
  offerId: 'offer',
  supplyType: 'COMPANY',
  unitCost: '50',
  adultUnitCost: '50',
  childUnitCost: '25',
  currencyCode: 'USD',
};
const intake = (...purchases: [string, string][]) =>
  ({
    servicePurchases: purchases.map(([key, amount]) => ({
      id: key,
      serviceClientKey: key,
      coveredServiceClientKeys: [key],
      ...usd(amount),
    })),
  }) as unknown as ReservationIntakeV1;
const plan = {
  plans: [
    {
      masterPlanId: 'plan',
      rates: [{ minDays: 7, maxDays: 7, minAge: 27, maxAge: 27, ...usd('5') }],
    },
  ],
};
const issued = { id: 'policy', customerId: 'adult', ...usd('6') };
describe('sales list margins', () => {
  it('makes flight-only forecast identical to settled or unsettled recorded costs for both supply paths', () => {
    expect(listProfit(flight, contractProfit(flight, null, []))).toEqual({
      actual: null,
      forecast: null,
    });
    const charter = contractProfit(flight, null, [ticket]);
    expect(listProfit(flight, charter)).toEqual({
      actual: [usd('150')],
      forecast: [usd('150')],
    });
    for (const [amount, profit] of [
      ['200', '0'],
      ['211.1234', '-11.1234'],
    ] as const) {
      const floating = contractProfit(flight, intake(['FLIGHT', amount]), []);
      expect(listProfit(flight, floating)).toEqual({
        actual: [usd(profit)],
        forecast: [usd(profit)],
      });
    }
  });
  it('uses the original transfer-inclusive hotel purchase until and after all invoices arrive', () => {
    const policies = contractInsuranceCosts(tour, plan as never, [issued]);
    for (const booking of [
      null,
      intake(['HOTEL', '100']),
      intake(['TRANSFER', '12']),
    ]) {
      const actual = contractProfit(tour, booking, [ticket], [], policies);
      expect(listProfit(tour, actual, [usd('80')], policies)).toEqual({
        forecast: [usd('65')],
        actual: null,
      });
    }
    const actual = contractProfit(
      tour,
      intake(['HOTEL', '100'], ['TRANSFER', '12']),
      [ticket],
      [],
      policies,
    );
    expect(listProfit(tour, actual, [usd('80')], policies)).toEqual({
      forecast: [usd('65')],
      actual: [usd('32')],
    });
    expect(listProfit(tour, actual, undefined, policies)).toEqual({
      forecast: null,
      actual: [usd('32')],
    });
  });
  it('requires all allocated policies, ignores age surcharges as extra services, never double-charges manual insurance', () => {
    const two = {
      ...tour,
      passengersDetail: [
        ...tour.passengersDetail,
        {
          ...tour.passengersDetail[0]!,
          customerId: 'second',
          serviceClientKeys: ['INSURANCE'],
        },
      ],
      servicesDetail: [
        ...tour.servicesDetail,
        {
          ...tour.servicesDetail[3]!,
          clientKey: 'surcharge',
          metadata: { insuranceAgeSurcharge: true },
        },
      ],
    };
    const policies = contractInsuranceCosts(two, plan as never, [issued]);
    const actual = contractProfit(
      two,
      intake(['HOTEL', '100'], ['TRANSFER', '12']),
      [ticket],
      [],
      policies,
    );
    expect(listProfit(two, actual, [usd('80')], policies)).toEqual({
      forecast: [usd('60')],
      actual: null,
    });
    const all = contractInsuranceCosts(two, plan as never, [
      issued,
      { ...issued, customerId: 'second', id: '2' },
    ]);
    const manual = contractProfit(
      two,
      intake(['HOTEL', '100'], ['TRANSFER', '12'], ['INSURANCE', '9']),
      [ticket],
      [],
      all,
    );
    expect(listProfit(two, manual, [usd('80')], all).actual).toEqual([
      usd('29'),
    ]);
  });
  it('never counts unknown tickets or another unpriced service as zero and never nets currencies', () => {
    const booked = intake(['INSURANCE', '4']);
    expect(
      listProfit(tour, contractProfit(tour, booked, []), [usd('90')]).forecast,
    ).toBeNull();
    const visa = {
      ...tour,
      servicesDetail: [
        ...tour.servicesDetail,
        { kind: 'VISA' as const, clientKey: 'visa', titleSnapshot: 'visa' },
      ],
    };
    expect(
      listProfit(visa, contractProfit(visa, booked, [ticket]), [usd('90')])
        .forecast,
    ).toEqual([usd('56')]);
    const extra = {
      ...tour,
      servicesDetail: [
        ...tour.servicesDetail,
        { kind: 'OTHER' as const, clientKey: 'extra', titleSnapshot: 'Extra' },
      ],
    };
    expect(
      listProfit(extra, contractProfit(extra, booked, [ticket]), [usd('90')])
        .forecast,
    ).toBeNull();
    expect(
      listProfit(tour, contractProfit(tour, booked, [ticket]), [
        { currencyCode: 'EUR', amount: '90' },
      ]).forecast,
    ).toEqual([usd('146'), { currencyCode: 'EUR', amount: '-90' }]);
  });
  it('reads only authorized branches and batches offers without returning cost evidence', async () => {
    const contexts = vi.fn(async () => new Map());
    const costs = vi.fn(async () => ({
      costs: [ticket],
      companyIds: ['offer'],
    }));
    const reader = new SalesListProfitService(
      {
        contractPurchaseContexts: contexts,
        insuranceCosts: async () => new Map(),
      } as never,
      {
        recordedCostContext: costs,
      } as never,
      { contractHotelCosts: async () => new Map() } as never,
    );
    const actor = (permissions: string[]) =>
      ({ branchIds: ['b1'], permissions }) as unknown as AuthenticatedActor;
    const rows = [
      flight,
      { ...flight, id: 'c2' },
      { ...flight, id: 'cancel', status: 'CANCELLED' as const },
      { ...flight, id: 'c3', branchId: 'b2' },
    ];
    expect(
      (
        await reader.forPage(
          rows,
          actor(['sales.contracts.read.all', 'documents.finance.read']),
        )
      ).size,
    ).toBe(0);
    expect(contexts).not.toHaveBeenCalled();
    for (const permission of ['finance.read', 'finance.journal.read']) {
      const result = await reader.forPage(rows, actor([permission]));
      expect([...result.keys()]).toEqual(['c1', 'c2']);
      expect(result.get('c1')).toEqual({
        actual: [usd('150')],
        forecast: [usd('150')],
      });
    }
    expect(contexts).toHaveBeenCalledWith(['c1', 'c2'], 'b1');
    expect(costs).toHaveBeenCalledTimes(2);
    expect(costs).toHaveBeenCalledWith(['offer'], 'b1');
  });
  it('uses only live issued insurance for actual costs and reads the matching branch tariff', async () => {
    const findMany = vi.fn(async () => [{ ...issued, contractId: tour.id }]);
    const reader = new ReservationsPublicService(
      {
        client: {
          reservationInsurancePolicy: { findMany },
          masterCity: {
            findMany: async () => [{ id: 'city', countryId: 'country' }],
          },
        },
      } as never,
      undefined,
      undefined,
      undefined,
      {
        automationConfig: async () => ({
          countries: [{ ...plan, countryId: 'country', active: true }],
        }),
      } as never,
    );
    const insurance = await reader.insuranceCosts(
      [{ ...tour, destinationId: 'city' }],
      'b1',
    );
    expect(insurance.get(tour.id)?.get('INSURANCE')?.quoted).toEqual([
      usd('5'),
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          contract: { branchId: 'b1' },
          sandbox: false,
          status: 'ISSUED',
          cancelledAt: null,
        }),
      }),
    );
  });
});
it('carries forward older costs per contract and currency without reusing superseded amounts', async () => {
  const purchase = (id: string, amount: string) => ({
    id,
    amount,
    serviceClientKey: 'FLIGHT',
    coveredServiceClientKeys: ['FLIGHT'],
    currencyCode: 'USD',
    serviceTitleSnapshot: 'Ticket',
    serviceKind: 'FLIGHT',
  });
  const row = {
    contractId: 'a',
    contractVersion: 3,
    snapshot: {},
    workflowRevisions: [],
    hotelPurchases: [usd('20')],
    servicePurchases: [purchase('new', '10')],
  };
  const findMany = vi.fn(async () => [
    row,
    { ...row, contractId: 'b', servicePurchases: [] },
    {
      ...row,
      contractVersion: 1,
      hotelPurchases: [usd('30'), { currencyCode: 'EUR', amount: '7' }],
      servicePurchases: [purchase('old', '33')],
    },
  ]);
  const reservations = new ReservationsPublicService({
    client: { reservationIntake: { findMany } },
  } as never);
  const contexts = await reservations.contractPurchaseContexts(
    ['a', 'b'],
    'branch',
  );
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { branchId: 'branch', contractId: { in: ['a', 'b'] } },
    }),
  );
  expect(contexts.get('a')?.hotelPurchases).toEqual([
    usd('20'),
    { currencyCode: 'EUR', amount: '7' },
  ]);
  expect(contexts.get('a')?.servicePurchases?.map((p) => p.id)).toEqual([
    'new',
  ]);
  expect(contexts.get('b')?.servicePurchases).toEqual([]);
});

describe('frozen hotel costs', () => {
  const publicationId = 'd97cb334-ab38-42aa-984d-655ec54aeacc';
  const identity = {
    roomTypeId: 'room',
    adults: 2,
    board: 'BB',
    childAges: [],
  };
  const roomCode = packageRoomCode(identity);
  const ref = { publicationId, roomCode };
  const sale = { tourDepartureId: 'tour', items: [ref, ref] };
  const room = {
    hotelRate: { hotelId: 'hotel' },
    roomCode,
    hotelPurchase: '42.1234',
    currencyCode: 'USD',
  };
  const publication = {
    id: publicationId,
    draft: { tourDepartureId: 'tour' },
    roomPrices: [room],
    hotelCombinations: null,
  };
  it('reads exactly the booked publication once and charges each room once', async () => {
    const findMany = vi.fn(async () => [publication]);
    const reader = new PackageTourPricingService(
      { client: { packagePricingTourPublishedVersion: { findMany } } } as never,
      {} as never,
    );
    const record = {
      ...tour,
      servicesDetail: [
        {
          ...tour.servicesDetail[0]!,
          metadata: {
            packagePublishedSale: JSON.stringify(sale),
            tourDepartureId: 'tour',
          },
        },
      ],
      hotelSelection: {
        ...tour.hotelSelection!,
        rooms: [
          tour.hotelSelection!.rooms![0]!,
          tour.hotelSelection!.rooms![0]!,
        ],
      },
    };
    expect(contractRoomQuote(tour)).toBeNull();
    expect((await reader.contractHotelCosts([record], 'b1')).get('c1')).toEqual(
      [usd('42.1234'), usd('42.1234')],
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: [publicationId] }, draft: { branchId: 'b1' } },
      }),
    );
  });
  it('keeps a combined stay as one price, rejects foreign tours, missing rooms and mixed hotels', () => {
    const code = JSON.stringify({ combined: 1, id: 'a', identity: roomCode });
    const quote = {
      ...sale,
      items: [{ ...ref, roomCode: code }],
      hotelIds: ['hotel', 'next'],
    };
    const map = new Map([
      [
        publicationId,
        {
          ...publication,
          hotelCombinations: [
            {
              roomCode: code,
              stays: quote.hotelIds.map((hotelId) => ({ hotelId })),
              purchase: [usd('80')],
            },
          ],
        },
      ],
    ]);
    expect(publishedHotelCosts(quote, map)).toEqual([usd('80')]);
    expect(
      publishedHotelCosts({ ...quote, tourDepartureId: 'other' }, map),
    ).toBeNull();
    expect(
      publishedHotelCosts({ ...quote, hotelIds: ['other', 'next'] }, map),
    ).toBeNull();
    expect(publishedHotelCosts(quote, new Map())).toBeNull();
  });
  it('adds a published child supplement to the double exactly once', () => {
    const child = {
      ...identity,
      board: 'BB · کودک با تخت',
      childAges: [{ min: 2, maxExclusive: 12 }],
    };
    const quote = {
      ...sale,
      items: [{ ...ref, roomCode: packageRoomCode(child) }],
      hotelIds: ['hotel'],
    };
    const map = new Map([
      [
        publicationId,
        {
          ...publication,
          roomPrices: [
            room,
            {
              ...room,
              roomCode: packageRoomCode({ ...child, adults: 0 }),
              hotelPurchase: '8',
            },
          ],
        },
      ],
    ]);
    expect(publishedHotelCosts(quote, map)).toEqual([usd('42.1234'), usd('8')]);
  });
});

describe('finance contract profit comparison', () => {
  const cutoff = new Date('2026-01-15T10:00:00Z');
  const actor = {
    permissions: ['finance.read'],
    branchIds: ['b1'],
  } as unknown as AuthenticatedActor;
  const recordedCostContext = vi.fn(async () => ({
    originalCosts: [ticket],
    costs: [{ ...ticket, unitCost: '45' }],
    companyIds: ['offer'],
  }));
  const insuranceCosts = vi.fn(
    async () =>
      new Map([
        [tour.id, contractInsuranceCosts(tour, plan as never, [issued], false)],
      ]),
  );
  const read = async (purchase: ReservationIntakeV1 | null) =>
    (
      await new SalesProfitService(
        {
          detailForProfit: async () => ({
            data: {
              ...tour,
              createdAt: '2026-01-01',
              confirmedAt: cutoff.toISOString(),
            },
          }),
        } as never,
        {
          contractPurchaseContext: async () => purchase,
          insuranceCosts,
        } as never,
        { recordedCostContext } as never,
        {
          contractHotelCosts: async () => new Map([[tour.id, [usd('80')]]]),
        } as never,
      ).detail(tour.id, actor)
    ).data;

  it('keeps the original margin before and after a cheaper reservation and ticket revision', async () => {
    const pending = await read(null);
    expect(recordedCostContext).toHaveBeenCalledWith(['offer'], 'b1', cutoff);
    expect(insuranceCosts).toHaveBeenCalledWith(
      expect.any(Array),
      'b1',
      cutoff,
    );
    expect(pending.totals[0]).toMatchObject({
      salesAmount: '200',
      profitAmount: null,
      comparison: {
        initialPurchaseAmount: '135',
        initialProfitAmount: '65',
        initialMarginPercent: '32.5',
        actualMarginPercent: null,
        profitDifference: null,
      },
    });
    const result = await read(intake(['HOTEL', '55'], ['TRANSFER', '5']));
    expect(result.totals[0]).toMatchObject({
      purchaseAmount: '111',
      profitAmount: '89',
      comparison: {
        initialProfitAmount: '65',
        actualMarginPercent: '44.5',
        profitDifference: '24',
      },
    });
  });
  it('never substitutes an issued premium for an unknown original tariff', () => {
    const policy = contractInsuranceCosts(tour, undefined, [issued], false).get(
      'INSURANCE',
    );
    expect(policy?.issued).toHaveLength(1);
    expect(policy?.quoted).toEqual([]);
  });
  it('keeps losses, large values and cost-only currencies separate and refuses undefined margins', () => {
    const result = compareProfit(
      {
        ...contractProfit(flight, null, [ticket]),
        totals: [
          {
            currencyCode: 'USD',
            salesAmount: '32',
            purchaseAmount: '33',
            profitAmount: '-1',
          },
          {
            currencyCode: 'IRR',
            salesAmount: '9007199254740993.0001',
            purchaseAmount: '0',
            profitAmount: '9007199254740993.0001',
          },
        ],
      },
      [
        usd('1'),
        { currencyCode: 'EUR', amount: '-4' },
        { currencyCode: 'IRR', amount: '9007199254740993' },
      ],
    );
    expect(result.totals[0]?.comparison).toMatchObject({
      initialMarginPercent: '3.13',
      actualMarginPercent: '-3.13',
      profitDifference: '-2',
    });
    expect(result.totals[1]?.comparison?.profitDifference).toBe('0.0001');
    expect(result.totals[2]).toMatchObject({
      currencyCode: 'EUR',
      comparison: {
        initialPurchaseAmount: '4',
        initialMarginPercent: null,
        actualMarginPercent: null,
      },
    });
    expect(compareProfit(result, null).totals[0]?.comparison).toMatchObject({
      initialProfitAmount: null,
      profitDifference: null,
      actualMarginPercent: '-3.13',
    });
  });
});
