import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createDatabaseClient,
  type DatabaseClient,
  type Prisma,
} from '@nora/database';
import type { AuthenticatedActor } from '@nora/contracts';
import { CustomerAffairsService } from './customer-affairs.service';
import { CustomerAffairsRepository } from './customer-affairs.repository';
import { HrService } from '../hr/hr.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationsRepository } from '../notifications/notifications.repository';
const enabled = process.env.NORA_RUN_WORKBENCH_REQUEST_POSTGRES_TESTS === '1';
describe.skipIf(!enabled)('transactional Workbench HR leave approval', () => {
  let db: DatabaseClient, service: CustomerAffairsService, hr: HrService;
  const branch = randomUUID(),
    sender = randomUUID(),
    reviewer = randomUUID(),
    initialReviewer = randomUUID(),
    employee = randomUUID();
  const actor = {
    userId: reviewer,
    branchIds: [branch],
    permissions: ['hr.read', 'hr.manage', 'hr.approve'],
  } as unknown as AuthenticatedActor;
  const leave = {
    from: '2099-11-05',
    to: '2099-11-05',
    mode: 'روزانه',
    reason: 'Synthetic leave reason',
  };
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      !['/nora_workbench_test_1018', '/nora_ci'].includes(url.pathname)
    )
      throw Error('Disposable local database required');
    db = createDatabaseClient(url.toString());
    await db.branch.create({
      data: { id: branch, code: branch, name: 'Synthetic HR branch' },
    });
    for (const id of [sender, reviewer, initialReviewer])
      await db.user.create({
        data: {
          id,
          username: id,
          displayName: 'Synthetic user',
          passwordHash: 'not-usable',
          status: 'ACTIVE',
          branches: { create: { branchId: branch } },
        },
      });
    await db.hrEmployee.create({
      data: {
        id: employee,
        branchId: branch,
        userId: sender,
        personnelCode: employee,
        name: 'Synthetic Employee',
        kind: 'تمام‌وقت',
        unit: 'فروش',
        position: 'کارشناس',
        grade: 'کارشناس',
        startedAt: new Date('2026-01-01'),
        status: 'فعال',
      },
    });
    const records = [
      {
        tab: 'workingHours',
        values: ['Work', '', '09:15', '17:00', 'همان روز', '6', '6'],
      },
      {
        tab: 'leavePolicies',
        values: ['استحقاقی', '0', '16', '0', '0', 'خیر', '0', '285', '240'],
      },
    ];
    for (const record of records)
      await db.hrRecord.create({
        data: {
          ...record,
          code: randomUUID(),
          branchId: branch,
          section: 'time',
          status: 'فعال',
        },
      });
    const database = { client: db };
    hr = new HrService(
      database as never,
      {} as never,
      {} as never,
      {} as never,
    );
    service = new CustomerAffairsService(
      new CustomerAffairsRepository(database as never),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      new NotificationsService(new NotificationsRepository(database as never)),
      {} as never,
      undefined,
      {
        advanceFinanceRecipient: async () => ({
          recipient: { id: initialReviewer },
        }),
        isFinalLeaveReviewer: async (_branch: string, userId: string) =>
          userId === reviewer,
        hrLeaveRecipient: async (
          requester: AuthenticatedActor,
          branchId: string,
        ) => {
          expect(requester.userId).toBe(initialReviewer);
          expect(branchId).toBe(branch);
          return { unitId: 'synthetic-hr', recipientId: reviewer };
        },
      } as never,
      hr,
    );
  }, 30000);
  afterAll(async () => {
    await db?.$disconnect();
  });
  async function request(
    client: Prisma.TransactionClient = db,
    payload: typeof leave = leave,
  ) {
    const id = randomUUID();
    await client.customerAffairsTicket.create({
      data: {
        id,
        trackingNumber: `TEST-${id.slice(0, 8)}`,
        branchId: branch,
        subject: 'Synthetic leave',
        description: 'Synthetic request',
        channel: 'CHAT',
        contactOccurredAt: new Date(),
        category: 'WORKBENCH_INTERNAL',
        serviceType: 'INTERNAL_REQUEST',
        impact: 'NORMAL',
        urgency: 'LOW',
        priority: 'NORMAL',
        customerOwnerUserId: sender,
        executionOwnerUserId: reviewer,
        executionUnit: 'منابع انسانی',
        references: [],
        slaPolicyVersion: 'test',
        firstResponseDueAt: new Date(),
        resolutionDueAt: new Date(Date.now() + 86400000),
        nextAction: 'Review',
        nextActionAt: new Date(),
        createdByUserId: sender,
        updatedByUserId: sender,
        timeline: {
          create: {
            type: 'WORKBENCH_LEAVE',
            summary: JSON.stringify(payload),
            actorUserId: sender,
            documentVersionIds: [],
          },
        },
      },
    });
    return id;
  }

  it('reserves one hourly filing per date under concurrent submissions and releases it on rejection', async () => {
    const hourly = {
      ...leave,
      mode: 'ساعتی' as const,
      from: '2099-06-02',
      to: '2099-06-02',
      startTime: '08:00',
      endTime: '12:00',
    };
    await expect(
      db.$transaction((tx) =>
        hr.validateWorkbenchLeaveSubmission(
          tx,
          branch,
          sender,
          { ...hourly, mode: 'روزانه' },
          { ...actor, userId: sender },
        ),
      ),
    ).rejects.toThrow('سهمیه');
    const submit = () =>
      db.$transaction(async (tx) => {
        await hr.validateWorkbenchLeaveSubmission(tx, branch, sender, hourly, {
          ...actor,
          userId: sender,
        });
        return request(tx, hourly);
      });
    const results = await Promise.allSettled([submit(), submit()]);
    const ids = results.flatMap((r) =>
      r.status === 'fulfilled' ? [r.value] : [],
    );
    expect(ids).toHaveLength(1);
    expect(
      String(results.find((r) => r.status === 'rejected')?.reason),
    ).toContain('در هر روز');
    await service.reviewHrWorkbenchRequest(
      ids[0]!,
      { version: 1, status: 'REJECTED' },
      actor,
    );
    await expect(submit()).resolves.toBeTruthy();
  }, 30000);
  it('delivers an approved advance to the finance inbox once and does not give the finance recipient review rights', async () => {
    const id = await request();
    await db.customerAffairsTicket.update({
      where: { id },
      data: { category: 'WORKBENCH_ADVANCE', subject: 'درخواست مساعده' },
    });
    await db.customerAffairsTimeline.updateMany({
      where: { ticketId: id, type: 'WORKBENCH_LEAVE' },
      data: { type: 'WORKBENCH_ADVANCE', summary: '45000000', outcome: 'IRR' },
    });
    const inbox = async () =>
      (
        await service.workbenchRequests({ ...actor, userId: initialReviewer })
      ).data.find((item) => item.id === id);
    expect(await inbox()).toBeUndefined();
    for (let i = 0; i < 2; i++)
      await service.reviewHrWorkbenchRequest(
        id,
        { version: 1, status: 'APPROVED' },
        actor,
      );
    expect(await inbox()).toMatchObject({
      status: 'APPROVED',
      direction: 'incoming',
      financeForwarded: true,
      financeAwaitingPayment: true,
      createdAt: expect.any(String),
      advanceAmountRial: '45000000',
      recipientReview: false,
    });
    expect(
      await db.customerAffairsTimeline.count({
        where: { ticketId: id, type: 'WORKBENCH_ADVANCE_FINANCE' },
      }),
    ).toBe(1);
  }, 30000);
  it('prioritizes the oldest pending advance and retires it after finance confirms payment', async () => {
    const ids: string[] = [await request(), await request()];
    for (const [index, id] of ids.entries()) {
      await db.customerAffairsTicket.update({
        where: { id },
        data: {
          createdAt: new Date(Date.UTC(2025, 0, index + 1)),
          category: 'WORKBENCH_ADVANCE',
          status: 'RESOLVED',
          resolutionOutcome: 'WORKBENCH_HR:APPROVED',
        },
      });
      await db.customerAffairsTimeline.updateMany({
        where: { ticketId: id, type: 'WORKBENCH_LEAVE' },
        data: {
          type: 'WORKBENCH_ADVANCE',
          summary: '45000000',
          outcome: 'IRR',
        },
      });
      await db.customerAffairsTimeline.create({
        data: {
          ticketId: id,
          type: 'WORKBENCH_ADVANCE_FINANCE',
          summary: initialReviewer,
          actorUserId: reviewer,
          outcome: 'FORWARDED',
          documentVersionIds: [],
        },
      });
    }
    const queue = async () =>
      (
        await service.workbenchRequests({ ...actor, userId: initialReviewer })
      ).data
        .filter((item) => item.financeAwaitingPayment && ids.includes(item.id))
        .map((item) => item.id);
    expect(await queue()).toEqual(ids);
    await db.customerAffairsTimeline.updateMany({
      where: { ticketId: ids[0]!, type: 'WORKBENCH_ADVANCE_FINANCE' },
      data: { outcome: 'PAID' },
    });
    expect(await queue()).toEqual([ids[1]]);
    const reviewed = await service.workbenchRequests({
      ...actor,
      userId: initialReviewer,
    });
    expect(reviewed.data.find((r) => r.id === ids[0])).toMatchObject({
      financePaid: true,
      financeAwaitingPayment: false,
    });
  }, 30000);
  it('routes once after recipient consent without consuming leave before HR review', async () => {
    const id = await request();
    await db.customerAffairsTicket.update({
      where: { id },
      data: { executionUnit: 'فروش', executionOwnerUserId: initialReviewer },
    });
    const initialActor = {
      ...actor,
      userId: initialReviewer,
      permissions: [],
    } as AuthenticatedActor;
    const results = await Promise.allSettled([
      service.reviewHrWorkbenchRequest(
        id,
        { version: 1, status: 'APPROVED' },
        initialActor,
      ),
      service.reviewHrWorkbenchRequest(
        id,
        { version: 1, status: 'APPROVED' },
        initialActor,
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      await db.customerAffairsTicket.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({
      executionUnit: 'منابع انسانی',
      executionOwnerUserId: reviewer,
      version: 2,
    });
    expect(
      await db.customerAffairsTimeline.count({
        where: { ticketId: id, type: 'WORKBENCH_RECIPIENT_REVIEW' },
      }),
    ).toBe(1);
    expect(await db.hrRecord.count({ where: { code: `WB-${id}` } })).toBe(0);
  });
  it('repairs valid legacy settings drafts with an audit while preserving inactive and invalid records', async () => {
    const branchId = randomUUID();
    await db.branch.create({
      data: { id: branchId, code: branchId, name: 'Synthetic settings repair' },
    });
    const values = [
      'Calculation',
      '[]',
      'خیر',
      '480',
      'خیر',
      'خیر',
      'بله',
      'خیر',
      'خیر',
      'تردد',
    ];
    const rows = [];
    for (const [status, minutes] of [
      ['پیش‌نویس', '480'],
      ['غیرفعال', '480'],
      ['پیش‌نویس', 'bad'],
    ]) {
      const row = await db.hrRecord.create({
        data: {
          branchId,
          section: 'time',
          tab: 'calculationSettings',
          status: status!,
          code: randomUUID(),
          values: values.map((v, i) => (i === 3 ? minutes! : v)),
        },
      });
      rows.push(row);
      await db.hrAuditEvent.create({
        data: {
          branchId,
          actorId: reviewer,
          recordId: row.id,
          action: 'CREATE',
          version: 1,
          changes: {},
        },
      });
    }
    const sql = readFileSync(
      resolve(
        process.cwd(),
        '../../packages/database/prisma/migrations/20261108190000_activate_saved_calculation_settings/migration.sql',
      ),
      'utf8',
    )
      .replace(/^BEGIN;/, '')
      .replace(/COMMIT;\s*$/, '');
    await db.$executeRawUnsafe(sql);
    await db.$executeRawUnsafe(sql);
    const repaired = await db.hrRecord.findUniqueOrThrow({
      where: { id: rows[0]!.id },
    });
    expect(repaired).toMatchObject({ status: 'فعال', version: 2 });
    expect(
      (await db.hrRecord.findUniqueOrThrow({ where: { id: rows[1]!.id } }))
        .status,
    ).toBe('غیرفعال');
    expect(
      (await db.hrRecord.findUniqueOrThrow({ where: { id: rows[2]!.id } }))
        .status,
    ).toBe('پیش‌نویس');
    expect(
      await db.hrAuditEvent.count({
        where: { recordId: repaired.id, action: 'CALCULATION_SETTINGS_REPAIR' },
      }),
    ).toBe(1);
  });
  it('rolls back approval when the policy quota is insufficient; approved replay consumes once and replaces absence', async () => {
    const id = await request();
    await expect(
      service.reviewHrWorkbenchRequest(
        id,
        { version: 1, status: 'APPROVED' },
        actor,
      ),
    ).rejects.toThrow('سهمیه ماهانه');
    expect(
      (await db.customerAffairsTicket.findUniqueOrThrow({ where: { id } }))
        .status,
    ).toBe('NEW');
    expect(await db.hrRecord.count({ where: { code: `WB-${id}` } })).toBe(0);
    await db.hrRecord.updateMany({
      where: { branchId: branch, section: 'time', tab: 'leavePolicies' },
      data: { values: ['استحقاقی', '1', '0', '0', '0', 'خیر', '0', '285'] },
    });
    await service.reviewHrWorkbenchRequest(
      id,
      { version: 1, status: 'APPROVED' },
      actor,
    );
    await service.reviewHrWorkbenchRequest(
      id,
      { version: 1, status: 'APPROVED' },
      actor,
    );
    const record = await db.hrRecord.findUniqueOrThrow({
      where: { code: `WB-${id}` },
    });
    expect(record.status).toBe('تأییدشده');
    expect(record.data).toMatchObject({ minutes: 285 });
    expect(
      await db.hrRecord.count({
        where: { parentId: record.id, tab: 'minuteLedger' },
      }),
    ).toBe(1);
    // Future approved leave is reconciled when the attendance date arrives.
    expect(
      await db.hrRecord.count({
        where: {
          employeeId: employee,
          tab: 'attendance',
          values: { path: ['1'], equals: leave.from },
        },
      }),
    ).toBe(0);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(leave.from + 'T18:00:00+03:30'));
      await service.reviewHrWorkbenchRequest(
        id,
        { version: 1, status: 'APPROVED' },
        actor,
      );
    } finally {
      vi.useRealTimers();
    }
    const attendance = await db.hrRecord.findFirstOrThrow({
      where: {
        employeeId: employee,
        tab: 'attendance',
        values: { path: ['1'], equals: leave.from },
      },
    });
    expect(attendance.status).toBe('مرخصی');
    expect(attendance.data).toMatchObject({
      deficitMinutes: 0,
      lateMinutes: 0,
      earlyMinutes: 0,
    });
    const own = await service.workbenchRequests({ ...actor, userId: sender });
    expect(own.data.find((row) => row.id === id)?.status).toBe('APPROVED');
  }, 30000);
  it('does not create leave for rejected or revision decisions', async () => {
    for (const status of ['REJECTED', 'NEEDS_REVISION']) {
      const id = await request();
      await service.reviewHrWorkbenchRequest(id, { version: 1, status }, actor);
      expect(await db.hrRecord.count({ where: { code: `WB-${id}` } })).toBe(0);
    }
  }, 30000);
  it('shows the optional revision note in the sender inbox only', async () => {
    for (const reason of ['  Please correct the amount.  ', '   ']) {
      const id = await request();
      await service.reviewHrWorkbenchRequest(
        id,
        { version: 1, status: 'NEEDS_REVISION', reason },
        actor,
      );
      const item = async (userId: string) =>
        (await service.workbenchRequests({ ...actor, userId })).data.find(
          (row) => row.id === id,
        );
      expect((await item(sender))?.status).toBe('NEEDS_REVISION');
      expect((await item(sender))?.revisionNote).toBe(
        reason.trim() || undefined,
      );
      expect((await item(reviewer))?.revisionNote).toBeUndefined();
    }
  }, 30000);
  it('accepts late review without expiring an open ticket', async () => {
    const id = await request();
    await db.customerAffairsTimeline.updateMany({
      where: { ticketId: id, type: 'WORKBENCH_LEAVE' },
      data: {
        summary: JSON.stringify({
          ...leave,
          from: '2000-01-02',
          to: '2000-01-02',
        }),
      },
    });
    await service.reviewHrWorkbenchRequest(
      id,
      { version: 1, status: 'REJECTED' },
      actor,
    );
    const ticket = await db.customerAffairsTicket.findUniqueOrThrow({
      where: { id },
    });
    expect(ticket.status).toBe('CANCELLED');
    expect(ticket.resolutionOutcome).toBe('WORKBENCH_HR:REJECTED');
    expect(await db.hrRecord.count({ where: { code: 'WB-' + id } })).toBe(0);
  }, 30000);
});
