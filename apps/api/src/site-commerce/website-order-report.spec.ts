import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedRequest } from '../iam/iam.types';
import type { DatabaseService } from '../database/database.service';
import type { SalesService } from '../sales/sales.service';
import { WebsiteOrderReportController } from './website-order-report.controller';

describe('website order reporting', () => {
  const actor = { userId: 'staff', branchIds: ['west'] };
  const request = { actor } as AuthenticatedRequest;
  function build(contracts: unknown[], orders: unknown[]) {
    const list = vi
      .fn()
      .mockResolvedValue({
        data: contracts,
        meta: { page: 1, pageSize: 50, total: contracts.length },
      });
    const findMany = vi.fn().mockResolvedValue(orders);
    const controller = new WebsiteOrderReportController(
      { list } as unknown as SalesService,
      { client: { websiteOrder: { findMany } } } as unknown as DatabaseService,
    );
    return { controller, list, findMany };
  }
  it('reads only IDs authorized by native Sales and returns the registered issuer', async () => {
    const { controller, list, findMany } = build(
      [
        {
          id: 'c',
          branchId: 'west',
          contractNumber: 'C1',
          issuerCompany: { id: 'company', persianName: 'شرکت' },
        },
      ],
      [{ id: 'o', contractId: 'c', branchId: 'west' }],
    );
    const r = await controller.page(request, '1');
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({
        recordSet: 'REGISTERED',
        page: 1,
        pageSize: 50,
      }),
      actor,
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { contractId: { in: ['c'] }, branchId: { in: ['west'] } },
      }),
    );
    expect(r.data).toEqual([
      {
        id: 'o',
        branchId: 'west',
        company: { id: 'company', persianName: 'شرکت' },
        number: 'C1',
      },
    ]);
  });
  it('never queries order IDs outside an empty Sales scope', async () => {
    const { controller, findMany } = build([], []);
    expect((await controller.page(request)).data).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });
});
