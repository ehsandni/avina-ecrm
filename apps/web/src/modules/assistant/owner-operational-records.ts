import { z } from 'zod';
import type { OwnerRead } from './owner-record-report';

const id = z.string().min(1);
const integer = z.number().int().safe().nonnegative();
type RecordRow = {
  id: string;
  label: string;
  branch: string;
  contractId?: string;
};

export async function callCenterRecords(
  subject: 'callsWithoutOutcome' | 'callbacks',
  read: OwnerRead,
  authorizedBranches: readonly string[],
) {
  const result = z
    .object({ data: z.array(z.object({ id })) })
    .parse(
      await read(
        '/customer-affairs/call-center/branches',
        undefined,
        authorizedBranches[0],
      ),
    );
  const rows: RecordRow[] = [];
  const pageSchema = z.object({
    data: z.array(
      z.object({ call: z.object({ id, occurredAt: z.string().datetime() }) }),
    ),
    meta: z.object({ page: integer, total: integer, revision: id }),
  });
  const endpoint =
    subject === 'callbacks' ? 'missed-callbacks' : 'without-outcome';
  for (const branch of new Set(result.data.map((b) => b.id))) {
    if (!authorizedBranches.includes(branch))
      throw new Error('CALL_BRANCH_SCOPE_CHANGED');
    let revision: string | undefined;
    let total: number | undefined;
    const calls = new Map<string, RecordRow>();
    for (let page = 1; ; page++) {
      if (page > 250) throw new Error('CALL_PAGE_LIMIT');
      const value = pageSchema.parse(
        await read(
          '/customer-affairs/call-center/' + endpoint,
          { page, pageSize: 50, ...(revision ? { revision } : {}) },
          branch,
        ),
      );
      if (
        value.meta.page !== page ||
        (revision !== undefined &&
          (value.meta.revision !== revision || value.meta.total !== total))
      )
        throw new Error('CALL_LIST_CHANGED');
      revision = value.meta.revision;
      total = value.meta.total;
      for (const { call } of value.data) {
        if (calls.has(call.id)) throw new Error('CALL_LIST_CHANGED');
        calls.set(call.id, { id: call.id, label: call.occurredAt, branch });
      }
      if (calls.size === total) break;
      if (!value.data.length || calls.size > total)
        throw new Error('CALL_INCOMPLETE_PAGE');
    }
    rows.push(...calls.values());
  }
  return { rows, hasBranch: true, hasCompany: false };
}

export async function reservationRequests(read: OwnerRead) {
  const schema = z.object({
    data: z
      .array(
        z.object({
          id,
          contractId: id,
          branchId: id,
          snapshot: z.object({ contractNumber: id }),
        }),
      )
      .max(100),
  });
  const requests = new Map<string, RecordRow>();
  for (let page = 1; page <= 250; page++) {
    const { data } = schema.parse(
      await read('/reservations/requests?page=' + page),
    );
    for (const row of data) {
      if (requests.has(row.contractId))
        throw new Error('RESERVATION_LIST_CHANGED');
      requests.set(row.contractId, {
        id: row.id,
        label: row.snapshot.contractNumber,
        branch: row.branchId,
        contractId: row.contractId,
      });
    }
    if (data.length < 100)
      return {
        rows: [...requests.values()],
        hasBranch: true,
        hasCompany: false,
      };
  }
  throw new Error('RESERVATION_LIST_LIMIT');
}

export async function flightCatalogueRecords(read: OwnerRead, pairs: boolean) {
  const pageSchema = z.object({
    hasMore: z.boolean(),
    data: z
      .array(
        z.object({
          id,
          branchId: id,
          serviceNumber: z.string(),
          roundTripSalePrices: z.array(z.object({ returnOfferId: id })),
        }),
      )
      .max(500),
  });
  const offers = new Map<
    string,
    {
      id: string;
      branchId: string;
      serviceNumber: string;
      roundTripSalePrices: { returnOfferId: string }[];
    }
  >();
  for (let page = 1; page <= 250; page++) {
    const result = pageSchema.parse(
      await read(
        '/ticket-catalog/offers/management?includePast=true&page=' + page,
      ),
    );
    for (const offer of result.data) {
      if (offers.has(offer.id)) throw new Error('FLIGHT_LIST_CHANGED');
      offers.set(offer.id, offer);
    }
    if (result.hasMore) {
      if (result.data.length !== 500) throw new Error('INCOMPLETE_FLIGHT_PAGE');
      continue;
    }
    const rows: RecordRow[] = [];
    for (const offer of offers.values()) {
      if (!pairs) {
        rows.push({
          id: offer.id,
          label: offer.serviceNumber || offer.id,
          branch: offer.branchId,
        });
        continue;
      }
      const returns = new Set<string>();
      for (const price of offer.roundTripSalePrices) {
        const inbound = offers.get(price.returnOfferId);
        if (!inbound) continue;
        if (returns.has(inbound.id))
          throw new Error('DUPLICATE_ROUND_TRIP_PRICE');
        returns.add(inbound.id);
        rows.push({
          id: offer.id + ':' + inbound.id,
          label: offer.serviceNumber + ' / ' + inbound.serviceNumber,
          branch: offer.branchId,
        });
      }
    }
    return { rows, hasBranch: true, hasCompany: false };
  }
  throw new Error('FLIGHT_LIST_LIMIT');
}

export async function websiteOrderRecords(read: OwnerRead) {
  const schema = z.object({
    data: z.array(
      z.object({
        id,
        branchId: id,
        number: id,
        company: z.object({ id, persianName: id }).nullable(),
      }),
    ),
    scannedContractIds: z.array(id).max(50),
    contracts: z.object({
      page: integer,
      total: integer,
      pageSize: z.literal(50),
    }),
  });
  const scanned = new Set<string>();
  const rows = new Map<
    string,
    {
      id: string;
      label: string;
      branch: string;
      company: { id: string; name: string } | null;
    }
  >();
  let total: number | undefined;
  for (let page = 1; page <= 250; page++) {
    const result = schema.parse(
      await read('/sales/website-order-report?page=' + page),
    );
    if (
      result.contracts.page !== page ||
      (total !== undefined && result.contracts.total !== total)
    )
      throw new Error('WEBSITE_ORDER_LIST_CHANGED');
    total = result.contracts.total;
    for (const key of result.scannedContractIds) {
      if (scanned.has(key)) throw new Error('WEBSITE_ORDER_LIST_CHANGED');
      scanned.add(key);
    }
    for (const order of result.data) {
      if (rows.has(order.id)) throw new Error('WEBSITE_ORDER_LIST_CHANGED');
      rows.set(order.id, {
        id: order.id,
        label: order.number,
        branch: order.branchId,
        company: order.company
          ? { id: order.company.id, name: order.company.persianName }
          : null,
      });
    }
    if (scanned.size === total)
      return { rows: [...rows.values()], hasCompany: true, hasBranch: true };
    if (scanned.size > total || !result.scannedContractIds.length)
      throw new Error('WEBSITE_ORDER_LIST_INCOMPLETE');
  }
  throw new Error('WEBSITE_ORDER_LIST_LIMIT');
}
