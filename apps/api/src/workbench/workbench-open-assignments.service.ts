import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import {
  canViewRoute,
  canViewScreen,
  type AuthenticatedActor,
} from '@nora/contracts';
import { CallCenterAccessService } from '../customer-affairs/call-center-access.service';
import { boundedSource } from '../common/report-source';
import { answeredCallAccess } from '../iam/call-center-answer-policy';
import { IamCallCenterDirectory } from '../iam/iam-call-center-directory';
import { ProcurementService } from '../procurement/procurement.service';
import { AutomationTasksService } from '../tasks/automation-tasks.service';

type Fact = { id: string; branchId: string };

@Injectable()
export class WorkbenchOpenAssignmentsService {
  constructor(
    @Inject(AutomationTasksService)
    private readonly tasks: AutomationTasksService,
    @Inject(ProcurementService)
    private readonly procurement: ProcurementService,
    @Inject(CallCenterAccessService)
    private readonly callAccess: CallCenterAccessService,
    @Inject(IamCallCenterDirectory)
    private readonly directory: IamCallCenterDirectory,
  ) {}

  async read(actor: AuthenticatedActor) {
    if (
      !canViewRoute(actor.permissions, '/workbench') ||
      !canViewScreen(actor.permissions, 'workbench.tab.today')
    )
      throw new ForbiddenException();
    const assigned = boundedSource(
      await this.tasks.assignedProcurementTaskFacts(actor),
    );
    // Assigned follow-ups are exposed in the actor's personal workbench. Approvals
    // belong to the purchase queue and require its native purchase visibility.
    const visible = assigned.filter(
      (row) => row.kind === 'PROCUREMENT_FOLLOW_UP',
    );
    const approvals = assigned.filter(
      (row) => row.kind === 'PROCUREMENT_APPROVAL',
    );
    if (
      approvals.length &&
      canViewRoute(actor.permissions, '/purchases') &&
      actor.permissions.some((p) =>
        [
          'procurement.read.all',
          'procurement.read.own',
          'procurement.read.unit',
        ].includes(p),
      )
    ) {
      try {
        const references = await this.procurement.visibleWorkbenchApprovals(
          actor,
          [...new Set(approvals.map((r) => r.sourceReference))],
        );
        const branches = new Map(references.map((r) => [r.id, r.branchId]));
        visible.push(
          ...approvals.filter(
            (r) => branches.get(r.sourceReference) === r.branchId,
          ),
        );
      } catch (error) {
        if (!(error instanceof ForbiddenException)) throw error;
      }
    }

    const facts: Fact[] = visible.map(({ id, branchId }) => ({ id, branchId }));
    // Match the native Call Center actor guard, assignee visibility and parent
    // request scope. Restrict its branches further to the incoming ERP session.
    const assignedBranches = await this.tasks.assignedCallCenterBranches(actor);
    if (!assignedBranches.length) return { data: facts };
    const callActor = answeredCallAccess()
      ? await this.directory.callCenterActor(actor)
      : actor;
    if (
      callActor.permissions.includes('customer_affairs.call_center.read') &&
      canViewRoute(callActor.permissions, '/customer-affairs/call-center')
    ) {
      for (const branchId of assignedBranches) {
        try {
          const users = await this.callAccess.users(
            callActor,
            branchId,
            'workflow',
          );
          if (users !== null && !users.includes(actor.userId)) continue;
          const requests = await this.callAccess.requestWhere(
            callActor,
            branchId,
          );
          const scoped = await this.tasks.assignedCallCenterTaskFacts(
            actor,
            branchId,
            requests,
          );
          facts.push(...boundedSource(scoped));
          boundedSource(facts);
        } catch (error) {
          if (!(error instanceof ForbiddenException)) throw error;
        }
      }
    }
    return { data: facts };
  }
}
