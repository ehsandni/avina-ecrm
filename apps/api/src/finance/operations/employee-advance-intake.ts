import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  EmployeeAdvancePaymentRequestV1,
} from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { financeSalesStaff } from '../../hr/finance-sales-staff.public';
import type { HrWorkbenchRequestUnits } from '../../hr/hr-workbench-request-units';
import { text, uuid } from '../accounting/accounting.validation';
import {
  advanceUtc,
  EMPLOYEE_ADVANCE_KIND,
  projectEmployeeAdvanceResult,
} from './employee-advance-result';

/**
 * Server-only producer port. Its owner locks and reads the approved WORKBENCH_ADVANCE
 * and its unique forwarding event from the same transaction. Never implement from a DTO.
 */
export interface EmployeeAdvanceApprovalSource {
  readApproved(
    tx: Prisma.TransactionClient,
    requestId: string,
  ): Promise<EmployeeAdvancePaymentRequestV1 | null>;
}

export function validateAdvanceApproval(
  source: EmployeeAdvancePaymentRequestV1 | null,
  requestId: string,
  actor: AuthenticatedActor,
  companyId: string,
) {
  if (
    !source ||
    source.status !== 'APPROVED' ||
    source.requestId !== requestId ||
    source.deliveryKey !== 'advance-finance:' + requestId ||
    source.approvedByUserId !== actor.userId ||
    source.requesterUserId === actor.userId ||
    source.companyId !== companyId ||
    !actor.branchIds.includes(source.branchId)
  )
    throw new ForbiddenException();
  for (const id of [
    requestId,
    source.employeeId,
    source.requesterUserId,
    source.companyId,
    source.branchId,
    source.organizationUnitId,
    source.approvedByUserId,
  ])
    uuid(id);
  const requestedAt = advanceUtc(source.requestedAt);
  const approvedAt = advanceUtc(source.approvedAt);
  if (
    requestedAt > approvedAt ||
    approvedAt.getTime() > Date.now() ||
    !Number.isInteger(source.sourceVersion) ||
    source.sourceVersion < 1 ||
    source.sourceVersion > 2147483647 ||
    source.currencyCode !== 'IRR' ||
    ![source.approvedAmount, source.requestedAmount].every(
      (value) => typeof value === 'string' && /^[1-9]\d{0,17}$/.test(value),
    ) ||
    BigInt(source.approvedAmount) > BigInt(source.requestedAmount)
  )
    throw new BadRequestException('مشخصات تصمیم مالی معتبر نیست.');
  const approval = {
    requestId,
    employeeId: source.employeeId,
    requesterUserId: source.requesterUserId,
    companyId,
    branchId: source.branchId,
    organizationUnitId: source.organizationUnitId,
    sourceVersion: source.sourceVersion,
    requestedAmount: source.requestedAmount,
    approvedAmount: source.approvedAmount,
    currencyCode: source.currencyCode,
    requestedAt,
    approvedAt,
    approvedByUserId: source.approvedByUserId,
    trackingNumber: text(source.trackingNumber, 32, true),
    branchName: text(source.branchName, 200, true),
    approvedByName: text(source.approvedByName, 200, true),
    description: text(source.description, 2000),
  };
  return {
    ...approval,
    // Source identity and approval content are stable even if a transport retries with a new key.
    fingerprint: createHash('sha256')
      .update(JSON.stringify(approval))
      .digest('hex'),
    idempotencyKey: text(source.idempotencyKey, 160, true),
  };
}

export async function receiveApprovedAdvance(
  tx: Prisma.TransactionClient,
  requestId: string,
  reader: EmployeeAdvanceApprovalSource,
  actor: AuthenticatedActor,
  company: { id: string; title: string },
  units: HrWorkbenchRequestUnits,
) {
  const source = validateAdvanceApproval(
    await reader.readApproved(tx, requestId),
    requestId,
    actor,
    company.id,
  );
  const {
    branchId,
    requesterUserId,
    organizationUnitId,
    fingerprint,
    idempotencyKey,
  } = source;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'advance-ticket:' + requestId},0))::text`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'advance-delivery:' + idempotencyKey},0))::text`;
  const previous = await tx.financeEmployeeAdvance.findMany({
    where: { OR: [{ workbenchRequestId: requestId }, { idempotencyKey }] },
    include: { request: { include: { revisions: { where: { version: 1 } } } } },
    take: 2,
  });
  if (previous.length) {
    const link = previous[0]!;
    if (
      previous.length !== 1 ||
      link.workbenchRequestId !== requestId ||
      link.request.createFingerprint !== fingerprint ||
      !link.request.revisions[0]
    )
      throw new ConflictException('اطلاعات این ثبت متفاوت است.');
    return projectEmployeeAdvanceResult(
      { ...link.request, employeeAdvance: link },
      link.request.revisions[0],
    );
  }

  await units.lockEmployee(tx, requesterUserId, branchId);
  await units.lock(tx, organizationUnitId);
  const employees = (await units.members(branchId, tx)).filter(
    (item) => item.userId === requesterUserId,
  );
  const employee = employees[0];
  const matchingUnits = (await units.list(branchId, tx)).filter(
    (item) => item.name === employee?.unit.trim(),
  );
  const unit = matchingUnits[0];
  const staffRows = await financeSalesStaff(tx, [requesterUserId], [branchId]);
  const staff = staffRows[0];
  if (
    employees.length !== 1 ||
    !employee ||
    employee.id !== source.employeeId ||
    staffRows.length !== 1 ||
    !staff ||
    staff.id !== employee.id ||
    staff.userId !== requesterUserId ||
    staff.branchId !== branchId ||
    !staff.personnelCode.trim() ||
    !employee.name.trim() ||
    matchingUnits.length !== 1 ||
    !unit ||
    unit.id !== organizationUnitId
  )
    throw new ForbiddenException();
  const book = await tx.accountingBook.findUnique({
    where: {
      legalEntityId: company.id,
      branchId,
      active: true,
      allowsPosting: true,
    },
    select: { id: true },
  });
  if (!book)
    throw new ConflictException('دفتر و سال مالی معتبر شرکت را مشخص کنید.');
  await tx.$queryRaw`SELECT id FROM accounting_books WHERE id=${book.id}::uuid FOR SHARE`;
  const periods = await tx.accountingPeriod.findMany({
    where: {
      bookId: book.id,
      book: {
        active: true,
        allowsPosting: true,
        legalEntityId: company.id,
        branchId,
      },
      isDefault: true,
      status: 'OPEN',
      fiscalYear: { active: true },
    },
    select: { id: true },
    take: 2,
  });
  if (periods.length !== 1)
    throw new ConflictException('دفتر و سال مالی معتبر شرکت را مشخص کنید.');

  const id = randomUUID();
  await tx.$queryRaw`SELECT set_config('rubi.employee_advance','on',true)`;
  const request = await tx.financeOperationalRequest.create({
    data: {
      id,
      kind: EMPLOYEE_ADVANCE_KIND,
      requesterId: requesterUserId,
      payrollEmployeeId: employee.id,
      branchId,
      fiscalPeriodId: periods[0]!.id,
      title: 'مساعده کارکنان',
      party: employee.name,
      description: source.description,
      reference: source.trackingNumber,
      amount: source.approvedAmount,
      currencyCode: source.currencyCode,
      dueAt: source.approvedAt,
      status: 'NEW',
      sourceVersion: source.sourceVersion,
      createFingerprint: fingerprint,
    },
  });
  const employeeAdvance = await tx.financeEmployeeAdvance.create({
    data: {
      requestId: id,
      workbenchRequestId: requestId,
      idempotencyKey,
      companyId: company.id,
      companyName: company.title,
      branchName: source.branchName,
      organizationUnitId,
      unitName: unit.name,
      personnelCode: staff.personnelCode,
      requestedAmount: source.requestedAmount,
      requestedAt: source.requestedAt,
      approvedAt: source.approvedAt,
      approvedByUserId: actor.userId,
      approvedByName: source.approvedByName,
    },
  });
  const revision = await tx.financeOperationalRevision.create({
    data: {
      id: randomUUID(),
      requestId: id,
      version: 1,
      action: 'CREATE',
      toStatus: 'NEW',
      actorId: actor.userId,
      reason: 'مساعده کارکنان',
      fingerprint,
      remainingAmount: source.approvedAmount,
      snapshot: {
        sourceId: requestId,
        sourceVersion: source.sourceVersion,
        bookId: book.id,
        branchId,
      },
    },
  });
  await tx.auditEvent.create({
    data: {
      actorUserId: actor.userId,
      action: 'FINANCE_EMPLOYEE_ADVANCE_RECEIVED',
      entityType: 'finance_employee_advance',
      entityId: id,
      outcome: 'SUCCESS',
      metadata: { requestId, branchId, bookId: book.id, eventId: revision.id },
    },
  });
  return projectEmployeeAdvanceResult(
    { ...request, employeeAdvance },
    revision,
  );
}
