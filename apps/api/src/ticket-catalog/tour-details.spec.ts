import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedActor } from '@nora/contracts';
import type { DatabaseService } from '../database/database.service';
import type { MasterTravelDirectory } from '../master-data/master-travel-directory';
import type { DocumentsService } from '../documents/documents.service';
import { TourPublicService } from './tour-public.service';

const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const actor: AuthenticatedActor = {
  userId: id,
  sessionId: id,
  branchIds: [id],
  permissions: [
    'ticket_catalog.manage',
    'ticket_catalog.read',
    'documents.metadata.read',
  ],
};
const input = {
  name: 'Synthetic tour',
  originId: id,
  destinationId: other,
  hotelIds: [],
  transferOutbound: false,
  transferReturn: false,
  visa: false,
  details: {
    version: 1,
    summary: 'Summary',
    basePrice: { amount: '111.125', currency: 'USD' },
    itinerary: [
      { title: 'First', startTime: '09:30' },
      { title: 'Second', stayDays: 2 },
    ],
  },
};
function setup(imagePatch = {}) {
  let saved: unknown;
  const upsert = vi.fn(async ({ create }: { create: object }) => {
    saved = { ...create, id, version: 1, createdAt: new Date('2026-01-01') };
    return saved;
  });
  const findImageTour = vi.fn(async () => null as { id: string } | null);
  const database = {
    client: {
      tourPackage: {
        findUnique: vi.fn(async () => null),
        upsert,
        findFirst: findImageTour,
        findMany: vi.fn(async () => [saved]),
      },
    },
  } as unknown as DatabaseService;
  const references = {
    assertTourReferences: vi.fn(async () => {}),
  } as unknown as MasterTravelDirectory;
  const detail = vi.fn(async () => ({
    data: {
      type: { domain: 'BRAND' },
      branchId: id,
      archiveStatus: 'ACTIVE',
      confidentiality: 'INTERNAL',
      requiresStepUpVerification: false,
      currentVersion: { scanStatus: 'CLEAN', detectedMimeType: 'image/png' },
      capabilities: { viewFile: true },
      ...imagePatch,
    },
  }));
  const canAttachTourImage = vi.fn(async () => false);
  const previewTourImage = vi.fn(async () => ({ mimeType: 'image/png' }));
  const documents = {
    detail,
    canAttachTourImage,
    previewTourImage,
  } as unknown as DocumentsService;
  return {
    service: new TourPublicService(database, references, documents),
    upsert,
    detail,
    canAttachTourImage,
    previewTourImage,
    findImageTour,
  };
}
describe('tour details persistence boundary', () => {
  it('persists and reloads both airport codes and the combined-tour flag', async () => {
    const { service } = setup();
    const details = {
      version: 1,
      originAirportCode: 'IKA',
      destinationAirportCode: 'AYT',
      isCombined: true,
    };
    const created = await service.createPackage(
      { ...input, details },
      actor,
      id,
      'combined-airports',
    );
    expect(created.data.details).toEqual(details);
    expect((await service.packages(actor)).data[0]?.details).toEqual(details);
  });
  it.each([
    { originId: '', destinationId: '' },
    { originId: id, destinationId: '' },
    { originId: '', destinationId: other },
  ])(
    'blocks scheduling an incomplete route %j before reading offers',
    async (route) => {
      const findOffer = vi.fn();
      const tx = {
        tourPackage: {
          updateMany: vi.fn(async () => ({ count: 1 })),
          findFirst: vi.fn(async () => ({
            id,
            branchId: id,
            version: 1,
            createdAt: new Date(),
            definition: { ...input, ...route },
          })),
        },
        ticketPublishedOffer: { findFirst: findOffer },
      };
      const database = {
        client: {
          tourDeparture: { findUnique: vi.fn(async () => null) },
          $transaction: async (run: (client: typeof tx) => Promise<unknown>) =>
            run(tx),
        },
      } as unknown as DatabaseService;
      const service = new TourPublicService(
        database,
        {} as MasterTravelDirectory,
      );
      await expect(
        service.createDeparture(
          {
            packageId: id,
            packageVersion: 1,
            startsOn: '2099-10-01',
            endsOn: '2099-10-08',
            outboundOfferId: other,
          },
          actor,
          id,
          'draft-schedule',
        ),
      ).rejects.toThrow('شهر مبدأ و مقصد');
      expect(findOffer).not.toHaveBeenCalled();
    },
  );
  it('creates and reloads a title-only definition without requiring optional controls', async () => {
    const { service } = setup();
    const created = await service.createPackage(
      { name: '  Minimal tour  ' },
      actor,
      id,
      'minimal-create',
    );
    expect(created.data).toMatchObject({
      name: 'Minimal tour',
      originId: '',
      destinationId: '',
      hotelIds: [],
      visa: false,
    });
    expect((await service.packages(actor)).data[0]).toEqual(created.data);
  });
  it('writes extended definition unchanged and returns it on list/reload', async () => {
    const { service, upsert } = setup();
    const result = await service.createPackage(input, actor, id, 'test-create');
    expect(result.data.details).toEqual(input.details);
    expect((await service.packages(actor)).data[0]?.details).toEqual(
      input.details,
    );
    expect(upsert.mock.calls[0]?.[0].create).toMatchObject({
      definition: input,
    });
  });
  it('allows the Sales-only tour permission to create definitions without general ticket management', async () => {
    const { service, upsert } = setup();
    const salesActor: AuthenticatedActor = {
      ...actor,
      permissions: ['ticket_catalog.tours.manage'],
    };
    const result = await service.createPackage(
      input,
      salesActor,
      id,
      'sales-create',
    );
    expect(result.data.name).toBe('Synthetic tour');
    expect(upsert).toHaveBeenCalledTimes(1);
  });
  it('uses public Documents validation before saving an image reference', async () => {
    const { service, detail } = setup();
    await service.createPackage(
      { ...input, details: { ...input.details, imageDocumentId: other } },
      actor,
      id,
      'image',
    );
    expect(detail).toHaveBeenCalledWith(other, actor, {});
  });
  it.each([
    { type: { domain: 'CUSTOMER' } },
    { branchId: other },
    { archiveStatus: 'ARCHIVED' },
    { confidentiality: 'RESTRICTED' },
    { requiresStepUpVerification: true },
    { capabilities: { viewFile: false } },
    {
      currentVersion: { scanStatus: 'PENDING', detectedMimeType: 'image/png' },
    },
    {
      currentVersion: {
        scanStatus: 'CLEAN',
        detectedMimeType: 'image/svg+xml',
      },
    },
  ])('rejects unauthorized or unsafe images %j', async (patch) => {
    const { service, upsert } = setup(patch);
    await expect(
      service.createPackage(
        { ...input, details: { ...input.details, imageDocumentId: other } },
        actor,
        id,
        'image',
      ),
    ).rejects.toThrow();
    expect(upsert).not.toHaveBeenCalled();
  });
  it('attaches a verified upload with tour management permission alone', async () => {
    const { service, canAttachTourImage, detail } = setup();
    const manager: AuthenticatedActor = {
      ...actor,
      permissions: ['ticket_catalog.tours.manage'],
    };
    canAttachTourImage.mockResolvedValue(true);
    const result = await service.createPackage(
      { ...input, details: { ...input.details, imageDocumentId: other } },
      manager,
      id,
      'tour-photo',
    );
    expect(result.data.details?.imageDocumentId).toBe(other);
    expect(canAttachTourImage).toHaveBeenCalledWith(other, id, manager, false);
    expect(detail).not.toHaveBeenCalled();
  });

  it('only trusts a saved image reference from the authorized branch when previewing', async () => {
    const { service, previewTourImage, findImageTour } = setup();
    const manager: AuthenticatedActor = {
      ...actor,
      permissions: ['ticket_catalog.tours.manage'],
    };
    await expect(
      service.previewPackageImage(other, other, manager),
    ).rejects.toMatchObject({ status: 403 });
    expect(findImageTour).not.toHaveBeenCalled();
    findImageTour.mockResolvedValue({ id });
    await service.previewPackageImage(other, id, manager);
    expect(findImageTour).toHaveBeenCalledWith({
      where: {
        branchId: id,
        archivedAt: null,
        definition: { path: ['details', 'imageDocumentId'], equals: other },
      },
      select: { id: true },
    });
    expect(previewTourImage).toHaveBeenCalledWith(other, id, manager, true);
  });

  it('rejects a general archive image without scoped or metadata access', async () => {
    const { service, upsert } = setup();
    await expect(
      service.createPackage(
        { ...input, details: { ...input.details, imageDocumentId: other } },
        { ...actor, permissions: ['ticket_catalog.manage'] },
        id,
        'image',
      ),
    ).rejects.toThrow();
    expect(upsert).not.toHaveBeenCalled();
  });
});
