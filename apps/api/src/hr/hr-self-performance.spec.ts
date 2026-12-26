import { ForbiddenException } from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import { describe, expect, it, vi } from 'vitest';
import { HrSelfPerformanceService } from './hr-self-performance.service';

const actor: AuthenticatedActor = {
  userId: 'self',
  sessionId: 'session',
  branchIds: ['allowed'],
  permissions: ['hr.self'],
};
function fixture() {
  const employee = {
    id: 'employee',
    name: 'User',
    personnelCode: '100',
    unit: 'Sales',
    position: 'Salesperson',
  };
  const client = {
    hrEmployee: { findFirst: vi.fn().mockResolvedValue(employee) },
    hrRecord: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(12),
    },
    hrAuditEvent: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const hr = {
    ownMonthlyLeave: vi
      .fn()
      .mockResolvedValue({
        remainingDays: 2,
        remainingSlots: 4,
        slotMinutes: 240,
        usedDays: 0,
      }),
    dailyPenalties: vi.fn().mockResolvedValue(new Map()),
    leaveBalances: vi.fn().mockResolvedValue({
      year: 2026,
      items: [{ type: 'annual', granted: '26', used: '2', balance: '24' }],
    }),
  };
  return {
    client,
    hr,
    service: new HrSelfPerformanceService({ client } as never, hr as never),
  };
}
describe('HR self performance public projection', () => {
  it('uses the assigned hours and the Tehran calendar override, including days off', async () => {
    const f = fixture();
    const values = [
      'A',
      '07:30',
      '16:15',
      '',
      '',
      '',
      '',
      '2020-01-01',
      '2099-12-31',
    ];
    const data: Record<string, unknown> = {};
    f.client.hrRecord.findMany.mockImplementation(async (q) =>
      q.where.tab === 'shift' ? [{ values, data }] : [],
    );
    const first = await f.service.get(actor);
    expect(first.todayShift).toBe('07:30 – 16:15');
    data.templateSchedule = {
      [first.todayAttendance!.date]: { values: ['10:00', '18:30'] },
    };
    expect((await f.service.get(actor)).todayShift).toBe('10:00 – 18:30');
    data.templateSchedule = {};
    expect((await f.service.get(actor)).todayShift).toBeNull();
  });
  it('allows all staff to read only their own attendance and quota without granting broader HR access', async () => {
    const f = fixture();
    const result = await f.service.get({ ...actor, permissions: [] }, 30, true);
    expect(result.employee?.personnelCode).toBe('100');
    expect(result.monthlyLeave).toMatchObject({
      remainingDays: 2,
      remainingSlots: 4,
      slotMinutes: 240,
    });
    expect(f.hr.ownMonthlyLeave).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'self' }),
      'employee',
      expect.any(String),
    );
    expect(result.leaveBalances).toEqual([]);
    expect(result.payslipVisible).toBe(false);
    expect(result.leaves).toEqual([]);
    expect(result.shifts).toEqual([]);
    expect(f.hr.leaveBalances).not.toHaveBeenCalled();
    expect(f.client.hrRecord.count).not.toHaveBeenCalled();
    for (const [query] of f.client.hrRecord.findMany.mock.calls) {
      if (query.where.tab)
        expect(['attendance', 'checkins', 'shift']).toContain(query.where.tab);
      else
        expect(query.where.OR).toContainEqual({
          section: 'time',
          tab: 'shift',
        });
      expect(query.where.employee).toEqual({ userId: 'self', deletedAt: null });
    }
  });
  it.each([30, 90, 365])(
    'uses the selected %i calendar-day window including today',
    async (days) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-11-02T21:10:00Z'));
      try {
        const f = fixture();
        await f.service.get(actor, days);
        const query = f.client.hrRecord.findMany.mock.calls.find(
          ([q]) => q.where.tab === 'attendance',
        )![0];
        const start = new Date(
          Date.parse('2026-11-03T12:00:00Z') - (days - 1) * 86400000,
        )
          .toISOString()
          .slice(0, 10);
        expect(query.where.AND).toEqual([
          { values: { path: ['1'], gte: start } },
          { values: { path: ['1'], lte: '2026-11-03' } },
        ]);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('sums reviewed own attendance in the current Persian month without duplicate days', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-15T12:00:00Z'));
    try {
      const f = fixture();
      f.client.hrRecord.findMany.mockImplementation(async (query) =>
        query.where.tab === 'attendance'
          ? [
              {
                status: 'حاضر',
                values: ['User', '2026-10-15'],
                data: {
                  lateMinutes: 0,
                  overtimeMinutes: 90,
                  deficitMinutes: 0,
                },
              },
              {
                status: 'حاضر',
                values: ['User', '2026-10-15'],
                data: { lateMinutes: 999, overtimeMinutes: 999 },
              },
              {
                status: 'حاضر',
                values: ['User', '2026-10-14'],
                data: {
                  lateMinutes: 15,
                  overtimeMinutes: 0,
                  deficitMinutes: 25,
                },
              },
            ]
          : [],
      );
      const result = await f.service.get(actor);
      expect(result.monthlyAttendance).toMatchObject({
        lateMinutes: 15,
        overtimeMinutes: 90,
        deficitMinutes: 25,
      });
      const query = f.client.hrRecord.findMany.mock.calls.find(
        ([q]) => q.where.tab === 'attendance',
      )![0];
      expect(query.where).toMatchObject({
        employeeId: 'employee',
        branchId: { in: ['allowed'] },
        AND: [
          { values: { path: ['1'], gte: '2026-09-23' } },
          { values: { path: ['1'], lte: '2026-10-15' } },
        ],
      });
    } finally {
      vi.useRealTimers();
    }
  });
  it('keeps completed-day totals when another day has incomplete measurements', async () => {
    const f = fixture();
    f.client.hrRecord.findMany.mockImplementation(async (query) =>
      query.where.tab === 'attendance'
        ? [
            {
              status: 'نیازمند بررسی',
              values: ['User', '2026-11-02'],
              data: {
                firstIn: '2026-11-02T05:50:00Z',
                lateMinutes: 5,
                deficitMinutes: null,
                overtimeMinutes: null,
              },
            },
            {
              status: 'حاضر',
              values: ['User', '2026-11-01'],
              data: {
                lateMinutes: 10,
                deficitMinutes: 20,
                overtimeMinutes: 45,
              },
            },
          ]
        : [],
    );
    expect((await f.service.get(actor, 30)).monthlyAttendance).toMatchObject({
      lateMinutes: 15,
      deficitMinutes: 20,
      overtimeMinutes: 45,
    });
  });
  it('distinguishes missing attendance measurements from a real zero', async () => {
    const f = fixture();
    expect((await f.service.get(actor)).monthlyAttendance).toMatchObject({
      lateMinutes: null,
      overtimeMinutes: null,
    });
    f.client.hrRecord.findMany.mockImplementation(async (query) =>
      query.where.tab === 'attendance'
        ? [
            {
              status: 'حاضر',
              values: ['User', '2026-10-15'],
              data: { lateMinutes: 0, overtimeMinutes: null },
            },
          ]
        : [],
    );
    expect((await f.service.get(actor)).monthlyAttendance).toMatchObject({
      lateMinutes: 0,
      overtimeMinutes: null,
    });
  });
  it('rejects accounts without HR access before reading a personnel record', async () => {
    // Authorization precedes all employee/monthly attendance queries.
    const f = fixture();
    await expect(
      f.service.get({ ...actor, permissions: [] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(f.client.hrEmployee.findFirst).not.toHaveBeenCalled();
  });
  it('never expands the subject for HR managers, and excludes deleted/out-of-branch records', async () => {
    const f = fixture();
    await f.service.get({
      ...actor,
      permissions: ['hr.manage', 'hr.sensitive'],
    });
    expect(f.client.hrEmployee.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'self',
          branchId: { in: ['allowed'] },
          deletedAt: null,
        },
      }),
    );
    for (const [query] of f.client.hrRecord.findMany.mock.calls)
      expect(query.where).toMatchObject({
        employeeId: 'employee',
        employee: { userId: 'self', deletedAt: null },
        branchId: { in: ['allowed'] },
        deletedAt: null,
      });
  });
  it('does not substitute another employee when the account is unlinked', async () => {
    const f = fixture();
    f.client.hrEmployee.findFirst.mockResolvedValue(null);
    const result = await f.service.get(actor);
    expect(result.employee).toBeNull();
    expect(f.client.hrRecord.findMany).not.toHaveBeenCalled();
    expect(f.hr.leaveBalances).not.toHaveBeenCalled();
  });
  it('selects only released own payslips and excludes the private workflow payload', async () => {
    const f = fixture();
    f.client.hrRecord.findMany.mockImplementation(async (query) =>
      query.where.section === 'payroll'
        ? [
            {
              id: 'payslip',
              section: 'payroll',
              tab: 'payslips',
              status: 'تأییدشده',
              values: ['User', '1405-06', '100', '20', '80', '2026-09-01'],
              data: { currency: 'IRR', bankSecret: 'private' },
              updatedAt: new Date('2026-09-01'),
            },
          ]
        : [],
    );
    const result = await f.service.get(actor);
    const payrollQuery = f.client.hrRecord.findMany.mock.calls.find(
      ([query]) => query.where.section === 'payroll',
    )![0];
    expect(payrollQuery.where.status.in).not.toContain('پیش‌نویس');
    expect(payrollQuery.where.status.in).not.toContain('ردشده');
    expect(result.latestPayslip?.fields).toContainEqual({
      label: 'خالص پرداختی',
      value: '80',
    });
    expect(result.latestPayslip?.fields).toContainEqual({
      label: 'ارز',
      value: 'IRR',
    });
    expect(JSON.stringify(result)).not.toContain('private');
    expect(f.hr.leaveBalances).toHaveBeenCalledWith(
      { employeeId: 'employee', asOf: expect.any(String) },
      actor,
    );
  });
  it('does not read salary for HR readers without self/sensitive access', async () => {
    const f = fixture();
    const result = await f.service.get({ ...actor, permissions: ['hr.read'] });
    expect(result.payslipVisible).toBe(false);
    expect(f.client.hrRecord.findMany).toHaveBeenCalledTimes(5);
    expect(
      f.client.hrRecord.findMany.mock.calls.some(
        ([query]) => query.where.section === 'payroll',
      ),
    ).toBe(false);
  });
  it('queries job actions only by the signed-in actor and current branches', async () => {
    const f = fixture();
    await f.service.activity(actor, '2026-09-01', '2026-09-13');
    expect(f.client.hrAuditEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          actorId: 'self',
          branchId: { in: ['allowed'] },
        }),
        select: { id: true, action: true, createdAt: true },
      }),
    );
  });
  it('counts all approved own leave requests without the ten-record display cap', async () => {
    const f = fixture();
    const result = await f.service.get(actor);
    expect(result.approvedLeaveCount).toBe(12);
    expect(f.client.hrRecord.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        employeeId: 'employee',
        employee: { userId: 'self', deletedAt: null },
        branchId: { in: ['allowed'] },
        deletedAt: null,
        status: { in: expect.not.arrayContaining(['پیش‌نویس', 'ردشده']) },
      }),
    });
  });
  it('uses Tehran calendar date and approved correction punches, never the original times', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-13T21:00:00Z'));
    try {
      const f = fixture();
      f.client.hrRecord.findMany.mockImplementation(async (query) =>
        query.where.tab === 'checkins'
          ? [
              {
                parentId: 'correction',
                values: ['User', '2026-09-14', '۱۷:۳۰', 'خروج'],
              },
              {
                parentId: 'correction',
                values: ['User', '2026-09-14', '۰۹:۰۰', 'ورود'],
              },
              {
                parentId: null,
                values: ['User', '2026-09-14', '08:00', 'ورود'],
              },
            ]
          : [],
      );
      const result = await f.service.get(actor);
      expect(result.todayAttendance).toEqual({
        date: '2026-09-14',
        firstIn: '09:00',
        lastOut: '17:30',
      });
      const query = f.client.hrRecord.findMany.mock.calls.find(
        ([item]) => item.where.tab === 'checkins',
      )![0];
      expect(query.where.values).toEqual({ path: ['1'], equals: '2026-09-14' });
      expect(query.where.employeeId).toBe('employee');
      expect(query.where.branchId).toEqual({ in: ['allowed'] });
    } finally {
      vi.useRealTimers();
    }
  });
});

it('returns newest-first own history with stored metrics and registration provenance', async () => {
  const f = fixture();
  f.client.hrRecord.findMany.mockImplementation(async (q) =>
    q.where.tab === 'attendance'
      ? [
          {
            values: ['User', '2026-11-02'],
            status: 'حاضر',
            data: {
              firstIn: '2026-11-02T05:46:00Z',
              lastOut: '2026-11-02T13:30:00Z',
              lateMinutes: 1,
              deficitMinutes: 1,
              overtimeMinutes: 0,
              registrationType: 'manual',
            },
          },
          {
            values: ['User', '2026-11-03'],
            status: 'حاضر',
            data: {
              firstIn: '2026-11-03T05:45:00Z',
              lastOut: null,
              lateMinutes: 0,
              deficitMinutes: null,
              overtimeMinutes: null,
              registrationType: 'device',
            },
          },
          {
            values: ['User', '2026-11-03'],
            status: 'حاضر',
            data: { lateMinutes: 999 },
          },
        ]
      : [],
  );
  const result = await f.service.get(actor, 30);
  expect(result.attendanceHistory).toEqual([
    {
      date: '2026-11-03',
      dailyPenaltyToman: null,
      firstIn: '09:15',
      lastOut: null,
      lateMinutes: 0,
      deficitMinutes: null,
      overtimeMinutes: null,
      registrationType: 'device',
    },
    {
      date: '2026-11-02',
      dailyPenaltyToman: null,
      firstIn: '09:16',
      lastOut: '17:00',
      lateMinutes: 1,
      deficitMinutes: 1,
      overtimeMinutes: 0,
      registrationType: 'manual',
    },
  ]);
  const query = f.client.hrRecord.findMany.mock.calls.find(
    ([q]) => q.where.tab === 'attendance',
  )![0];
  expect(query.where.employeeId).toBe('employee');
  expect(query.where.employee.userId).toBe('self');
});

it('excludes inactive days from history, totals and today punches', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-08T10:00:00Z'));
  try {
    const f = fixture();
    f.client.hrRecord.findMany.mockImplementation(async (q) =>
      q.where.tab === 'attendance'
        ? [
            {
              values: ['User', '2026-11-08'],
              status: 'غیرفعال',
              data: {
                attendanceActive: false,
                firstIn: '2026-11-08T05:30:00Z',
                lateMinutes: 50,
                overtimeMinutes: 60,
              },
            },
          ]
        : q.where.tab === 'checkins'
          ? [
              {
                parentId: null,
                values: ['User', '2026-11-08', '09:00', 'ورود'],
              },
            ]
          : [],
    );
    const result = await f.service.get(actor);
    expect(result.attendanceHistory).toEqual([]);
    expect(result.monthlyAttendance?.lateMinutes).toBeNull();
    expect(result.todayAttendance?.firstIn).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('uses authoritative HR penalties only for scoped active attendance days', async () => {
  const f = fixture();
  const active = {
    id: 'day',
    employeeId: 'employee',
    branchId: 'allowed',
    values: ['User', '2026-11-08'],
    status: 'حاضر',
    data: { lateMinutes: 10, dailyPenaltyToman: 'wrong-stale-value' },
  };
  const inactive = {
    ...active,
    id: 'disabled',
    values: ['User', '2026-11-07'],
    status: 'غیرفعال',
    data: { attendanceActive: false },
  };
  f.client.hrRecord.findMany.mockImplementation(async (q) =>
    q.where.tab === 'attendance' ? [active, inactive] : [],
  );
  f.hr.dailyPenalties.mockResolvedValue(new Map([[active.id, '800000']]));
  const result = await f.service.get(actor, 30);
  expect(result.attendanceHistory).toHaveLength(1);
  expect(result.attendanceHistory?.[0]?.dailyPenaltyToman).toBe('800000');
  expect(f.hr.dailyPenalties).toHaveBeenCalledExactlyOnceWith([active]);
});
