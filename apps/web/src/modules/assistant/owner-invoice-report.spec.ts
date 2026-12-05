import { expect, it, vi } from 'vitest';
import { purchaseInvoiceRecords } from './owner-invoice-report';
const page = (items: unknown[]) => ({
  items,
  page: 1,
  pageSize: 50,
  hasMore: false,
});
it('counts invoice headers separately from requests, matching records or installments', async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce(page([{ id: 'r', draft: { branchId: 'b' } }]))
    .mockResolvedValueOnce(
      page([
        { id: 'i1', requestId: 'r', number: 'N1' },
        { id: 'i2', requestId: 'r', number: 'N2' },
      ]),
    );
  const result = await purchaseInvoiceRecords(read, ['b']);
  expect(result.rows.map((r) => r.id)).toEqual(['i1', 'i2']);
  expect(read).toHaveBeenLastCalledWith(
    '/procurement/requests/r/records?kind=invoices&page=1',
  );
});
it('fails on incomplete pages and unrelated invoice references', async () => {
  await expect(
    purchaseInvoiceRecords(async () => ({ ...page([]), hasMore: true }), ['b']),
  ).rejects.toThrow('INVOICE_PAGE_CHANGED');
  const read = vi
    .fn()
    .mockResolvedValueOnce(page([{ id: 'r', draft: { branchId: 'b' } }]))
    .mockResolvedValueOnce(
      page([{ id: 'i', requestId: 'other', number: '4' }]),
    );
  await expect(purchaseInvoiceRecords(read, ['b'])).rejects.toThrow(
    'INVOICE_SCOPE_CHANGED',
  );
});
