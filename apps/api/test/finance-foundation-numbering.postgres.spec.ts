import { randomUUID } from 'node:crypto';
import {
  createDatabaseClient,
  Prisma,
  type DatabaseClient,
} from '@nora/database';
import type {
  AuthenticatedActor,
  SalesContractCreateRequest,
} from '@nora/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  issueCompanyContractNumber,
  retrySalesContractCreate,
} from '../src/sales/sales-contract-number';
import { AccountingService } from '../src/finance/accounting/accounting.service';
import { FinanceSourceReadController } from '../src/finance/finance-source-read.controller';
import { SalesFinanceContractRead } from '../src/sales/finance-contract-read.public';
import { AccountingCompanyScope } from '../src/finance/accounting/accounting-company-scope';
import { ContractCompanyScope } from '../src/sales/contract-company-scope.public';
import { FinanceFiscalStorage } from '../src/finance/fiscal-context/finance-fiscal-storage';
import { salesContractAccountingSource } from '../src/sales/accounting-workflow.public';
import { bankContractVisible } from '../src/sales/finance-bank-contract.public';
import { SalesRepository } from '../src/sales/sales.repository';
import { SalesService } from '../src/sales/sales.service';
import { SalesTicketsPublicAdapter } from '../src/sales/sales.adapters';
import { TicketPublicService } from '../src/ticket-catalog/ticket-public.service';

const url = process.env.FIN_FOUNDATION_TEST_DATABASE_URL;
describe.skipIf(!url)(
  'company contract issuance on a fresh migrated fixture',
  () => {
    let db: DatabaseClient;
    const actor = randomUUID();
    const branch = randomUUID();
    const destination = randomUUID();
    const issuers = new Map<string, string>();
    const date = new Date('2026-03-20T20:30:00Z'); // Midnight, 1 Farvardin 1405.
    beforeAll(async () => {
      const target = new URL(url!);
      if (
        target.hostname !== '127.0.0.1' ||
        !/^\/finance_foundation_test_\d+$/.test(target.pathname) ||
        target.search
      )
        throw new Error('Dedicated local Finance foundation fixture required');
      db = createDatabaseClient(url);
      if (
        (await db.salesContract.count()) ||
        (await db.systemNumberingSequence.count())
      )
        throw new Error('Fixture must start empty');
      await db.branch.create({
        data: { id: branch, code: branch, name: 'Synthetic' },
      });
      for (const row of await db.legalEntity.findMany())
        issuers.set(row.code, row.id);
    });
    afterAll(async () => {
      await db?.$disconnect();
    });
    function contract(number: string, issuer: string) {
      return {
        contractNumber: number,
        legalEntityId: issuer,
        branchId: branch,
        ownerUserId: actor,
        customerId: actor,
        payerCustomerId: actor,
        customerNameSnapshot: 'Synthetic',
        originId: branch,
        destinationId: destination,
        departureDate: date,
        tripType: 'ONE_WAY' as const,
        createIdempotencyKey: randomUUID(),
        createRequestFingerprint: 'a'.repeat(64),
      };
    }
    function create(company: string, when = date, fail = false) {
      const issuer = issuers.get(company)!;
      return retrySalesContractCreate(() =>
        db.$transaction(
          async (tx) => {
            const number = await issueCompanyContractNumber(
              tx,
              issuer,
              actor,
              when,
            );
            await tx.salesContract.create({ data: contract(number, issuer) });
            if (fail) throw new Error('Rollback fixture');
            return number;
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        ),
      );
    }
    it('starts all three series, changes year at Tehran midnight, and preserves old display numbers', async () => {
      const issuer = issuers.get('NIYAYESH_SEIR_SAHAR')!;
      const legacy = await db.salesContract.create({
        data: contract('120150', issuer),
      });
      expect(
        await create('NIYAYESH_SEIR_SAHAR', new Date(date.getTime() - 1)),
      ).toBe('04100001');
      expect(
        await Promise.all(
          ['NIYAYESH_SEIR_SAHAR', 'JAHAN_BASTAN', 'GHESATI_RO'].map((code) =>
            create(code),
          ),
        ),
      ).toEqual(['05100001', '05200001', '05300001']);
      expect(
        (await db.salesContract.findUniqueOrThrow({ where: { id: legacy.id } }))
          .contractNumber,
      ).toBe('120150');
    });
    it('serializes concurrent writes, skips a higher import, rolls back on failure and never recycles an issued number', async () => {
      const company = 'JAHAN_BASTAN';
      await db.salesContract.create({
        data: {
          ...contract('05200018', issuers.get(company)!),
          hiddenAt: date,
        },
      });
      await expect(create(company, date, true)).rejects.toThrow(
        'Rollback fixture',
      );
      const numbers = await Promise.all(
        Array.from({ length: 8 }, (_, index) =>
          create(index % 2 === 0 ? company : 'JAHAN_ACADEMIA'),
        ),
      );
      expect(numbers.sort()).toEqual([
        '05200019',
        '05200020',
        '05200021',
        '05200022',
        '05200023',
        '05200024',
        '05200025',
        '05200026',
      ]);
      expect(
        await db.salesContract.count({
          where: {
            contractNumber: { in: numbers },
            legalEntityId: issuers.get('JAHAN_ACADEMIA')!,
          },
        }),
      ).toBe(4);
      await db.salesContract.delete({ where: { contractNumber: '05200026' } });
      expect(await create(company)).toBe('05200027');
    });
    it('recovers the Academy storefront via its order and limits Finance to the shared parent issuers', async () => {
      const origin = issuers.get('JAHAN_ACADEMIA')!;
      const academy = await db.salesContract.findFirstOrThrow({
        where: { legalEntityId: origin },
      });
      const order = await db.websiteOrder.create({
        data: {
          contractId: academy.id,
          branchId: branch,
          siteCode: 'jahan-academy',
          externalId: randomUUID(),
          fingerprint: '0'.repeat(64),
        },
      });
      const source = await db.$transaction((tx) =>
        salesContractAccountingSource(tx, academy.id),
      );
      expect(source).toMatchObject({
        issuerId: origin,
        assignedUserId: null,
        websiteOrder: { id: order.id, siteCode: 'jahan-academy' },
      });
      const user: AuthenticatedActor = {
        userId: actor,
        branchIds: [branch],
        sessionId: actor,
        permissions: ['finance.read'],
      };
      const entities = {
        current: async () => ({
          data: {
            selection: 'JAHAN_BASTAN',
            legalEntity: { id: issuers.get('JAHAN_BASTAN') },
            isAggregate: false,
          },
        }),
        selectable: async () => ({
          data: [...issuers].map(([code, id]) => ({
            code,
            id,
            persianName: code,
          })),
        }),
      };
      const scope = await new AccountingCompanyScope(entities as never).current(
        user,
      );
      const commercial = new ContractCompanyScope(
        { client: db } as never,
        entities as never,
      );
      expect(scope.company?.id).toBe(issuers.get('JAHAN_BASTAN'));
      expect(scope.issuerCompanyIds?.sort()).toEqual(
        [origin, issuers.get('JAHAN_BASTAN')!].sort(),
      );
      expect(await commercial.siteIssuer(user, 'JAHAN_ACADEMIA')).toBe(origin);
      const rows = await new FinanceFiscalStorage().run(
        {
          actorId: actor,
          isAggregate: false,
          company: scope.company,
          companySelection: 'JAHAN_BASTAN',
          issuerCompanyId: scope.issuerCompanyId,
          issuerCompanyIds: scope.issuerCompanyIds!,
          period: null,
          periods: [],
          defaultPeriodId: null,
          bookId: null,
          bookVersion: null,
          mode: 'default',
        },
        async () =>
          db.salesContract.findMany({
            where: await commercial.where(user, false, 'financeHiddenAt'),
            select: { legalEntityId: true },
          }),
      );
      expect(new Set(rows.map((row) => row.legalEntityId))).toEqual(
        new Set(scope.issuerCompanyIds),
      );
      expect(
        await db.$transaction((tx) =>
          bankContractVisible(tx, academy.id, branch, scope.issuerCompanyIds!),
        ),
      ).toBe(true);
      expect(
        await db.$transaction((tx) =>
          bankContractVisible(tx, academy.id, branch, [
            issuers.get('GHESATI_RO')!,
          ]),
        ),
      ).toBe(false);
    });
    it('selects a real sales detail in the parent book and reads it with the Academy contract', async () => {
      const holder = { client: db } as never;
      const staff: AuthenticatedActor = {
        userId: actor,
        sessionId: actor,
        branchIds: [branch],
        permissions: [
          'finance.read',
          'finance.journal.read',
          'finance.account.manage',
        ],
      };
      await db.user.create({
        data: {
          id: actor,
          username: actor,
          displayName: 'Synthetic',
          passwordHash: 'not-a-login',
        },
      });
      const accounting = new AccountingService(holder, {
        branches: async () => [{ id: branch }],
        displayNames: async () => [],
      } as never);
      const book = async (company: string) => {
        const ledger = await db.accountingBook.create({
          data: {
            legalEntityId: issuers.get(company)!,
            branchId: branch,
            code: company,
            title: company,
            baseCurrency: 'IRR',
          },
        });
        const type = await db.accountingConfiguration.create({
          data: {
            bookId: ledger.id,
            kind: 'detail-types',
            code: 'CUSTOM',
            title: 'Synthetic type',
            attributes: { classificationNumberLength: '8' },
          },
        });
        return { id: ledger.id, typeId: type.id };
      };
      const parent = await book('JAHAN_BASTAN'),
        independent = await book('GHESATI_RO');
      const detail = {
        id: randomUUID(),
        code: '10000042',
        title: 'Synthetic origin',
        active: true,
      };
      const save = (
        target: typeof parent,
        record: typeof detail,
        mark: boolean,
        version?: number,
      ) =>
        accounting.command(
          target.id,
          'save-detail',
          {
            key: randomUUID(),
            payload: {
              ...record,
              typeId: target.typeId,
              attributes: { academySalesDetail: mark },
            },
            ...(version ? { expectedVersion: version } : {}),
          },
          staff,
        );
      const academyId = issuers.get('JAHAN_ACADEMIA')!;
      const contract = await db.salesContract.findFirstOrThrow({
        where: { legalEntityId: academyId },
      });
      const reader = new SalesFinanceContractRead(
        holder,
        new ContractCompanyScope(holder, {
          current: async () => ({
            data: { isAggregate: false, legalEntity: { id: academyId } },
          }),
        } as never),
        {} as never,
        { detail: async () => ({ data: { name: 'Synthetic city' } }) } as never,
      );
      const view = new FinanceSourceReadController(reader, holder);
      const get = () => view.read(contract.id, { actor: staff } as never);
      expect((await get()).salesOriginDetail).toBeNull();
      await expect(save(independent, detail, true)).rejects.toThrow(
        'دفتر جهان باستان',
      );
      await save(parent, detail, true);
      const duplicate = { ...detail, id: randomUUID(), code: '10000043' };
      await expect(save(parent, duplicate, true)).rejects.toThrow('قبلی');
      expect(await get()).toMatchObject({
        financialCompanyName: 'جهان باستان',
        academySale: true,
        salesOriginDetail: {
          id: detail.id,
          code: detail.code,
          title: detail.title,
        },
      });
      await save(parent, detail, false, 1);
      expect((await get()).salesOriginDetail).toBeNull();
    });

    it('does not wrap an exhausted series', async () => {
      const company = 'GHESATI_RO';
      await db.salesContract.create({
        data: contract('05399999', issuers.get(company)!),
      });
      await expect(create(company)).rejects.toThrow('شماره‌های قرارداد');
    });
    it('persists the generated number, issuer, and create audit through SalesRepository', async () => {
      const repo = new SalesRepository({ client: db } as never);
      const row = await repo.create(
        {
          customerId: actor,
          originId: branch,
          destinationId: destination,
          departureDate: '2028-05-01',
          tripType: 'ONE_WAY',
          passengers: [],
          services: [],
          priceComponents: [],
        },
        'Synthetic',
        randomUUID(),
        'b'.repeat(64),
        {
          userId: actor,
          branchId: branch,
          legalEntityId: issuers.get('NIYAYESH_SEIR_SAHAR')!,
        },
      );
      const year = new Intl.DateTimeFormat('en-US-u-ca-persian', {
        year: 'numeric',
        timeZone: 'Asia/Tehran',
      })
        .formatToParts(row.createdAt)
        .find((part) => part.type === 'year')!
        .value.slice(-2);
      expect(row.contractNumber).toMatch(new RegExp('^' + year + '1[0-9]{5}$'));
      expect(
        await db.salesContractAuditEvent.count({
          where: { contractId: row.id, action: 'sales.contract.created' },
        }),
      ).toBe(1);
    });
    it('rolls back a sold-out submission and queues the replacement once', async () => {
      const companyId = issuers.get('NIYAYESH_SEIR_SAHAR')!;
      const staff: AuthenticatedActor = {
        userId: actor,
        sessionId: actor,
        branchIds: [branch],
        permissions: ['sales.contracts.create'],
      };
      const database = { client: db } as never;
      const sales = new SalesService(
        new SalesRepository(database),
        {
          resolveSnapshot: async () => ({ displayName: 'Synthetic' }),
          assertPassengers: async () => {},
        } as never,
        new SalesTicketsPublicAdapter(
          new TicketPublicService(database, {} as never),
        ),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { selected: async () => companyId } as never,
      );
      const createOffer = (serviceNumber: string) =>
        db.ticketPublishedOffer.create({
          data: {
            branchId: branch,
            originId: branch,
            destinationId: destination,
            departureAt: new Date('2099-01-01T10:00:00Z'),
            arrivalAt: new Date('2099-01-01T12:00:00Z'),
            carrierName: 'Synthetic Air',
            serviceNumber,
            cabinClassCode: 'ECONOMY',
            totalCapacity: 1,
            createdByUserId: actor,
            createKey: randomUUID(),
            fingerprint: 'synthetic',
          },
        });
      const full = await createOffer('QA-FULL');
      const available = await createOffer('QA-AVAILABLE');
      await db.ticketOfferCapacityAllocation.create({
        data: {
          offerId: full.id,
          contractId: randomUUID(),
          direction: 'OUTBOUND',
          quantity: 1,
        },
      });
      const submit = (offer: typeof full, key: string) => {
        const input: SalesContractCreateRequest = {
          customerId: actor,
          originId: branch,
          destinationId: destination,
          departureDate: '2099-01-01',
          tripType: 'ONE_WAY',
          passengers: [
            {
              customerId: actor,
              displayNameSnapshot: 'Synthetic',
              birthDate: '1990-01-01',
              serviceClientKeys: ['flight'],
            },
          ],
          services: [
            {
              clientKey: 'flight',
              kind: 'FLIGHT',
              titleSnapshot: 'Synthetic flight',
            },
          ],
          priceComponents: [
            { type: 'BASE', title: 'Fare', currencyCode: 'IRR', amount: '100' },
          ],
          ticketSelections: [
            {
              serviceClientKey: 'flight',
              direction: 'OUTBOUND',
              offerId: offer.id,
              originId: offer.originId,
              destinationId: offer.destinationId,
              departureAt: offer.departureAt.toISOString(),
              arrivalAt: offer.arrivalAt.toISOString(),
              carrierNameSnapshot: offer.carrierName,
              serviceNumberSnapshot: offer.serviceNumber,
              cabinClassCode: offer.cabinClassCode,
            },
          ],
        };
        return sales.create(
          input,
          staff,
          branch,
          key,
          undefined,
          undefined,
          undefined,
          true,
        );
      };
      const serials = () =>
        db.systemNumberingSequence.findMany({ orderBy: { id: 'asc' } });
      const before = await serials();
      const failedKey = randomUUID();
      await expect(submit(full, failedKey)).rejects.toMatchObject({
        response: { code: 'TICKET_CAPACITY_INSUFFICIENT' },
      });
      expect(await sales.submissionStatus(failedKey, staff)).toEqual({
        data: null,
      });
      expect(await serials()).toEqual(before);

      const replacementKey = randomUUID();
      const result = await submit(available, replacementKey);
      expect(result.data).toMatchObject({
        status: 'SENT_TO_RESERVATIONS',
        reservationStatus: 'QUEUED',
      });
      const { id } = result.data;
      expect((await submit(available, replacementKey)).data.id).toBe(id);
      expect(
        await db.salesReservationRequest.count({ where: { contractId: id } }),
      ).toBe(1);
      expect(
        await db.ticketOfferCapacityAllocation.findMany({
          where: { contractId: id },
        }),
      ).toMatchObject([
        { offerId: available.id, quantity: 1, status: 'ACTIVE' },
      ]);
    });
  },
);
