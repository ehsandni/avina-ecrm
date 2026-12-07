import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedActor } from '@nora/contracts';
import type { DatabaseService } from '../database/database.service';
import type { MasterTravelDirectory } from '../master-data/master-travel-directory';
import { TourPublicService } from './tour-public.service';

const id = '00000000-0000-4000-8000-000000000001';
const branch = id;
const otherBranch = '00000000-0000-4000-8000-000000000002';
const salesActor: AuthenticatedActor = {
  userId: id,
  sessionId: id,
  branchIds: [branch],
  permissions: ['ticket_catalog.tours.manage'],
};
function setup({
  lockCount = 1,
  departures = 0,
  exists = true,
  floatingPrices = false,
  history = false,
  sites = [],
  departureChanged = 1,
}: {
  lockCount?: number;
  departures?: number;
  exists?: boolean;
  floatingPrices?: boolean;
  history?: boolean;
  sites?: string[];
  departureChanged?: number;
} = {}) {
  const updateMany = vi.fn(async () => ({ count: lockCount }));
  const findFirst = vi.fn(async () => (exists ? { id } : null));
  const deleteMany = vi.fn(async () => ({ count: 1 }));
  const findDepartures = vi.fn(async () => [
    ...Array.from({ length: departures }, (_, index) => ({
      id: `departure-${index}`,
      salesVersion: 4,
      isDeleted: false,
    })),
    ...(history
      ? [{ id: 'historical', salesVersion: 5, isDeleted: true }]
      : []),
  ]);
  const update = vi.fn();
  const tx = {
    websitePublication: {
      findMany: vi
        .fn()
        .mockResolvedValue(sites.map((siteCode) => ({ siteCode }))),
      updateMany: vi.fn().mockResolvedValue({ count: sites.length }),
    },
    tourPackage: { updateMany, findFirst, deleteMany, update },
    tourDeparture: {
      findMany: findDepartures,
      updateMany: vi.fn().mockResolvedValue({ count: departureChanged }),
    },
    tourDepartureLifecycleRevision: { create: vi.fn() },
    floatingTourSaleCatalog: {
      findUnique: vi
        .fn()
        .mockResolvedValue(floatingPrices ? { packageId: id } : null),
    },
  };
  const transaction = vi.fn(
    async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
  );
  const database = { client: { ...tx, $transaction: transaction } };
  const references = { assertTourReferences: vi.fn(async () => {}) };
  return {
    service: new TourPublicService(
      database as unknown as DatabaseService,
      references as unknown as MasterTravelDirectory,
    ),
    updateMany,
    update,
    findFirst,
    deleteMany,
    findDepartures,
    tx,
    transaction,
  };
}

describe('tour definition deletion', () => {
  it('lets the Sales-specific permission delete an unreferenced tour with optimistic versioning', async () => {
    const { service, updateMany, deleteMany, findDepartures } = setup();
    await expect(
      service.deletePackage(id, { expectedVersion: 3 }, salesActor, branch),
    ).resolves.toEqual({ data: { id, deleted: true } });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id, branchId: branch, version: 3, archivedAt: null },
      data: { version: { increment: 0 } },
    });
    expect(findDepartures).toHaveBeenCalledWith({
      where: { packageId: id, branchId: branch },
      select: { id: true, salesVersion: true, isDeleted: true },
      orderBy: { id: 'asc' },
    });
    expect(deleteMany).toHaveBeenCalledWith({
      where: { id, branchId: branch, version: 3 },
    });
  });

  it('archives a floating tour with retained sale prices', async () => {
    const { service, update, deleteMany } = setup({ floatingPrices: true });
    await expect(
      service.deletePackage(id, { expectedVersion: 3 }, salesActor, branch),
    ).resolves.toEqual({ data: { id, deleted: true } });
    expect(update).toHaveBeenCalledWith({
      where: { id },
      data: { archivedAt: expect.any(Date), version: { increment: 1 } },
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('archives a tour and retires all live departures while retaining historical rows', async () => {
    const { service, deleteMany, update, tx } = setup({
      departures: 2,
      history: true,
    });
    await expect(
      service.deletePackage(id, { expectedVersion: 1 }, salesActor, branch),
    ).resolves.toEqual({ data: { id, deleted: true } });
    expect(update).toHaveBeenCalledWith({
      where: { id },
      data: { archivedAt: expect.any(Date), version: { increment: 1 } },
    });
    expect(tx.tourDeparture.updateMany).toHaveBeenCalledTimes(2);
    for (let index = 0; index < 2; index++) {
      expect(tx.tourDeparture.updateMany).toHaveBeenCalledWith({
        where: {
          id: `departure-${index}`,
          branchId: branch,
          isDeleted: false,
          salesVersion: 4,
        },
        data: {
          isActive: false,
          isDeleted: true,
          salesVersion: { increment: 1 },
        },
      });
      expect(tx.tourDepartureLifecycleRevision.create).toHaveBeenCalledWith({
        data: {
          departureId: `departure-${index}`,
          version: 5,
          status: 'DELETED',
          actorUserId: salesActor.userId,
        },
      });
    }
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('lists and requires sites of every departure before retiring the package', async () => {
    const { service, tx, update } = setup({
      departures: 2,
      sites: ['nss', 'jahan-bastan'],
    });
    expect(
      await service.deletionSites(id, 'floating-tour', salesActor, branch),
    ).toEqual({ data: ['nss', 'jahan-bastan'] });
    const subjects = [
      { branchId: branch, kind: 'floating-tour', resourceId: id },
      { branchId: branch, kind: 'tour', resourceId: 'departure-0' },
      { branchId: branch, kind: 'tour', resourceId: 'departure-1' },
    ];
    expect(tx.websitePublication.findMany).toHaveBeenCalledWith({
      where: { OR: subjects, enabled: true },
      select: { siteCode: true },
      distinct: ['siteCode'],
      orderBy: { siteCode: 'asc' },
    });
    await expect(
      service.deletePackage(
        id,
        { expectedVersion: 1, siteCodes: ['nss'] },
        salesActor,
        branch,
      ),
    ).rejects.toThrow('همه سایت');
    expect(tx.tourDeparture.updateMany).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    await service.deletePackage(
      id,
      { expectedVersion: 1, siteCodes: ['nss', 'jahan-bastan'] },
      salesActor,
      branch,
    );
    expect(tx.websitePublication.updateMany).toHaveBeenCalledWith({
      where: {
        OR: subjects,
        enabled: true,
        siteCode: { in: ['nss', 'jahan-bastan'] },
      },
      data: { enabled: false, salesStopped: true, version: { increment: 1 } },
    });
  });

  it('rejects concurrent departure changes instead of overwriting lifecycle history', async () => {
    const { service, tx, update } = setup({
      departures: 1,
      departureChanged: 0,
    });
    await expect(
      service.deletePackage(id, { expectedVersion: 1 }, salesActor, branch),
    ).rejects.toThrow('نسخه تغییر');
    expect(tx.tourDepartureLifecycleRevision.create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('archives the definition after its final departure has been deleted', async () => {
    const { service, update, deleteMany } = setup({ history: true });
    await expect(
      service.deletePackage(id, { expectedVersion: 3 }, salesActor, branch),
    ).resolves.toEqual({ data: { id, deleted: true } });
    expect(update).toHaveBeenCalledWith({
      where: { id },
      data: { archivedAt: expect.any(Date), version: { increment: 1 } },
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('rejects a stale editor before counting or deleting departures', async () => {
    const { service, findFirst, findDepartures, deleteMany } = setup({
      lockCount: 0,
    });
    await expect(
      service.deletePackage(id, { expectedVersion: 1 }, salesActor, branch),
    ).rejects.toThrow('نسخه تور تغییر کرده است');
    expect(findFirst).toHaveBeenCalled();
    expect(findDepartures).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('reports a missing tour without attempting a delete', async () => {
    const { service, deleteMany } = setup({ lockCount: 0, exists: false });
    await expect(
      service.deletePackage(id, { expectedVersion: 1 }, salesActor, branch),
    ).rejects.toThrow('یافت نشد');
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('enforces branch scope, permission and a valid version', async () => {
    const { service, transaction } = setup();
    await expect(
      service.deletePackage(
        id,
        { expectedVersion: 1 },
        salesActor,
        otherBranch,
      ),
    ).rejects.toThrow('مجوز');
    await expect(
      service.deletePackage(
        id,
        { expectedVersion: 1 },
        { ...salesActor, permissions: ['ticket_catalog.read'] },
        branch,
      ),
    ).rejects.toThrow('مجوز');
    await expect(
      service.deletePackage(id, { expectedVersion: 0 }, salesActor, branch),
    ).rejects.toThrow('نسخه تور لازم است');
    expect(transaction).not.toHaveBeenCalled();
  });
});
