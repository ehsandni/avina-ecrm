import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createDatabaseClient } from '@nora/database';
import type { AuthenticatedActor } from '@nora/contracts';
import { TourPublicService } from './tour-public.service';

describe.skipIf(process.env.NORA_RUN_TOUR_DELETE_POSTGRES_TESTS !== '1')(
  'tour deletion transaction',
  () => {
    const client = createDatabaseClient(
      process.env.DATABASE_URL ?? 'postgresql://unused:unused@localhost/unused',
    );
    afterAll(() => client.$disconnect());

    async function fixture() {
      const branch = await client.branch.create({
        data: {
          code: `delete-${randomUUID()}`.slice(0, 40),
          name: 'Synthetic tour deletion',
        },
      });
      const user = await client.user.create({
        data: {
          username: `delete-${randomUUID()}`,
          displayName: 'Synthetic deletion actor',
          passwordHash: 'not-a-login-hash',
        },
      });
      const actor: AuthenticatedActor = {
        userId: user.id,
        sessionId: randomUUID(),
        branchIds: [branch.id],
        permissions: ['ticket_catalog.tours.manage'],
      };
      const definition = {
        name: 'Synthetic retained tour',
        originId: randomUUID(),
        destinationId: randomUUID(),
        hotelIds: [],
        transferOutbound: false,
        transferReturn: false,
        visa: false,
      };
      const pack = await client.tourPackage.create({
        data: {
          branchId: branch.id,
          name: definition.name,
          definition,
          createdByUserId: user.id,
          createKey: randomUUID(),
          fingerprint: 'a'.repeat(64),
        },
      });
      const offer = await client.ticketPublishedOffer.create({
        data: {
          branchId: branch.id,
          originId: definition.originId,
          destinationId: definition.destinationId,
          departureAt: new Date('2099-01-01T10:00:00Z'),
          arrivalAt: new Date('2099-01-01T12:00:00Z'),
          carrierName: 'Synthetic carrier',
          serviceNumber: 'TEST',
          cabinClassCode: 'ECONOMY',
          totalCapacity: 10,
          createdByUserId: user.id,
          createKey: randomUUID(),
          fingerprint: 'b'.repeat(64),
        },
      });
      const allocation = await client.ticketOfferCapacityAllocation.create({
        data: {
          offerId: offer.id,
          contractId: randomUUID(),
          direction: 'OUTBOUND',
          quantity: 2,
        },
      });
      const departures = [];
      for (let index = 0; index < 3; index++)
        departures.push(
          await client.tourDeparture.create({
            data: {
              branchId: branch.id,
              packageId: pack.id,
              packageVersion: 1,
              startsOn: new Date('2099-01-01'),
              endsOn: new Date('2099-01-08'),
              outboundOfferId: offer.id,
              createdByUserId: user.id,
              createKey: randomUUID(),
              fingerprint: 'c'.repeat(64),
              isActive: index === 0,
              isDeleted: index === 2,
            },
          }),
        );
      for (const [index, departure] of departures.entries())
        await client.websitePublication.create({
          data: {
            branchId: branch.id,
            kind: 'tour',
            resourceId: departure.id,
            siteCode: index === 0 ? 'nss' : 'jahan-bastan',
            enabled: true,
          },
        });
      const service = new TourPublicService({ client } as never, {} as never);
      return { actor, branch, pack, offer, allocation, departures, service };
    }

    it('retires all periods and published sites but preserves source facts and booked capacity', async () => {
      const f = await fixture();
      expect(
        await f.service.deletionSites(
          f.pack.id,
          'floating-tour',
          f.actor,
          f.branch.id,
        ),
      ).toEqual({ data: ['jahan-bastan', 'nss'] });
      await expect(
        f.service.deletePackage(
          f.pack.id,
          { expectedVersion: 1, siteCodes: ['nss'] },
          f.actor,
          f.branch.id,
        ),
      ).rejects.toThrow('همه سایت');
      expect(
        (
          await client.tourPackage.findUniqueOrThrow({
            where: { id: f.pack.id },
          })
        ).archivedAt,
      ).toBeNull();
      expect(
        await client.tourDeparture.count({
          where: { packageId: f.pack.id, isDeleted: false },
        }),
      ).toBe(2);
      await f.service.deletePackage(
        f.pack.id,
        { expectedVersion: 1, siteCodes: ['nss', 'jahan-bastan'] },
        f.actor,
        f.branch.id,
      );
      const pack = await client.tourPackage.findUniqueOrThrow({
        where: { id: f.pack.id },
      });
      expect(pack.archivedAt).toBeInstanceOf(Date);
      expect(pack.definition).toEqual(f.pack.definition);
      expect(pack.version).toBe(2);
      for (const before of f.departures) {
        const after = await client.tourDeparture.findUniqueOrThrow({
          where: { id: before.id },
        });
        expect(after).toEqual({
          ...before,
          isActive: false,
          isDeleted: true,
          salesVersion: before.isDeleted
            ? before.salesVersion
            : before.salesVersion + 1,
        });
      }
      expect(
        await client.tourDepartureLifecycleRevision.count({
          where: {
            departureId: { in: f.departures.map((d) => d.id) },
            status: 'DELETED',
            actorUserId: f.actor.userId,
          },
        }),
      ).toBe(2);
      expect(
        await client.websitePublication.count({
          where: { branchId: f.branch.id, enabled: true },
        }),
      ).toBe(0);
      expect(
        await client.ticketPublishedOffer.findUniqueOrThrow({
          where: { id: f.offer.id },
        }),
      ).toEqual(f.offer);
      expect(
        await client.ticketOfferCapacityAllocation.findUniqueOrThrow({
          where: { id: f.allocation.id },
        }),
      ).toEqual(f.allocation);
      expect((await f.service.packages(f.actor)).data).toEqual([]);
      expect((await f.service.departures(f.actor, true, true)).data).toEqual(
        [],
      );
      expect((await f.service.pricingDepartures([f.branch.id])).data).toEqual(
        [],
      );
      expect(
        (await f.service.pricingDeparture(f.departures[0]!.id, [f.branch.id]))
          .id,
      ).toBe(f.departures[0]!.id);
    });

    it('rolls back publication changes and retirement when writing a lifecycle revision fails', async () => {
      const f = await fixture();
      await client.tourDepartureLifecycleRevision.create({
        data: {
          departureId: f.departures[0]!.id,
          version: 2,
          status: 'PAUSED',
          actorUserId: f.actor.userId,
        },
      });
      await expect(
        f.service.deletePackage(
          f.pack.id,
          { expectedVersion: 1, siteCodes: ['nss', 'jahan-bastan'] },
          f.actor,
          f.branch.id,
        ),
      ).rejects.toThrow();
      expect(
        await client.tourPackage.findUniqueOrThrow({
          where: { id: f.pack.id },
        }),
      ).toEqual(f.pack);
      for (const before of f.departures)
        expect(
          await client.tourDeparture.findUniqueOrThrow({
            where: { id: before.id },
          }),
        ).toEqual(before);
      expect(
        await client.websitePublication.count({
          where: { branchId: f.branch.id, enabled: true, version: 1 },
        }),
      ).toBe(3);
    });
  },
);
