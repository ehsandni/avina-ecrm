import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import {
  UnauthorizedException,
  ValidationPipe,
  type INestApplication,
  type ExecutionContext,
} from '@nestjs/common';
import { createDatabaseClient, type DatabaseClient } from '@nora/database';
import type { AuthenticatedActor } from '@nora/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CustomerAffairsController } from './customer-affairs.controller';
import { HrService } from '../hr/hr.service';
import { CustomerAffairsService } from './customer-affairs.service';
import { CustomerAffairsRepository } from './customer-affairs.repository';
import { IamWorkbenchRequestDirectory } from '../iam/iam-workbench-request-directory';
import { HrWorkbenchRequestUnits } from '../hr/hr-workbench-request-units';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationsRepository } from '../notifications/notifications.repository';
import { AuthGuard } from '../iam/auth.guard';
import { PermissionGuard } from '../iam/permission.guard';

const enabled = process.env.NORA_RUN_WORKBENCH_REQUEST_POSTGRES_TESTS === '1';
describe.skipIf(!enabled)(
  'isolated PostgreSQL + HTTP Workbench sender/recipient workflow',
  () => {
    let client: DatabaseClient;
    let app: INestApplication;
    const branchId = randomUUID(),
      otherBranchId = randomUUID();
    const salesUnit = randomUUID(),
      reservationUnit = randomUUID();
    const senderId = randomUUID(),
      recipientId = randomUUID(),
      peerId = randomUUID(),
      outsiderId = randomUUID();
    const actors = new Map<string, AuthenticatedActor>();
    beforeAll(async () => {
      const url = new URL(process.env.DATABASE_URL ?? '');
      if (
        !['127.0.0.1', 'localhost'].includes(url.hostname) ||
        !['/nora_workbench_test_1018', '/nora_ci'].includes(url.pathname)
      )
        throw new Error(
          'Only a named local disposable Workbench/CI database is allowed.',
        );
      client = createDatabaseClient(url.toString());
      await client.branch.createMany({
        data: [
          {
            id: branchId,
            code: `wb-${branchId}`,
            name: 'Synthetic Workbench branch',
          },
          {
            id: otherBranchId,
            code: `wb-${otherBranchId}`,
            name: 'Synthetic other branch',
          },
        ],
      });
      for (const [id, name] of [
        [salesUnit, 'فروش'],
        [reservationUnit, 'رزرواسیون'],
      ]) {
        await client.hrRecord.create({
          data: {
            id: id!,
            code: `wb-${id}`,
            branchId,
            section: 'organization',
            tab: 'units',
            values: [name!],
            status: 'فعال',
          },
        });
      }
      for (const [id, unitId, accountBranch] of [
        [senderId, salesUnit, branchId],
        [recipientId, reservationUnit, branchId],
        [peerId, reservationUnit, branchId],
        [outsiderId, null, otherBranchId],
      ] as const) {
        await client.user.create({
          data: {
            id,
            username: `wb-${id}`,
            displayName: `Synthetic ${id}`,
            passwordHash: 'synthetic-not-a-usable-login-hash',
            status: 'ACTIVE',
            branches: { create: { branchId: accountBranch } },
            ...(unitId
              ? { profile: { create: { organizationUnitId: unitId } } }
              : {}),
          },
        });
        if (unitId) {
          await client.hrEmployee.create({
            data: {
              branchId,
              userId: id,
              personnelCode: id,
              name: 'Synthetic employee',
              unit: unitId === reservationUnit ? 'رزرواسیون' : 'فروش',
              kind: 'تمام‌وقت',
              grade: 'کارشناس',
              position: 'کارشناس',
              startedAt: new Date('2026-01-01'),
              status: 'فعال',
            },
          });
        }
        actors.set(id, {
          userId: id,
          branchIds: [accountBranch],
          permissions: ['ui.profile', 'ui.screen.workbench.tab.requests'],
        } as unknown as AuthenticatedActor);
      }
      const database = { client };
      const repository = new CustomerAffairsRepository(database as never);
      const units = new HrWorkbenchRequestUnits(database as never);
      const directory = new IamWorkbenchRequestDirectory(
        database as never,
        units,
      );
      const notifications = new NotificationsService(
        new NotificationsRepository(database as never),
      );
      const service = new CustomerAffairsService(
        repository,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        notifications,
        {} as never,
        undefined,
        directory,
        new HrService(
          database as never,
          {
            leaveSubstituteUsers: async () =>
              [...actors.keys()].map((id) => ({ id })),
            describeMessagingParticipants: async (ids: string[]) =>
              ids.map((id) => ({ id, username: 'nima' })),
          } as never,
          {} as never,
          {} as never,
        ),
      );
      const module = await Test.createTestingModule({
        controllers: [CustomerAffairsController],
        providers: [{ provide: CustomerAffairsService, useValue: service }],
      })
        .overrideGuard(AuthGuard)
        .useValue({
          canActivate(context: ExecutionContext) {
            const req = context.switchToHttp().getRequest();
            const actor = actors.get(req.headers['x-test-actor']);
            if (!actor) throw new UnauthorizedException();
            req.actor = actor;
            return true;
          },
        })
        .overrideGuard(PermissionGuard)
        .useValue({ canActivate: () => true })
        .compile();
      app = module.createNestApplication();
      app.useGlobalPipes(
        new ValidationPipe({
          transform: true,
          whitelist: true,
          forbidNonWhitelisted: true,
        }),
      );
      await app.init();
    }, 30000);
    afterAll(async () => {
      await app?.close();
      await client?.$disconnect();
    });

    it('delivers exactly once to the selected real unit member; persists file-free request, scoped inbox and Workbench notifications', async () => {
      const http = app.getHttpServer();
      await request(http)
        .get('/customer-affairs/workbench/requests')
        .expect(401);
      const options = await request(http)
        .get('/customer-affairs/workbench/request-options')
        .set('x-test-actor', senderId)
        .set('x-branch-id', branchId)
        .expect(200);
      const unit = options.body.data.units.find(
        (item: { id: string }) => item.id === reservationUnit,
      );
      expect(unit.users.map((item: { id: string }) => item.id).sort()).toEqual(
        [peerId, recipientId].sort(),
      );
      expect(
        unit.users.some((item: { id: string }) => item.id === senderId),
      ).toBe(false);
      const input = {
        subject: 'Synthetic reservation request',
        description: 'Please check this synthetic reservation.',
        priority: 'HIGH',
        organizationUnitId: reservationUnit,
        executionOwnerUserId: recipientId,
      };
      const post = () =>
        request(http)
          .post('/customer-affairs/workbench/requests')
          .set('x-test-actor', senderId)
          .set('x-branch-id', branchId)
          .set('idempotency-key', `test-${senderId}`)
          .send(input);
      const created = await post().expect(201);
      const id = created.body.data.id;
      expect((await post().expect(201)).body.data.id).toBe(id);
      expect(
        await client.customerAffairsTicket.count({
          where: { id, executionOwnerUserId: recipientId },
        }),
      ).toBe(1);
      for (const [userId, count, direction] of [
        [senderId, 1, 'outgoing'],
        [recipientId, 1, 'incoming'],
        [peerId, 0, ''],
        [outsiderId, 0, ''],
      ] as const) {
        const inbox = await request(http)
          .get('/customer-affairs/workbench/requests')
          .set('x-test-actor', userId)
          .expect(200);
        expect(inbox.body.data).toHaveLength(count);
        if (count)
          expect(inbox.body.data[0]).toMatchObject({
            id,
            direction,
            destinationUnit: 'رزرواسیون',
            description: input.description,
          });
        const own = await request(http)
          .get('/customer-affairs/workbench/requests/mine')
          .query({
            trackingNumber: created.body.data.trackingNumber.toLowerCase(),
          })
          .set('x-test-actor', userId)
          .expect(200);
        expect(own.body.meta).toEqual({ ownership: 'mine', hasMore: false });
        expect(own.body.data.map((row: { id: string }) => row.id)).toEqual(
          userId === senderId ? [id] : [],
        );
      }
      const notices = await client.notification.findMany({
        where: { entityId: id },
        select: { recipientUserId: true, href: true },
      });
      expect(notices.map((notice) => notice.recipientUserId).sort()).toEqual(
        [senderId, recipientId].sort(),
      );
      expect(
        notices.every(
          (notice) => notice.href === `/workbench?tab=requests&request=${id}`,
        ),
      ).toBe(true);
      await request(http)
        .post('/customer-affairs/workbench/requests')
        .set('x-test-actor', senderId)
        .set('x-branch-id', branchId)
        .set('idempotency-key', randomUUID())
        .send({ ...input, executionOwnerUserId: senderId })
        .expect(400);
      await request(http)
        .post('/customer-affairs/workbench/requests')
        .set('x-test-actor', outsiderId)
        .set('x-branch-id', branchId)
        .set('idempotency-key', randomUUID())
        .send(input)
        .expect(403);
      await request(http)
        .get('/customer-affairs/workbench/request-options')
        .set('x-test-actor', outsiderId)
        .set('x-branch-id', branchId)
        .expect(403);
      await client.hrEmployee.update({
        where: { userId: recipientId },
        data: { unit: 'فروش' },
      });
      await request(http)
        .post('/customer-affairs/workbench/requests')
        .set('x-test-actor', senderId)
        .set('x-branch-id', branchId)
        .set('idempotency-key', randomUUID())
        .send(input)
        .expect(400);
      await client.hrEmployee.update({
        where: { userId: recipientId },
        data: { unit: 'رزرواسیون' },
      });
      await client.hrRecord.update({
        where: { id: reservationUnit },
        data: { status: 'غیرفعال' },
      });
      await request(http)
        .post('/customer-affairs/workbench/requests')
        .set('x-test-actor', senderId)
        .set('x-branch-id', branchId)
        .set('idempotency-key', randomUUID())
        .send(input)
        .expect(400);
      await client.hrRecord.update({
        where: { id: reservationUnit },
        data: { status: 'فعال' },
      });
      await client.user.update({
        where: { id: recipientId },
        data: { status: 'INACTIVE' },
      });
      await request(http)
        .post('/customer-affairs/workbench/requests')
        .set('x-test-actor', senderId)
        .set('x-branch-id', branchId)
        .set('idempotency-key', randomUUID())
        .send(input)
        .expect(400);
      expect(
        await client.customerAffairsTicket.count({ where: { branchId } }),
      ).toBe(1);
      const repository = new CustomerAffairsRepository({ client } as never);
      // Internal requests remain in both inboxes but never enter customer views.
      const original = await client.customerAffairsTicket.findUniqueOrThrow({
        where: { id },
      });
      const customerId = randomUUID();
      for (const [ticketId, category] of [
        [customerId, 'SERVICE'],
        [randomUUID(), 'CALL_CENTER_REQUEST'],
        [randomUUID(), 'WORKBENCH_HR'],
      ] as const) {
        await client.customerAffairsTicket.create({
          data: {
            ...original,
            id: ticketId,
            trackingNumber: ticketId.slice(0, 32),
            category,
            references: [],
            nextActionAt: new Date('2020-01-01T00:00:00Z'),
            firstResponseDueAt: new Date('2020-01-01T00:00:00Z'),
          },
        });
      }
      const customerScope = { branchId };
      const listed = await repository.listTickets(customerScope, 1, 20);
      expect(listed.total).toBe(1);
      expect(listed.data.map((row) => row.id)).toEqual([customerId]);
      expect(
        (
          await repository.listTickets(
            { ...customerScope, category: 'WORKBENCH_INTERNAL' },
            1,
            20,
          )
        ).total,
      ).toBe(0);
      expect(
        (await repository.exportTickets(customerScope)).map(
          (row) => row.trackingNumber,
        ),
      ).toEqual([customerId.slice(0, 32)]);
      expect(
        (
          await repository.dashboard([branchId], {
            leadsRead: false,
            ticketsRead: true,
          })
        ).tickets,
      ).toEqual({ open: 1, overdue: 1, breached: 1, correctiveActions: 0 });
      const report = await repository.report([branchId]);
      expect(report.ticketCategories).toEqual([
        { category: 'SERVICE', _count: { _all: 1 } },
      ]);
      expect(report.ticketStatuses).toHaveLength(1);
      expect(report.ticketStatuses[0]?._count._all).toBe(1);
      expect(report.ticketPriorities[0]?._count._all).toBe(1);
      // Remove synthetic comparison tickets before the existing inbox assertions.
      await client.customerAffairsTicket.deleteMany({
        where: { branchId, id: { not: id } },
      });

      await expect(
        repository.workbenchReferrals(senderId, [branchId]),
      ).resolves.toEqual([]);
      await request(http)
        .delete(`/customer-affairs/workbench/requests/${id}`)
        .set('x-test-actor', peerId)
        .expect(404);
      for (let retry = 0; retry < 2; retry++) {
        await request(http)
          .delete(`/customer-affairs/workbench/requests/${id}`)
          .set('x-test-actor', senderId)
          .expect(200);
      }
      expect(await repository.workbenchRequests(senderId, [branchId])).toEqual(
        [],
      );
      expect(
        (await repository.workbenchRequests(recipientId, [branchId])).map(
          (row) => row.id,
        ),
      ).toContain(id);
      expect(
        await client.customerAffairsTimeline.count({
          where: { ticketId: id, type: 'WORKBENCH_REMOVED' },
        }),
      ).toBe(1);
    }, 30000);

    it('routes all three requests to the HR manager and only the approved advance to the linked finance account', async () => {
      const http = app.getHttpServer();
      const hrId = randomUUID(),
        financeId = randomUUID();
      for (const [id, unit, name] of [
        [hrId, 'منابع انسانی', 'مدیر آزمایشی'],
        [financeId, 'مالی', 'عسل شهبازی'],
      ] as const) {
        await client.hrRecord.create({
          data: {
            code: randomUUID(),
            branchId,
            section: 'organization',
            tab: 'units',
            values: [unit],
            status: 'فعال',
          },
        });
        await client.user.create({
          data: {
            id,
            username: 'wb-' + id,
            displayName: name,
            passwordHash: 'synthetic-not-a-usable-login-hash',
            status: 'ACTIVE',
            branches: { create: { branchId } },
          },
        });
        await client.hrEmployee.create({
          data: {
            branchId,
            userId: id,
            personnelCode: id,
            name,
            unit,
            kind: 'تمام‌وقت',
            grade: 'مدیر',
            position: 'مدیر',
            startedAt: new Date('2026-01-01'),
            status: 'فعال',
          },
        });
        actors.set(id, {
          ...actors.get(senderId)!,
          userId: id,
          ...(id === hrId ? { permissions: ['hr.manage', 'hr.approve'] } : {}),
        });
      }
      const inbox = async (userId: string) =>
        (
          await request(http)
            .get('/customer-affairs/workbench/requests')
            .set('x-test-actor', userId)
            .expect(200)
        ).body.data;
      const employee = await client.hrEmployee.findUniqueOrThrow({
        where: { userId: senderId },
      });
      const attendance = await client.hrRecord.create({
        data: {
          branchId,
          employeeId: employee.id,
          section: 'time',
          tab: 'attendance',
          code: randomUUID(),
          values: ['Test', '2026-03-01'],
          status: 'حاضر',
          data: {
            firstIn: '2026-03-01T06:00:00.000Z',
            lastOut: '2026-03-01T13:30:00.000Z',
          },
        },
      });
      for (const fields of [
        { requestKind: 'advance', advanceAmountRial: '45000000' },
        { requestKind: 'correction' },
        {
          mission: {
            destination: 'تهران',
            purpose: 'جلسه',
            from: '2099-12-01',
            to: '2099-12-01',
            startTime: '10:00',
            endTime: '12:00',
          },
        },
      ]) {
        const created = await request(http)
          .post('/customer-affairs/workbench/requests')
          .set('x-test-actor', senderId)
          .set('x-branch-id', branchId)
          .set('idempotency-key', randomUUID())
          .send({
            ...fields,
            subject: 'درخواست آزمایشی',
            description:
              fields.requestKind === 'correction'
                ? 'اصلاح تردد\nتردد اشتباه: 2026-03-01 09:30\nتردد واقعی: 2026-03-01 09:00\n\nتوضیحات آزمایشی'
                : 'توضیحات آزمایشی',
            priority: 'NORMAL',
            organizationUnitId: reservationUnit,
            executionOwnerUserId: recipientId,
          })
          .expect(201);
        const id = created.body.data.id;
        expect(await inbox(hrId)).toContainEqual(
          expect.objectContaining({ id, recipientReview: true }),
        );
        await request(http)
          .patch('/customer-affairs/workbench/hr-requests/' + id)
          .set('x-test-actor', hrId)
          .send({ status: 'APPROVED', version: 1 })
          .expect(200);
        expect(await inbox(senderId)).toContainEqual(
          expect.objectContaining({ id, status: 'APPROVED' }),
        );
        if (fields.requestKind === 'correction') {
          expect(
            (
              await client.hrRecord.findUniqueOrThrow({
                where: { id: attendance.id },
              })
            ).data,
          ).toMatchObject({
            firstIn: '2026-03-01T05:30:00.000Z',
            lastOut: '2026-03-01T13:30:00.000Z',
          });
          expect(
            await client.hrRecord.count({
              where: { code: 'WB-' + id, tab: 'corrections' },
            }),
          ).toBe(1);
        }
        const received = (await inbox(financeId)).find(
          (item: { id: string }) => item.id === id,
        );
        if (fields.requestKind === 'advance')
          expect(received).toMatchObject({
            advanceAmountRial: '45000000',
            status: 'APPROVED',
            financeForwarded: true,
          });
        else expect(received).toBeUndefined();
      }
    }, 30000);
  },
);
