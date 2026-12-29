import { randomUUID, randomInt, createHmac } from 'node:crypto';
import {
  VerifiedGatewayReceiptPublic,
  gatewayProofMessage,
  type VerifiedGatewayProof,
} from '../finance/payments/verified-gateway-receipt.public';
import { sendAgencyCode } from './agency-otp';
vi.mock('./agency-otp', () => ({ sendAgencyCode: vi.fn() }));
import { vi, beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createDatabaseClient } from '@nora/database';
import type { AuthenticatedActor } from '@nora/contracts';
import { MasterOrganizationDirectory } from '../master-data/master-organization-directory';
import { siteContractIssuer } from '../site-commerce/site-commerce.policy';
import { AgencyCooperationService } from './agency-cooperation.service';
import { AgencySignService } from './agency-sign.service';
import { AgencyRequestsService } from './agency-requests.service';
import { AgencyWalletService } from './agency-wallet.service';
import { postWallet } from './agency-wallet.public';
import { AgencyCommissionPublic } from './agency-commission.public';

import { TicketPublicService } from '../ticket-catalog/ticket-public.service';
import { CheckoutTicketCapacity } from '../ticket-catalog/checkout-ticket-capacity';
import { ProcurementPublicService } from '../procurement/procurement-public.service';
import { SalesBuyerContactCrypto } from '../sales/sales-buyer-contact.crypto';
import { SalesService } from '../sales/sales.service';
import { SalesRepository } from '../sales/sales.repository';
import { SalesTicketsPublicAdapter } from '../sales/sales.adapters';
import { reverseAgencyWalletPayment } from '../sales/agency-receipt.public';
import { WebsiteCheckoutHoldsService } from '../site-commerce/website-checkout-holds.service';
import { AgencyCheckoutPublic } from '../site-commerce/agency-checkout.public';
import { AgencyBookingService } from './agency-booking.service';
import { AgencyBookingPrice } from './agency-booking-price';
import type { AgencyPrincipal } from './agency-sign.service';
import { cancelAgencyOrder } from './agency-wallet.public';
const url = process.env.AGENCY_TEST_DATABASE_URL;
describe.skipIf(!url)(
  'agency sign, commission and company-specific wallet on isolated PostgreSQL',
  () => {
    let db: ReturnType<typeof createDatabaseClient>,
      signs: AgencySignService,
      requests: AgencyRequestsService,
      coop: AgencyCooperationService,
      ledger: AgencyWalletService,
      companyId: string,
      otherId: string;
    const branch = randomUUID(),
      organizationId = randomUUID(),
      userId = randomUUID();
    const base = 'qa' + randomUUID().replaceAll('-', '') + 's';
    const password = '12345';
    const mobile = '09' + randomInt(100000000, 990000000);
    const admin = {
      userId,
      branchIds: [branch],
      permissions: [
        'b2b.agency.read',
        'b2b.agency.manage',
        'b2b.credit.read',
        'b2b.credit.manage',
        'b2b.rate.manage',
      ],
    } as unknown as AuthenticatedActor;
    const other = { ...admin, userId: randomUUID() };
    const previous = process.env.SITE_COMMERCE_BINDINGS;
    const previousGateway = process.env.SITE_GATEWAY_SETTLEMENTS;
    const secret = randomUUID() + randomUUID();
    const terminalId = '123450';
    function proof(
      externalId: string,
      amount: string,
      bankReference: string = randomUUID(),
    ) {
      const result: VerifiedGatewayProof = {
        version: 1,
        provider: 'SAMAN',
        terminalId,
        reference: randomUUID(),
        bankReference,
        amount,
        currencyCode: 'IRR',
        verifiedAt: new Date().toISOString(),
        signature: '',
      };
      return {
        ...result,
        signature: createHmac('sha256', secret)
          .update(gatewayProofMessage('nss', externalId, result))
          .digest('hex'),
      };
    }
    const accounts = {
      nss: { userId, branchId: branch },
      'jahan-bastan': { userId: other.userId, branchId: branch },
    };
    beforeAll(async () => {
      if (
        !url ||
        !['127.0.0.1', 'localhost'].includes(new URL(url).hostname) ||
        !new URL(url).pathname.startsWith('/rubi_agency_test_')
      )
        throw Error('Requires isolated synthetic PostgreSQL');
      process.env.SITE_COMMERCE_BINDINGS = JSON.stringify(accounts);
      db = createDatabaseClient(url);
      await db.user.create({
        data: {
          id: userId,
          username: 'qa-' + userId,
          passwordHash: 'NO-LOGIN',
          displayName: 'Sales simulation',
        },
      });
      await db.branch.create({
        data: { id: branch, code: 'Q' + branch, name: 'Synthetic' },
      });
      await db.masterOrganization.create({
        data: {
          id: organizationId,
          displayName: base,
          legalName: base,
          code: organizationId.slice(0, 20),
          createdByUserId: userId,
          updatedByUserId: userId,
          roles: { create: { roleCode: 'AGENCY', assignedByUserId: userId } },
        },
      });
      const entities = await db.legalEntity.findMany({
        where: { isActive: true },
      });
      companyId = entities.find(
        (e) => e.code === siteContractIssuer('nss'),
      )!.id;
      otherId = entities.find(
        (e) => e.code === siteContractIssuer('jahan-bastan'),
      )!.id;
      const service = { client: db } as never;
      coop = new AgencyCooperationService(
        service,
        new MasterOrganizationDirectory(service),
        { selectable: async () => ({ data: entities }) } as never,
      );
      signs = new AgencySignService(service, coop);
      requests = new AgencyRequestsService(service, signs);
      const account = await db.financeSettlementAccount.create({
        data: {
          branchId: branch,
          kind: 'BANK',
          currencyCode: 'IRR',
          title: base,
          createdByUserId: userId,
        },
      });
      process.env.SITE_GATEWAY_SETTLEMENTS = JSON.stringify({
        nss: {
          userId,
          branchId: branch,
          terminalId,
          secret,
          accountId: account.id,
        },
      });
      ledger = new AgencyWalletService(
        service,
        new VerifiedGatewayReceiptPublic(service),
      );
      const page = await coop.directory([organizationId], branch, admin);
      expect(page.agencies[0]).toMatchObject({
        grade: 'NORMAL',
        accountCount: 0,
        version: 0,
      });
      await coop.save(
        organizationId,
        {
          companyIds: [companyId, otherId],
          grade: 'CUSTOM',
          usernameBase: base,
          version: 0,
        },
        branch,
        admin,
      );
      await coop.saveRule(
        undefined,
        {
          organizationId,
          grade: 'CUSTOM',
          adult: '120',
          childWithBed: '80',
          childNoBed: '50',
          infant: '10',
          enabled: true,
          version: 0,
          destinationId: null,
          tourId: null,
          validFrom: null,
          validTo: null,
          departureFrom: null,
          departureTo: null,
        },
        branch,
        admin,
      );
    }, 30000);
    afterAll(async () => {
      if (previous === undefined) delete process.env.SITE_COMMERCE_BINDINGS;
      else process.env.SITE_COMMERCE_BINDINGS = previous;
      if (previousGateway === undefined)
        delete process.env.SITE_GATEWAY_SETTLEMENTS;
      else process.env.SITE_GATEWAY_SETTLEMENTS = previousGateway;
      await db?.$disconnect();
    });
    it('only ERP can issue a staff sign, activation is single-use, login is shared and sessions are not', async () => {
      const manager = await signs.create(
        organizationId,
        { role: 'MANAGER', fullName: 'مدیر آزمون', mobile },
        branch,
        admin,
      );
      expect(manager.sign.username).toBe(base + '0');
      expect(manager.links).toHaveLength(2);
      const token = manager.links[0]!.url.split('#activate=')[1]!;
      expect(Date.parse(manager.expiresAt) - Date.now()).toBeLessThanOrEqual(
        900000,
      );
      expect(await signs.invitation('nss', token, admin)).toEqual({
        username: base + '0',
      });
      await expect(
        signs.activate('nss', { password, token, code: '000000' }, admin),
      ).rejects.toThrow();
      await signs.sendCode('nss', token, admin);
      expect(sendAgencyCode).toHaveBeenCalledWith(
        mobile,
        expect.stringMatching(/^[0-9]{6}$/),
      );
      const code = vi.mocked(sendAgencyCode).mock.calls[0]![1];
      await expect(
        signs.activate('nss', { password, token, code: '000000' }, admin),
      ).rejects.toThrow();
      await expect(
        signs.login('nss', { identity: mobile, password }, admin),
      ).rejects.toThrow();
      await expect(signs.sendCode('nss', token, admin)).rejects.toThrow();
      await expect(
        signs.activate('nss', { password: '1234', token, code }, admin),
      ).rejects.toThrow();
      const session = await signs.activate(
        'nss',
        { password, token, code },
        admin,
      );
      expect((await signs.current('nss', session.token, admin)).companyId).toBe(
        companyId,
      );
      await expect(
        signs.current('jahan-bastan', session.token, other),
      ).rejects.toThrow();
      await expect(
        signs.activate('nss', { password, token, code }, admin),
      ).rejects.toThrow();
      const [n, j] = await Promise.all([
        signs.login('nss', { identity: base + '0', password }, admin),
        signs.login(
          'jahan-bastan',
          { identity: '+98' + mobile.slice(1), password },
          other,
        ),
      ]);
      const user = await signs.current('nss', n.token, admin);
      expect(user.companyId).toBe(companyId);
      expect(user).not.toHaveProperty('grade');
      expect(
        (await signs.current('jahan-bastan', j.token, other)).companyId,
      ).toBe(otherId);
      await expect(
        signs.current('jahan-bastan', n.token, other),
      ).rejects.toThrow();
      const staff = '09' + (Number(mobile.slice(2)) + 1);
      await requests.open(
        'nss',
        {
          fullName: 'کانتر آزمایشی',
          requestedRole: 'SALES',
          mobile: staff,
          note: 'درخواست ساین',
        },
        admin,
        user,
      );
      expect(await db.b2bAgencySign.count({ where: { organizationId } })).toBe(
        1,
      );
      const pending = await db.b2bAgencyRequest.findFirstOrThrow({
        where: { organizationId },
      });
      await requests.resolve(
        pending.id,
        { decision: 'APPROVED' },
        branch,
        admin,
      );
      await expect(
        requests.resolve(pending.id, { decision: 'APPROVED' }, branch, admin),
      ).rejects.toThrow();
      expect(
        (await db.b2bAgencySign.findUniqueOrThrow({ where: { mobile: staff } }))
          .username,
      ).toBe(base + '1');
      const current = await db.b2bAgencySign.findUniqueOrThrow({
        where: { mobile },
      });
      await signs.change(
        organizationId,
        current.id,
        {
          action: 'PASSWORD',
          version: current.version,
          password: password + 'Aa!567',
        },
        branch,
        admin,
      );
      await expect(signs.current('nss', n.token, admin)).rejects.toThrow();
      await expect(
        signs.current('jahan-bastan', j.token, other),
      ).rejects.toThrow();
      await expect(
        signs.login('nss', { identity: mobile, password }, admin),
      ).rejects.toThrow();
      await expect(
        signs.login(
          'nss',
          { identity: mobile, password: password + 'Aa!567' },
          admin,
        ),
      ).resolves.toHaveProperty('expiresAt');
    }, 30000);
    it('caps concurrent spend, uses online funds first, restores both sources exactly once and keeps companies separate', async () => {
      const sign = await db.b2bAgencySign.create({
        data: {
          organizationId,
          username: base + '99',
          role: 'MANAGER',
          fullName: 'کیف پول آزمایشی',
          mobile: '09' + randomInt(100000000, 990000000),
        },
      });
      const newOrder = (kind: string, amount: string) =>
        db.b2bAgencyOrder.create({
          data: {
            organizationId,
            companyId,
            site: 'nss',
            signId: sign.id,
            externalId: randomUUID(),
            amount,
            fingerprint: 'a'.repeat(64),
            kind,
            status: 'PAID',
          },
        });
      const grant = {
        amount: '150',
        companyId,
        note: 'آزمون اعتبار',
        key: randomUUID(),
      };
      await ledger.grant(organizationId, grant, branch, admin);
      await ledger.grant(organizationId, grant, branch, admin);
      await expect(
        ledger.grant(
          organizationId,
          { ...grant, amount: '151' },
          branch,
          admin,
        ),
      ).rejects.toThrow();
      const move = (
        kind: 'TOPUP' | 'REFUND' | 'SPEND',
        order: { id: string; amount: { toFixed(n: number): string } },
      ) =>
        db.$transaction((tx) =>
          postWallet(tx, {
            kind,
            organizationId,
            companyId,
            actorUserId: userId,
            amount: order.amount.toFixed(0),
            orderId: order.id,
            note: 'simulation',
          }),
        );
      const topup = await newOrder('TOPUP', '200');
      await move('TOPUP', topup);
      await move('TOPUP', topup);
      const orders = await Promise.all([
        newOrder('WALLET', '300'),
        newOrder('WALLET', '300'),
      ]);
      const results = await Promise.allSettled(
        orders.map((o) => move('SPEND', o)),
      );
      expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
      const paid = orders[results.findIndex((r) => r.status === 'fulfilled')]!;
      await move('SPEND', paid);
      expect(await ledger.ledger(organizationId, companyId)).toMatchObject({
        onlineBalance: '0',
        manualBalance: '50',
        spent: '300',
      });
      expect((await ledger.ledger(organizationId, otherId)).balance).toBe('0');
      await move('REFUND', paid);
      await move('REFUND', paid);
      expect(await ledger.ledger(organizationId, companyId)).toMatchObject({
        balance: '350',
        manualBalance: '150',
        onlineBalance: '200',
        spent: '0',
        entries: expect.any(Array),
      });
      expect(
        (await ledger.ledger(organizationId, companyId)).entries,
      ).toHaveLength(4);
    }, 20000);
    it('honors an agency-specific fixed rule only when the passenger has a base', async () => {
      const calc = new AgencyCommissionPublic({ client: db } as never);
      const result = await calc.quote(
        organizationId,
        { departure: '2027-01-03' },
        [
          { passengerIndex: 0, band: 'adult', base: '1000', priced: true },
          { passengerIndex: 1, band: 'childNoBed', base: '0', priced: true },
        ],
      );
      expect(result.total).toBe('1120');
      expect(result.lines).toHaveLength(1);
    });
    it('uses the held seat once, records the net contract and voids the credit receipt on cancellation', async () => {
      const service = { client: db } as never;
      const tickets = new TicketPublicService(
        service,
        new ProcurementPublicService(service),
      );
      const actor: AuthenticatedActor = {
        ...admin,
        permissions: [
          ...admin.permissions,
          'ticket_catalog.manage',
          'ticket_catalog.read',
          'sales.contracts.create',
          'sales.contracts.confirm',
          'sales.reservation_request.create',
        ],
      };
      const id = (
        await tickets.publish(
          {
            originId: randomUUID(),
            destinationId: randomUUID(),
            departureAt: '2034-01-03T08:00:00Z',
            arrivalAt: '2034-01-03T11:00:00Z',
            carrierName: 'Synthetic QA',
            serviceNumber: '9760',
            cabinClassCode: 'ECONOMY',
            totalCapacity: 4,
            supplyType: 'COMPANY',
          },
          actor,
          branch,
          'ticket-catalog:qa-' + randomUUID(),
        )
      ).data.id;
      const pub = await db.websitePublication.create({
        data: {
          branchId: branch,
          kind: 'ticket',
          resourceId: id,
          siteCode: 'nss',
          enabled: true,
          salesStopped: false,
        },
      });
      const target = await db.ticketSalePriceTarget.create({
        data: {
          branchId: branch,
          code: randomUUID(),
          name: base,
          createdByUserId: userId,
        },
      });
      const delivery = { branchId: branch, salePriceTargetId: target.id };
      await db.websiteCatalogDelivery.upsert({
        where: { siteCode: 'nss' },
        create: { siteCode: 'nss', ...delivery },
        update: delivery,
      });
      const stamp = {
        offerId: id,
        revision: 1,
        actorUserId: userId,
        commandKey: randomUUID(),
        fingerprint: 'a'.repeat(64),
        salePriceTargetId: target.id,
      };
      await db.ticketOfferStandaloneSalePrice.create({
        data: {
          ...stamp,
          salePriceTargetId: null,
          currencyCode: 'IRR',
          amount: 10000000,
        },
      });
      await db.ticketSaleCommissionRevision.create({
        data: { ...stamp, percent: 10, scopeKey: randomUUID() },
      });
      const sign = await db.b2bAgencySign.create({
        data: {
          organizationId,
          username: base + '98',
          role: 'MANAGER',
          fullName: 'مدیر آزمون',
          mobile: '09' + randomInt(100000000, 990000000),
        },
      });
      const principal: AgencyPrincipal = {
        organizationId,
        site: 'nss',
        fullName: sign.fullName,
        mobile: sign.mobile,
        companyId,
        branchId: branch,
        agencyName: base,
        role: 'MANAGER',
        username: sign.username,
        signId: sign.id,
      };
      const flight = await tickets.websiteOffer(
        id,
        [branch],
        target.id,
        undefined,
        undefined,
        undefined,
        true,
      );
      expect(
        (await tickets.websiteOffer(id, [branch], target.id))
          .baseStandaloneSalePrice,
      ).toBeUndefined();
      const site = {
        catalog: async () => ({
          data: [
            {
              id: pub.id,
              kind: 'ticket',
              enabled: true,
              salesStopped: false,
              flight,
            },
          ],
        }),
        ticketTarget: async () => target.id,
      };
      const pricing = new AgencyBookingPrice(
        service,
        site as never,
        new AgencyCommissionPublic(service),
        { websiteSellRates: async () => [] },
      );
      const crypto = new SalesBuyerContactCrypto({
        getOrThrow: (k: string) =>
          k.endsWith('BASE64') ? Buffer.alloc(32, 1).toString('base64') : '1',
      } as never);
      const capacity = new CheckoutTicketCapacity();
      const checkout = new AgencyCheckoutPublic(service, crypto, capacity);
      const customers = {
        resolveSnapshot: async (customerId: string) => ({
          id: customerId,
          displayName: base,
        }),
        assertPassengers: async () => {},
        checkWebsitePassenger: async () => ({ valid: true }),
        syncWebsitePassenger: async () => ({
          data: { id: randomUUID(), displayName: 'Synthetic passenger' },
        }),
      };
      const repo = new SalesRepository(service, crypto);
      const sales = new SalesService(
        repo,
        customers as never,
        new SalesTicketsPublicAdapter(tickets),
        undefined,
        undefined,
        crypto,
        undefined,
        undefined,
        undefined,
        { siteIssuer: async () => companyId } as never,
      );
      const gateway = new VerifiedGatewayReceiptPublic(service);
      const holds = new WebsiteCheckoutHoldsService(
        service,
        tickets,
        {} as never,
        {} as never,
        capacity,
        sales,
        gateway,
      );
      const orderService = new AgencyBookingService(
        service,
        pricing,
        holds,
        customers as never,
        sales,
        checkout,
        gateway,
      );
      const selection = { productIds: [pub.id], birthDates: ['1985-01-01'] };
      const q = await pricing.preview(principal, selection, actor);
      expect(q.gross).toBe('10000000');
      expect(q.net).toBe('8999880');
      expect(q.commission).toBe('1000120');
      const order = {
        selection,
        quoteId: q.quoteId,
        people: [
          {
            firstName: 'Synthetic',
            lastName: 'QA',
            gender: 'M' as const,
            nationalityCode: 'IRN',
            birthDate: '1985-01-01',
            nationalId: '0000000000',
            passportNumber: 'QA012345',
            passportFirstName: 'Synthetic',
            passportLastName: 'QA',
            passportExpiryDate: '2038-01-01',
          },
        ],
        postalCode: '',
        payment: 'WALLET' as const,
        key: randomUUID(),
        address: 'Synthetic test address',
      };
      await expect(
        orderService.purchase(principal, order, actor),
      ).rejects.toThrow('موجودی کافی نیست');
      expect(
        await db.websiteCheckoutSession.count({ where: { branchId: branch } }),
      ).toBe(0);
      await ledger.grant(
        organizationId,
        {
          companyId,
          key: randomUUID(),
          amount: '10000000',
          note: 'اعتبار آزمون قرارداد',
        },
        branch,
        admin,
      );
      const before = (await ledger.ledger(organizationId, companyId)).balance;
      const result = await orderService.purchase(principal, order, actor);
      expect(result.paid).toBe(true);
      expect(await orderService.purchase(principal, order, actor)).toEqual(
        result,
      );
      expect((await ledger.ledger(organizationId, companyId)).balance).toBe(
        String(BigInt(before) - BigInt(q.net)),
      );
      const saved = await db.b2bAgencyOrder.findFirstOrThrow({
        where: { externalId: result.externalId },
        include: { contract: true },
      });
      expect(saved.contract?.status).toBe('SENT_TO_RESERVATIONS');
      expect(saved.contract?.agencyCommission).toMatchObject({
        total: q.commission,
      });
      const contractId = saved.contractId!;
      expect(
        (
          await db.salesContractPaymentEntry.findFirstOrThrow({
            where: { contractId },
          })
        ).amount.toFixed(0),
      ).toBe(q.net);
      expect(
        (
          await db.websiteCheckoutSession.findFirstOrThrow({
            where: { contractId },
          })
        ).status,
      ).toBe('BOUND');
      await db.$transaction(async (tx) => {
        const orderId = await cancelAgencyOrder(tx, contractId, userId);
        await reverseAgencyWalletPayment(tx, contractId, orderId!, userId);
      });
      expect((await ledger.ledger(organizationId, companyId)).balance).toBe(
        before,
      );
      expect(
        (
          await db.salesContractPaymentEntry.findFirstOrThrow({
            where: { contractId },
          })
        ).status,
      ).toBe('FINANCE_VOIDED');
      const direct = await orderService.purchase(
        principal,
        { ...order, payment: 'DIRECT', key: randomUUID() },
        actor,
      );
      expect(direct.paid).toBe(false);
      const external = direct.externalId;
      await orderService.pin('nss', external, actor);
      await expect(
        orderService.settle('nss', external, proof(external, '1'), actor),
      ).rejects.toThrow();
      expect(
        (
          await db.b2bAgencyOrder.findFirstOrThrow({
            where: { externalId: external },
          })
        ).contractId,
      ).toBeNull();
      const confirmation = proof(external, q.net);
      const settled = await orderService.settle(
        'nss',
        external,
        confirmation,
        actor,
      );
      expect(settled.paid).toBe(true);
      expect(
        await orderService.settle('nss', external, confirmation, actor),
      ).toEqual(settled);
      expect((await ledger.ledger(organizationId, companyId)).balance).toBe(
        before,
      );
      const directOrder = await db.b2bAgencyOrder.findFirstOrThrow({
        where: { externalId: external },
      });
      expect(
        await db.salesContractPaymentEntry.count({
          where: {
            contractId: directOrder.contractId!,
            status: 'FINANCE_CONFIRMED',
            method: 'ONLINE_GATEWAY',
          },
        }),
      ).toBe(1);
      expect(
        await db.financeAccountingEvent.count({
          where: {
            requestId: directOrder.contractId!,
            kind: 'CUSTOMER_RECEIPT',
          },
        }),
      ).toBe(1);
      const topup = await ledger.start(
        principal,
        { amount: q.net, key: randomUUID() },
        actor,
      );
      await expect(
        ledger.settle('nss', topup.externalId, confirmation, actor),
      ).rejects.toThrow();
      await expect(
        ledger.settle(
          'nss',
          topup.externalId,
          proof(topup.externalId, q.net, confirmation.bankReference),
          actor,
        ),
      ).rejects.toThrow();
      expect((await ledger.ledger(organizationId, companyId)).balance).toBe(
        before,
      );
      const charged = proof(topup.externalId, topup.amount);
      const settle = () =>
        ledger.settle('nss', topup.externalId, charged, actor);
      expect(await Promise.all([settle(), settle()])).toEqual([
        { paid: true },
        { paid: true },
      ]);
      expect((await ledger.ledger(organizationId, companyId)).balance).toBe(
        String(BigInt(before) + BigInt(q.net)),
      );
      await expect(
        ledger.start(
          { ...principal, site: 'jahan-bastan', companyId: otherId },
          { amount: q.net, key: randomUUID() },
          other,
        ),
      ).rejects.toThrow();
    }, 30000);
  },
);
