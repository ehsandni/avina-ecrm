import { afterEach, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import type { AuthenticatedActor } from '@nora/contracts';
import { websiteAirlineDirectory } from './airline-directory';
import { SiteCommerceService } from './site-commerce.service';

const actor = {
  userId: 'site-user',
  branchIds: ['bound', 'other'],
  permissions: [],
  sessionId: '',
} as AuthenticatedActor;
const saved = process.env.SITE_COMMERCE_BINDINGS;
afterEach(() => {
  if (saved === undefined) delete process.env.SITE_COMMERCE_BINDINGS;
  else process.env.SITE_COMMERCE_BINDINGS = saved;
});
const row = (id: string, name = 'ERP Air', status = 'active') => ({
  id,
  name,
  status,
  code: 'QA',
  resource: 'airlines',
  attributes: {
    logoFileReference: '00000000-0000-4000-8000-000000000001',
    privateNote: 'PRIVATE',
  },
});

it('projects only active ERP airline identities and authorized sanitized artwork', async () => {
  const png = await sharp({
    create: { width: 8, height: 8, channels: 3, background: 'blue' },
  })
    .png()
    .toBuffer();
  const list = vi.fn().mockImplementation(async (_resource, query) => ({
    data: query.search
      ? [row('erp')]
      : [row('erp'), row('inactive', 'Other', 'inactive')],
    meta: { total: 2 },
  }));
  const previewWebsiteAirlineLogo = vi.fn().mockImplementation(async () => ({
    stream: Readable.from([png]),
    mimeType: 'image/png',
    sizeBytes: png.length,
    fileName: 'PRIVATE',
  }));
  const result = await websiteAirlineDirectory(
    actor,
    { list } as never,
    { previewWebsiteAirlineLogo } as never,
  );
  expect(result.data).toHaveLength(1);
  expect(result.data[0]).toEqual({
    id: 'erp',
    name: 'ERP Air',
    code: 'QA',
    logoSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(JSON.stringify(result)).not.toContain('PRIVATE');
  expect(JSON.stringify(result)).not.toContain('logoFileReference');
  expect(previewWebsiteAirlineLogo).toHaveBeenCalledWith(
    { airlineId: 'erp', documentId: '00000000-0000-4000-8000-000000000001' },
    actor,
  );
});

it('reads later pages without inventing a logo for missing artwork', async () => {
  const list = vi.fn().mockImplementation(async (_resource, query) => ({
    data: [row(`page-${query.page}`)],
    meta: { total: 101 },
  }));
  const result = await websiteAirlineDirectory(actor, { list } as never);
  expect(result.data.map((item) => item.id)).toEqual(['page-1', 'page-2']);
  expect(result.airlineLogos).toEqual([]);
  expect(result.data.every((item) => item.logoSha256 === null)).toBe(true);
});

it('keeps equally named ERP records separate and reads the attachment of each exact record', async () => {
  const png = await sharp({
    create: { width: 4, height: 4, channels: 3, background: 'red' },
  })
    .png()
    .toBuffer();
  const list = vi.fn().mockResolvedValue({
    data: [row('erp-a', 'Same Air'), row('erp-b', 'Same Air')],
    meta: { total: 2 },
  });
  const previewWebsiteAirlineLogo = vi.fn().mockImplementation(async () => ({
    stream: Readable.from([png]),
    mimeType: 'image/png',
    sizeBytes: png.length,
  }));
  const result = await websiteAirlineDirectory(
    actor,
    { list } as never,
    { previewWebsiteAirlineLogo } as never,
  );
  expect(result.data.map((item) => item.id)).toEqual(['erp-a', 'erp-b']);
  expect(result.data.every((item) => item.logoSha256 !== null)).toBe(true);
  expect(
    previewWebsiteAirlineLogo.mock.calls.map((call) => call[0].airlineId),
  ).toEqual(['erp-a', 'erp-b']);
  expect(list).toHaveBeenCalledTimes(1);
});

it('checks the bound NSS integration before accessing reference records and restricts the logo actor to its branch', async () => {
  process.env.SITE_COMMERCE_BINDINGS = JSON.stringify({
    nss: { userId: actor.userId, branchId: 'bound' },
  });
  const list = vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } });
  const service = new SiteCommerceService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { list } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  expect(() =>
    service.airlineDirectory('nss', { ...actor, userId: 'unbound' }),
  ).toThrow();
  expect(() => service.airlineDirectory('other-site', actor)).toThrow();
  expect(list).not.toHaveBeenCalled();
  expect((await service.airlineDirectory('nss', actor)).data).toEqual([]);
});
