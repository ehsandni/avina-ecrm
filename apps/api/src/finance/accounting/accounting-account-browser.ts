import { commercialIssuerMatches } from '../../sales/finance-contract-read.public';
import { purchaseSupplierMatches } from '../../reservations/finance-review-packet.public';
import { accountingDetailLevels } from '@nora/contracts';
import {
  journalDetailSql,
  openingJournalSql as openingVoucher,
} from './accounting.detail-levels';
import { Prisma } from '@nora/database';
import * as v from './accounting.validation';

import { postingKinds } from './daily-posting-rules';

const sql = Prisma.sql;
const hierarchy = {
  GROUP: sql`grp`,
  GENERAL: sql`gl`,
  SUBSIDIARY: sql`sub`,
};
const detailLevels = Object.fromEntries(
  accountingDetailLevels.map((level) => [
    `DETAIL${level}`,
    Prisma.raw(`l."detail${level}Id"`),
  ]),
);

function dimension(axis: string) {
  if (axis === 'STRUCTURE')
    return {
      join: sql`CROSS JOIN LATERAL (VALUES (grp.id,grp.code,grp.title),(gl.id,gl.code,gl.title),(sub.id,sub.code,sub.title)) tree(id,code,title)`,
      key: sql`tree.id::text`,
      code: sql`tree.code`,
      title: sql`tree.title`,
    };
  if (Object.hasOwn(hierarchy, axis)) {
    const node = hierarchy[axis as keyof typeof hierarchy];
    return {
      join: Prisma.empty,
      key: sql`${node}.id::text`,
      code: sql`${node}.code`,
      title: sql`${node}.title`,
    };
  }
  if (Object.hasOwn(detailLevels, axis) || axis === 'DETAIL') {
    const match =
      axis === 'DETAIL'
        ? sql`d.id IN (${journalDetailSql})`
        : sql`d.id = ${detailLevels[axis as keyof typeof detailLevels]}`;
    return {
      join: sql`JOIN accounting_details d ON d."bookId"=j."bookId" AND ${match}`,
      key: sql`d.id::text`,
      code: sql`d.code`,
      title: sql`d.title`,
    };
  }
  const value =
    axis === 'CURRENCY'
      ? sql`COALESCE(l.currency,b."baseCurrency")`
      : axis === 'TRACKING'
        ? sql`NULLIF(l.attributes->>'trackingNumber','')`
        : v.invalid('سطح گزارش معتبر نیست.');
  return { join: Prisma.empty, key: value, code: value, title: value };
}

// Each pin constrains the same journal line independently of the displayed axis.
function pinnedAxes(query: Record<string, string>) {
  return Object.entries(query)
    .filter(([field]) => field.startsWith('pin_'))
    .map(([field, value]) => {
      const axis = field.slice(4);
      if (axis === 'CURRENCY' || axis === 'TRACKING')
        return sql`${dimension(axis).key} = ${v.text(value, 160, true)}`;
      const id = v.uuid(value);
      if (axis.startsWith('TYPE:'))
        return sql`EXISTS (SELECT 1 FROM accounting_details pinned WHERE pinned."bookId"=j."bookId" AND pinned.id=${id}::uuid AND pinned."typeId"=${v.uuid(axis.slice(5))}::uuid AND pinned.id IN (${journalDetailSql}))`;
      if (axis === 'STRUCTURE')
        return sql`${id}::uuid IN (grp.id,gl.id,sub.id)`;
      if (axis === 'DETAIL') return sql`${id}::uuid IN (${journalDetailSql})`;
      if (Object.hasOwn(detailLevels, axis))
        return sql`${detailLevels[axis]} = ${id}::uuid`;
      if (Object.hasOwn(hierarchy, axis))
        return sql`${hierarchy[axis as keyof typeof hierarchy]}.id = ${id}::uuid`;
      return v.invalid('سطح گزارش معتبر نیست.');
    });
}

// Only a persisted article-to-effect link assigns a posted daily line to a contract.
export function articleSourceConditions(query: Record<string, string>) {
  const conditions: Prisma.Sql[] = [];

  if (query.checkNumber)
    conditions.push(
      sql`EXISTS(SELECT 1 FROM finance_check_events ce JOIN finance_checks ck ON ck.id=ce."checkId" WHERE ce.id=e."checkEventId" AND ck."bookId"=e."bookId" AND ck.number=${v.text(query.checkNumber, 160, true)})`,
    );
  if (query.issuerName)
    conditions.push(
      commercialIssuerMatches(
        v.text(query.issuerName, 200, true),
        sql`e.facts->>'issuerId'`,
        sql`e."contractId"`,
      ),
    );
  if (query.kind)
    conditions.push(sql`e.kind = ${v.text(query.kind, 64, true)}`);
  if (query.operationFrom)
    conditions.push(
      sql`(e."occurredAt" AT TIME ZONE 'Asia/Tehran')::date >= ${v.date(query.operationFrom)}::date`,
    );
  if (query.operationTo)
    conditions.push(
      sql`(e."occurredAt" AT TIME ZONE 'Asia/Tehran')::date <= ${v.date(query.operationTo)}::date`,
    );
  if (
    query.operationFrom &&
    query.operationTo &&
    query.operationFrom > query.operationTo
  )
    v.invalid('بازه تاریخ عملیات معتبر نیست.');
  for (const [field, fact] of Object.entries({
    personnelId: 'personnelId',
    bankId: 'accountId',
    customerId: 'customerId',
    issuerId: 'issuerId',
  })) {
    if (query[field])
      conditions.push(sql`e.facts->>${fact} = ${v.uuid(query[field])}`);
  }
  if (query.supplierId)
    conditions.push(
      sql`(e.facts->>'source'='RESERVATIONS' AND ${purchaseSupplierMatches(v.uuid(query.supplierId)!, sql`e.facts->>'sourceId'`)})`,
    );
  if (query.supplierName)
    conditions.push(
      sql`(e.facts->>'party'=${v.text(query.supplierName, 200, true)} AND e.facts->>'source' IN ('RESERVATIONS','TICKET'))`,
    );
  return conditions;
}

export async function readAccountBrowser(
  tx: Prisma.TransactionClient,
  bookId: string,
  periodId: string,
  from: string,
  to: string,
  query: Record<string, string>,
  contractId?: string,
  references?: (ids: string[]) => Promise<{ id: string; number: string }[]>,
) {
  if (query.status && query.status !== 'POSTED')
    v.invalid('گزارش مانده فقط شامل سند قطعی است.');
  const axis = query.axis ?? 'GROUP';
  const { join, key, code, title } = dimension(axis);
  const min = v.decimal(query.minAmount, true),
    max = v.decimal(query.maxAmount, true);
  if (
    (min && min.startsWith('-')) ||
    (max && max.startsWith('-')) ||
    (min && max && new Prisma.Decimal(min).greaterThan(max))
  )
    v.invalid('محدوده مبلغ سند معتبر نیست.');
  for (const flag of [query.traceableOnly, query.currencyOnly])
    if (flag !== undefined && !['true', 'false'].includes(flag))
      v.invalid('گزینه گزارش معتبر نیست.');
  const page = Number(query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000)
    v.invalid('صفحه معتبر نیست.');
  const ids = query.accountIds ? query.accountIds.split(',') : [];
  if (ids.length > 100) v.invalid('حداکثر صد حساب انتخاب کنید.');
  const accountIds = ids.map((id) => v.uuid(id)!);
  const selectedAccounts = accountIds.length
    ? await tx.accountingAccount.findMany({
        where: { bookId, id: { in: accountIds } },
        select: { id: true, level: true },
      })
    : [];
  if (selectedAccounts.length !== new Set(accountIds).size)
    v.invalid('انتخاب حساب در این دفتر معتبر نیست.');
  const detailFilters = [
    ...new Set(
      [
        query.partyDetailId,
        ...accountingDetailLevels.map((n) => query['detail' + n + 'Id']),
      ]
        .filter(Boolean)
        .map((id) => v.uuid(id)!),
    ),
  ];
  if (
    detailFilters.length &&
    (await tx.accountingDetail.count({
      where: { bookId, id: { in: detailFilters } },
    })) !== detailFilters.length
  )
    v.invalid('تفصیلی انتخاب‌شده در این دفتر معتبر نیست.');
  const detailType = v.uuid(query.detailTypeId, true);
  if (detailType && !axis.startsWith('DETAIL'))
    v.invalid('نوع تفصیلی فقط برای سطح تفصیلی قابل انتخاب است.');
  const search = v.text(query.search, 160),
    drill = v.text(query.selectedKey, 160);
  const journalType = v.uuid(query.typeId, true);
  if (query.currency && !/^[A-Z]{3}$/.test(query.currency))
    v.invalid('کد ارز معتبر نیست.');
  const sourceConditions = articleSourceConditions(query);
  if (contractId)
    sourceConditions.push(sql`e."contractId"=${contractId}::uuid`);
  const linkedEffect = sourceConditions.length
    ? sql`EXISTS (SELECT 1 FROM accounting_posting_lines link JOIN accounting_posting_effects e ON e.id=link."effectId" AND e."bookId"=j."bookId" WHERE link."lineId"=l.id AND ${Prisma.join(sourceConditions, ' AND ')})`
    : undefined;
  const legacy =
    contractId && sourceConditions.length === 1
      ? sql`(NOT EXISTS(SELECT 1 FROM accounting_posting_slots slot WHERE slot."journalId"=j.id) AND EXISTS(SELECT 1 FROM finance_accounting_workflows w WHERE w."journalId"=j.id AND w."bookId"=j."bookId" AND w."contractId"=${contractId}::uuid))`
      : undefined;
  const movement = sql`j."documentDate">=${from} AND NOT ${openingVoucher}`;
  const filters = [
    ...pinnedAxes(query),
    ...(linkedEffect
      ? [legacy ? sql`(${linkedEffect} OR ${legacy})` : linkedEffect]
      : []),
    ...(query.currency
      ? [
          sql`COALESCE(l.currency,b."baseCurrency") = ${v.text(query.currency, 3, true)}`,
        ]
      : []),
    ...(query.number
      ? [sql`j.number::text = ${v.text(query.number, 20, true)}`]
      : []),
    ...(query.trackingNumber
      ? [
          sql`l.attributes->>'trackingNumber' = ${v.text(query.trackingNumber, 160, true)}`,
        ]
      : []),
    ...accountingDetailLevels.flatMap((level) =>
      query[`detail${level}Id`]
        ? [
            sql`${detailLevels['DETAIL' + level]}=${v.uuid(query[`detail${level}Id`])}::uuid`,
          ]
        : [],
    ),
    sql`j."bookId"=${bookId}::uuid AND j."periodId"=${periodId}::uuid AND j.status='POSTED' AND j."documentDate"<=${to}`,
    ...(journalType ? [sql`j."typeId"=${journalType}::uuid`] : []),
    ...(min || max
      ? [
          sql`(SELECT COALESCE(sum(total.debit),0) FROM accounting_journal_lines total WHERE total."journalId"=j.id)
        BETWEEN COALESCE(${min}::numeric,0) AND COALESCE(${max}::numeric,'Infinity'::numeric)`,
        ]
      : []),
    ...(query.currencyOnly === 'true'
      ? [
          sql`EXISTS (SELECT 1 FROM accounting_journal_lines fx WHERE fx."journalId"=j.id AND fx.currency IS NOT NULL)`,
        ]
      : []),
    ...(query.traceableOnly === 'true'
      ? [sql`sub.attributes->'traceable'='true'::jsonb`]
      : []),
    ...Object.entries(hierarchy).flatMap(([level, node]) => {
      const selected = selectedAccounts
        .filter((a) => a.level === level)
        .map((a) => a.id);
      return selected.length
        ? [
            sql`${node}.id IN (${Prisma.join(selected.map((id) => sql`${id}::uuid`))})`,
          ]
        : [];
    }),
    ...(query.partyDetailId
      ? [sql`${v.uuid(query.partyDetailId)}::uuid IN (${journalDetailSql})`]
      : []),
    ...(detailType ? [sql`d."typeId"=${detailType}::uuid`] : []),
    sql`${key} IS NOT NULL`,
    ...(search
      ? [
          sql`(strpos(lower(${title}),lower(${search}))>0 OR strpos(lower(${code}),lower(${search}))>0)`,
        ]
      : []),
    ...(drill ? [sql`${key}=${drill}`] : []),
  ];
  const source = sql`FROM accounting_journals j
    JOIN accounting_books b ON b.id=j."bookId"
    JOIN accounting_journal_lines l ON l."journalId"=j.id
    JOIN accounting_accounts sub ON sub.id=l."accountId" AND sub."bookId"=j."bookId"
    LEFT JOIN accounting_accounts gl ON gl.id=sub."parentId" AND gl."bookId"=j."bookId"
    LEFT JOIN accounting_accounts grp ON grp.id=gl."parentId" AND grp."bookId"=j."bookId"
    ${drill ? sql`LEFT JOIN accounting_posting_lines trace ON trace."lineId"=l.id LEFT JOIN accounting_posting_effects eff ON eff.id=trace."effectId" AND eff."bookId"=j."bookId" LEFT JOIN finance_check_events ce ON ce.id=eff."checkEventId" LEFT JOIN finance_checks ck ON ck.id=ce."checkId" AND ck."bookId"=j."bookId"` : Prisma.empty}
    ${join} WHERE ${Prisma.join(filters, ' AND ')}`;
  const fullExport = query.export === 'true' && query.exportScope === 'all';
  if (query.exportScope && !fullExport) v.invalid('محدوده خروجی معتبر نیست.');
  if (fullExport && page !== 1) v.invalid('صفحه خروجی کامل باید یک باشد.');
  const pageSize = fullExport ? 2000 : 50;
  const pagination = sql`LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}`;
  const lineColumns = {
    number: sql`number`,
    reference: sql`reference`,
    auxiliary: sql`auxiliary`,
    header: sql`header`,
    position: sql`position+1`,
    account: sql`account`,
    description: sql`description`,
    debit: sql`debit`,
    credit: sql`credit`,
    currency: sql`COALESCE(currency,"baseCurrency")`,
    foreignAmount: sql`"foreignAmount"`,
    rate: sql`rate`,
    trackingNumber: sql`"trackingNumber"`,
    checkNumber: sql`"checkNumber"`,
  };
  const lineFilters = Object.entries(lineColumns).flatMap(([field, column]) => {
    const value = query['line_' + field];
    if (!value) return [];
    if (['debit', 'credit', 'foreignAmount', 'rate'].includes(field))
      return [sql`(${column})::numeric=${v.decimal(value)}::numeric`];
    return [
      sql`strpos(lower((${column})::text),lower(${v.text(value, 160, true)}))>0`,
    ];
  });
  const lines = drill
    ? await tx.$queryRaw<
        {
          id: string;
          journalId: string;
          number: number;
          date: string;
          position: number;
          account: string;
          currency: string | null;
          foreignAmount: string | null;
          rate: string | null;
          contractId: string | null;
          operationDate: string | null;
          kind: string | null;
          trackingNumber: string | null;
          trackingDate: string | null;
          checkNumber: string | null;
          details: (string | null)[];
          description: string;
          header: string;
          reference: string | null;
          auxiliary: string | null;
          running: string;
          records: number;
          debit: string;
          credit: string;
        }[]
      >(sql`
    WITH activity AS (SELECT l.id,j.id AS "journalId",j.number,j."documentDate" AS date,l.description,l.position,
      j.description AS header,b."baseCurrency",j.reference,j.attributes->>'auxiliaryNumber' AS auxiliary,${movement} AS movement,
      trim_scale(sum(l.debit-l.credit) OVER(ORDER BY CASE WHEN ${openingVoucher} THEN 0 ELSE 1 END,j."documentDate",j.number,j.id,l.position,l.id))::text AS running, concat(sub.code,' — ',sub.title) AS account,l.currency,trim_scale(l."foreignAmount")::text AS "foreignAmount",trim_scale(l.rate)::text AS rate,
      l.attributes->>'trackingNumber' AS "trackingNumber",l.attributes->>'trackingDate' AS "trackingDate",
      eff."contractId",eff.kind,(eff."occurredAt" AT TIME ZONE 'Asia/Tehran')::date::text AS "operationDate",ck.number AS "checkNumber",
      ARRAY[${journalDetailSql}]::text[] AS details,
      trim_scale(l.debit)::text AS debit,trim_scale(l.credit)::text AS credit ${source})
    SELECT *,count(*) OVER()::int AS records FROM activity WHERE movement ${lineFilters.length ? sql`AND ${Prisma.join(lineFilters, ' AND ')}` : Prisma.empty}
    ORDER BY date,number,"journalId",position,id ${pagination}`)
    : [];
  const groupColumns = {
    code: sql`f.code`,
    title: sql`f.title`,
    debit: sql`f.debit`,
    credit: sql`f.credit`,
    debitBalance: sql`greatest(f.balance,0)`,
    creditBalance: sql`greatest(-f.balance,0)`,
  };
  const groupFilters = Object.entries(groupColumns).flatMap(
    ([name, column]) => {
      const raw = query['column_' + name];
      if (!raw) return [];
      return name === 'code' || name === 'title'
        ? [sql`strpos(lower(${column}),lower(${v.text(raw, 160, true)})) > 0`]
        : [sql`${column} = ${v.decimal(raw)}::numeric`];
    },
  );
  const sort =
    query.sort && Object.hasOwn(groupColumns, query.sort)
      ? groupColumns[query.sort as keyof typeof groupColumns]
      : groupColumns.code;
  const direction = query.desc === 'true' ? sql`DESC` : sql`ASC`;
  const rows = drill
    ? []
    : await tx.$queryRaw<
        {
          key: string;
          code: string;
          title: string;
          records: number;
          totalDebit: string;
          totalCredit: string;
          totalDebitBalance: string;
          totalCreditBalance: string;
          opening: string;
          debit: string;
          credit: string;
          balance: string;
        }[]
      >(sql`
    WITH groups AS (SELECT ${key} AS key,${code} AS code,${title} AS title,
      sum(CASE WHEN j."documentDate"<${from} OR ${openingVoucher} THEN l.debit-l.credit ELSE 0 END) AS opening,
      sum(CASE WHEN ${movement} THEN l.debit ELSE 0 END) AS debit,
      sum(CASE WHEN ${movement} THEN l.credit ELSE 0 END) AS credit,
      sum(l.debit-l.credit) AS balance ${source} GROUP BY 1,2,3),
    filtered AS (SELECT * FROM groups f ${groupFilters.length ? sql`WHERE ${Prisma.join(groupFilters, ' AND ')}` : Prisma.empty})
    SELECT key,code,title,trim_scale(opening)::text AS opening,trim_scale(debit)::text AS debit,trim_scale(credit)::text AS credit,trim_scale(balance)::text AS balance,
      count(*) OVER()::int AS records, trim_scale(sum(debit) OVER())::text AS "totalDebit", trim_scale(sum(credit) OVER())::text AS "totalCredit",
      trim_scale(sum(greatest(balance,0)) OVER())::text AS "totalDebitBalance", trim_scale(sum(greatest(-balance,0)) OVER())::text AS "totalCreditBalance"
    FROM filtered f ORDER BY ${sort} ${direction},f.code,f.title,key ${pagination}`);
  if (fullExport && Math.max(lines.length, rows.length) > pageSize)
    v.invalid('بیش از ۲۰۰۰ ردیف در خروجی است. بازه یا فیلتر را محدود کنید.');
  const authorized = new Map(
    (
      (await references?.([
        ...new Set(lines.flatMap((l) => (l.contractId ? [l.contractId] : []))),
      ])) ?? []
    ).map((r) => [r.id, r.number]),
  );
  return {
    periodId,
    availableKinds: postingKinds,
    from,
    to,
    page,
    pageSize,
    hasNext: Math.max(lines.length, rows.length) > pageSize,
    total: rows[0]?.records ?? lines[0]?.records ?? 0,
    totals: rows[0]
      ? [
          rows[0].totalDebit,
          rows[0].totalCredit,
          rows[0].totalDebitBalance,
          rows[0].totalCreditBalance,
        ]
      : [],
    rows: rows
      .slice(0, pageSize)
      .map(({ key, code, title, opening, debit, credit, balance }) => ({
        key,
        code,
        title,
        opening,
        debit,
        credit,
        balance,
      })),
    lines: lines.slice(0, pageSize).map(({ contractId: id, ...line }) => ({
      ...line,
      contractNumber: id ? (authorized.get(id) ?? null) : null,
    })),
  };
}
