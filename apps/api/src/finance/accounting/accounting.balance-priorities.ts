import {
  accountingDetailLevels,
  type AccountingReportV1,
  type AccountingTurnoverV1,
  type AccountingBalanceTableRowV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { DecimalValue } from '../finance.money';
import { trialBalanceTable } from './accounting.trial-balance';
import {
  journalDetailSql,
  openingJournalSql,
} from './accounting.detail-levels';
import * as v from './accounting.validation';

const sql = Prisma.sql;
const axes = new Map<string, { alias: string; label: string }>([
  ['GROUP', { alias: 'grp', label: 'گروه حساب' }],
  ['GENERAL', { alias: 'gl', label: 'حساب کل' }],
  ['SUBSIDIARY', { alias: 'sub', label: 'حساب معین' }],
]);
for (const n of accountingDetailLevels)
  axes.set('DETAIL' + n, { alias: 'd' + n, label: 'سطح ' + n });

export function balancePriorities(value: string) {
  const list = value.split(',');
  if (
    new Set(list).size !== list.length ||
    list.length > 12 ||
    list.some((x) => !axes.has(x) && !x.startsWith('TYPE:'))
  )
    v.invalid('ترتیب سطوح گزارش معتبر نیست.');
  for (const axis of list) if (axis.startsWith('TYPE:')) v.uuid(axis.slice(5));
  return list;
}

type Query = Record<string, string>;
type Node = { id: string | null; code: string; title: string };
type Bucket = {
  path: Node[];
  openingDebit?: string;
  openingCredit?: string;
  fx?: {
    debit: string;
    credit: string;
    priorDebit: string;
    priorCredit: string;
    openingDebit?: string;
    openingCredit?: string;
  };
  missingFx?: boolean;
  debit: string;
  credit: string;
  priorDebit: string;
  priorCredit: string;
};
type Tx = Prisma.TransactionClient;

async function resolveAxes(tx: Tx, bookId: string, priorities: string[]) {
  const ids = priorities
    .filter((axis) => axis.startsWith('TYPE:'))
    .map((axis) => axis.slice(5));
  const types = ids.length
    ? await tx.accountingConfiguration.findMany({
        where: { bookId, kind: 'detail-types', id: { in: ids } },
        select: { id: true, title: true },
      })
    : [];
  if (types.length !== ids.length)
    v.invalid('نوع تفصیلی در این دفتر معتبر نیست.');
  return new Map<
    string,
    { alias: string; label: string; typeId: string | undefined }
  >(
    priorities.map((axis, index) => {
      const fixed = axes.get(axis);
      if (fixed) return [axis, { ...fixed, typeId: undefined }];
      const typeId = axis.slice(5);
      return [
        axis,
        {
          alias: 'dt' + index,
          label: types.find((t) => t.id === typeId)!.title,
          typeId,
        },
      ];
    }),
  );
}

function balanceSource(
  bookId: string,
  periodId: string,
  to: string,
  query: Query,
  dimensions: Awaited<ReturnType<typeof resolveAxes>>,
  scope?: (string | null)[],
) {
  const statuses = (query.statuses || 'POSTED').split(',');
  if (
    statuses.length > 4 ||
    statuses.some(
      (status) =>
        !['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'POSTED'].includes(status),
    )
  )
    v.invalid('وضعیت سند معتبر نیست.');
  const filters = [
    sql`j."bookId"=${bookId}::uuid AND j."periodId"=${periodId}::uuid AND j.status IN (${Prisma.join(statuses)}) AND j."documentDate"<=${to}`,
  ];
  const joins: Prisma.Sql[] = [];
  for (const [index, [axis, dimension]] of [...dimensions].entries()) {
    // All interpolated identifiers originate from the closed axis catalog.
    const alias = Prisma.raw(dimension.alias);
    if (axis.startsWith('DETAIL')) {
      const field = Prisma.raw('l."detail' + axis.slice(6) + 'Id"');
      joins.push(
        sql`LEFT JOIN accounting_details ${alias} ON ${alias}.id=${field} AND ${alias}."bookId"=j."bookId"`,
      );
    }
    if (dimension.typeId) {
      // Aggregate each line's matching details once, including repeated use of the same ID at different levels.
      joins.push(sql`LEFT JOIN LATERAL (
        SELECT string_agg(d.id::text, ',' ORDER BY d.id) id,
          string_agg(d.code, ' / ' ORDER BY d.id) code,
          string_agg(d.title, ' / ' ORDER BY d.id) title
        FROM accounting_details d
        WHERE d."bookId"=j."bookId" AND d."typeId"=${dimension.typeId}::uuid AND d.id IN (${journalDetailSql})
      ) ${alias} ON true`);
    }
    const ids = query['only' + axis];
    if (ids) {
      const items = ids.split(',');
      if (items.length > 100) v.invalid('حداکثر صد حساب انتخاب کنید.');
      const values = Prisma.join(items.map((id) => sql`${v.uuid(id)}::text`));
      filters.push(
        dimension.typeId
          ? sql`string_to_array(${alias}.id,',') && ARRAY[${values}]`
          : sql`${alias}.id::text IN (${values})`,
      );
    }
    if (scope && index < scope.length) {
      const key = scope[index] ?? null;
      if (key !== null) {
        const ids = dimension.typeId ? key.split(',') : [key];
        if (ids.length > accountingDetailLevels.length)
          v.invalid('مسیر گزارش معتبر نیست.');
        ids.forEach((id) => v.uuid(id));
      }
      filters.push(sql`${alias}.id::text IS NOT DISTINCT FROM ${key}::text`);
    }
  }
  if (query.activeOnly === 'true') filters.push(sql`sub.active`);
  if (query.traceableOnly === 'true')
    filters.push(sql`sub.attributes->'traceable'='true'::jsonb`);
  if (query.withoutDetails === 'true')
    for (const n of accountingDetailLevels)
      filters.push(sql`${Prisma.raw('l."detail' + n + 'Id"')} IS NULL`);
  if (query.typeIds || query.typeId) {
    const ids = (query.typeIds || query.typeId)!.split(',');
    if (ids.length > 100) v.invalid('حداکثر صد نوع سند انتخاب کنید.');
    filters.push(
      sql`j."typeId" IN (${Prisma.join(ids.map((id) => sql`${v.uuid(id)}::uuid`))})`,
    );
  }
  for (const [key, column, max] of [
    ['description', sql`j.description`, 200],
    ['trackingNumber', sql`l.attributes->>'trackingNumber'`, 160],
  ] as const) {
    if (!query[key]) continue;
    const value = v.text(query[key], max, true);
    const match =
      query[key + 'Match'] ?? (key === 'description' ? 'CONTAINS' : 'EXACT');
    const left = sql`lower(${column})`,
      right = sql`lower(${value})`;
    const predicates = {
      EXACT: sql`${left}=${right}`,
      CONTAINS: sql`strpos(${left},${right})>0`,
      STARTS: sql`starts_with(${left},${right})`,
      ENDS: sql`right(${left},length(${right}))=${right}`,
    };
    if (!Object.hasOwn(predicates, match))
      v.invalid('روش تطبیق فیلتر معتبر نیست.');
    filters.push(predicates[match as keyof typeof predicates]);
  }
  if (query.foreignOnly === 'true')
    filters.push(sql`l.currency IS NOT NULL AND l.currency<>b."baseCurrency"`);
  if (query.trackingFrom)
    filters.push(
      sql`l.attributes->>'trackingDate'>=${v.date(query.trackingFrom)}`,
    );
  if (query.trackingTo)
    filters.push(
      sql`l.attributes->>'trackingDate'<=${v.date(query.trackingTo)}`,
    );
  if (query.issuerId)
    filters.push(sql`j."makerId"=${v.uuid(query.issuerId)}::uuid`);
  if (query.reviewerId)
    filters.push(sql`j."approverId"=${v.uuid(query.reviewerId)}::uuid`);
  if (query.currency) {
    if (!/^[A-Z]{3}$/.test(query.currency)) v.invalid('کد ارز معتبر نیست.');
    filters.push(sql`coalesce(l.currency,b."baseCurrency")=${query.currency}`);
  }
  if (
    query.amountBasis &&
    !['BASE', 'FOREIGN', 'BOTH'].includes(query.amountBasis)
  )
    v.invalid('کد ارز معتبر نیست.');
  const foreign = query.amountBasis === 'FOREIGN';
  if ((foreign || query.amountBasis === 'BOTH') && !query.currency)
    v.invalid('ارز گزارش را انتخاب کنید.');
  const fxDebit = sql`CASE WHEN l.debit>0 THEN CASE WHEN l.currency IS NULL OR l.currency=b."baseCurrency" THEN l.debit ELSE abs(l."foreignAmount") END ELSE 0 END`;
  const fxCredit = sql`CASE WHEN l.credit>0 THEN CASE WHEN l.currency IS NULL OR l.currency=b."baseCurrency" THEN l.credit ELSE abs(l."foreignAmount") END ELSE 0 END`;
  const debit = foreign ? fxDebit : sql`l.debit`,
    credit = foreign ? fxCredit : sql`l.credit`;
  for (const [field, column] of [
    ['Number', sql`j.number`],
    [
      'Reference',
      sql`CASE WHEN j.reference ~ '^[0-9]+$' THEN j.reference::numeric END`,
    ],
    [
      'Auxiliary',
      sql`CASE WHEN (j.attributes->>'auxiliaryNumber') ~ '^[0-9]+$' THEN (j.attributes->>'auxiliaryNumber')::numeric END`,
    ],
    ['Debit', debit],
    ['Credit', credit],
  ] as const) {
    const min = v.decimal(query['min' + field], true),
      max = v.decimal(query['max' + field], true);
    if (
      min &&
      max &&
      DecimalValue.parse(min).compare(DecimalValue.parse(max)) > 0
    )
      v.invalid('حد مبلغ یا شماره معتبر نیست.');
    for (const [side, amount] of [
      ['min', min],
      ['max', max],
    ] as const) {
      if (
        !amount ||
        (query.amountTarget === 'BALANCE' &&
          (field === 'Debit' || field === 'Credit'))
      )
        continue;
      filters.push(
        sql`${column} ${side === 'min' ? sql`>=` : sql`<=`} ${amount}::numeric`,
      );
    }
  }
  return {
    debit,
    credit,
    fxDebit,
    fxCredit,
    source: sql`FROM accounting_journals j JOIN accounting_books b ON b.id=j."bookId"
    JOIN accounting_journal_lines l ON l."journalId"=j.id
    JOIN accounting_accounts sub ON sub.id=l."accountId" AND sub."bookId"=j."bookId"
    LEFT JOIN accounting_accounts gl ON gl.id=sub."parentId" AND gl."bookId"=j."bookId"
    LEFT JOIN accounting_accounts grp ON grp.id=gl."parentId" AND grp."bookId"=j."bookId"
    ${Prisma.join([Prisma.empty, ...joins], ' ')} WHERE ${Prisma.join(filters, ' AND ')}`,
  };
}

export function groupedBalance(
  buckets: Bucket[],
  priorities: string[],
  query: Query,
  titles: ReadonlyMap<string, { label: string }> = axes,
): AccountingReportV1 & { table: NonNullable<AccountingReportV1['table']> } {
  const rows = buckets.map((b) => {
    const leaf = b.path[b.path.length - 1]!;
    const opening = DecimalValue.parse(b.priorDebit)
      .add(DecimalValue.parse(b.openingDebit ?? '0'))
      .subtract(
        DecimalValue.parse(b.priorCredit).add(
          DecimalValue.parse(b.openingCredit ?? '0'),
        ),
      );
    return {
      accountId: JSON.stringify(b.path.map((p) => p.id)),
      code: leaf.code,
      title: leaf.title,
      opening: opening.toString(),
      priorDebit: b.priorDebit,
      priorCredit: b.priorCredit,
      ...(b.openingDebit !== undefined
        ? { openingDebit: b.openingDebit, openingCredit: b.openingCredit! }
        : {}),
      debit: b.debit,
      credit: b.credit,
      balance: opening
        .add(DecimalValue.parse(b.debit))
        .subtract(DecimalValue.parse(b.credit))
        .toString(),
    };
  });
  const splitOpening = query.structure === '8' && query.splitOpening === 'true';
  const table = trialBalanceTable(
    rows,
    query.structure,
    query.balanceType,
    splitOpening,
  );
  if (query.amountBasis === 'BOTH') {
    const visible = new Set(table.rows.map((row) => row.accountId));
    const foreignRows = rows.flatMap((row, index) => {
      const fx = buckets[index]!.fx;
      if (!visible.has(row.accountId)) return [];
      if (!fx) v.rule('مبلغ ارزی ردیف سند موجود نیست.');
      return [{ ...row, ...fx }];
    });
    const fxTable = trialBalanceTable(
      foreignRows,
      query.structure,
      'ALL',
      splitOpening,
    );
    table.headers = [
      ...table.headers.slice(0, 2),
      ...table.headers.slice(2).map((h) => 'ارز پایه · ' + h),
      ...fxTable.headers.slice(2).map((h) => query.currency + ' · ' + h),
    ];
    table.totals.push(...fxTable.totals.slice(2));
    table.rows.forEach((row, i) =>
      row.values.push(...fxTable.rows[i]!.values.slice(2)),
    );
  }
  const paths = new Map(rows.map((r, i) => [r.accountId, buckets[i]!.path]));
  const output: AccountingBalanceTableRowV1[] = [];
  const stack: {
    scope: (string | null)[];
    label: string;
    sums: DecimalValue[];
  }[] = [];
  const close = (depth: number) => {
    while (stack.length > depth) {
      const group = stack.pop()!;
      output.push({
        accountId: 'sum' + JSON.stringify(group.scope),
        kind: 'subtotal',
        values: [
          '',
          'جمع ' + group.label,
          ...group.sums.map((n) => n.toString()),
        ],
      });
    }
  };
  // SQL orders the bucket tuples by code and stable identity at every depth.
  for (const row of table.rows) {
    const path = paths.get(row.accountId)!;
    const scope = path.map((p) => p.id);
    let common = 0;
    while (
      common < stack.length &&
      stack[common]!.scope[common] === scope[common]
    )
      common++;
    close(common);
    for (let i = common; i < scope.length - 1; i++) {
      const part = path[i]!,
        prefix = scope.slice(0, i + 1);
      const label =
        titles.get(priorities[i]!)!.label +
        ' · ' +
        [part.code, part.title].filter(Boolean).join(' — ');
      stack.push({
        scope: prefix,
        label,
        sums: row.values.slice(2).map(() => DecimalValue.zero()),
      });
      output.push({
        accountId: 'group' + JSON.stringify(prefix),
        kind: 'group',
        scope: prefix,
        values: ['', label],
      });
    }
    for (const group of stack)
      row.values.slice(2).forEach((value, i) => {
        group.sums[i] = group.sums[i]!.add(DecimalValue.parse(value));
      });
    output.push({ ...row, kind: 'item', scope });
  }
  close(0);
  const visible = new Set(table.rows.map((r) => r.accountId));
  const selected = rows.filter((r) => visible.has(r.accountId));
  const sum = (field: 'debit' | 'credit') =>
    selected
      .reduce(
        (total, row) => total.add(DecimalValue.parse(row[field])),
        DecimalValue.zero(),
      )
      .toString();
  return {
    generatedAt: new Date().toISOString(),
    rows: selected,
    debit: sum('debit'),
    credit: sum('credit'),
    table: { ...table, rows: output },
  };
}

// The preview and drill-down restrict the same complete leaf tuples before adding parent totals.
function leafConditions(
  query: Query,
  from: string,
  debit: Prisma.Sql,
  credit: Prisma.Sql,
) {
  const movement = ['6', '8'].includes(query.structure ?? '4')
    ? sql`true`
    : sql`j."documentDate">=${from}`;
  const net = sql`sum(CASE WHEN ${movement} THEN (${debit})-(${credit}) ELSE 0 END)`;
  const terms: Prisma.Sql[] = [];
  if (query.balanceType && query.balanceType !== 'ALL') {
    const test = {
      DEBIT: sql`>0`,
      CREDIT: sql`<0`,
      NONZERO: sql`<>0`,
      ZERO: sql`=0`,
    }[query.balanceType];
    if (!test) v.invalid('نوع مانده معتبر نیست.');
    terms.push(sql`${net} ${test}`);
  }
  if (query.amountTarget === 'BALANCE') {
    for (const [side, amount] of [
      ['Debit', sql`greatest(${net},0)`],
      ['Credit', sql`greatest(-(${net}),0)`],
    ] as const) {
      const min = v.decimal(query['min' + side], true),
        max = v.decimal(query['max' + side], true);
      if (min) terms.push(sql`${amount}>=${min}::numeric`);
      if (max) terms.push(sql`${amount}<=${max}::numeric`);
    }
  }
  return terms;
}

export async function readOrderedBalance(
  tx: Tx,
  bookId: string,
  periodId: string,
  from: string,
  to: string,
  query: Query,
) {
  const priorities = balancePriorities(query.priorities!);
  const dimensions = await resolveAxes(tx, bookId, priorities);
  const { source, debit, credit, fxDebit, fxCredit } = balanceSource(
    bookId,
    periodId,
    to,
    query,
    dimensions,
  );
  const nodes = [...dimensions.values()].map(({ alias }) => Prisma.raw(alias));
  const path = nodes.map(
    (n) =>
      sql`jsonb_build_object('id',${n}.id,'code',coalesce(${n}.code,''),'title',coalesce(${n}.title,'تعیین نشده'))`,
  );
  const order = nodes.flatMap((n) => [sql`${n}.code`, sql`${n}.id`]);
  const splitOpening = query.structure === '8' && query.splitOpening === 'true';
  const ordinary = splitOpening ? sql`NOT ${openingJournalSql}` : sql`true`;
  const prior = sql`j."documentDate"<${from} AND ${ordinary}`;
  const movement = sql`j."documentDate">=${from} AND ${ordinary}`;
  const summed = (amount: Prisma.Sql, filter: Prisma.Sql) =>
    sql`trim_scale(coalesce(sum(${amount}) FILTER(WHERE ${filter}),0))::text`;
  const openingColumns = splitOpening
    ? sql`,${summed(debit, openingJournalSql)} AS "openingDebit",${summed(credit, openingJournalSql)} AS "openingCredit"`
    : Prisma.empty;
  const foreignOpening = splitOpening
    ? sql`,'openingDebit',${summed(fxDebit, openingJournalSql)},'openingCredit',${summed(fxCredit, openingJournalSql)}`
    : Prisma.empty;
  const foreignColumns =
    query.amountBasis === 'BOTH'
      ? sql`,jsonb_build_object('debit',${summed(fxDebit, movement)},'credit',${summed(fxCredit, movement)},'priorDebit',${summed(fxDebit, prior)},'priorCredit',${summed(fxCredit, prior)} ${foreignOpening}) AS fx`
      : Prisma.empty;
  const terms = leafConditions(query, from, debit, credit);
  const buckets = await tx.$queryRaw<
    Bucket[]
  >(sql`SELECT jsonb_build_array(${Prisma.join(path)}) AS path,
    ${summed(debit, movement)} debit,${summed(credit, movement)} credit,${summed(debit, prior)} "priorDebit",${summed(credit, prior)} "priorCredit" ${openingColumns},
    bool_or(l.currency IS NOT NULL AND l.currency<>b."baseCurrency" AND l."foreignAmount" IS NULL) AS "missingFx" ${foreignColumns}
    ${source} GROUP BY ${Prisma.join(nodes.flatMap((n) => [sql`${n}.id`, sql`${n}.code`, sql`${n}.title`]))}
    ${terms.length ? sql`HAVING ${Prisma.join(terms, ' AND ')}` : Prisma.empty} ORDER BY ${Prisma.join(order)}`);
  if (
    ['FOREIGN', 'BOTH'].includes(query.amountBasis ?? '') &&
    buckets.some((r) => r.missingFx)
  )
    v.rule('مبلغ ارزی ردیف سند موجود نیست.');
  return groupedBalance(buckets, priorities, query, dimensions);
}

export async function readOrderedTurnover(
  tx: Tx,
  bookId: string,
  periodId: string,
  from: string,
  to: string,
  query: Query,
) {
  const priorities = balancePriorities(query.priorities!);
  let scope: unknown;
  try {
    scope = JSON.parse(query.scope ?? 'null');
  } catch {
    v.invalid('مسیر گزارش معتبر نیست.');
  }
  if (
    !Array.isArray(scope) ||
    !scope.length ||
    scope.length > priorities.length
  )
    v.invalid('مسیر گزارش معتبر نیست.');
  const dimensions = await resolveAxes(tx, bookId, priorities);
  const {
    source: base,
    fxDebit,
    fxCredit,
    debit,
    credit,
  } = balanceSource(
    bookId,
    periodId,
    to,
    query,
    dimensions,
    scope.map((id) => (id === null ? null : v.text(id, 350, true))),
  );
  let source = base;
  const terms = leafConditions(query, from, debit, credit);
  if (terms.length) {
    const keys = Prisma.join(
      [...dimensions.values()].map(({ alias }) =>
        Prisma.raw(alias + '.id::text'),
      ),
    );
    source = sql`${base} AND ARRAY[${keys}] IN (SELECT ARRAY[${keys}] ${base} GROUP BY ${keys} HAVING ${Prisma.join(terms, ' AND ')})`;
  }
  const page = Number(query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000000)
    v.invalid('صفحه معتبر نیست.');
  const [summary] = await tx.$queryRaw<
    { opening: string; closing: string; total: number; missingFx: boolean }[]
  >(sql`SELECT
    trim_scale(coalesce(sum((${debit})-(${credit})) FILTER(WHERE j."documentDate"<${from}),0))::text opening,
    trim_scale(coalesce(sum((${debit})-(${credit})),0))::text closing,
    bool_or(l.currency IS NOT NULL AND l.currency<>b."baseCurrency" AND l."foreignAmount" IS NULL) AS "missingFx",
    count(*) FILTER(WHERE j."documentDate">=${from})::int total ${source}`);
  if (
    ['FOREIGN', 'BOTH'].includes(query.amountBasis ?? '') &&
    summary?.missingFx
  )
    v.rule('مبلغ ارزی ردیف سند موجود نیست.');
  const rows = await tx.$queryRaw<
    AccountingTurnoverV1['rows']
  >(sql`SELECT j.id AS "journalId",l.id AS "lineId",sub.code AS "accountCode",${query.amountBasis === 'BOTH' ? sql`trim_scale(${fxDebit})::text AS "foreignDebit",trim_scale(${fxCredit})::text AS "foreignCredit",` : Prisma.empty}j.number,j."documentDate" AS date,coalesce(nullif(l.description,''),j.description) description,
    trim_scale(${debit})::text debit,trim_scale(${credit})::text credit,
    trim_scale(${summary!.opening}::numeric + sum((${debit})-(${credit})) OVER (ORDER BY j."documentDate",j.number,j.id,l.position))::text balance
    ${source} AND j."documentDate">=${from} ORDER BY j."documentDate",j.number,j.id,l.position LIMIT 30 OFFSET ${(page - 1) * 30}`);
  return {
    opening: summary!.opening,
    closing: summary!.closing,
    total: summary!.total,
    page,
    rows,
  };
}
