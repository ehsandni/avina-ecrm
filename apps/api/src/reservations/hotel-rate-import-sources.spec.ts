import { expect, it, vi } from 'vitest';
import type { AuthenticatedActor } from '@nora/contracts';
import type { DatabaseService } from '../database/database.service';
import { HotelRateImportSources } from './hotel-rate-import-sources';
const branch = '11111111-1111-4111-8111-111111111111';
const city = '22222222-2222-4222-8222-222222222222';
const actor = (permissions: string[], branchIds = [branch]) =>
  ({
    userId: '33333333-3333-4333-8333-333333333333',
    permissions,
    branchIds,
  }) as AuthenticatedActor;
it('permits a read-only viewer to see and download the latest original source but forbids upload and another branch', async () => {
  const query = vi.fn().mockResolvedValue([
    {
      id: city,
      branchId: branch,
      cityId: city,
      fileName: 'rates.xlsx',
      createdAt: new Date(),
      content: Buffer.from('PKsource'),
    },
  ]);
  const write = vi.fn();
  const db = {
    client: { $queryRaw: query, $executeRaw: write },
  } as unknown as DatabaseService;
  const service = new HotelRateImportSources(db),
    viewer = actor(['reservations.read']);
  expect(await service.latest(viewer, branch, city)).toMatchObject({
    fileName: 'rates.xlsx',
  });
  const download = await service.download(viewer, city);
  const chunks: Buffer[] = [];
  for await (const chunk of download.getStream())
    chunks.push(Buffer.from(chunk));
  expect(Buffer.concat(chunks).toString()).toBe('PKsource');
  await expect(
    service.save(viewer, branch, city, {
      originalname: 'rates.xlsx',
      buffer: Buffer.from('PKsource'),
    }),
  ).rejects.toThrow();
  await expect(
    service.latest(actor(['reservations.read'], []), branch, city),
  ).rejects.toThrow();
  expect(write).not.toHaveBeenCalled();
});
it('stores the exact uploaded bytes under the authorized branch and rejects non-workbook names', async () => {
  const write = vi.fn().mockResolvedValue(1),
    db = { client: { $executeRaw: write } } as unknown as DatabaseService;
  const service = new HotelRateImportSources(db),
    uploader = actor(['reservations.hotel_purchase.write']);
  await service.save(uploader, branch, city, {
    originalname: 'rates.xlsx',
    buffer: Buffer.from('PKoriginal'),
  });
  expect(write).toHaveBeenCalledOnce();
  await expect(
    service.save(uploader, branch, city, {
      originalname: 'rates.html',
      buffer: Buffer.from('PKoriginal'),
    }),
  ).rejects.toThrow();
  expect(write).toHaveBeenCalledOnce();
});

it('accepts the existing 15 MiB workbook limit and refuses larger originals before writing', async () => {
  const write = vi.fn().mockResolvedValue(1),
    db = { client: { $executeRaw: write } } as unknown as DatabaseService;
  const service = new HotelRateImportSources(db),
    uploader = actor(['reservations.hotel_purchase.write']);
  const buffer = Buffer.alloc(15 * 1024 * 1024);
  buffer.write('PK');
  await service.save(uploader, branch, city, {
    originalname: 'rates.xlsx',
    buffer,
  });
  const tooLarge = Buffer.alloc(buffer.length + 1);
  tooLarge.write('PK');
  await expect(
    service.save(uploader, branch, city, {
      originalname: 'rates.xlsx',
      buffer: tooLarge,
    }),
  ).rejects.toThrow();
  expect(write).toHaveBeenCalledOnce();
});

it('scopes history metadata to the authorized branch and city and pages five at a time', async () => {
  const query = vi
    .fn()
    .mockResolvedValue(Array.from({ length: 6 }, (_, id) => ({ id })));
  const service = new HotelRateImportSources({
    client: { $queryRaw: query },
  } as unknown as DatabaseService);
  const viewer = actor(['reservations.read']);
  await expect(service.history(viewer, branch, city, 2)).resolves.toEqual({
    items: [0, 1, 2, 3, 4].map((id) => ({ id })),
    hasMore: true,
  });
  expect(query.mock.calls[0]!.slice(1)).toEqual([branch, city, 6, 5]);
  expect(query.mock.calls[0]![0].join('')).not.toContain('content');
  await expect(
    service.history(actor(['reservations.read'], []), branch, city, 1),
  ).rejects.toThrow();
  await expect(service.history(viewer, branch, city, 0)).rejects.toThrow();
  expect(query).toHaveBeenCalledTimes(1);
});
