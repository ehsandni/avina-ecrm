import { describe, expect, it } from 'vitest';
import {
  packageRoomCode,
  contractPassengerFares,
  type AuthenticatedActor,
  type SalesContractCreateRequest,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import type { DatabaseService } from '../database/database.service';
import type { MasterOrganizationDirectory } from '../master-data/master-organization-directory';
import { PackageTourPricingService } from '../package-pricing/package-tour-pricing.service';
import { SalesAgencyPricing } from '../sales/sales-agency-pricing';
import type { SiteCommerceService } from '../site-commerce/site-commerce.service';
import { AgencyCheckoutPublic } from '../site-commerce/agency-checkout.public';
import {
  agencyHoldTotals,
  agencyRialRooms,
  agencyRoomQuote,
  validSellRates,
  type WebsiteSellRate,
} from '../site-commerce/agency-exchange.public';
import { AgencyBookingPrice } from './agency-booking-price';
import { AgencyCommissionPublic } from './agency-commission.public';

const id = (n: number) =>
  '20000000-0000-4000-8000-' + String(n).padStart(12, '0');
const actor = {
  userId: id(60),
  branchIds: [id(2)],
} as unknown as AuthenticatedActor;
const sign = {
  organizationId: id(5),
  companyId: id(10),
  branchId: id(2),
  signId: id(4),
  role: 'MANAGER',
  username: 'demo0',
  agencyName: 'Test Agency',
  site: 'nss',
  mobile: '09000000000',
  fullName: 'Test Buyer',
};
const money = (amount: string) => ({ amount, currencyCode: 'IRR' });
const db = {
  client: {
    tourDeparture: {
      findFirst: async () => ({ packageId: id(3), priceGroupId: null }),
    },
    packagePricingTourPublishedVersion: {
      findMany: async () => [
        {
          id: id(8),
          priceFields: [],
          commissionMode: 'fixed',
          commissionCurrencyCode: 'IRR',
          commissionAmount: new Prisma.Decimal(100000),
        },
      ],
    },
    b2bCooperation: { findUnique: async () => ({ grade: 'GOLD' }) },
    b2bCommissionRule: {
      findMany: async () => [
        {
          id: id(17),
          version: 1,
          grade: 'GOLD',
          organizationId: null,
          enabled: true,
          validFrom: null,
          validTo: null,
          departureFrom: null,
          departureTo: null,
          destinationId: null,
          tourId: null,
          adult: new Prisma.Decimal(60000),
          childWithBed: new Prisma.Decimal(30000),
          childNoBed: new Prisma.Decimal(50000),
          infant: new Prisma.Decimal(40000),
        },
      ],
    },
  },
} as unknown as DatabaseService;
const directory = {
  agencyReference: async () => ({ id: sign.organizationId, isActive: true }),
} as unknown as MasterOrganizationDirectory;
const commission = new AgencyCommissionPublic(db);
const internal = new SalesAgencyPricing(db, directory, commission);
const two = (child: boolean) =>
  packageRoomCode({
    roomTypeId: id(9),
    adults: 1,
    childAges: child ? [{ min: 2, maxExclusive: 12 }] : [],
    board: 'BB',
  });
const room = {
  publicationId: id(8),
  hotelId: id(6),
  roomTypeName: 'Garden room',
  hotelName: 'Test Hotel',
  checkIn: '2032-11-02',
  checkOut: '2032-11-07',
};
const tour = {
  id: id(12),
  version: 3,
  package: {
    name: 'Example',
    destinationId: id(15),
    transferOutbound: true,
    insuranceId: id(22),
  },
  outbound: {
    id: id(13),
    originId: id(14),
    destinationId: id(15),
    departureAt: '2032-11-02T05:00:00Z',
    arrivalAt: '2032-11-02T08:00:00Z',
    carrierName: 'Test Air',
    serviceNumber: '91',
    cabinClassCode: 'ECONOMY',
    remainingCapacity: 3,
    supplyType: 'CHARTER',
    international: false,
  },
};
const select = {
  productIds: [id(1)],
  birthDates: ['1985-01-01', '2024-01-01'],
  rooms: [
    { publicationId: id(8), roomCode: two(true), passengerIndexes: [0, 1] },
  ],
};
const approved = (rate: string): WebsiteSellRate => ({
  currencyCode: 'EUR',
  quoteCurrencyCode: 'IRR',
  rateType: 'SELL',
  rate,
  validFrom: '2001-01-01T00:00:00.000Z',
  validTo: null,
});
function fixture(childCost = 1000000, rates: WebsiteSellRate[] | null = null) {
  const rooms = [
    { ...room, roomCode: two(false), prices: [money('2000000')] },
    {
      ...room,
      roomCode: two(true),
      prices: [money(String(2000000 + childCost))],
    },
  ];
  if (rates)
    for (const r of rooms)
      r.prices.push({ currencyCode: 'EUR', amount: '25.50' });
  const site = {
    catalog: async () => ({
      data: [
        {
          id: id(1),
          kind: 'tour',
          enabled: true,
          salesStopped: false,
          tour,
          rooms,
          passengerRates: [],
        },
      ],
    }),
  } as unknown as SiteCommerceService;
  return new AgencyBookingPrice(db, site, commission, {
    websiteSellRates: async () => rates ?? [],
  });
}

describe('agency quotes', () => {
  it('quotes the same net in ERP and on the site, applying the base and grade once per person across services', async () => {
    const price = fixture();
    const sale = await price.calculate(sign, select, actor);
    expect(sale.input.services.map((s) => s.kind)).toEqual(
      expect.arrayContaining(['FLIGHT', 'TRANSFER', 'INSURANCE', 'HOTEL']),
    );
    expect(sale.gross).toBe('3000000');
    expect(sale.commission.total).toBe('290000');
    expect(sale.net).toBe('2710000');
    const view = await price.preview(sign, select, actor);
    expect(view.quoteId).toBe(sale.quoteId);
    expect(view.passengers.map((p) => p.commission)).toEqual([
      '160000',
      '130000',
    ]);
    expect(JSON.stringify(view)).not.toMatch(/GOLD|extra|grade/);
    const catalog = [...sale.prices, ...sale.fareContext];
    const fares = contractPassengerFares(sale.input, sale.prices, catalog);
    expect(Object.keys(fares)).toHaveLength(2);
    const service = Object.create(
      PackageTourPricingService.prototype,
    ) as PackageTourPricingService;
    expect(
      await service.assertContractSale(
        sale.input,
        actor,
        sign.branchId,
        catalog,
      ),
    ).toBe(room.hotelId);
    const preview = await internal.calculate(
      sale.input,
      sign.branchId,
      sign.organizationId,
      fares,
      false,
    );
    expect(preview).toEqual(sale.commission);
    const payload = { ...sale.input, agencyPricing: sale.commission };
    expect(
      await internal.calculate(
        payload,
        sign.branchId,
        sign.organizationId,
        fares,
        true,
      ),
    ).toEqual(preview);
    await expect(
      internal.calculate(
        { ...payload, priceComponents: payload.priceComponents.slice(0, 1) },
        sign.branchId,
        sign.organizationId,
        fares,
        true,
      ),
    ).rejects.toThrow();
  });
  it('lists the original mixed prices but refuses to quote with no active approved SELL rate', async () => {
    for (const rates of [
      [],
      [{ ...approved('40000'), validTo: '2002-11-02T00:00:00Z' }],
      [{ ...approved('40000'), validFrom: '2999-01-01T00:00:00Z' }],
      [approved('0')],
      [approved('-1')],
      [{ ...approved('40000'), currencyCode: 'USD' }],
      [{ ...approved('40000'), rateType: 'BUY' } as unknown as WebsiteSellRate],
    ]) {
      const fx = fixture(1000000, rates);
      const catalog = await fx.catalog(sign, actor);
      expect(catalog[0]).toMatchObject({
        rooms: [
          {
            amount: null,
            missingRates: ['EUR'],
            nativePrices: [
              { currencyCode: 'EUR', amount: '25.50' },
              money('2000000'),
            ],
          },
          { amount: null, missingRates: ['EUR'] },
        ],
      });
      await expect(fx.preview(sign, select, actor)).rejects.toThrow('نرخ فروش');
    }
  });
  it('locks the exact mixed fare, rechecks before payment and restores it without fetching a new rate', async () => {
    const rates = [approved('40000')];
    const pricing = fixture(1000000, rates);
    const quote = await pricing.preview(sign, select, actor);
    const sale = await pricing.calculate(sign, select, actor);
    expect(quote.quoteId).toBe(sale.quoteId);
    expect(quote).toMatchObject({
      gross: '4020000',
      commission: '290000',
      net: '3730000',
      exchange: {
        nativeRial: '3000000',
        parts: [
          {
            currencyCode: 'EUR',
            amount: '25.50',
            rate: '40000',
            rial: '1020000',
          },
        ],
      },
    });
    const held = agencyHoldTotals(sale.prices, sale.exchange);
    expect(held).toEqual([money('4020000')]);
    const snapshot = {
      offerIds: [],
      targetId: null,
      birthDates: select.birthDates,
      offers: (sale.input.ticketSelections ?? []).map((leg) => ({
        ...leg,
        id: leg.offerId,
      })),
      frozenPackageSales: sale.prices,
      priceComponents: held,
      agencyExchange: sale.exchange,
    };
    const row = {
      id: id(70),
      status: 'PREPARED',
      expiresAt: new Date(Date.now() + 60_000),
      customerExternalId: 'agency-' + sign.signId,
      quoteSnapshot: snapshot,
    };
    const dbSession = {
      findUnique: async () => row,
      updateMany: async ({
        data,
      }: {
        data: { quoteSnapshot: typeof snapshot };
      }) => {
        row.quoteSnapshot = data.quoteSnapshot;
        return { count: 1 };
      },
    };
    const tx = { websiteCheckoutSession: dbSession };
    const checkout = new AgencyCheckoutPublic(
      { client: tx } as never,
      {
        protect: (value: unknown) => value,
        decrypt: (value: unknown) => value,
      } as never,
      {} as never,
    );
    const key = {
      siteCode: sign.site,
      branchId: sign.branchId,
      externalId: 'example',
    };
    await checkout.freeze(tx as never, key, id(71), sign.signId, sale);
    rates[0] = approved('40000.00001');
    // Rounding can obscure a rate change, but must never reuse the quote.
    const recheck = await pricing.preview(sign, select, actor);
    expect(recheck.net).toBe(quote.net);
    expect(recheck.quoteId).not.toBe(quote.quoteId);
    rates.length = 0;
    for (const [kind, status] of [
      ['WALLET', 'PREPARED'],
      ['DIRECT', 'VERIFIED'],
    ] as const) {
      row.status = status;
      const settled = await checkout.restore(key, id(71), kind);
      expect(settled.net).toBe('3730000');
      expect(settled.prices[0]?.prices).toEqual(held);
      expect(sale.prices[0]?.prices[1]?.currencyCode).toBe('EUR');
      const service = Object.create(
        PackageTourPricingService.prototype,
      ) as PackageTourPricingService;
      expect(
        await service.assertContractSale(
          settled.input,
          actor,
          sign.branchId,
          settled.prices,
        ),
      ).toBe(room.hotelId);
    }
  });
  it('uses exact rial rounding per room, validates the frozen currency totals and blocks expired rates', async () => {
    const sale = await fixture(1000000, [approved('40000')]).calculate(
      sign,
      select,
      actor,
    );
    const selected = [sale.prices[0]!, sale.prices[0]!];
    const quote = agencyRoomQuote(
      selected,
      validSellRates([approved('40001')]),
    );
    expect(quote.amount).toBe('8040052');
    expect(agencyRialRooms(selected, quote.exchange!)[0]!.prices).toEqual([
      money('4020026'),
    ]);
    expect(() =>
      agencyHoldTotals(selected.slice(0, 1), quote.exchange),
    ).toThrow();
    quote.exchange!.parts[0]!.validTo = '2001-02-01T00:00:00.000Z';
    expect(() => agencyHoldTotals(selected, quote.exchange)).toThrow();
    expect(agencyRialRooms(selected, quote.exchange!)[0]!.prices).toEqual([
      money('4020026'),
    ]);
  });
  it('does not pay for an unpriced child or a band without a base', async () => {
    const free = await fixture(0).calculate(sign, select, actor);
    expect(free.commission.total).toBe('160000');
    const noBed = await fixture().calculate(
      sign,
      { ...select, birthDates: ['1985-01-01', '2026-12-01'] },
      actor,
    );
    expect(noBed.input.passengers[1]?.accommodationKind).toBe(
      'CHILD_WITHOUT_BED',
    );
    expect(noBed.commission.total).toBe('160000');
  });
  it('adds the fixed rate once for standalone sales and rejects edited totals', async () => {
    const input = (amount: string): SalesContractCreateRequest => ({
      departureDate: '2032-11-02',
      originId: id(20),
      destinationId: id(15),
      tripType: 'ONE_WAY',
      customerId: id(7),
      passengers: [
        {
          customerId: id(11),
          birthDate: '1990-01-01',
          displayNameSnapshot: 'Passenger',
          serviceClientKeys: ['a', 'b'],
        },
      ],
      services: [
        {
          kind: 'VISA',
          clientKey: 'a',
          titleSnapshot: 'Visa',
          metadata: {
            passengerPackagePricingVersion: 1,
            passengerTotalPricesV1: JSON.stringify({
              [id(11)]: [money('700000')],
            }),
            passengerDeductionsV1: JSON.stringify({
              [id(11)]: { commission: money(amount) },
            }),
          },
        },
        {
          kind: 'OTHER',
          clientKey: 'b',
          titleSnapshot: 'Trip service',
          metadata: { passengerPackagePricingVersion: 1 },
        },
      ],
      priceComponents: [
        { ...money('540000'), type: 'BASE', title: 'Net amount' },
      ],
    });
    const result = await internal.calculate(
      input('100000'),
      sign.branchId,
      sign.organizationId,
      undefined,
      false,
    );
    expect(result?.total).toBe('160000');
    const submit = (value: string) =>
      internal.calculate(
        { ...input(value), agencyPricing: result! },
        sign.branchId,
        sign.organizationId,
        undefined,
        true,
      );
    expect(await submit('160000')).toEqual(result);
    await expect(submit('159000')).rejects.toThrow();
  });
});
