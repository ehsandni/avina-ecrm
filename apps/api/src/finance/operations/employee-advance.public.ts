import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  EmployeeAdvanceMonthlyTotalV1,
  EmployeeAdvanceOwnStatusV1,
  EmployeeAdvancePaymentResultV1,
  EmployeeAdvanceScopeV1,
} from '@nora/contracts';
import { DatabaseService } from '../../database/database.service';
import { HrWorkbenchRequestUnits } from '../../hr/hr-workbench-request-units';
import { AccountingCompanyScope } from '../accounting/accounting-company-scope';
import { uuid } from '../accounting/accounting.validation';
import {
  receiveApprovedAdvance,
  type EmployeeAdvanceApprovalSource,
} from './employee-advance-intake';
import {
  advanceMonthRange,
  advanceUtc,
  EMPLOYEE_ADVANCE_KIND,
  projectEmployeeAdvanceResult,
} from './employee-advance-result';

export type { EmployeeAdvanceApprovalSource } from './employee-advance-intake';
export {
  EMPLOYEE_ADVANCE_KIND,
  projectEmployeeAdvanceResult,
} from './employee-advance-result';

function privileged(actor: AuthenticatedActor) {
  const has = (permission: string) =>
    actor.permissions.some((p) => p === permission);
  return (
    has('finance.read') ||
    (has('hr.sensitive') && (has('hr.read') || has('hr.manage')))
  );
}

/** Internal module boundary. No endpoint accepts approval evidence or an actor from a client. */
@Injectable()
export class FinanceEmployeeAdvancePublicService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AccountingCompanyScope)
    private readonly companies: AccountingCompanyScope,
    @Inject(HrWorkbenchRequestUnits)
    private readonly units: HrWorkbenchRequestUnits,
  ) {}

  private async company(actor: AuthenticatedActor) {
    const scope = await this.companies.current(actor, true);
    if (!scope.company || scope.isAggregate) throw new ForbiddenException();
    return scope.company;
  }

  async submitApprovedAdvance(
    requestId: string,
    source: EmployeeAdvanceApprovalSource,
    actor: AuthenticatedActor,
  ) {
    uuid(requestId);
    if (
      !actor.permissions.includes('hr.manage') ||
      !actor.permissions.includes('hr.approve')
    )
      throw new ForbiddenException();
    const company = await this.company(actor);
    return this.database.client.$transaction((tx) =>
      receiveApprovedAdvance(tx, requestId, source, actor, company, this.units),
    );
  }

  private async history(
    requestId: string,
    actor: AuthenticatedActor,
    afterVersion?: number,
  ) {
    uuid(requestId);
    const company = await this.company(actor);
    const request =
      await this.database.client.financeOperationalRequest.findFirst({
        where: {
          kind: EMPLOYEE_ADVANCE_KIND,
          branchId: { in: actor.branchIds },
          employeeAdvance: {
            workbenchRequestId: requestId,
            companyId: company.id,
          },
          ...(!privileged(actor) && { requesterId: actor.userId }),
        },
        include: {
          employeeAdvance: true,
          revisions: {
            ...(afterVersion === undefined
              ? { orderBy: { version: 'desc' as const }, take: 1 }
              : {
                  where: { version: { gt: afterVersion } },
                  orderBy: { version: 'asc' as const },
                }),
            include: { reversesPayment: true },
          },
        },
      });
    if (!request) throw new NotFoundException();
    return request.revisions.map((revision) =>
      projectEmployeeAdvanceResult(request, revision, revision.reversesPayment),
    );
  }

  async getAdvanceStatus(
    requestId: string,
    actor: AuthenticatedActor,
  ): Promise<EmployeeAdvancePaymentResultV1 | EmployeeAdvanceOwnStatusV1> {
    const [result] = await this.history(requestId, actor);
    if (!result) throw new NotFoundException();
    if (privileged(actor)) return result;
    return {
      requestId: result.requestId,
      approvedAmount: result.approvedAmount,
      currencyCode: result.currencyCode,
      paymentStatus: result.paymentStatus,
      workflowStatus: result.workflowStatus,
      paidAmount: result.paidAmount,
      cumulativePaidAmount: result.cumulativePaidAmount,
      ...(result.paidAt && { paidAt: result.paidAt }),
      ...(result.reversedAt && { reversedAt: result.reversedAt }),
      version: result.version,
    };
  }

  async listPaymentResults(
    requestId: string,
    afterVersion: number,
    actor: AuthenticatedActor,
  ) {
    if (!privileged(actor)) throw new ForbiddenException();
    if (
      !Number.isInteger(afterVersion) ||
      afterVersion < 0 ||
      afterVersion > 2147483647
    )
      throw new BadRequestException('مشخصات تصمیم مالی معتبر نیست.');
    return this.history(requestId, actor, afterVersion);
  }

  /** Replay money movements in the half-open UTC interval. Reversals carry the original payment ID. */
  async listEmployeePayments(
    input: EmployeeAdvanceScopeV1 & { from: string; to: string },
    actor: AuthenticatedActor,
  ): Promise<EmployeeAdvancePaymentResultV1[]> {
    if (!privileged(actor) || !actor.branchIds.includes(input.branchId))
      throw new ForbiddenException();
    uuid(input.employeeId);
    uuid(input.branchId);
    const company = await this.company(actor);
    if (company.id !== input.companyId) throw new ForbiddenException();
    const range = { gte: advanceUtc(input.from), lt: advanceUtc(input.to) };
    if (range.gte >= range.lt)
      throw new BadRequestException('بازه تاریخ معتبر نیست.');
    const rows = await this.database.client.financeOperationalRevision.findMany(
      {
        where: {
          request: {
            kind: EMPLOYEE_ADVANCE_KIND,
            branchId: input.branchId,
            payrollEmployeeId: input.employeeId,
            employeeAdvance: { companyId: company.id },
          },
          OR: [
            { action: 'PAY', transferAt: range },
            { action: 'REVERSE', createdAt: range },
          ],
        },
        include: {
          request: { include: { employeeAdvance: true } },
          reversesPayment: true,
        },
        orderBy: [
          { createdAt: 'asc' },
          { requestId: 'asc' },
          { version: 'asc' },
        ],
      },
    );
    return rows.map((row) =>
      projectEmployeeAdvanceResult(row.request, row, row.reversesPayment),
    );
  }

  async getMonthlyPaidTotal(
    input: EmployeeAdvanceScopeV1 & { period: string },
    actor: AuthenticatedActor,
  ): Promise<EmployeeAdvanceMonthlyTotalV1> {
    const rows = await this.listEmployeePayments(
      { ...input, ...advanceMonthRange(input.period) },
      actor,
    );
    let paid = 0n;
    let reversed = 0n;
    for (const row of rows) {
      if (row.paymentStatus === 'REVERSED') reversed += BigInt(row.paidAmount);
      else paid += BigInt(row.paidAmount);
    }
    return {
      employeeId: input.employeeId,
      branchId: input.branchId,
      companyId: input.companyId,
      period: input.period,
      currencyCode: 'IRR',
      paidAmount: paid.toString(),
      reversedAmount: reversed.toString(),
      netAmount: (paid - reversed).toString(),
    };
  }
}
