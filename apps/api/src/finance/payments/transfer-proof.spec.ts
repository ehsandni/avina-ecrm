import { randomUUID } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import {
  recordTransferProof,
  verifyTransferProofReplay,
} from './transfer-proof';

describe('direct bank transfer proof', () => {
  const input = { operationId: randomUUID(), transferProofId: randomUUID() },
    ctx = { branchId: randomUUID(), actorId: randomUUID() },
    source = 'FinanceSupplierPayment';
  it('binds a clean current version to the payment in the caller transaction', async () => {
    const version = randomUUID();
    const tx = {
      $queryRaw: vi.fn(),
      document: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce({
            id: input.transferProofId,
            currentVersionId: version,
          })
          .mockResolvedValueOnce({ id: input.transferProofId }),
      },
      auditEvent: { create: vi.fn() },
    };
    await recordTransferProof(tx as never, input, ctx, source);
    expect(tx.document.findFirst.mock.calls[0]?.[0].where).toMatchObject({
      createdByUserId: ctx.actorId,
      branchId: ctx.branchId,
      sourceEntityId: input.operationId,
      sourceEntityType: source,
    });
    expect(tx.document.findFirst.mock.calls[1]?.[0].where).toMatchObject({
      isIncomplete: false,
      currentVersionId: version,
      currentVersion: { scanStatus: 'CLEAN' },
    });
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        id: input.operationId,
        metadata: {
          documentId: input.transferProofId,
          versionId: version,
          branchId: ctx.branchId,
        },
      }),
    });
  });
  it('rejects a missing, unrelated or unscanned file before writing a proof', async () => {
    const tx = {
      $queryRaw: vi.fn(),
      document: { findFirst: vi.fn().mockResolvedValue(null) },
      auditEvent: { create: vi.fn() },
    };
    await expect(
      recordTransferProof(tx as never, {}, ctx, source),
    ).rejects.toThrow();
    await expect(
      recordTransferProof(tx as never, input, ctx, source),
    ).rejects.toThrow();
    tx.document.findFirst.mockResolvedValueOnce({
      id: input.transferProofId,
      currentVersionId: randomUUID(),
    });
    await expect(
      recordTransferProof(tx as never, input, ctx, source),
    ).rejects.toThrow();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
  it('allows the original proof to replay and rejects a changed document', async () => {
    const tx = {
      auditEvent: {
        findUnique: vi.fn().mockResolvedValue({
          action: 'FINANCE_DIRECT_TRANSFER_PROOF',
          metadata: { documentId: input.transferProofId },
        }),
      },
    };
    await verifyTransferProofReplay(
      tx as never,
      input.operationId,
      'payee',
      input.transferProofId,
    );
    await expect(
      verifyTransferProofReplay(tx as never, input.operationId, 'payee', null),
    ).rejects.toThrow();
  });
});
