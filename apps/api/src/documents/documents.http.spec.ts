import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

import { ForbiddenException, ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AuthenticatedActor } from '@nora/contracts';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthGuard } from '../iam/auth.guard';
import { IamService } from '../iam/iam.service';
import { PermissionGuard } from '../iam/permission.guard';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { LocalDocumentStorage } from './documents.storage';

const branchId = '33333333-3333-4333-8333-333333333333';
const actor: AuthenticatedActor = {
  userId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
  branchIds: [branchId],
  permissions: [
    'documents.list',
    'documents.metadata.read',
    'documents.file.read',
    'documents.download',
    'documents.upload',
    'documents.audit.read',
    'documents.sales.read',
    'documents.metadata.update',
    'documents.delete',
    'documents.restore',
  ],
};

describe('Documents HTTP boundary', () => {
  let app: INestApplication;
  const service = {
    incomingList: vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } }),
    incomingOptions: vi.fn().mockResolvedValue({ data: {} }),
    list: vi.fn().mockResolvedValue({
      data: [],
      meta: { page: 1, pageSize: 25, total: 0, totalPages: 1 },
    }),
    options: vi.fn().mockResolvedValue({ data: {} }),
    tourImageOptions: vi.fn().mockResolvedValue({ data: {} }),
    uploadTourImage: vi.fn().mockResolvedValue({ data: { id: 'tour-image' } }),
    caseOptions: vi.fn().mockResolvedValue({
      data: [],
      meta: { hasMore: false, limit: 20 },
    }),
    upload: vi.fn().mockResolvedValue({ data: { id: 'document-id' } }),
    update: vi.fn().mockResolvedValue({ data: { id: 'document-id' } }),
    archive: vi.fn().mockResolvedValue({ data: { id: 'document-id' } }),
    restore: vi.fn().mockResolvedValue({ data: { id: 'document-id' } }),
    bulk: vi.fn().mockResolvedValue({ data: { updatedCount: 1 } }),
    permanentlyDelete: vi.fn().mockResolvedValue(undefined),
    detail: vi.fn().mockResolvedValue({ data: { id: 'document-id' } }),
    audit: vi.fn().mockResolvedValue({ data: [] }),
    createAccessGrant: vi.fn().mockResolvedValue({
      data: {
        token: 'one-time-grant',
        purpose: 'PREVIEW',
        expiresAt: '2026-09-07T12:02:00.000Z',
      },
    }),
    download: vi.fn().mockResolvedValue({
      stream: Readable.from(Buffer.from('%PDF-test')),
      fileName: 'contract.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 9,
    }),
    preview: vi.fn().mockResolvedValue({
      stream: Readable.from(Buffer.from([0xff, 0xd8, 0xff, 0xd9])),
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 4,
    }),
  };
  const storage = {
    putQuarantinedStream: vi.fn(
      async (_key: string, input: AsyncIterable<Uint8Array>) => {
        for await (const chunk of input)
          expect(chunk.byteLength).toBeGreaterThan(0);
      },
    ),
    removeQuarantined: vi.fn().mockResolvedValue(undefined),
  };
  const iam = {
    authenticate: vi.fn().mockResolvedValue(actor),
    assertPermissions: vi.fn(),
  };

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [DocumentsController],
      providers: [
        { provide: DocumentsService, useValue: service },
        { provide: LocalDocumentStorage, useValue: storage },
        AuthGuard,
        PermissionGuard,
        { provide: IamService, useValue: iam },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    if (app) await app.close();
    vi.clearAllMocks();
  });

  it('routes tour managers through dedicated image endpoints without demanding archive grants', async () => {
    const manager: AuthenticatedActor = {
      ...actor,
      permissions: ['ticket_catalog.tours.manage'],
    };
    iam.authenticate.mockResolvedValueOnce(manager);
    await request(app.getHttpServer())
      .get('/api/v1/documents/tour-image/options')
      .query({ branchId })
      .set('Cookie', 'nora_access=tour')
      .expect(200);
    expect(iam.assertPermissions).toHaveBeenLastCalledWith(manager, []);
    expect(service.tourImageOptions).toHaveBeenCalledWith(branchId, manager);

    iam.authenticate.mockResolvedValueOnce(manager);
    await request(app.getHttpServer())
      .post('/api/v1/documents/tour-image')
      .set('Cookie', 'nora_access=tour')
      .field('title', 'Tour photo')
      .field('branchId', branchId)
      .field('documentTypeId', branchId)
      .field('categoryId', branchId)
      .field('ownerUserId', manager.userId)
      .attach('file', Buffer.from('test'), {
        filename: 'tour.png',
        contentType: 'image/png',
      })
      .expect(201);
    expect(iam.assertPermissions).toHaveBeenLastCalledWith(manager, []);
    expect(service.uploadTourImage).toHaveBeenCalledWith(
      expect.objectContaining({ branchId }),
      expect.objectContaining({ mimetype: 'image/png' }),
      manager,
      expect.any(Object),
    );
  });

  it('allows authenticated staff on incoming routes while retaining general archive grants', async () => {
    iam.authenticate.mockResolvedValueOnce({ ...actor, permissions: [] });
    await request(app.getHttpServer())
      .get('/api/v1/documents/incoming')
      .set('Cookie', 'nora_access=staff')
      .expect(200);
    expect(service.incomingList).toHaveBeenCalled();
    iam.assertPermissions.mockImplementationOnce((_actor, required) => {
      if (required.length) throw new ForbiddenException();
    });
    await request(app.getHttpServer())
      .get('/api/v1/documents')
      .set('Cookie', 'nora_access=staff')
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/documents/incoming')
      .expect(401);
  });
  it('validates and forwards server-side list filters with actor scope', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/documents')
      .query({
        domain: 'SALES',
        sourceModule: 'customers',
        sourceEntityType: 'Customer',
        sourceEntityId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        categoryId: '66666666-6666-4666-8666-666666666666',
        branchId,
        scanStatus: 'CLEAN',
        personalView: 'UPLOADED',
        createdFrom: '2026-08-01',
        createdTo: '2026-08-31',
        sortBy: 'archiveCode',
        sortDirection: 'asc',
        page: 1,
        pageSize: 25,
      })
      .set('Cookie', 'nora_access=test')
      .expect(200);

    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(service.list).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'SALES',
        sourceModule: 'customers',
        sourceEntityType: 'Customer',
        sourceEntityId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        categoryId: '66666666-6666-4666-8666-666666666666',
        branchId,
        scanStatus: 'CLEAN',
        personalView: 'UPLOADED',
        createdFrom: '2026-08-01',
        sortBy: 'archiveCode',
      }),
      actor,
    );
    expect(iam.assertPermissions).toHaveBeenCalledWith(actor, [
      'documents.list',
    ]);
  });

  it('rejects invalid list values before reaching the service', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/documents')
      .query({ domain: 'PAYROLL', pageSize: 1000 })
      .set('Cookie', 'nora_access=test')
      .expect(400);
    expect(service.list).not.toHaveBeenCalled();
  });

  it('rejects an unknown personal view before reaching the service', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/documents')
      .query({ personalView: 'SOMEONE_ELSE' })
      .set('Cookie', 'nora_access=test')
      .expect(400);
    expect(service.list).not.toHaveBeenCalled();
  });

  it('validates and forwards searchable case options with actor scope', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/documents/case-options')
      .query({ branchId, search: 'قرارداد', limit: 20 })
      .set('Cookie', 'nora_access=test')
      .expect(200);

    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(service.caseOptions).toHaveBeenCalledWith(
      { branchId, search: 'قرارداد', limit: 20 },
      actor,
    );
    expect(iam.assertPermissions).toHaveBeenCalledWith(actor, [
      'documents.list',
    ]);
  });

  it('accepts a multipart file and validated ownership/source metadata', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/documents/upload')
      .set('Cookie', 'nora_access=test')
      .field('title', 'قرارداد فروش')
      .field('documentTypeId', '55555555-5555-4555-8555-555555555555')
      .field('categoryId', '66666666-6666-4666-8666-666666666666')
      .field('branchId', branchId)
      .field('ownerUserId', actor.userId)
      .field('sourceRelationId', '99999999-9999-4999-8999-999999999999')
      .attach('file', Buffer.from('%PDF-1.7\nhttp test'), {
        filename: 'contract.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    expect(service.upload).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'قرارداد فروش', branchId }),
      expect.objectContaining({
        originalname: 'contract.pdf',
        mimetype: 'application/pdf',
        size: 18,
        staged: expect.objectContaining({
          sha256: createHash('sha256')
            .update('%PDF-1.7\nhttp test')
            .digest('hex'),
        }),
      }),
      actor,
      expect.objectContaining({ ipAddress: expect.any(String) }),
      'background',
    );
  });

  it('removes an encrypted staging object when multipart DTO validation fails', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/documents/upload')
      .set('Cookie', 'nora_access=test')
      .attach('file', Buffer.from('%PDF-1.7\ninvalid metadata'), {
        filename: 'invalid.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);
    expect(service.upload).not.toHaveBeenCalled();
    expect(storage.putQuarantinedStream).toHaveBeenCalledOnce();
    const key = storage.putQuarantinedStream.mock.calls[0]![0];
    await vi.waitFor(() =>
      expect(storage.removeQuarantined).toHaveBeenCalledWith(key),
    );
  });

  it('keeps the multipart size limit and removes truncated uploads', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/documents/upload')
      .set('Cookie', 'nora_access=test')
      .attach('file', Buffer.alloc(25 * 1024 * 1024 + 1), {
        filename: 'large.pdf',
        contentType: 'application/pdf',
      })
      .expect(413);
    expect(service.upload).not.toHaveBeenCalled();
    expect(storage.putQuarantinedStream).toHaveBeenCalledOnce();
    expect(storage.removeQuarantined).toHaveBeenCalledWith(
      storage.putQuarantinedStream.mock.calls[0]![0],
    );
  });

  it('validates and forwards document editing and incomplete status', async () => {
    const id = '44444444-4444-4444-8444-444444444444';
    await request(app.getHttpServer())
      .patch(`/api/v1/documents/${id}`)
      .set('Cookie', 'nora_access=test')
      .send({
        title: 'قرارداد اصلاح‌شده',
        description: 'نسخه تکمیل‌نشده',
        categoryId: '66666666-6666-4666-8666-666666666666',
        ownerUserId: actor.userId,
        confidentiality: 'INTERNAL',
        validUntil: '2026-12-01',
        isIncomplete: true,
        version: 1,
      })
      .expect(200);

    expect(iam.assertPermissions).toHaveBeenCalledWith(actor, [
      'documents.metadata.update',
    ]);
    expect(service.update).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ isIncomplete: true, version: 1 }),
      actor,
      expect.any(Object),
    );
  });

  it('forwards a validated bulk operation and permanently deletes a record', async () => {
    const id = '44444444-4444-4444-8444-444444444444';
    await request(app.getHttpServer())
      .post('/api/v1/documents/bulk')
      .set('Cookie', 'nora_access=test')
      .send({
        ids: [id],
        action: 'MARK_INCOMPLETE',
        reason: 'مدارک پرونده کامل نیست',
      })
      .expect(201);

    expect(service.bulk).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'MARK_INCOMPLETE', ids: [id] }),
      actor,
      expect.any(Object),
    );

    await request(app.getHttpServer())
      .delete(`/api/v1/documents/${id}`)
      .set('Cookie', 'nora_access=test')
      .send({ reason: 'حذف قطعی رکورد اشتباه', version: 1 })
      .expect(204);

    expect(iam.assertPermissions).toHaveBeenCalledWith(actor, [
      'documents.delete',
    ]);
    expect(service.permanentlyDelete).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ version: 1 }),
      actor,
      expect.objectContaining({ ipAddress: expect.any(String) }),
    );
  });

  it('requires metadata, file and download permissions at the download route', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/documents/44444444-4444-4444-8444-444444444444/download')
      .set('Cookie', 'nora_access=test')
      .expect(200);

    expect(iam.assertPermissions).toHaveBeenCalledWith(actor, [
      'documents.metadata.read',
      'documents.file.read',
      'documents.download',
    ]);
  });

  it('accepts only a numeric six-digit code for a document access grant', async () => {
    const id = '44444444-4444-4444-8444-444444444444';
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${id}/access-grants`)
      .set('Cookie', 'nora_access=test')
      .send({ code: 'abcdef', purpose: 'PREVIEW' })
      .expect(400);
    expect(service.createAccessGrant).not.toHaveBeenCalled();

    await request(app.getHttpServer())
      .post(`/api/v1/documents/${id}/access-grants`)
      .set('Cookie', 'nora_access=test')
      .send({ code: '123456', purpose: 'PREVIEW' })
      .expect(201);

    expect(iam.assertPermissions).toHaveBeenCalledWith(actor, [
      'documents.metadata.read',
      'documents.file.read',
    ]);
    expect(service.createAccessGrant).toHaveBeenCalledWith(
      id,
      { code: '123456', purpose: 'PREVIEW' },
      actor,
      expect.any(Object),
    );
  });

  it('serves an inline preview with read permissions and no download requirement', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/documents/44444444-4444-4444-8444-444444444444/preview')
      .set('Cookie', 'nora_access=test')
      .set('x-sensitive-read-reason', encodeURIComponent('بررسی پرونده'))
      .expect(200);

    expect(iam.assertPermissions).toHaveBeenCalledWith(actor, [
      'documents.metadata.read',
      'documents.file.read',
    ]);
    expect(service.preview).toHaveBeenCalledWith(
      '44444444-4444-4444-8444-444444444444',
      actor,
      expect.objectContaining({ sensitiveReason: 'بررسی پرونده' }),
    );
    expect(response.headers['content-type']).toContain('image/jpeg');
    expect(response.headers['content-disposition']).toContain('inline');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });
});
