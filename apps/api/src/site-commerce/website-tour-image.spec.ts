import { afterEach, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import type { AuthenticatedActor } from '@nora/contracts';
import { SiteCommerceService } from './site-commerce.service';
afterEach(() => vi.unstubAllEnvs());
async function fixture() {
  vi.stubEnv(
    'SITE_COMMERCE_BINDINGS',
    JSON.stringify({ nss: { userId: 'website', branchId: 'branch' } }),
  );
  const actor = {
    userId: 'website',
    branchIds: ['branch'],
    permissions: ['sales.contracts.create'],
    sessionId: '',
  } as AuthenticatedActor;
  const png = await sharp({
    create: { width: 1600, height: 1000, channels: 3, background: 'blue' },
  })
    .png()
    .toBuffer();
  const findFirst = vi
    .fn()
    .mockResolvedValue({ kind: 'tour', resourceId: 'departure' });
  const previewWebsiteTourImage = vi.fn().mockImplementation(async () => ({
    stream: Readable.from([png]),
    sizeBytes: png.length,
    mimeType: 'image/png',
  }));
  const service = new SiteCommerceService(
    { client: { websitePublication: { findFirst } } } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { previewWebsiteTourImage } as never,
  );
  const tour = {
    isActive: true,
    package: {
      publicationStatus: 'PUBLISHED',
      details: { imageDocumentId: 'photo' },
    },
  };
  vi.spyOn(
    service as unknown as { websiteTour: () => Promise<unknown> },
    'websiteTour',
  ).mockResolvedValue(tour);
  return { service, actor, findFirst, previewWebsiteTourImage, tour };
}
it('exports bounded, metadata-free WebP from the exact published tour photo', async () => {
  const f = await fixture();
  const { data } = await f.service.tourImage(
    'nss',
    'publication',
    'photo',
    f.actor,
  );
  const bytes = Buffer.from(data.dataBase64, 'base64');
  const meta = await sharp(bytes).metadata();
  expect(meta.format).toBe('webp');
  expect(meta.width).toBeLessThanOrEqual(1280);
  expect(meta.height).toBeLessThanOrEqual(960);
  expect(meta.exif).toBeUndefined();
  expect(bytes.length).toBeLessThanOrEqual(375000);
  expect(f.findFirst).toHaveBeenCalledWith({
    where: {
      id: 'publication',
      siteCode: 'nss',
      branchId: 'branch',
      enabled: true,
      kind: { in: ['tour', 'floating-tour'] },
    },
  });
  expect(f.previewWebsiteTourImage).toHaveBeenCalledWith(
    'photo',
    'branch',
    f.actor,
  );
});
it('denies unrelated photos, unpublished products and unbound actors before opening a file', async () => {
  const f = await fixture();
  await expect(
    f.service.tourImage('nss', 'publication', 'other', f.actor),
  ).rejects.toThrow();
  f.findFirst.mockResolvedValueOnce(null);
  await expect(
    f.service.tourImage('nss', 'publication', 'photo', f.actor),
  ).rejects.toThrow();
  f.tour.isActive = false;
  await expect(
    f.service.tourImage('nss', 'publication', 'photo', f.actor),
  ).rejects.toThrow();
  await expect(
    f.service.tourImage('nss', 'publication', 'photo', {
      ...f.actor,
      userId: 'other',
    }),
  ).rejects.toThrow();
  expect(f.previewWebsiteTourImage).not.toHaveBeenCalled();
});
