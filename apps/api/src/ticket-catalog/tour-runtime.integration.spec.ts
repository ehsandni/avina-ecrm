import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import type {
  AuthenticatedActor,
  SalesContractCreateRequest,
  SalesTicketSelectionInput,
  TicketOfferV1,
} from '@nora/contracts';
import { createDatabaseClient } from '@nora/database';
import type { DatabaseService } from '../database/database.service';
import type { MasterTravelDirectory } from '../master-data/master-travel-directory';
import { ProcurementPublicService } from '../procurement/procurement-public.service';
import { TicketPublicService } from './ticket-public.service';
import { TourPublicService } from './tour-public.service';

describe.skipIf(!process.env.TRAVEL_TEST_DATABASE_URL)(
  'tour persistence and shared stock',
  () => {
    const client = createDatabaseClient(
      process.env.TRAVEL_TEST_DATABASE_URL ??
        'postgresql://unused:unused@localhost/unused',
    );
    const database = { client } as DatabaseService;
    const references = {
      assertTourReferences: vi.fn(async () => {}),
    } as unknown as MasterTravelDirectory;
    const procurement = new ProcurementPublicService(database);
    const service = new TourPublicService(
      database,
      references,
      undefined,
      procurement,
    );
    const tickets = new TicketPublicService(database, procurement);
    const branchId = randomUUID();
    const actor: AuthenticatedActor = {
      userId: randomUUID(),
      sessionId: randomUUID(),
      branchIds: [branchId],
      permissions: ['ticket_catalog.read', 'ticket_catalog.manage'],
    };
    beforeAll(async () => {
      await client.user.create({
        data: {
          id: actor.userId,
          username: `tour-lifecycle-${actor.userId}`,
          displayName: 'Synthetic tour actor',
          passwordHash: 'not-a-login-hash',
        },
      });
    });
    const definition = {
      name: 'Synthetic tour',
      originId: randomUUID(),
      destinationId: randomUUID(),
      hotelIds: [],
      transferOutbound: true,
      transferReturn: true,
      visa: false,
    };
    afterAll(async () => {
      await client.$disconnect();
    });
    const selection = (
      offer: TicketOfferV1,
      direction: 'OUTBOUND' | 'RETURN',
    ): SalesTicketSelectionInput => ({
      serviceClientKey: `flight-${direction.toLowerCase()}`,
      direction,
      offerId: offer.id,
      originId: offer.originId,
      destinationId: offer.destinationId,
      departureAt: offer.departureAt,
      arrivalAt: offer.arrivalAt,
      carrierNameSnapshot: offer.carrierName,
      serviceNumberSnapshot: offer.serviceNumber,
      cabinClassCode: offer.cabinClassCode,
    });

    it('stores an immutable package and rejects replay mismatch/unauthorized commands', async () => {
      const key = randomUUID();
      const first = await service.createPackage(
        definition,
        actor,
        branchId,
        key,
      );
      expect(
        await service.createPackage(definition, actor, branchId, key),
      ).toEqual(first);
      await expect(
        service.createPackage(
          { ...definition, name: 'Different' },
          actor,
          branchId,
          key,
        ),
      ).rejects.toThrow();
      await expect(
        service.createPackage(
          definition,
          { ...actor, permissions: [] },
          branchId,
          randomUUID(),
        ),
      ).rejects.toThrow();
      await expect(
        service.createPackage(definition, actor, randomUUID(), randomUUID()),
      ).rejects.toThrow();
      expect(
        (await service.packages({ ...actor, branchIds: [randomUUID()] })).data,
      ).toEqual([]);
      expect(references.assertTourReferences).toHaveBeenCalled();
      const revised = await service.updatePackage(
        first.data.id,
        {
          ...definition,
          name: 'Updated synthetic tour',
          expectedVersion: first.data.version,
        },
        actor,
        branchId,
      );
      expect(revised.data.version).toBe(first.data.version + 1);
      await expect(
        service.deletePackage(
          revised.data.id,
          { expectedVersion: revised.data.version },
          actor,
          branchId,
        ),
      ).resolves.toEqual({ data: { id: revised.data.id, deleted: true } });
      expect((await service.packages(actor)).data).not.toContainEqual(
        expect.objectContaining({ id: revised.data.id }),
      );
    });

    it('persists an incomplete definition, blocks departure, and allows completing its route later', async () => {
      const created = await service.createPackage(
        { name: 'Minimal draft' },
        actor,
        branchId,
        randomUUID(),
      );
      expect(created.data.originId).toBe('');
      await expect(
        service.createDeparture(
          {
            packageId: created.data.id,
            packageVersion: 1,
            startsOn: '2099-10-01',
            endsOn: '2099-10-08',
            outboundOfferId: randomUUID(),
          },
          actor,
          branchId,
          randomUUID(),
        ),
      ).rejects.toThrow('شهر مبدأ و مقصد');
      const updated = await service.updatePackage(
        created.data.id,
        { ...definition, expectedVersion: created.data.version },
        actor,
        branchId,
      );
      expect(updated.data.originId).toBe(definition.originId);
      expect(updated.data.destinationId).toBe(definition.destinationId);
      await service.deletePackage(
        updated.data.id,
        { expectedVersion: updated.data.version },
        actor,
        branchId,
      );
    });

    it('tour and standalone reservations cannot oversell the same offers; repetition preserves old stock', async () => {
      const salesActor: AuthenticatedActor = {
        ...actor,
        permissions: ['ticket_catalog.tours.manage'],
      };
      const pack = (
        await service.createPackage(
          definition,
          salesActor,
          branchId,
          randomUUID(),
        )
      ).data;
      const publish = async (back: boolean, day: string) =>
        (
          await tickets.publish(
            {
              originId: back ? definition.destinationId : definition.originId,
              destinationId: back
                ? definition.originId
                : definition.destinationId,
              departureAt: `${day}T10:00:00.000Z`,
              arrivalAt: `${day}T12:00:00.000Z`,
              carrierName: 'Synthetic carrier',
              serviceNumber: back ? 'TEST-B' : 'TEST-A',
              cabinClassCode: 'ECONOMY',
              totalCapacity: back ? 2 : 3,
            },
            actor,
            branchId,
            randomUUID(),
          )
        ).data.id;
      const outboundOfferId = await publish(false, '2099-10-01');
      const returnOfferId = await publish(true, '2099-10-08');
      const input = {
        packageId: pack.id,
        packageVersion: 1,
        startsOn: '2099-10-01',
        endsOn: '2099-10-08',
        outboundOfferId,
        returnOfferId,
      };
      const key = randomUUID();
      const retries = await Promise.all([
        service.createDeparture(input, salesActor, branchId, key),
        service.createDeparture(input, salesActor, branchId, key),
      ]);
      const tour = retries[0].data;
      expect(retries[1].data.id).toBe(tour.id);
      expect(tour.remainingCapacity).toBe(2);
      const concurrentKey = randomUUID();
      const replays = await Promise.allSettled([
        service.createDeparture(input, actor, branchId, concurrentKey),
        service.createDeparture(input, actor, branchId, concurrentKey),
      ]);
      expect(replays.every((result) => result.status === 'rejected')).toBe(
        true,
      );
      await expect(
        service.createDeparture(input, salesActor, branchId, randomUUID()),
      ).rejects.toThrow('قبلاً ثبت شده');
      expect(
        await client.tourDeparture.count({
          where: {
            packageId: pack.id,
            startsOn: new Date(input.startsOn),
            endsOn: new Date(input.endsOn),
          },
        }),
      ).toBe(1);
      const salesInput: SalesContractCreateRequest = {
        customerId: randomUUID(),
        tripType: 'ROUND_TRIP',
        originId: definition.originId,
        destinationId: definition.destinationId,
        departureDate: '2099-10-01T00:00:00.000Z',
        passengers: [],
        priceComponents: [],
        services: [
          {
            clientKey: 'flight-outbound',
            kind: 'FLIGHT',
            titleSnapshot: 'Flight',
            metadata: {
              tourDepartureId: tour.id,
              tourDepartureVersion: tour.version,
            },
          },
          {
            clientKey: 'flight-return',
            kind: 'FLIGHT',
            titleSnapshot: 'Return',
          },
          {
            clientKey: 'transfer-outbound',
            kind: 'TRANSFER',
            titleSnapshot: 'Included transfer',
            metadata: { direction: 'OUTBOUND' },
          },
          {
            clientKey: 'transfer-return',
            kind: 'TRANSFER',
            titleSnapshot: 'Included transfer',
            metadata: { direction: 'RETURN' },
          },
        ],
        ticketSelections: [
          selection(tour.outbound, 'OUTBOUND'),
          selection(tour.returning!, 'RETURN'),
        ],
      };
      await expect(
        service.assertSalesSelection(salesInput, branchId),
      ).resolves.toBeUndefined();
      await service.setDepartureStatus(
        tour.id,
        { isActive: false, expectedVersion: 1 },
        actor,
        branchId,
      );
      await expect(
        service.assertSalesSelection(salesInput, branchId),
      ).rejects.toThrow('فروش این نوبت');
      await service.setDepartureStatus(
        tour.id,
        { isActive: true, expectedVersion: 2 },
        actor,
        branchId,
      );
      await expect(
        service.assertSalesSelection(salesInput, branchId),
      ).resolves.toBeUndefined();
      await expect(
        service.assertSalesSelection(salesInput, randomUUID()),
      ).rejects.toThrow();
      await expect(
        service.assertSalesSelection(
          { ...salesInput, ticketSelections: [] },
          branchId,
        ),
      ).rejects.toThrow();
      await expect(
        service.assertSalesSelection(
          { ...salesInput, services: salesInput.services.slice(0, 2) },
          branchId,
        ),
      ).rejects.toThrow();
      expect(
        (await service.createDeparture(input, salesActor, branchId, key)).data
          .id,
      ).toBe(tour.id);
      await expect(
        service.createDeparture(
          { ...input, packageVersion: 2 },
          actor,
          branchId,
          randomUUID(),
        ),
      ).rejects.toThrow();
      await expect(
        service.createDeparture(
          { ...input, startsOn: '2099-10-02' },
          actor,
          branchId,
          randomUUID(),
        ),
      ).rejects.toThrow();
      const selections = [
        selection(tour.outbound, 'OUTBOUND'),
        selection(tour.returning!, 'RETURN'),
      ];
      const sold = await Promise.all([
        tickets.reserve(selections, branchId, randomUUID(), 2),
        tickets.reserve([selections[1]!], branchId, randomUUID(), 1),
      ]);
      expect(sold.filter((result) => result.available)).toHaveLength(1);
      const oldBeforeRepeat = await client.ticketOfferCapacityAllocation.count({
        where: { offerId: returnOfferId, status: 'ACTIVE' },
      });
      const repeated = (
        await service.createDeparture(
          {
            ...input,
            startsOn: '2099-10-08',
            endsOn: '2099-10-15',
            outboundOfferId: await publish(false, '2099-10-08'),
            returnOfferId: await publish(true, '2099-10-15'),
          },
          actor,
          branchId,
          randomUUID(),
        )
      ).data;
      expect(repeated.id).not.toBe(tour.id);
      expect(repeated.remainingCapacity).toBe(2);
      expect(
        await client.ticketOfferCapacityAllocation.count({
          where: { offerId: returnOfferId, status: 'ACTIVE' },
        }),
      ).toBe(oldBeforeRepeat);
      expect(
        (
          await client.tourDeparture.findUniqueOrThrow({
            where: { id: tour.id },
          })
        ).startsOn.toISOString(),
      ).toBe('2099-10-01T00:00:00.000Z');
      await service.deletePackage(
        pack.id,
        { expectedVersion: pack.version },
        salesActor,
        branchId,
      );
      expect(
        await client.tourDeparture.count({
          where: { packageId: pack.id, isDeleted: true, isActive: false },
        }),
      ).toBe(3);
      expect(
        await client.ticketOfferCapacityAllocation.count({
          where: { offerId: returnOfferId, status: 'ACTIVE' },
        }),
      ).toBe(oldBeforeRepeat);
      await expect(
        service.assertSalesSelection(salesInput, branchId),
      ).rejects.toThrow('فروش این نوبت');
    });
  },
);
