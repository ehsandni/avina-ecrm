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
function fixture(childCost = 1000000) {
  const rooms = [
    { ...room, roomCode: two(false), prices: [money('2000000')] },
    {
      ...room,
      roomCode: two(true),
      prices: [money(String(2000000 + childCost))],
    },
  ];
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
  return new AgencyBookingPrice(db, site, commission);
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
