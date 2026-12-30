import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  WorkbenchLeaveInputV1,
  WorkbenchMissionV1,
  WorkbenchPolicyDraft,
  WorkbenchPolicyView,
  WorkbenchReviewStage,
} from '@nora/contracts';
import type { Prisma } from '@nora/database';
import type { HrService } from '../hr/hr.service';
import type { IamWorkbenchRequestDirectory } from '../iam/iam-workbench-request-directory';
import type { NotificationsService } from '../notifications/notifications.service';

type Tx = Prisma.TransactionClient;
type Event = Prisma.CustomerAffairsTimelineGetPayload<null>;
type Row = Prisma.CustomerAffairsTicketGetPayload<{
  include: { timeline: true };
}>;
type Plan = {
  kind: WorkbenchPolicyView['kind'];
  steps: Array<{ stage: WorkbenchReviewStage; name: string; userId: string }>;
  correction?: WorkbenchPolicyDraft['correction'];
  punchDigest?: string | undefined;
  allocations?: WorkbenchPolicyView['allocations'];
};
type Decision = { stage: WorkbenchReviewStage; reason: string };
export type Services = {
  hr: HrService;
  directory: IamWorkbenchRequestDirectory;
  notifications: NotificationsService;
};

export async function planRequest(
  deps: Services,
  tx: Tx,
  actor: AuthenticatedActor,
  branchId: string,
  draft: WorkbenchPolicyDraft,
) {
  const chain = await deps.directory.workPolicyChain(
    actor,
    branchId,
    actor.userId,
    draft.leave?.substituteUserId,
    tx,
  );
  const first = chain[0]!;
  const assignment = await deps.directory.resolve(
    tx,
    actor,
    branchId,
    first.unitId,
    first.userId,
  );
  const preview = await deps.hr.workPolicyPreview(
    tx,
    branchId,
    actor,
    draft,
    true,
  );
  const plan: Plan = {
    kind: draft.correction ? 'correction' : draft.mission ? 'mission' : 'leave',
    steps: chain.map(({ stage, userId, name }) => ({
      stage,
      userId,
      name: name.slice(0, 100),
    })),
    allocations: preview.allocations,
    correction: draft.correction,
    punchDigest: preview.punchDigest,
  };
  return { assignment, plan };
}

function parsePlan(timeline: Event[]) {
  const event = timeline.find((e) => e.type === 'WORKBENCH_POLICY');
  return event ? (JSON.parse(event.summary) as Plan) : undefined;
}

export function policyView(
  timeline: Event[] | undefined,
): WorkbenchPolicyView | undefined {
  if (!timeline) return;
  const plan = parsePlan(timeline);
  if (!plan) return;
  const cancel = timeline.find((e) => e.type === 'WORKBENCH_CANCEL');
  const expense = timeline.find((e) => e.type === 'WORKBENCH_EXPENSE_DECISION');
  const applied = timeline.find((e) => e.type === 'WORKBENCH_APPLIED');
  const decisions = timeline
    .filter((e) => e.type === 'WORKBENCH_DECISION')
    .map((e) => ({ ...e, decision: JSON.parse(e.summary) as Decision }));
  const stopped = !!cancel || decisions.some((e) => e.outcome !== 'APPROVED');
  return {
    kind: plan.kind,
    createdAt: timeline
      .find((e) => e.type === 'WORKBENCH_POLICY')!
      .occurredAt.toISOString(),
    ...(plan.correction ? { correction: plan.correction } : {}),
    ...(plan.allocations ? { allocations: plan.allocations } : {}),
    ...(cancel
      ? {
          cancellation: cancel.summary,
          cancelledAt: cancel.occurredAt.toISOString(),
        }
      : {}),
    ...(expense
      ? {
          expenseDecision: {
            at: expense.occurredAt.toISOString(),
            status: expense.outcome as
              'APPROVED' | 'REJECTED' | 'NEEDS_REVISION',
            reason: expense.summary,
          },
        }
      : {}),
    ...(applied ? { applied: applied.summary } : {}),
    stages: plan.steps.map(({ stage, name }, index) => {
      const decision = decisions.find((e) => e.decision.stage === stage);
      if (decision)
        return {
          stage,
          reviewer: name,
          status: decision.outcome as
            'APPROVED' | 'REJECTED' | 'NEEDS_REVISION',
          reason: decision.decision.reason,
          at: decision.occurredAt.toISOString(),
        };
      return {
        stage,
        reviewer: name,
        status: stopped
          ? 'CANCELLED'
          : index === decisions.length
            ? 'CURRENT'
            : 'WAITING',
      };
    }),
  };
}
export async function decidePolicy(
  deps: Services,
  tx: Tx,
  row: Row,
  actor: AuthenticatedActor,
  input: { version: number; status: string; reason?: string },
) {
  const { id, branchId, timeline, createdByUserId: sender } = row;
  const plan = parsePlan(timeline)!;
  const current = policyView(timeline)!.stages.findIndex(
    (s) => s.status === 'CURRENT',
  );
  const step = plan.steps[current];
  if (
    row.version !== input.version ||
    !step ||
    row.status !== 'NEW' ||
    timeline.some((e) => e.type === 'WORKBENCH_APPLIED')
  )
    throw new ConflictException('این مرحله قبلاً بررسی شده است.');
  if (
    actor.userId !== row.executionOwnerUserId ||
    actor.userId !== step.userId ||
    sender === actor.userId
  )
    throw new ForbiddenException();
  const ok = input.status === 'APPROVED';
  const reason = input.reason?.trim() ?? '';
  if (
    !['APPROVED', 'REJECTED', 'NEEDS_REVISION'].includes(input.status) ||
    (input.status === 'REJECTED' && !reason) ||
    reason.length > 500
  )
    throw new BadRequestException('برای رد درخواست، دلیل را بنویسید.');
  const read = <T>(type: string): T | undefined => {
    const item = timeline.find((e) => e.type === type);
    return item ? (JSON.parse(item.summary) as T) : undefined;
  };
  const draft = {
    leave: read<WorkbenchLeaveInputV1>('WORKBENCH_LEAVE'),
    mission: read<WorkbenchMissionV1>('WORKBENCH_MISSION'),
    correction: plan.correction,
  };
  const verified = await deps.directory.workPolicyChain(
    actor,
    branchId,
    sender,
    draft.leave?.substituteUserId,
    tx,
  );
  if (
    verified.length !== plan.steps.length ||
    verified.some(
      (s, i) =>
        s.userId !== plan.steps[i]?.userId || s.stage !== plan.steps[i]?.stage,
    )
  )
    throw new ConflictException(
      'مسئولان درخواست تغییر کرده‌اند. درخواست را لغو و با اطلاعات جدید ثبت کنید.',
    );
  const next = ok ? verified[current + 1] : undefined;
  const posting = ok && !next;
  if (next)
    await deps.directory.resolve(tx, actor, branchId, next.unitId, next.userId);
  const result = posting
    ? await deps.hr.applyWorkPolicy(
        tx,
        branchId,
        sender,
        id,
        draft,
        row.description,
        actor,
        plan.allocations,
        plan.punchDigest,
      )
    : undefined;
  const base = {
    ticketId: id,
    actorUserId: actor.userId,
    documentVersionIds: [],
  };
  await tx.customerAffairsTimeline.createMany({
    data: [
      {
        ...base,
        type: 'WORKBENCH_DECISION',
        outcome: input.status,
        summary: JSON.stringify({ stage: step.stage, reason }),
      },
      {
        ...base,
        type: next ? 'WORKBENCH_RECIPIENT_REVIEW' : 'WORKBENCH_HR_REVIEW',
        outcome: input.status,
        summary: reason || input.status,
      },
      ...(result
        ? [
            {
              ...base,
              type: 'WORKBENCH_APPLIED',
              outcome: 'APPROVED',
              summary: result.summary,
            },
          ]
        : []),
    ],
  });
  await tx.customerAffairsTicket.update({
    where: { id },
    data: {
      status: next ? 'NEW' : ok ? 'RESOLVED' : 'CANCELLED',
      resolutionOutcome: next ? null : 'WORKBENCH_HR:' + input.status,
      ...(next
        ? {
            executionOwnerUserId: next.userId,
            executionUnit: next.unit.slice(0, 80),
            nextAction: 'بررسی توسط ' + next.name,
          }
        : { resolvedAt: new Date() }),
      version: { increment: 1 },
      updatedByUserId: actor.userId,
    },
  });
  await tx.customerAffairsAuditEvent.create({
    data: {
      actorUserId: actor.userId,
      branchId,
      entityType: 'TICKET',
      entityId: id,
      action: 'WORKBENCH_DECISION',
      version: row.version + 1,
      beforeSnapshot: { stage: step.stage },
      afterSnapshot: {
        decision: input.status,
        next: next?.stage ?? null,
        recordId: result?.id ?? null,
      },
    },
  });
  await deps.notifications.createWithinTransaction(tx, {
    recipientUserIds: [sender, ...(next ? [next.userId] : [])],
    actorUserId: actor.userId,
    sourceModule: 'customer-affairs',
    eventType: 'ticket.updated',
    title: row.subject,
    message: next
      ? 'در انتظار بررسی ' + next.name
      : ok
        ? 'درخواست تأیید و در کارکرد ثبت شد.'
        : input.status === 'REJECTED'
          ? 'درخواست رد شد.'
          : 'درخواست نیاز به اصلاح و ثبت مجدد دارد.',
    entityType: 'customer-affairs-ticket',
    entityId: id,
    href: '/workbench?tab=requests&request=' + id,
  });
  return { branchId, leave: undefined, senderId: sender };
}

export function canWithdrawRequest(
  row: Pick<
    Row,
    'createdByUserId' | 'status' | 'category' | 'resolutionOutcome' | 'timeline'
  >,
  userId: string,
) {
  return (
    row.createdByUserId === userId &&
    ['NEW', 'IN_PROGRESS'].includes(row.status) &&
    !row.resolutionOutcome &&
    [
      'WORKBENCH_INTERNAL',
      'WORKBENCH_ADVANCE',
      'WORKBENCH_CORRECTION',
    ].includes(row.category) &&
    !row.timeline?.some(
      (e) =>
        [
          'WORKBENCH_APPLIED',
          'WORKBENCH_ADVANCE_FINANCE',
          'MISSION_FINANCE_SUBMITTED',
          'WORKBENCH_CANCEL',
        ].includes(e.type) ||
        (e.type === 'WORKBENCH_SUBSTITUTE' && e.outcome === 'REJECTED'),
    )
  );
}

export async function cancelPolicy(
  deps: Services,
  tx: Tx,
  row: Row,
  actor: AuthenticatedActor,
  version: number,
  reason: string,
) {
  const { id, branchId, createdByUserId: sender } = row;
  if (
    (!parsePlan(row.timeline) && !canWithdrawRequest(row, actor.userId)) ||
    row.version !== version ||
    !['NEW', 'IN_PROGRESS', 'RESOLVED'].includes(row.status) ||
    row.timeline.some((e) => e.type === 'MISSION_FINANCE_SUBMITTED')
  )
    throw new ConflictException('لغو درخواست در این وضعیت امکان‌پذیر نیست.');
  if (!reason?.trim() || reason.length > 500)
    throw new BadRequestException('دلیل لغو را وارد کنید.');
  if (row.status === 'RESOLVED')
    await deps.hr.cancelWorkPolicy(tx, branchId, sender, id, reason, actor);
  else if (sender !== actor.userId)
    await deps.hr.requirePolicyManager(tx, branchId, actor);
  await tx.customerAffairsTicket.update({
    where: { id },
    data: {
      status: 'CANCELLED',
      resolutionOutcome: null,
      version: { increment: 1 },
      updatedByUserId: actor.userId,
    },
  });
  await tx.customerAffairsTimeline.create({
    data: {
      ticketId: id,
      type: 'WORKBENCH_CANCEL',
      summary: reason,
      actorUserId: actor.userId,
      documentVersionIds: [],
    },
  });
  await tx.customerAffairsAuditEvent.create({
    data: {
      branchId,
      actorUserId: actor.userId,
      entityType: 'TICKET',
      entityId: id,
      action: 'WORKBENCH_CANCEL',
      version: row.version + 1,
      beforeSnapshot: { status: row.status },
      afterSnapshot: { status: 'CANCELLED' },
    },
  });
  await deps.notifications.createWithinTransaction(tx, {
    recipientUserIds: [
      ...new Set([
        sender,
        ...(row.executionOwnerUserId ? [row.executionOwnerUserId] : []),
      ]),
    ],
    actorUserId: actor.userId,
    sourceModule: 'customer-affairs',
    eventType: 'ticket.updated',
    title: row.subject,
    message: 'درخواست لغو شد.',
    entityType: 'customer-affairs-ticket',
    entityId: id,
    href: '/workbench?tab=requests&request=' + id,
  });
  return { data: { id, status: 'CANCELLED' } };
}
