import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@nora/database';
import { assertFinancialProofVersion } from '../../documents/financial-proof.public';
import { validatePaymentKey } from './payment-replay';

const action = 'FINANCE_DIRECT_TRANSFER_PROOF';
export async function recordTransferProof(
  tx: Prisma.TransactionClient,
  input: { operationId?: string; transferProofId?: string | null },
  context: { actorId: string; branchId: string },
  entityType: string,
) {
  if (!input.operationId || !input.transferProofId)
    throw new BadRequestException(
      'برای تأیید واریز مستقیم، رسید بانکی همین پرداخت را بارگذاری کنید.',
    );
  validatePaymentKey(input.operationId);
  validatePaymentKey(input.transferProofId);
  const doc = await tx.document.findFirst({
    where: {
      id: input.transferProofId,
      branchId: context.branchId,
      createdByUserId: context.actorId,
      sourceModule: 'FINANCE',
      sourceEntityType: entityType,
      sourceEntityId: input.operationId,
      documentType: { domain: 'FINANCE' },
    },
    select: { id: true, currentVersionId: true },
  });
  if (!doc?.currentVersionId)
    throw new BadRequestException(
      'رسید بارگذاری‌شده به این پرداخت و شعبه تعلق ندارد.',
    );
  await assertFinancialProofVersion(tx, {
    branchId: context.branchId,
    documentId: doc.id,
    versionId: doc.currentVersionId,
  });
  await tx.auditEvent.create({
    data: {
      id: input.operationId,
      action,
      entityType,
      entityId: input.operationId,
      actorUserId: context.actorId,
      outcome: 'SUCCESS',
      metadata: {
        documentId: doc.id,
        versionId: doc.currentVersionId,
        branchId: context.branchId,
      },
    },
  });
}

export async function verifyTransferProofReplay(
  tx: Prisma.TransactionClient,
  id: string,
  beneficiaryId: string | null | undefined,
  proofId: string | null | undefined,
) {
  if (!beneficiaryId && !proofId) return;
  const audit = await tx.auditEvent.findUnique({
    where: { id },
    select: { action: true, metadata: true },
  });
  const data = audit?.action === action ? audit.metadata : null;
  const prior =
    data && typeof data === 'object' && !Array.isArray(data)
      ? data.documentId
      : null;
  if ((prior ?? null) !== (proofId ?? null))
    throw new ConflictException(
      'مدرک با رسید تأییدشدهٔ این پرداخت یکسان نیست.',
    );
}
