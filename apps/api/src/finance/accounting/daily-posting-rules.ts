import { companyKinds, requireSourceBook } from './event-book';
import {
  accountingDetailLevels,
  accountingFinancialEventLabels,
  isAccountingDetailLevelEnabled,
  type AccountingLineV1,
} from '@nora/contracts';
import { validateSetupDetail } from './accounting.accounts';
import { Prisma } from '@nora/database';
import { detailFields } from './accounting.detail-levels';
import * as v from './accounting.validation';
import { DecimalValue } from '../finance.money';
import { validateSalesContractAccountingSource } from './sales-contract-accounting.public';
import { assertCurrentApprovedSale } from '../../sales/finance-sale-review.public';
import { guestAllocationPostingSource } from '../../sales/sales-receipt-allocation.public';
import { verifiedGuestReceipt } from '../../site-commerce/guest-receipt-source.public';
import { assertFinancialProofVersion } from '../../documents/financial-proof.public';
import { servicePurchaseReviewSource } from '../../reservations/bank-obligation.public';

type Tx = Prisma.TransactionClient;
export type Effect = Prisma.AccountingPostingEffectGetPayload<object>;
export type Book = Prisma.AccountingBookGetPayload<object>;
const checkStages = [
  'REGISTERED',
  'ISSUED',
  'HANDED_OVER',
  'DEPOSITED',
  'BOUNCED',
  'RETURNED',
  'CANCELLED',
  'REPLACED',
  'ORIGINAL_APPROVED',
];
export const postingKinds = [
  ...Object.keys(accountingFinancialEventLabels).filter(
    (kind) =>
      !kind.startsWith('RECEIPT_ALLOCATION') && !kind.startsWith('PAYROLL'),
  ),
  ...['RECEIVABLE', 'PAYABLE', 'GUARANTEE'].flatMap((type) =>
    checkStages.map((stage) => type + '_' + stage),
  ),
  'GATEWAY_SETTLEMENT',
  'GUEST_GATEWAY_RECEIPT',
  'GUEST_RECEIPT_ALLOCATION',
  'TRADE_CORRECTION',
  'FUNDS_CORRECTION',
];
const components = ['amount', 'gross', 'net', 'fee'];
export function definition(input: unknown) {
  const d = v.object(input);
  const enabled = d.enabled !== false;
  const noEntry = d.noEntry === true;
  const typeId = noEntry || !enabled ? null : v.uuid(d.typeId)!;
  const entries = d.lines ?? [];
  if (
    !Array.isArray(entries) ||
    entries.length > 60 ||
    (enabled && !noEntry && entries.length < 2) ||
    (noEntry && entries.length)
  )
    v.invalid(
      'برای قاعده فعال، ردیف‌های بدهکار و بستانکار یا سیاست بدون ثبت را تعیین کنید.',
    );
  const lines = entries.map((item: unknown) => {
    const row = v.object(item);
    const side = v.text(row.side, 6, true);
    const component = v.text(row.component, 10, true);
    if (!['debit', 'credit'].includes(side) || !components.includes(component))
      v.invalid('جهت یا مبنای مبلغ آرتیکل معتبر نیست.');
    const percent = v.decimal(row.percent ?? '100')!;
    if (
      new Prisma.Decimal(percent).lte(0) ||
      new Prisma.Decimal(percent).gt(100)
    )
      v.invalid('درصد تخصیص معتبر نیست.');
    const details: Record<string, string> = {};
    for (const field of detailFields) {
      const value = v.object(row.details ?? {})[field];
      if (value)
        details[field] =
          value === '@customer' || value === '@bank' ? value : v.uuid(value)!;
    }
    return {
      accountId: v.uuid(row.accountId)!,
      side,
      component,
      percent,
      details,
      description: v.text(row.description, 350),
    };
  });
  const criteria: Record<string, string> = {};
  for (const [key, value] of Object.entries(v.object(d.criteria ?? {}))) {
    if (
      ![
        'source',
        'site',
        'partyId',
        'accountId',
        'subtype',
        'method',
        'issuerId',
      ].includes(key)
    )
      v.invalid('شرط انتخاب قاعده معتبر نیست.');
    criteria[key] = v.text(value, 160, true);
  }
  const salesTreatment = v.text(d.salesTreatment, 16);
  if (salesTreatment && !['DEFERRED', 'RECOGNIZED'].includes(salesTreatment))
    v.invalid('سیاست شناسایی درآمد معتبر نیست.');
  return { enabled, noEntry, typeId, criteria, lines, salesTreatment };
}
export async function publishRule(
  tx: Tx,
  book: Book,
  p: Record<string, unknown>,
  actorId: string,
  expected: number | undefined,
) {
  const code = v.text(p.code, 64, true),
    kind = v.text(p.kind, 64, true),
    currency = v.text(p.currency, 3, true);
  const start = v.text(p.effectiveFrom, 40, true);
  let effectiveFrom: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    const policy = await tx.accountingPostingPolicy.findUnique({
      where: { bookId: book.id },
    });
    if (!policy) v.rule('ابتدا منطقه زمانی دفتر را تعیین کنید.');
    const day = v.date(start)!;
    const [stamp] = await tx.$queryRaw<
      { ms: bigint }[]
    >`SELECT (extract(epoch from (${day}::date::timestamp AT TIME ZONE ${policy.timeZone}))*1000)::bigint AS ms`;
    effectiveFrom = new Date(Number(stamp!.ms));
  } else {
    if (!/(?:Z|[+-]\d\d:\d\d)$/.test(start))
      v.invalid('زمان شروع قاعده باید منطقه زمانی مشخص داشته باشد.');
    effectiveFrom = new Date(start);
  }
  if (
    !postingKinds.includes(kind) ||
    !/^[A-Z]{3}$/.test(currency) ||
    !Number.isFinite(effectiveFrom.getTime())
  )
    v.invalid('نوع عملیات، ارز یا تاریخ اعتبار معتبر نیست.');
  const d = definition(p.definition);
  if (
    d.enabled &&
    ['GUEST_GATEWAY_RECEIPT', 'GUEST_RECEIPT_ALLOCATION'].includes(kind)
  ) {
    const debit = d.lines.find((l) => l.side === 'debit'),
      credit = d.lines.find((l) => l.side === 'credit');
    if (
      currency !== 'IRR' ||
      d.lines.length !== 2 ||
      !debit ||
      !credit ||
      debit.accountId === credit.accountId ||
      d.lines.some(
        (l) =>
          l.component !== 'amount' ||
          !new Prisma.Decimal(l.percent).eq(100) ||
          Object.values(l.details).includes('@bank'),
      ) ||
      (kind === 'GUEST_RECEIPT_ALLOCATION' &&
        !Object.values(credit.details).includes('@customer'))
    )
      v.rule(
        'برای وجوه مهمان دو ردیف مستقل ریالی با تمام مبلغ لازم است. تخصیص باید حساب مشتری را با تفصیلی خود مشتری بستانکار کند.',
      );
  }
  if (kind === 'SALES_CONTRACT_CONFIRMED' && d.enabled && !d.salesTreatment)
    v.rule('سیاست مصوب شناسایی درآمد فروش را انتخاب کنید.');
  if (d.noEntry && !kind.startsWith('GUARANTEE_'))
    v.rule('سیاست بدون ثبت فقط برای تضمین مجاز است.');
  if (
    kind.endsWith('_CORRECTION') &&
    d.enabled &&
    !['INCREASE', 'DECREASE'].includes(d.criteria.subtype ?? '')
  )
    v.rule('جهت اصلاح باید در شرط قاعده مشخص شود.');
  const prev = await tx.accountingPostingRule.findFirst({
    where: { bookId: book.id, code },
    orderBy: { version: 'desc' },
  });
  if (
    (expected ?? 0) !== (prev?.version ?? 0) ||
    (prev &&
      (prev.kind !== kind ||
        prev.currency !== currency ||
        prev.effectiveFrom > effectiveFrom))
  )
    v.rule('نسخه، دامنه یا تاریخ قاعده با سابقه آن مطابقت ندارد.');
  if (
    d.typeId &&
    !(await tx.accountingConfiguration.findFirst({
      where: {
        id: d.typeId,
        bookId: book.id,
        active: true,
        kind: 'voucher-types',
      },
    }))
  )
    v.rule('نوع سند فعال همین دفتر را انتخاب کنید.');
  if (d.enabled && !d.noEntry) {
    for (const side of ['debit', 'credit']) {
      const entries = d.lines.filter((row) => row.side === side);
      if (!entries.length)
        v.rule('قاعده باید هر دو جهت بدهکار و بستانکار داشته باشد.');
      if (
        entries.every((row) => row.component === 'amount') &&
        !entries
          .reduce((sum, row) => sum.add(row.percent), new Prisma.Decimal(0))
          .equals(100)
      )
        v.rule('مجموع درصدهای هر جهت باید برابر صد باشد.');
    }
    if (
      kind !== 'GATEWAY_SETTLEMENT' &&
      d.lines.some((row) => row.component !== 'amount')
    )
      v.rule('مبنای ناخالص، خالص و کارمزد فقط برای تسویه درگاه معتبر است.');
  }
  for (const row of d.lines) {
    const account = await tx.accountingAccount.findFirst({
      where: {
        bookId: book.id,
        id: row.accountId,
        level: 'SUBSIDIARY',
        active: true,
      },
    });
    if (!account) v.rule('حساب معین فعال همین دفتر را انتخاب کنید.');
    const attrs = v.attributes(account.attributes);
    for (const level of accountingDetailLevels) {
      const value = row.details['detail' + level + 'Id'];
      if (!value && attrs['detail' + level + 'Required'] === true)
        v.rule('تفصیلی الزامی سطح ' + level + ' را تعیین کنید.');
      if (value && !isAccountingDetailLevelEnabled(attrs, level))
        v.rule('سطح تفصیلی انتخاب‌شده برای این حساب فعال نیست.');
      if (value && !value.startsWith('@'))
        await validateSetupDetail(tx, book.id, account, value, level);
    }
  }
  const created = await tx.accountingPostingRule.create({
    data: {
      bookId: book.id,
      kind,
      currency,
      code,
      actorId,
      effectiveFrom,
      version: (prev?.version ?? 0) + 1,
      definition: d,
    },
  });
  return { id: created.id, version: created.version };
}
export async function proposedLines(tx: Tx, book: Book, e: Effect) {
  const facts = v.object(e.facts);
  if (
    e.originalId &&
    Array.isArray(facts.priorCorrections) &&
    facts.priorCorrections.length &&
    (await tx.accountingPostingEffect.count({
      where: {
        originalId: e.originalId,
        id: { in: facts.priorCorrections.map((id) => v.uuid(id)!) },
        state: { notIn: ['POSTED', 'NO_ENTRY'] },
      },
    }))
  )
    v.rule(
      'اصلاحیه قبلی این گروه هنوز ثبت نشده است. پس از تعیین تکلیف، دوباره ارسال کنید.',
    );
  if (facts.requiresAllocation === true)
    v.rule('تخصیص اصلاحیه خرید به گروه‌های اصلی باید به تأیید مالی برسد.');
  if (e.checkEventId) {
    const checkEvent = await tx.financeCheckEvent.findFirst({
      where: {
        id: e.checkEventId,
        check: {
          bookId: book.id,
          branchId: book.branchId,
          currencyCode: e.currency,
        },
      },
      include: { check: true },
    });
    if (!checkEvent) v.rule('مدرک چک در دفتر و ارز این عملیات پیدا نشد.');
    if (e.eventId) {
      const source = await tx.financeAccountingEvent.findUniqueOrThrow({
        where: { id: e.eventId },
        select: { recordId: true },
      });
      if (
        (checkEvent.receiptId ?? checkEvent.supplierPaymentId) !==
          source.recordId ||
        !checkEvent.bankAmount?.abs().eq(e.amount)
      )
        v.rule('وصول یا پرداخت چک با حرکت بانکی مبدأ مطابقت ندارد.');
    } else if (
      checkEvent.check.type + '_' + checkEvent.action !== e.kind ||
      String(checkEvent.version) !== e.sourceVersion
    )
      v.rule('نوع یا نسخه رویداد چک معتبر نیست.');
  }
  if (e.correctionProofId)
    await assertFinancialProofVersion(tx, {
      documentId: v.uuid(facts.documentId)!,
      versionId: e.correctionProofId,
      branchId: book.branchId,
    });
  if (e.eventId) {
    const event = await tx.financeAccountingEvent.findUniqueOrThrow({
      where: { id: e.eventId },
    });
    const routed = companyKinds.includes(event.kind);
    if (routed) await requireSourceBook(tx, event.id, book.id);
    if (
      event.journalId ||
      event.branchId !== (routed ? facts.branchId : book.branchId) ||
      !event.amount.eq(e.amount) ||
      event.currency !== e.currency ||
      (!e.saleDecisionId &&
        !e.decisionId &&
        event.fingerprint !== e.sourceVersion)
    )
      v.rule('مبلغ، مالک یا نسخه رویداد تغییر کرده است.');
    if (!e.saleDecisionId)
      await validateSalesContractAccountingSource(tx, event);
  }
  if (e.saleDecisionId) {
    if (!e.contractId) v.rule('قرارداد فروش تعیین نشده است.');
    await assertCurrentApprovedSale(
      tx,
      e.contractId,
      book.id,
      e.saleDecisionId,
    );
  }
  if (e.settlementId) {
    const settlement = await tx.financeGatewaySettlement.findFirst({
      where: { id: e.settlementId, bookId: book.id, status: 'APPROVED' },
    });
    if (
      !settlement ||
      String(settlement.version) !== e.sourceVersion ||
      !settlement.amount.eq(e.amount) ||
      settlement.documentVersionId !== facts.documentVersionId
    )
      v.rule('نسخه یا مدرک تسویه درگاه تغییر کرده است.');
  }
  if (e.originalId && e.decisionId && !facts.originalKind) {
    const approved = await tx.financeOperationalRevision.findFirst({
      where: {
        id: e.decisionId,
        action: 'APPROVE',
        request: {
          contractId: e.contractId,
          branchId: String(facts.branchId),
          fiscalPeriod: { bookId: book.id },
          kind: 'CONTRACT_AMENDMENT',
        },
      },
    });
    if (!approved) v.rule('مدرک تأیید الحاقیه برای این اصلاح پیدا نشد.');
  } else if (e.decisionId) {
    const decision = await tx.financeOperationalRevision.findUnique({
      where: { id: e.decisionId },
      include: { request: true },
    });
    if (
      !decision ||
      decision.action !== 'APPROVE' ||
      decision.request.branchId !== facts.branchId ||
      decision.request.fiscalPeriodId !== e.periodId ||
      decision.request.status !== decision.toStatus ||
      String(decision.request.sourceVersion) !== e.sourceVersion ||
      !decision.request.amount.eq(
        e.originalId ? String(facts.approvedTotal) : e.amount,
      )
    )
      v.rule('تصمیم خرید یا نسخه منبع معتبر نیست.');
    if (decision.request.servicePurchaseId) {
      const source = await servicePurchaseReviewSource(
        tx,
        decision.request.servicePurchaseId,
        [decision.request.branchId],
      );
      if (
        !source ||
        (!e.originalId && source.superseded) ||
        String(source.version) !== e.sourceVersion
      )
        v.rule('نسخه خرید خدمات جایگزین شده است.');
    }
    if (decision.request.ticketCostId) {
      const cost = await tx.financeTicketPurchaseCostRevision.findUnique({
        where: { id: decision.request.ticketCostId },
      });
      if (
        !cost ||
        cost.branchId !== decision.request.branchId ||
        (cost.bookId && cost.bookId !== book.id) ||
        (!e.originalId &&
          (await tx.financeTicketPurchaseCostRevision.count({
            where: { requestId: cost.requestId, version: { gt: cost.version } },
          })))
      )
        v.rule('نسخه خرید بلیت جایگزین شده است.');
    }
  }
  const versions = await tx.accountingPostingRule.findMany({
    where: {
      bookId: book.id,
      kind: e.kind,
      currency: e.currency,
      effectiveFrom: { lte: e.approvedAt },
    },
    orderBy: [{ code: 'asc' }, { version: 'desc' }],
  });
  const seen = new Set<string>();
  const matches = versions.filter((r) => {
    if (seen.has(r.code)) return false;
    seen.add(r.code);
    const d = definition(r.definition);
    return (
      d.enabled &&
      Object.entries(d.criteria).every(([k, val]) => facts[k] === val)
    );
  });
  if (matches.length !== 1)
    v.rule(
      matches.length
        ? 'چند قاعده مصوب منطبق است.'
        : 'قاعده مصوب منطبق پیدا نشد.',
    );
  const rule = matches[0]!,
    d = definition(rule.definition);
  if (e.ruleId && e.ruleId !== rule.id)
    v.rule('نسخه قاعده تغییر کرده است. بررسی مجدد لازم است.');
  if (d.noEntry) return { ruleId: rule.id, typeId: null, lines: [] };
  const foreign = book.baseCurrency !== e.currency;
  const fx = foreign
    ? await tx.accountingFxSnapshot.findMany({
        where: {
          bookId: book.id,
          currency: e.currency,
          status: 'APPROVED',
          validFrom: { lte: e.occurredAt },
          validTo: { gte: e.occurredAt },
        },
        take: 2,
      })
    : [];
  if (
    foreign &&
    (fx.length !== 1 ||
      !fx[0]?.approverId ||
      fx[0].makerId === fx[0].approverId)
  )
    v.rule('نرخ مصوب یکتای تاریخ عملیات پیدا نشد.');
  const edits = e.override ? v.object(e.override) : {};
  if (e.guestReceiptId || e.guestAllocationId) {
    if (
      Object.values(edits).some(
        (edit) => v.object(edit).accountId || v.object(edit).details,
      )
    )
      v.rule('تغییر حساب یا تفصیلی وجوه مهمان به نگاشت مصوب جدید نیاز دارد.');
  }
  const lines: AccountingLineV1[] = [];
  for (const [index, entry] of d.lines.entries()) {
    const value =
      entry.component === 'amount'
        ? e.amount.toString()
        : v.decimal(facts[entry.component])!;
    const part = DecimalValue.parse(value).multiply(
      DecimalValue.parse(new Prisma.Decimal(entry.percent).div(100).toFixed()),
    );
    if (part.isZero) continue;
    const base = fx[0]
      ? part
          .multiply(DecimalValue.parse(fx[0].rate.toString()))
          .round(
            book.baseCurrency === 'IRR' ? 0 : 2,
            book.baseCurrency === 'IRR' ? 'HALF_UP' : 'HALF_EVEN',
          )
      : part;
    const custom = v.object(edits[String(index)] ?? {});
    const details: Record<string, string> = {};
    for (const field of detailFields) {
      const value = v.object(custom.details ?? entry.details)[field];
      if (value === '@customer' || value === '@bank') {
        const owner =
          value === '@bank'
            ? { sourceAccountId: v.uuid(facts.accountId)! }
            : { customerId: v.uuid(facts.customerId ?? facts.partyId)! };
        const rows = await tx.accountingDetail.findMany({
          where: { bookId: book.id, ...owner, active: true },
          take: 2,
          select: { id: true },
        });
        if (rows.length !== 1)
          v.rule('تفصیلی یکتای طرف حساب یا بانک در دفتر تعیین نشده است.');
        details[field] = rows[0]!.id;
      } else if (value) details[field] = v.uuid(value)!;
    }
    const description = v
      .text(custom.description ?? entry.description, 350)
      .replaceAll(
        '{reference}',
        String(facts.trackingNumber ?? facts.reference ?? ''),
      );
    const title =
      description || accountingFinancialEventLabels[e.kind] || e.kind;
    const [line] = v.lines(
      [
        {
          ...details,
          accountId: v.uuid(custom.accountId ?? entry.accountId),
          description:
            e.kind.startsWith('GUARANTEE_') && !title.includes('چک تضمین')
              ? 'چک تضمین · ' + title
              : title,
          debit: entry.side === 'debit' ? base.toString() : '0',
          credit: entry.side === 'credit' ? base.toString() : '0',
          currency: foreign ? e.currency : null,
          foreignAmount: fx[0] ? part.toString() : null,
          rate: fx[0]?.rate.toString(),
          fxSnapshotId: fx[0]?.id,
          attributes: {
            dailyEffectId: e.id,
            dailyRulePosition: String(index),
            ruleId: rule.id,
            sourceOccurredAt: e.occurredAt.toISOString(),
            trackingNumber: String(
              facts.trackingNumber ?? facts.reference ?? '',
            ),
            trackingDate: String(
              facts.trackingDate ?? e.occurredAt.toISOString().slice(0, 10),
            ),
          },
        },
      ],
      true,
    );
    lines.push(line!);
  }
  if (!v.totals(lines).balanced)
    v.rule('گروه آرتیکل‌های این عملیات تراز نیست.');
  // A balanced group must also consume the approved amount exactly once on each side.
  for (const side of ['debit', 'credit'] as const) {
    const gross = lines
      .filter((line) => line[side] !== '0')
      .reduce(
        (n, line) =>
          n.add(DecimalValue.parse(foreign ? line.foreignAmount! : line[side])),
        DecimalValue.zero(),
      );
    const control =
      e.kind === 'GATEWAY_SETTLEMENT'
        ? v.decimal(facts.gross)!
        : e.amount.toString();
    if (gross.compare(DecimalValue.parse(control)) !== 0)
      v.rule('جمع آرتیکل‌ها با مبلغ مصوب مبدأ برابر نیست.');
  }
  if (e.guestReceiptId) {
    const source = await verifiedGuestReceipt(tx, e.guestReceiptId);
    if (
      source.branchId !== book.branchId ||
      !source.amountRial.eq(e.amount) ||
      source.attempt !== e.sourceVersion
    )
      v.rule('رسید تأییدشده با مبلغ یا نسخه اثر مطابقت ندارد.');
  }
  if (e.guestAllocationId) {
    const allocation = await guestAllocationPostingSource(
      tx,
      e.guestAllocationId,
      book.id,
      book.branchId,
    );
    if (
      !allocation?.websiteReceiptId ||
      allocation.matchedCustomerId !== facts.customerId ||
      allocation.targetContractId !== e.contractId ||
      allocation.fingerprint !== e.sourceVersion ||
      !allocation.amount.eq(e.amount)
    )
      v.rule('تخصیص تأییدشده با منبع ثبت مطابقت ندارد.');
    const basis = await tx.accountingPostingEffect.findFirst({
      where: {
        guestReceiptId: allocation.websiteReceiptId,
        bookId: book.id,
        currency: e.currency,
        state: 'POSTED',
        slot: { journal: { status: 'POSTED' } },
      },
      include: { lines: { include: { line: true } } },
    });
    const suspense = basis?.lines.find((l) => l.line.credit.gt(0))?.line;
    const clearing = basis?.lines.find((l) => l.line.debit.gt(0))?.line;
    const debit = lines.find((l) => new Prisma.Decimal(l.debit).gt(0)),
      credit = lines.find((l) => new Prisma.Decimal(l.credit).gt(0));
    if (
      !basis ||
      !suspense ||
      !clearing ||
      !debit ||
      !credit ||
      lines.length !== 2 ||
      debit.accountId !== suspense.accountId ||
      credit.accountId === clearing.accountId ||
      credit.accountId === debit.accountId ||
      detailFields.some(
        (field) => (debit[field] ?? null) !== suspense[field],
      ) ||
      !new Prisma.Decimal(debit.debit)
        .mul(basis.amount)
        .eq(suspense.credit.mul(e.amount))
    )
      v.rule(
        'ابتدا ثبت قطعی وجه شناسایی‌نشده و نگاشت انتقال از همان حساب و تفصیلی به مشتری را بررسی کنید.',
      );
  }
  return { ruleId: rule.id, typeId: d.typeId, lines };
}
