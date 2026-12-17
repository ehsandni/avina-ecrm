import { randomUUID } from 'node:crypto';
import { afterAll, describe, it, expect } from 'vitest';
import { createDatabaseClient } from '@nora/database';
import { ProcurementPublicService } from '../procurement/procurement-public.service';
import { TicketPublicService } from './ticket-public.service';
import { TourPublicService } from './tour-public.service';
const ciProof = process.env.NORA_RUN_TICKET_ROUTES_POSTGRES_TESTS === '1';
const url =
  process.env.TICKET_ROUTES_TEST_DATABASE_URL ??
  (ciProof ? process.env.DATABASE_URL : undefined);
describe.skipIf(!url)(
  'commercial destinations share real PostgreSQL inventory',
  () => {
    if (
      url &&
      (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) ||
        !(
          new URL(url).pathname.startsWith('/rubi_ticket_routes_1021_') ||
          (ciProof &&
            process.env.CI === 'true' &&
            new URL(url).pathname === '/nora_ci')
        ))
    )
      throw new Error('Isolated synthetic database required');
    const client = createDatabaseClient(
      url ?? 'postgresql://unused:unused@localhost/unused',
    );
    afterAll(() => client.$disconnect());
    it('serializes two destination sales against the same offer and rejects excess capacity, stale versions, unconfigured routes and foreign branches', async () => {
      const user = randomUUID(),
        branch = randomUUID();
      const country = await client.masterCountry.upsert({
        where: { code: 'XZ' },
        update: {},
        create: {
          code: 'XZ',
          name: 'Synthetic routes',
          createdByUserId: user,
          updatedByUserId: user,
        },
      });
      const cities = await Promise.all(
        ['Origin', 'Kusadasi', 'Bodrum', 'Other'].map((name, index) =>
          client.masterCity.create({
            data: {
              countryId: country.id,
              code: branch.slice(0, 20) + index,
              name,
              createdByUserId: user,
              updatedByUserId: user,
            },
          }),
        ),
      );
      const a = cities[0]!.id,
        b = cities[1]!.id,
        c = cities[2]!.id,
        d = cities[3]!.id;
      const actor = {
        userId: user,
        branchIds: [branch],
        permissions: ['ticket_catalog.read', 'ticket_catalog.manage'],
      } as never;
      const service = new TicketPublicService(
        { client } as never,
        { ensureOfferPurchaseRequest: async () => undefined } as never,
        undefined,
        { detail: async () => ({ data: { status: 'active' } }) } as never,
      );
      const input = {
        originId: a,
        destinationId: b,
        departureAt: '2099-01-01T08:00:00Z',
        arrivalAt: '2099-01-01T10:00:00Z',
        carrierName: 'Synthetic',
        serviceNumber: 'QA',
        cabinClassCode: 'ECONOMY' as const,
        totalCapacity: 3,
        saleRoutes: [{ originId: a, destinationId: c }],
      };
      const key = randomUUID();
      const published = await service.publish(input, actor, branch, key);
      expect(await service.publish(input, actor, branch, key)).toEqual(
        published,
      );
      const offer = await client.ticketPublishedOffer.findUniqueOrThrow({
        where: { id: published.data.id },
      });
      expect(
        await client.ticketOfferSaleRoute.count({
          where: { offerId: offer.id },
        }),
      ).toBe(1);
      await expect(
        client.ticketOfferSaleRoute.create({
          data: { offerId: offer.id, originId: a, destinationId: randomUUID() },
        }),
      ).rejects.toThrow();
      const selection = (destinationId: string) => ({
        offerId: offer.id,
        originId: a,
        destinationId,
        departureAt: offer.departureAt.toISOString(),
        arrivalAt: offer.arrivalAt.toISOString(),
        carrierNameSnapshot: offer.carrierName,
        serviceNumberSnapshot: offer.serviceNumber,
        cabinClassCode: 'ECONOMY' as const,
        serviceClientKey: 'f',
        direction: 'OUTBOUND' as const,
      });
      const contracts = [randomUUID(), randomUUID()];
      const attempts = await Promise.all([
        service.reserve([selection(b)], branch, contracts[0]!, 2),
        service.reserve([selection(c)], branch, contracts[1]!, 2),
      ]);
      expect(attempts.filter((r) => r.available)).toHaveLength(1);
      expect(
        await client.ticketPublishedOffer.count({
          where: { branchId: branch },
        }),
      ).toBe(1);
      expect(
        (
          await client.ticketOfferCapacityAllocation.aggregate({
            where: { offerId: offer.id, status: 'ACTIVE' },
            _sum: { quantity: true },
          })
        )._sum.quantity,
      ).toBe(2);
      const first = attempts[0]!.available ? 0 : 1,
        second = first === 0 ? 1 : 0;
      const secondDest = second === 0 ? b : c;
      expect(
        (
          await service.reserve(
            [selection(secondDest)],
            branch,
            contracts[second]!,
            1,
          )
        ).available,
      ).toBe(true);
      expect(
        (
          await service.reserve(
            [selection(secondDest)],
            branch,
            contracts[second]!,
            1,
          )
        ).available,
      ).toBe(true);
      expect(
        await client.ticketOfferCapacityAllocation.count({
          where: { offerId: offer.id, status: 'ACTIVE' },
        }),
      ).toBe(2);
      expect(
        (await service.reserve([selection(b)], branch, randomUUID(), 1))
          .available,
      ).toBe(false);
      expect(
        (await service.reserve([selection(d)], branch, randomUUID(), 1))
          .available,
      ).toBe(false);
      expect(
        (await service.reserve([selection(c)], randomUUID(), randomUUID(), 1))
          .available,
      ).toBe(false);
      for (const destinationId of [b, c])
        expect(
          (
            await service.search(
              { originId: a, destinationId, departureFrom: '2099-01-01' },
              actor,
            )
          ).data[0],
        ).toMatchObject({ id: offer.id, remainingCapacity: 0, destinationId });
      await expect(
        service.revise(
          offer.id,
          {
            expectedVersion: 99,
            offer: {
              originId: a,
              destinationId: b,
              departureAt: offer.departureAt.toISOString(),
              arrivalAt: offer.arrivalAt.toISOString(),
              carrierName: 'Synthetic',
              serviceNumber: 'QA',
              cabinClassCode: 'ECONOMY',
              totalCapacity: 3,
            },
          },
          actor,
        ),
      ).rejects.toThrow();
      const allocationWhere = { offerId: offer.id, status: 'ACTIVE' } as const;
      const allocationsBefore =
        await client.ticketOfferCapacityAllocation.findMany({
          where: allocationWhere,
          orderBy: { id: 'asc' },
        });
      const revision = await service.revise(
        offer.id,
        {
          expectedVersion: offer.version,
          offer: {
            ...input,
            carrierName: 'Updated Air',
            serviceNumber: 'UPDATED-123',
            totalCapacity: 6,
            economyBaggageKg: '35',
          },
        },
        actor,
      );
      expect(
        await client.ticketOfferCapacityAllocation.findMany({
          where: allocationWhere,
          orderBy: { id: 'asc' },
        }),
      ).toEqual(allocationsBefore);
      const current = await service.currentSelections([selection(c)], branch);
      expect(current[0]).toMatchObject({
        offerId: offer.id,
        destinationId: c,
        carrierNameSnapshot: 'Updated Air',
        serviceNumberSnapshot: 'UPDATED-123',
      });
      const races = await Promise.allSettled([
        service.revise(
          offer.id,
          {
            expectedVersion: revision.data.version,
            offer: {
              ...input,
              carrierName: 'Updated Air',
              serviceNumber: 'UPDATED-123',
              totalCapacity: 3,
              economyBaggageKg: '35',
            },
          },
          actor,
        ),
        service.reserve(current, branch, randomUUID(), 2),
      ]);
      const final = await client.ticketPublishedOffer.findUniqueOrThrow({
        where: { id: offer.id },
        include: { capacityAllocations: { where: { status: 'ACTIVE' } } },
      });
      const allocated = final.capacityAllocations.reduce(
        (sum, row) => sum + row.quantity,
        0,
      );
      expect(allocated).toBeLessThanOrEqual(final.totalCapacity);
      expect(races[1].status).toBe('fulfilled');
      if (races[0].status === 'rejected')
        expect(races[0].reason.message).toContain(
          'صندلی‌های فروخته‌شده و رزروشده',
        );
      else {
        expect(races[0].value.data.version).toBe(revision.data.version + 1);
        expect(
          races[1].status === 'fulfilled' && races[1].value.available,
        ).toBe(false);
      }
      expect(final.carrierName).toBe('Updated Air');
      expect(final.economyBaggageKg?.toString()).toBe('35');
      // Cancellation frees the exact allocation; the published seat block is unchanged.
      const cancelledContract = contracts[first]!;
      await client.$transaction((tx) =>
        service.releaseContract(cancelledContract, tx),
      );
      await client.$transaction((tx) =>
        service.releaseContract(cancelledContract, tx),
      );
      const released = (
        await service.manifestInventory([offer.id], [branch])
      )[0]!;
      expect(released.totalCapacity).toBe(final.totalCapacity);
      expect(released.allocatedCapacity).toBe(allocated - 2);
      const cancelledSelection = await service.currentSelections(
        [selection(first === 0 ? b : c)],
        branch,
      );
      const competingContract = randomUUID();
      expect(
        (
          await service.reserve(
            current,
            branch,
            competingContract,
            released.remainingCapacity,
          )
        ).available,
      ).toBe(true);
      await expect(
        client.$transaction((tx) =>
          service.restoreContract(
            tx,
            cancelledContract,
            branch,
            cancelledSelection,
          ),
        ),
      ).rejects.toThrow('ظرفیت');
      expect(
        await client.ticketOfferCapacityAllocation.findUniqueOrThrow({
          where: {
            contractId_direction: {
              contractId: cancelledContract,
              direction: 'OUTBOUND',
            },
          },
        }),
      ).toMatchObject({ status: 'RELEASED', quantity: 2 });
      await client.$transaction((tx) =>
        service.releaseContract(competingContract, tx),
      );
      await expect(
        client.$transaction(async (tx) => {
          await service.restoreContract(
            tx,
            cancelledContract,
            branch,
            cancelledSelection,
          );
          throw new Error('synthetic reopen rollback');
        }),
      ).rejects.toThrow('synthetic reopen rollback');
      expect(
        await client.ticketOfferCapacityAllocation.findUniqueOrThrow({
          where: {
            contractId_direction: {
              contractId: cancelledContract,
              direction: 'OUTBOUND',
            },
          },
        }),
      ).toMatchObject({ status: 'RELEASED', quantity: 2 });
      const reopenRace = await Promise.allSettled([
        client.$transaction((tx) =>
          service.restoreContract(
            tx,
            cancelledContract,
            branch,
            cancelledSelection,
          ),
        ),
        client.$transaction((tx) =>
          service.restoreContract(tx, competingContract, branch, current),
        ),
      ]);
      expect(
        reopenRace.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        reopenRace.filter((result) => result.status === 'rejected'),
      ).toHaveLength(1);
      const reopened = (
        await service.manifestInventory([offer.id], [branch])
      )[0]!;
      expect(reopened.totalCapacity).toBe(final.totalCapacity);
      expect(reopened.allocatedCapacity).toBeLessThanOrEqual(
        reopened.totalCapacity,
      );
    }, 20000);

    it('reuses a revised ticket in two tours and reserves from one shared inventory', async () => {
      const key = randomUUID();
      const user = await client.user.create({
        data: {
          username: `shared-tour-${key}`,
          displayName: 'Shared tour test operator',
          passwordHash: 'synthetic-not-a-login-hash',
        },
      });
      const branch = await client.branch.create({
        data: { code: key, name: 'Shared tour test branch' },
      });
      const actor = {
        userId: user.id,
        branchIds: [branch.id],
        permissions: ['ticket_catalog.read', 'ticket_catalog.manage'],
      } as never;
      const database = { client } as never;
      const purchases = new ProcurementPublicService(database);
      const tickets = new TicketPublicService(database, purchases);
      const tours = new TourPublicService(
        database,
        { assertTourReferences: async () => undefined } as never,
        undefined,
        purchases,
      );
      const day = '2099-12-01';
      const offer = {
        originId: randomUUID(),
        destinationId: randomUUID(),
        departureAt: `${day}T08:00:00.000Z`,
        arrivalAt: `${day}T10:00:00.000Z`,
        carrierName: 'Synthetic',
        serviceNumber: 'SHARED-1',
        cabinClassCode: 'ECONOMY' as const,
        totalCapacity: 4,
      };
      const { data: flight } = await tickets.publish(
        offer,
        actor,
        branch.id,
        randomUUID(),
      );
      const departure = async (name: string) => {
        const { data: pack } = await tours.createPackage(
          {
            name,
            originId: offer.originId,
            destinationId: offer.destinationId,
          },
          actor,
          branch.id,
          randomUUID(),
        );
        const { data } = await tours.createDeparture(
          {
            packageId: pack.id,
            packageVersion: pack.version,
            startsOn: day,
            endsOn: day,
            outboundOfferId: flight.id,
          },
          actor,
          branch.id,
          randomUUID(),
        );
        return data;
      };
      const first = await departure('Shared flight tour A');
      await tickets.revise(
        flight.id,
        {
          expectedVersion: flight.version,
          offer: { ...offer, totalCapacity: 3 },
        },
        actor,
      );
      const second = await departure('Shared flight tour B');
      expect(second.id).not.toBe(first.id);
      expect(second).toMatchObject({
        outboundOfferId: flight.id,
        remainingCapacity: 3,
      });
      expect(
        await client.procurementTicketPurchaseRequest.findUniqueOrThrow({
          where: { offerId: flight.id },
        }),
      ).toMatchObject({ offerVersion: flight.version, seatCount: 4 });
      const rescheduled = {
        ...offer,
        departureAt: '2099-12-01T22:00:00.000Z',
        arrivalAt: '2099-12-02T01:00:00.000Z',
        serviceNumber: 'SHARED-2',
        economyBaggageKg: '30',
        totalCapacity: 3,
      };
      const revision = await tickets.revise(
        flight.id,
        {
          expectedVersion: flight.version + 1,
          offer: rescheduled,
        },
        actor,
      );
      for (const tour of [first, second]) {
        expect(
          await tours.pricingDeparture(tour.id, [branch.id]),
        ).toMatchObject({
          id: tour.id,
          outboundOfferId: flight.id,
          version: tour.version + 1,
          startsOn: '2099-12-02',
          endsOn: '2099-12-02',
          remainingCapacity: 3,
          outbound: {
            departureAt: rescheduled.departureAt,
            serviceNumber: 'SHARED-2',
            economyBaggageKg: '30',
          },
        });
      }
      const returning = {
        ...offer,
        originId: offer.destinationId,
        destinationId: offer.originId,
        serviceNumber: 'SHARED-BACK',
        departureAt: '2099-12-09T08:00:00.000Z',
        arrivalAt: '2099-12-09T10:00:00.000Z',
      };
      const { data: back } = await tickets.publish(
        returning,
        actor,
        branch.id,
        randomUUID(),
      );
      const { data: roundTrip } = await tours.createDeparture(
        {
          packageId: first.packageId,
          packageVersion: first.packageVersion,
          startsOn: '2099-12-02',
          endsOn: '2099-12-09',
          outboundOfferId: flight.id,
          returnOfferId: back.id,
        },
        actor,
        branch.id,
        randomUUID(),
      );
      await expect(
        tickets.revise(
          back.id,
          {
            expectedVersion: back.version,
            offer: {
              ...returning,
              departureAt: offer.departureAt,
              arrivalAt: offer.arrivalAt,
            },
          },
          actor,
        ),
      ).rejects.toThrow('با تور متصل سازگار نیست');
      expect(
        (
          await client.ticketPublishedOffer.findUniqueOrThrow({
            where: { id: back.id },
          })
        ).version,
      ).toBe(back.version);
      await tickets.reviseBatch(
        {
          items: [
            {
              id: flight.id,
              expectedVersion: revision.data.version,
              offer: {
                ...rescheduled,
                departureAt: '2099-12-10T08:00:00.000Z',
                arrivalAt: '2099-12-10T10:00:00.000Z',
              },
            },
            {
              id: back.id,
              expectedVersion: back.version,
              offer: {
                ...returning,
                departureAt: '2099-12-17T08:00:00.000Z',
                arrivalAt: '2099-12-17T10:00:00.000Z',
              },
            },
          ],
        },
        actor,
      );
      expect(
        await tours.pricingDeparture(roundTrip.id, [branch.id]),
      ).toMatchObject({
        startsOn: '2099-12-10',
        endsOn: '2099-12-17',
        version: roundTrip.version + 1,
      });
      const selection = {
        serviceClientKey: 'out',
        direction: 'OUTBOUND' as const,
        offerId: flight.id,
        originId: offer.originId,
        destinationId: offer.destinationId,
        departureAt: '2099-12-10T08:00:00.000Z',
        arrivalAt: '2099-12-10T10:00:00.000Z',
        carrierNameSnapshot: rescheduled.carrierName,
        serviceNumberSnapshot: rescheduled.serviceNumber,
        cabinClassCode: offer.cabinClassCode,
      };
      const results = await Promise.all(
        [first, second].map((tour) =>
          tickets.reserve(
            [selection],
            branch.id,
            randomUUID(),
            2,
            undefined,
            undefined,
            tour.id,
          ),
        ),
      );
      expect(results.filter((result) => result.available)).toHaveLength(1);
      for (const tour of [first, second])
        expect(
          await tours.pricingDeparture(tour.id, [branch.id]),
        ).toMatchObject({ remainingCapacity: 1 });
    }, 20000);
  },
);
