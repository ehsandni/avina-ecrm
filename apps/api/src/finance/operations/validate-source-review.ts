import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type {
  AuthenticatedActor,
  FinanceReviewCommandV1,
  FinanceReviewDecision,
  IamPermissionCode,
} from '@nora/contracts';

export function reviewReason(
  input: FinanceReviewCommandV1,
  actor: AuthenticatedActor,
  grants: Record<FinanceReviewDecision, IamPermissionCode>,
) {
  if (
    !input ||
    !Object.hasOwn(grants, input.action) ||
    typeof input.operationId !== 'string' ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.operationId) ||
    !Number.isSafeInteger(input.sourceVersion) ||
    input.sourceVersion < 1 ||
    !Number.isSafeInteger(input.expectedFinanceVersion) ||
    input.expectedFinanceVersion < 0 ||
    (input.reason !== undefined && typeof input.reason !== 'string')
  )
    throw new BadRequestException('مشخصات تصمیم مالی معتبر نیست.');
  if (!actor.permissions.includes(grants[input.action]))
    throw new ForbiddenException();
  const reason = input.reason?.trim() || null;
  if ((reason?.length ?? 0) > 500 || (input.action !== 'APPROVE' && !reason))
    throw new BadRequestException('علت تصمیم را وارد کنید (حداکثر ۵۰۰ نویسه).');

  return reason;
}
