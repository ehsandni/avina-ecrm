import { monthPay, payrollPeriod } from './hr-office-pay';
import { officeDay, dayCredit, effectivePunches } from './hr-office-day';
import {
  weekday,
  daysBetween,
  localDay,
  persianPeriod,
  monthStart,
  managerGrade,
  hrManager,
  salesUnit,
  leaveMinutes,
  officeLeave,
} from './hr-office-policy';
import { earnedBank } from './hr-earned-bank';
import {
  readSettings,
  policyAt,
  assertPolicyManager,
  lockBalance,
  policyBalances,
  requestPeriods,
  conflictMessage,
  policyDate,
} from './hr-policy-store';
import {
  checkPolicyRequest,
  correctedPunches,
  readDay,
  requestDates,
} from './hr-policy-request';
import type {
  HrLeaveAllocation,
  WorkbenchPolicyDraft,
  WorkbenchPolicyPreview,
  HrPolicyPanel,
  HrPolicySettings,
} from '@nora/contracts';
import {
  officeHours,
  HR_POLICY_FROM,
  isWorkbenchSubstituteGrade,
  hrBranchName,
} from '@nora/contracts';
import { parseWorkbenchCorrection } from './hr-workbench-correction';
import { pendingWorkbenchLeaves } from '../customer-affairs/workbench-leave-usage.public';
import { hrNoticeTitle } from './hr-notice-title';
import {
  lockMissionFinanceSource,
  missionPettyWhere,
  referMissionExpense,
} from '../finance/operations/mission-petty-referral.public';
import { migrateHrCompanyStructure } from './hr-company-migration';
import {
  recordCompanyWhere,
  saveEmployeeCompanyScope,
} from './hr-company-scope';
import {
  inactiveAttendance,
  attendanceForUse,
} from './hr-attendance-activation';
import { canEditAttendance } from './hr-manual-attendance-policy';
import { ProcurementMissionPort } from '../procurement/procurement-mission.module';
import type { UploadedDocumentFile } from '../documents/documents.service';
import {
  leavePolicyValues,
  parseMonthlyLeavePolicy,
  assertLeaveRequestQuota,
  assertLeaveDeadline,
  assertHourlyLeaveDuration,
  assertMonthlyLeaveQuota,
  leaveUsage,
  leaveMonth,
  monthlyLeaveSummary,
  recordLeave,
} from './hr-leave-policy';
import type {
  WorkbenchLeaveInputV1,
  WorkbenchRequestItemV1,
} from '@nora/contracts';
import { attendanceFrom } from './hr-attendance-range';
import { approvedLeaveCoverage } from './hr-attendance-leave';
import { isDeepStrictEqual } from 'node:util';
import {
  attendanceClockTimes,
  attendanceScheduleMetrics,
  workingHoursEnd,
  resolveDeviceDirections,
  deviceRecordId,
} from './hr-device-attendance.domain';
import {
  HR_WEEKDAYS,
  hrShiftWeekdays,
  hrShiftMatchesDate,
  isHrSharedResource,
  hrBranchKey,
} from '@nora/contracts';
import { buildDashboardCharts, dashboardPeriods } from './hr-dashboard.domain';
import { configuredAttendance } from './hr-attendance-settings';
import { readPayslipWorkbook } from './hr-payslip-import';
import {
  privateHrResource,
  privateCommandFingerprint,
  protectHrValues,
  revealHrValues,
  publicHrData,
} from './hr-private-values';
import {
  assertTemplateIntervals,
  durationMinutes,
  jalaliYear,
  selection,
  transferSplit,
  validateCompletionValues,
} from './hr-radan-completion.domain';
import { HR_RADAN_REQUEST_TYPES } from '@nora/contracts';
import { isOptionalOperationReason } from '@nora/contracts';
import { createHash, randomUUID } from 'node:crypto';

import {
  Optional,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  HR_ATTENDANCE_STATUSES,
  HR_RESOURCE_KEYS,
  getHrResource,
  type AuthenticatedActor,
  type HrBootstrapDto,
  type HrEmployeeDto,
  type HrRecordDto,
  type HrResourceDefinition,
  type HrWorkflowData,
  type IamPermissionCode,
} from '@nora/contracts';
import { Prisma } from '@nora/database';

import { DatabaseService } from '../database/database.service';
import { DocumentsService } from '../documents/documents.service';
import { IamService } from '../iam/iam.service';
import * as validate from './hr.validation';
import { HrDirectoryService } from './hr-directory.service';

type Tx = Prisma.TransactionClient;
type Employee = Prisma.HrEmployeeGetPayload<null>;
type RecordRow = Prisma.HrRecordGetPayload<null>;
type AssignmentLabels = {
  ownEmployeeId?: string | undefined;
  branches: Map<string, string>;
  managers: Map<string, string>;
};
const employeeExtensionProjection = {
  where: {
    section: 'employee',
    tab: { in: ['internalContact', 'companyScope'] },
    deletedAt: null,
  },
  select: { values: true, tab: true },
} satisfies Prisma.HrEmployee$recordsArgs;
const employeeKeys = [
  'companyScope',
  'companyId',
  'jobTitleId',
  'extension',
  'extensions',
  'identityValues',
  'contactValues',
  'firstName',
  'lastName',
  'groupId',
  'branchId',
  'userId',
  'photoDocumentId',
  'organizationBranchId',
  'personnelCode',
  'name',
  'kind',
  'unit',
  'position',
  'grade',
  'managerId',
  'startedAtValue',
  'status',
];
const recordKeys = [
  'privateData',
  'branchId',
  'section',
  'tab',
  'employeeId',
  'parentId',
  'values',
  'status',
  'effectiveAt',
  'data',
];
const systemResources = new Set([
  'time.periods',
  'time.leaveGrants',
  'time.minuteLedger',
  'payroll.importedPayslips',
]);
const missionExpenseResources = new Set([
  'expenses.travel',
  'expenses.advances',
  'expenses.claims',
]);
const jobResources = new Set([
  'lifecycle.promotion',
  'lifecycle.transfer',
  'lifecycle.separation',
]);
const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

type AttendanceAmounts = {
  dailyPenaltyToman: string | null;
  overtimeAmountToman: string | null;
};
const emptyAttendanceAmounts: AttendanceAmounts = {
  dailyPenaltyToman: null,
  overtimeAmountToman: null,
};

@Injectable()
export class HrService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(IamService) private readonly iam: IamService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(HrDirectoryService) private readonly directory: HrDirectoryService,
    @Optional()
    @Inject(ProcurementMissionPort)
    private readonly missionPetty?: ProcurementMissionPort,
  ) {}

  async migrateCompanyStructure(
    body: unknown,
    key: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'hr.manage');
    this.require(actor, 'hr.sensitive');
    this.require(actor, 'iam.roles.manage');
    const input = validate.object(body, ['dryRun']);
    if (typeof input.dryRun !== 'boolean')
      throw new BadRequestException('حالت اجرای انتقال الزامی است.');
    const { branches } = await this.iam.listRolesAndBranches();
    if (
      !branches.length ||
      branches.some((branch) => !actor.branchIds.includes(branch.id))
    )
      throw new ForbiddenException(
        'انتقال ساختار نیازمند دسترسی به همه شرکت‌ها است.',
      );
    const work = (tx: Tx) =>
      migrateHrCompanyStructure(tx, actor, input.dryRun as boolean, (row) =>
        this.syncSharedReference(tx, row, actor),
      );
    return input.dryRun
      ? this.transaction(work)
      : this.command(
          actor,
          key,
          { operation: 'organization.companyScope.migrate' },
          work,
        );
  }

  private expenseMission(
    parent: RecordRow | null,
    employee: Employee | null,
    data: HrWorkflowData,
  ) {
    if (!parent) return;
    if (
      !employee ||
      parent.employeeId !== employee.id ||
      parent.branchId !== employee.branchId ||
      !['time', 'expenses'].includes(parent.section) ||
      parent.tab !== 'mission'
    )
      throw new BadRequestException(
        'مأموریت مرجع باید متعلق به همین کارمند باشد.',
      );
    const missionCompany =
      (parent.data as HrWorkflowData).organizationBranchId ??
      employee.organizationBranchId;
    const expenseCompany =
      data.organizationBranchId ?? employee.organizationBranchId;
    if (missionCompany !== expenseCompany)
      throw new BadRequestException(
        'مأموریت مرجع باید متعلق به همین شرکت باشد.',
      );
  }

  private has(actor: AuthenticatedActor, permission: IamPermissionCode) {
    return actor.permissions.includes(permission);
  }
  private require(actor: AuthenticatedActor, permission: IamPermissionCode) {
    if (!this.has(actor, permission))
      throw new ForbiddenException(
        'مجوز منابع انسانی برای این عملیات وجود ندارد.',
      );
  }
  private readable(actor: AuthenticatedActor) {
    if (
      !['hr.read', 'hr.manage', 'hr.self', 'hr.team'].some((p) =>
        actor.permissions.includes(p as IamPermissionCode),
      )
    )
      throw new ForbiddenException('دسترسی منابع انسانی وجود ندارد.');
  }
  private branch(actor: AuthenticatedActor, requested?: unknown) {
    const id =
      requested === undefined
        ? actor.branchIds[0]
        : validate.uuid(requested, 'شعبه');
    if (!id || !actor.branchIds.includes(id))
      throw new ForbiddenException('شعبه در محدوده دسترسی شما نیست.');
    return id;
  }
  private employeeScope(
    actor: AuthenticatedActor,
  ): Prisma.HrEmployeeWhereInput {
    this.readable(actor);
    const base = { branchId: { in: actor.branchIds }, deletedAt: null };
    if (this.has(actor, 'hr.read') || this.has(actor, 'hr.manage')) return base;
    return {
      ...base,
      OR: [
        { userId: actor.userId },
        ...(this.has(actor, 'hr.team')
          ? [{ manager: { userId: actor.userId } }]
          : []),
      ],
    };
  }
  private recordScope(actor: AuthenticatedActor): Prisma.HrRecordWhereInput {
    this.readable(actor);
    return {
      section: { notIn: ['connections', 'payrollWorksheets', 'workPolicy'] },
      branchId: { in: actor.branchIds },
      deletedAt: null,
      ...(this.has(actor, 'hr.read') || this.has(actor, 'hr.manage')
        ? {}
        : {
            OR: [
              { employee: this.employeeScope(actor) },
              ...(this.has(actor, 'hr.approve')
                ? [
                    {
                      children: {
                        some: {
                          section: 'requests',
                          tab: 'approvalAssignments',
                          status: 'فعال',
                          deletedAt: null,
                          OR: [
                            {
                              employee: {
                                userId: actor.userId,
                                status: 'فعال',
                                deletedAt: null,
                              },
                            },
                            {
                              AND: [
                                { data: { path: ['senior'], equals: true } },
                                {
                                  employee: {
                                    manager: { userId: actor.userId },
                                    status: 'فعال',
                                    deletedAt: null,
                                  },
                                },
                              ],
                            },
                          ],
                        },
                      },
                    },
                  ]
                : []),
            ],
          }),
    };
  }
  private async employee(tx: Tx, id: string, actor: AuthenticatedActor) {
    const result = await tx.hrEmployee.findFirst({
      where: { AND: [this.employeeScope(actor), { id: validate.uuid(id) }] },
      include: {
        manager: { select: { name: true } },
        organizationBranch: true,
        records: employeeExtensionProjection,
      },
    });
    if (!result)
      throw new NotFoundException('کارمند در محدوده دسترسی پیدا نشد.');
    return result;
  }
  private async syncSharedReference(
    tx: Tx,
    row: RecordRow,
    actor: AuthenticatedActor,
  ) {
    const metadata = row.data as HrWorkflowData;
    if (!metadata.allBranches && !row.sharedSourceId) return;
    if (
      !isHrSharedResource(row.section, row.tab) ||
      row.employeeId ||
      privateHrResource(`${row.section}.${row.tab}`)
    )
      throw new BadRequestException('دامنه شعبه معتبر نیست.');
    const sourceId = row.sharedSourceId ?? row.id;
    if (row.parentId) {
      const parent = await tx.hrRecord.findUniqueOrThrow({
        where: { id: row.parentId },
      });
      if (
        (parent.data as HrWorkflowData).allBranches ||
        parent.sharedSourceId
      ) {
        const parentRoot = parent.sharedSourceId ?? parent.id;
        const parentMembers = await tx.hrRecord.findMany({
          where: {
            OR: [{ id: parentRoot }, { sharedSourceId: parentRoot }],
            deletedAt: null,
          },
        });
        if (parentMembers.some((m) => !actor.branchIds.includes(m.branchId)))
          throw new ForbiddenException(
            'ویرایش اطلاعات مشترک نیازمند دسترسی همه شعبه‌ها است.',
          );
      }
    }
    const members = await tx.hrRecord.findMany({
      where: {
        OR: [{ id: sourceId }, { sharedSourceId: sourceId }],
        deletedAt: null,
      },
    });
    if (members.some((m) => !actor.branchIds.includes(m.branchId)))
      throw new ForbiddenException(
        'ویرایش اطلاعات مشترک نیازمند دسترسی همه شعبه‌ها است.',
      );
    if (!metadata.allBranches)
      throw new ConflictException('دامنه اطلاعات مشترک تغییرپذیر نیست.');
    const branches = new Set([
      ...actor.branchIds,
      ...members.map((m) => m.branchId),
    ]);
    for (const branchId of branches) {
      if (branchId === row.branchId) continue;
      let parentId: string | null = null;
      if (row.parentId) {
        const parent = await tx.hrRecord.findUniqueOrThrow({
          where: { id: row.parentId },
        });
        const parentRoot = parent.sharedSourceId ?? parent.id;
        const local = await tx.hrRecord.findFirst({
          where: {
            branchId,
            deletedAt: null,
            OR: [{ id: parentRoot }, { sharedSourceId: parentRoot }],
          },
        });
        if (!local)
          throw new BadRequestException(
            'والد اطلاعات مشترک باید برای همه شعبه‌ها تعریف شده باشد.',
          );
        parentId = local.id;
      }
      const existing = members.find((m) => m.branchId === branchId);
      const content = {
        values: json(row.values),
        searchText: row.searchText,
        data: json(row.data),
        status: row.status,
        parentId,
        effectiveAt: row.effectiveAt,
        expiresAt: row.expiresAt,
      };
      const copy = existing
        ? await tx.hrRecord.update({
            where: { id: existing.id },
            data: { ...content, version: { increment: 1 } },
          })
        : await tx.hrRecord.create({
            data: {
              ...content,
              branchId,
              sharedSourceId: sourceId,
              section: row.section,
              tab: row.tab,
              code: `HRS-${randomUUID()}`,
            },
          });
      await this.audit(
        tx,
        actor,
        { branchId, recordId: copy.id },
        'reference.shared.sync',
        { sourceId },
        copy.version,
      );
    }
  }
  private async record(tx: Tx, id: string, actor: AuthenticatedActor) {
    const result = await tx.hrRecord.findFirst({
      where: { AND: [this.recordScope(actor), { id: validate.uuid(id) }] },
    });
    if (!result)
      throw new NotFoundException('رکورد در محدوده دسترسی پیدا نشد.');
    return result;
  }
  async employeeRoster(rawPage: string | undefined, actor: AuthenticatedActor) {
    const where = this.employeeScope(actor);
    const page = Number(rawPage ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
      throw new BadRequestException('شماره صفحه معتبر نیست.');
    const pageSize = 50;
    const [rows, total] = await this.database.client.$transaction(
      [
        this.database.client.hrEmployee.findMany({
          where,
          orderBy: { id: 'asc' },
          take: pageSize,
          skip: (page - 1) * pageSize,
          select: {
            id: true,
            name: true,
            status: true,
            branchId: true,
            organizationBranch: { select: { values: true } },
            records: {
              ...employeeExtensionProjection,
              where: {
                ...employeeExtensionProjection.where,
                tab: 'companyScope',
              },
            },
          },
        }),
        this.database.client.hrEmployee.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      meta: { page, pageSize, total },
      data: rows.map((row) => {
        const scope = row.records[0]?.values;
        const name = row.organizationBranch?.values;
        const shared = Array.isArray(scope) && scope[0] === 'ALL';
        const companyId =
          Array.isArray(scope) && typeof scope[1] === 'string' && scope[1]
            ? scope[1]
            : row.branchId;
        return {
          id: row.id,
          name: row.name,
          status: row.status,
          branchId: row.branchId,
          companyId: shared ? 'ALL' : companyId,
          companyName: shared
            ? 'مشترک میان همه شرکت‌ها'
            : Array.isArray(name) && typeof name[0] === 'string' && name[0]
              ? name[0]
              : companyId,
        };
      }),
    };
  }
  private employeeDto(
    row: Employee & {
      manager?: { name: string } | null;
      organizationBranch?: RecordRow | null;
      records?: { values: Prisma.JsonValue; tab?: string }[];
    },
  ): HrEmployeeDto {
    return {
      id: row.id,
      companyScope:
        (
          row.records?.find((r) => r.tab === 'companyScope')?.values as
            string[] | undefined
        )?.[0] === 'ALL'
          ? 'ALL'
          : 'COMPANY',
      companyId:
        (
          row.records?.find((r) => r.tab === 'companyScope')?.values as
            string[] | undefined
        )?.[1] || row.branchId,
      personnelCode: row.personnelCode,
      identificationCode: row.identificationCode ?? null,
      jobTitleId: row.jobTitleId,
      extensions:
        (row.records?.find((r) => !r.tab || r.tab === 'internalContact')
          ?.values as string[] | undefined) ?? [],
      extension: String(
        (
          row.records?.find((r) => !r.tab || r.tab === 'internalContact')
            ?.values as string[] | undefined
        )?.[0] ?? '',
      ),
      branchId: row.branchId,
      userId: row.userId,
      photoDocumentId: row.photoDocumentId,
      organizationBranchId: row.organizationBranchId,
      companyName: row.organizationBranch
        ? ((row.organizationBranch.values as string[])[0] ?? '')
        : '',
      name: row.name,
      kind: row.kind,
      unit: row.unit,
      position: row.position,
      grade: row.grade,
      managerId: row.managerId,
      manager: row.manager?.name ?? '',
      startedAtValue: row.startedAt.toISOString().slice(0, 10),
      status: row.status,
      version: row.version,
    };
  }
  private async assignmentLabels(
    rows: RecordRow[],
    actor: AuthenticatedActor,
  ): Promise<AssignmentLabels> {
    const ownEmployeeId = rows.some(
      (r) => r.section === 'payroll' && r.tab === 'importedPayslips',
    )
      ? (
          await this.database.client.hrEmployee.findFirst({
            where: {
              userId: actor.userId,
              branchId: { in: actor.branchIds },
              deletedAt: null,
            },
            select: { id: true },
          })
        )?.id
      : undefined;
    const assignments = rows.filter(
      (row) => row.section === 'employee' && row.tab === 'assignment',
    );
    if (!assignments.length)
      return { branches: new Map(), managers: new Map(), ownEmployeeId };
    const ids = assignments
      .map((row) => (row.values as string[])[3]!)
      .filter((id) => /^[a-f0-9-]{36}$/i.test(id));
    const [options, managers] = await Promise.all([
      this.iam.listRolesAndBranches(),
      this.database.client.hrEmployee.findMany({
        where: { id: { in: ids }, branchId: { in: actor.branchIds } },
        select: { id: true, name: true },
      }),
    ]);
    return {
      ownEmployeeId,
      branches: new Map(options.branches.map((item) => [item.id, item.name])),
      managers: new Map(managers.map((item) => [item.id, item.name])),
    };
  }
  private validatePenaltySettings(values: string[]) {
    for (const value of values.slice(0, 2))
      if (!/^\d{1,12}$/.test(value))
        throw new BadRequestException(
          'مبلغ جریمه باید عدد صحیح غیرمنفی به تومان باشد.',
        );
    validate.isoDate(values[2]!);
    for (const value of values.slice(3, 6))
      if (!['بله', 'خیر'].includes(value))
        throw new BadRequestException('وضعیت معافیت معتبر نیست.');
    for (let index = 6; index < 8; index++) {
      const rate = validate.digits(values[index] ?? '');
      if (rate && !/^\d{1,12}$/.test(rate))
        throw new BadRequestException(
          'مبلغ جریمه و تشویق باید عدد صحیح غیرمنفی به تومان باشد.',
        );
      values[index] = rate;
    }
  }
  private async canManuallyEditAttendance(actor: AuthenticatedActor) {
    if (!actor.permissions.includes('hr.manage')) return false;
    const users =
      (await this.iam.describeMessagingParticipants?.([actor.userId])) ?? [];
    return canEditAttendance(
      actor,
      users.find((user) => user.id === actor.userId)?.username,
    );
  }

  async dailyPenalty(row: RecordRow): Promise<string | null> {
    return (await this.dailyAttendanceAmounts(row)).dailyPenaltyToman;
  }

  async dailyPenalties(
    rows: readonly RecordRow[],
  ): Promise<Map<string, string>> {
    const amounts = await this.dailyAttendanceAmountMap(rows, false);
    const penalties = new Map<string, string>();
    for (const [id, { dailyPenaltyToman }] of amounts) {
      if (dailyPenaltyToman !== null) penalties.set(id, dailyPenaltyToman);
    }
    return penalties;
  }

  private async dailyAttendanceAmounts(
    row: RecordRow,
    includeOvertime = false,
  ) {
    return (
      (await this.dailyAttendanceAmountMap([row], includeOvertime)).get(
        row.id,
      ) ?? emptyAttendanceAmounts
    );
  }

  private async dailyAttendanceAmountMap(
    rows: readonly RecordRow[],
    includeOvertime: boolean,
  ): Promise<Map<string, AttendanceAmounts>> {
    const result = new Map<string, AttendanceAmounts>();
    const policyRows = rows.filter(
      (r) =>
        r.section === 'time' &&
        r.tab === 'attendance' &&
        r.employeeId &&
        (r.data as { officePolicy?: boolean })?.officePolicy &&
        !inactiveAttendance(r),
    );
    for (const branchId of new Set(policyRows.map((r) => r.branchId))) {
      const branch = policyRows.filter((r) => r.branchId === branchId);
      const rates = await readSettings(this.database.client, branchId);
      const dates = branch.map((r) => (r.values as string[])[1]!).sort();
      const p = persianPeriod(dates[0]!);
      const sources = includeOvertime
        ? await this.database.client.hrRecord.findMany({
            where: {
              branchId,
              section: 'time',
              tab: 'attendance',
              deletedAt: null,
              employeeId: {
                in: [...new Set(branch.map((r) => r.employeeId!))],
              },
              AND: [
                { values: { path: ['1'], gte: monthStart(p.year, p.month) } },
                { values: { path: ['1'], lte: dates.at(-1)! } },
              ],
            },
            select: {
              employeeId: true,
              id: true,
              values: true,
              status: true,
              data: true,
              updatedAt: true,
            },
          })
        : branch;
      const groups = new Map<string, (typeof sources)[number][]>();
      for (const row of sources) {
        const date = (row.values as string[])[1]!;
        const key = row.employeeId! + payrollPeriod(date);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(row);
      }
      for (const group of groups.values()) {
        for (const [id, amounts] of monthPay(group, rates).dayAmounts) {
          result.set(id, {
            dailyPenaltyToman: amounts.dailyPenaltyToman,
            overtimeAmountToman: includeOvertime
              ? amounts.overtimeAmountToman
              : null,
          });
        }
      }
    }
    const byBranch = new Map<string, RecordRow[]>();
    for (const row of rows) {
      if ((row.data as { officePolicy?: boolean })?.officePolicy) continue;
      if (
        row.section !== 'time' ||
        row.tab !== 'attendance' ||
        !row.employeeId ||
        inactiveAttendance(row) ||
        !(row.values as string[])[1]
      )
        continue;
      if (row.status === 'مرخصی') {
        result.set(row.id, {
          ...emptyAttendanceAmounts,
          dailyPenaltyToman: '0',
        });
      }
      const branchRows = byBranch.get(row.branchId) ?? [];
      branchRows.push(row);
      byBranch.set(row.branchId, branchRows);
    }
    for (const [branchId, branchRows] of byBranch) {
      const policies = await this.database.client.hrRecord.findMany({
        where: {
          branchId: branchId,
          section: 'time',
          tab: 'penaltySettings',
          status: 'فعال',
          deletedAt: null,
        },
        take: 1001,
      });
      if (policies.length > 1000)
        throw new ConflictException('تعداد تنظیمات جریمه بیش از حد مجاز است.');
      const applicablePolicies = policies.filter(
        (item) =>
          item.tab === 'penaltySettings' && (item.values as string[])[2],
      );
      applicablePolicies.sort(
        (a, b) =>
          (b.values as string[])[2]!.localeCompare(
            (a.values as string[])[2]!,
          ) ||
          b.updatedAt.getTime() - a.updatedAt.getTime() ||
          b.id.localeCompare(a.id),
      );
      const scheduled = branchRows.flatMap((row) => {
        const date = (row.values as string[])[1]!;
        const policy = applicablePolicies.find(
          (item) =>
            item.tab === 'penaltySettings' &&
            item.status === 'فعال' &&
            (item.values as string[])[2]! <= date,
        );
        if (!policy) return [];
        const start = new Date(Date.parse(date) - 2 * 86400000)
          .toISOString()
          .slice(0, 10);
        const end = new Date(Date.parse(date) + 4 * 86400000)
          .toISOString()
          .slice(0, 10);
        return [{ row, date, policy, start, end }];
      });
      if (!scheduled.length) continue;
      const shared = await this.database.client.hrRecord.findMany({
        where: {
          branchId,
          deletedAt: null,
          OR: [
            {
              section: 'time',
              tab: {
                in: [
                  'penaltySettings',
                  'shift',
                  'workingHours',
                  'mission',
                  'leave',
                  'corrections',
                ],
              },
            },
            {
              section: 'requests',
              tab: { in: ['radanLeave', 'radanMission', 'leave'] },
            },
            { section: 'expenses', tab: 'mission' },
          ],
        },
        take: 10001,
      });
      if (shared.length > 10000)
        throw new ConflictException('حجم داده کارکرد بیش از حد مجاز است.');
      const readPunches = (batch: typeof scheduled, take: number) =>
        this.database.client.hrRecord.findMany({
          where: {
            branchId,
            deletedAt: null,
            section: 'time',
            tab: 'checkins',
            OR: batch.map(({ row, start, end }) => ({
              employeeId: row.employeeId,
              AND: [
                { values: { path: ['1'], gte: start } },
                { values: { path: ['1'], lte: end } },
              ],
            })),
          },
          take,
        });
      for (let offset = 0; offset < scheduled.length; offset += 50) {
        const batch = scheduled.slice(offset, offset + 50);
        const punches = await readPunches(batch, 10001);
        const byEmployee = new Map<string, RecordRow[]>();
        for (const punch of punches) {
          if (!punch.employeeId) continue;
          const employeePunches = byEmployee.get(punch.employeeId) ?? [];
          employeePunches.push(punch);
          byEmployee.set(punch.employeeId, employeePunches);
        }
        for (const entry of batch) {
          const { row, date, policy, start, end } = entry;
          const dayPunches =
            punches.length > 10000
              ? await readPunches([entry], 10001)
              : (byEmployee.get(row.employeeId!) ?? []).filter((punch) => {
                  const day = (punch.values as string[])[1]!;
                  return day >= start && day <= end;
                });
          if (shared.length + dayPunches.length > 10000)
            throw new ConflictException('حجم داده کارکرد بیش از حد مجاز است.');
          result.set(
            row.id,
            this.calculateDailyAttendanceAmounts(
              row,
              row.employeeId!,
              date,
              policy,
              [...shared, ...dayPunches],
              includeOvertime,
            ),
          );
        }
      }
    }
    return result;
  }

  private calculateDailyAttendanceAmounts(
    row: RecordRow,
    employeeId: string,
    date: string,
    policy: RecordRow,
    source: RecordRow[],
    includeOvertime: boolean,
  ): AttendanceAmounts {
    const rates = policy.values as string[];
    const data = row.data as HrWorkflowData | null;
    const amount = {
      overtimeAmountToman:
        includeOvertime && rates[6] && data?.overtimeMinutes != null
          ? new Prisma.Decimal(rates[6])
              .mul(data.overtimeMinutes)
              .div(60)
              .toFixed(0)
          : null,
    };
    if (row.status === 'مرخصی') return { ...amount, dailyPenaltyToman: '0' };
    const view = this.attendanceView(source, employeeId, date);
    if (!view.shiftStart || !view.shiftEnd || !view.events.length)
      return { ...amount, dailyPenaltyToman: '0' };
    if (
      rates[5] === 'بله' &&
      ((row.data as HrWorkflowData | null | undefined)?.attendanceDeviceError ??
        source.some(
          (item) =>
            item.employeeId === employeeId &&
            item.tab === 'corrections' &&
            validate.APPROVED.has(item.status) &&
            view.selected.some((punch) => punch.parentId === item.id) &&
            (item.data as HrWorkflowData).attendanceDeviceError === true,
        ))
    )
      return { ...amount, dailyPenaltyToman: '0' };
    if (rates[7] && data?.deficitMinutes != null)
      return {
        ...amount,
        dailyPenaltyToman: new Prisma.Decimal(rates[7])
          .mul(data.deficitMinutes)
          .toFixed(0),
      };
    if (rates[7]) return { ...amount, dailyPenaltyToman: null };
    const metrics = attendanceScheduleMetrics(
      view.events,
      view.shiftStart,
      view.shiftEnd,
      Number(validate.digits(view.shiftValues?.[3] ?? '0')) || 0,
    );
    const intervals = source
      .filter(
        (item) =>
          item.employeeId === employeeId &&
          validate.APPROVED.has(item.status) &&
          ((['mission', 'radanMission'].includes(item.tab) &&
            rates[3] === 'بله') ||
            (['leave', 'radanLeave'].includes(item.tab) &&
              ((item.values as string[])[4] !== 'ساعتی' ||
                rates[4] === 'بله' ||
                item.code.startsWith('WB-')))),
      )
      .map((item) => {
        const data = item.data as HrWorkflowData;
        const values = item.values as string[];
        return [
          Date.parse(
            (item.tab === 'radanLeave' && values[4] === 'روزانه'
              ? undefined
              : data.startsAt) ?? `${values[2]}T00:00:00+03:30`,
          ),
          Date.parse(
            (item.tab === 'radanLeave' && values[4] === 'روزانه'
              ? undefined
              : data.endsAt) ?? `${values[3]}T23:59:59+03:30`,
          ),
        ] as [number, number];
      })
      .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
    const coverage = approvedLeaveCoverage(
      view.events,
      view.shiftStart,
      view.shiftEnd,
      intervals,
    );
    const dailyPenaltyToman = new Prisma.Decimal(rates[0]!)
      .mul(Math.max(0, (metrics.lateMinutes ?? 0) - coverage.lateCredit))
      .add(
        new Prisma.Decimal(rates[1]!).mul(
          Math.max(0, (metrics.earlyMinutes ?? 0) - coverage.earlyCredit),
        ),
      )
      .toFixed(0);
    return { ...amount, dailyPenaltyToman };
  }

  private async recordDtos(rows: RecordRow[], actor: AuthenticatedActor) {
    const [labels, amounts] = await Promise.all([
      this.assignmentLabels(rows, actor),
      this.dailyAttendanceAmountMap(rows, true),
    ]);
    return Promise.all(
      rows.map((row) => this.recordDto(row, actor, labels, amounts)),
    );
  }
  private async recordDto(
    row: RecordRow,
    actor: AuthenticatedActor,
    display?: AssignmentLabels,
    amounts?: ReadonlyMap<string, AttendanceAmounts>,
  ): Promise<HrRecordDto> {
    const schema = validate.resource(row.section, row.tab);
    const ownSlip =
      schema.key === 'payroll.importedPayslips' &&
      row.employeeId ===
        (display ?? (await this.assignmentLabels([row], actor))).ownEmployeeId;
    const sensitive =
      schema.sensitive && !this.has(actor, 'hr.sensitive') && !ownSlip;
    const values = schema.columns.map(
      (_, index) => (row.values as string[])[index] ?? '',
    );
    if (privateHrResource(schema.key) && !sensitive) {
      values.splice(
        0,
        values.length,
        ...revealHrValues(
          row.data,
          `${row.branchId}:${row.employeeId ?? row.parentId}:${schema.key}`,
        ),
      );
    }
    const fullDayLeave =
      schema.key === 'time.attendance' && row.status === 'مرخصی';
    if (fullDayLeave) {
      values[4] = '0';
      values[5] = '0';
    }
    if (schema.key === 'time.leavePolicies')
      values.splice(
        0,
        values.length,
        ...leavePolicyValues(row.values as string[]),
      );
    if (schema.key === 'employee.assignment') {
      const labels = display ?? (await this.assignmentLabels([row], actor));
      values[0] = labels.branches.get(values[0]!) ?? values[0]!;
      const managerId = values[3];
      if (managerId && /^[a-f0-9-]{36}$/i.test(managerId)) {
        values[3] = labels.managers.get(managerId) ?? 'مدیر پیشین';
      }
    }
    if ((row.data as HrWorkflowData).allBranches)
      schema.columns.forEach((label, index) => {
        if (['شعبه', 'شرکت'].includes(label)) values[index] = 'همه شرکت‌ها';
      });
    return {
      id: row.id,
      code: row.code,
      sharedSourceId: row.sharedSourceId,
      branchId: row.branchId,
      section: row.section,
      tab: row.tab,
      employeeId: row.employeeId,
      parentId: row.parentId,
      jobTitleId: row.jobTitleId,
      columns: [...schema.columns],
      values: sensitive ? schema.columns.map(() => '••••') : values,
      status: row.status,
      version: row.version,
      effectiveAt: row.effectiveAt?.toISOString().slice(0, 10) ?? null,
      appliedAt: row.appliedAt?.toISOString() ?? null,
      deletedAt: row.deletedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      data: sensitive
        ? {}
        : {
            ...(publicHrData(row.data) as HrWorkflowData),
            ...(fullDayLeave
              ? { lateMinutes: 0, earlyMinutes: 0, deficitMinutes: 0 }
              : {}),
            ...(schema.key === 'time.attendance'
              ? amounts
                ? (amounts.get(row.id) ?? emptyAttendanceAmounts)
                : await this.dailyAttendanceAmounts(row, true)
              : {}),
          },
    };
  }
  async dashboardCharts(
    input: Record<string, unknown>,
    actor: AuthenticatedActor,
  ) {
    this.readable(actor);
    validate.object(input, ['organizationBranchId', 'unit']);
    const organizationBranchId = input.organizationBranchId
      ? validate.uuid(input.organizationBranchId)
      : undefined;
    const unit = input.unit
      ? validate.text(input.unit, 'واحد', 200)
      : undefined;
    const branchNames = new Map(
      (await this.iam.listRolesAndBranches()).branches.map((branch) => [
        branch.id,
        branch.name,
      ]),
    );
    const now = new Date();
    const periods = dashboardPeriods(now);
    const result = await this.database.client.$transaction(
      async (tx) => {
        const employees = await tx.hrEmployee.findMany({
          where: {
            AND: [
              this.employeeScope(actor),
              {
                ...(organizationBranchId ? { organizationBranchId } : {}),
                ...(unit ? { unit } : {}),
              },
            ],
          },
          select: {
            id: true,
            name: true,
            unit: true,
            branchId: true,
            organizationBranchId: true,
            organizationBranch: { select: { values: true } },
          },
          orderBy: { id: 'asc' },
          take: 10001,
        });
        if (employees.length > 10000)
          throw new ConflictException('حجم گزارش بیش از حد مجاز است.');
        const ids = employees.map((e) => e.id);
        const [records, entries] = await Promise.all([
          tx.hrRecord.findMany({
            where: {
              AND: [
                this.recordScope(actor),
                {
                  employeeId: { in: ids },
                  OR: [
                    {
                      section: 'time',
                      tab: 'attendance',
                      AND: [
                        {
                          values: {
                            path: ['1'],
                            gte: [
                              periods.quarterFrom,
                              periods.daily,
                            ].sort()[0]!,
                          },
                        },
                        { values: { path: ['1'], lte: periods.today } },
                      ],
                    },
                    {
                      section: { in: ['time', 'requests'] },
                      tab: { in: ['leave', 'radanLeave'] },
                    },
                    { section: 'time', tab: 'minuteLedger' },
                  ],
                },
              ],
            },
            select: {
              id: true,
              employeeId: true,
              section: true,
              tab: true,
              values: true,
              data: true,
              status: true,
              createdAt: true,
              updatedAt: true,
            },
            take: 100001,
          }),
          tx.hrLeaveEntry.findMany({
            where: {
              employeeId: { in: ids },
              year: Number(periods.today.slice(0, 4)),
              createdAt: { lte: now },
            },
            select: {
              employeeId: true,
              year: true,
              days: true,
              createdAt: true,
            },
            take: 100001,
          }),
        ]);
        if (records.length > 100000 || entries.length > 100000)
          throw new ConflictException('حجم گزارش بیش از حد مجاز است.');
        return buildDashboardCharts(
          employees.map((e) => ({
            ...e,
            company:
              (e.organizationBranch?.values as string[] | undefined)?.[0] ||
              branchNames.get(e.branchId) ||
              'شعبه',
          })),
          records,
          entries,
          now,
        );
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        timeout: 30000,
      },
    );
    await this.auditRead(
      actor,
      'dashboard.charts',
      result.charts.reduce((sum, chart) => sum + chart.points.length, 0),
    );
    return result;
  }
  async bootstrap(actor: AuthenticatedActor): Promise<HrBootstrapDto> {
    this.readable(actor);
    // An authorized HR read advances already approved, due changes transactionally.
    // No new decision is made here; appliedAt prevents replay on refresh.
    const workflowWarnings =
      this.has(actor, 'hr.manage') && this.has(actor, 'hr.approve')
        ? await this.applyDue(actor)
        : [];
    const [employees, records, recordCount, options, jobTitles] =
      await Promise.all([
        this.database.client.hrEmployee.findMany({
          where: this.employeeScope(actor),
          include: {
            manager: { select: { name: true } },
            organizationBranch: true,
            records: employeeExtensionProjection,
          },
          orderBy: { name: 'asc' },
          take: 2000,
        }),
        this.database.client.hrRecord.findMany({
          where: this.recordScope(actor),
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          take: 500,
        }),
        this.database.client.hrRecord.count({ where: this.recordScope(actor) }),
        this.iam.listRolesAndBranches(),
        this.database.client.hrRecord.findMany({
          where: {
            section: 'organization',
            tab: 'positions',
            employeeId: null,
            deletedAt: null,
          },
          select: { id: true, values: true, status: true },
          orderBy: { id: 'asc' },
        }),
      ]);
    await this.auditRead(actor, 'bootstrap', records.length);
    return {
      jobTitles: jobTitles.map((row) => ({
        id: row.id,
        name: (row.values as string[])[1] || (row.values as string[])[0] || '',
        status: row.status,
      })),
      employees: employees.map((row) => this.employeeDto(row)),
      records: await this.recordDtos(records, actor),
      recordCount,
      recordsTruncated: recordCount > records.length,
      workflowWarnings,
      branchIds: actor.branchIds,
      branches: options.branches
        .filter((b) => actor.branchIds.includes(b.id))
        .map(({ id, name, code }) => ({ id, name, code })),
      capabilities: {
        manageCompanies:
          this.has(actor, 'hr.manage') && this.has(actor, 'iam.roles.manage'),
        read: true,
        manualAttendance: await this.canManuallyEditAttendance(actor),
        write: this.has(actor, 'hr.manage'),
        approve: this.has(actor, 'hr.approve'),
        sensitive: this.has(actor, 'hr.sensitive'),
        audit: this.has(actor, 'hr.audit'),
        scope:
          this.has(actor, 'hr.read') || this.has(actor, 'hr.manage')
            ? 'branch'
            : this.has(actor, 'hr.team')
              ? 'team'
              : 'self',
      },
      integrations: {
        finance: 'UNAVAILABLE',
        documents: 'PUBLIC_API',
        notifications: 'HR_PERSISTENT',
        biometric: 'UNAVAILABLE',
      },
    };
  }
  async listRecords(input: Record<string, unknown>, actor: AuthenticatedActor) {
    validate.object(input, [
      'section',
      'approvalOnly',
      'tab',
      'employeeId',
      'parentId',
      'search',
      'status',
      'page',
      'pageSize',
      'branchId',
      'companyId',
      'organizationBranchId',
      'from',
      'to',
      'expiresWithin',
      'expired',
      'dateField',
      'sortBy',
    ]);
    const page = input.page === undefined ? 1 : Number(input.page);
    const pageSize = input.pageSize === undefined ? 50 : Number(input.pageSize);
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > 10000 ||
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 200
    )
      throw new BadRequestException('صفحه‌بندی معتبر نیست.');
    const filters: Prisma.HrRecordWhereInput = {};
    const approvalFilter: Prisma.HrRecordWhereInput[] = [];
    if (input.approvalOnly !== undefined) {
      if (input.approvalOnly !== 'true')
        throw new BadRequestException('فیلتر کارتابل معتبر نیست.');
      approvalFilter.push({
        OR: HR_RESOURCE_KEYS.flatMap((key) => {
          const [section, tab] = key.split('.');
          return section && tab && getHrResource(section, tab)?.approval
            ? [{ section, tab }]
            : [];
        }),
      });
    }
    if (input.branchId) filters.branchId = this.branch(actor, input.branchId);
    if (input.organizationBranchId) {
      const company = await this.record(
        this.database.client,
        validate.uuid(input.organizationBranchId, 'شعبه سازمانی'),
        actor,
      );
      if (company.section !== 'organization' || company.tab !== 'branches')
        throw new BadRequestException('فیلتر شعبه سازمانی معتبر نیست.');
      // Explicit classification takes precedence over today's employee assignment.
      // The enclosing IAM scope remains mandatory for every branch of this filter.
      filters.AND = [
        {
          OR: [
            { id: company.id },
            { data: { path: ['organizationBranchId'], equals: company.id } },
            {
              AND: [
                {
                  data: {
                    path: ['organizationBranchId'],
                    equals: Prisma.DbNull,
                  },
                },
                { employee: { organizationBranchId: company.id } },
              ],
            },
          ],
        },
      ];
    }
    if (input.companyId) {
      const companyId = this.branch(actor, input.companyId);
      filters.AND = [
        ...(Array.isArray(filters.AND)
          ? filters.AND
          : filters.AND
            ? [filters.AND]
            : []),
        recordCompanyWhere(companyId),
      ];
    }
    if (input.section)
      filters.section = validate.text(input.section, 'بخش', 40);
    if (input.tab) filters.tab = validate.text(input.tab, 'نوع', 40);
    if (input.employeeId) filters.employeeId = validate.uuid(input.employeeId);
    if (
      input.section === 'time' &&
      input.tab === 'attendance' &&
      !input.employeeId
    )
      filters.employee = { status: 'فعال', deletedAt: null };
    if (input.parentId) filters.parentId = validate.uuid(input.parentId);
    if (input.status) filters.status = validate.text(input.status, 'وضعیت', 80);
    if (input.from || input.to) {
      const from = input.from ? validate.isoDate(input.from) : undefined,
        to = input.to ? validate.isoDate(input.to) : undefined;
      if (from && to && from > to)
        throw new BadRequestException('بازه تاریخ معتبر نیست.');
      // All resources get a normalized searchable business date at creation/update.
      if (input.dateField === 'createdAt')
        filters.createdAt = {
          ...(from ? { gte: from } : {}),
          ...(to ? { lt: new Date(to.getTime() + 86400000) } : {}),
        };
      else
        filters.effectiveAt = {
          ...(from ? { gte: from } : {}),
          ...(to ? { lte: to } : {}),
        };
    }
    if (input.expiresWithin !== undefined || input.expired !== undefined) {
      const now = new Date(new Date().toISOString().slice(0, 10));
      if (
        input.expired !== undefined &&
        !['true', 'false'].includes(String(input.expired))
      )
        throw new BadRequestException('فیلتر انقضا معتبر نیست.');
      if (input.expired === 'true') filters.expiresAt = { lt: now };
      else if (input.expiresWithin !== undefined) {
        const days = Number(input.expiresWithin);
        if (!Number.isInteger(days) || days < 0 || days > 366)
          throw new BadRequestException('بازه انقضا معتبر نیست.');
        filters.expiresAt = {
          gte: now,
          lte: new Date(now.getTime() + days * 86400000),
        };
      }
    }
    if (input.search) {
      const search = validate.text(input.search, 'جست‌وجو', 100);
      const sensitiveKeys = HR_RESOURCE_KEYS.filter((key) => {
        const [section, tab] = key.split('.');
        return getHrResource(section!, tab!)?.sensitive;
      }).map((key) => {
        const [section, tab] = key.split('.');
        return { section: section!, tab: tab! };
      });
      filters.OR = [
        { code: { contains: search, mode: 'insensitive' } },
        { employee: { name: { contains: search, mode: 'insensitive' } } },
        {
          AND: [
            { searchText: { contains: search, mode: 'insensitive' } },
            ...(this.has(actor, 'hr.sensitive')
              ? []
              : [{ NOT: { OR: sensitiveKeys } }]),
          ],
        },
      ];
    }
    if (
      input.dateField !== undefined &&
      !['createdAt', 'effectiveAt'].includes(String(input.dateField))
    )
      throw new BadRequestException('فیلتر تاریخ معتبر نیست.');
    if (
      input.sortBy !== undefined &&
      !['name', 'personnelCode', 'createdAt'].includes(String(input.sortBy))
    )
      throw new BadRequestException('مرتب‌سازی معتبر نیست.');
    const orderBy: Prisma.HrRecordOrderByWithRelationInput[] =
      input.sortBy === 'name'
        ? [{ employee: { name: 'asc' } }, { id: 'asc' }]
        : input.sortBy === 'personnelCode'
          ? [{ employee: { personnelCode: 'asc' } }, { id: 'asc' }]
          : input.section === 'time' && input.tab === 'attendance'
            ? [
                { effectiveAt: { sort: 'desc', nulls: 'last' } },
                { createdAt: 'desc' },
                { id: 'asc' },
              ]
            : [{ createdAt: 'desc' }, { id: 'asc' }];
    const where = {
      AND: [this.recordScope(actor), filters, ...approvalFilter],
    };
    if (filters.section === 'organization' && filters.tab === 'units') {
      // Shared units have a record per company. Pick one visible member before
      // paginating so copies neither consume page slots nor inflate the total.
      const candidates = await this.database.client.hrRecord.findMany({
        where,
        orderBy,
        select: { id: true, sharedSourceId: true },
      });
      const seen = new Set<string>();
      const unique = candidates.filter(({ id, sharedSourceId }) => {
        const key = sharedSourceId ?? id;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const ids = unique
        .slice((page - 1) * pageSize, page * pageSize)
        .map(({ id }) => id);
      const rows = await this.database.client.hrRecord.findMany({
        where: { AND: [where, { id: { in: ids } }] },
        orderBy,
      });
      await this.auditRead(actor, 'records.list', rows.length);
      return {
        items: await this.recordDtos(rows, actor),
        total: unique.length,
        page,
        pageSize,
      };
    }
    const [rows, total] = await Promise.all([
      this.database.client.hrRecord.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy,
      }),
      this.database.client.hrRecord.count({ where }),
    ]);
    await this.auditRead(actor, 'records.list', rows.length);
    return {
      items: await this.recordDtos(rows, actor),
      total,
      page,
      pageSize,
    };
  }
  private async transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.database.client.$transaction(work, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 10000,
          timeout: 20000,
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError) {
          if (['P2034', 'P2002'].includes(error.code) && attempt < 2) continue;
          if (['P2002', 'P2034'].includes(error.code))
            throw new ConflictException(
              'رکورد هم‌زمان تغییر کرده یا شناسه تکراری است؛ داده را تازه کنید.',
            );
          if (error.code === 'P2003')
            throw new BadRequestException('مرجع مرتبط معتبر نیست.');
        }
        throw error;
      }
    }
    throw new ConflictException('تلاش هم‌زمان ناموفق بود.');
  }
  private async command<T>(
    actor: AuthenticatedActor,
    keyInput: unknown,
    body: unknown,
    work: (tx: Tx) => Promise<T>,
    shouldStore?: (result: T) => boolean,
  ): Promise<T> {
    const key = validate.text(keyInput, 'کلید یکتای درخواست', 120);
    if (!/^[A-Za-z0-9._:-]{8,120}$/.test(key))
      throw new BadRequestException('Idempotency-Key معتبر الزامی است.');
    const hash = createHash('sha256')
      .update(JSON.stringify(body))
      .digest('hex');
    return this.transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${actor.userId + ':' + key}, 0))::text`;
      const existing = await tx.hrCommand.findUnique({
        where: { actorId_key: { actorId: actor.userId, key } },
      });
      if (existing) {
        if (existing.hash !== hash)
          throw new ConflictException(
            'این کلید قبلاً با محتوای متفاوت استفاده شده است.',
          );
        return existing.result as T;
      }
      const result = await work(tx);
      if (!shouldStore || shouldStore(result))
        await tx.hrCommand.create({
          data: { actorId: actor.userId, key, hash, result: json(result) },
        });
      return result;
    });
  }
  private async audit(
    tx: Tx,
    actor: AuthenticatedActor,
    entity: {
      branchId: string;
      employeeId?: string | null;
      recordId?: string | null;
    },
    action: string,
    changes: unknown,
    version?: number,
    fromStatus?: string,
    toStatus?: string,
  ) {
    await tx.hrAuditEvent.create({
      data: {
        ...entity,
        actorId: actor.userId,
        action,
        changes: json(changes),
        version: version ?? null,
        fromStatus: fromStatus ?? null,
        toStatus: toStatus ?? null,
      },
    });
    if (!action.endsWith('.read'))
      await tx.hrNotification.create({
        data: {
          ...entity,
          action,
          title: action.endsWith('.delete')
            ? 'رکورد منابع انسانی بایگانی شد'
            : action.includes('approve')
              ? 'درخواست منابع انسانی تأیید شد'
              : 'تغییر منابع انسانی ثبت شد',
        },
      });
  }
  private async auditRead(
    actor: AuthenticatedActor,
    source: string,
    count: number,
  ) {
    if (actor.branchIds.length)
      await this.database.client.hrAuditEvent.createMany({
        data: actor.branchIds.map((branchId) => ({
          branchId,
          actorId: actor.userId,
          action: 'record.read',
          changes: {
            source,
            count,
            sensitive: this.has(actor, 'hr.sensitive'),
          },
        })),
      });
  }
  private async documentReference(
    id: unknown,
    actor: AuthenticatedActor,
    branchId?: string,
  ) {
    const documentId = validate.uuid(id, 'سند');
    this.require(actor, 'documents.metadata.read');
    const result = await this.documents.detail(documentId, actor, {
      sensitiveReason: 'اتصال مرجع به پرونده منابع انسانی',
    });
    if (result.data.type.domain !== 'HUMAN_RESOURCES')
      throw new BadRequestException('سند باید در دامنه منابع انسانی باشد.');
    if (branchId && result.data.branchId !== branchId)
      throw new BadRequestException('سند باید متعلق به همان شعبه دسترسی باشد.');
    return documentId;
  }
  private async manager(
    tx: Tx,
    id: unknown,
    branchId: string,
    actor: AuthenticatedActor,
    employeeId?: string,
  ) {
    if (id === null || id === undefined || id === '') return null;
    const manager = await this.employee(tx, validate.uuid(id, 'مدیر'), actor);
    if (manager.branchId !== branchId || manager.id === employeeId)
      throw new BadRequestException(
        'مدیر باید در همان شعبه و متفاوت از کارمند باشد.',
      );
    let current: Employee | null = manager;
    const visited = new Set<string>();
    while (current?.managerId) {
      if (current.managerId === employeeId || visited.has(current.id))
        throw new BadRequestException('چرخه مدیریت مجاز نیست.');
      visited.add(current.id);
      current = await tx.hrEmployee.findUnique({
        where: { id: current.managerId },
      });
    }
    return manager.id;
  }
  private async userReference(id: unknown, branchId: string) {
    if (!id) return null;
    const userId = validate.uuid(id, 'حساب کاربری');
    const users = await this.iam.listUsers();
    if (
      !users.some(
        (user) =>
          user.id === userId &&
          user.status === 'ACTIVE' &&
          user.branches.some((b) => b.branch.id === branchId),
      )
    )
      throw new BadRequestException('حساب کاربری فعال در شعبه پیدا نشد.');
    return userId;
  }
  private async setEmployeeExtension(
    tx: Tx,
    employee: Employee,
    value: unknown,
    actor: AuthenticatedActor,
  ) {
    if (value === undefined) return;
    if (Array.isArray(value) && value.length > 20)
      throw new BadRequestException('حداکثر ۲۰ شماره داخلی مجاز است.');
    const extensions = [
      ...new Set(
        (Array.isArray(value) ? value : [value])
          .map((item: unknown) => {
            const extension = validate.digits(
              validate.text(item, 'شماره داخلی', 20, true),
            );
            if (extension && !/^\d{1,20}$/.test(extension))
              throw new BadRequestException(
                'شماره داخلی باید فقط شامل رقم باشد.',
              );
            return extension;
          })
          .filter(Boolean),
      ),
    ];
    const row = await tx.hrRecord.findFirst({
      where: {
        employeeId: employee.id,
        branchId: employee.branchId,
        section: 'employee',
        tab: 'internalContact',
        deletedAt: null,
      },
    });
    if (
      JSON.stringify(row?.values ?? []) === JSON.stringify(extensions) ||
      (!row && !extensions.length)
    )
      return;
    const saved = row
      ? await tx.hrRecord.update({
          where: { id: row.id },
          data: {
            values: extensions,
            searchText: extensions.join(' '),
            version: { increment: 1 },
            ...(extensions.length ? {} : { deletedAt: new Date() }),
          },
        })
      : await tx.hrRecord.create({
          data: {
            employeeId: employee.id,
            branchId: employee.branchId,
            section: 'employee',
            tab: 'internalContact',
            code: `HR-EXT-${randomUUID()}`,
            values: extensions,
            searchText: extensions.join(' '),
            status: 'فعال',
          },
        });
    await this.audit(
      tx,
      actor,
      {
        employeeId: employee.id,
        branchId: employee.branchId,
        recordId: saved.id,
      },
      'employee.extension',
      { before: row?.values ?? [], after: extensions },
      saved.version,
    );
  }
  private async employeeJobTitle(
    tx: Tx,
    input: Record<string, unknown>,
    existing?: Employee,
  ) {
    if (
      input.jobTitleId === undefined &&
      (input.position === undefined || input.position === existing?.position)
    )
      return undefined;
    // Legacy clients may create their historical free-text title; the current editor sends a catalogue ID.
    if (input.jobTitleId === undefined && !existing) return undefined;
    const name = validate.text(
      input.position ?? existing?.position,
      'عنوان شغلی',
    );
    const title =
      input.jobTitleId === undefined
        ? null
        : await tx.hrRecord.findFirst({
            where: {
              section: 'organization',
              tab: 'positions',
              employeeId: null,
              deletedAt: null,
              status: 'فعال',
              id: validate.uuid(input.jobTitleId, 'عنوان شغلی'),
            },
          });
    // Name-only edits resolve the canonical catalogue without accepting an arbitrary assignment.
    const candidates =
      input.jobTitleId === undefined
        ? await tx.hrRecord.findMany({
            where: {
              section: 'organization',
              tab: 'positions',
              employeeId: null,
              deletedAt: null,
              status: 'فعال',
            },
            orderBy: { id: 'asc' },
          })
        : title
          ? [title]
          : [];
    const result = candidates.find(
      (row) =>
        ((row.values as string[])[1] || (row.values as string[])[0]) === name,
    );
    if (!result)
      throw new BadRequestException('عنوان شغلی فعال را از فهرست انتخاب کنید.');
    return result;
  }
  private async validateEmployeeUnit(
    tx: Tx,
    value: unknown,
    employee: Employee,
  ) {
    const unit = validate.text(value, 'واحد', 160, true);
    if (!unit) return '';
    const rows = await tx.hrRecord.findMany({
      where: {
        section: 'organization',
        tab: 'units',
        branchId: employee.branchId,
        deletedAt: null,
        status: 'فعال',
      },
    });
    const companyRecords = employee.organizationBranchId
      ? await tx.hrRecord.findMany({
          where: {
            branchId: employee.branchId,
            section: 'organization',
            tab: 'branches',
            deletedAt: null,
            status: 'فعال',
          },
        })
      : [];
    const company = companyRecords.find(
      (r) => r.id === employee.organizationBranchId,
    );
    const aliases = new Set(
      companyRecords
        .filter(
          (r) =>
            company &&
            hrBranchKey((r.values as string[])[0] ?? '') ===
              hrBranchKey((company.values as string[])[0] ?? ''),
        )
        .map((r) => r.id),
    );
    if (
      !rows.some(
        (row) =>
          (row.values as string[])[0] === unit &&
          (!employee.organizationBranchId ||
            !(row.data as HrWorkflowData).organizationBranchId ||
            (row.data as HrWorkflowData).organizationBranchId ===
              employee.organizationBranchId ||
            aliases.has(
              (row.data as HrWorkflowData).organizationBranchId ?? '',
            )),
      )
    )
      throw new BadRequestException('واحد فعال همان شرکت را انتخاب کنید.');
    return unit;
  }
  private async insertEmployee(
    tx: Tx,
    input: Record<string, unknown>,
    actor: AuthenticatedActor,
    photoDocumentId: string | null = null,
  ) {
    const branchId = this.branch(actor, input.branchId);
    const jobTitle = await this.employeeJobTitle(tx, input);
    const row = await tx.hrEmployee.create({
      data: {
        branchId,
        jobTitleId: jobTitle?.id ?? null,
        userId: await this.userReference(input.userId, branchId),
        photoDocumentId,
        organizationBranchId: input.organizationBranchId
          ? await this.organizationBranch(
              tx,
              input.organizationBranchId,
              branchId,
              actor,
            )
          : null,
        personnelCode: input.personnelCode
          ? validate.text(input.personnelCode, 'کد پرسنلی', 50).toUpperCase()
          : `HR-${randomUUID().slice(0, 12).toUpperCase()}`,
        name: validate.text(input.name, 'نام'),
        kind: validate.text(input.kind, 'نوع همکاری', 80),
        unit: input.unit ? validate.text(input.unit, 'واحد') : '',
        position: validate.text(input.position, 'عنوان شغلی'),
        grade: validate.text(input.grade, 'رده', 40),
        managerId: await this.manager(tx, input.managerId, branchId, actor),
        startedAt: validate.isoDate(input.startedAtValue),
        status: input.status ? validate.status(input.status, false) : 'فعال',
      },
    });
    await this.setEmployeeExtension(
      tx,
      row,
      input.extensions ?? input.extension,
      actor,
    );
    if (input.groupId !== undefined)
      await this.setEmployeeGroup(tx, row, input.groupId, actor);
    const assignment = await tx.hrRecord.create({
      data: {
        branchId,
        employeeId: row.id,
        jobTitleId: jobTitle?.id ?? null,
        code: `HR-ASG-${randomUUID().slice(0, 12).toUpperCase()}`,
        section: 'employee',
        tab: 'assignment',
        values: [
          branchId,
          row.unit,
          row.position,
          row.managerId ?? '',
          row.startedAt.toISOString().slice(0, 10),
        ],
        status: 'فعال',
        effectiveAt: row.startedAt,
        appliedAt: new Date(),
      },
    });
    await this.audit(
      tx,
      actor,
      { branchId, employeeId: row.id, recordId: assignment.id },
      'employee.create',
      { fields: employeeKeys },
      row.version,
      undefined,
      row.status,
    );
    return row;
  }
  private chartCoordinates(schema: HrResourceDefinition, data: HrWorkflowData) {
    if (
      (data.chartX !== undefined || data.chartY !== undefined) &&
      ![
        'organization.branches',
        'organization.units',
        'organization.chartEmployees',
      ].includes(schema.key)
    )
      throw new BadRequestException(
        'مختصات فقط برای گره‌های چارت سازمانی مجاز است.',
      );
  }
  private async chartEmployee(
    tx: Tx,
    schema: HrResourceDefinition,
    employee: Employee | null,
    branchId: string,
    parentId: string | null,
    data: HrWorkflowData,
    actor: AuthenticatedActor,
    id?: string,
  ) {
    if (schema.key !== 'organization.chartEmployees') return;
    if (!employee || employee.branchId !== branchId)
      throw new BadRequestException('کارمند گره باید متعلق به همان شعبه باشد.');
    if (
      await tx.hrRecord.count({
        where: {
          section: 'organization',
          tab: 'chartEmployees',
          employeeId: employee.id,
          branchId,
          ...(employee.organizationBranchId
            ? {
                OR: [
                  {
                    data: {
                      path: ['organizationBranchId'],
                      equals: employee.organizationBranchId,
                    },
                  },
                  {
                    data: {
                      path: ['organizationBranchId'],
                      equals: Prisma.DbNull,
                    },
                  },
                ],
              }
            : {}),
          deletedAt: null,
          ...(id ? { id: { not: id } } : {}),
        },
      })
    )
      throw new ConflictException('این کارمند قبلاً در چارت قرار گرفته است.');
    let cursor = parentId;
    const seen = new Set(id ? [id] : []);
    let company: string | null | undefined =
      data.organizationBranchId || employee.organizationBranchId;
    while (cursor) {
      if (seen.has(cursor) || seen.size > 1000)
        throw new BadRequestException('چرخه ساختار سازمانی مجاز نیست.');
      seen.add(cursor);
      const parent = await this.record(tx, cursor, actor);
      if (
        parent.branchId !== branchId ||
        !['organization.units', 'organization.chartEmployees'].includes(
          `${parent.section}.${parent.tab}`,
        ) ||
        parent.status !== 'فعال'
      )
        throw new BadRequestException(
          'والد گره باید فعال و متعلق به همان شعبه باشد.',
        );
      if (parent.employeeId === employee.id)
        throw new BadRequestException('کارمند نمی‌تواند والد خودش باشد.');
      const parentCompany = (parent.data as HrWorkflowData)
        .organizationBranchId;
      if (parentCompany && company && company !== parentCompany)
        throw new BadRequestException(
          'گره و والد باید متعلق به یک شرکت باشند.',
        );
      company ||= parentCompany;
      cursor = parent.parentId;
    }
    if (
      company &&
      employee.organizationBranchId &&
      company !== employee.organizationBranchId
    )
      throw new BadRequestException(
        'کارمند و گره باید متعلق به یک شرکت باشند.',
      );
    if (company) {
      await this.organizationBranch(tx, company, branchId, actor);
      data.organizationBranchId = company;
      if (id) await this.assertChartDescendantsCompany(tx, id, company);
    }
  }
  private async organizationBranch(
    tx: Tx,
    id: unknown,
    branchId: string,
    actor: AuthenticatedActor,
  ) {
    const row = await this.record(tx, validate.uuid(id, 'شعبه سازمانی'), actor);
    if (
      row.section !== 'organization' ||
      row.tab !== 'branches' ||
      row.branchId !== branchId ||
      row.status !== 'فعال'
    )
      throw new BadRequestException(
        'شعبه سازمانی باید فعال و در همان محدوده دسترسی باشد.',
      );
    return row.id;
  }
  private async companyDependants(tx: Tx, id: string) {
    return tx.hrRecord.count({
      where: {
        deletedAt: null,
        data: { path: ['organizationBranchId'], equals: id },
      },
    });
  }
  private async unitCompany(
    tx: Tx,
    branchId: string,
    parentId: string | null,
    data: HrWorkflowData,
    actor: AuthenticatedActor,
    id?: string,
  ) {
    const visited = new Set<string>(id ? [id] : []);
    let cursor = parentId;
    while (cursor) {
      if (visited.has(cursor))
        throw new BadRequestException('چرخه ساختار سازمانی مجاز نیست.');
      visited.add(cursor);
      const parent = await this.record(tx, cursor, actor);
      if (
        parent.branchId !== branchId ||
        parent.section !== 'organization' ||
        parent.tab !== 'units'
      )
        throw new BadRequestException('والد باید واحد سازمانی همان شعبه باشد.');
      const company = (parent.data as HrWorkflowData).organizationBranchId;
      if (company) {
        if (data.organizationBranchId && data.organizationBranchId !== company)
          throw new BadRequestException(
            'واحد و والد باید متعلق به همان شرکت باشند.',
          );
        data.organizationBranchId = company;
      }
      cursor = parent.parentId;
    }
    if (data.organizationBranchId)
      await this.organizationBranch(
        tx,
        data.organizationBranchId,
        branchId,
        actor,
      );
    if (id && data.organizationBranchId)
      await this.assertChartDescendantsCompany(
        tx,
        id,
        data.organizationBranchId,
      );
  }
  private async assertChartDescendantsCompany(
    tx: Tx,
    id: string,
    companyId: string,
  ) {
    let frontier = [id],
      inspected = 0;
    const seen = new Set([id]);
    while (frontier.length) {
      const children = await tx.hrRecord.findMany({
        where: {
          parentId: { in: frontier },
          section: 'organization',
          tab: { in: ['units', 'chartEmployees'] },
          deletedAt: null,
        },
        select: { id: true, data: true },
        take: 2001,
      });
      inspected += children.length;
      if (inspected > 2000)
        throw new ConflictException(
          'ساختار بزرگ است؛ تغییر شرکت نیازمند بررسی سازمانی است.',
        );
      if (
        children.some((child) => {
          const company = (child.data as HrWorkflowData).organizationBranchId;
          return company && company !== companyId;
        })
      )
        throw new BadRequestException(
          'واحد دارای زیرمجموعه متعلق به شرکت دیگر است.',
        );
      frontier = [];
      for (const child of children) {
        if (seen.has(child.id))
          throw new BadRequestException('چرخه ساختار سازمانی مجاز نیست.');
        seen.add(child.id);
        frontier.push(child.id);
      }
    }
  }
  private compatibleRecordInput(value: unknown, row: RecordRow) {
    const legacy =
      row.section === 'time'
        ? (
            {
              workingHours: 8,
              leaveTransferRules: 9,
              leavePolicies: Array.isArray(value) && value.length === 7 ? 7 : 8,
              penaltySettings: 6,
            } as Record<string, number>
          )[row.tab]
        : row.section === 'organization' && row.tab === 'branches'
          ? 5
          : undefined;
    if (
      legacy !== undefined &&
      Array.isArray(value) &&
      value.length === legacy &&
      Array.isArray(row.values) &&
      row.values.length > legacy
    )
      return [...value, ...row.values.slice(legacy)];
    return value;
  }
  private compatibleIdentityInput(value: unknown, row?: RecordRow) {
    if (!Array.isArray(value) || value.length !== 14 || !row) return value;
    const previous = revealHrValues(
      row.data,
      `${row.branchId}:${row.employeeId ?? row.parentId}:employee.identity`,
    );
    return [...value, previous[14] ?? ''];
  }
  private async insertPersonnelProfile(
    tx: Tx,
    employee: Employee,
    input: Record<string, unknown>,
    actor: AuthenticatedActor,
    existing: RecordRow[] = [],
  ) {
    const identitySchema = validate.resource('employee', 'identity');
    const identity = validate.recordValues(
      this.compatibleIdentityInput(
        input.identityValues,
        existing.find((row) => row.tab === 'identity'),
      ),
      identitySchema,
    );
    this.nameParts({ firstName: identity[0], lastName: identity[1] });
    if (`${identity[0]} ${identity[1]}` !== employee.name)
      throw new BadRequestException('نام و اطلاعات هویتی کارمند یکسان نیستند.');
    const contacts = input.contactValues ?? [];
    if (!Array.isArray(contacts) || contacts.length > 20)
      throw new BadRequestException('حداکثر بیست شماره تماس مجاز است.');
    const phoneSchema = validate.resource('employee', 'phones');
    const phones = contacts.map((values) =>
      validate.recordValues(values, phoneSchema),
    );
    const seen = new Set<string>();
    for (const phone of phones) {
      const normalized = `${phone[0]}:${validate.digits(phone[1]!).replace(/[()+-]/g, '')}`;
      if (seen.has(normalized))
        throw new BadRequestException('شماره تماس تکراری است.');
      seen.add(normalized);
    }
    const remaining = [...existing];
    for (const [schema, values] of [
      [identitySchema, identity],
      ...phones.map((phone) => [phoneSchema, phone] as const),
    ] as const) {
      const index = remaining.findIndex((row) => row.tab === schema.tab);
      const previous = index < 0 ? undefined : remaining.splice(index, 1)[0];
      const data = {
        values: values.map(() => '••••'),
        searchText: '',
        data: json({
          ...(previous ? publicHrData(previous.data) : {}),
          ...protectHrValues(
            values,
            `${employee.branchId}:${employee.id}:${schema.key}`,
          ),
        }),
      };
      let recordId: string;
      let version: number;
      if (previous) {
        const changed = await tx.hrRecord.updateMany({
          where: {
            id: previous.id,
            version: previous.version,
            deletedAt: null,
          },
          data: { ...data, version: { increment: 1 } },
        });
        if (changed.count !== 1)
          throw new ConflictException('نسخه رکورد تغییر کرده است.');
        recordId = previous.id;
        version = previous.version + 1;
      } else {
        const row = await tx.hrRecord.create({
          data: {
            ...data,
            branchId: employee.branchId,
            employeeId: employee.id,
            section: schema.section,
            tab: schema.tab,
            code: `HR-PRIVATE-${randomUUID().slice(0, 16)}`,
            status: 'فعال',
          },
        });
        recordId = row.id;
        version = row.version;
      }
      await this.audit(
        tx,
        actor,
        {
          branchId: employee.branchId,
          employeeId: employee.id,
          recordId,
        },
        previous ? 'personnel.profile.update' : 'personnel.profile.create',
        { fields: schema.columns },
        version,
      );
    }
    for (const previous of remaining) {
      const changed = await tx.hrRecord.updateMany({
        where: { id: previous.id, version: previous.version, deletedAt: null },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      if (changed.count !== 1)
        throw new ConflictException('نسخه رکورد تغییر کرده است.');
      await this.audit(
        tx,
        actor,
        {
          branchId: employee.branchId,
          employeeId: employee.id,
          recordId: previous.id,
        },
        'personnel.profile.remove',
        { fields: ['شماره‌های تماس'] },
        previous.version + 1,
      );
    }
  }
  async createEmployee(body: unknown, key: unknown, actor: AuthenticatedActor) {
    this.require(actor, 'hr.manage');
    const input = validate.object(body, employeeKeys);
    this.nameParts(input);
    const privateProfile =
      input.identityValues !== undefined || input.contactValues !== undefined;
    if (privateProfile) this.require(actor, 'hr.sensitive');
    const photo = input.photoDocumentId
      ? await this.documentReference(
          input.photoDocumentId,
          actor,
          this.branch(actor, input.branchId),
        )
      : null;
    const result = await this.command(
      actor,
      key,
      {
        operation: 'employee.create',
        input: privateProfile
          ? privateCommandFingerprint(input, actor.userId)
          : input,
      },
      async (tx) => {
        const employee = await this.insertEmployee(tx, input, actor, photo);
        await saveEmployeeCompanyScope(
          tx,
          employee,
          input.companyScope,
          input.companyId,
          actor.branchIds,
        );
        if (privateProfile)
          await this.insertPersonnelProfile(tx, employee, input, actor);
        return { id: employee.id };
      },
    );
    return this.employeeDto(
      await this.employee(this.database.client, result.id, actor),
    );
  }
  async updateEmployee(id: string, body: unknown, actor: AuthenticatedActor) {
    this.require(actor, 'hr.manage');
    const input = validate.object(body, [
      ...employeeKeys,
      'profileRecords',
      'version',
    ]);
    const privateProfile =
      input.identityValues !== undefined || input.contactValues !== undefined;
    if (privateProfile) {
      this.require(actor, 'hr.sensitive');
      if (
        !Array.isArray(input.identityValues) ||
        !Array.isArray(input.contactValues)
      )
        throw new BadRequestException('اطلاعات هویتی و تماس الزامی است.');
      if (
        !Array.isArray(input.profileRecords) ||
        input.profileRecords.length > 100
      )
        throw new BadRequestException('نسخه اطلاعات هویتی و تماس الزامی است.');
      for (const record of input.profileRecords) {
        const value = validate.object(record, ['id', 'version']);
        validate.text(value.id, 'شناسه رکورد', 100);
        validate.version(value.version);
      }
    } else if (input.profileRecords !== undefined)
      throw new BadRequestException('اطلاعات هویتی و تماس الزامی است.');
    const expected = validate.version(input.version);
    const photo = input.photoDocumentId
      ? await this.documentReference(
          input.photoDocumentId,
          actor,
          input.branchId === undefined
            ? (await this.employee(this.database.client, id, actor)).branchId
            : this.branch(actor, input.branchId),
        )
      : undefined;
    const row = await this.transaction(async (tx) => {
      const existing = await this.employee(tx, id, actor);
      if (existing.version !== expected)
        throw new ConflictException('نسخه کارمند تغییر کرده است.');
      for (const key of ['startedAtValue'])
        if (input[key] !== undefined)
          throw new BadRequestException(
            'تغییر انتصاب باید از گردش ارتقا یا انتقال با تاریخ اثر ثبت شود.',
          );
      const targetBranchId =
        input.branchId === undefined
          ? existing.branchId
          : this.branch(actor, input.branchId);
      const movingBranch = targetBranchId !== existing.branchId;
      if (movingBranch) this.require(actor, 'hr.sensitive');
      if (
        movingBranch &&
        (await tx.hrEmployee.count({
          where: { managerId: id, status: 'فعال', deletedAt: null },
        }))
      )
        throw new ConflictException(
          'ابتدا مدیر کارکنان زیرمجموعه را تعیین کنید.',
        );
      const targetCompanyId =
        input.organizationBranchId === undefined
          ? movingBranch
            ? null
            : existing.organizationBranchId
          : input.organizationBranchId === null
            ? null
            : await this.organizationBranch(
                tx,
                input.organizationBranchId,
                targetBranchId,
                actor,
              );
      const destination = {
        ...existing,
        branchId: targetBranchId,
        organizationBranchId: targetCompanyId,
      };
      const jobTitle = await this.employeeJobTitle(tx, input, existing);
      const data: Prisma.HrEmployeeUncheckedUpdateManyInput = {
        version: { increment: 1 },
        ...(movingBranch ? { branchId: targetBranchId, managerId: null } : {}),
        ...(input.organizationBranchId !== undefined || movingBranch
          ? { organizationBranchId: targetCompanyId }
          : {}),
      };
      for (const key of ['name', 'kind', 'personnelCode'] as const)
        if (input[key] !== undefined)
          data[key] = validate.text(
            input[key],
            key,
            key === 'personnelCode' ? 50 : key === 'kind' ? 80 : 160,
          );
      if (jobTitle) data.jobTitleId = jobTitle.id;
      if (
        (input.unit !== undefined && input.unit !== existing.unit) ||
        movingBranch ||
        targetCompanyId !== existing.organizationBranchId
      )
        data.unit = await this.validateEmployeeUnit(
          tx,
          input.unit ?? existing.unit,
          destination,
        );
      if (input.position !== undefined)
        data.position = validate.text(input.position, 'عنوان شغلی');
      if (input.grade !== undefined)
        data.grade = validate.text(input.grade, 'رده', 40);
      if (input.managerId !== undefined)
        data.managerId = await this.manager(
          tx,
          input.managerId,
          targetBranchId,
          actor,
          id,
        );
      const nameParts = this.nameParts(input);
      if (nameParts) data.name = nameParts.join(' ');
      if (input.status !== undefined && input.status !== existing.status) {
        if (!['فعال', 'غیرفعال'].includes(String(input.status)))
          throw new BadRequestException('وضعیت کارمند معتبر نیست.');
        data.status = String(input.status);
      }
      if (input.groupId !== undefined)
        await this.setEmployeeGroup(tx, destination, input.groupId, actor);
      if (input.userId !== undefined)
        data.userId = await this.userReference(input.userId, targetBranchId);
      else if (movingBranch && existing.userId)
        await this.userReference(existing.userId, targetBranchId);
      if (photo !== undefined) data.photoDocumentId = photo;
      const changed = await tx.hrEmployee.updateMany({
        where: { id, version: expected, deletedAt: null },
        data,
      });
      if (changed.count !== 1)
        throw new ConflictException('نسخه کارمند تغییر کرده است.');
      const current = await tx.hrEmployee.findUniqueOrThrow({ where: { id } });
      const assignmentChanged = (
        [
          'jobTitleId',
          'branchId',
          'organizationBranchId',
          'unit',
          'position',
          'grade',
          'managerId',
        ] as const
      ).some((key) => current[key] !== existing[key]);
      if (assignmentChanged) {
        const effectiveAt = new Date();
        const previous = await tx.hrRecord.findFirst({
          where: {
            employeeId: id,
            branchId: current.branchId,
            section: 'employee',
            tab: 'assignment',
            deletedAt: null,
          },
          orderBy: [
            { effectiveAt: 'desc' },
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
        });
        const assignmentData = {
          branchId: current.branchId,
          employeeId: id,
          jobTitleId: current.jobTitleId,
          section: 'employee',
          tab: 'assignment',
          data: current.organizationBranchId
            ? { organizationBranchId: current.organizationBranchId }
            : {},

          values: [
            current.branchId,
            current.unit,
            current.position,
            current.managerId ?? '',
            (previous?.effectiveAt ?? current.startedAt)
              .toISOString()
              .slice(0, 10),
          ],
          effectiveAt: previous?.effectiveAt ?? current.startedAt,
          appliedAt: effectiveAt,
          status: current.status,
        };
        const assignment = previous
          ? await tx.hrRecord.update({
              where: { id: previous.id },
              data: { ...assignmentData, version: { increment: 1 } },
            })
          : await tx.hrRecord.create({
              data: { ...assignmentData, code: `HR-ASG-${randomUUID()}` },
            });
        await this.audit(
          tx,
          actor,
          {
            branchId: current.branchId,
            employeeId: id,
            recordId: assignment.id,
          },
          'employee.assignment.correct',
          {
            before: {
              branchId: existing.branchId,
              organizationBranchId: existing.organizationBranchId,
              unit: existing.unit,
              position: existing.position,
              grade: existing.grade,
              managerId: existing.managerId,
            },
            after: {
              branchId: current.branchId,
              organizationBranchId: current.organizationBranchId,
              unit: current.unit,
              position: current.position,
              grade: current.grade,
              managerId: current.managerId,
            },
          },
          expected + 1,
        );
      }
      await saveEmployeeCompanyScope(
        tx,
        current,
        input.companyScope,
        input.companyId,
        actor.branchIds,
      );
      await this.setEmployeeExtension(
        tx,
        existing,
        input.extensions ?? input.extension,
        actor,
      );
      if (privateProfile) {
        const records = await tx.hrRecord.findMany({
          where: {
            employeeId: id,
            branchId: existing.branchId,
            section: 'employee',
            tab: { in: ['identity', 'phones'] },
            deletedAt: null,
          },
          orderBy: { id: 'asc' },
        });
        const snapshot = input.profileRecords as {
          id: string;
          version: number;
        }[];
        if (
          snapshot.length !== records.length ||
          new Set(snapshot.map((r) => r.id)).size !== snapshot.length ||
          records.some(
            (r) =>
              !snapshot.some((v) => v.id === r.id && v.version === r.version),
          )
        )
          throw new ConflictException(
            'نسخه اطلاعات هویتی و تماس تغییر کرده است.',
          );
        if (records.filter((r) => r.tab === 'identity').length > 1)
          throw new ConflictException('بیش از یک پرونده هویتی ثبت شده است.');
        await this.insertPersonnelProfile(
          tx,
          {
            ...existing,
            name: typeof data.name === 'string' ? data.name : existing.name,
          },
          input,
          actor,
          records,
        );
      } else if (typeof data.name === 'string')
        await this.syncIdentityNames(tx, existing, data.name, nameParts, actor);
      if (movingBranch) {
        const currentProfile = await tx.hrRecord.findMany({
          where: {
            employeeId: id,
            branchId: existing.branchId,
            OR: [
              {
                section: 'employee',
                tab: { in: ['identity', 'phones', 'internalContact'] },
              },
              { section: 'payrollWorksheets', tab: 'configuration' },
            ],
            deletedAt: null,
          },
        });
        for (const record of currentProfile) {
          const payConfiguration = record.section === 'payrollWorksheets';
          const key = payConfiguration
            ? 'payroll-worksheet:v1'
            : `employee.${record.tab}`;
          const contextId = payConfiguration ? record.id : id;
          const privateData =
            payConfiguration || privateHrResource(key)
              ? {
                  ...publicHrData(record.data),
                  ...protectHrValues(
                    revealHrValues(
                      record.data,
                      `${existing.branchId}:${contextId}:${key}`,
                    ),
                    `${targetBranchId}:${contextId}:${key}`,
                  ),
                }
              : record.data;
          await tx.hrRecord.update({
            where: { id: record.id },
            data: {
              branchId: targetBranchId,
              data: json(privateData),
              version: { increment: 1 },
            },
          });
        }
        if (input.groupId === undefined)
          await this.setEmployeeGroup(tx, destination, null, actor);
      }
      await this.audit(
        tx,
        actor,
        { branchId: existing.branchId, employeeId: id },
        'employee.update',
        {
          before: { name: existing.name, kind: existing.kind },
          fields: Object.keys(input),
        },
        expected + 1,
      );
      return tx.hrEmployee.findUniqueOrThrow({
        where: { id },
        include: {
          organizationBranch: true,
          records: employeeExtensionProjection,
          manager: { select: { name: true } },
        },
      });
    });
    return this.employeeDto(row);
  }
  async deleteEmployee(
    id: string,
    expected: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'hr.manage');
    const v = validate.version(Number(expected));
    return this.transaction(async (tx) => {
      const row = await this.employee(tx, id, actor);
      if (
        await tx.hrEmployee.count({ where: { managerId: id, deletedAt: null } })
      )
        throw new ConflictException(
          'ابتدا مدیر کارکنان زیرمجموعه را تغییر دهید.',
        );
      if (
        await tx.hrRecord.count({
          where: {
            employeeId: id,
            deletedAt: null,
            section: { not: 'employee' },
          },
        })
      )
        throw new ConflictException(
          'کارمند دارای پرونده عملیاتی است؛ از پایان همکاری استفاده کنید.',
        );
      const result = await tx.hrEmployee.updateMany({
        where: { id, version: v, deletedAt: null },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      if (result.count !== 1)
        throw new ConflictException('نسخه کارمند تغییر کرده است.');
      await this.audit(
        tx,
        actor,
        { branchId: row.branchId, employeeId: id },
        'employee.delete',
        { reason: 'بایگانی کارمند' },
        v + 1,
      );
      return { id, deleted: true };
    });
  }
  private async writeResource(
    schema: HrResourceDefinition,
    actor: AuthenticatedActor,
    employee?: Employee | null,
  ) {
    if (
      ['time.checkins', 'time.corrections'].includes(schema.key) &&
      !(await this.canManuallyEditAttendance(actor))
    )
      throw new ForbiddenException('ویرایش دستی تردد برای این حساب مجاز نیست.');
    if (schema.readOnly || systemResources.has(schema.key))
      throw new ForbiddenException('این رکورد توسط گردش عملیاتی تولید می‌شود.');
    if (schema.sensitive) this.require(actor, 'hr.sensitive');
    if (
      !this.has(actor, 'hr.manage') &&
      !(
        schema.selfService &&
        this.has(actor, 'hr.self') &&
        employee?.userId === actor.userId
      )
    )
      throw new ForbiddenException('مجوز تغییر این نوع رکورد وجود ندارد.');
  }
  private async approve(
    tx: Tx,
    schema: HrResourceDefinition,
    actor: AuthenticatedActor,
    employee?: Employee | null,
  ) {
    this.require(actor, 'hr.approve');
    if (schema.sensitive) this.require(actor, 'hr.sensitive');
    if (employee?.userId === actor.userId)
      throw new ForbiddenException('تأیید درخواست خود مجاز نیست.');
    if (!this.has(actor, 'hr.manage')) {
      const manager = employee?.managerId
        ? await tx.hrEmployee.findUnique({ where: { id: employee.managerId } })
        : null;
      if (!this.has(actor, 'hr.team') || manager?.userId !== actor.userId)
        throw new ForbiddenException(
          'تأیید فقط برای کارکنان زیرمجموعه مجاز است.',
        );
    }
  }
  private async values(
    tx: Tx,
    schema: HrResourceDefinition,
    input: unknown,
    employee: Employee | null,
    branchId: string,
    data: HrWorkflowData,
    parentId?: string | null,
    recordId?: string,
  ) {
    const submitted = Array.isArray(input) ? [...input] : input;
    const canonicalEmployeeColumn = schema.columns.indexOf('کارمند');
    if (Array.isArray(submitted) && employee && canonicalEmployeeColumn >= 0)
      submitted[canonicalEmployeeColumn] = employee.name;
    const values = validate.recordValues(submitted, schema);
    if (schema.key === 'expenses.claims' && data.missionExpense) {
      const expense = data.missionExpense;
      if (
        !new Prisma.Decimal(expense.amount).equals(values[4]!) ||
        (data.currency && data.currency !== values[3]) ||
        !data.startsAt ||
        validate.localClockParts(new Date(data.startsAt)).date !== values[2]
      )
        throw new BadRequestException(
          'اطلاعات هزینه با مقادیر ثبت‌شده یکسان نیست.',
        );
      data.currency = values[3]!;
    }

    const employeeColumn = schema.columns.indexOf('کارمند');
    if (employeeColumn >= 0 && employee) values[employeeColumn] = employee.name;
    if (
      ['time.corrections', 'requests.attendance'].includes(schema.key) &&
      employee
    ) {
      const date = values[1]!;
      validate.isoDate(date);
      const source = await tx.hrRecord.findMany({
        where: {
          branchId,
          employeeId: employee.id,
          section: 'time',
          tab: { in: ['checkins', 'shift', 'workingHours'] },
          deletedAt: null,
        },
        take: 10001,
      });
      if (source.length > 10000)
        throw new ConflictException(
          'تعداد تردد برای محاسبه مستقیم بیش از حد مجاز است.',
        );
      const { events, result } = this.attendanceView(source, employee.id, date);
      values[2] = events.length
        ? `${Math.floor(result.worked / 60)}:${String(result.worked % 60).padStart(2, '0')}`
        : 'تردد ثبت نشده';
      if (data.startsAt || data.endsAt) {
        if (!data.startsAt || !data.endsAt)
          throw new BadRequestException(
            'زمان شروع و پایان اصلاح باید با هم مشخص شوند.',
          );
        const start = validate.localClockParts(new Date(data.startsAt)),
          end = validate.localClockParts(new Date(data.endsAt));
        const nextDate = new Date(validate.isoDate(date).getTime() + 86400000)
          .toISOString()
          .slice(0, 10);
        if (
          start.date !== date ||
          ![date, nextDate].includes(end.date) ||
          Date.parse(data.endsAt) - Date.parse(data.startsAt) > 86400000
        )
          throw new BadRequestException(
            'بازه اصلاح باید با روز کارکرد منطبق و حداکثر ۲۴ ساعت باشد.',
          );
        values[3] = `${start.time} تا ${end.time}${end.date !== date ? ' (روز بعد)' : ''}`;
      }
    }
    if (
      ['expenses.mission', 'time.mission'].includes(schema.key) &&
      (data.startsAt || data.endsAt || data.missionExpense)
    ) {
      if (
        !data.startsAt ||
        !data.endsAt ||
        validate.localClockParts(new Date(data.startsAt)).date !== values[2] ||
        validate.localClockParts(new Date(data.endsAt)).date !== values[3]
      )
        throw new BadRequestException('ساعت و تاریخ مأموریت باید یکسان باشند.');
    }
    if (['requests.radanLeave', 'requests.radanMission'].includes(schema.key)) {
      const hourly = values[4] === 'ساعتی';
      data.startsAt = hourly
        ? validate.localClockToUtc(values[2]!, values[5]!).toISOString()
        : validate.localClockToUtc(values[2]!, '00:00').toISOString();
      data.endsAt = hourly
        ? validate.localClockToUtc(values[3]!, values[6]!).toISOString()
        : new Date(
            validate.localClockToUtc(values[3]!, '23:59').getTime() + 59999,
          ).toISOString();
      if (hourly)
        data.minutes =
          (Date.parse(data.endsAt) - Date.parse(data.startsAt)) / 60000;
      else delete data.minutes;
      const category =
        schema.key === 'requests.radanLeave' ? 'مرخصی' : 'مأموریت';
      data.requestSubtype = `${category} ${values[4]} ${values[1]}${values[7] === 'بله' ? ' با جایگزینی' : ''}`;
      if (
        schema.key === 'requests.radanMission' &&
        values[1] === 'وابسته به پایان مأموریت'
      )
        data.requestSubtype = 'مأموریت وابسته به پایان مأموریت';
      if (
        schema.key === 'requests.radanMission' &&
        values[1] === 'پایان مأموریت'
      )
        data.requestSubtype = 'پایان مأموریت';
    }
    if (schema.key === 'time.remote') {
      if (values[3] === 'ساعتی') {
        const starts = validate.localClockToUtc(values[1]!, values[4]!);
        const ends = validate.localClockToUtc(values[2]!, values[5]!);
        data.startsAt = starts.toISOString();
        data.endsAt = ends.toISOString();
        data.minutes = (ends.getTime() - starts.getTime()) / 60000;
      } else {
        data.startsAt = values[1] + 'T00:00:00.000Z';
        data.endsAt = values[2] + 'T23:59:59.999Z';
        delete data.minutes;
      }
    }
    if (schema.key === 'time.shift' && values[9]) {
      const days = hrShiftWeekdays(values[9]);
      if (
        days.length > 7 ||
        days.some((day) => !(HR_WEEKDAYS as readonly string[]).includes(day))
      )
        throw new BadRequestException('روز هفته معتبر انتخاب کنید.');
      values[9] = [...new Set(days)].join('، ');
      if (parentId)
        throw new BadRequestException('شیفت هفتگی به الگوی تقویم وابسته نیست.');
      if (!values[1] || !values[2] || values[1] === values[2])
        throw new BadRequestException('ساعت شروع و پایان معتبر انتخاب کنید.');
      validate.isoDate(values[7]);
      validate.isoDate(values[8]);
      if (Date.parse(values[8]!) - Date.parse(values[7]!) > 366 * 86400000)
        throw new BadRequestException('بازه شیفت حداکثر یک سال است.');
      await this.assertShiftPeriod(tx, branchId, values);
      const existing = await tx.hrRecord.findMany({
        where: {
          branchId,
          employeeId: employee!.id,
          section: 'time',
          tab: 'shift',
          status: 'فعال',
          deletedAt: null,
          ...(recordId ? { id: { not: recordId } } : {}),
        },
      });
      for (
        let time = Date.parse(values[7]!);
        time <= Date.parse(values[8]!);
        time += 86400000
      ) {
        const date = new Date(time).toISOString().slice(0, 10);
        if (
          hrShiftMatchesDate(values, date) &&
          existing.some(
            (row) =>
              hrShiftMatchesDate(row.values as string[], date) &&
              (!(row.data as HrWorkflowData).templateSchedule ||
                Boolean((row.data as HrWorkflowData).templateSchedule![date])),
          )
        )
          throw new ConflictException('کارمند در روز انتخابی شیفت فعال دارد.');
      }
    }
    if (schema.key === 'time.shift' && parentId) {
      const template = await tx.hrRecord.findFirst({
        where: {
          id: parentId,
          branchId,
          section: 'time',
          tab: 'shiftTemplates',
          status: 'فعال',
          deletedAt: null,
        },
      });
      if (template?.tab === 'shiftTemplates') {
        const days = await tx.hrRecord.findMany({
          where: {
            parentId,
            branchId,
            section: 'time',
            tab: 'templateDays',
            status: 'فعال',
            deletedAt: null,
          },
          take: 1101,
        });
        if (!days.length || days.length > 1100)
          throw new BadRequestException('روزهای تقویم شیفت باید تعریف شوند.');
        const inRange = days.filter((day) => {
          const date = (day.values as string[])[0]!;
          return date >= values[7]! && date <= values[8]!;
        });
        if (!inRange.length)
          throw new BadRequestException('روزهای تقویم شیفت باید تعریف شوند.');
        assertTemplateIntervals(inRange.map((day) => day.values as string[]));
        data.templateSchedule = Object.fromEntries(
          inRange.map((day) => {
            const d = day.values as string[];
            return [d[0]!, { values: d.slice(1) }];
          }),
        );
        values[0] = (template.values as string[])[0]!;
        return values;
      }
      delete data.templateSchedule;

      const hours = await tx.hrRecord.findFirst({
        where: {
          id: parentId,
          branchId,
          section: 'time',
          tab: 'workingHours',
          deletedAt: null,
          status: 'فعال',
        },
      });
      if (!hours)
        throw new BadRequestException(
          'ساعت کاری فعال متعلق به همین شعبه را انتخاب کنید.',
        );
      const v = hours.values as string[];
      values[1] = v[2]!;
      values[2] = v[3]!;
      data.shiftEndDayOffset = ['همان روز', 'یک روز بعد', 'دو روز بعد'].indexOf(
        v[4]!,
      );
      data.attendanceBeforeHours = Number(validate.digits(v[5]!));
      data.attendanceAfterHours = Number(validate.digits(v[6]!));
      const minute = (clock: string) =>
        Number(validate.digits(clock).slice(0, 2)) * 60 +
        Number(validate.digits(clock).slice(3));
      const length =
        data.shiftEndDayOffset * 1440 + minute(v[3]!) - minute(v[2]!);
      if (length >= 1440 && values[7] !== values[8])
        throw new BadRequestException(
          'شیفت ۲۴ساعته یا بیشتر باید برای یک روز شروع مشخص ثبت شود.',
        );
    }
    if (schema.key === 'time.biometric')
      for (const label of ['آخرین همگام‌سازی', 'تعداد رکورد', 'سلامت اتصال']) {
        const i = schema.columns.indexOf(label);
        if (i >= 0) values[i] = label === 'تعداد رکورد' ? '0' : 'در دسترس نیست';
      }
    if (schema.key === 'lifecycle.promotion' && employee) {
      values[1] = employee.position;
      values[2] = employee.grade;
      values[6] = 'تعیین توسط سامانه';
    }
    if (schema.key === 'lifecycle.transfer' && employee) {
      values[1] = employee.branchId;
      values[2] = employee.unit;
      if (data.targetBranchId) values[3] = data.targetBranchId;
    }
    if (schema.key === 'time.overtime') {
      const start = validate.localClockToUtc(values[1]!, values[2]!),
        end = validate.localClockToUtc(values[1]!, values[3]!);
      const minutes = (end.getTime() - start.getTime()) / 60000;
      if (minutes <= 0 || minutes > 960)
        throw new BadRequestException(
          'بازه اضافه‌کاری باید در همان روز و حداکثر ۱۶ ساعت باشد.',
        );
      values[4] = `${minutes} دقیقه`;
      data.minutes = minutes;
      data.startsAt = start.toISOString();
      data.endsAt = end.toISOString();
    }
    if (schema.key === 'time.checkins') {
      if (!['ورود', 'خروج'].includes(values[3]!))
        throw new BadRequestException('نوع تردد باید ورود یا خروج باشد.');
      const date = values[1]!;
      const at = validate.localClockToUtc(date, values[2]!);
      if (data.startsAt && data.startsAt !== at.toISOString())
        throw new BadRequestException(
          'زمان UTC با ساعت و تاریخ محلی مطابقت ندارد.',
        );
      data.startsAt = at.toISOString();
      await this.assertOpenPeriod(tx, branchId, date);
      const duplicate = await tx.hrRecord.findFirst({
        where: {
          branchId,
          employeeId: employee?.id ?? null,
          section: 'time',
          tab: 'checkins',
          deletedAt: null,
          values: { equals: values },
        },
      });
      if (duplicate) throw new ConflictException('این تردد قبلاً ثبت شده است.');
    }
    const starts = schema.columns.findIndex((c) =>
      ['از تاریخ', 'تاریخ شروع', 'تاریخ رفت'].includes(c),
    );
    const ends = schema.columns.findIndex((c) =>
      ['تا تاریخ', 'تاریخ پایان', 'تاریخ برگشت'].includes(c),
    );
    if (
      starts >= 0 &&
      ends >= 0 &&
      values[starts] &&
      values[ends] &&
      values[ends]! < values[starts]!
    )
      throw new BadRequestException('پایان بازه نمی‌تواند پیش از شروع باشد.');
    return values;
  }
  private effective(
    schema: HrResourceDefinition,
    values: string[],
    input: unknown,
  ) {
    const index = schema.columns.indexOf('تاریخ اثر');
    if (input !== undefined) return validate.isoDate(input, 'تاریخ اثر');
    if (index >= 0 && values[index])
      return validate.isoDate(values[index], 'تاریخ اثر');
    if (schema.key === 'lifecycle.separation')
      return validate.isoDate(values[2], 'آخرین روز کاری');
    const firstDate = schema.fields.findIndex((field) => field.type === 'date');
    return firstDate >= 0 && values[firstDate] && values[firstDate] !== '—'
      ? validate.isoDate(values[firstDate])
      : new Date(new Date().toISOString().slice(0, 10));
  }
  private expiry(schema: HrResourceDefinition, values: string[]) {
    const index = schema.columns.findIndex((label) =>
      ['تاریخ پایان', 'تا تاریخ', 'تاریخ اعتبار'].includes(label),
    );
    return index >= 0 && values[index] && values[index] !== '—'
      ? validate.isoDate(values[index])
      : null;
  }
  private async amounts(
    tx: Tx,
    row: RecordRow,
    schema: HrResourceDefinition,
    values: string[],
    data: HrWorkflowData,
  ) {
    const money = schema.fields.filter((f) => f.type === 'money');
    await tx.hrRecordAmount.deleteMany({ where: { recordId: row.id } });
    for (const field of money) {
      const value = values[schema.fields.indexOf(field)];
      if (!value || value === '—') continue;
      const currency = data.currency || values[schema.columns.indexOf('ارز')];
      if (!currency || !/^[A-Z]{3}$/.test(currency))
        throw new BadRequestException('برای مبلغ، کد ارز سه‌حرفی الزامی است.');
      await this.directory.master.assertCurrency(currency);
      await tx.hrRecordAmount.upsert({
        where: { recordId_field: { recordId: row.id, field: field.key } },
        create: {
          recordId: row.id,
          field: field.key,
          amount: new Prisma.Decimal(validate.digits(value)),
          currency,
        },
        update: {
          amount: new Prisma.Decimal(validate.digits(value)),
          currency,
        },
      });
    }
  }
  private async departmentSubstitutes(
    branchId: string,
    userId: string,
    tx?: Tx,
  ) {
    const client = tx ?? this.database.client;
    const employee = await client.hrEmployee.findFirst({
      where: { branchId, userId, status: 'فعال', deletedAt: null },
      select: { unit: true, organizationBranchId: true },
    });
    if (!employee?.unit.trim()) return [];
    const colleagues = await client.hrEmployee.findMany({
      where: {
        branchId,
        unit: employee.unit,
        organizationBranchId: employee.organizationBranchId,
        status: 'فعال',
        deletedAt: null,
        userId: { not: null },
      },
      select: { userId: true },
    });
    const ids = new Set(colleagues.map((row) => row.userId));
    return (await this.iam.leaveSubstituteUsers(branchId, tx)).filter(
      (user) => user.id !== userId && ids.has(user.id),
    );
  }
  async leaveOptions(branchId: string, actor: AuthenticatedActor) {
    this.branch(actor, branchId);
    const users = await this.iam.leaveSubstituteUsers(branchId);
    if (
      !users.some((user) => user.id === actor.userId) &&
      !this.has(actor, 'hr.manage')
    )
      throw new ForbiddenException();
    return { users: await this.departmentSubstitutes(branchId, actor.userId) };
  }
  async uploadMissionEvidence(
    branchId: string,
    file: UploadedDocumentFile | undefined,
    actor: AuthenticatedActor,
  ) {
    this.branch(actor, branchId);
    await this.workbenchLeaveEmployee(
      this.database.client,
      branchId,
      actor.userId,
      actor,
    );
    return this.documents.uploadLeaveEvidence(
      branchId,
      '2099-12-31',
      file,
      actor,
      {},
      'MissionEvidence',
    );
  }
  async uploadLeaveEvidence(
    branchId: string,
    validUntil: string,
    file: UploadedDocumentFile | undefined,
    actor: AuthenticatedActor,
  ) {
    this.branch(actor, branchId);
    validate.isoDate(validUntil);
    await this.leaveOptions(branchId, actor);
    return this.documents.uploadLeaveEvidence(
      branchId,
      validUntil,
      file,
      actor,
      {},
    );
  }
  async leaveEvidence(
    recordId: string,
    documentId: string,
    actor: AuthenticatedActor,
  ) {
    const row = await this.record(this.database.client, recordId, actor);
    const data = row.data as HrWorkflowData;
    if (
      !['time.leave', 'requests.leave', 'requests.radanLeave'].includes(
        `${row.section}.${row.tab}`,
      ) ||
      !data.leaveAttachmentIds?.includes(documentId)
    )
      throw new NotFoundException();
    if (
      !this.has(actor, 'hr.manage') &&
      !(
        row.employeeId &&
        (await this.employee(this.database.client, row.employeeId, actor))
          .userId === actor.userId
      )
    )
      throw new ForbiddenException();
    return this.documents.downloadLeaveEvidence(
      documentId,
      row.branchId,
      actor,
    );
  }
  private async monthlyLeavePolicy(tx: Tx, branchId: string, type: string) {
    const rows = await tx.hrRecord.findMany({
      where: {
        branchId,
        section: 'time',
        tab: 'leavePolicies',
        status: 'فعال',
        deletedAt: null,
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    });
    const row = rows.find(
      (r) =>
        [7, 8, 9].includes((r.values as string[]).length) &&
        (r.values as string[])[0] === type,
    );
    return row ? parseMonthlyLeavePolicy(row.values as string[]) : null;
  }
  async missionPettyFund(branchId: string, actor: AuthenticatedActor) {
    this.require(actor, 'hr.manage');
    this.branch(actor, validate.uuid(branchId));
    if (!this.missionPetty)
      throw new ConflictException('سرویس تنخواه در دسترس نیست.');
    return this.missionPetty.summary(branchId, actor);
  }
  private async workbenchLeaveEmployee(
    tx: Tx,
    branchId: string,
    senderId: string,
    actor: AuthenticatedActor,
  ) {
    this.branch(actor, branchId);
    const employee = await tx.hrEmployee.findFirst({
      where: { userId: senderId, deletedAt: null, status: 'فعال' },
    });
    if (!employee)
      throw new BadRequestException(
        'پرونده فعال کارمند به حساب درخواست‌کننده متصل نیست.',
      );
    this.branch(actor, employee.branchId);
    return employee;
  }
  async requirePolicyManager(
    tx: Tx,
    branchId: string,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'hr.manage');
    this.require(actor, 'hr.approve');
    this.branch(actor, branchId);
    await assertPolicyManager(tx, branchId, actor.userId);
  }
  async policyScope(actor: AuthenticatedActor) {
    if (!this.has(actor, 'hr.manage') || !this.has(actor, 'hr.approve'))
      return [];
    const people = await this.database.client.hrEmployee.findMany({
      where: {
        userId: actor.userId,
        branchId: { in: actor.branchIds },
        status: 'فعال',
        deletedAt: null,
      },
    });
    return people.filter(hrManager).map((e) => e.branchId);
  }
  async policyPanel(
    query: Record<string, unknown>,
    actor: AuthenticatedActor,
  ): Promise<HrPolicyPanel> {
    const input = validate.object(query, [
      'branchId',
      'month',
      'year',
      'employeeId',
    ]);
    const branchId = this.branch(actor, input.branchId),
      year = Number(input.year),
      month = Number(input.month);
    monthStart(year, month);
    return this.transaction(async (tx) => {
      await this.requirePolicyManager(tx, branchId, actor);
      const employees = await tx.hrEmployee.findMany({
        where: {
          branchId,
          deletedAt: null,
          status: 'فعال',
          ...(input.employeeId ? { id: validate.uuid(input.employeeId) } : {}),
        },
        orderBy: { name: 'asc' },
      });
      const balances = await policyBalances(tx, branchId, employees);
      const settings = await readSettings(tx, branchId);
      const rows = await tx.hrRecord.findMany({
        where: {
          branchId,
          deletedAt: null,
          OR: [
            { section: 'workPolicy' },
            { code: { startsWith: 'HRE-' } },
            {
              code: { startsWith: 'WB-' },
              data: { path: ['officeRequest'], equals: true },
            },
          ],
        },
        orderBy: { updatedAt: 'desc' },
        take: 300,
      });
      const users = await this.iam.describeMessagingParticipants(
        rows.flatMap((r) =>
          (r.data as { reviewedBy?: string }).reviewedBy
            ? [(r.data as { reviewedBy: string }).reviewedBy]
            : [],
        ),
      );
      return {
        settings,
        employees: employees.map((e) => ({
          employeeId: e.id,
          code: e.personnelCode,
          name: e.name,
          unit: e.unit,
          bank: earnedBank(balances.get(e.id)!.year, year, month).bank,
        })),
        history: rows.map((r) => {
          const data = r.data as {
            reason?: string;
            reviewedBy?: string;
            requestId?: string;
          };
          const values = r.values as string[];
          return {
            id: r.id,
            version: r.version,
            employeeId: r.employeeId,
            reason: data.reason ?? '',
            status: r.status,
            title:
              r.section === 'workPolicy'
                ? values.join(' · ')
                : [
                    values[0],
                    r.tab === 'corrections'
                      ? 'اصلاح تردد'
                      : r.tab === 'radanLeave'
                        ? 'مرخصی'
                        : 'مأموریت',
                    values[1],
                    values[2],
                    values[3],
                  ].join(' · '),
            date: r.effectiveAt?.toISOString().slice(0, 10) ?? '',
            at: r.updatedAt.toISOString(),
            actor:
              users.find((u) => u.id === data.reviewedBy)?.displayName ?? '',
            ...(r.code.startsWith('HRE-') &&
            r.tab !== 'corrections' &&
            data.requestId
              ? { manualId: data.requestId }
              : {}),
          };
        }),
      };
    });
  }
  private readManualDraft(raw: unknown): WorkbenchPolicyDraft {
    const input = validate.object(raw, ['leave', 'correction', 'mission']);
    const draft: WorkbenchPolicyDraft = {};
    if (input.leave) {
      const l = validate.object(input.leave, [
        'from',
        'to',
        'mode',
        'startTime',
        'endTime',
        'half',
        'confirmedBorrow',
        'leaveType',
        'reason',
      ]);
      draft.leave = officeLeave({
        from: validate.text(l.from, 'تاریخ شروع', 10),
        to: validate.text(l.to, 'تاریخ پایان', 10),
        mode: validate.text(l.mode, 'مدت مرخصی') as 'ساعتی' | 'روزانه',
        reason: '',
        ...(l.half
          ? { half: validate.text(l.half, 'نیمه روز') as 'first' | 'second' }
          : {}),
        ...(l.mode === 'ساعتی'
          ? {
              startTime: validate.text(l.startTime, 'ساعت ورود', 5),
              endTime: validate.text(l.endTime, 'ساعت خروج', 5),
            }
          : {}),
        leaveType: (l.leaveType ?? 'استحقاقی') as 'استحقاقی' | 'استعلاجی',
        confirmedBorrow: validate.text(
          l.confirmedBorrow,
          'تأیید برداشت',
          800,
          true,
        ),
      });
    }
    if (input.correction) {
      const c = validate.object(input.correction, [
        'date',
        'arrival',
        'departure',
        'attendanceVersion',
      ]);
      draft.correction = {
        date: validate.text(c.date, 'تاریخ', 10),
        arrival: validate.text(c.arrival, 'ورود', 5, true) || undefined,
        departure: validate.text(c.departure, 'خروج', 5, true) || undefined,
        attendanceVersion: Number(c.attendanceVersion),
      };
    }
    if (input.mission) {
      const m = validate.object(input.mission, [
        'from',
        'to',
        'startTime',
        'endTime',
        'destination',
        'daily',
        'workIntervals',
      ]);
      if (
        m.workIntervals !== undefined &&
        (!Array.isArray(m.workIntervals) || m.workIntervals.length > 8)
      )
        throw new BadRequestException('ساعات کار واقعی معتبر نیست.');
      const workIntervals = Array.isArray(m.workIntervals)
        ? m.workIntervals.map((value: unknown) => {
            const row = validate.object(value, ['date', 'from', 'to']);
            return {
              date: validate.text(row.date, 'تاریخ', 10),
              from: validate.text(row.from, 'شروع', 5),
              to: validate.text(row.to, 'پایان', 5),
            };
          })
        : [];
      draft.mission = {
        from: validate.text(m.from, 'تاریخ شروع', 10),
        to: validate.text(m.to, 'تاریخ پایان', 10),
        destination: validate.text(m.destination, 'مقصد', 200),
        daily: m.daily === true,
        workIntervals,
        startTime: validate.text(m.startTime, 'ساعت شروع', 5),
        endTime: validate.text(m.endTime, 'ساعت پایان', 5),
      };
    }
    requestDates(draft);
    return draft;
  }
  async policyManualPreview(body: unknown, actor: AuthenticatedActor) {
    const input = validate.object(body, ['employeeId', 'draft']);
    return this.transaction(async (tx) => {
      const employee = await this.employee(
        tx,
        validate.uuid(input.employeeId),
        actor,
      );
      await this.requirePolicyManager(tx, employee.branchId, actor);
      if (employee.userId === actor.userId || employee.status !== 'فعال')
        throw new ForbiddenException();
      return this.policyPreview(
        tx,
        employee,
        this.readManualDraft(input.draft),
        'preview',
      );
    });
  }
  async policyAdmin(body: unknown, key: string, actor: AuthenticatedActor) {
    const input = validate.object(body, [
      'operation',
      'branchId',
      'employeeId',
      'draft',
      'reason',
      'settings',
      'year',
      'month',
      'minutes',
      'manualId',
    ]);
    const branchId = this.branch(actor, input.branchId);
    const reason = validate.text(input.reason, 'دلیل اصلاح', 500);
    const bounded = (value: unknown, max: number) => {
      if (
        !Number.isSafeInteger(value) ||
        Number(value) < 0 ||
        Number(value) > max
      )
        throw new BadRequestException('مقدار خارج از محدوده است.');
      return Number(value);
    };
    return this.command(
      actor,
      key,
      { command: 'work-policy', input },
      async (tx) => {
        await this.requirePolicyManager(tx, branchId, actor);
        const reviewedBy = actor.userId;
        if (input.operation === 'rates') {
          const s = validate.object(input.settings, [
            'hourlyBonusToman',
            'missingMinuteToman',
            'correctionDays',
            'missionHours',
            'effectiveFrom',
          ]);
          const policy: HrPolicySettings = {
            hourlyBonusToman: bounded(s.hourlyBonusToman, 100000000),
            missingMinuteToman: bounded(s.missingMinuteToman, 10000000),
            correctionDays: bounded(s.correctionDays, 365),
            missionHours: bounded(s.missionHours, 8760),
            effectiveFrom: validate.text(s.effectiveFrom, 'تاریخ اثر', 10),
          };
          policyDate(policy.effectiveFrom);
          const row = await tx.hrRecord.create({
            data: {
              branchId,
              code: 'HR-RATE-' + randomUUID(),
              section: 'workPolicy',
              tab: 'rates',
              status: 'فعال',
              effectiveAt: validate.isoDate(policy.effectiveFrom),
              values: ['تغییر نرخ و مهلت', policy.effectiveFrom],
              data: json({ policy, reviewedBy, reason }),
            },
          });
          await this.audit(
            tx,
            actor,
            { branchId, recordId: row.id },
            'policy.rates',
            { policy, reason },
            1,
          );
          return { id: row.id };
        }
        if (input.operation === 'cancel')
          return this.cancelWorkPolicy(
            tx,
            branchId,
            '',
            validate.uuid(input.manualId),
            reason,
            actor,
            true,
          );
        const employee = await this.employee(
          tx,
          validate.uuid(input.employeeId),
          actor,
        );
        if (
          employee.branchId !== branchId ||
          employee.status !== 'فعال' ||
          employee.userId === actor.userId
        )
          throw new ForbiddenException();
        if (input.operation === 'recalculate') {
          const year = bounded(input.year, 1599),
            month = bounded(input.month, 12);
          const first = monthStart(year, month);
          const next = monthStart(
            month === 12 ? year + 1 : year,
            month === 12 ? 1 : month + 1,
          );
          policyDate(first);
          const through = [next, localDay()].sort()[0]!;
          await lockBalance(tx, employee.id);
          // Replay only existing days. No missing biometric import is converted to an absence.
          const days = await tx.hrRecord.findMany({
            where: {
              branchId,
              employeeId: employee.id,
              deletedAt: null,
              section: 'time',
              tab: { in: ['attendance', 'checkins'] },
              AND: [
                { values: { path: ['1'], gte: first } },
                { values: { path: ['1'], lt: through } },
              ],
            },
          });
          const disabled = new Set(
            days
              .filter((d) => d.tab === 'attendance' && inactiveAttendance(d))
              .map((d) => (d.values as string[])[1]),
          );
          const dates = [
            ...new Set(days.map((d) => (d.values as string[])[1]!)),
          ]
            .filter(
              (date) =>
                !disabled.has(date) &&
                date >= employee.startedAt.toISOString().slice(0, 10),
            )
            .sort();
          if (!dates.length)
            throw new BadRequestException(
              'کارکرد ثبت‌شده‌ای برای روزهای پایان‌یافته این ماه وجود ندارد.',
            );
          const totals = await this.recalculatePolicyDates(
            tx,
            employee,
            dates,
            actor,
          );
          const row = await tx.hrRecord.create({
            data: {
              branchId,
              employeeId: employee.id,
              code: 'HR-REPLAY-' + randomUUID(),
              section: 'workPolicy',
              tab: 'recalculate',
              status: 'ثبت‌شده',
              effectiveAt: validate.isoDate(first),
              values: [
                employee.name,
                'محاسبه مجدد کارکرد',
                year + '/' + month,
                totals.days + ' روز',
              ],
              data: json({ reviewedBy, reason, totals }),
            },
          });
          await this.audit(
            tx,
            actor,
            { branchId, employeeId: employee.id, recordId: row.id },
            'policy.recalculate',
            { dates, totals, reason },
            1,
          );
          return { id: row.id };
        }
        if (input.operation === 'manual') {
          const draft = this.readManualDraft(input.draft);
          const result = await this.postWorkPolicy(
            tx,
            employee,
            randomUUID(),
            draft,
            reason,
            actor,
            true,
          );
          return { id: result.id };
        }
        if (input.operation !== 'opening') throw new BadRequestException();
        const year = bounded(input.year, 1599),
          month = bounded(input.month, 12),
          minutes = bounded(input.minutes, month === 0 ? 4320 : 1200);
        if (year < 1405)
          throw new BadRequestException('سال افتتاحیه معتبر نیست.');
        const effectiveAt = validate.isoDate(monthStart(year, month || 1));
        await lockBalance(tx, employee.id);
        const code = 'HRO-' + employee.id + '-' + year + '-' + month;
        const former = await tx.hrRecord.findUnique({ where: { code } });
        const opening = { year, month, minutes };
        const next = {
          values: [
            employee.name,
            month ? 'سهمیه ماه ' + month : 'مانده انتقالی',
            String(year),
            minutes + ' دقیقه',
          ],
          data: json({ reviewedBy, reason, opening }),
        };
        const row = await tx.hrRecord.upsert({
          where: { code },
          create: {
            ...next,
            branchId,
            employeeId: employee.id,
            code,
            section: 'workPolicy',
            tab: 'opening',
            status: 'فعال',
            effectiveAt,
          },
          update: { ...next, version: { increment: 1 } },
        });
        const current = (await policyBalances(tx, branchId, [employee])).get(
          employee.id,
        )!;
        earnedBank(current.year, year, month || 1);
        const thisYear = persianPeriod(localDay()).year;
        if (year < thisYear) earnedBank(current.year, thisYear, 1);
        await this.audit(
          tx,
          actor,
          { branchId, recordId: row.id, employeeId: employee.id },
          'policy.opening',
          { before: former?.values ?? null, opening, reason },
          row.version,
        );
        return { id: row.id };
      },
    );
  }
  private async policyPreview(
    tx: Tx,
    employee: Employee,
    draft: WorkbenchPolicyDraft,
    mode: 'preview' | 'submit' | 'post' | 'manual',
    exclude?: string,
    held?: HrLeaveAllocation[],
    expectedPunches?: string,
  ): Promise<WorkbenchPolicyPreview & { punchDigest?: string }> {
    const date =
      draft.leave?.from ??
      draft.mission?.from ??
      draft.correction?.date ??
      localDay();
    const settings = policyAt(await readSettings(tx, employee.branchId), date);
    const preview = mode === 'preview';
    if (!preview) await lockBalance(tx, employee.id);
    if (date < employee.startedAt.toISOString().slice(0, 10))
      throw new BadRequestException('تاریخ درخواست پیش از شروع همکاری است.');
    if (draft.correction) {
      const { original, previous } = await readDay(
        tx,
        employee,
        draft.correction.date,
      );
      // A leave decision can recalculate the same attendance row between submission and approval.
      // Compare only the effective punches in that case, while guarding the initial form by version.
      const punchDigest = createHash('sha256')
        .update(JSON.stringify(previous.map((p) => [p.at, p.kind])))
        .digest('hex');
      if (!preview) {
        checkPolicyRequest(draft, settings, mode === 'manual', mode === 'post');
        if (
          expectedPunches
            ? expectedPunches !== punchDigest
            : draft.correction.attendanceVersion !== original.attendanceVersion
        )
          throw new ConflictException(
            'تردد این روز تغییر کرده است. ساعت‌ها را دوباره بررسی کنید.',
          );
        correctedPunches(previous, draft.correction);
      }
      return {
        settings,
        original,
        ...(mode === 'submit' ? { punchDigest } : {}),
      };
    }
    const leave = draft.leave ? officeLeave(draft.leave) : undefined;
    const period = persianPeriod(date);
    const active = !!(leave || draft.mission);
    if (active)
      checkPolicyRequest(
        { ...draft, leave },
        settings,
        mode === 'manual' || preview,
        mode === 'post',
      );
    const directManager = employee.managerId
      ? await tx.hrEmployee.findFirst({
          where: {
            id: employee.managerId,
            branchId: employee.branchId,
            status: 'فعال',
            deletedAt: null,
          },
        })
      : null;
    const directExecutive =
      !!directManager?.userId &&
      managerGrade(directManager.grade) &&
      (
        await this.iam.describeMessagingParticipants([directManager.userId])
      ).some(
        (u) =>
          u.id === directManager.userId &&
          u.username?.toLowerCase() === 'danial',
      );
    const needsPeer =
      !!leave &&
      mode !== 'manual' &&
      !managerGrade(employee.grade) &&
      !directExecutive;
    const colleagues = needsPeer
      ? (
          await tx.hrEmployee.findMany({
            where: {
              branchId: employee.branchId,
              organizationBranchId: employee.organizationBranchId,
              id: { not: employee.id },
              status: 'فعال',
              deletedAt: null,
              userId: { not: null },
              startedAt: { lte: validate.isoDate(date) },
            },
          })
        ).filter(
          (p) =>
            isWorkbenchSubstituteGrade(p.grade) &&
            hrBranchName(p.unit) === hrBranchName(employee.unit),
        )
      : [];
    const balances = await policyBalances(
      tx,
      employee.branchId,
      [employee, ...colleagues],
      exclude,
    );
    const own = balances.get(employee.id)!;
    const intervals = requestPeriods(
      { leave, mission: draft.mission },
      own.year.holidays,
    );
    if (active && own.conflicts(intervals)) conflictMessage();
    const allowed = colleagues.length
      ? await this.iam.leaveSubstituteUsers(employee.branchId, tx)
      : [];
    const choices = colleagues
      .filter(
        (p) =>
          p.userId !== employee.userId &&
          allowed.some((u) => u.id === p.userId) &&
          !balances.get(p.id)!.conflicts(intervals),
      )
      .map((p) => ({ id: p.userId!, displayName: p.name }));
    if (!preview && leave && mode !== 'manual') {
      if (
        leave.substituteUserId
          ? !choices.some((p) => p.id === leave.substituteUserId)
          : choices.length && mode === 'submit'
      )
        throw new ConflictException(
          'جانشین فعال و آزاد را از همکاران همین واحد انتخاب کنید.',
        );
    }
    if (!preview && leave?.leaveType === 'استعلاجی') {
      const policy = await this.monthlyLeavePolicy(
        tx,
        employee.branchId,
        'استعلاجی',
      );
      if (policy)
        assertMonthlyLeaveQuota(
          leave,
          policy,
          own.year.charges.flatMap((c) =>
            c.leave.leaveType === 'استعلاجی' ? [c.leave] : [],
          ),
        );
    }
    if (draft.mission) return { settings };
    if (held?.length && leave) {
      const byMonth = new Map<number, number>();
      for (const [date, minutes] of leaveMinutes(leave, own.year.holidays)) {
        const month = persianPeriod(date).month;
        byMonth.set(month, (byMonth.get(month) ?? 0) + minutes);
      }
      for (const a of held)
        byMonth.set(a.month, (byMonth.get(a.month) ?? 0) - a.minutes);
      if ([...byMonth.values()].some((n) => n !== 0))
        throw new ConflictException(
          'تقویم کاری تغییر کرده است. مرخصی را دوباره ثبت کنید.',
        );
      own.year.charges.push({ pending: false, leave, allocations: held });
      const { bank } = earnedBank(own.year, period.year, period.month);
      return {
        bank,
        allocations: held,
        minutes: held.reduce((n, a) => n + a.minutes, 0),
        settings,
      };
    }
    const result = earnedBank(own.year, period.year, period.month, leave);
    if (
      !preview &&
      result.borrowKey &&
      result.borrowKey !== leave?.confirmedBorrow
    )
      throw new ConflictException(
        'برداشت از سهمیه ماه‌های آینده را با مانده فعلی تأیید کنید.',
      );
    return { settings, choices, ...result };
  }

  async workPolicyPreview(
    tx: Tx,
    branchId: string,
    actor: AuthenticatedActor,
    draft: WorkbenchPolicyDraft,
    submit = false,
  ) {
    const employee = await this.workbenchLeaveEmployee(
      tx,
      branchId,
      actor.userId,
      actor,
    );
    if (employee.branchId !== branchId) throw new ForbiddenException();
    if (submit && draft.leave?.attachmentIds?.length)
      await this.documents.assertLeaveEvidence(
        draft.leave.attachmentIds,
        branchId,
        actor.userId,
      );
    return this.policyPreview(
      tx,
      employee,
      draft,
      submit ? 'submit' : 'preview',
    );
  }

  private async recalculatePolicyDates(
    tx: Tx,
    employee: Employee,
    dates: string[],
    actor: AuthenticatedActor,
  ) {
    const today = localDay();
    const totals = { days: 0, deficit: 0, overtime: 0, absent: 0, review: 0 };
    for (const date of dates) {
      if (date > today) continue;
      await this.processAttendance(
        { branchId: employee.branchId, date },
        randomUUID(),
        actor,
        false,
        [],
        [employee.id],
        false,
        tx,
        true,
      );
      const { row } = await readDay(tx, employee, date);
      if (!row) throw new ConflictException('ثبت کارکرد این تاریخ انجام نشد.');
      const data = row.data as HrWorkflowData & { fullAbsence?: boolean };
      totals.days++;
      if (data.deficitMinutes == null) totals.review++;
      totals.deficit += data.deficitMinutes ?? 0;
      totals.overtime += data.overtimeMinutes ?? 0;
      if (data.fullAbsence) totals.absent++;
    }
    return totals;
  }
  private async postWorkPolicy(
    tx: Tx,
    employee: Employee,
    id: string,
    draft: WorkbenchPolicyDraft,
    description: string,
    actor: AuthenticatedActor,
    manual = false,
    held?: HrLeaveAllocation[],
    expectedPunches?: string,
  ) {
    const { branchId } = employee;
    const { leave, correction, mission } = draft;
    if (employee.userId === actor.userId)
      throw new ForbiddenException('تأیید درخواست خود مجاز نیست.');
    const dates = requestDates(draft);
    const preview = await this.policyPreview(
      tx,
      employee,
      draft,
      manual ? 'manual' : 'post',
      id,
      held,
      expectedPunches,
    );
    const first = dates[0]!;
    const last = dates.at(-1)!;
    const old = correction ? await readDay(tx, employee, first) : undefined;
    const actual =
      old && correction
        ? correctedPunches(old.previous, correction)
        : undefined;
    const daily = leave
      ? leave.mode === 'روزانه'
      : !!mission && (mission.daily || mission.from !== mission.to);
    const from = leave?.startTime ?? mission?.startTime;
    const to = leave?.endTime ?? mission?.endTime;
    const values = correction
      ? [
          employee.name,
          first,
          [old?.original.arrival, old?.original.departure]
            .map((t) => t ?? '—')
            .join(' / '),
          [
            correction.arrival ?? old?.original.arrival,
            correction.departure ?? old?.original.departure,
          ]
            .map((t) => t ?? '—')
            .join(' / '),
          description,
          actor.userId,
        ]
      : [
          employee.name,
          leave ? (leave.leaveType ?? 'استحقاقی') : mission!.destination,
          first,
          last,
          daily ? 'روزانه' : 'ساعتی',
          from ?? '',
          to ?? '',
          'خیر',
        ];
    const record = await tx.hrRecord.create({
      data: {
        branchId,
        employeeId: employee.id,
        section: correction ? 'time' : 'requests',
        tab: correction ? 'corrections' : leave ? 'radanLeave' : 'radanMission',
        code: (manual ? 'HRE-' : 'WB-') + id,
        values,
        status: 'تأییدشده',
        appliedAt: new Date(),
        effectiveAt: validate.isoDate(first),
        searchText: values.slice(0, 4).join(' '),
        data: json({
          officeRequest: true,
          manual,
          reviewedBy: actor.userId,
          reason: description,
          requestId: id,
          ...(correction
            ? {
                previous: old?.previous,
                corrected: actual,
                startsAt: actual?.find((p) => p.kind === 'ورود')?.at,
                endsAt: actual?.findLast((p) => p.kind === 'خروج')?.at,
              }
            : {
                daily,
                startsAt: validate
                  .localClockToUtc(first, from ?? '00:00')
                  .toISOString(),
                endsAt: validate
                  .localClockToUtc(last, to ?? '23:59')
                  .toISOString(),
                workIntervals: mission?.workIntervals,
                ...(leave
                  ? {
                      leaveAttachmentIds: leave.attachmentIds,
                      substituteUserId: leave.substituteUserId,
                      substituteStatus: leave.substituteUserId
                        ? 'APPROVED'
                        : undefined,
                      allocations: preview.allocations,
                      minutes: preview.minutes,
                      half: leave.half,
                    }
                  : {}),
              }),
        }),
      },
    });
    for (const punch of actual ?? []) {
      const clock = validate.localClockParts(new Date(punch.at));
      await tx.hrRecord.create({
        data: {
          branchId,
          employeeId: employee.id,
          parentId: record.id,
          section: 'time',
          tab: 'checkins',
          code: 'HR-COR-' + randomUUID(),
          values: [
            employee.name,
            first,
            clock.time,
            punch.kind,
            'اصلاح مصوب',
            branchId,
          ],
          effectiveAt: validate.isoDate(first),
          data: {
            startsAt: punch.at,
            registrationType: 'manual',
            correctionRevision: (old?.original.attendanceVersion ?? 0) + 1,
          },
          status: 'معتبر',
        },
      });
    }
    for (const a of preview.allocations ?? []) {
      await this.minuteEntry(
        tx,
        employee,
        persianPeriod(first).year,
        a.source,
        'استحقاقی',
        -a.minutes,
        'مصرف',
        record.id,
        actor,
      );
    }
    const totals = await this.recalculatePolicyDates(
      tx,
      employee,
      dates,
      actor,
    );
    const summary = [
      correction
        ? 'ورود و خروج ثبت‌شده ' + values[2] + '، اصلاح‌شده ' + values[3]
        : leave
          ? 'مرخصی ثبت شد (' + preview.minutes + ' دقیقه)'
          : 'مأموریت در کارکرد ثبت شد',
      totals.days
        ? 'کسری ' +
          totals.deficit +
          ' دقیقه، اضافه‌کاری ' +
          totals.overtime +
          ' دقیقه، غیبت ' +
          totals.absent +
          ' روز'
        : 'کارکرد در تاریخ درخواست محاسبه می‌شود',
      totals.review ? 'روزهای باز یا نیازمند بررسی ' + totals.review : '',
    ]
      .filter(Boolean)
      .join(' · ');
    await this.audit(
      tx,
      actor,
      { branchId, employeeId: employee.id, recordId: record.id },
      manual ? 'policy.exception' : 'policy.approve',
      {
        requestId: id,
        reason: description,
        before: old?.previous,
        after: actual,
        allocations: preview.allocations,
        totals,
      },
      1,
      'در انتظار تأیید',
      'تأییدشده',
    );
    return { summary, id: record.id };
  }

  /** Called by the ticket owner only after its current-stage and permission checks. */
  async applyWorkPolicy(
    tx: Tx,
    branchId: string,
    senderId: string,
    id: string,
    draft: WorkbenchPolicyDraft,
    description: string,
    actor: AuthenticatedActor,
    held?: HrLeaveAllocation[],
    expectedPunches?: string,
  ) {
    const employee = await this.workbenchLeaveEmployee(
      tx,
      branchId,
      senderId,
      actor,
    );
    const reviewer = await this.workbenchLeaveEmployee(
      tx,
      branchId,
      actor.userId,
      actor,
    );
    if (employee.branchId !== branchId || reviewer.branchId !== branchId)
      throw new ForbiddenException();
    if (!hrManager(reviewer)) {
      const users = await this.iam.describeMessagingParticipants([
        actor.userId,
      ]);
      if (
        !hrManager(employee) ||
        !managerGrade(reviewer.grade) ||
        users[0]?.username?.toLowerCase() !== 'danial'
      )
        throw new ForbiddenException();
    } else {
      this.require(actor, 'hr.manage');
      this.require(actor, 'hr.approve');
    }
    return this.postWorkPolicy(
      tx,
      employee,
      id,
      draft,
      description,
      actor,
      false,
      held,
      expectedPunches,
    );
  }

  async cancelWorkPolicy(
    tx: Tx,
    branchId: string,
    senderId: string,
    id: string,
    reason: string,
    actor: AuthenticatedActor,
    manual = false,
  ) {
    this.require(actor, 'hr.manage');
    this.require(actor, 'hr.approve');
    this.branch(actor, branchId);
    await assertPolicyManager(tx, branchId, actor.userId);
    const record = await tx.hrRecord.findFirst({
      where: {
        branchId,
        code: (manual ? 'HRE-' : 'WB-') + id,
        status: 'تأییدشده',
        deletedAt: null,
      },
    });
    if (
      !record?.employeeId ||
      !(record.data as { officeRequest?: boolean }).officeRequest
    )
      throw new ConflictException('درخواست برای لغو معتبر نیست.');
    const employee = await this.employee(tx, record.employeeId, actor);
    if (
      employee.userId === actor.userId ||
      (!manual && employee.userId !== senderId)
    )
      throw new ForbiddenException();
    await lockBalance(tx, employee.id);
    const v = record.values as string[];
    if (record.tab === 'corrections')
      throw new ConflictException(
        'برای بازگردانی تردد، اصلاح جدید با ساعت صحیح ثبت کنید.',
      );
    const changed = await tx.hrRecord.updateMany({
      where: { id: record.id, version: record.version, status: 'تأییدشده' },
      data: { status: 'لغوشده', version: { increment: 1 } },
    });
    if (!changed.count) throw new ConflictException('نسخه درخواست تغییر کرد.');
    for (const a of (record.data as { allocations?: HrLeaveAllocation[] })
      .allocations ?? [])
      await this.minuteEntry(
        tx,
        employee,
        persianPeriod(v[2]!).year,
        a.source,
        'استحقاقی',
        a.minutes,
        'بازگشت',
        record.id,
        actor,
      );
    const totals = await this.recalculatePolicyDates(
      tx,
      employee,
      daysBetween(v[2]!, v[3]!, 31),
      actor,
    );
    await this.audit(
      tx,
      actor,
      { branchId, employeeId: employee.id, recordId: record.id },
      'policy.cancel',
      { reason, totals },
      record.version + 1,
      record.status,
      'لغوشده',
    );
    return { id: record.id };
  }

  async validateWorkbenchLeaveSubmission(
    tx: Tx,
    branchId: string,
    senderId: string,
    leave: WorkbenchLeaveInputV1,
    actor: AuthenticatedActor,
  ) {
    const employee = await this.workbenchLeaveEmployee(
      tx,
      branchId,
      senderId,
      actor,
    );
    await this.validateLeaveSubmission(tx, employee, leave, actor);
  }
  private async validateLeaveSubmission(
    tx: Tx,
    employee: Employee,
    leave: WorkbenchLeaveInputV1,
    actor: AuthenticatedActor,
    fromHrRecord = false,
    excludeId?: string,
  ) {
    validate.isoDate(leave.from);
    validate.isoDate(leave.to);
    if (
      !['روزانه', 'ساعتی'].includes(leave.mode) ||
      !['استحقاقی', 'استعلاجی'].includes(leave.leaveType ?? 'استحقاقی') ||
      leave.reason.trim().length < 3 ||
      leave.reason.length > 500
    )
      throw new BadRequestException('نوع و دلیل مرخصی را تکمیل کنید.');
    if (
      leave.mode === 'ساعتی' &&
      (leave.from !== leave.to ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(leave.startTime ?? '') ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(leave.endTime ?? '') ||
        leave.endTime! <= leave.startTime!)
    )
      throw new BadRequestException('ساعت شروع و پایان مرخصی معتبر نیست.');
    if (
      leave.to < leave.from ||
      Date.parse(leave.to) - Date.parse(leave.from) > 30 * 86400000
    )
      throw new BadRequestException('بازه مرخصی معتبر نیست.');
    const policy = await this.monthlyLeavePolicy(
      tx,
      employee.branchId,
      leave.leaveType ?? 'استحقاقی',
    );
    if (!policy)
      throw new ConflictException('برای این نوع مرخصی سیاست فعال تعریف کنید.');
    assertHourlyLeaveDuration(leave, policy);
    // HR can record leave for another employee after the self-service deadline.
    const canRecordRetroactively =
      fromHrRecord &&
      this.has(actor, 'hr.manage') &&
      employee.userId !== actor.userId;

    // Share the posting lock so a pending ticket becoming an approved record counts exactly once.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${employee.id + ':minute-leave'}, 0))::text`;
    if (!canRecordRetroactively) assertLeaveDeadline(leave, new Date());
    const pending = employee.userId
      ? await pendingWorkbenchLeaves(tx, employee.userId)
      : [];
    const records = await tx.hrRecord.findMany({
      where: {
        employeeId: employee.id,
        section: { in: ['requests', 'time'] },
        tab: { in: ['radanLeave', 'leave'] },
        deletedAt: null,
        status: { notIn: ['ردشده', 'لغوشده', 'پیش‌نویس'] },
        ...(excludeId && { id: { not: excludeId } }),
      },
      select: { values: true, data: true },
    });
    const previous = [
      ...pending,
      ...records.map((item) =>
        recordLeave(item.values as string[], item.data as HrWorkflowData),
      ),
    ];
    assertLeaveRequestQuota(leave, previous);
    assertMonthlyLeaveQuota(
      leave,
      policy,
      previous.filter(
        (p) => (p.leaveType ?? 'استحقاقی') === (leave.leaveType ?? 'استحقاقی'),
      ),
    );
    if (leave.substituteUserId) {
      if (
        leave.substituteUserId === employee.userId ||
        !(
          await this.departmentSubstitutes(
            employee.branchId,
            employee.userId!,
            tx,
          )
        ).some((u) => u.id === leave.substituteUserId)
      )
        throw new BadRequestException(
          'جانشین باید کاربر فعال دیگری در شعبه باشد.',
        );
    }
    if (leave.attachmentIds?.length) {
      if (leave.leaveType !== 'استعلاجی')
        throw new BadRequestException('مدارک فقط برای مرخصی استعلاجی است.');
      await this.documents.assertLeaveEvidence(
        leave.attachmentIds,
        employee.branchId,
        actor.userId,
      );
    }
  }

  /** Job titles for the authorized request participants supplied by Customer Affairs. */
  async workbenchParticipantTitles(
    actor: AuthenticatedActor,
    userIds: readonly string[],
  ) {
    if (!userIds.length) return [];
    return this.database.client.hrEmployee.findMany({
      where: {
        userId: { in: [...new Set(userIds)] },
        branchId: { in: actor.branchIds },
        deletedAt: null,
        status: 'فعال',
      },
      select: { userId: true, branchId: true, grade: true, unit: true },
    });
  }

  async leaveSubstituteRequests(
    actor: AuthenticatedActor,
  ): Promise<WorkbenchRequestItemV1[]> {
    const rows = await this.database.client.hrRecord.findMany({
      where: {
        branchId: { in: actor.branchIds },
        section: 'requests',
        tab: 'radanLeave',
        deletedAt: null,
        data: { path: ['substituteUserId'], equals: actor.userId },
      },
      include: { employee: true },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });
    return rows
      .filter((r) => !r.code.startsWith('WB-') && r.status !== 'پیش‌نویس')
      .map((r) => {
        const d = r.data as HrWorkflowData,
          v = r.values as string[];
        return {
          id: r.id,
          source: 'hr',
          version: r.version,
          trackingNumber: r.code,
          subject: 'درخواست جانشینی مرخصی',
          createdAt: r.createdAt.toISOString(),
          description: `${r.employee?.name ?? ''} · ${v[2]} — ${v[3]} · ${v[4]} ${v[5] ?? ''} ${v[6] ?? ''}`,
          destinationUnit: 'منابع انسانی',
          status: r.status,
          priority: 'NORMAL',
          nextActionAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
          direction: 'incoming',
          senderName: r.employee?.name ?? '',
          ...(r.employee && {
            senderJobTitle: [r.employee.grade, r.employee.unit]
              .filter(Boolean)
              .join(' '),
          }),
          recipientName: null,
          substituteReview: true,
          substituteStatus: d.substituteStatus,
        };
      });
  }
  async reviewNativeLeaveSubstitute(
    id: string,
    body: unknown,
    actor: AuthenticatedActor,
  ) {
    const input = validate.object(body, ['version', 'status']);
    if (
      !['APPROVED', 'REJECTED'].includes(String(input.status)) ||
      !Number.isInteger(input.version)
    )
      throw new BadRequestException();
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM hr_records WHERE id=${id}::uuid FOR UPDATE`;
      const row = await tx.hrRecord.findFirst({
        where: {
          id,
          branchId: { in: actor.branchIds },
          section: 'requests',
          tab: 'radanLeave',
          deletedAt: null,
        },
      });
      const data = (row?.data ?? {}) as HrWorkflowData;
      if (
        !row ||
        data.substituteUserId !== actor.userId ||
        row.code.startsWith('WB-')
      )
        throw new NotFoundException();
      if (data.substituteStatus === input.status)
        return { status: input.status };
      if (
        row.version !== input.version ||
        data.substituteStatus !== 'PENDING' ||
        !/انتظار|بررسی/.test(row.status)
      )
        throw new ConflictException(
          'درخواست تغییر کرده است؛ فهرست را تازه کنید.',
        );
      await tx.hrRecord.update({
        where: { id },
        data: {
          data: json({ ...data, substituteStatus: input.status }),
          version: { increment: 1 },
        },
      });
      await this.audit(
        tx,
        actor,
        { branchId: row.branchId, employeeId: row.employeeId, recordId: id },
        'leave.substitute',
        { status: input.status },
        row.version + 1,
      );
      return { status: input.status };
    });
  }

  /** Public transactional port; Customer Affairs owns the request, HR owns leave effects. */
  async approveWorkbenchLeave(
    tx: Tx,
    requestId: string,
    branchId: string,
    senderId: string,
    leave: WorkbenchLeaveInputV1,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'hr.manage');
    this.branch(actor, branchId);
    const employee = await this.workbenchLeaveEmployee(
      tx,
      branchId,
      senderId,
      actor,
    );
    branchId = employee.branchId;
    await tx.$queryRaw`SELECT id FROM hr_employees WHERE id=${employee.id}::uuid FOR UPDATE`;
    const schema = getHrResource('requests', 'radanLeave')!;
    await this.approve(tx, schema, actor, employee);
    const data: HrWorkflowData = {
      leaveAttachmentIds: leave.attachmentIds,
      substituteUserId: leave.substituteUserId,
      substituteStatus: leave.substituteUserId ? 'APPROVED' : undefined,
      reason: `${leave.reason}${leave.substitute ? ` / جانشین احتمالی: ${leave.substitute}` : ''}`,
    };
    const values = await this.values(
      tx,
      schema,
      [
        employee.name,
        leave.leaveType ?? 'استحقاقی',
        leave.from,
        leave.to,
        leave.mode,
        leave.startTime ?? '',
        leave.endTime ?? '',
        'خیر',
      ],
      employee,
      branchId,
      data,
    );
    await this.attachRadanRoute(tx, schema, branchId, employee, values, data);
    if (data.approvalRoute?.length)
      throw new ConflictException(
        'برای این کارمند روند چندمرحله‌ای مرخصی تعریف شده است؛ درخواست را از روند مصوب ثبت کنید.',
      );
    const row = await tx.hrRecord.create({
      data: {
        branchId,
        employeeId: employee.id,
        section: 'requests',
        tab: 'radanLeave',
        code: `WB-${requestId}`,
        values,
        searchText: values.join(' '),
        data: json(data),
        status: 'تأییدشده',
      },
    });
    await this.effects(tx, row, schema, actor, employee);
    await this.audit(
      tx,
      actor,
      { branchId, employeeId: employee.id, recordId: row.id },
      'record.approve',
      {
        sourceRequestId: requestId,
        reason: leave.reason,
        substitute: leave.substitute,
      },
      1,
      'در انتظار تأیید',
      'تأییدشده',
    );
    return row.id;
  }

  async reconcileWorkbenchLeave(
    branchId: string,
    leave: WorkbenchLeaveInputV1,
    actor: AuthenticatedActor,
    senderId?: string,
  ) {
    const employee = senderId
      ? await this.workbenchLeaveEmployee(
          this.database.client,
          branchId,
          senderId,
          actor,
        )
      : undefined;
    if (employee) branchId = employee.branchId;
    const today = validate.localClockParts(new Date()).date;
    for (
      let at = Date.parse(leave.from);
      at <= Date.parse(leave.to);
      at += 86400000
    ) {
      const date = new Date(at).toISOString().slice(0, 10);
      if (date > today) continue;
      await this.processAttendance(
        { branchId, date },
        randomUUID(),
        actor,
        true,
        employee ? [employee.id] : [],
        employee ? [employee.id] : undefined,
      );
    }
  }

  async createRecord(body: unknown, key: unknown, actor: AuthenticatedActor) {
    this.readable(actor);
    const input = validate.object(body, recordKeys);
    const schema = validate.resource(input.section, input.tab);
    const data = validate.workflowData(input.data);
    this.chartCoordinates(schema, data);
    if (
      data.missionExpense &&
      !['expenses.mission', 'expenses.claims'].includes(schema.key)
    )
      throw new BadRequestException('هزینه فقط برای مأموریت مجاز است.');
    const networkPassword = this.devicePassword(
      input.privateData,
      schema,
      actor,
    );
    if (privateHrResource(schema.key)) this.require(actor, 'hr.sensitive');
    const commandInput = privateHrResource(schema.key)
      ? privateCommandFingerprint(input, actor.userId)
      : networkPassword !== undefined
        ? {
            ...input,
            privateData: privateCommandFingerprint(
              input.privateData,
              actor.userId,
            ),
          }
        : input;

    const result = await this.command(
      actor,
      key,
      { operation: 'record.create', input: commandInput },
      async (tx) => {
        const employee = input.employeeId
          ? await this.employee(tx, validate.uuid(input.employeeId), actor)
          : null;
        await this.writeResource(schema, actor, employee);
        if (schema.employeeRequired && !employee)
          throw new BadRequestException('انتخاب شناسه کارمند الزامی است.');
        const branchId = this.branch(
          actor,
          input.branchId ?? employee?.branchId,
        );
        const documentId = data.documentId
          ? await this.documentReference(data.documentId, actor, branchId)
          : null;
        if (employee && employee.branchId !== branchId)
          throw new BadRequestException(
            'کارمند متعلق به شعبه انتخاب‌شده نیست.',
          );
        if (data.allBranches) {
          if (!isHrSharedResource(schema.section, schema.tab) || employee)
            throw new BadRequestException('دامنه شعبه معتبر نیست.');
          delete data.organizationBranchId;
        }
        if (data.organizationBranchId)
          await this.organizationBranch(
            tx,
            data.organizationBranchId,
            schema.key === 'lifecycle.transfer' && data.targetBranchId
              ? this.branch(actor, data.targetBranchId)
              : branchId,
            actor,
          );
        const parent = input.parentId
          ? await this.record(tx, validate.uuid(input.parentId), actor)
          : null;
        if (schema.parentResources.length && !schema.parentOptional && !parent)
          throw new BadRequestException('انتخاب پرونده والد الزامی است.');
        if (
          parent &&
          (parent.branchId !== branchId ||
            (schema.parentResources.length &&
              !schema.parentResources.includes(
                `${parent.section}.${parent.tab}`,
              )) ||
            (parent.employeeId &&
              parent.employeeId !== employee?.id &&
              schema.key !== 'organization.chartEmployees'))
        )
          throw new BadRequestException(
            'ارتباط پرونده والد با این رکورد معتبر نیست.',
          );
        await this.chartEmployee(
          tx,
          schema,
          employee,
          branchId,
          parent?.id ?? null,
          data,
          actor,
        );
        if (schema.key === 'organization.units')
          await this.unitCompany(tx, branchId, parent?.id ?? null, data, actor);
        if (missionExpenseResources.has(schema.key))
          this.expenseMission(parent, employee, data);
        const values = await this.values(
          tx,
          schema,
          input.values,
          employee,
          branchId,
          data,
          parent?.id,
        );
        if (missionExpenseResources.has(schema.key)) {
          const referenceIndex = schema.columns.indexOf('مأموریت مرجع');
          if (referenceIndex >= 0) values[referenceIndex] = parent?.code ?? '';
        }
        if (schema.key === 'recruitment.applicants' && parent) {
          if (parent.section !== 'recruitment' || parent.tab !== 'staffing')
            throw new BadRequestException(
              'متقاضی جدید باید به برنامه جذب ثبت‌شده متصل شود.',
            );
          const openingCompany = (parent.data as HrWorkflowData)
            .organizationBranchId;
          if (
            openingCompany &&
            data.organizationBranchId &&
            openingCompany !== data.organizationBranchId
          )
            throw new BadRequestException(
              'برنامه جذب باید متعلق به شرکت انتخاب‌شده باشد.',
            );
          const plan = parent.values as string[];
          values[1] = `برنامه ${plan[0] ?? ''} - ${plan[2] ?? ''}`.trim();
        }
        await this.validateRadanRelations(
          tx,
          schema,
          branchId,
          employee,
          parent?.id ?? null,
          values,
          actor,
        );
        if (schema.approval && employee)
          await this.attachRadanRoute(
            tx,
            schema,
            branchId,
            employee,
            values,
            data,
          );
        if (schema.key === 'time.penaltySettings')
          this.validatePenaltySettings(values);
        if (schema.key === 'time.leavePolicies')
          parseMonthlyLeavePolicy(values);
        if (
          ['time.leave', 'requests.leave'].includes(schema.key) &&
          (await this.monthlyLeavePolicy(tx, branchId, values[1]!))
        )
          throw new BadRequestException(
            'برای این سیاست، از فرم جدید مرخصی استفاده کنید.',
          );
        if (schema.key === 'requests.radanLeave' && employee) {
          await this.validateLeaveSubmission(
            tx,
            employee,
            recordLeave(values, data),
            actor,
            true,
          );
          if (data.substituteUserId) data.substituteStatus = 'PENDING';
        }

        if (data.missionExpense?.receipt) {
          if (!this.missionPetty)
            throw new ConflictException('سرویس مدارک در دسترس نیست.');
          await this.missionPetty.validateReceipt(
            data.missionExpense.receipt,
            branchId,
            actor,
          );
        }
        const state = validate.status(
          input.status,
          schema.approval,
          ['time.penaltySettings', 'time.calculationSettings'].includes(
            schema.key,
          )
            ? 'فعال'
            : 'پیش‌نویس',
        );
        if (data.approvalRoute?.length && validate.APPROVED.has(state))
          throw new BadRequestException(
            'درخواست دارای روند باید ابتدا برای تأیید ثبت شود.',
          );
        const privateValues = privateHrResource(schema.key);
        const persistedValues = privateValues
          ? values.map(() => '••••')
          : values;
        const newId = randomUUID();
        let persistedData = privateValues
          ? {
              ...data,
              ...protectHrValues(
                values,
                `${branchId}:${employee?.id ?? parent?.id}:${schema.key}`,
              ),
            }
          : data;

        if (schema.approval && validate.APPROVED.has(state))
          await this.approve(tx, schema, actor, employee);
        if (schema.key === 'finance.batch' && validate.APPROVED.has(state))
          throw new ConflictException(
            'قرارداد عمومی دریافت ورودی پرداخت Finance هنوز منتشر نشده است.',
          );
        if (networkPassword !== undefined)
          persistedData = {
            ...persistedData,
            ...protectHrValues(
              [networkPassword],
              `${branchId}:${newId}:time.biometric`,
            ),
          };
        const row = await tx.hrRecord.create({
          data: {
            id: newId,
            branchId,
            employeeId: employee?.id ?? null,
            parentId: parent?.id ?? null,
            documentId,
            section: schema.section,
            tab: schema.tab,
            code: `HR-${randomUUID().slice(0, 16).toUpperCase()}`,
            values: persistedValues,
            searchText: privateValues ? '' : values.join(' '),
            expiresAt: this.expiry(schema, values),
            data: json(persistedData),
            status: state,
            effectiveAt: this.effective(schema, values, input.effectiveAt),
          },
        });
        await this.syncSharedReference(tx, row, actor);
        if (data.approvalRoute?.length)
          await this.syncRadanReviewers(tx, row, data);
        if (
          schema.key === 'lifecycle.onboarding' &&
          !validate.FINAL.has(state)
        ) {
          const created = await this.insertEmployee(
            tx,
            {
              branchId: row.branchId,
              organizationBranchId: data.organizationBranchId,
              name: values[0],
              unit: values[2],
              kind: values[3],
              position: values[4],
              grade: values[5],
              managerId: data.managerId,
              startedAtValue: values[7],
              status: 'در حال تکمیل',
            },
            actor,
          );
          await tx.hrRecord.update({
            where: { id: row.id },
            data: { employeeId: created.id },
          });
        }
        if (
          ['expenses.mission', 'expenses.claims'].includes(schema.key) &&
          data.missionExpense?.referToPetty
        ) {
          if (!validate.APPROVED.has(state))
            throw new BadRequestException(
              'ارجاع به تنخواه نیازمند مأموریت تأییدشده است.',
            );
          if (!this.missionPetty)
            throw new ConflictException('سرویس تنخواه در دسترس نیست.');
          const expense = data.missionExpense;
          const posted = await this.missionPetty.register(
            tx,
            {
              id: row.id,
              branchId,
              title: expense.title,
              occurredAt: data.startsAt,
              amount: expense.amount,
              costCenter: expense.costCenter,
              fee: expense.fee,
              description: expense.description,
              ...(expense.receipt ? { receipt: expense.receipt } : {}),
            },
            actor,
            data.currency,
          );
          await tx.hrRecord.update({
            where: { id: row.id },
            data: {
              data: json({
                ...data,
                pettyRegistrationId: posted.id,
                currency: posted.currencyCode,
              }),
            },
          });
        }
        await this.amounts(tx, row, schema, values, data);
        if (schema.approval && validate.APPROVED.has(state))
          await this.effects(tx, row, schema, actor, employee);
        await this.audit(
          tx,
          actor,
          { branchId, employeeId: row.employeeId, recordId: row.id },
          'record.create',
          {
            fields: schema.fields.map((f) => f.label),
            values: privateValues ? undefined : values,
            data: privateValues ? undefined : data,
            employeeId: row.employeeId,
            parentId: row.parentId,
          },
          1,
          undefined,
          state,
        );
        return { id: row.id };
      },
    );
    const saved = await this.record(this.database.client, result.id, actor);
    await this.refreshAttendanceForRecord(saved, actor);
    return this.recordDto(saved, actor);
  }
  async updateRecord(id: string, body: unknown, actor: AuthenticatedActor) {
    const input = validate.object(body, [
      'privateData',
      'version',
      'values',
      'status',
      'effectiveAt',
      'data',
      'parentId',
    ]);
    const expected = validate.version(input.version);
    const providedData =
      input.data === undefined ? undefined : validate.workflowData(input.data);
    const docId = providedData?.documentId
      ? await this.documentReference(
          providedData.documentId,
          actor,
          (await this.record(this.database.client, id, actor)).branchId,
        )
      : undefined;
    const saved = await this.transaction(async (tx) => {
      const row = await this.record(tx, id, actor);

      if (
        row.section === 'expenses' &&
        ['mission', 'claims'].includes(row.tab)
      ) {
        await lockMissionFinanceSource(tx, row.id);
        const linked = await tx.financeOperationalRequest.findFirst({
          where: missionPettyWhere(row.id),
          select: { status: true },
        });
        if (
          linked &&
          (linked.status !== 'CORRECTION_REQUIRED' ||
            providedData?.missionExpense?.referToPetty)
        )
          throw new ConflictException(
            'پرونده برای بررسی یا پرداخت به مالی ارجاع شده است.',
          );
      }
      if (row.sharedSourceId || (row.data as HrWorkflowData).allBranches) {
        const sourceId = row.sharedSourceId ?? row.id;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${sourceId + ':shared-reference'},0))::text`;
        const fresh = await this.record(tx, id, actor);
        if (fresh.version !== row.version)
          throw new ConflictException('نسخه رکورد تغییر کرده است.');
      }
      if (providedData?.missionExpense) {
        if (
          row.section !== 'expenses' ||
          !['mission', 'claims'].includes(row.tab)
        )
          throw new BadRequestException(
            'ارجاع هزینه تنها هنگام ثبت مأموریت مجاز است.',
          );
        if (providedData.missionExpense.receipt) {
          if (!this.missionPetty)
            throw new ConflictException('سرویس مدارک در دسترس نیست.');
          await this.missionPetty.validateReceipt(
            providedData.missionExpense.receipt,
            row.branchId,
            actor,
          );
        }
      }
      if (row.version !== expected)
        throw new ConflictException('رکورد توسط کاربر دیگری تغییر کرده است.');
      if (
        row.section === 'payroll' &&
        row.tab === 'paymentRequests' &&
        ['تأییدشده', 'تاییدشده'].includes(row.status)
      )
        throw new ConflictException(
          'حقوق تأییدشده تغییر نمی‌کند؛ پس از برگشت مالی یک درخواست اصلاح‌شده ارسال کنید.',
        );
      const migrateLeave =
        ['time.leave', 'requests.leave'].includes(
          `${row.section}.${row.tab}`,
        ) &&
        Array.isArray(input.values) &&
        input.values.length === 8 &&
        !row.appliedAt &&
        !validate.FINAL.has(row.status);
      const schema = migrateLeave
        ? validate.resource('requests', 'radanLeave')
        : validate.resource(row.section, row.tab);
      const networkPassword = this.devicePassword(
        input.privateData,
        schema,
        actor,
      );
      let parentId = row.parentId;
      if (input.parentId !== undefined) {
        if (
          ![
            'organization.units',
            'organization.chartEmployees',
            'recruitment.applicants',
          ].includes(schema.key) &&
          !missionExpenseResources.has(schema.key)
        )
          throw new BadRequestException(
            'تغییر والد برای این نوع رکورد مجاز نیست.',
          );
        parentId =
          input.parentId === null
            ? null
            : validate.uuid(input.parentId, 'والد');
        let cursor = parentId;
        const seen = new Set([row.id]);
        while (cursor) {
          if (seen.has(cursor))
            throw new BadRequestException('چرخه ساختار سازمانی مجاز نیست.');
          seen.add(cursor);
          const parent = await this.record(tx, cursor, actor);
          if (
            parent.branchId !== row.branchId ||
            !schema.parentResources.includes(`${parent.section}.${parent.tab}`)
          )
            throw new BadRequestException(
              'رکورد مرتبط باید از نوع مجاز و متعلق به همان شعبه باشد.',
            );
          cursor = [
            'organization.units',
            'organization.chartEmployees',
          ].includes(schema.key)
            ? parent.parentId
            : null;
        }
      }
      if (schema.key === 'time.shift')
        await this.assertShiftPeriod(tx, row.branchId, row.values as string[]);
      if (schema.key === 'time.checkins') {
        if (row.parentId)
          throw new ConflictException('تردد اصلاحی مصوب تغییرپذیر نیست.');
        await this.assertOpenPeriod(
          tx,
          row.branchId,
          (row.values as string[])[1]!,
        );
      }
      const employee = row.employeeId
        ? (row.data as HrWorkflowData).approvalRoute?.length &&
          this.has(actor, 'hr.approve')
          ? await tx.hrEmployee.findFirst({
              where: {
                id: row.employeeId,
                branchId: row.branchId,
                deletedAt: null,
              },
            })
          : await this.employee(tx, row.employeeId, actor)
        : null;
      const unchangedLeavePolicyScope =
        schema.key === 'time.leavePolicies' &&
        providedData?.organizationBranchId ===
          (row.data as HrWorkflowData).organizationBranchId;
      if (providedData?.organizationBranchId && !unchangedLeavePolicyScope)
        await this.organizationBranch(
          tx,
          providedData.organizationBranchId,
          schema.key === 'lifecycle.transfer' &&
            (providedData.targetBranchId ??
              (row.data as HrWorkflowData).targetBranchId)
            ? this.branch(
                actor,
                providedData.targetBranchId ??
                  (row.data as HrWorkflowData).targetBranchId,
              )
            : row.branchId,
          actor,
        );
      let state = validate.status(input.status, schema.approval, row.status);
      if (
        schema.key === 'organization.branches' &&
        state !== 'فعال' &&
        (await this.companyDependants(tx, row.id))
      )
        throw new ConflictException('شعبه سازمانی دارای رکورد وابسته است.');
      if (
        schema.key === 'organization.branches' &&
        state !== 'فعال' &&
        (await tx.hrEmployee.count({
          where: {
            organizationBranchId: row.id,
            deletedAt: null,
            status: 'فعال',
          },
        }))
      )
        throw new ConflictException('شعبه سازمانی دارای کارمند فعال است.');
      if (
        (row.data as HrWorkflowData).approvalStep &&
        input.values !== undefined
      )
        throw new ConflictException(
          'محتوای درخواست پس از شروع تأیید تغییر نمی‌کند.',
        );
      const approvalAction =
        schema.approval &&
        state !== row.status &&
        ['تأییدشده', 'تاییدشده', 'فعال', 'آماده شروع', 'ردشده'].includes(state);
      if (
        approvalAction &&
        (row.data as HrWorkflowData).approvalRoute?.length
      ) {
        this.require(actor, 'hr.approve');
        if (schema.sensitive) this.require(actor, 'hr.sensitive');
        if (employee?.userId === actor.userId)
          throw new ForbiddenException('تأیید درخواست خود مجاز نیست.');
      } else if (approvalAction)
        await this.approve(tx, schema, actor, employee);
      else await this.writeResource(schema, actor, employee);
      if ((row.data as { officeRequest?: boolean }).officeRequest)
        throw new ConflictException(
          'تغییر این مورد از بخش مدیریت درخواست‌های کارکرد انجام می‌شود.',
        );
      const cancel = state === 'لغوشده' && validate.APPROVED.has(row.status);
      if (
        schema.approval &&
        validate.FINAL.has(row.status) &&
        !cancel &&
        (!['expenses.mission', 'expenses.claims'].includes(schema.key) ||
          (input.parentId !== undefined && input.parentId !== row.parentId))
      )
        throw new ConflictException(
          'رکورد نهایی تغییرپذیر نیست؛ اصلاحیه مرتبط ثبت کنید.',
        );
      if (
        cancel &&
        (!isOptionalOperationReason(providedData?.reason) ||
          input.values !== undefined ||
          input.parentId !== undefined ||
          input.effectiveAt !== undefined)
      )
        throw new BadRequestException(
          'لغو فقط با دلیل و بدون تغییر داده مصوب مجاز است.',
        );
      if (cancel && row.appliedAt && jobResources.has(schema.key))
        throw new ConflictException(
          'تغییر شغلی اعمال‌شده فقط با حکم اصلاحی جدید قابل جبران است.',
        );
      if (
        approvalAction &&
        (input.values !== undefined ||
          input.effectiveAt !== undefined ||
          input.parentId !== undefined)
      )
        throw new BadRequestException(
          'تأیید و تغییر محتوا باید در درخواست‌های جدا ثبت شوند.',
        );
      if (
        (approvalAction || cancel) &&
        providedData &&
        Object.keys(providedData).some((k) => k !== 'reason')
      )
        throw new BadRequestException(
          'عملیات تأیید یا لغو فقط دلیل را می‌پذیرد.',
        );
      if (schema.key === 'finance.batch' && validate.APPROVED.has(state))
        throw new ConflictException('دریافت Finance هنوز در دسترس نیست.');
      const data = { ...(row.data as HrWorkflowData), ...providedData };
      if (data.allBranches) {
        if (!isHrSharedResource(schema.section, schema.tab) || employee)
          throw new BadRequestException('دامنه شعبه معتبر نیست.');
        delete data.organizationBranchId;
      }
      if (
        (row.sharedSourceId || (row.data as HrWorkflowData).allBranches) &&
        !data.allBranches
      )
        throw new ConflictException('دامنه اطلاعات مشترک تغییرپذیر نیست.');
      if (approvalAction && data.approvalRoute?.length) {
        if (!/انتظار|بررسی/.test(row.status))
          throw new ConflictException(
            'درخواست باید ابتدا برای تأیید ارسال شود.',
          );
        const route = structuredClone(data.approvalRoute);
        const step = data.approvalStep ?? 0;
        const current = route[step];
        if (!current) throw new ConflictException('مرحله تأیید معتبر نیست.');
        const assigned = await tx.hrEmployee.findFirst({
          where: {
            id: current.employeeId,
            branchId: row.branchId,
            status: 'فعال',
            deletedAt: null,
          },
        });
        if (!assigned)
          throw new ForbiddenException('تأییدکننده فعال در شعبه درخواست نیست.');
        const senior =
          current.senior && assigned.managerId
            ? await tx.hrEmployee.findFirst({
                where: {
                  id: assigned.managerId,
                  branchId: row.branchId,
                  status: 'فعال',
                  deletedAt: null,
                },
              })
            : null;
        if (assigned.userId !== actor.userId && senior?.userId !== actor.userId)
          throw new ForbiddenException('درخواست در مرحله تأیید شما نیست.');
        current.decidedBy = actor.userId;
        current.decidedAt = new Date().toISOString();
        data.approvalRoute = route;
        if (validate.APPROVED.has(state)) {
          data.approvalStep = step + 1;
          if (step + 1 < route.length) state = 'در انتظار تأیید';
        }
      }

      const missionParent =
        missionExpenseResources.has(schema.key) &&
        (input.parentId !== undefined ||
          input.values !== undefined ||
          providedData?.organizationBranchId !== undefined)
          ? parentId
            ? await this.record(tx, parentId, actor)
            : null
          : undefined;
      if (missionParent !== undefined)
        this.expenseMission(missionParent, employee, data);
      this.chartCoordinates(schema, data);
      await this.chartEmployee(
        tx,
        schema,
        employee,
        row.branchId,
        parentId,
        data,
        actor,
        row.id,
      );
      if (schema.key === 'organization.units')
        await this.unitCompany(tx, row.branchId, parentId, data, actor, row.id);
      const values =
        input.values === undefined &&
        (cancel ||
          !['time.corrections', 'requests.attendance'].includes(schema.key))
          ? privateHrResource(schema.key)
            ? revealHrValues(
                row.data,
                `${row.branchId}:${row.employeeId ?? row.parentId}:${schema.key}`,
              )
            : (row.values as string[])
          : await this.values(
              tx,
              schema,
              schema.key === 'employee.identity'
                ? this.compatibleIdentityInput(input.values ?? row.values, row)
                : this.compatibleRecordInput(input.values ?? row.values, row),
              employee,
              row.branchId,
              data,
              parentId,
              row.id,
            );
      if (schema.key === 'time.penaltySettings')
        this.validatePenaltySettings(values);
      if (schema.key === 'time.leavePolicies') parseMonthlyLeavePolicy(values);
      if (
        ['time.leave', 'requests.leave'].includes(schema.key) &&
        !cancel &&
        !approvalAction &&
        (await this.monthlyLeavePolicy(tx, row.branchId, values[1]!))
      )
        throw new BadRequestException(
          'برای این سیاست، از فرم جدید مرخصی استفاده کنید.',
        );
      if (
        schema.key === 'requests.radanLeave' &&
        employee &&
        !cancel &&
        !approvalAction &&
        (input.values !== undefined ||
          providedData !== undefined ||
          state !== row.status)
      ) {
        const changed =
          !isDeepStrictEqual(values, row.values) ||
          ['substituteUserId', 'leaveAttachmentIds', 'reason'].some(
            (k) =>
              !isDeepStrictEqual(
                (data as Record<string, unknown>)[k],
                (row.data as Record<string, unknown>)[k],
              ),
          );
        await this.validateLeaveSubmission(
          tx,
          employee,
          recordLeave(values, data),
          actor,
          true,
          row.id,
        );
        if (changed)
          data.substituteStatus = data.substituteUserId ? 'PENDING' : undefined;
      }
      if (
        schema.key === 'time.checkins' &&
        !isDeepStrictEqual(values, row.values)
      )
        (data as Record<string, unknown>).registrationType = 'manual';
      if (missionParent !== undefined) {
        const referenceIndex = schema.columns.indexOf('مأموریت مرجع');
        if (referenceIndex >= 0)
          values[referenceIndex] = missionParent?.code ?? '';
      }
      if (schema.key === 'recruitment.applicants' && parentId) {
        const plan = await this.record(tx, parentId, actor);
        if (plan.tab !== 'staffing' && parentId !== row.parentId)
          throw new BadRequestException(
            'متقاضی باید به برنامه جذب ثبت‌شده متصل شود.',
          );
        const openingCompany = (plan.data as HrWorkflowData)
          .organizationBranchId;
        if (
          openingCompany &&
          data.organizationBranchId &&
          openingCompany !== data.organizationBranchId
        )
          throw new BadRequestException(
            'برنامه جذب باید متعلق به شرکت انتخاب‌شده باشد.',
          );
        const source = plan.values as string[];
        values[1] =
          plan.tab === 'staffing'
            ? `برنامه ${source[0] ?? ''} - ${source[2] ?? ''}`.trim()
            : (source[0] ?? '');
      }
      if (
        schema.key === 'lifecycle.onboarding' &&
        row.employeeId &&
        input.values !== undefined &&
        !validate.APPROVED.has(state)
      ) {
        await tx.hrEmployee.update({
          where: { id: row.employeeId },
          data: {
            name: validate.text(values[0], 'نام'),
            unit: values[2] ?? '',
            kind: validate.text(values[3], 'نوع همکاری', 80),
            position: validate.text(values[4], 'سمت'),
            grade: validate.text(values[5], 'رده', 40),
            managerId: await this.manager(
              tx,
              data.managerId,
              row.branchId,
              actor,
              row.employeeId,
            ),
            startedAt: validate.isoDate(values[7]),
            version: { increment: 1 },
          },
        });
      }
      await this.validateRadanRelations(
        tx,
        schema,
        row.branchId,
        employee,
        parentId,
        values,
        actor,
        row.id,
      );
      if (
        input.values !== undefined &&
        schema.approval &&
        employee &&
        !(data.approvalStep ?? 0)
      ) {
        delete data.approvalRoute;
        delete data.approvalStep;
        await this.attachRadanRoute(
          tx,
          schema,
          row.branchId,
          employee,
          values,
          data,
        );
      }
      const privateValues = privateHrResource(schema.key);
      const persistedValues = privateValues ? values.map(() => '••••') : values;
      let persistedData = privateValues
        ? {
            ...publicHrData(data),
            ...protectHrValues(
              values,
              `${row.branchId}:${row.employeeId ?? parentId}:${schema.key}`,
            ),
          }
        : data;
      if (networkPassword !== undefined)
        persistedData = {
          ...persistedData,
          ...protectHrValues(
            [networkPassword],
            `${row.branchId}:${row.id}:time.biometric`,
          ),
        };
      if (['expenses.mission', 'expenses.claims'].includes(schema.key)) {
        const previous = (row.data as HrWorkflowData).pettyRegistrationId;
        const expense = data.missionExpense;
        if ((previous || expense?.referToPetty) && !this.missionPetty)
          throw new ConflictException('سرویس تنخواه در دسترس نیست.');
        if (previous)
          await this.missionPetty!.reverse(tx, previous, row.branchId, actor);
        delete (persistedData as HrWorkflowData).pettyRegistrationId;
        if (expense?.referToPetty) {
          if (!validate.APPROVED.has(state))
            throw new BadRequestException(
              'ارجاع به تنخواه نیازمند مأموریت تأییدشده است.',
            );
          const posted = await this.missionPetty!.register(
            tx,
            {
              id: randomUUID(),
              branchId: row.branchId,
              title: expense.title,
              occurredAt: data.startsAt,
              amount: expense.amount,
              costCenter: expense.costCenter,
              fee: expense.fee,
              description: expense.description,
              ...(expense.receipt ? { receipt: expense.receipt } : {}),
            },
            actor,
            data.currency,
          );
          (persistedData as HrWorkflowData).pettyRegistrationId = posted.id;
        }
      }
      const changed = await tx.hrRecord.updateMany({
        where: { id, version: expected, deletedAt: null },
        data: {
          ...(migrateLeave ? { section: 'requests', tab: 'radanLeave' } : {}),
          parentId,
          values: persistedValues,
          searchText: privateValues ? '' : values.join(' '),
          expiresAt: this.expiry(schema, values),
          status: state,
          data: json(persistedData),
          ...(docId ? { documentId: docId } : {}),
          ...(input.effectiveAt !== undefined || input.values !== undefined
            ? { effectiveAt: this.effective(schema, values, input.effectiveAt) }
            : {}),
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1)
        throw new ConflictException('نسخه رکورد تغییر کرده است.');
      const updated = await tx.hrRecord.findUniqueOrThrow({ where: { id } });
      await this.syncSharedReference(tx, updated, actor);
      if (
        data.approvalRoute?.length &&
        (input.status !== undefined || input.values !== undefined)
      )
        await this.syncRadanReviewers(tx, updated, data);
      if (
        schema.key === 'lifecycle.onboarding' &&
        row.employeeId &&
        ['ردشده', 'لغوشده'].includes(state)
      ) {
        await tx.hrEmployee.updateMany({
          where: {
            id: row.employeeId,
            status: 'در حال تکمیل',
            deletedAt: null,
          },
          data: {
            status: 'لغوشده',
            deletedAt: new Date(),
            version: { increment: 1 },
          },
        });
      }
      await this.amounts(tx, updated, schema, values, data);
      if (approvalAction && validate.APPROVED.has(state))
        await this.effects(tx, updated, schema, actor, employee);
      if (cancel && schema.key === 'requests.radanLeave' && employee) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${employee.id + ':minute-leave'}, 0))::text`;
        const entries = await tx.hrRecord.findMany({
          where: {
            parentId: row.id,
            section: 'time',
            tab: 'minuteLedger',
            deletedAt: null,
          },
        });
        for (const entry of entries) {
          const v = entry.values as string[];
          if (v[4] === 'مصرف')
            await this.minuteEntry(
              tx,
              employee,
              Number(v[1]),
              Number(v[2]),
              v[3]!,
              -Number(v[5]),
              'برگشت مصرف',
              row.id,
              actor,
            );
        }
      }
      if (cancel) await this.cancelEffects(tx, updated, schema);
      await this.audit(
        tx,
        actor,
        { branchId: row.branchId, employeeId: row.employeeId, recordId: id },
        approvalAction
          ? 'record.approve'
          : cancel
            ? 'record.cancel'
            : 'record.update',
        {
          fields: Object.keys(input),
          reason: providedData?.reason ?? null,
          before: {
            values: privateValues ? undefined : row.values,
            data: privateValues ? undefined : publicHrData(row.data),
            status: row.status,
            parentId: row.parentId,
          },
          after: privateValues
            ? { status: state, parentId }
            : { values, data: publicHrData(data), status: state, parentId },
        },
        expected + 1,
        row.status,
        state,
      );
      return this.recordDto(
        await tx.hrRecord.findUniqueOrThrow({ where: { id } }),
        actor,
      );
    });
    await this.refreshAttendanceForRecord(saved, actor);
    return saved;
  }
  async contractState(
    id: string,
    body: unknown,
    key: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'hr.manage');
    this.require(actor, 'hr.approve');
    this.require(actor, 'hr.sensitive');
    const input = validate.object(body, [
      'version',
      'state',
      'signedDocumentId',
      'documentId',
      'reason',
    ]);
    const version = validate.version(input.version);
    const state = validate.text(input.state, 'مرحله قرارداد', 20);
    if (!['SIGNED', 'ACTIVE', 'ENDED'].includes(state))
      throw new BadRequestException('مرحله قرارداد معتبر نیست.');
    const reason =
      input.reason === undefined
        ? undefined
        : validate.text(input.reason, 'دلیل', 1000, true);
    if (state === 'ENDED' && !isOptionalOperationReason(reason))
      throw new BadRequestException('دلیل پایان قرارداد الزامی است.');
    if (
      input.signedDocumentId &&
      input.documentId &&
      input.signedDocumentId !== input.documentId
    )
      throw new BadRequestException('مرجع نسخه امضاشده یکسان نیست.');
    const reference = input.signedDocumentId ?? input.documentId;
    if (state === 'SIGNED' && !reference)
      throw new BadRequestException('مرجع سند نسخه امضاشده الزامی است.');
    if (state !== 'SIGNED' && reference)
      throw new BadRequestException(
        'مرجع نسخه فقط در ثبت امضا پذیرفته می‌شود.',
      );
    const visible = await this.record(
      this.database.client,
      validate.uuid(id),
      actor,
    );
    const signedDocumentId = reference
      ? await this.documentReference(reference, actor, visible.branchId)
      : undefined;
    const result = await this.command(
      actor,
      key,
      { operation: 'contract.state', id, input },
      async (tx) => {
        const row = await this.record(tx, id, actor);
        if ((row.data as HrWorkflowData).pettyRegistrationId)
          throw new ConflictException(
            'مأموریت ثبت‌شده در تنخواه قابل تغییر یا حذف نیست.',
          );
        if (row.version !== version)
          throw new ConflictException('نسخه قرارداد تغییر کرده است.');
        const schema = validate.resource(row.section, row.tab);
        if (
          schema.key !== 'contracts.active' ||
          !validate.APPROVED.has(row.status)
        )
          throw new ConflictException('قرارداد باید ابتدا تأیید شود.');
        const employee = row.employeeId
          ? await this.employee(tx, row.employeeId, actor)
          : null;
        await this.approve(tx, schema, actor, employee);
        const previous = (row.data as HrWorkflowData).contractState;
        if (
          (state === 'SIGNED' && previous) ||
          (state === 'ACTIVE' && previous !== 'SIGNED') ||
          (state === 'ENDED' && !['SIGNED', 'ACTIVE'].includes(previous ?? ''))
        )
          throw new ConflictException('ترتیب مرحله قرارداد معتبر نیست.');
        if (state === 'ACTIVE') {
          const values = row.values as string[],
            today = new Date().toISOString().slice(0, 10);
          if (values[4]! > today || values[5]! < today)
            throw new ConflictException(
              'قرارداد خارج از بازه تاریخ اعتبار است.',
            );
          await this.effects(tx, row, schema, actor, employee);
        }
        const data: HrWorkflowData = {
          ...(row.data as HrWorkflowData),
          contractState: state as 'SIGNED' | 'ACTIVE' | 'ENDED',
          contractStateChangedAt: new Date().toISOString(),
          ...(signedDocumentId ? { signedDocumentId } : {}),
          ...(reason ? { contractStateReason: reason } : {}),
        };
        const changed = await tx.hrRecord.updateMany({
          where: { id, version, deletedAt: null },
          data: {
            data: json(data),
            ...(signedDocumentId ? { documentId: signedDocumentId } : {}),
            version: { increment: 1 },
          },
        });
        if (changed.count !== 1)
          throw new ConflictException('نسخه قرارداد تغییر کرده است.');
        await this.audit(
          tx,
          actor,
          { branchId: row.branchId, employeeId: row.employeeId, recordId: id },
          'contract.state',
          {
            before: row.data,
            after: data,
            reason: reason ?? null,
            signedCopyOnly: true,
          },
          version + 1,
          previous ?? 'APPROVED',
          state,
        );
        return { id };
      },
    );
    return this.recordDto(
      await this.record(this.database.client, result.id, actor),
      actor,
    );
  }
  async deleteRecord(id: string, expected: unknown, actor: AuthenticatedActor) {
    const v = validate.version(Number(expected));
    let affected: RecordRow | undefined;
    const result = await this.transaction(async (tx) => {
      const row = await this.record(tx, id, actor);
      if ((row.data as { officeRequest?: boolean }).officeRequest)
        throw new ConflictException(
          'تغییر این مورد از بخش مدیریت درخواست‌های کارکرد انجام می‌شود.',
        );

      if (
        row.section === 'expenses' &&
        ['mission', 'claims'].includes(row.tab)
      ) {
        await lockMissionFinanceSource(tx, row.id);
        if (
          await tx.financeOperationalRequest.count({
            where: missionPettyWhere(row.id),
          })
        )
          throw new ConflictException(
            'سابقه پرونده ارجاع‌شده به مالی باید حفظ شود.',
          );
      }
      affected = row;
      if (row.sharedSourceId || (row.data as HrWorkflowData).allBranches) {
        const sourceId = row.sharedSourceId ?? row.id;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${sourceId + ':shared-reference'},0))::text`;
        const current = await this.record(tx, id, actor);
        if (current.version !== v)
          throw new ConflictException('نسخه رکورد تغییر کرده است.');
        await this.writeResource(
          validate.resource(row.section, row.tab),
          actor,
          null,
        );
        const members = await tx.hrRecord.findMany({
          where: {
            OR: [{ id: sourceId }, { sharedSourceId: sourceId }],
            deletedAt: null,
          },
        });
        if (members.some((m) => !actor.branchIds.includes(m.branchId)))
          throw new ForbiddenException(
            'ویرایش اطلاعات مشترک نیازمند دسترسی همه شعبه‌ها است.',
          );
        for (const member of members) {
          if (
            (await tx.hrRecord.count({
              where: { parentId: member.id, deletedAt: null },
            })) ||
            (await tx.hrEmployee.count({
              where: {
                deletedAt: null,
                OR: [
                  { organizationBranchId: member.id },
                  { jobTitleId: member.id },
                ],
              },
            })) ||
            (await this.companyDependants(tx, member.id))
          )
            throw new ConflictException('پرونده دارای رکورد وابسته فعال است.');
        }
        await tx.hrRecord.updateMany({
          where: { id: { in: members.map((m) => m.id) }, deletedAt: null },
          data: { deletedAt: new Date(), version: { increment: 1 } },
        });
        for (const member of members)
          await this.audit(
            tx,
            actor,
            { branchId: member.branchId, recordId: member.id },
            'reference.shared.delete',
            { sourceId },
            member.version + 1,
          );
        return { id, deleted: true };
      }
      if (
        await tx.hrEmployee.count({
          where: { organizationBranchId: row.id, deletedAt: null },
        })
      )
        throw new ConflictException(
          'این شعبه سازمانی به پرونده کارکنان متصل است.',
        );
      const schema = validate.resource(row.section, row.tab);
      if (
        schema.key === 'organization.branches' &&
        (await this.companyDependants(tx, row.id))
      )
        throw new ConflictException('شعبه سازمانی دارای رکورد وابسته است.');
      if (schema.key === 'time.shift')
        await this.assertShiftPeriod(tx, row.branchId, row.values as string[]);
      if (schema.key === 'time.checkins') {
        if (row.parentId)
          throw new ConflictException('تردد اصلاحی مصوب تغییرپذیر نیست.');
        await this.assertOpenPeriod(
          tx,
          row.branchId,
          (row.values as string[])[1]!,
        );
      }
      const employee = row.employeeId
        ? await this.employee(tx, row.employeeId, actor)
        : null;
      await this.writeResource(schema, actor, employee);
      if (
        schema.approval &&
        validate.FINAL.has(row.status) &&
        !['expenses.mission', 'expenses.claims'].includes(schema.key)
      )
        throw new ConflictException(
          'تاریخچه نهایی حذف نمی‌شود؛ از لغو یا اصلاحیه استفاده کنید.',
        );
      if (await tx.hrRecord.count({ where: { parentId: id, deletedAt: null } }))
        throw new ConflictException('پرونده دارای رکورد وابسته فعال است.');
      const pettyId = (row.data as HrWorkflowData).pettyRegistrationId;
      if (pettyId) {
        if (!this.missionPetty)
          throw new ConflictException('سرویس تنخواه در دسترس نیست.');
        await this.missionPetty.reverse(tx, pettyId, row.branchId, actor);
      }
      const changed = await tx.hrRecord.updateMany({
        where: { id, version: v, deletedAt: null },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      if (changed.count !== 1)
        throw new ConflictException('نسخه رکورد تغییر کرده است.');
      if (schema.key === 'lifecycle.onboarding' && row.employeeId) {
        await tx.hrEmployee.updateMany({
          where: {
            id: row.employeeId,
            status: 'در حال تکمیل',
            deletedAt: null,
          },
          data: {
            status: 'لغوشده',
            deletedAt: new Date(),
            version: { increment: 1 },
          },
        });
      }
      await this.audit(
        tx,
        actor,
        { branchId: row.branchId, employeeId: row.employeeId, recordId: id },
        'record.delete',
        {},
        v + 1,
      );
      return { id, deleted: true };
    });
    if (affected) await this.refreshAttendanceForRecord(affected, actor);
    return result;
  }
  private async effects(
    tx: Tx,
    row: RecordRow,
    schema: HrResourceDefinition,
    actor: AuthenticatedActor,
    employee: Employee | null,
    allowPartialAttendance = false,
  ) {
    const values = row.values as string[];
    const data = row.data as HrWorkflowData;
    if (schema.key === 'lifecycle.onboarding') {
      if (row.employeeId) {
        const changed = await tx.hrEmployee.updateMany({
          where: {
            id: row.employeeId,
            status: 'در حال تکمیل',
            deletedAt: null,
          },
          data: { status: 'فعال', version: { increment: 1 } },
        });
        if (!changed.count)
          throw new ConflictException('وضعیت نیروی جدید معتبر نیست.');
        await tx.hrRecord.update({
          where: { id: row.id },
          data: { appliedAt: new Date() },
        });
        return;
      }
      const created = await this.insertEmployee(
        tx,
        {
          branchId: row.branchId,
          name: values[0],
          unit: values[2],
          kind: values[3],
          position: values[4],
          grade: values[5],
          managerId: data.managerId,
          startedAtValue: values[7],
        },
        actor,
      );
      await tx.hrRecord.update({
        where: { id: row.id },
        data: { employeeId: created.id, appliedAt: new Date() },
      });
    }
    if (jobResources.has(schema.key)) {
      if (!employee || !row.effectiveAt)
        throw new BadRequestException(
          'کارمند و تاریخ اثر برای حکم الزامی‌اند.',
        );
      if (row.effectiveAt < employee.startedAt)
        throw new BadRequestException('تاریخ اثر پیش از شروع همکاری است.');
      const overlap = await tx.hrRecord.findFirst({
        where: {
          employeeId: employee.id,
          section: 'lifecycle',
          tab: { in: ['promotion', 'transfer', 'separation'] },
          status: { in: [...validate.APPROVED] },
          effectiveAt: row.effectiveAt,
          deletedAt: null,
          id: { not: row.id },
        },
      });
      if (overlap)
        throw new ConflictException('حکم دیگری برای همین تاریخ اثر وجود دارد.');
      if (
        await tx.hrRecord.count({
          where: {
            employeeId: employee.id,
            section: 'lifecycle',
            tab: { in: ['promotion', 'transfer', 'separation'] },
            deletedAt: null,
            appliedAt: { not: null },
            effectiveAt: { gt: row.effectiveAt },
          },
        })
      )
        throw new ConflictException(
          'حکم با تاریخ پیش از آخرین تغییر اعمال‌شده قابل اجرا نیست؛ حکم اصلاحی با تاریخ جدید ثبت کنید.',
        );
      if (schema.key === 'lifecycle.transfer')
        this.branch(actor, data.targetBranchId ?? values[3]);
      if (row.effectiveAt <= new Date())
        await this.applyJob(tx, row, employee, actor);
    }
    if (schema.key === 'requests.radanLeave' && employee) {
      if (data.substituteUserId && data.substituteStatus !== 'APPROVED')
        throw new ConflictException('جانشین هنوز درخواست را تأیید نکرده است.');
      const from = validate.isoDate(values[2]),
        to = validate.isoDate(values[3]);
      const yearOf = (d: Date) =>
        Number(
          new Intl.DateTimeFormat('en-u-ca-persian', {
            year: 'numeric',
            timeZone: 'UTC',
          })
            .formatToParts(d)
            .find((part) => part.type === 'year')!.value,
        );
      const year = yearOf(from);
      if (year !== yearOf(to) || to.getTime() - from.getTime() > 366 * 86400000)
        throw new BadRequestException('مرخصی هر سال شمسی جدا ثبت شود.');
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${employee.id + ':minute-leave'}, 0))::text`;
      const peers = await tx.hrRecord.findMany({
        where: {
          employeeId: employee.id,
          section: { in: ['requests', 'time'] },
          tab: { in: ['radanLeave', 'leave'] },
          status: { in: [...validate.APPROVED] },
          deletedAt: null,
          id: { not: row.id },
        },
      });
      if (
        peers.some((r) => {
          const d = r.data as HrWorkflowData,
            v = r.values as string[];
          const starts = d.startsAt ?? `${v[2]}T00:00:00.000Z`,
            ends = d.endsAt ?? `${v[3]}T23:59:59.999Z`;
          return starts < data.endsAt! && ends > data.startsAt!;
        })
      )
        throw new ConflictException('مرخصی تأییدشده هم‌پوشان وجود دارد.');
      const policy = await this.monthlyLeavePolicy(
        tx,
        row.branchId,
        values[1]!,
      );
      if (!policy)
        throw new ConflictException(
          'برای این نوع مرخصی سیاست فعال تعریف کنید.',
        );
      let minutes = data.minutes ?? 0;
      if (values[4] === 'روزانه') {
        minutes = 0;
        for (let at = from.getTime(); at <= to.getTime(); at += 86400000) {
          await this.assertOpenPeriod(
            tx,
            row.branchId,
            new Date(at).toISOString().slice(0, 10),
          );
          minutes += policy.dayMinutes;
        }
      } else await this.assertOpenPeriod(tx, row.branchId, values[2]!);
      const leave = recordLeave(values, data);
      assertLeaveRequestQuota(
        leave,
        peers.map((r) =>
          recordLeave(r.values as string[], r.data as HrWorkflowData),
        ),
      );
      assertMonthlyLeaveQuota(
        leave,
        policy,
        peers
          .filter((r) => (r.values as string[])[1] === values[1])
          .map((r) =>
            recordLeave(r.values as string[], r.data as HrWorkflowData),
          ),
      );
      // Grant each configured month once, under the same employee advisory lock.
      for (const period of leaveUsage(leave).keys()) {
        const [grantYear, grantMonth] = period.split('-').map(Number);
        const ledgers = await tx.hrRecord.findMany({
          where: {
            employeeId: employee.id,
            section: 'time',
            tab: 'minuteLedger',
            deletedAt: null,
            status: 'تأییدشده',
          },
        });
        const exists = ledgers.some((r) => {
          const v = r.values as string[];
          return (
            Number(v[1]) === grantYear &&
            Number(v[2]) === grantMonth &&
            v[3] === values[1] &&
            v[4] === 'سهمیه ماهانه'
          );
        });
        if (!exists) {
          await this.minuteEntry(
            tx,
            employee,
            grantYear!,
            grantMonth!,
            values[1]!,
            Math.round(policy.daily * policy.dayMinutes + policy.hourly * 60),
            'سهمیه ماهانه',
            null,
            actor,
          );
        }
      }
      const month = Number(
        new Intl.DateTimeFormat('en-u-ca-persian', {
          month: 'numeric',
          timeZone: 'UTC',
        }).format(from),
      );
      await this.minuteEntry(
        tx,
        employee,
        year,
        month,
        values[1]!,
        -minutes,
        'مصرف',
        row.id,
        actor,
      );
      await tx.hrRecord.update({
        where: { id: row.id },
        data: { appliedAt: new Date(), data: json({ ...data, minutes }) },
      });
    }
    if (['time.leave', 'requests.leave'].includes(schema.key)) {
      if (!employee) throw new BadRequestException('کارمند الزامی است.');
      const from = validate.isoDate(values[2]),
        to = validate.isoDate(values[3]);
      await this.assertOpenPeriod(tx, row.branchId, values[2]!);
      await this.assertOpenPeriod(tx, row.branchId, values[3]!);
      const days = new Prisma.Decimal(validate.digits(values[4] ?? ''));
      const span = (to.getTime() - from.getTime()) / 86400000 + 1;
      if (
        days.lte(0) ||
        days.gt(span) ||
        span > 366 ||
        from.getUTCFullYear() !== to.getUTCFullYear()
      )
        throw new BadRequestException(
          'تعداد روز یا بازه مرخصی معتبر نیست؛ درخواست هر سال جدا باشد.',
        );
      const type = values[1]!;
      const candidates = await tx.hrRecord.findMany({
        where: {
          employeeId: employee.id,
          section: { in: ['time', 'requests'] },
          tab: 'leave',
          status: { in: [...validate.APPROVED] },
          deletedAt: null,
          id: { not: row.id },
        },
        take: 2000,
      });
      if (
        candidates.some((item) => {
          const v = item.values as string[];
          return v[2]! <= values[3]! && v[3]! >= values[2]!;
        })
      )
        throw new ConflictException(
          'مرخصی با درخواست تأییدشده دیگری هم‌پوشان است.',
        );
      const monthlyPolicy = await this.monthlyLeavePolicy(
        tx,
        row.branchId,
        type,
      );
      if (monthlyPolicy) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${employee.id + ':minute-leave'}, 0))::text`;
        const prior = await tx.hrRecord.findMany({
          where: {
            employeeId: employee.id,
            deletedAt: null,
            id: { not: row.id },
            status: { in: [...validate.APPROVED] },
            section: { in: ['time', 'requests'] },
            tab: { in: ['leave', 'radanLeave'] },
          },
        });
        assertMonthlyLeaveQuota(
          recordLeave(values, data),
          monthlyPolicy,
          prior
            .filter((r) => (r.values as string[])[1] === type)
            .map((r) =>
              recordLeave(r.values as string[], r.data as HrWorkflowData),
            ),
        );
      }
      const totals = await tx.hrLeaveEntry.aggregate({
        where: { employeeId: employee.id, type, year: from.getUTCFullYear() },
        _sum: { days: true },
      });
      if ((totals._sum.days ?? new Prisma.Decimal(0)).lt(days))
        throw new ConflictException(
          'مانده مرخصی کافی نیست؛ سهمیه مصوب باید ابتدا ثبت شود.',
        );
      await tx.hrLeaveEntry.create({
        data: {
          employeeId: employee.id,
          recordId: row.id,
          type,
          year: from.getUTCFullYear(),
          days: days.negated(),
          action: 'CONSUME',
        },
      });
      await tx.hrRecord.update({
        where: { id: row.id },
        data: { appliedAt: new Date() },
      });
    }
    if (schema.key === 'contracts.active' && employee) {
      const from = validate.isoDate(values[4]),
        to = validate.isoDate(values[5]);
      if (to < from) throw new BadRequestException('بازه قرارداد معتبر نیست.');
      const existing = await tx.hrRecord.findMany({
        where: {
          employeeId: employee.id,
          section: 'contracts',
          tab: 'active',
          status: { in: [...validate.APPROVED] },
          deletedAt: null,
          id: { not: row.id },
        },
        take: 2000,
      });
      if (
        existing.some((item) => {
          const v = item.values as string[];
          return (
            v[3]?.trim() === values[3]?.trim() &&
            (item.data as HrWorkflowData).contractState !== 'ENDED' &&
            v[4]! <= values[5]! &&
            v[5]! >= values[4]!
          );
        })
      )
        throw new ConflictException('قرارداد فعال هم‌پوشان وجود دارد.');
    }
    if (['time.corrections', 'requests.attendance'].includes(schema.key)) {
      if (!(await this.canManuallyEditAttendance(actor)))
        throw new ForbiddenException(
          'ویرایش دستی تردد برای این حساب مجاز نیست.',
        );
      if (
        !employee ||
        (!allowPartialAttendance && (!data.startsAt || !data.endsAt))
      )
        throw new BadRequestException(
          'اصلاح حضور نیازمند زمان شروع و پایان UTC معتبر است.',
        );
      await this.assertOpenPeriod(tx, row.branchId, values[1]!);
      for (const [at, kind] of [
        [data.startsAt, 'ورود'],
        [data.endsAt, 'خروج'],
      ] as const) {
        if (!at) continue;
        const moment = new Date(at);
        const { date, time } = validate.localClockParts(moment);
        await this.assertOpenPeriod(tx, row.branchId, date);
        await tx.hrRecord.create({
          data: {
            branchId: row.branchId,
            employeeId: employee.id,
            parentId: row.id,
            section: 'time',
            tab: 'checkins',
            code: `HR-COR-${randomUUID().slice(0, 12)}`,
            values: [
              employee.name,
              date,
              time,
              kind,
              'اصلاح مصوب',
              row.branchId,
            ],
            data: { startsAt: at },
            effectiveAt: validate.isoDate(date),
            status: 'معتبر',
          },
        });
      }
      await tx.hrRecord.update({
        where: { id: row.id },
        data: { appliedAt: new Date() },
      });
    }
  }
  private async applyJob(
    tx: Tx,
    row: RecordRow,
    employee: Employee,
    actor: AuthenticatedActor,
  ) {
    if (row.appliedAt) return;
    const values = row.values as string[],
      data = row.data as HrWorkflowData;
    const targetBranch =
      row.tab === 'transfer'
        ? this.branch(actor, data.targetBranchId ?? values[3])
        : employee.branchId;
    const managerId =
      data.managerId === undefined
        ? targetBranch === employee.branchId
          ? employee.managerId
          : null
        : await this.manager(
            tx,
            data.managerId,
            targetBranch,
            actor,
            employee.id,
          );
    const change: Prisma.HrEmployeeUncheckedUpdateInput = {
      version: { increment: 1 },
    };
    if (data.managerId !== undefined) change.managerId = managerId;
    if (row.tab === 'promotion') {
      change.position = validate.text(values[3], 'سمت');
      change.jobTitleId = null;
      change.grade = validate.text(values[4], 'رده', 40);
    }
    if (row.tab === 'transfer') {
      change.branchId = targetBranch;
      change.organizationBranchId = data.organizationBranchId
        ? await this.organizationBranch(
            tx,
            data.organizationBranchId,
            targetBranch,
            actor,
          )
        : targetBranch === employee.branchId
          ? employee.organizationBranchId
          : null;
      change.unit = validate.text(values[4], 'واحد');
      change.managerId = managerId;
    }
    if (row.tab === 'separation') {
      if (
        await tx.hrEmployee.count({
          where: { managerId: employee.id, deletedAt: null, status: 'فعال' },
        })
      )
        throw new ConflictException(
          'ابتدا مدیر کارکنان زیرمجموعه را تعیین کنید.',
        );
      const assets = await tx.hrRecord.count({
        where: {
          employeeId: employee.id,
          section: 'assets',
          tab: 'list',
          deletedAt: null,
          status: {
            notIn: ['تحویل‌شده', 'بازگردانده‌شده', 'غیرفعال', 'لغوشده'],
          },
        },
      });
      if (assets)
        throw new ConflictException(
          'دارایی‌های تحویل‌داده‌نشده مانع پایان همکاری هستند.',
        );
      change.status = 'پایان همکاری';
    }
    const updated = await tx.hrEmployee.update({
      where: { id: employee.id, version: employee.version },
      data: change,
    });
    await tx.hrRecord.update({
      where: { id: row.id },
      data: { appliedAt: new Date() },
    });
    await tx.hrRecord.create({
      data: {
        branchId: updated.branchId,
        employeeId: updated.id,
        jobTitleId: updated.jobTitleId,
        section: 'employee',
        tab: 'assignment',
        code: `HR-ASG-${randomUUID().slice(0, 12)}`,
        values: [
          updated.branchId,
          updated.unit,
          updated.position,
          updated.managerId ?? '',
          row.effectiveAt!.toISOString().slice(0, 10),
        ],
        status: updated.status,
        effectiveAt: row.effectiveAt,
        appliedAt: new Date(),
      },
    });
    await this.audit(
      tx,
      actor,
      { branchId: row.branchId, employeeId: employee.id, recordId: row.id },
      'assignment.apply',
      {
        before: {
          branchId: employee.branchId,
          unit: employee.unit,
          position: employee.position,
          grade: employee.grade,
          managerId: employee.managerId,
          status: employee.status,
        },
        after: {
          branchId: updated.branchId,
          unit: updated.unit,
          position: updated.position,
          grade: updated.grade,
          managerId: updated.managerId,
          status: updated.status,
        },
        iamAccessReviewRequired: row.tab === 'separation',
      },
      updated.version,
    );
  }
  private async applyDue(actor: AuthenticatedActor) {
    const rows = await this.database.client.hrRecord.findMany({
      where: {
        branchId: { in: actor.branchIds },
        section: 'lifecycle',
        tab: { in: ['promotion', 'transfer', 'separation'] },
        status: { in: [...validate.APPROVED] },
        deletedAt: null,
        appliedAt: null,
        effectiveAt: { lte: new Date() },
      },
      orderBy: [{ effectiveAt: 'asc' }, { createdAt: 'asc' }],
      take: 200,
    });
    const warnings: { recordId: string; message: string }[] = [];
    for (const candidate of rows) {
      try {
        await this.transaction(async (tx) => {
          const row = await this.record(tx, candidate.id, actor);
          if (
            row.appliedAt ||
            !validate.APPROVED.has(row.status) ||
            !row.effectiveAt ||
            row.effectiveAt > new Date()
          )
            return;
          const employee = await this.employee(tx, row.employeeId!, actor);
          await this.applyJob(tx, row, employee, actor);
        });
      } catch (error) {
        if (
          error instanceof ConflictException ||
          error instanceof BadRequestException ||
          error instanceof ForbiddenException ||
          error instanceof NotFoundException
        )
          warnings.push({ recordId: candidate.id, message: error.message });
        else throw error;
      }
    }
    return warnings;
  }
  private async cancelEffects(
    tx: Tx,
    row: RecordRow,
    schema: HrResourceDefinition,
  ) {
    if (['time.leave', 'requests.leave'].includes(schema.key)) {
      const values = row.values as string[];
      await this.assertOpenPeriod(tx, row.branchId, values[2]!);
      await this.assertOpenPeriod(tx, row.branchId, values[3]!);
      const entry = await tx.hrLeaveEntry.findUnique({
        where: { recordId_action: { recordId: row.id, action: 'CONSUME' } },
      });
      if (entry)
        await tx.hrLeaveEntry.create({
          data: {
            employeeId: entry.employeeId,
            recordId: row.id,
            type: entry.type,
            year: entry.year,
            days: entry.days.negated(),
            action: 'REVERSE',
          },
        });
    }
    if (
      ['time.corrections', 'requests.attendance'].includes(schema.key) &&
      row.appliedAt
    )
      throw new ConflictException(
        'اصلاح حضور اعمال‌شده با درخواست اصلاحی جدید جبران می‌شود.',
      );
    if (schema.key === 'lifecycle.onboarding' && row.appliedAt)
      throw new ConflictException(
        'ورود اعمال‌شده فقط از مسیر پایان همکاری تغییر می‌کند.',
      );
  }
  async processWorkflows(
    body: unknown,
    key: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'hr.manage');
    this.require(actor, 'hr.approve');
    const input = validate.object(body, ['branchId']);
    const branchId = this.branch(actor, input.branchId);
    return this.command(
      actor,
      key,
      { operation: 'workflows.process', input },
      async (tx) => {
        const rows = await tx.hrRecord.findMany({
          where: {
            branchId,
            section: 'lifecycle',
            tab: { in: ['promotion', 'transfer', 'separation'] },
            status: { in: [...validate.APPROVED] },
            deletedAt: null,
            appliedAt: null,
            effectiveAt: { lte: new Date() },
          },
          orderBy: [{ effectiveAt: 'asc' }, { createdAt: 'asc' }],
          take: 200,
        });
        for (const row of rows) {
          const employee = await this.employee(tx, row.employeeId!, actor);
          await this.applyJob(tx, row, employee, actor);
        }
        return { processed: rows.length };
      },
    );
  }
  private approvedMonthlyLeaves(
    employeeId: string,
    asOf: Date,
    owner?: AuthenticatedActor,
  ) {
    return this.database.client.hrRecord.findMany({
      where: {
        employeeId,
        ...(owner && {
          employee: { userId: owner.userId, deletedAt: null, status: 'فعال' },
          branchId: { in: owner.branchIds },
        }),
        deletedAt: null,
        status: { in: [...validate.APPROVED] },
        OR: [
          { section: 'time', tab: 'leave' },
          { section: 'requests', tab: { in: ['leave', 'radanLeave'] } },
        ],
        AND: [
          {
            values: {
              path: ['2'],
              lte: new Date(asOf.getTime() + 31 * 86400000)
                .toISOString()
                .slice(0, 10),
            },
          },
          {
            values: {
              path: ['3'],
              gte: new Date(asOf.getTime() - 31 * 86400000)
                .toISOString()
                .slice(0, 10),
            },
          },
        ],
      },
      select: { values: true, data: true },
    });
  }

  private async monthlyBank(employee: Employee, today: string) {
    const p = persianPeriod(today);
    const input = (
      await policyBalances(this.database.client, employee.branchId, [employee])
    ).get(employee.id)!;
    const { bank } = earnedBank(input.year, p.year, p.month);
    const current = bank.months[p.month - 1]!;
    return {
      bank,
      usedDays: current.taken / 480,
      remainingDays: (current.remaining + current.reserved) / 480,
      remainingSlots: bank.hourly!.remaining,
      slotMinutes: 240,
    };
  }
  // This projection intentionally omits leave reasons and payroll.
  async ownMonthlyLeave(
    actor: AuthenticatedActor,
    employeeId: string,
    today: string,
  ) {
    if (today >= HR_POLICY_FROM) {
      const employee = await this.database.client.hrEmployee.findFirst({
        where: {
          id: employeeId,
          userId: actor.userId,
          status: 'فعال',
          deletedAt: null,
          branchId: { in: actor.branchIds },
        },
      });
      if (!employee) throw new ForbiddenException();
      return this.monthlyBank(employee, today);
    }
    const rows = await this.approvedMonthlyLeaves(
      employeeId,
      validate.isoDate(today),
      actor,
    );
    return monthlyLeaveSummary(
      rows.map((r) =>
        recordLeave(r.values as string[], r.data as HrWorkflowData),
      ),
      today,
    );
  }
  async leaveBalances(
    input: Record<string, unknown>,
    actor: AuthenticatedActor,
  ) {
    validate.object(input, ['employeeId', 'asOf']);
    const employee = await this.employee(
      this.database.client,
      validate.uuid(input.employeeId),
      actor,
    );
    const asOf = input.asOf ? validate.isoDate(input.asOf) : new Date();
    const year = asOf.getUTCFullYear();
    const rows = await this.database.client.hrLeaveEntry.findMany({
      where: {
        employeeId: employee.id,
        year,
        createdAt: { lte: new Date(asOf.getTime() + 86400000) },
      },
    });
    const totals = new Map<
      string,
      { granted: Prisma.Decimal; used: Prisma.Decimal }
    >();
    for (const row of rows) {
      const t = totals.get(row.type) ?? {
        granted: new Prisma.Decimal(0),
        used: new Prisma.Decimal(0),
      };
      if (row.action === 'GRANT') t.granted = t.granted.plus(row.days);
      else t.used = t.used.minus(row.days);
      totals.set(row.type, t);
    }
    const today = validate.localClockParts(asOf).date;
    if (today >= HR_POLICY_FROM) {
      const monthlySummary = await this.monthlyBank(employee, today);
      const bank = monthlySummary.bank;
      return {
        employeeId: employee.id,
        year: bank.year,
        monthlySummary,
        monthlyDailyRemaining: monthlySummary.remainingDays,
        monthlyHourlyRemaining: monthlySummary.remainingSlots,
        items: [
          {
            type: 'استحقاقی',
            granted: ((bank.annual + bank.carried) / 480).toFixed(2),
            used: (bank.used / 480).toFixed(2),
            balance: (bank.available / 480).toFixed(2),
          },
          ...[...totals.entries()]
            .filter(([type]) => type !== 'استحقاقی')
            .map(([type, t]) => ({
              type,
              granted: t.granted.toFixed(2),
              used: t.used.toFixed(2),
              balance: t.granted.minus(t.used).toFixed(2),
            })),
        ],
      };
    }
    const month = leaveMonth(today);
    const [policy, approved] = await Promise.all([
      this.monthlyLeavePolicy(
        this.database.client,
        employee.branchId,
        'استحقاقی',
      ),
      this.approvedMonthlyLeaves(employee.id, asOf),
    ]);
    const leaves = approved.map((row) =>
      recordLeave(row.values as string[], row.data as HrWorkflowData),
    );
    const monthlySummary = monthlyLeaveSummary(
      leaves,
      today,
      policy?.hourlyLimitMinutes ?? 240,
    );
    return {
      employeeId: employee.id,
      year,
      monthlySummary,
      monthlyDailyRemaining: policy
        ? Math.min(
            monthlySummary.remainingDays,
            Math.max(
              0,
              policy.daily -
                leaves
                  .filter(
                    (l) => l.mode === 'روزانه' && l.leaveType === 'استحقاقی',
                  )
                  .reduce((n, l) => n + (leaveUsage(l).get(month) ?? 0), 0),
            ),
          )
        : null,
      monthlyHourlyRemaining: monthlySummary.remainingSlots,
      items: [...totals.entries()].map(([type, value]) => ({
        type,
        granted: value.granted.toFixed(2),
        used: value.used.toFixed(2),
        balance: value.granted.minus(value.used).toFixed(2),
      })),
    };
  }
  async grantLeave(body: unknown, key: unknown, actor: AuthenticatedActor) {
    this.require(actor, 'hr.manage');
    this.require(actor, 'hr.approve');
    const input = validate.object(body, [
      'employeeId',
      'type',
      'days',
      'year',
      'reason',
    ]);
    const type = validate.text(input.type, 'نوع مرخصی', 80),
      reason = validate.text(input.reason, 'دلیل', 1000, true);
    const days = validate.text(input.days, 'روز', 8);
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(days) || Number(days) <= 0)
      throw new BadRequestException('روز سهمیه معتبر نیست.');
    const year = Number(input.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2200)
      throw new BadRequestException('سال میلادی سهمیه معتبر نیست.');
    return this.command(
      actor,
      key,
      { operation: 'leave.grant', input },
      async (tx) => {
        const employee = await this.employee(
          tx,
          validate.uuid(input.employeeId),
          actor,
        );
        const record = await tx.hrRecord.create({
          data: {
            branchId: employee.branchId,
            employeeId: employee.id,
            section: 'time',
            tab: 'leaveGrants',
            code: `HR-LVG-${randomUUID().slice(0, 12)}`,
            values: [employee.name, type, days, String(year), reason],
            status: 'تأییدشده',
            appliedAt: new Date(),
          },
        });
        await tx.hrLeaveEntry.create({
          data: {
            employeeId: employee.id,
            recordId: record.id,
            type,
            days: new Prisma.Decimal(days),
            year,
            action: 'GRANT',
          },
        });
        await this.audit(
          tx,
          actor,
          {
            branchId: employee.branchId,
            employeeId: employee.id,
            recordId: record.id,
          },
          'leave.grant',
          { days, type, year, reason },
          1,
        );
        return { id: record.id, granted: days };
      },
    );
  }
  private async assertShiftPeriod(tx: Tx, branchId: string, values: string[]) {
    if (!values[7] || !values[8]) return;
    const closed = await tx.hrRecord.findMany({
      where: {
        branchId,
        section: 'time',
        tab: 'periods',
        status: 'بسته‌شده',
        deletedAt: null,
      },
    });
    if (
      closed.some((r) => {
        const v = r.values as string[];
        return v[1]! <= values[8]! && v[2]! >= values[7]!;
      })
    )
      throw new ConflictException(
        'بازه شیفت با دوره کارکرد بسته‌شده هم‌پوشانی دارد.',
      );
  }

  async assignWeeklyShift(
    body: unknown,
    key: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'hr.manage');
    const input = validate.object(body, [
      'branchId',
      'employeeIds',
      'title',
      'weekday',
      'start',
      'end',
      'from',
      'to',
    ]);
    const branchId = this.branch(actor, input.branchId);
    if (
      !Array.isArray(input.employeeIds) ||
      !input.employeeIds.length ||
      input.employeeIds.length > 100
    )
      throw new BadRequestException('بین ۱ تا ۱۰۰ کارمند انتخاب کنید.');
    const employeeIds = [
      ...new Set(input.employeeIds.map((id) => validate.uuid(id))),
    ].sort();
    const base = [
      validate.text(input.title, 'عنوان شیفت', 160),
      input.start,
      input.end,
      '0',
      '0',
      '',
      '',
      input.from,
      input.to,
      input.weekday,
    ];
    if (!input.weekday) throw new BadRequestException('روز هفته الزامی است.');
    const result = await this.command(
      actor,
      key,
      { operation: 'shift.assign-weekly', input },
      async (tx) => {
        const ids: string[] = [];
        for (const id of employeeIds) {
          const employee = await this.employee(tx, id, actor);
          if (employee.branchId !== branchId || employee.status !== 'فعال')
            throw new BadRequestException('کارمند فعال همان شعبه انتخاب کنید.');
          const data: HrWorkflowData = {};
          const values = await this.values(
            tx,
            getHrResource('time', 'shift')!,
            base,
            employee,
            branchId,
            data,
          );
          const row = await tx.hrRecord.create({
            data: {
              branchId,
              employeeId: id,
              section: 'time',
              tab: 'shift',
              code: `HR-SHF-${randomUUID().slice(0, 16)}`,
              values,
              searchText: values.join(' '),
              status: 'فعال',
              effectiveAt: validate.isoDate(values[7]),
              data: json(data),
            },
          });
          ids.push(row.id);
          await this.audit(
            tx,
            actor,
            { branchId, employeeId: id, recordId: row.id },
            'shift.assign-weekly',
            { values },
            1,
          );
        }
        return { ids };
      },
    );
    await this.refreshAttendance(branchId, actor);
    return Promise.all(
      result.ids.map(async (id) =>
        this.recordDto(
          await this.record(this.database.client, id, actor),
          actor,
        ),
      ),
    );
  }

  private async refreshAttendanceForRecord(
    row: { section: string; tab: string; branchId: string },
    actor: AuthenticatedActor,
  ) {
    if (
      (row.section === 'time' &&
        [
          'shift',
          'workingHours',
          'leave',
          'calculationSettings',
          'checkins',
          'corrections',
          'mission',
        ].includes(row.tab)) ||
      (row.section === 'expenses' && row.tab === 'mission') ||
      (row.section === 'requests' &&
        ['leave', 'radanLeave', 'radanMission', 'attendance'].includes(row.tab))
    )
      await this.refreshAttendance(row.branchId, actor);
  }
  private async refreshAttendance(branchId: string, actor: AuthenticatedActor) {
    if (!this.has(actor, 'hr.manage')) return;
    const today = validate.localClockParts(new Date()).date;
    const from = attendanceFrom(
      new Date(Date.parse(today) - 366 * 86400000).toISOString().slice(0, 10),
    );
    const rows = await this.database.client.hrRecord.findMany({
      where: {
        branchId,
        section: 'time',
        tab: { in: ['attendance', 'checkins'] },
        deletedAt: null,
        AND: [
          { values: { path: ['1'], gte: from } },
          { values: { path: ['1'], lte: today } },
        ],
      },
      select: { values: true },
      take: 10001,
    });
    if (rows.length > 10000)
      throw new ConflictException('حجم داده کارکرد بیش از حد مجاز است.');
    for (const date of [
      ...new Set(rows.map((r) => (r.values as string[])[1]!)),
    ].sort())
      await this.processAttendance(
        { branchId, date },
        randomUUID(),
        actor,
        true,
      );
  }
  private async assertOpenPeriod(tx: Tx, branchId: string, date: string) {
    validate.isoDate(date);
    const closed = await tx.hrRecord.findMany({
      where: {
        branchId,
        section: 'time',
        tab: 'periods',
        status: 'بسته‌شده',
        deletedAt: null,
      },
      take: 1000,
    });
    if (
      closed.some((row) => {
        const values = row.values as string[];
        return values[1]! <= date && values[2]! >= date;
      })
    )
      throw new ConflictException(
        'دوره حضور بسته شده است؛ ابتدا گردش بازگشایی مجاز لازم است.',
      );
  }
  private attendanceView(
    source: RecordRow[],
    employeeId: string,
    date: string,
  ) {
    let shift = source.find((row) => {
      const values = row.values as string[];
      return (
        row.tab === 'shift' &&
        row.employeeId === employeeId &&
        hrShiftMatchesDate(values, date) &&
        row.status === 'فعال'
      );
    });
    const templateDayOff =
      !!shift &&
      !!(shift.data as HrWorkflowData).templateSchedule &&
      !(shift.data as HrWorkflowData).templateSchedule![date];
    if (shift && (shift.data as HrWorkflowData).templateSchedule) {
      const day = (shift.data as HrWorkflowData).templateSchedule![date];
      if (!day) shift = undefined;
      else {
        const d = day.values;
        const values = [...(shift.values as string[])];
        values[1] = d[0]!;
        values[2] = d[1]!;
        shift = {
          ...shift,
          values,
          data: json({
            ...(shift.data as HrWorkflowData),
            shiftEndDayOffset: ['همان روز', 'یک روز بعد', 'دو روز بعد'].indexOf(
              d[2]!,
            ),
            attendanceBeforeHours: Number(d[3]),
            attendanceAfterHours: Number(d[4]),
          }) as Prisma.JsonValue,
        };
      }
    }
    const hasWeeklySchedule = source.some(
      (row) =>
        row.tab === 'shift' &&
        row.employeeId === employeeId &&
        row.status === 'فعال' &&
        Boolean((row.values as string[])[9]),
    );
    if (!shift && !hasWeeklySchedule && !templateDayOff) {
      const hours = source.filter(
        (row) => row.tab === 'workingHours' && row.status === 'فعال',
      );
      if (hours.length === 1) {
        const reference = hours[0]!;
        const v = reference.values as string[];
        shift = {
          ...reference,
          values: [v[0]!, v[2]!, workingHoursEnd(date, v[2]!, v[3]!), '0'],
          data: json({
            shiftEndDayOffset: Math.max(
              0,
              ['همان روز', 'یک روز بعد', 'دو روز بعد'].indexOf(v[4]!),
            ),
            // Include early/late punches; the work schedule remains the configured interval.
            attendanceBeforeHours: Math.max(6, Number(v[5]) || 0),
            attendanceAfterHours: Math.max(6, Number(v[6]) || 0),
          }) as Prisma.JsonValue,
        };
      }
    }
    const shiftValues = shift ? [...(shift.values as string[])] : undefined;
    const office =
      date >= HR_POLICY_FROM &&
      (!shiftValues ||
        (['09:00', '09:15'].includes(validate.digits(shiftValues[1]!)) &&
          ((shift?.data as HrWorkflowData)?.shiftEndDayOffset ?? 0) === 0));
    if (office && shiftValues) {
      shiftValues[1] = '09:00';
      shiftValues[2] = officeHours(date).end;
    }
    if (
      shiftValues &&
      ((shift?.data as HrWorkflowData)?.shiftEndDayOffset ?? 0) === 0
    )
      shiftValues[2] = workingHoursEnd(date, shiftValues[1]!, shiftValues[2]!);
    const nextDate = new Date(validate.isoDate(date).getTime() + 86400000)
      .toISOString()
      .slice(0, 10);
    const schedule = (shift?.data ?? {}) as HrWorkflowData;
    const explicitOffset = schedule.shiftEndDayOffset;
    const overnight = Boolean(
      shiftValues &&
      validate.digits(shiftValues[2]!) <= validate.digits(shiftValues[1]!),
    );
    const shiftStart = shiftValues
      ? validate.localClockToUtc(date, shiftValues[1]!)
      : null;
    const shiftEnd = shiftValues
      ? validate.localClockToUtc(
          explicitOffset !== undefined
            ? new Date(
                validate.isoDate(date).getTime() + explicitOffset * 86400000,
              )
                .toISOString()
                .slice(0, 10)
            : overnight
              ? nextDate
              : date,
          shiftValues[2]!,
        )
      : null;
    const lower =
      shiftStart && explicitOffset !== undefined
        ? shiftStart.getTime() - (schedule.attendanceBeforeHours ?? 0) * 3600000
        : overnight
          ? shiftStart!.getTime() - 6 * 3600000
          : validate.localClockToUtc(date, '00:00').getTime();
    const upper =
      shiftEnd && explicitOffset !== undefined
        ? shiftEnd.getTime() + (schedule.attendanceAfterHours ?? 0) * 3600000
        : overnight
          ? shiftEnd!.getTime() + 6 * 3600000
          : validate.localClockToUtc(nextDate, '00:00').getTime();
    const punches = source.filter((row) => {
      if (row.tab !== 'checkins' || row.employeeId !== employeeId) return false;
      const v = row.values as string[];
      const at = new Date(
        (row.data as HrWorkflowData).startsAt ??
          validate.localClockToUtc(v[1]!, v[2]!),
      );
      // Device overtime is retained even when an assigned template has zero read buffers.
      // For a same-day schedule, all source events on that calendar day remain eligible.
      const device = Boolean((row.data as HrWorkflowData).attendanceSource);
      const sameDayDevice =
        (office || device) && !overnight && (explicitOffset ?? 0) === 0;
      const from = sameDayDevice
        ? validate.localClockToUtc(date, '00:00').getTime()
        : device && shiftStart
          ? Math.min(lower, shiftStart.getTime() - 6 * 3600000)
          : lower;
      const to = sameDayDevice
        ? validate.localClockToUtc(nextDate, '00:00').getTime()
        : device && shiftEnd
          ? Math.max(upper, shiftEnd.getTime() + 6 * 3600000)
          : upper;
      return (
        at.getTime() >= from &&
        (sameDayDevice || explicitOffset === undefined
          ? at.getTime() < to
          : at.getTime() <= to)
      );
    });
    const selected = effectivePunches(punches);
    const events = resolveDeviceDirections(
      selected.map((row) => {
        const v = row.values as string[],
          data = row.data as HrWorkflowData;
        return {
          kind: v[3]!,
          at: new Date(data.startsAt ?? validate.localClockToUtc(v[1]!, v[2]!)),
        };
      }),
    );
    const result = validate.attendanceMinutes(events);
    return {
      shift,
      office,
      scheduledDayOff: templateDayOff || (!shift && hasWeeklySchedule),
      shiftValues,
      shiftStart,
      shiftEnd,
      events,
      result,
      selected,
    };
  }
  async setAttendanceActivation(
    body: unknown,
    key: unknown,
    actor: AuthenticatedActor,
  ) {
    if (!(await this.canManuallyEditAttendance(actor)))
      throw new ForbiddenException('ویرایش دستی تردد برای این حساب مجاز نیست.');
    const input = validate.object(body, [
      'employeeIds',
      'from',
      'to',
      'active',
      'recordId',
      'version',
      'status',
    ]);
    if (typeof input.active !== 'boolean')
      throw new BadRequestException('وضعیت معتبر نیست.');
    const active = input.active;
    const requestedStatus = HR_ATTENDANCE_STATUSES.find(
      (status) => status === input.status,
    );
    if (
      input.status !== undefined &&
      (!input.recordId ||
        !input.active ||
        (input.status !== null && !requestedStatus))
    )
      throw new BadRequestException('وضعیت معتبر نیست.');
    const from = validate.isoDate(input.from),
      to = validate.isoDate(input.to);
    if (to < from || to.getTime() - from.getTime() > 365 * 86400000)
      throw new BadRequestException('بازه باید حداکثر یک سال باشد.');
    if (
      !Array.isArray(input.employeeIds) ||
      !input.employeeIds.length ||
      input.employeeIds.length > 200
    )
      throw new BadRequestException('کارکنان را انتخاب کنید؛ حداکثر ۲۰۰ نفر.');
    const ids = [
      ...new Set(input.employeeIds.map((value) => validate.uuid(value))),
    ];
    if (ids.length * (1 + (to.getTime() - from.getTime()) / 86400000) > 2000)
      throw new BadRequestException(
        'در هر بار حداکثر ۲۰۰۰ روز کارکرد قابل تغییر است.',
      );
    return this.command(
      actor,
      key,
      { operation: 'attendance.activation', input },
      async (tx) => {
        let selectedRecord: RecordRow | undefined;
        if (input.recordId) {
          const record = await this.record(
            tx,
            validate.uuid(input.recordId),
            actor,
          );
          if (record.version !== validate.version(input.version))
            throw new ConflictException('نسخه کارکرد تغییر کرده است.');
          if (
            record.section !== 'time' ||
            record.tab !== 'attendance' ||
            ids.length !== 1 ||
            record.employeeId !== ids[0] ||
            (record.values as string[])[1] !== input.from ||
            input.from !== input.to
          )
            throw new BadRequestException('رکورد کارکرد معتبر نیست.');
          selectedRecord = record;
        }
        let changed = 0;
        for (const id of ids) {
          const employee = await this.employee(tx, id, actor);
          for (let at = from.getTime(); at <= to.getTime(); at += 86400000) {
            const date = new Date(at).toISOString().slice(0, 10);
            await this.assertOpenPeriod(
              tx,
              selectedRecord?.branchId ?? employee.branchId,
              date,
            );
            const rows = selectedRecord
              ? [selectedRecord]
              : await tx.hrRecord.findMany({
                  where: {
                    ...(typeof input.recordId === 'string'
                      ? { id: input.recordId }
                      : {}),
                    branchId: employee.branchId,
                    employeeId: id,
                    section: 'time',
                    tab: 'attendance',
                    deletedAt: null,
                    values: { path: ['1'], equals: date },
                  },
                });
            for (const row of rows) {
              const data = (row.data ?? {}) as HrWorkflowData;
              const inactive = inactiveAttendance(row);
              const override =
                input.status === undefined
                  ? data.attendanceStatusOverride
                  : requestedStatus;
              if (
                inactive === !input.active &&
                override === data.attendanceStatusOverride
              )
                continue;
              const { status, data: next } = this.attendanceStatusChange(
                row,
                active,
                override,
              );
              await tx.hrRecord.update({
                where: { id: row.id },
                data: { status, data: json(next), version: { increment: 1 } },
              });
              await this.audit(
                tx,
                actor,
                { branchId: row.branchId, employeeId: id, recordId: row.id },
                'attendance.activation',
                {
                  date,
                  active: input.active,
                  statusOverride: override ?? null,
                },
                row.version + 1,
                row.status,
                status,
              );
              changed++;
            }
            if (!rows.length && !input.active) {
              const row = await tx.hrRecord.create({
                data: {
                  branchId: employee.branchId,
                  employeeId: id,
                  section: 'time',
                  tab: 'attendance',
                  code: `HR-ATT-${randomUUID()}`,
                  effectiveAt: validate.isoDate(date),
                  status: 'غیرفعال',
                  values: [employee.name, date, '—', '0:00', '—', '—'],
                  searchText: `${employee.name} ${date}`,
                  data: {
                    attendanceActive: false,
                    attendancePreviousStatus: 'در انتظار تردد',
                  },
                },
              });
              await this.audit(
                tx,
                actor,
                {
                  branchId: employee.branchId,
                  employeeId: id,
                  recordId: row.id,
                },
                'attendance.activation',
                { date, active: false },
                1,
              );
              changed++;
            }
          }
        }
        return { changed };
      },
    );
  }
  private attendanceStatusChange(
    row: RecordRow,
    active: boolean,
    override: HrWorkflowData['attendanceStatusOverride'],
  ) {
    const data = (row.data ?? {}) as HrWorkflowData;
    const inactive = inactiveAttendance(row);
    const calculated =
      inactive || data.attendanceStatusOverride
        ? (data.attendancePreviousStatus ?? 'در انتظار تردد')
        : row.status;
    const status = active
      ? override?.startsWith('حاضر')
        ? 'حاضر'
        : (override ?? calculated)
      : 'غیرفعال';
    const next = {
      ...data,
      attendanceActive: active,
      attendancePreviousStatus: calculated,
    };
    if (override) next.attendanceStatusOverride = override;
    else delete next.attendanceStatusOverride;
    return { status, data: next };
  }

  async editAttendance(
    id: string,
    body: unknown,
    key: unknown,
    actor: AuthenticatedActor,
  ) {
    if (!(await this.canManuallyEditAttendance(actor)))
      throw new ForbiddenException('ویرایش دستی تردد برای این حساب مجاز نیست.');
    const input = validate.object(body, [
      'version',
      'arrival',
      'departure',
      'reason',
      'deviceError',
      'status',
    ]);
    if (
      input.deviceError !== undefined &&
      typeof input.deviceError !== 'boolean'
    )
      throw new BadRequestException('وضعیت خطای دستگاه معتبر نیست.');
    const override = HR_ATTENDANCE_STATUSES.find(
      (status) => status === input.status,
    );
    if (
      input.status !== undefined &&
      input.status !== null &&
      input.status !== 'inactive' &&
      !override
    )
      throw new BadRequestException('وضعیت معتبر نیست.');
    const version = validate.version(input.version);
    const arrival = validate.text(input.arrival, 'ورود', 5, true);
    const departure = validate.text(input.departure, 'خروج', 5, true);
    const reason = validate.text(input.reason, 'دلیل', 500, true);
    const result = await this.command(
      actor,
      key,
      { operation: 'attendance.manual', id, input },
      async (tx) => {
        const attendance = await this.record(tx, validate.uuid(id), actor);
        if (
          attendance.section !== 'time' ||
          attendance.tab !== 'attendance' ||
          !attendance.employeeId
        )
          throw new BadRequestException('رکورد کارکرد معتبر نیست.');
        if (attendance.version !== version)
          throw new ConflictException('نسخه کارکرد تغییر کرده است.');
        const date = (attendance.values as string[])[1]!;
        const timingChanged = Boolean(arrival || departure);
        if (
          !timingChanged &&
          !reason &&
          input.deviceError === undefined &&
          input.status === undefined
        )
          return { branchId: attendance.branchId, date, timingChanged };

        await this.assertOpenPeriod(tx, attendance.branchId, date);
        const previous = attendance.data as HrWorkflowData;
        const correctedTime = (clock: string, existing?: string | null) =>
          clock
            ? validate
                .localClockToUtc(
                  existing
                    ? validate.localClockParts(new Date(existing)).date
                    : date,
                  clock,
                )
                .toISOString()
            : existing;
        const start = correctedTime(arrival, previous.firstIn);
        const end = correctedTime(departure, previous.lastOut);
        if (timingChanged && start && end && end <= start)
          throw new BadRequestException('خروج باید پس از ورود باشد.');
        const statusChange =
          input.status === undefined
            ? undefined
            : this.attendanceStatusChange(
                attendance,
                input.status !== 'inactive',
                input.status === 'inactive'
                  ? previous.attendanceStatusOverride
                  : override,
              );
        const changed = await tx.hrRecord.updateMany({
          where: { id: attendance.id, version, deletedAt: null },
          data: {
            version: { increment: 1 },
            ...(statusChange ? { status: statusChange.status } : {}),
            ...(statusChange || typeof input.deviceError === 'boolean'
              ? {
                  data: json({
                    ...(statusChange?.data ?? previous),
                    ...(typeof input.deviceError === 'boolean'
                      ? { attendanceDeviceError: input.deviceError }
                      : {}),
                  }),
                }
              : {}),
          },
        });
        if (changed.count !== 1)
          throw new ConflictException('نسخه کارکرد تغییر کرده است.');
        let correctionId = attendance.id;
        if (timingChanged) {
          const employee = await this.employee(
            tx,
            attendance.employeeId,
            actor,
          );
          const timeLabel = (at?: string | null) =>
            at ? validate.localClockParts(new Date(at)).time : '—';
          const correction = await tx.hrRecord.create({
            data: {
              branchId: attendance.branchId,
              employeeId: employee.id,
              section: 'time',
              tab: 'corrections',
              code: `HR-COR-${randomUUID()}`,
              status: 'تأییدشده',
              effectiveAt: validate.isoDate(date),
              values: [
                employee.name,
                date,
                '',
                `${timeLabel(start)} تا ${timeLabel(end)}`,
                reason,
                actor.userId,
              ],
              data: {
                ...(start ? { startsAt: start } : {}),
                ...(end ? { endsAt: end } : {}),
                reason,
              },
              searchText: employee.name,
            },
          });
          await this.effects(
            tx,
            correction,
            validate.resource('time', 'corrections'),
            actor,
            employee,
            true,
          );
          correctionId = correction.id;
        }
        await this.audit(
          tx,
          actor,
          {
            branchId: attendance.branchId,
            employeeId: attendance.employeeId,
            recordId: correctionId,
          },
          'attendance.manual',
          {
            attendanceId: id,
            ...(input.status === undefined ? {} : { status: input.status }),
            ...(arrival ? { arrival } : {}),
            ...(departure ? { departure } : {}),
            ...(reason ? { reason } : {}),
            ...(typeof input.deviceError === 'boolean'
              ? { deviceError: input.deviceError }
              : {}),
          },
          timingChanged ? 1 : version + 1,
        );
        return { branchId: attendance.branchId, date, timingChanged };
      },
    );
    if (result.timingChanged !== false)
      await this.processAttendance(
        { branchId: result.branchId, date: result.date },
        randomUUID(),
        actor,
      );
    return this.recordDto(
      await this.record(this.database.client, id, actor),
      actor,
    );
  }
  async approveWorkbenchCorrection(
    tx: Tx,
    branchId: string,
    senderId: string,
    ticketId: string,
    description: string,
    actor: AuthenticatedActor,
  ) {
    if (!(await this.canManuallyEditAttendance(actor)))
      throw new ForbiddenException('ویرایش دستی تردد برای این حساب مجاز نیست.');
    const employee = await this.workbenchLeaveEmployee(
      tx,
      branchId,
      senderId,
      actor,
    );
    branchId = employee.branchId;
    const change = parseWorkbenchCorrection(description);
    const { date, wrong, actual } = change;
    const records = await tx.hrRecord.findMany({
      where: {
        branchId,
        employeeId: employee.id,
        section: 'time',
        tab: 'attendance',
        deletedAt: null,
        values: { path: ['1'], equals: date },
      },
      take: 2,
    });
    const row = records[0];
    if (!row || records.length !== 1 || inactiveAttendance(row))
      throw new ConflictException('رکورد کارکرد معتبر نیست.');
    const previous = row.data as HrWorkflowData;
    const matches = (stamp?: string | null) =>
      !!stamp &&
      validate.localClockParts(new Date(stamp)).date === date &&
      validate.localClockParts(new Date(stamp)).time === wrong;
    const arrival = matches(previous.firstIn),
      departure = matches(previous.lastOut);
    if (arrival === departure || (previous.attendancePunches?.length ?? 0) > 2)
      throw new ConflictException(
        'تردد انتخاب‌شده یکتا نیست یا تغییر کرده است. کارکرد را در منابع انسانی بررسی کنید.',
      );
    const replacement = validate.localClockToUtc(date, actual).toISOString();
    const start = arrival ? replacement : previous.firstIn;
    const end = departure ? replacement : previous.lastOut;
    if (new Date(replacement) > new Date() || (start && end && end <= start))
      throw new BadRequestException(
        'بازه اصلاح باید با روز کارکرد منطبق و حداکثر ۲۴ ساعت باشد.',
      );
    const lock = await tx.hrRecord.updateMany({
      where: { id: row.id, version: row.version, deletedAt: null },
      data: { version: { increment: 1 } },
    });
    if (lock.count !== 1)
      throw new ConflictException('نسخه کارکرد تغییر کرده است.');
    const reason = 'WB-' + ticketId;
    const correction = await tx.hrRecord.create({
      data: {
        branchId,
        employeeId: employee.id,
        section: 'time',
        tab: 'corrections',
        code: reason,
        status: 'تأییدشده',
        effectiveAt: validate.isoDate(date),
        values: [employee.name, date, wrong, actual, reason, actor.userId],
        data: {
          ...(start ? { startsAt: start } : {}),
          ...(end ? { endsAt: end } : {}),
          reason,
        },
        searchText: employee.name,
      },
    });
    await this.effects(
      tx,
      correction,
      validate.resource('time', 'corrections'),
      actor,
      employee,
      true,
    );
    await this.processAttendance(
      { branchId, date },
      randomUUID(),
      actor,
      false,
      [],
      [employee.id],
      false,
      tx,
    );
    const updated = await tx.hrRecord.findUniqueOrThrow({
      where: { id: row.id },
    });
    const clocks = updated.data as HrWorkflowData;
    if (
      (clocks.firstIn ?? null) !== (start ?? null) ||
      (clocks.lastOut ?? null) !== (end ?? null)
    )
      throw new ConflictException(
        'تغییر تردد در کارکرد اعمال نشد. بازه شیفت را بررسی کنید.',
      );
    await this.audit(
      tx,
      actor,
      { branchId, employeeId: employee.id, recordId: correction.id },
      'attendance.manual',
      { attendanceId: row.id, ticketId, wrong, actual },
      1,
    );
  }
  async processAttendance(
    body: unknown,
    key: unknown,
    actor: AuthenticatedActor,
    deviceOnly = false,
    reconcileEmptyEmployeeIds: string[] = [],
    employeeIds?: string[],
    scheduled = false,
    existingTx?: Tx,
    approvedReconciliation = false,
  ) {
    const scopedApproval = Boolean(
      approvedReconciliation && existingTx && employeeIds?.length === 1,
    );
    if (!scopedApproval) this.require(actor, 'hr.manage');
    const input = validate.object(body, ['branchId', 'date']);
    const date = validate.isoDate(input.date).toISOString().slice(0, 10),
      branchId = this.branch(actor, input.branchId);
    if (deviceOnly && date < attendanceFrom(date))
      return { processed: 0, exceptions: 0, date };
    // A Workbench decision already holds its ticket lock and must roll back with attendance.
    const run: typeof this.command = existingTx
      ? (_actor, _key, _body, work) => work(existingTx)
      : this.command.bind(this);
    return run(
      actor,
      key,
      {
        operation: 'attendance.process',
        input,
        deviceOnly,
        reconcileEmptyEmployeeIds,
        employeeIds,
      },
      async (tx) => {
        try {
          if (!scopedApproval || date < HR_POLICY_FROM)
            await this.assertOpenPeriod(tx, branchId, date);
        } catch (error) {
          if (deviceOnly && error instanceof ConflictException)
            return { processed: 0, exceptions: 0, date };
          throw error;
        }
        const employees = await tx.hrEmployee.findMany({
          where: {
            branchId,
            deletedAt: null,
            startedAt: { lte: validate.isoDate(date) },
            status: 'فعال',
            ...(employeeIds ? { id: { in: employeeIds } } : {}),
          },
          take: 2000,
        });
        const linked = employees.flatMap((e) => (e.userId ? [e.userId] : []));
        const director =
          date >= HR_POLICY_FROM
            ? (await this.iam.describeMessagingParticipants?.(linked))?.find(
                (u) => u.username?.toLowerCase() === 'danial',
              )?.id
            : undefined;
        const source = await tx.hrRecord.findMany({
          where: {
            branchId,
            ...(employeeIds?.length
              ? {
                  AND: [
                    {
                      OR: [
                        { employeeId: null },
                        { employeeId: { in: employeeIds } },
                      ],
                    },
                  ],
                }
              : {}),
            OR: [
              ...(date >= HR_POLICY_FROM
                ? [
                    {
                      section: 'employee',
                      tab: 'assignment',
                      effectiveAt: { lte: validate.isoDate(date) },
                    },
                  ]
                : []),
              {
                section: 'time',
                tab: {
                  in: [
                    'shift',
                    'calculationSettings',
                    'workingHours',
                    'remote',
                    'holidays',
                    'mission',
                    'leave',
                  ],
                },
              },
              {
                section: 'time',
                tab: 'checkins',
                AND: [
                  {
                    values: {
                      path: ['1'],
                      gte: new Date(
                        validate.isoDate(date).getTime() - 2 * 86400000,
                      )
                        .toISOString()
                        .slice(0, 10),
                    },
                  },
                  {
                    values: {
                      path: ['1'],
                      lte: new Date(
                        validate.isoDate(date).getTime() + 4 * 86400000,
                      )
                        .toISOString()
                        .slice(0, 10),
                    },
                  },
                ],
              },
              {
                section: 'expenses',
                tab: 'mission',
              },
              {
                section: 'requests',
                tab: { in: ['radanLeave', 'radanMission', 'leave'] },
              },
            ],
            deletedAt: null,
          },
          take: 10001,
        });
        if (source.length > 10000)
          throw new ConflictException('حجم داده کارکرد بیش از حد مجاز است.');
        const settings = source.find(
          (r) => r.tab === 'calculationSettings' && r.status === 'فعال',
        );
        let exceptions = 0;
        let changed = 0;
        for (const employee of employees) {
          const {
            shift,
            office,
            scheduledDayOff,
            shiftValues,
            shiftStart,
            shiftEnd,
            events: sourceEvents,
            result: sourceResult,
            selected,
          } = this.attendanceView(source, employee.id, date);
          // Some older days have only a verified first/last punch projection.
          // Preserve that evidence during HR replay without synthesising device rows.
          const prior =
            scopedApproval && !selected.length
              ? (await readDay(tx, employee, date)).previous
              : [];
          const events = prior.length
            ? prior.map((p) => ({ kind: p.kind, at: new Date(p.at) }))
            : sourceEvents;
          const result = prior.length
            ? validate.attendanceMinutes(events)
            : sourceResult;
          const metrics =
            shiftStart && shiftEnd
              ? attendanceScheduleMetrics(
                  events,
                  shiftStart,
                  shiftEnd,
                  Number(validate.digits(shiftValues?.[3] ?? '0')) || 0,
                  validate.localClockToUtc(
                    date,
                    new Date(date).getUTCDay() === 4 ? '14:30' : '17:30',
                  ),
                )
              : null;
          const leave =
            shiftStart && shiftEnd
              ? approvedLeaveCoverage(
                  events,
                  shiftStart,
                  shiftEnd,
                  source
                    .filter(
                      (r) =>
                        r.employeeId === employee.id &&
                        [
                          'leave',
                          'radanLeave',
                          'mission',
                          'radanMission',
                        ].includes(r.tab) &&
                        validate.APPROVED.has(r.status),
                    )
                    .map((r) => {
                      const v = r.values as string[],
                        d = r.data as HrWorkflowData;
                      return [
                        Date.parse(
                          (r.tab === 'radanLeave' && v[4] === 'روزانه'
                            ? undefined
                            : d.startsAt) ?? `${v[2]}T00:00:00+03:30`,
                        ),
                        Date.parse(
                          (r.tab === 'radanLeave' && v[4] === 'روزانه'
                            ? undefined
                            : d.endsAt) ?? `${v[3]}T23:59:59+03:30`,
                        ),
                      ] as [number, number];
                    })
                    .filter(
                      ([a, b]) => Number.isFinite(a) && Number.isFinite(b),
                    ),
                )
              : null;
          if (metrics && leave) {
            if (leave.fullDay) {
              metrics.lateMinutes = 0;
              metrics.earlyMinutes = 0;
              metrics.deficitMinutes = 0;
            }
            if (metrics.lateMinutes !== null)
              metrics.lateMinutes = Math.max(
                0,
                metrics.lateMinutes - leave.lateCredit,
              );
            if (metrics.earlyMinutes !== null)
              metrics.earlyMinutes = Math.max(
                0,
                metrics.earlyMinutes - leave.earlyCredit,
              );
            if (
              !events.length &&
              !leave.fullDay &&
              shiftEnd!.getTime() <= Date.now()
            )
              metrics.deficitMinutes = Math.floor(
                (shiftEnd!.getTime() - shiftStart!.getTime()) / 60000,
              );
          }
          const late =
            metrics?.lateMinutes == null ? '—' : String(metrics.lateMinutes);
          const early =
            metrics?.earlyMinutes == null ? '—' : String(metrics.earlyMinutes);
          let overtime: number | null = result.exceptions.length
            ? null
            : (metrics?.overtimeMinutes ?? null);
          if (!office && (!shiftStart || !shiftEnd) && selected.length)
            result.exceptions.push('شیفت مصوب تعیین نشده');
          let calculationMetrics: Record<string, number> | undefined;
          if (
            !office &&
            settings &&
            shiftStart &&
            shiftEnd &&
            overtime !== null
          ) {
            const projected = configuredAttendance({
              settings: settings.values as string[],
              start: shiftStart,
              end: shiftEnd,
              worked: result.worked,
              overtime,
              events,
              requests: source
                .filter(
                  (r) =>
                    r.employeeId === employee.id &&
                    validate.APPROVED.has(r.status),
                )
                .map((r) => ({
                  tab: r.tab,
                  values: r.values as string[],
                  data: r.data as HrWorkflowData,
                })),
              holiday: source.some(
                (r) =>
                  r.tab === 'holidays' &&
                  (r.values as string[])[1] === date &&
                  r.status === 'فعال',
              ),
            });
            result.worked = projected.worked;
            overtime =
              deviceOnly ||
              selected.some((row) =>
                Boolean((row.data as HrWorkflowData).attendanceSource),
              )
                ? (metrics?.overtimeMinutes ?? null)
                : Math.min(projected.overtime, metrics?.overtimeMinutes ?? 0);
            calculationMetrics = projected.metrics;
          }
          if (result.exceptions.length) exceptions++;
          const rows = await tx.hrRecord.findMany({
            where: {
              branchId,
              employeeId: employee.id,
              section: 'time',
              tab: 'attendance',
              deletedAt: null,
              values: { path: ['1'], equals: date },
            },
            take: 1000,
          });
          const existing = rows.find(
            (row) => (row.values as string[])[1] === date,
          );
          const values = [
            employee.name,
            date,
            shift ? (shift.values as string[])[0]! : '—',
            `${Math.floor(result.worked / 60)}:${String(result.worked % 60).padStart(2, '0')}`,
            late,
            early,
          ];
          const ongoing = office
            ? validate.localClockToUtc(date, officeHours(date).end).getTime() >
              Date.now()
            : Boolean(shiftEnd && shiftEnd.getTime() > Date.now());
          const reviewExceptions = result.exceptions.filter(
            (e) => !(ongoing && e === 'خروج ثبت نشده'),
          );
          const hourlyLeave = source.some(
            (r) =>
              r.employeeId === employee.id &&
              r.tab === 'radanLeave' &&
              validate.APPROVED.has(r.status) &&
              (r.values as string[])[4] === 'ساعتی' &&
              (r.values as string[])[2]! <= date &&
              (r.values as string[])[3]! >= date,
          );
          const missionDay = source.some(
            (r) =>
              r.employeeId === employee.id &&
              ['mission', 'radanMission'].includes(r.tab) &&
              validate.APPROVED.has(r.status) &&
              (r.values as string[])[2]! <= date &&
              (r.values as string[])[3]! >= date &&
              shiftStart &&
              shiftEnd &&
              Date.parse(
                (r.data as HrWorkflowData).startsAt ?? `${date}T00:00:00+03:30`,
              ) < shiftEnd.getTime() &&
              Date.parse(
                (r.data as HrWorkflowData).endsAt ?? `${date}T23:59:59+03:30`,
              ) > shiftStart.getTime(),
          );
          // Compare each in-shift break with the union of approved leave and mission coverage.
          const unexplainedExit =
            shiftStart &&
            shiftEnd &&
            events.some((event, index) => {
              const next = events[index + 1];
              if (event.kind !== 'خروج' || next?.kind !== 'ورود') return false;
              const from = new Date(
                Math.max(event.at.getTime(), shiftStart.getTime()),
              );
              const to = new Date(
                Math.min(next.at.getTime(), shiftEnd.getTime()),
              );
              if (to.getTime() - from.getTime() < 60000) return false;
              const intervals = source.flatMap((r) => {
                if (
                  r.employeeId !== employee.id ||
                  !['leave', 'radanLeave', 'mission', 'radanMission'].includes(
                    r.tab,
                  ) ||
                  !validate.APPROVED.has(r.status)
                )
                  return [];
                const v = r.values as string[];
                const d = r.data as HrWorkflowData;
                const daily = r.tab === 'radanLeave' && v[4] === 'روزانه';
                return [
                  [
                    Date.parse(
                      (daily ? undefined : d.startsAt) ??
                        `${v[2]}T00:00:00+03:30`,
                    ),
                    Date.parse(
                      (daily ? undefined : d.endsAt) ??
                        `${v[3]}T23:59:59+03:30`,
                    ),
                  ] as [number, number],
                ];
              });
              return !approvedLeaveCoverage([], from, to, intervals).fullDay;
            });
          const assignment =
            date >= HR_POLICY_FROM
              ? source
                  .filter(
                    (r) =>
                      r.employeeId === employee.id &&
                      r.tab === 'assignment' &&
                      r.appliedAt,
                  )
                  .sort(
                    (a, b) =>
                      (b.effectiveAt?.getTime() ?? 0) -
                      (a.effectiveAt?.getTime() ?? 0),
                  )[0]
              : undefined;
          const unit =
            (assignment?.values as string[] | undefined)?.[1] ?? employee.unit;
          const exempt = !!director && employee.userId === director;
          const day = office
            ? officeDay({
                date,
                unit,
                exempt,
                holiday:
                  scheduledDayOff ||
                  weekday(date) === 5 ||
                  source.some(
                    (r) =>
                      r.tab === 'holidays' &&
                      r.status === 'فعال' &&
                      (r.values as string[])[1] === date,
                  ),
                punches: events,
                incomplete: result.exceptions.length > 0,
                now: Date.now(),
                credits: source.flatMap((r) =>
                  r.employeeId === employee.id &&
                  validate.APPROVED.has(r.status)
                    ? dayCredit(r, date)
                    : [],
                ),
              })
            : undefined;
          if (day) {
            values[2] = shift ? (shift.values as string[])[0]! : 'اداری';
            values[3] = `${Math.floor(day.workedMinutes / 60)}:${String(day.workedMinutes % 60).padStart(2, '0')}`;
            values[4] =
              day.lateMinutes === null ? '—' : String(day.lateMinutes);
            values[5] =
              day.earlyMinutes === null ? '—' : String(day.earlyMinutes);
          }
          const status = day
            ? day.status
            : unexplainedExit
              ? 'خروج غیرموجه'
              : leave && leave.leaveMinutes > 0
                ? missionDay
                  ? 'مأموریت'
                  : hourlyLeave
                    ? 'مرخصی ساعتی'
                    : 'مرخصی'
                : !selected.length
                  ? !shift
                    ? 'عدم روزکاری'
                    : shiftEnd && shiftEnd.getTime() > Date.now()
                      ? 'در انتظار تردد'
                      : 'غایب'
                  : reviewExceptions.length
                    ? 'نیازمند بررسی'
                    : result.worked ||
                        (ongoing && events.some((e) => e.kind === 'ورود'))
                      ? 'حاضر'
                      : 'غایب';
          const deviceError = (existing?.data as HrWorkflowData | undefined)
            ?.attendanceDeviceError;
          const override = (existing?.data as HrWorkflowData | undefined)
            ?.attendanceStatusOverride;
          const calculatedData = {
            ...(deviceError === undefined
              ? {}
              : { attendanceDeviceError: deviceError }),
            ...(existing && inactiveAttendance(existing)
              ? { attendanceActive: false }
              : {}),
            ...(override ? { attendanceStatusOverride: override } : {}),
            ...(override || (existing && inactiveAttendance(existing))
              ? { attendancePreviousStatus: status }
              : {}),
            ...(settings
              ? {
                  calculationSettingsId: settings.id,
                  calculationBasis: (settings.values as string[])[9],
                  calculationMetrics,
                }
              : {}),
            reason: reviewExceptions.join('، '),
            minutes: result.worked,
            ...attendanceClockTimes(events),
            attendancePunches: events.map(({ kind, at }) => ({
              kind,
              at: at.toISOString(),
            })),
            registrationType: selected.length
              ? selected.some(
                  (r) =>
                    r.parentId ||
                    (r.data as Record<string, unknown>)?.registrationType ===
                      'manual' ||
                    !(r.data as Record<string, unknown>)?.attendanceSource,
                )
                ? 'manual'
                : 'device'
              : null,
            deficitMinutes: leave?.fullDay
              ? 0
              : result.exceptions.length
                ? null
                : metrics?.deficitMinutes == null
                  ? null
                  : Math.max(
                      0,
                      metrics.deficitMinutes -
                        Math.max(
                          leave?.creditMinutes ?? 0,
                          Math.floor(calculationMetrics?.creditedMinutes ?? 0),
                        ),
                    ),
            workedMinutes: result.worked,
            lateMinutes: late === '—' ? null : Number(late),
            earlyMinutes: early === '—' ? null : Number(early),
            overtimeMinutes: overtime,
            exceptionCodes: reviewExceptions,
            ...(day ? { ...day, minutes: day.workedMinutes } : {}),
          };
          // Retain explicit non-office (including overnight) schedule calculations.
          // The sales and executive exclusions also apply outside the office template.
          if (date >= HR_POLICY_FROM && !day) {
            const fullAbsence = status === 'غایب' && !events.length && !exempt;
            const noOvertime = salesUnit(unit) || exempt;
            Object.assign(calculatedData, {
              officePolicy: true,
              fullAbsence,
              exempt,
              noOvertime,
              ...(exempt
                ? { lateMinutes: 0, earlyMinutes: 0, deficitMinutes: 0 }
                : {}),
              ...(noOvertime ? { overtimeMinutes: 0 } : {}),
            });
            if (exempt) {
              values[4] = '0';
              values[5] = '0';
            }
          }
          const effectiveStatus =
            existing && inactiveAttendance(existing)
              ? 'غیرفعال'
              : override?.startsWith('حاضر')
                ? 'حاضر'
                : (override ?? status);
          if (
            existing &&
            existing.status === effectiveStatus &&
            existing.effectiveAt?.getTime() ===
              validate.isoDate(date).getTime() &&
            isDeepStrictEqual(existing.values, values) &&
            isDeepStrictEqual(existing.data, calculatedData)
          )
            continue;
          const row = existing
            ? await tx.hrRecord.update({
                where: { id: existing.id },
                data: {
                  values,
                  effectiveAt: validate.isoDate(date),
                  searchText: values.join(' '),
                  status: effectiveStatus,
                  data: calculatedData,
                  version: { increment: 1 },
                },
              })
            : await tx.hrRecord.create({
                data: {
                  branchId,
                  employeeId: employee.id,
                  section: 'time',
                  tab: 'attendance',
                  code: `HR-ATT-${randomUUID().slice(0, 12)}`,
                  effectiveAt: validate.isoDate(date),
                  values,
                  status,
                  data: calculatedData,
                },
              });
          changed++;
          await this.audit(
            tx,
            actor,
            { branchId, employeeId: employee.id, recordId: row.id },
            'attendance.process',
            {
              sourceIds: selected.map((r) => r.id),
              exceptions: result.exceptions,
            },
            row.version,
          );
        }
        return { processed: employees.length, exceptions, date, changed };
      },
      (result) => !scheduled || Boolean(result.changed),
    );
  }
  /** Internal HR adapter boundary. Scope is resolved by the trusted connector, never a browser URL. */
  async importDevicePunches(
    input: {
      branchId: string;
      source: string;
      punches: {
        id: string;
        personnelCode: string;
        date: string;
        time: string;
        kind: string;
        accepted: boolean;
        occurredAt?: string;
      }[];
    },
    key: string,
    actor: AuthenticatedActor,
    scheduled = false,
    reconcileUnchanged = false,
  ) {
    this.require(actor, 'hr.manage');
    const branchId = this.branch(actor, input.branchId);
    if (input.punches.length > 500)
      throw new BadRequestException('حجم داده کارکرد بیش از حد مجاز است.');
    return this.command(
      actor,
      key,
      { operation: 'attendance.device.import', input },
      async (tx) => {
        const employees = await tx.hrEmployee.findMany({
          where: { branchId, deletedAt: null },
          take: 2001,
        });
        if (employees.length > 2000)
          throw new ConflictException('حجم داده کارکرد بیش از حد مجاز است.');
        const byCode = new Map(
          employees.map((e) => [validate.digits(e.personnelCode).trim(), e]),
        );
        if (byCode.size !== employees.length)
          throw new ConflictException('مرجع مرتبط معتبر نیست.');
        const dates = new Set<string>();
        const reconcile: { date: string; employeeId: string }[] = [];
        let created = 0,
          updated = 0,
          imported = 0,
          unchanged = 0,
          unmatched = 0,
          closed = 0;
        const closedDates = new Set<string>();
        for (const date of new Set(input.punches.map((p) => p.date))) {
          validate.isoDate(date);
          try {
            await this.assertOpenPeriod(tx, branchId, date);
          } catch (error) {
            if (error instanceof ConflictException) closedDates.add(date);
            else throw error;
          }
        }
        for (const punch of input.punches) {
          const employee = byCode.get(
            validate.digits(punch.personnelCode).trim(),
          );
          if (!employee) {
            unmatched++;
            continue;
          }
          if (closedDates.has(punch.date)) {
            closed++;
            continue;
          }
          const id = deviceRecordId(input.source, punch.id);
          const existing = await tx.hrRecord.findUnique({ where: { id } });
          const priorData =
            (existing?.data as Record<string, unknown> | undefined) ?? {};
          if (
            existing?.deletedAt &&
            priorData.attendanceProviderRejected !== true
          ) {
            unchanged++;
            continue;
          }
          if (
            existing &&
            (existing.branchId !== branchId ||
              existing.employeeId !== employee.id)
          )
            throw new ConflictException('مرجع مرتبط معتبر نیست.');
          const oldDate = existing
            ? (existing.values as string[])[1]
            : undefined;
          if (oldDate && oldDate !== punch.date) {
            try {
              await this.assertOpenPeriod(tx, branchId, oldDate);
            } catch (error) {
              if (error instanceof ConflictException) {
                closed++;
                continue;
              }
              throw error;
            }
            dates.add(oldDate);
            reconcile.push({ date: oldDate, employeeId: employee.id });
          }
          if (!punch.accepted) {
            if (existing && !existing.deletedAt) {
              await tx.hrRecord.update({
                where: { id },
                data: {
                  deletedAt: new Date(),
                  data: json({
                    ...priorData,
                    attendanceProviderRejected: true,
                  }),
                  version: { increment: 1 },
                },
              });
              dates.add(punch.date);
              imported++;
              updated++;
              if (scheduled)
                reconcile.push({ date: punch.date, employeeId: employee.id });
            }
            if (
              reconcileUnchanged &&
              existing &&
              priorData.attendanceProviderRejected === true
            ) {
              const date = oldDate ?? punch.date;
              dates.add(date);
              reconcile.push({ date, employeeId: employee.id });
            }
            continue;
          }
          const timestamp =
            punch.occurredAt === undefined
              ? validate.localClockToUtc(punch.date, punch.time)
              : new Date(punch.occurredAt);
          if (!Number.isFinite(timestamp.getTime()))
            throw new BadRequestException('ساعت معتبر نیست.');
          const clock = validate.localClockParts(timestamp);
          if (clock.date !== punch.date || clock.time !== punch.time)
            throw new BadRequestException('ساعت معتبر نیست.');
          const at = timestamp.toISOString();
          const values = [
            employee.name,
            punch.date,
            punch.time,
            punch.kind,
            'Radan API',
            '',
          ];
          const previousDates = new Set<string>(
            Array.isArray(
              (existing?.data as Record<string, unknown> | undefined)
                ?.attendancePreviousDates,
            )
              ? (
                  (existing!.data as Record<string, unknown>)
                    .attendancePreviousDates as unknown[]
                ).filter(
                  (d): d is string =>
                    typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d),
                )
              : [],
          );
          if (oldDate && oldDate !== punch.date) previousDates.add(oldDate);
          const data = {
            ...priorData,
            attendanceProviderRejected: false,
            ...(previousDates.size
              ? { attendancePreviousDates: [...previousDates].sort() }
              : {}),
            attendanceSource: input.source,
            sourceRecordId: punch.id,
            sourceEntryType: punch.kind,
            startsAt: at,
          };
          const same =
            existing &&
            !existing.deletedAt &&
            JSON.stringify(existing.values) === JSON.stringify(values) &&
            priorData.startsAt === at &&
            priorData.sourceEntryType === punch.kind;
          if (same) {
            unchanged++;
            if (!scheduled || reconcileUnchanged) dates.add(punch.date);
            if (scheduled && !reconcileUnchanged) continue;
            if (reconcileUnchanged)
              reconcile.push({ date: punch.date, employeeId: employee.id });
          }
          for (const previous of previousDates) {
            if (
              previous === punch.date ||
              reconcile.some(
                (r) => r.date === previous && r.employeeId === employee.id,
              )
            )
              continue;
            try {
              await this.assertOpenPeriod(tx, branchId, previous);
            } catch (error) {
              if (error instanceof ConflictException) continue;
              throw error;
            }
            dates.add(previous);
            reconcile.push({ date: previous, employeeId: employee.id });
          }
          if (same) continue;
          const write = {
            deletedAt: null,
            values,
            data: json(data),
            status: 'ثبت شده',
            effectiveAt: validate.isoDate(punch.date),
            searchText: values.join(' '),
          };
          if (existing)
            await tx.hrRecord.update({
              where: { id },
              data: { ...write, version: { increment: 1 } },
            });
          else
            await tx.hrRecord.create({
              data: {
                ...write,
                id,
                code: `RADAN-${id}`,
                branchId,
                employeeId: employee.id,
                section: 'time',
                tab: 'checkins',
              },
            });
          imported++;
          if (existing) updated++;
          else created++;
          dates.add(punch.date);
          if (scheduled)
            reconcile.push({ date: punch.date, employeeId: employee.id });
        }
        // One bounded audit per batch, without provider credentials or raw personnel profiles.
        if (!scheduled || imported > 0)
          await tx.hrAuditEvent.create({
            data: {
              branchId,
              actorId: actor.userId,
              action: 'attendance.device.import',
              changes: json({
                source: input.source,
                imported,
                unchanged,
                unmatched,
                closed,
              }),
            },
          });
        return {
          imported,
          unchanged,
          unmatched,
          closed,
          dates: [...dates].sort(),
          reconcile,
          created,
          updated,
        };
      },
      (result) => !scheduled || result.imported > 0,
    );
  }
  async closeAttendance(
    body: unknown,
    key: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'hr.manage');
    this.require(actor, 'hr.approve');
    const input = validate.object(body, ['branchId', 'from', 'to']);
    const from = validate.isoDate(input.from),
      to = validate.isoDate(input.to),
      branchId = this.branch(actor, input.branchId);
    if (to < from || (to.getTime() - from.getTime()) / 86400000 > 31)
      throw new BadRequestException('بازه بستن دوره باید حداکثر ۳۲ روز باشد.');
    return this.command(
      actor,
      key,
      { operation: 'attendance.close', input },
      async (tx) => {
        const rows = await tx.hrRecord.findMany({
          where: {
            branchId,
            section: 'time',
            tab: 'attendance',
            deletedAt: null,
          },
          take: 10000,
        });
        const selected = rows.filter((row) => {
          const d = (row.values as string[])[1]!;
          return d >= String(input.from) && d <= String(input.to);
        });
        if (
          !selected.length ||
          selected.some((row) => row.status === 'نیازمند بررسی')
        )
          throw new ConflictException(
            'دوره بدون کارکرد پردازش‌شده یا دارای استثنا بسته نمی‌شود.',
          );
        const employees = await tx.hrEmployee.findMany({
          where: {
            branchId,
            deletedAt: null,
            status: 'فعال',
            startedAt: { lte: to },
          },
          take: 2000,
        });
        for (
          let time = from.getTime();
          time <= to.getTime();
          time += 86400000
        ) {
          const date = new Date(time).toISOString().slice(0, 10);
          for (const employee of employees)
            if (
              employee.startedAt.getTime() <= time &&
              !selected.some(
                (row) =>
                  row.employeeId === employee.id &&
                  (row.values as string[])[1] === date,
              )
            )
              throw new ConflictException(
                'برای تمام کارکنان و تمام روزهای دوره کارکرد پردازش‌شده لازم است.',
              );
        }
        for (let date = from.getTime(); date <= to.getTime(); date += 86400000)
          await this.assertOpenPeriod(
            tx,
            branchId,
            new Date(date).toISOString().slice(0, 10),
          );
        const pending = await tx.hrRecord.count({
          where: {
            branchId,
            section: { in: ['time', 'requests'] },
            tab: {
              in: [
                'corrections',
                'attendance',
                'leave',
                'overtime',
                'shiftRequests',
                'radanLeave',
                'radanMission',
                'remote',
              ],
            },
            status: {
              in: ['در انتظار تأیید', 'در انتظار بررسی', 'در انتظار مدیر'],
            },
            deletedAt: null,
          },
        });
        if (pending)
          throw new ConflictException(
            'درخواست‌های در انتظار باید پیش از بستن دوره تعیین تکلیف شوند.',
          );
        const record = await tx.hrRecord.create({
          data: {
            branchId,
            section: 'time',
            tab: 'periods',
            code: `HR-PER-${randomUUID().slice(0, 12)}`,
            values: [
              `${String(input.from)} – ${String(input.to)}`,
              String(input.from),
              String(input.to),
              String(selected.length),
              '0',
            ],
            status: 'بسته‌شده',
            appliedAt: new Date(),
          },
        });
        await this.audit(
          tx,
          actor,
          { branchId, recordId: record.id },
          'attendance.close',
          {
            from: input.from,
            to: input.to,
            recordIds: selected.map((r) => r.id),
          },
          1,
        );
        return { id: record.id, closed: true, records: selected.length };
      },
    );
  }
  private notificationScope(
    actor: AuthenticatedActor,
  ): Prisma.HrNotificationWhereInput {
    this.readable(actor);
    return {
      branchId: { in: actor.branchIds },
      ...(this.has(actor, 'hr.read') || this.has(actor, 'hr.manage')
        ? {}
        : {
            OR: [
              { targetUserId: actor.userId },
              { employee: this.employeeScope(actor) },
            ],
          }),
      ...(this.has(actor, 'hr.sensitive') ? {} : { sensitive: false }),
    };
  }
  async notifications(actor: AuthenticatedActor) {
    const rows = await this.database.client.hrNotification.findMany({
      where: this.notificationScope(actor),
      include: {
        record: { select: { tab: true, section: true } },
        employee: { select: { name: true } },
        reads: { where: { userId: actor.userId } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((row) => ({
      id: row.id,
      action: row.action,
      recordId: row.recordId,
      employeeId: row.employeeId,
      title: hrNoticeTitle(
        row,
        this.has(actor, 'hr.read') || this.has(actor, 'hr.manage'),
      ),
      createdAt: row.createdAt.toISOString(),
      readAt: row.reads[0]?.readAt.toISOString() ?? null,
    }));
  }
  async readNotification(id: string, actor: AuthenticatedActor) {
    const row = await this.database.client.hrNotification.findFirst({
      where: {
        AND: [this.notificationScope(actor), { id: validate.uuid(id) }],
      },
    });
    if (!row) throw new NotFoundException('اعلان پیدا نشد.');
    const result = await this.database.client.hrNotificationRead.upsert({
      where: {
        notificationId_userId: { notificationId: id, userId: actor.userId },
      },
      create: { notificationId: id, userId: actor.userId },
      update: {},
    });
    return { id, readAt: result.readAt.toISOString() };
  }
  async auditEvents(input: Record<string, unknown>, actor: AuthenticatedActor) {
    this.require(actor, 'hr.audit');
    this.readable(actor);
    validate.object(input, ['employeeId', 'recordId']);
    const employeeId = input.employeeId
        ? validate.uuid(input.employeeId)
        : undefined,
      recordId = input.recordId ? validate.uuid(input.recordId) : undefined;
    if (employeeId)
      await this.employee(this.database.client, employeeId, actor);
    if (recordId) await this.record(this.database.client, recordId, actor);
    const rows = await this.database.client.hrAuditEvent.findMany({
      where: {
        branchId: { in: actor.branchIds },
        ...(employeeId ? { employeeId } : {}),
        ...(recordId ? { recordId } : {}),
        ...(this.has(actor, 'hr.read') || this.has(actor, 'hr.manage')
          ? {}
          : { employee: this.employeeScope(actor) }),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map((row) => ({
      ...row,
      changes: this.has(actor, 'hr.sensitive') ? row.changes : { masked: true },
      createdAt: row.createdAt.toISOString(),
    }));
  }
  async missionFinance(id: string, actor: AuthenticatedActor) {
    const row = await this.record(this.database.client, id, actor);
    if (row.section !== 'expenses' || !['mission', 'claims'].includes(row.tab))
      throw new NotFoundException();
    const request =
      await this.database.client.financeOperationalRequest.findFirst({
        where: missionPettyWhere(row.id),
        select: {
          id: true,
          status: true,
          sourceVersion: true,
          revisions: {
            orderBy: { version: 'desc' },
            take: 1,
            select: {
              reason: true,
              cumulativePaid: true,
              remainingAmount: true,
            },
          },
        },
      });
    return {
      data: request
        ? {
            id: request.id,
            status: request.status,
            sourceVersion: request.sourceVersion,
            reason: request.revisions[0]?.reason ?? '',
            paid: request.revisions[0]?.cumulativePaid.toString() ?? '0',
            remaining: request.revisions[0]?.remainingAmount.toString() ?? '0',
          }
        : null,
    };
  }
  async submitMissionFinance(
    id: string,
    version: unknown,
    actor: AuthenticatedActor,
  ) {
    if (!actor.permissions.includes('hr.manage'))
      throw new ForbiddenException();
    const row = await this.record(this.database.client, id, actor);
    await this.database.client.$transaction((tx) =>
      referMissionExpense(
        tx,
        row.id,
        validate.version(version),
        actor.userId,
        actor.branchIds,
      ),
    );
    return this.missionFinance(id, actor);
  }

  async getRecord(id: string, actor: AuthenticatedActor) {
    const row = await this.record(this.database.client, id, actor);
    await this.database.client.hrAuditEvent.create({
      data: {
        branchId: row.branchId,
        actorId: actor.userId,
        recordId: row.id,
        employeeId: row.employeeId,
        action: 'record.read',
        changes: {
          source: 'detail',
          sensitive: this.has(actor, 'hr.sensitive'),
        },
      },
    });
    return this.recordDto(row, actor);
  }
  private async validateRadanRelations(
    tx: Tx,
    schema: HrResourceDefinition,
    branchId: string,
    employee: Employee | null,
    parentId: string | null,
    values: string[],
    actor: AuthenticatedActor,
    id?: string,
  ) {
    if (
      ['employee.identity', 'time.calculationSettings'].includes(schema.key)
    ) {
      const count = await tx.hrRecord.count({
        where: {
          branchId,
          section: schema.section,
          tab: schema.tab,
          employeeId: employee?.id ?? null,
          parentId,
          deletedAt: null,
          ...(id ? { id: { not: id } } : {}),
        },
      });
      if (count)
        throw new ConflictException(
          'برای این مرجع رکورد وجود دارد؛ همان رکورد را ویرایش کنید.',
        );
    }
    if (
      schema.key === 'requests.approvalStages' &&
      (!employee?.userId || employee.status !== 'فعال')
    )
      throw new BadRequestException(
        'تأییدکننده باید کارمند فعال دارای حساب کاربری باشد.',
      );
    if (schema.key === 'time.templateDays') {
      validate.isoDate(values[0]);
      const duplicate = await tx.hrRecord.findMany({
        where: {
          parentId,
          section: 'time',
          tab: 'templateDays',
          deletedAt: null,
          ...(id ? { id: { not: id } } : {}),
        },
        take: 1101,
      });
      if (
        duplicate.length > 1100 ||
        duplicate.some((r) => (r.values as string[])[0] === values[0])
      )
        throw new ConflictException(
          'برای این روز در تقویم شیفت رکورد وجود دارد.',
        );
      const mock = getHrResource('time', 'workingHours')!;
      validate.recordValues(['روز تقویم', '', ...values.slice(1)], mock);
    }
    if (schema.key === 'employee.identity' && employee) {
      const name = validate.text(
        `${validate.text(values[0], 'نام', 80)} ${validate.text(values[1], 'نام خانوادگی', 100)}`,
        'نام',
        160,
      );
      if (name !== employee.name) {
        const changed = await tx.hrEmployee.updateMany({
          where: {
            id: employee.id,
            branchId,
            version: employee.version,
            deletedAt: null,
          },
          data: { name, version: { increment: 1 } },
        });
        if (changed.count !== 1)
          throw new ConflictException('نسخه کارمند تغییر کرده است.');
        employee.name = name;
        employee.version += 1;
        await this.audit(
          tx,
          actor,
          { branchId, employeeId: employee.id },
          'employee.identity.name',
          { fields: ['نام', 'نام خانوادگی'] },
          employee.version,
        );
      }
    }
  }
  private async attachRadanRoute(
    tx: Tx,
    schema: HrResourceDefinition,
    branchId: string,
    employee: Employee,
    values: string[],
    data: HrWorkflowData,
  ) {
    const subtype =
      schema.key === 'time.remote'
        ? `دورکاری ${values[3]}`
        : schema.key === 'time.overtime'
          ? 'اضافه‌کار ساعتی'
          : ['time.corrections', 'requests.attendance'].includes(schema.key)
            ? 'اصلاح تردد'
            : (data.requestSubtype ?? '');
    if (!subtype) return;
    const members = await tx.hrRecord.findMany({
      where: {
        branchId,
        section: 'requests',
        tab: 'procedureMembers',
        employeeId: employee.id,
        status: 'فعال',
        deletedAt: null,
      },
    });
    const procedures = await tx.hrRecord.findMany({
      where: {
        id: { in: members.map((m) => m.parentId!).filter(Boolean) },
        branchId,
        section: 'requests',
        tab: 'procedures',
        status: 'فعال',
        deletedAt: null,
      },
    });
    const eligible = procedures.filter((r) =>
      selection((r.values as string[])[2]!, HR_RADAN_REQUEST_TYPES).includes(
        subtype,
      ),
    );
    if (eligible.length > 1)
      throw new ConflictException('چند روند فعال برای این درخواست وجود دارد.');
    if (!eligible.length) return;
    const stages = await tx.hrRecord.findMany({
      where: {
        parentId: eligible[0]!.id,
        section: 'requests',
        tab: 'approvalStages',
        status: 'فعال',
        deletedAt: null,
      },
    });
    if (!stages.length || stages.length > 20)
      throw new ConflictException(
        'روند باید یک تا بیست مرحله تأیید داشته باشد.',
      );
    const route = stages
      .map((r) => ({
        employeeId: r.employeeId!,
        senior: (r.values as string[])[2] === 'بله',
        priority: Number((r.values as string[])[1]),
      }))
      .sort((a, b) => a.priority - b.priority);
    if (
      new Set(route.map((r) => r.priority)).size !== route.length ||
      route.some((r) => r.employeeId === employee.id)
    )
      throw new ConflictException(
        'اولویت تکراری یا تأیید درخواست خود مجاز نیست.',
      );
    data.approvalRoute = route;
    data.approvalStep = 0;
    data.requestSubtype = subtype;
  }
  private async minuteEntry(
    tx: Tx,
    employee: Employee,
    year: number,
    month: number,
    type: string,
    minutes: number,
    action: string,
    parentId: string | null,
    actor: AuthenticatedActor,
  ) {
    const row = await tx.hrRecord.create({
      data: {
        branchId: employee.branchId,
        employeeId: employee.id,
        parentId,
        section: 'time',
        tab: 'minuteLedger',
        code: `HR-MIN-${randomUUID().slice(0, 16)}`,
        values: [
          employee.name,
          String(year),
          String(month),
          type,
          action,
          String(minutes),
          parentId ?? '',
        ],
        data: {},
        status: 'تأییدشده',
        appliedAt: new Date(),
      },
    });
    await this.audit(
      tx,
      actor,
      {
        branchId: employee.branchId,
        employeeId: employee.id,
        recordId: row.id,
      },
      'leave.minutes',
      { year, month, type, minutes, action },
      1,
    );
    return row;
  }
  private async minuteBalance(
    tx: Tx,
    employeeId: string,
    year: number,
    type: string,
  ) {
    const rows = await tx.hrRecord.findMany({
      where: {
        employeeId,
        section: 'time',
        tab: 'minuteLedger',
        status: 'تأییدشده',
        deletedAt: null,
      },
      take: 10001,
    });
    if (rows.length > 10000)
      throw new ConflictException('حجم کاردکس بیش از حد مجاز است.');
    return rows.reduce((total, r) => {
      const v = r.values as string[];
      return Number(v[1]) === year && v[3] === type
        ? total + Number(v[5])
        : total;
    }, 0);
  }
  async minuteLeave(body: unknown, key: unknown, actor: AuthenticatedActor) {
    this.require(actor, 'hr.manage');
    this.require(actor, 'hr.approve');
    const input = validate.object(body, [
      'employeeIds',
      'year',
      'months',
      'duration',
      'type',
      'ruleId',
      'transfer',
    ]);
    if (
      !Array.isArray(input.employeeIds) ||
      !input.employeeIds.length ||
      input.employeeIds.length > 100 ||
      new Set(input.employeeIds).size !== input.employeeIds.length
    )
      throw new BadRequestException('یک تا صد کارمند یکتا انتخاب کنید.');
    const employeeIds = input.employeeIds.map((id: unknown) =>
      validate.uuid(id).toLowerCase(),
    );
    if (new Set(employeeIds).size !== employeeIds.length)
      throw new BadRequestException('یک تا صد کارمند یکتا انتخاب کنید.');
    const year = jalaliYear(input.year),
      type = validate.text(input.type, 'نوع مرخصی', 80);
    if (input.ruleId && input.transfer)
      throw new BadRequestException('یک روش انتقال انتخاب کنید.');
    let inlineRule: string[] | undefined;
    if (input.transfer !== undefined) {
      const transfer = validate.object(input.transfer, [
        'greaterThan',
        'lessThan',
        'greaterCarry',
        'greaterBurn',
        'greaterBuyback',
        'lessCarry',
        'lessBurn',
        'lessBuyback',
      ]);
      inlineRule = [
        'انتقال عمومی مرخصی',
        String(year),
        ...[
          'greaterThan',
          'greaterCarry',
          'greaterBurn',
          'greaterBuyback',
          'lessCarry',
          'lessBurn',
          'lessBuyback',
          'lessThan',
        ].map((field) => validate.text(transfer[field], field, 12)),
      ];
      validateCompletionValues(
        'time.leaveTransferRules',
        getHrResource('time', 'leaveTransferRules')!.columns,
        inlineRule,
      );
    }
    if ((inlineRule || input.ruleId) && year === 1600)
      throw new BadRequestException('سال مقصد خارج از محدوده مجاز است.');
    return this.command(
      actor,
      key,
      { operation: 'leave.minutes', input },
      async (tx) => {
        const ids: string[] = [];
        const inlineRules = new Map<string, RecordRow>();
        for (const id of [...employeeIds].sort()) {
          const employee = await this.employee(tx, validate.uuid(id), actor);
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${employee.id + ':minute-leave'}, 0))::text`;
          if (input.ruleId || inlineRule) {
            let rule = inlineRules.get(employee.branchId);
            if (!rule && inlineRule) {
              rule = await tx.hrRecord.create({
                data: {
                  branchId: employee.branchId,
                  section: 'time',
                  tab: 'leaveTransferRules',
                  code: `HR-TRANSFER-${randomUUID()}`,
                  values: inlineRule,
                  data: {},
                  status: 'فعال',
                },
              });
              inlineRules.set(employee.branchId, rule);
              await this.audit(
                tx,
                actor,
                { branchId: employee.branchId, recordId: rule.id },
                'leave.transfer.configure',
                { year },
                1,
              );
            }
            rule ??= await this.record(tx, validate.uuid(input.ruleId), actor);
            if (
              rule.branchId !== employee.branchId ||
              rule.section !== 'time' ||
              rule.tab !== 'leaveTransferRules' ||
              rule.status !== 'فعال' ||
              Number((rule.values as string[])[1]) !== year
            )
              throw new BadRequestException(
                'قاعده انتقال فعال و هم‌شعبه برای سال انتخابی لازم است.',
              );
            const applied = await tx.hrRecord.findMany({
              where: {
                employeeId: employee.id,
                section: 'time',
                tab: 'minuteLedger',
                parentId: rule.id,
                deletedAt: null,
              },
            });
            if (applied.length)
              throw new ConflictException(
                'این قاعده برای کارمند قبلاً اجرا شده است.',
              );
            const balance = await this.minuteBalance(
              tx,
              employee.id,
              year,
              type,
            );
            if (inlineRule && balance === 0)
              throw new ConflictException('مانده صفر قابل انتقال نیست.');
            if (balance < 0)
              throw new ConflictException('مانده منفی قابل انتقال نیست.');
            const split = transferSplit(balance, rule.values as string[]);
            for (const [action, amount] of [
              ['انتقال خروجی', split.carry],
              ['سوخت', split.burn],
              ['بازخرید', split.buyback],
            ] as const)
              if (amount)
                ids.push(
                  (
                    await this.minuteEntry(
                      tx,
                      employee,
                      year,
                      12,
                      type,
                      -amount,
                      action,
                      rule.id,
                      actor,
                    )
                  ).id,
                );
            if (split.carry)
              ids.push(
                (
                  await this.minuteEntry(
                    tx,
                    employee,
                    year + 1,
                    1,
                    type,
                    split.carry,
                    'انتقال ورودی',
                    rule.id,
                    actor,
                  )
                ).id,
              );
          } else {
            const amount = durationMinutes(input.duration);
            if (!amount)
              throw new BadRequestException('سهمیه باید بیشتر از صفر باشد.');
            if (
              !Array.isArray(input.months) ||
              !input.months.length ||
              input.months.length > 12 ||
              input.months.some(
                (m) => !Number.isInteger(m) || m < 1 || m > 12,
              ) ||
              new Set(input.months).size !== input.months.length
            )
              throw new BadRequestException(
                'ماه‌های معتبر و یکتا انتخاب کنید.',
              );
            for (const month of input.months as number[])
              ids.push(
                (
                  await this.minuteEntry(
                    tx,
                    employee,
                    year,
                    month,
                    type,
                    amount,
                    'تخصیص',
                    null,
                    actor,
                  )
                ).id,
              );
          }
        }
        return { ids };
      },
    );
  }
  async attendanceReportData(
    query: Record<string, unknown>,
    actor: AuthenticatedActor,
  ) {
    validate.object(query, ['from', 'to']);
    this.readable(actor);
    const from = query.from
      ? validate.isoDate(query.from).toISOString().slice(0, 10)
      : '';
    const to = query.to
      ? validate.isoDate(query.to).toISOString().slice(0, 10)
      : '';
    if (from && to && from > to)
      throw new BadRequestException('پایان باید پس از شروع باشد.');
    return this.database.client.$transaction(
      async (tx) => {
        const employees = await tx.hrEmployee.findMany({
          where: this.employeeScope(actor),
          take: 10001,
          orderBy: [{ personnelCode: 'asc' }, { id: 'asc' }],
        });
        if (employees.length > 10000)
          throw new ConflictException('فهرست پرسنل بیش از حد مجاز است.');
        const scope: Prisma.HrRecordWhereInput = {
          AND: [
            this.recordScope(actor),
            {
              OR: [
                { employeeId: null },
                { employee: this.employeeScope(actor) },
              ],
            },
          ],
        };
        const eventSources = [
          ['time', 'attendance'],
          ['time', 'checkins'],
          ['time', 'leave'],
          ['time', 'remote'],
          ['time', 'overtime'],
          ['time', 'mission'],
          ['requests', 'leave'],
          ['requests', 'radanLeave'],
          ['requests', 'radanMission'],
          ['expenses', 'mission'],
        ];
        const eventFilters: Prisma.HrRecordWhereInput[] = eventSources.map(
          ([section, tab]) => {
            const columns = getHrResource(section!, tab!)!.columns;
            const startIndex = columns.findIndex((label) =>
              [
                'از تاریخ',
                'تاریخ رفت',
                'تاریخ کارکرد',
                'تاریخ تردد',
                'تاریخ',
              ].includes(label),
            );
            const endLabel = ['تا تاریخ', 'تاریخ برگشت'].find((label) =>
              columns.includes(label),
            );
            const endIndex = endLabel ? columns.indexOf(endLabel) : startIndex;
            const dates: Prisma.HrRecordWhereInput[] = [];
            if (from)
              dates.push(
                endIndex >= 0
                  ? { values: { path: [String(endIndex)], gte: from } }
                  : { effectiveAt: { gte: new Date(from) } },
              );
            if (to)
              dates.push(
                startIndex >= 0
                  ? { values: { path: [String(startIndex)], lte: to } }
                  : { effectiveAt: { lte: new Date(to) } },
              );
            return { section: section!, tab: tab!, AND: dates };
          },
        );
        const [operational, references] = await Promise.all([
          tx.hrRecord.findMany({
            where: { AND: [scope, { OR: eventFilters }] },
            take: 100001,
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          }),
          tx.hrRecord.findMany({
            where: {
              AND: [scope],
              OR: [
                {
                  section: 'time',
                  tab: {
                    in: [
                      'shift',
                      'calculationSettings',
                      'workingHours',
                      'leavePolicies',
                      'biometric',
                    ],
                  },
                },
                {
                  section: 'requests',
                  tab: { in: ['patterns', 'patternAssignments'] },
                },
                { section: 'contracts', tab: 'active' },
                {
                  section: 'organization',
                  tab: { in: ['groups', 'groupMembers'] },
                },
              ],
            },
            take: 50001,
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          }),
        ]);
        if (operational.length > 100000 || references.length > 50000)
          throw new ConflictException('حجم گزارش بیش از حد مجاز است.');
        return {
          employees: employees.map((employee) => this.employeeDto(employee)),
          records: await this.recordDtos(attendanceForUse(operational), actor),
          references: await this.recordDtos(references, actor),
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: 10000,
        timeout: 30000,
      },
    );
  }
  async leavePersonnel(actor: AuthenticatedActor) {
    const items = await this.database.client.hrEmployee.findMany({
      where: this.employeeScope(actor),
      take: 10001,
      orderBy: [{ personnelCode: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
        personnelCode: true,
        unit: true,
        branchId: true,
      },
    });
    if (items.length > 10000)
      throw new ConflictException('فهرست پرسنل بیش از حد مجاز است.');
    return { items };
  }
  async leaveReport(query: Record<string, unknown>, actor: AuthenticatedActor) {
    validate.object(query, ['employeeIds', 'year']);
    this.readable(actor);
    const year = jalaliYear(query.year);
    const ids = validate
      .text(query.employeeIds, 'پرسنل', 3700)
      .split(',')
      .map((id) => validate.uuid(id).toLowerCase());
    if (!ids.length || ids.length > 100 || new Set(ids).size !== ids.length)
      throw new BadRequestException('یک تا صد کارمند یکتا انتخاب کنید.');
    return this.database.client.$transaction(
      async (tx) => {
        const employees = await tx.hrEmployee.findMany({
          where: { AND: [this.employeeScope(actor), { id: { in: ids } }] },
          select: { id: true, name: true, personnelCode: true },
        });
        if (employees.length !== ids.length)
          throw new NotFoundException('پرسنل انتخاب‌شده در دسترس نیست.');
        const records = await tx.hrRecord.findMany({
          where: {
            AND: [
              this.recordScope(actor),
              { employee: this.employeeScope(actor) },
            ],
            employeeId: { in: ids },
            section: 'time',
            tab: 'minuteLedger',
            status: 'تأییدشده',
            deletedAt: null,
          },
          take: 100001,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        if (records.length > 100000)
          throw new ConflictException('حجم گزارش بیش از حد مجاز است.');
        const selected = records.filter(
          (row) => Number((row.values as string[])[1]) === year,
        );
        return {
          year,
          items: employees.map((employee) => ({
            ...employee,
            balanceMinutes: selected
              .filter((row) => row.employeeId === employee.id)
              .reduce(
                (sum, row) => sum + Number((row.values as string[])[5]),
                0,
              ),
          })),
          records: await this.recordDtos(selected, actor),
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: 10000,
        timeout: 30000,
      },
    );
  }
  async minuteCardex(
    query: Record<string, unknown>,
    actor: AuthenticatedActor,
  ) {
    validate.object(query, ['employeeId', 'year']);
    const employee = await this.employee(
      this.database.client,
      validate.uuid(query.employeeId),
      actor,
    );
    const year = jalaliYear(query.year);
    const rows = await this.database.client.hrRecord.findMany({
      where: {
        employeeId: employee.id,
        branchId: employee.branchId,
        section: 'time',
        tab: 'minuteLedger',
        deletedAt: null,
        status: 'تأییدشده',
        AND: [this.recordScope(actor)],
      },
      take: 10001,
      orderBy: { createdAt: 'asc' },
    });
    if (rows.length > 10000)
      throw new ConflictException('حجم کاردکس بیش از حد مجاز است.');
    const selected = rows.filter(
      (r) => Number((r.values as string[])[1]) === year,
    );
    return {
      year,
      employeeId: employee.id,
      items: await this.recordDtos(selected, actor),
      balanceMinutes: selected.reduce(
        (sum, r) => sum + Number((r.values as string[])[5]),
        0,
      ),
    };
  }
  async backup(actor: AuthenticatedActor) {
    this.require(actor, 'hr.manage');
    this.require(actor, 'hr.sensitive');
    this.require(actor, 'hr.audit');
    return this.transaction(async (tx) => {
      const [employees, records, ledger] = await Promise.all([
        tx.hrEmployee.findMany({
          where: this.employeeScope(actor),
          take: 10001,
        }),
        tx.hrRecord.findMany({ where: this.recordScope(actor), take: 50001 }),
        tx.hrLeaveEntry.findMany({
          where: { employee: this.employeeScope(actor) },
          take: 50001,
        }),
      ]);
      if (
        employees.length > 10000 ||
        records.length > 50000 ||
        ledger.length > 50000
      )
        throw new ConflictException('حجم پشتیبان نیازمند عملیات زیرساخت است.');
      const snapshot = {
        format: 'nora-hr-backup-v1',
        createdAt: new Date().toISOString(),
        branchIds: actor.branchIds,
        employees,
        records,
        ledger,
      };
      await this.audit(
        tx,
        actor,
        { branchId: this.branch(actor) },
        'backup.export',
        { employees: employees.length, records: records.length },
        1,
      );
      return snapshot;
    });
  }

  async importPayslips(
    file: { buffer: Buffer; originalname: string } | undefined,
    body: unknown,
    key: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'hr.manage');
    this.require(actor, 'hr.sensitive');
    if (!file) throw new BadRequestException('فایل اکسل را انتخاب کنید.');
    const input = validate.object(body, ['branchId', 'year', 'month']);
    const branchId = this.branch(actor, input.branchId),
      year = jalaliYear(input.year),
      month = Number(input.month);
    if (!Number.isInteger(month) || month < 1 || month > 12)
      throw new BadRequestException('ماه معتبر نیست.');
    const [headerRow, ...rows] = readPayslipWorkbook(
      file.buffer,
      file.originalname,
    );
    const headers = headerRow
      ? Array.from(headerRow, (header) => String(header ?? '').trim())
      : undefined;
    if (headers?.[0]?.toLowerCase() === 'personnel code')
      headers[0] = 'کد پرسنلی';
    if (
      !headers ||
      headers[0] !== 'کد پرسنلی' ||
      headers.length < 2 ||
      new Set(headers).size !== headers.length ||
      headers.some((h) => !h?.trim() || h.length > 160)
    )
      throw new BadRequestException(
        'ستون اول باید کد پرسنلی باشد و عنوان ستون‌ها یکتا باشد.',
      );
    const actual = rows.filter((row) => row.some((value) => value?.trim()));
    if (
      !actual.length ||
      actual.length > 1000 ||
      new Set(actual.map((row) => row[0])).size !== actual.length
    )
      throw new BadRequestException('ردیف خالی، تکراری یا بیش از حد مجاز است.');
    const hash = createHash('sha256').update(file.buffer).digest('hex');
    return this.command(
      actor,
      key,
      { operation: 'payslips.import', input, hash },
      async (tx) => {
        const employees = await tx.hrEmployee.findMany({
          where: {
            branchId,
            deletedAt: null,
            personnelCode: { in: actual.map((row) => row[0]!) },
          },
        });
        const ids: string[] = [];
        for (const row of actual) {
          const employee = employees.find((e) => e.personnelCode === row[0]);
          if (
            !employee ||
            row.length > headers.length ||
            row.some(
              (cell) => cell && (cell.length > 500 || /^[=+@]/.test(cell)),
            )
          )
            throw new BadRequestException(
              'کد پرسنلی یا مقدار ردیف معتبر نیست.',
            );
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${employee.id + ':payslip:' + year + ':' + month}, 0))::text`;
          const previous = await tx.hrRecord.findMany({
            where: {
              employeeId: employee.id,
              section: 'payroll',
              tab: 'importedPayslips',
              deletedAt: null,
            },
          });
          if (
            previous.some((r) => {
              const v = r.values as string[];
              return Number(v[1]) === year && Number(v[2]) === month;
            })
          )
            throw new ConflictException(
              'فیش این دوره قبلاً وارد شده است؛ بازنویسی مجاز نیست.',
            );
          for (let i = 1; i < headers.length; i++) {
            const record = await tx.hrRecord.create({
              data: {
                branchId,
                employeeId: employee.id,
                section: 'payroll',
                tab: 'importedPayslips',
                code: `HR-SLIP-${randomUUID().slice(0, 16)}`,
                values: [
                  employee.name,
                  String(year),
                  String(month),
                  headers[i]!,
                  row[i] ?? '',
                ],
                status: 'ثبت‌شده',
                appliedAt: new Date(),
              },
            });
            ids.push(record.id);
          }
        }
        await this.audit(
          tx,
          actor,
          { branchId },
          'payslips.import',
          { year, month, count: actual.length, hash },
          1,
        );
        return { ids, employees: actual.length };
      },
    );
  }

  async saveTemplateCalendar(
    id: string,
    body: unknown,
    key: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'hr.manage');
    const input = validate.object(body, [
      'version',
      'dates',
      'workingHoursId',
      'remove',
    ]);
    const version = validate.version(input.version);
    if (
      !Array.isArray(input.dates) ||
      !input.dates.length ||
      input.dates.length > 366 ||
      new Set(input.dates).size !== input.dates.length ||
      (input.remove !== undefined && typeof input.remove !== 'boolean')
    )
      throw new BadRequestException('روزهای تقویم معتبر نیستند.');
    const dates = input.dates.map((d) =>
      validate.isoDate(d).toISOString().slice(0, 10),
    );
    return this.command(
      actor,
      key,
      { operation: 'shift.calendar', id, input },
      async (tx) => {
        const template = await this.record(tx, id, actor);
        if (
          template.section !== 'time' ||
          template.tab !== 'shiftTemplates' ||
          template.version !== version
        )
          throw new ConflictException('نسخه شیفت تعریف‌شده تغییر کرده است.');
        let values: string[] = [];
        if (!input.remove) {
          const hours = await this.record(
            tx,
            validate.uuid(input.workingHoursId),
            actor,
          );
          if (
            hours.branchId !== template.branchId ||
            hours.section !== 'time' ||
            hours.tab !== 'workingHours' ||
            hours.status !== 'فعال'
          )
            throw new BadRequestException(
              'ساعت کاری فعال همان شعبه انتخاب کنید.',
            );
          values = (hours.values as string[]).slice(2, 8);
        }
        const existing = await tx.hrRecord.findMany({
          where: {
            parentId: id,
            section: 'time',
            tab: 'templateDays',
            deletedAt: null,
          },
          take: 1101,
        });
        if (existing.length > 1100)
          throw new ConflictException('تقویم بیش از حد مجاز است.');
        for (const date of dates) {
          const previous = existing.find(
            (r) => (r.values as string[])[0] === date,
          );
          if (input.remove) {
            if (previous)
              await tx.hrRecord.update({
                where: { id: previous.id },
                data: { deletedAt: new Date(), version: { increment: 1 } },
              });
          } else if (previous)
            await tx.hrRecord.update({
              where: { id: previous.id },
              data: {
                values: [date, ...values],
                status: 'فعال',
                version: { increment: 1 },
              },
            });
          else
            await tx.hrRecord.create({
              data: {
                branchId: template.branchId,
                parentId: id,
                section: 'time',
                tab: 'templateDays',
                code: `HR-DAY-${randomUUID().slice(0, 16)}`,
                values: [date, ...values],
                status: 'فعال',
                effectiveAt: validate.isoDate(date),
              },
            });
        }
        await tx.hrRecord.update({
          where: { id },
          data: { version: { increment: 1 } },
        });
        await this.audit(
          tx,
          actor,
          { branchId: template.branchId, recordId: id },
          'shift.calendar',
          {
            dates,
            remove: Boolean(input.remove),
            workingHoursId: input.workingHoursId,
          },
          version + 1,
        );
        return { id, version: version + 1 };
      },
    );
  }
  async assignTemplate(
    id: string,
    body: unknown,
    key: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'hr.manage');
    const input = validate.object(body, ['positionIds', 'from', 'to']);
    const from = validate.isoDate(input.from).toISOString().slice(0, 10),
      to = validate.isoDate(input.to).toISOString().slice(0, 10);
    if (
      to < from ||
      Date.parse(to) - Date.parse(from) > 366 * 86400000 ||
      !Array.isArray(input.positionIds) ||
      !input.positionIds.length ||
      input.positionIds.length > 100
    )
      throw new BadRequestException(
        'بازه و جایگاه‌های سازمانی معتبر انتخاب کنید.',
      );
    const result = await this.command(
      actor,
      key,
      { operation: 'shift.assign-template', id, input },
      async (tx) => {
        const template = await this.record(tx, id, actor);
        if (
          template.section !== 'time' ||
          template.tab !== 'shiftTemplates' ||
          template.status !== 'فعال'
        )
          throw new BadRequestException('شیفت تعریف‌شده فعال انتخاب کنید.');
        const selected = await Promise.all(
          (input.positionIds as unknown[]).map((position) =>
            this.record(tx, validate.uuid(position), actor),
          ),
        );
        if (
          selected.some(
            (p) =>
              p.branchId !== template.branchId ||
              p.section !== 'organization' ||
              p.tab !== 'positions' ||
              p.status !== 'فعال',
          )
        )
          throw new BadRequestException('جایگاه فعال همان شعبه انتخاب کنید.');
        const people = await tx.hrEmployee.findMany({
          where: {
            branchId: template.branchId,
            status: 'فعال',
            deletedAt: null,
          },
        });
        const employees = people.filter((e) =>
          selected.some((p) => {
            const v = p.values as string[];
            const company = (p.data as HrWorkflowData).organizationBranchId;
            return (
              e.position === v[0] &&
              e.unit === v[2] &&
              (!company || company === e.organizationBranchId)
            );
          }),
        );
        if (!employees.length || employees.length > 500)
          throw new BadRequestException(
            'کارمند فعال متناظر با جایگاه‌ها یافت نشد یا تعداد بیش از حد مجاز است.',
          );
        const ids: string[] = [];
        for (const employee of employees) {
          const conflicts = await tx.hrRecord.findMany({
            where: {
              employeeId: employee.id,
              section: 'time',
              tab: 'shift',
              status: 'فعال',
              deletedAt: null,
            },
          });
          if (
            conflicts.some((r) => {
              const v = r.values as string[];
              return v[7]! <= to && v[8]! >= from;
            })
          )
            throw new ConflictException(
              'کارمند در بازه انتخابی شیفت فعال دارد.',
            );
          const data: HrWorkflowData = {};
          const schema = getHrResource('time', 'shift')!;
          const values = await this.values(
            tx,
            schema,
            [
              (template.values as string[])[0]!,
              '',
              '',
              '0',
              '0',
              '',
              '',
              from,
              to,
            ],
            employee,
            template.branchId,
            data,
            template.id,
          );
          const row = await tx.hrRecord.create({
            data: {
              branchId: template.branchId,
              employeeId: employee.id,
              parentId: template.id,
              section: 'time',
              tab: 'shift',
              code: `HR-SHF-${randomUUID().slice(0, 16)}`,
              values,
              data: json(data),
              status: 'فعال',
              effectiveAt: validate.isoDate(from),
            },
          });
          ids.push(row.id);
          await this.audit(
            tx,
            actor,
            {
              branchId: template.branchId,
              employeeId: employee.id,
              recordId: row.id,
            },
            'shift.assign-template',
            { from, to, templateId: id },
            1,
          );
        }
        return { ids };
      },
    );
    const template = await this.record(this.database.client, id, actor);
    await this.refreshAttendance(template.branchId, actor);
    return result;
  }

  private async setEmployeeGroup(
    tx: Tx,
    employee: Employee,
    id: unknown,
    actor: AuthenticatedActor,
  ) {
    if (id !== null && id !== '') {
      const group = await this.record(tx, validate.uuid(id), actor);
      if (
        group.branchId !== employee.branchId ||
        group.section !== 'organization' ||
        group.tab !== 'groups' ||
        group.status !== 'فعال'
      )
        throw new BadRequestException('گروه فعال همان شعبه را انتخاب کنید.');
    }
    await tx.hrRecord.updateMany({
      where: {
        employeeId: employee.id,
        section: 'organization',
        tab: 'groupMembers',
        status: 'فعال',
        deletedAt: null,
      },
      data: { status: 'غیرفعال', version: { increment: 1 } },
    });
    if (id)
      await tx.hrRecord.create({
        data: {
          branchId: employee.branchId,
          employeeId: employee.id,
          parentId: String(id),
          section: 'organization',
          tab: 'groupMembers',
          code: `HR-GRP-${randomUUID().slice(0, 16)}`,
          values: [employee.name],
          status: 'فعال',
        },
      });
  }
  private async syncRadanReviewers(
    tx: Tx,
    request: RecordRow,
    data: HrWorkflowData,
  ) {
    await tx.hrRecord.updateMany({
      where: {
        parentId: request.id,
        section: 'requests',
        tab: 'approvalAssignments',
        deletedAt: null,
      },
      data: { status: 'غیرفعال', version: { increment: 1 } },
    });
    if (!/انتظار|بررسی/.test(request.status)) return;
    const stage = data.approvalRoute?.[data.approvalStep ?? 0];
    if (!stage) return;
    const employee = await tx.hrEmployee.findFirst({
      where: {
        id: stage.employeeId,
        branchId: request.branchId,
        status: 'فعال',
        deletedAt: null,
      },
    });
    if (!employee)
      throw new ConflictException('تأییدکننده فعال در شعبه درخواست نیست.');
    await tx.hrRecord.create({
      data: {
        branchId: request.branchId,
        parentId: request.id,
        employeeId: employee.id,
        section: 'requests',
        tab: 'approvalAssignments',
        code: `HR-REV-${randomUUID().slice(0, 16)}`,
        values: [employee.name, String(stage.priority)],
        data: { senior: stage.senior },
        status: 'فعال',
      },
    });
  }
  private nameParts(
    input: Record<string, unknown>,
  ): [string, string] | undefined {
    if (input.firstName === undefined && input.lastName === undefined) return;
    const parts: [string, string] = [
      validate.text(input.firstName, 'نام', 80),
      validate.text(input.lastName, 'نام خانوادگی', 100),
    ];
    validate.text(parts.join(' '), 'نام', 160);
    if (
      input.name !== undefined &&
      validate.text(input.name, 'نام', 160) !== parts.join(' ')
    )
      throw new BadRequestException(
        'نام و نام خانوادگی با نام پرونده یکسان نیست.',
      );
    return parts;
  }
  private async syncIdentityNames(
    tx: Tx,
    employee: Employee,
    name: string,
    parts: [string, string] | undefined,
    actor: AuthenticatedActor,
  ) {
    const record = await tx.hrRecord.findFirst({
      where: {
        employeeId: employee.id,
        branchId: employee.branchId,
        section: 'employee',
        tab: 'identity',
        deletedAt: null,
      },
    });
    if (!record) return;
    const context = `${record.branchId}:${employee.id}:employee.identity`;
    const values = revealHrValues(record.data, context);
    const split = name.split(' ');
    const first =
      parts?.[0] ?? (name.startsWith(values[0] + ' ') ? values[0]! : split[0]!);
    const last = parts?.[1] ?? name.slice(first.length).trim();
    if (values[0] === first && values[1] === last) return;
    validate.text(first, 'نام', 80);
    validate.text(last, 'نام خانوادگی', 100);
    values[0] = first;
    values[1] = last;
    const changed = await tx.hrRecord.updateMany({
      where: { id: record.id, version: record.version, deletedAt: null },
      data: {
        data: json({
          ...publicHrData(record.data),
          ...protectHrValues(values, context),
        }),
        version: { increment: 1 },
      },
    });
    if (changed.count !== 1)
      throw new ConflictException('نسخه رکورد تغییر کرده است.');
    await this.audit(
      tx,
      actor,
      {
        branchId: employee.branchId,
        employeeId: employee.id,
        recordId: record.id,
      },
      'employee.identity.name',
      { fields: ['نام', 'نام خانوادگی'] },
      record.version + 1,
    );
  }
  private devicePassword(
    value: unknown,
    schema: HrResourceDefinition,
    actor: AuthenticatedActor,
  ) {
    if (value === undefined) return;
    if (schema.key !== 'time.biometric')
      throw new BadRequestException('فیلد ناشناخته در درخواست وجود دارد.');
    const input = validate.object(value, ['networkPassword']);
    if (input.networkPassword === undefined || input.networkPassword === '')
      return;
    this.require(actor, 'hr.sensitive');
    if (
      typeof input.networkPassword !== 'string' ||
      input.networkPassword.length > 500 ||
      input.networkPassword.includes(String.fromCharCode(0))
    )
      throw new BadRequestException('رمز عبور شبکه معتبر نیست.');
    return input.networkPassword;
  }
}
