import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  moneyDecimal,
  moneyUnits,
  type AuthenticatedActor,
} from '@nora/contracts';
import type { SalesService } from '../sales/sales.service';
import type { ContractCompanyScope } from '../sales/contract-company-scope.public';

function utc(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  )
    return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value
    ? date
    : null;
}

export async function confirmedReceiptWindow(
  query: { fromUtc?: unknown; untilUtc?: unknown },
  actor: AuthenticatedActor,
  sales: Pick<SalesService, 'financeReceiptHistory'>,
  scope?: Pick<ContractCompanyScope, 'excludedReferences'>,
) {
  const from = utc(query.fromUtc),
    until = utc(query.untilUtc);
  if (!from || !until || from >= until || +until - +from > 15 * 86400000)
    throw new BadRequestException('INVALID_RECEIPT_INTERVAL');
  if (!scope)
    throw new ServiceUnavailableException('RECEIPT_SCOPE_UNAVAILABLE');
  const excluded = await scope.excludedReferences(actor);
  const rows = await sales.financeReceiptHistory(
    actor,
    {
      financeConfirmedAt: { gte: from, lt: until },
      contractId: { notIn: excluded.ids },
    },
    10001,
  );
  if (rows.length > 10000)
    throw new ServiceUnavailableException('RECEIPT_REPORT_LIMIT');
  const sums = new Map<string, bigint>(),
    ids = new Set<string>();
  for (const row of rows) {
    if (
      ids.has(row.id) ||
      row.source !== 'SALES' ||
      row.direction !== 'RECEIPT' ||
      !(
        row.occurredAt >= from.toISOString() &&
        row.occurredAt < until.toISOString()
      ) ||
      !/^[A-Z]{3}$/.test(row.currencyCode)
    )
      throw new ServiceUnavailableException('INVALID_RECEIPT_EVIDENCE');
    ids.add(row.id);
    sums.set(
      row.currencyCode,
      (sums.get(row.currencyCode) ?? 0n) + moneyUnits(row.amount),
    );
  }
  return {
    fromUtc: from.toISOString(),
    untilUtc: until.toISOString(),
    count: ids.size,
    amounts: [...sums.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currencyCode, value]) => ({
        currencyCode,
        amount: moneyDecimal(value),
      })),
  };
}
