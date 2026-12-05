import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGuard } from '../iam/auth.guard';
import { IamService } from '../iam/iam.service';
import { PermissionGuard } from '../iam/permission.guard';
import { CustomerService } from './customer.service';
import { CustomersController } from './customers.controller';

const actor: AuthenticatedActor = {
  userId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
  permissions: ['customers.read', 'customers.create', 'iam.audit.read'],
  branchIds: ['33333333-3333-4333-8333-333333333333'],
};
describe('Customers HTTP integration', () => {
  let app: INestApplication;
  const service = {
    list: vi.fn().mockResolvedValue({
      data: [],
      meta: { page: 1, pageSize: 25, total: 0 },
    }),
    create: vi.fn().mockResolvedValue({ data: { id: 'customer-id' } }),
    remove: vi.fn().mockResolvedValue({ data: { id: 'customer-id' } }),
    detail: vi.fn().mockResolvedValue({ data: { id: 'customer-id' } }),
    statusHistory: vi.fn().mockResolvedValue({ data: [] }),
    activity: vi.fn().mockResolvedValue({ data: [] }),
    audit: vi.fn().mockResolvedValue({ data: [] }),
    status: vi.fn().mockResolvedValue({ data: { id: 'customer-id' } }),
    addConsent: vi.fn().mockResolvedValue({ data: { id: 'customer-id' } }),
  };
  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [CustomersController],
      providers: [
        { provide: CustomerService, useValue: service },
        AuthGuard,
        PermissionGuard,
        {
          provide: IamService,
          useValue: {
            authenticate: vi.fn().mockResolvedValue(actor),
            assertPermissions: vi.fn(),
          },
        },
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

  it('requires a valid ID and positive version to permanently delete a dossier', async () => {
    const id = '44444444-4444-4444-8444-444444444444';
    const endpoint = '/api/v1/customers/';
    for (const [target, version] of [
      [id, 0],
      ['invalid', 2],
    ] as const) {
      await request(app.getHttpServer())
        .delete(endpoint + target)
        .set('Cookie', 'nora_access=test')
        .send({ version })
        .expect(400);
    }
    expect(service.remove).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .delete(endpoint + id)
      .set('Cookie', 'nora_access=test')
      .send({ version: 2 })
      .expect(200);
    expect(service.remove).toHaveBeenCalledWith(id, 2, actor, undefined);
  });

  it('serves the versioned list route with actor context', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/customers')
      .set('Cookie', 'nora_access=test')
      .expect(200)
      .expect({ data: [], meta: { page: 1, pageSize: 25, total: 0 } });
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(service.list).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1 }),
      actor,
    );
  });

  it('validates and forwards model-backed list filters', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/customers')
      .query({
        kind: 'organization',
        branchId: actor.branchIds[0],
        acquaintanceMethodId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        createdFrom: '2026-08-01',
        createdTo: '2026-08-31',
        sortBy: 'createdAt',
        sortDirection: 'asc',
      })
      .set('Cookie', 'nora_access=test')
      .expect(200);
    expect(service.list).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'organization',
        branchId: actor.branchIds[0],
        createdFrom: '2026-08-01',
        sortBy: 'createdAt',
        sortDirection: 'asc',
      }),
      actor,
    );
  });

  it('serves read-only status, activity and audit timelines', async () => {
    const customerId = '44444444-4444-4444-8444-444444444444';
    for (const route of ['status-history', 'activity', 'audit']) {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/customers/${customerId}/${route}`)
        .set('Cookie', 'nora_access=test')
        .expect(200)
        .expect({ data: [] });
      expect(response.headers['cache-control']).toBe('private, no-store');
    }
    expect(service.statusHistory).toHaveBeenCalledWith(customerId, actor);
    expect(service.activity).toHaveBeenCalledWith(customerId, actor);
    expect(service.audit).toHaveBeenCalledWith(customerId, actor);
  });

  it('rejects a non-allowlisted status reason at the HTTP boundary', async () => {
    await request(app.getHttpServer())
      .patch('/api/v1/customers/44444444-4444-4444-8444-444444444444/status')
      .set('Cookie', 'nora_access=test')
      .send({ status: 'inactive', version: 1, reason: 'free-text' })
      .expect(400);
    expect(service.status).not.toHaveBeenCalled();
  });

  it('forwards an explicit sensitive-read reason without logging contact data', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/customers/44444444-4444-4444-8444-444444444444')
      .set('Cookie', 'nora_access=test')
      .set('x-sensitive-read-reason', 'customer-verification')
      .expect(200);
    expect(service.detail).toHaveBeenCalledWith(
      '44444444-4444-4444-8444-444444444444',
      actor,
      undefined,
      'customer-verification',
    );
  });

  it('rejects invalid mutation payloads before application service', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set('Cookie', 'nora_access=test')
      .send({ kind: 'person', displayName: '', roles: [] })
      .expect(400);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('normalizes Persian national ID digits at the HTTP boundary', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set('Cookie', 'nora_access=test')
      .send({
        kind: 'person',
        firstName: 'مشتری',
        lastName: 'ساختگی',
        displayName: 'مشتری ساختگی',
        nationalId: '۱۲۳۴۵۶۷۸۹۱',
        roles: ['customer'],
      })
      .expect(201);

    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({ nationalId: '1234567891' }),
      actor,
      undefined,
      undefined,
    );
  });

  it('trims and forwards the actual consent reason', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/customers/44444444-4444-4444-8444-444444444444/consents')
      .set('Cookie', 'nora_access=test')
      .send({
        purpose: 'marketing',
        channel: 'all',
        status: 'granted',
        source: 'staff-ui',
        reason: '  درخواست حضوری مشتری  ',
        version: 1,
      })
      .expect(201);

    expect(service.addConsent).toHaveBeenCalledWith(
      '44444444-4444-4444-8444-444444444444',
      expect.objectContaining({ reason: 'درخواست حضوری مشتری' }),
      actor,
      undefined,
      undefined,
    );
  });

  it.each(['x'.repeat(501)])(
    'rejects invalid consent reason at the HTTP boundary (%j)',
    async (reason) => {
      await request(app.getHttpServer())
        .post('/api/v1/customers/44444444-4444-4444-8444-444444444444/consents')
        .set('Cookie', 'nora_access=test')
        .send({
          purpose: 'marketing',
          channel: 'all',
          status: 'granted',
          source: 'staff-ui',
          reason,
          version: 1,
        })
        .expect(400);

      expect(service.addConsent).not.toHaveBeenCalled();
    },
  );
});
