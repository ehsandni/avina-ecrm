import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  emptyPayrollRow,
  PAYROLL_DEFAULT_RATES,
  calculatePayroll,
} from '@nora/contracts';
import { HrPayrollWorksheetService } from '../hr/hr-payroll-worksheet.service';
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
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  vi,
  afterEach,
} from 'vitest';
import { CustomerAffairsController } from './customer-affairs.controller';
import { HrController } from '../hr/hr.controller';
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
    afterEach(() => {
      vi.useRealTimers();
    });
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
      const hr = new HrService(
        database as never,
        {
          leaveSubstituteUsers: async () =>
            [...actors.keys()].map((id) => ({ id })),
          describeMessagingParticipants: async (ids: string[]) =>
            client.user.findMany({
              where: { id: { in: ids } },
              select: { id: true, username: true },
            }),
        } as never,
        {} as never,
        {} as never,
      );
      const service = new CustomerAffairsService(
        repository,
        {} as never,
        {} as never,
        { assertLeaveEvidence: vi.fn().mockResolvedValue(undefined) } as never,
        {} as never,
        notifications,
        {} as never,
        undefined,
        directory,
        hr,
      );
      const module = await Test.createTestingModule({
        controllers: [CustomerAffairsController, HrController],
        providers: [
          { provide: CustomerAffairsService, useValue: service },
          { provide: HrService, useValue: hr },
        ],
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

    const managerId = randomUUID();
    const hrId = randomUUID(),
      financeId = randomUUID();
    async function addManagers() {
      if (actors.has(hrId)) return;
      for (const [id, unit, name] of [
        [managerId, 'فروش', 'مدیر تست فروش'],
        [hrId, 'منابع انسانی', 'مدیر آزمایشی'],
        [financeId, 'مالی', 'عسل شهبازی'],
      ] as const) {
        if (id !== managerId)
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
    }
    it('routes time requests via the unit manager and only the approved advance to the linked finance account', async () => {
      vi.setSystemTime(new Date('2026-12-28T15:00:00Z'));
      const http = app.getHttpServer();
      await addManagers();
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
          values: ['Test', '2026-12-26'],
          status: 'حاضر',
          data: {
            firstIn: '2026-12-26T06:00:00.000Z',
            lastOut: '2026-12-26T13:30:00.000Z',
          },
        },
      });
      for (const fields of [
        { requestKind: 'advance', advanceAmountRial: '45000000' },
        {
          requestKind: 'correction',
          correction: {
            date: '2026-12-26',
            arrival: '09:00',
            attendanceVersion: 1,
          },
        },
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
                ? 'اصلاح تردد\nتردد اشتباه: 2026-12-26 09:30\nتردد واقعی: 2026-12-26 09:00\n\nتوضیحات آزمایشی'
                : 'توضیحات آزمایشی',
            priority: 'NORMAL',
            organizationUnitId: reservationUnit,
            executionOwnerUserId: recipientId,
          })
          .expect(201);
        const id = created.body.data.id;
        if (fields.requestKind !== 'advance') {
          expect(await inbox(hrId)).not.toContainEqual(
            expect.objectContaining({ id }),
          );
          expect(await inbox(managerId)).toContainEqual(
            expect.objectContaining({ id, recipientReview: true }),
          );
          await request(http)
            .patch('/customer-affairs/workbench/hr-requests/' + id)
            .set('x-test-actor', hrId)
            .send({ status: 'APPROVED', version: 1 })
            .expect(403);
          await request(http)
            .patch('/customer-affairs/workbench/hr-requests/' + id)
            .set('x-test-actor', managerId)
            .send({ status: 'APPROVED', version: 1 })
            .expect(200);
        }
        expect(await inbox(hrId)).toContainEqual(
          expect.objectContaining({ id, recipientReview: true }),
        );
        await request(http)
          .patch('/customer-affairs/workbench/hr-requests/' + id)
          .set('x-test-actor', hrId)
          .send({
            status: 'APPROVED',
            version: fields.requestKind === 'advance' ? 1 : 2,
          })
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
            firstIn: '2026-12-26T05:30:00.000Z',
            lastOut: '2026-12-26T13:30:00.000Z',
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
    it('reserves one shared balance, requires an available peer, then manager and HR, and reverses the original allocation', async () => {
      await addManagers();
      vi.setSystemTime(new Date('2026-12-28T15:00:00Z'));
      const http = app.getHttpServer();
      const base = '/customer-affairs/workbench/';
      const post = (path: string, actor: string, body: unknown) =>
        request(http)
          .post(base + path)
          .set('x-test-actor', actor)
          .set('x-branch-id', branchId)
          .set('idempotency-key', randomUUID())
          .send(body as object);
      const admin = (actor: string, body: object) =>
        request(http)
          .post('/hr/work-policy')
          .set('x-test-actor', actor)
          .set('idempotency-key', randomUUID())
          .send({ ...body, branchId, reason: 'دلیل اصلاح آزمایشی' });
      const preview = async (actor: string, draft: object = {}) =>
        (await post('request-preview', actor, draft).expect(201)).body.data;
      const create = (actor: string, fields: object) =>
        post('requests', actor, {
          subject: 'درخواست مرخصی',
          priority: 'NORMAL',
          organizationUnitId: salesUnit,
          executionOwnerUserId: managerId,
          ...fields,
        });
      const decision = (
        actor: string,
        id: string,
        version: number,
        status = 'APPROVED',
        reason = '',
      ) =>
        request(http)
          .patch(base + 'hr-requests/' + id)
          .set('x-test-actor', actor)
          .send({ status, reason, version });
      const cancel = (actor: string, id: string, version: number) =>
        request(http)
          .patch(base + 'requests/' + id + '/cancel')
          .set('x-test-actor', actor)
          .send({ version, reason: 'تغییر زمان' });
      const stages = async (id: string) => {
        const list = (
          await request(http)
            .get(base + 'requests/mine')
            .set('x-test-actor', senderId)
            .expect(200)
        ).body.data;
        return list.find((r: { id: string }) => r.id === id).policy;
      };
      const employee = await client.hrEmployee.findUniqueOrThrow({
        where: { userId: senderId },
      });
      const opening = {
        operation: 'opening',
        employeeId: employee.id,
        month: 10,
        year: 1405,
        minutes: 1200,
      };
      await admin(senderId, opening).expect(403);
      await admin(hrId, opening).expect(201);
      const day = '2026-12-29';
      const half = { mode: 'ساعتی', half: 'first', from: day, to: day };
      const solo = await preview(senderId, { leave: half });
      expect(solo).toMatchObject({
        choices: [],
        minutes: 240,
        bank: { reserved: 0, available: 3600 },
      });
      const direct = (await create(senderId, { leave: half }).expect(201)).body
        .data.id;
      expect(
        (await stages(direct)).stages.map((s: { stage: string }) => s.stage),
      ).toEqual(['manager', 'hr']);
      expect((await preview(senderId)).bank).toMatchObject({
        used: 0,
        reserved: 240,
        available: 3360,
      });
      await cancel(senderId, direct, 1).expect(200);
      expect((await preview(senderId)).bank.reserved).toBe(0);
      // A new colleague makes substitution mandatory without changing any access grants.
      const colleague = randomUUID();
      await client.user.create({
        data: {
          id: colleague,
          username: 'wb-' + colleague,
          displayName: 'کارشناس جایگزین',
          passwordHash: 'not-a-login',
          status: 'ACTIVE',
          branches: { create: { branchId } },
        },
      });
      const peer = await client.hrEmployee.create({
        data: {
          branchId,
          userId: colleague,
          personnelCode: colleague,
          name: 'همکار فروش',
          unit: 'فروش',
          kind: 'تمام‌وقت',
          grade: 'کارشناس',
          position: 'کارشناس',
          startedAt: new Date('2026-01-01'),
          status: 'فعال',
        },
      });
      actors.set(colleague, { ...actors.get(senderId)!, userId: colleague });
      expect((await preview(senderId, { leave: half })).choices).toEqual([
        { id: colleague, displayName: peer.name },
      ]);
      await create(senderId, { leave: half }).expect(409);
      await create(senderId, {
        leave: { ...half, substituteUserId: senderId },
      }).expect(400);
      await create(senderId, {
        leave: { ...half, substituteUserId: peerId },
      }).expect(400);
      const pair = { leave: { ...half, substituteUserId: colleague } };
      // A legacy invitation may still be marked NEW after a substitute declined.
      const legacy = (await create(senderId, pair).expect(201)).body.data.id;
      await client.customerAffairsTimeline.deleteMany({
        where: { ticketId: legacy, type: 'WORKBENCH_POLICY' },
      });
      await client.customerAffairsTimeline.create({
        data: {
          ticketId: legacy,
          type: 'WORKBENCH_SUBSTITUTE',
          actorUserId: senderId,
          outcome: 'PENDING',
          summary: colleague,
          documentVersionIds: [],
        },
      });
      await request(http)
        .patch(base + 'requests/' + legacy + '/substitute')
        .set('x-test-actor', colleague)
        .send({ status: 'REJECTED', version: 1 })
        .expect(200);
      expect(
        await client.customerAffairsTicket.findUnique({
          where: { id: legacy },
        }),
      ).toMatchObject({ status: 'CANCELLED' });
      await client.customerAffairsTicket.update({
        where: { id: legacy },
        data: { status: 'NEW', resolutionOutcome: null },
      });
      expect((await preview(senderId)).bank.reserved).toBe(0);
      const rejected = (await create(senderId, pair).expect(201)).body.data.id;
      expect((await preview(senderId)).bank).toMatchObject({
        confirmedAvailable: 3600,
        reserved: 240,
        available: 3360,
        hourly: { remaining: 4 },
      });
      await decision(
        colleague,
        rejected,
        1,
        'REJECTED',
        'عدم امکان جانشینی',
      ).expect(200);
      expect((await preview(senderId)).bank).toMatchObject({
        reserved: 0,
        available: 3600,
      });
      await request(http)
        .delete(base + 'requests/' + rejected)
        .set('x-test-actor', senderId)
        .expect(200);
      const archive = async (actor: string) =>
        (
          await request(http)
            .get(base + 'requests?removed=mine')
            .set('x-test-actor', actor)
            .expect(200)
        ).body.data;
      expect(await archive(senderId)).toContainEqual(
        expect.objectContaining({ id: rejected, status: 'REJECTED' }),
      );
      expect(await archive(colleague)).not.toContainEqual(
        expect.objectContaining({ id: rejected }),
      );
      const id = (await create(senderId, pair).expect(201)).body.data.id;
      expect(
        (await stages(id)).stages.map((s: { stage: string }) => s.stage),
      ).toEqual(['substitute', 'manager', 'hr']);
      await decision(managerId, id, 1).expect(403);
      await decision(colleague, id, 1).expect(200);
      const waiting = (
        await request(http)
          .get(base + 'requests/mine')
          .set('x-test-actor', senderId)
          .expect(200)
      ).body.data.find((r: { id: string }) => r.id === id);
      expect(waiting.progress).toEqual({
        managerApproved: false,
        hrApproved: false,
        completed: false,
      });
      expect(waiting.policy.stages[1].status).toBe('CURRENT');
      await decision(hrId, id, 2).expect(403);
      await decision(managerId, id, 2).expect(200);
      expect((await preview(senderId)).bank).toMatchObject({
        used: 0,
        reserved: 240,
      });
      expect(await client.hrRecord.count({ where: { code: 'WB-' + id } })).toBe(
        0,
      );
      await decision(hrId, id, 3).expect(200);
      await decision(hrId, id, 3).expect(409);
      expect((await stages(id)).applied).toContain('240');
      expect((await preview(senderId)).bank).toMatchObject({
        used: 240,
        reserved: 0,
        available: 3360,
      });
      expect((await preview(colleague, { leave: half })).choices).toEqual([]);
      const unavailable = (await create(colleague, { leave: half }).expect(201))
        .body.data.id;
      await decision(
        managerId,
        unavailable,
        1,
        'REJECTED',
        'هم‌زمانی مرخصی',
      ).expect(200);
      expect((await preview(colleague)).bank).toMatchObject({
        reserved: 0,
        used: 0,
      });
      await decision(hrId, unavailable, 2).expect(409);
      await post('request-preview', senderId, {
        mission: {
          from: day,
          to: day,
          destination: 'تهران',
          startTime: '10:00',
          endTime: '12:00',
        },
      }).expect(409);
      await cancel(senderId, id, 4).expect(403);
      await cancel(hrId, id, 4).expect(200);
      expect((await preview(senderId)).bank).toMatchObject({
        reserved: 0,
        used: 0,
        available: 3600,
      });
      await admin(hrId, { ...opening, minutes: 0 }).expect(201);
      const full = {
        from: '2027-01-02',
        to: '2027-01-04',
        mode: 'روزانه',
        substituteUserId: colleague,
      };
      const proposal = await preview(senderId, { leave: full });
      expect(proposal.allocations).toEqual([
        { month: 10, source: 11, minutes: 1200 },
        { month: 10, source: 12, minutes: 240 },
      ]);
      await create(senderId, { leave: full }).expect(409);
      const concurrent = await Promise.all(
        [0, 1].map(() =>
          create(senderId, {
            leave: { ...full, confirmedBorrow: proposal.borrowKey },
          }),
        ),
      );
      expect(concurrent.map((r) => r.status).sort()).toEqual([201, 409]);
      const won = concurrent.find((r) => r.status === 201)!.body.data.id;
      expect((await preview(senderId)).bank).toMatchObject({
        reserved: 1440,
        available: 960,
      });
      await decision(
        colleague,
        won,
        1,
        'REJECTED',
        'امکان جانشینی ندارم',
      ).expect(200);
      expect((await stages(won)).stages[0]).toMatchObject({
        status: 'REJECTED',
        reason: 'امکان جانشینی ندارم',
      });
      expect((await preview(senderId)).bank).toMatchObject({
        reserved: 0,
        available: 2400,
      });
      await admin(hrId, opening).expect(201);
      const managerRequest = (
        await create(managerId, { leave: half }).expect(201)
      ).body.data.id;
      await decision(hrId, managerRequest, 1).expect(200);
      expect((await preview(managerId)).bank).toMatchObject({
        reserved: 0,
        used: 240,
      });
    }, 60000);
    it('replays a correction over approved leave, protects device punches, and detects genuine intervening edits', async () => {
      await addManagers();
      vi.setSystemTime(new Date('2026-12-28T15:00:00Z'));
      const http = app.getHttpServer();
      const employee = await client.hrEmployee.findUniqueOrThrow({
        where: { userId: senderId },
      });
      const date = '2026-12-27';
      const original = [
        { kind: 'ورود', at: date + 'T07:45:00.000Z' },
        { kind: 'خروج', at: date + 'T15:00:00.000Z' },
      ];
      for (const [i, punch] of original.entries()) {
        await client.hrRecord.create({
          data: {
            branchId,
            employeeId: employee.id,
            section: 'time',
            tab: 'checkins',
            code: randomUUID(),
            values: [
              employee.name,
              date,
              i === 0 ? '11:15' : '18:30',
              punch.kind,
            ],
            status: 'معتبر',
            data: { attendanceSource: 'test-clock', startsAt: punch.at },
          },
        });
      }
      const row = await client.hrRecord.create({
        data: {
          branchId,
          employeeId: employee.id,
          section: 'time',
          tab: 'attendance',
          code: randomUUID(),
          values: [employee.name, date],
          status: 'حاضر',
          data: { attendancePunches: original },
        },
      });
      const attendance = () =>
        client.hrRecord.findUniqueOrThrow({ where: { id: row.id } });
      const submit = (
        correction?: object,
        description = 'تأخیر در خواندن اثرانگشت',
      ) =>
        request(http)
          .post('/customer-affairs/workbench/requests')
          .set('x-test-actor', senderId)
          .set('x-branch-id', branchId)
          .set('idempotency-key', randomUUID())
          .send({
            subject: 'درخواست اصلاح تردد',
            priority: 'NORMAL',
            organizationUnitId: salesUnit,
            executionOwnerUserId: managerId,
            requestKind: 'correction',
            description,
            correction,
          });
      const create = (attendanceVersion: number, arrival: string) =>
        submit({ date, arrival, attendanceVersion });
      // Only existing tickets can retain the legacy free-text workflow.
      await submit().expect(400);
      await submit({ date, attendanceVersion: row.version }).expect(400);
      await submit(
        { date, arrival: '11:00', attendanceVersion: row.version },
        '   ',
      ).expect(400);
      const decision = (actor: string, id: string, version: number) =>
        request(http)
          .patch('/customer-affairs/workbench/hr-requests/' + id)
          .set('x-test-actor', actor)
          .send({ status: 'APPROVED', version });
      const manual = (draft: object) =>
        request(http)
          .post('/hr/work-policy')
          .set('x-test-actor', hrId)
          .set('idempotency-key', randomUUID())
          .send({
            branchId,
            employeeId: employee.id,
            operation: 'manual',
            draft,
            reason: 'اصلاح با مستندات کارمند',
          });
      const id = (await create(row.version, '11:00').expect(201)).body.data.id;
      await decision(managerId, id, 1).expect(200);
      await manual({
        leave: {
          from: date,
          to: date,
          mode: 'ساعتی',
          startTime: '09:00',
          endTime: '11:00',
        },
      }).expect(201);
      expect((await attendance()).data).toMatchObject({
        lateMinutes: 15,
        deficitMinutes: 15,
        overtimeMinutes: 0,
      });
      await manual({
        mission: {
          from: date,
          to: date,
          startTime: '10:00',
          endTime: '12:00',
          destination: 'تهران',
        },
      }).expect(409);
      await decision(hrId, id, 2).expect(200);
      const corrected = await attendance();
      expect(corrected.data).toMatchObject({
        lateMinutes: 0,
        deficitMinutes: 0,
        coveredMinutes: 120,
        overtimeMinutes: 0,
        firstIn: date + 'T07:30:00.000Z',
        lastOut: original[1]!.at,
      });
      expect(
        await client.hrRecord.count({
          where: {
            employeeId: employee.id,
            tab: 'checkins',
            parentId: null,
            values: { path: ['1'], equals: date },
          },
        }),
      ).toBe(2);
      const stale = (await create(corrected.version, '11:01').expect(201)).body
        .data.id;
      await decision(managerId, stale, 1).expect(200);
      await manual({
        correction: {
          date,
          attendanceVersion: corrected.version,
          departure: '16:50',
        },
      }).expect(201);
      expect((await attendance()).data).toMatchObject({
        earlyMinutes: 10,
        lastOut: date + 'T13:20:00.000Z',
      });
      await decision(hrId, stale, 2).expect(409);
      expect((await attendance()).data).toMatchObject({
        lateMinutes: 0,
        earlyMinutes: 10,
        deficitMinutes: 10,
        firstIn: date + 'T07:30:00.000Z',
        lastOut: date + 'T13:20:00.000Z',
      });
      expect(
        await client.hrRecord.count({ where: { code: 'WB-' + stale } }),
      ).toBe(0);
      const replay = (actor: string, month: number) =>
        request(http)
          .post('/hr/work-policy')
          .set('x-test-actor', actor)
          .set('idempotency-key', randomUUID())
          .send({
            branchId,
            employeeId: employee.id,
            year: 1405,
            month,
            operation: 'recalculate',
            reason: 'بازبینی کارکرد روزهای قبل',
          });
      await replay(senderId, 10).expect(403);
      await replay(hrId, 9).expect(400);
      await replay(hrId, 10).expect(201);
      expect((await attendance()).data).toMatchObject({
        earlyMinutes: 10,
        deficitMinutes: 10,
        lateMinutes: 0,
      });
      expect(
        await client.hrRecord.count({
          where: {
            employeeId: employee.id,
            tab: 'attendance',
            values: { path: ['1'], equals: '2026-12-22' },
          },
        }),
      ).toBe(0);
      const panel = await request(http)
        .get('/hr/work-policy')
        .set('x-test-actor', hrId)
        .query({ branchId, year: 1405, month: 10 })
        .expect(200);
      expect(
        panel.body.employees.find(
          (p: { employeeId: string }) => p.employeeId === employee.id,
        ).bank.used,
      ).toBe(120);
      expect(
        panel.body.history.some(
          (item: { reason: string }) =>
            item.reason === 'بازبینی کارکرد روزهای قبل',
        ),
      ).toBe(true);
      await request(http)
        .get('/hr/work-policy')
        .set('x-test-actor', senderId)
        .query({ branchId, year: 1405, month: 10 })
        .expect(403);
    }, 60000);
    it('recomputes protected payroll drafts on the server and applies a retroactive correction exactly once', async () => {
      await addManagers();
      vi.setSystemTime(new Date('2027-02-26T15:00:00Z'));
      const originalKey = process.env.HR_PRIVATE_ENCRYPTION_KEY_BASE64;
      process.env.HR_PRIVATE_ENCRYPTION_KEY_BASE64 =
        randomBytes(32).toString('base64');
      try {
        const payroll = new HrPayrollWorksheetService({ client } as never);
        const actor: AuthenticatedActor = {
          ...actors.get(hrId)!,
          permissions: ['hr.manage', 'hr.approve', 'hr.sensitive'],
        };
        const employee = await client.hrEmployee.findUniqueOrThrow({
          where: { userId: peerId },
        });
        const date = '2026-12-26';
        const row = await client.hrRecord.create({
          data: {
            branchId,
            employeeId: employee.id,
            section: 'time',
            tab: 'attendance',
            code: randomUUID(),
            values: [employee.name, date],
            status: 'حاضر',
            data: {
              officePolicy: true,
              lateMinutes: 10,
              deficitMinutes: 10,
              overtimeMinutes: 0,
              firstIn: date + 'T05:55:00.000Z',
              lastOut: date + 'T13:30:00.000Z',
            },
          },
        });
        const entry = {
          ...emptyPayrollRow(randomUUID()),
          employeeId: employee.id,
          agreed: '300000000',
          ot: '200:00',
          short: '0:00',
          attendance: { bonusRial: '9000000000' },
        };
        const saveMonth = async (period: string) => {
          const sheet = await payroll.create({ branchId, period }, actor);
          return payroll.update(
            sheet.id,
            {
              version: sheet.version,
              snapshot: { rows: [entry], rates: PAYROLL_DEFAULT_RATES },
            },
            actor,
          );
        };
        const before = await saveMonth('1405-10');
        expect(before.rows[0]).toMatchObject({
          name: employee.name,
          short: '0:10',
          ot: '0:00',
          attendance: { minuteFineRial: '5000000', bonusRial: '0' },
        });
        await expect(
          payroll.detail(before.id, actors.get(senderId)!),
        ).rejects.toMatchObject({ status: 403 });
        // Only the synthetic HR sheet is marked closed. No Finance posting or payment is created.
        const seal = async (id: string) =>
          client.hrRecord.update({
            where: { id },
            data: { status: 'PENDING_FINANCE' },
          });
        const sealed = await seal(before.id);
        const later = await saveMonth('1405-11');
        expect(later.rows[0]!.attendance?.adjustmentRial).toBe('0');
        const correction = {
          date,
          attendanceVersion: row.version,
          arrival: '09:15',
        };
        const draft = { correction };
        const http = app.getHttpServer();
        await request(http)
          .post('/customer-affairs/workbench/requests')
          .set('x-test-actor', senderId)
          .set('x-branch-id', branchId)
          .set('idempotency-key', randomUUID())
          .send({
            subject: 'درخواست اصلاح تردد',
            priority: 'NORMAL',
            organizationUnitId: salesUnit,
            executionOwnerUserId: managerId,
            requestKind: 'correction',
            description: 'اصلاح خارج از مهلت',
            correction,
          })
          .expect(400)
          .expect(/مهلت ثبت اصلاح تردد/);
        const key = randomUUID();
        const correct = () =>
          request(http)
            .post('/hr/work-policy')
            .set('x-test-actor', hrId)
            .set('idempotency-key', key)
            .send({
              branchId,
              employeeId: employee.id,
              operation: 'manual',
              draft,
              reason: 'بررسی تردد ماه قبل',
            });
        await correct().expect(201);
        await correct().expect(201);
        expect(
          await client.hrRecord.count({
            where: { tab: 'corrections', employeeId: employee.id },
          }),
        ).toBe(1);
        expect(
          (
            await client.hrRecord.findUniqueOrThrow({
              where: { id: before.id },
            })
          ).data,
        ).toEqual(sealed.data);
        expect((await payroll.detail(before.id, actor)).rows[0]!.short).toBe(
          '0:10',
        );
        const refresh = await payroll.detail(later.id, actor);
        expect(refresh.attendanceChanged).toBe(true);
        expect(refresh.rows[0]!.attendance?.adjustmentRial).toBe('5000000');
        expect(
          calculatePayroll(refresh.rows[0]!, refresh.rates).remaining,
        ).toBe('305000000');
        await expect(
          payroll.transition(later.id, { version: later.version }, actor, true),
        ).rejects.toThrow('کارکرد تغییر کرده است');
        const saved = await saveMonth('1405-11');
        await seal(saved.id);
        const next = await saveMonth('1405-12');
        expect(next.rows[0]!.attendance?.adjustmentRial).toBe('0');
      } finally {
        if (originalKey === undefined)
          delete process.env.HR_PRIVATE_ENCRYPTION_KEY_BASE64;
        else process.env.HR_PRIVATE_ENCRYPTION_KEY_BASE64 = originalKey;
      }
    }, 60000);

    it('credits each daily mission once and preserves its attendance when the expense is rejected', async () => {
      vi.setSystemTime(new Date('2026-12-31T17:00:00Z'));
      await addManagers();
      const http = app.getHttpServer();
      const employee = await client.hrEmployee.findUniqueOrThrow({
        where: { userId: senderId },
      });
      const base = '/customer-affairs/workbench/';
      const mission = {
        destination: 'تهران',
        from: '2026-12-30',
        to: '2026-12-31',
        daily: true,
        startTime: '10:00',
        endTime: '17:00',
      };
      const submit = () =>
        request(http)
          .post(base + 'requests')
          .set('x-test-actor', senderId)
          .set('x-branch-id', branchId)
          .set('idempotency-key', randomUUID())
          .send({
            subject: 'درخواست مأموریت',
            priority: 'NORMAL',
            organizationUnitId: salesUnit,
            executionOwnerUserId: managerId,
            description: 'بازدید از دفتر و پیگیری رزروها',
            mission,
          });
      const data = (await submit().expect(201)).body.data;
      const decision = (actor: string, version: number, status = 'APPROVED') =>
        request(http)
          .patch(base + 'hr-requests/' + data.id)
          .set('x-test-actor', actor)
          .send({
            status,
            version,
            ...(status === 'REJECTED' ? { reason: 'رسید هزینه ناقص است' } : {}),
          });
      const expenses = (version: number) =>
        request(http)
          .patch(base + 'requests/' + data.id + '/mission-finance')
          .set('x-test-actor', senderId)
          .send({
            version,
            finance: {
              amount: '125000',
              fee: '0',
              title: 'رفت و آمد',
              costCenter: 'اداری',
              description: 'تاکسی',
              referToPetty: false,
              attachmentIds: [],
            },
          });
      const days = () =>
        client.hrRecord.findMany({
          where: {
            employeeId: employee.id,
            section: 'time',
            tab: 'attendance',
            values: { path: ['1'], string_starts_with: '2026-12-3' },
          },
          orderBy: { effectiveAt: 'asc' },
          select: { version: true, values: true, data: true, status: true },
        });
      await expenses(1).expect(409);
      await decision(managerId, 1).expect(200);
      expect(await days()).toEqual([]);
      await decision(hrId, 2).expect(200);
      const credited = await days();
      expect(credited).toHaveLength(2);
      for (const [index, row] of credited.entries()) {
        expect(row.status).toBe('مأموریت');
        expect(row.data).toMatchObject({
          workedMinutes: index === 0 ? 480 : 300,
          lateMinutes: 0,
          deficitMinutes: 0,
          fullAbsence: false,
          overtimeMinutes: 0,
        });
      }
      expect(
        await client.hrRecord.count({
          where: { tab: 'minuteLedger', parent: { code: 'WB-' + data.id } },
        }),
      ).toBe(0);
      await submit().expect(409);
      await expenses(3).expect(200);
      const inbox = (
        await request(http)
          .get(base + 'requests')
          .set('x-test-actor', hrId)
          .expect(200)
      ).body.data;
      expect(inbox).toContainEqual(
        expect.objectContaining({
          id: data.id,
          status: 'IN_PROGRESS',
          recipientReview: true,
          policy: expect.objectContaining({
            kind: 'mission',
            applied: expect.any(String),
          }),
        }),
      );
      await decision(hrId, 4, 'REJECTED').expect(200);
      const review = (
        await request(http)
          .get(base + 'requests/mine')
          .set('x-test-actor', senderId)
          .expect(200)
      ).body.data.find((r: { id: string }) => r.id === data.id);
      expect(review.policy.expenseDecision).toMatchObject({
        status: 'REJECTED',
        reason: 'رسید هزینه ناقص است',
      });
      expect(review.policy.stages.at(-1).status).toBe('APPROVED');
      expect(await days()).toEqual(credited);
      expect(
        (
          await client.hrRecord.findUniqueOrThrow({
            where: { code: 'WB-' + data.id },
          })
        ).status,
      ).toBe('تأییدشده');
    }, 60000);
    it('credits only actual hourly mission work past the Thursday threshold and excludes sales', async () => {
      vi.setSystemTime(new Date('2027-01-08T17:00:00Z'));
      await addManagers();
      const http = app.getHttpServer();
      const from = '2027-01-07';
      const mission = {
        destination: 'دفتر شعبه',
        from,
        to: from,
        daily: false,
        startTime: '09:00',
        endTime: '17:00',
        workIntervals: [
          { date: from, from: '14:00', to: '15:45' },
          { date: from, from: '15:20', to: '16:00' },
        ],
      };
      for (const [userId, overtimeMinutes] of [
        [recipientId, 90],
        [senderId, 0],
      ] as const) {
        const person = await client.hrEmployee.findUniqueOrThrow({
          where: { userId },
        });
        await request(http)
          .post('/hr/work-policy')
          .set('x-test-actor', hrId)
          .set('idempotency-key', randomUUID())
          .send({
            operation: 'manual',
            branchId,
            employeeId: person.id,
            reason: 'اصلاح ساعات کار ثبت‌شده مأموریت',
            draft: { mission },
          })
          .expect(201);
        const row = await client.hrRecord.findFirstOrThrow({
          where: {
            branchId,
            employeeId: person.id,
            section: 'time',
            tab: 'attendance',
            values: { path: ['1'], equals: from },
          },
        });
        expect(row.status).toBe('مأموریت');
        expect(row.data).toMatchObject({
          deficitMinutes: 0,
          fullAbsence: false,
          overtimeMinutes,
        });
      }
    }, 60000);
    it('sends executive direct reports to HR without a peer and accepts an empty advance description', async () => {
      await addManagers();
      vi.setSystemTime(new Date('2026-12-28T15:00:00Z'));
      // A prior independent test disables this fixture to prove recipient checks.
      await client.user.update({
        where: { id: recipientId },
        data: { status: 'ACTIVE' },
      });
      const directorId = randomUUID();
      await client.hrRecord.create({
        data: {
          branchId,
          code: randomUUID(),
          section: 'organization',
          tab: 'units',
          values: ['مدیریت'],
          status: 'فعال',
        },
      });
      await client.user.create({
        data: {
          id: directorId,
          username: 'danial',
          displayName: 'Synthetic director',
          passwordHash: 'not-a-login',
          status: 'ACTIVE',
          branches: { create: { branchId } },
        },
      });
      let directorFileId: string | undefined;
      try {
        const director = await client.hrEmployee.create({
          data: {
            branchId,
            userId: directorId,
            personnelCode: randomUUID(),
            name: 'Synthetic director',
            unit: 'مدیریت',
            kind: 'تمام‌وقت',
            grade: 'مدیر ارشد',
            position: 'مدیر ارشد',
            startedAt: new Date('2026-01-01'),
            status: 'فعال',
          },
        });
        directorFileId = director.id;
        await client.hrEmployee.update({
          where: { userId: recipientId },
          data: { managerId: director.id },
        });
        const http = app.getHttpServer();
        const post = (path: string, body: object) =>
          request(http)
            .post('/customer-affairs/workbench/' + path)
            .set('x-test-actor', recipientId)
            .set('x-branch-id', branchId)
            .set('idempotency-key', randomUUID())
            .send(body);
        const opts = (
          await request(http)
            .get('/customer-affairs/workbench/request-options')
            .set('x-test-actor', recipientId)
            .set('x-branch-id', branchId)
            .expect(200)
        ).body.data;
        expect(opts.policyRoute).toMatchObject({
          recipientId: hrId,
          stage: 'hr',
        });
        const leave = {
          from: '2027-01-04',
          to: '2027-01-04',
          mode: 'ساعتی',
          startTime: '09:00',
          endTime: '11:00',
        };
        const pre = (await post('request-preview', { leave }).expect(201)).body
          .data;
        expect(pre.choices).toEqual([]);
        const base = {
          subject: 'درخواست آزمایشی',
          description: '',
          priority: 'NORMAL',
          organizationUnitId: reservationUnit,
          executionOwnerUserId: peerId,
        };
        const created = (await post('requests', { ...base, leave }).expect(201))
          .body.data;
        const row = await client.customerAffairsTicket.findUniqueOrThrow({
          where: { id: created.id },
          include: { timeline: true },
        });
        expect(row.executionOwnerUserId).toBe(hrId);
        expect(
          JSON.parse(
            row.timeline.find((e) => e.type === 'WORKBENCH_POLICY')!.summary,
          ).steps.map((s: { stage: string }) => s.stage),
        ).toEqual(['hr']);
        await request(http)
          .patch('/customer-affairs/workbench/hr-requests/' + row.id)
          .set('x-test-actor', managerId)
          .send({ status: 'APPROVED', version: row.version })
          .expect(403);
        await request(http)
          .patch('/customer-affairs/workbench/hr-requests/' + row.id)
          .set('x-test-actor', hrId)
          .send({ status: 'APPROVED', version: row.version })
          .expect(200);
        const approved = await client.customerAffairsTicket.findUniqueOrThrow({
          where: { id: row.id },
        });
        expect(approved.status).toBe('RESOLVED');
        const mission = (
          await post('requests', {
            ...base,
            description: 'جلسه کاری',
            mission: {
              destination: 'تهران',
              from: '2027-01-05',
              to: '2027-01-05',
              startTime: '10:00',
              endTime: '11:00',
            },
          }).expect(201)
        ).body.data;
        expect(
          (
            await client.customerAffairsTicket.findUniqueOrThrow({
              where: { id: mission.id },
            })
          ).executionOwnerUserId,
        ).toBe(hrId);
        const advance = (
          await post('requests', {
            ...base,
            requestKind: 'advance',
            advanceAmountRial: '45000000',
          }).expect(201)
        ).body.data;
        expect(
          (
            await client.customerAffairsTicket.findUniqueOrThrow({
              where: { id: advance.id },
            })
          ).description,
        ).toBe('درخواست مساعده');
      } finally {
        if (directorFileId) {
          await client.hrEmployee.updateMany({
            where: { managerId: directorFileId },
            data: { managerId: null },
          });
          await client.hrEmployee.delete({ where: { id: directorFileId } });
        }
        await client.user.delete({ where: { id: directorId } });
      }
    }, 60000);
  },
);
