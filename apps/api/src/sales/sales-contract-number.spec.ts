import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@nora/database';
import {
  issueCompanyContractNumber,
  retrySalesContractCreate,
} from './sales-contract-number';

describe('transactional contract numbering', () => {
  it.each([null, { code: 'UNAPPROVED' }])(
    'rejects an unavailable issuer before reserving a number',
    async (issuer) => {
      const tx = {
        legalEntity: { findFirst: vi.fn().mockResolvedValue(issuer) },
        $queryRaw: vi.fn(),
      };
      await expect(
        issueCompanyContractNumber(
          tx as unknown as Prisma.TransactionClient,
          'issuer',
          'actor',
          new Date(),
        ),
      ).rejects.toThrow();
      expect(tx.$queryRaw).not.toHaveBeenCalled();
    },
  );

  it('retries a known Serializable rollback and returns the successful result', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce({ code: 'P2034' })
      .mockResolvedValue('saved');
    expect(await retrySalesContractCreate(create)).toBe('saved');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it.each(['P2002', 'P2028', 'ECONNRESET'])(
    'never retries an uncertain result or non-serialization error (%s)',
    async (code) => {
      const error = { code };
      const create = vi.fn().mockRejectedValue(error);
      await expect(retrySalesContractCreate(create)).rejects.toBe(error);
      expect(create).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { code: 'P2010', meta: { code: '40001' } },
    {
      code: 'P2010',
      meta: { driverAdapterError: { cause: { originalCode: '40001' } } },
    },
    {
      code: 'P2010',
      meta: {
        driverAdapterError: { cause: { kind: 'TransactionWriteConflict' } },
      },
    },
  ])('retries a proven raw-query serialization abort', async (error) => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValue('saved');
    expect(await retrySalesContractCreate(create)).toBe('saved');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('retries a proven serialization rollback at COMMIT but never replays an ambiguous connection failure', async () => {
    const rollback = {
      name: 'DriverAdapterError',
      cause: { originalCode: '40001', kind: 'TransactionWriteConflict' },
    };
    const uncertain = {
      name: 'DriverAdapterError',
      cause: { originalCode: '08006', kind: 'ConnectionClosed' },
    };
    const create = vi
      .fn()
      .mockRejectedValueOnce(rollback)
      .mockRejectedValueOnce(uncertain);
    await expect(retrySalesContractCreate(create)).rejects.toBe(uncertain);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('does not retry a raw unique-key violation', async () => {
    const error = { code: 'P2010', meta: { code: '23505' } };
    const create = vi.fn().mockRejectedValue(error);
    await expect(retrySalesContractCreate(create)).rejects.toBe(error);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('bounds repeated serialization failures', async () => {
    const error = { code: 'P2034' };
    const create = vi.fn().mockRejectedValue(error);
    await expect(retrySalesContractCreate(create)).rejects.toBe(error);
    expect(create).toHaveBeenCalledTimes(8);
  });
});
