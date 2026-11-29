import { z } from 'zod';
import type { OwnerRead } from './owner-record-report';

const id = z.string().min(1);
async function readPages<S extends z.ZodType<{ id: string }>>(
  read: OwnerRead,
  path: string,
  item: S,
) {
  const result = z.object({
    page: z.number().int(),
    pageSize: z.literal(50),
    hasMore: z.boolean(),
    items: z.array(item).max(50),
  });
  const records: z.output<S>[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= 250; page++) {
    const data = result.parse(await read(path + '&page=' + page));
    if (data.page !== page || (data.hasMore && data.items.length !== 50))
      throw Error('INVOICE_PAGE_CHANGED');
    for (const row of data.items) {
      if (seen.has(row.id)) throw Error('INVOICE_PAGE_CHANGED');
      seen.add(row.id);
      records.push(row);
    }
    if (!data.hasMore) return records;
  }
  throw Error('INVOICE_PAGE_LIMIT');
}
export async function purchaseInvoiceRecords(
  read: OwnerRead,
  branches: readonly string[],
) {
  const requests = await readPages(
    read,
    '/procurement/requests?section=invoices',
    z.object({ id, draft: z.object({ branchId: id }) }),
  );
  const seen = new Set<string>();
  const rows: { id: string; label: string; branch: string }[] = [];
  for (const req of requests) {
    if (!branches.includes(req.draft.branchId))
      throw Error('INVOICE_SCOPE_CHANGED');
    const invoices = await readPages(
      read,
      '/procurement/requests/' +
        encodeURIComponent(req.id) +
        '/records?kind=invoices',
      z.object({ id, requestId: id, number: id }),
    );
    for (const invoice of invoices) {
      if (invoice.requestId !== req.id || seen.has(invoice.id))
        throw Error('INVOICE_SCOPE_CHANGED');
      seen.add(invoice.id);
      rows.push({
        id: invoice.id,
        label: invoice.number,
        branch: req.draft.branchId,
      });
    }
  }
  return {
    rows,
    hasBranch: true,
    hasCompany: false,
    source: 'procurement/requests/records (invoices)',
  };
}
