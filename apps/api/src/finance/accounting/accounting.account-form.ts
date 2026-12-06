import {
  accountingDetailLevelLimit,
  accountingDetailLevels,
  defaultAccountingDetailLevel,
  maxAccountingDetailLevel,
  type AccountingAttributes,
  type AccountingDetailIds,
} from '@nora/contracts';
import * as v from './accounting.validation';

const choices: Record<string, string[]> = {
  accountType: ['PERMANENT', 'TEMPORARY', 'MEMORANDUM'],
  natureControlScope: ['NONE', 'ACCOUNT', 'ALL_DETAILS', 'SELECTED_DETAIL'],
  taxAccountKind: ['TAX', 'TAXABLE'],
  taxType: [
    'مالیات بر ارزش افزوده پرداختنی',
    'عوارض پرداختنی',
    'پیش پرداخت مالیات بر ارزش افزوده',
    'پیش پرداخت عوارض',
    'مالیات تکلیفی',
  ],
  taxItemOrService: ['کالا', 'خدمت'],
  taxPurchaseOrSale: ['خرید', 'فروش'],
  taxState: ['مشمول', 'معاف'],
  taxTransactionType: ['داخلی', 'خارجی'],
};
export function validateAccountForm(
  attrs: AccountingAttributes,
  permanent: boolean,
) {
  for (const [key, allowed] of Object.entries(choices))
    if (attrs[key] && !allowed.includes(String(attrs[key])))
      v.invalid('گزینه فرم حساب معتبر نیست.');
  if (attrs.accountType && (attrs.accountType !== 'TEMPORARY') !== permanent)
    v.invalid('نوع حساب و دائمی بودن آن سازگار نیست.');
  if (attrs.taxAccountKind === 'TAX' && !attrs.taxType)
    v.invalid('نوع مالیاتی را انتخاب کنید.');
  if (
    attrs.natureControlScope &&
    (attrs.natureControlScope === 'NONE') !==
      (!attrs.natureControl || attrs.natureControl === 'NONE')
  )
    v.invalid('محدوده کنترل ماهیت با سیاست کنترل سازگار نیست.');
  const limit = accountingDetailLevelLimit(attrs);
  const titles = attrs.detailLevelTitles;
  if (titles !== undefined) {
    if (!Array.isArray(titles) || titles.length > limit - 3)
      v.invalid('سطح تفصیلی خارج از محدوده حساب است.');
    for (const title of titles) v.text(title, 80);
  }
  const levelKeys = /^detail(\d+)(?:TypeId|TypeIds|NatureTypeIds|Required)$/;
  for (const key of Object.keys(attrs)) {
    const match = levelKeys.exec(key);
    if (
      match &&
      !accountingDetailLevels.some(
        (level) => String(level) === match[1] && level <= limit,
      )
    )
      v.invalid('سطح تفصیلی خارج از محدوده حساب است.');
  }
  if (
    attrs.detailLevelLimit !== undefined &&
    (typeof attrs.detailLevelLimit !== 'string' ||
      !/^\d+$/.test(attrs.detailLevelLimit) ||
      Number(attrs.detailLevelLimit) < defaultAccountingDetailLevel ||
      Number(attrs.detailLevelLimit) > maxAccountingDetailLevel)
  )
    v.invalid('حداکثر سطح تفصیلی معتبر نیست.');
  if (
    attrs.detailLevels !== undefined &&
    (!Array.isArray(attrs.detailLevels) ||
      attrs.detailLevels.some(
        (n) =>
          !accountingDetailLevels.some(
            (level) => String(level) === n && level <= limit,
          ),
      ) ||
      new Set(attrs.detailLevels).size !== attrs.detailLevels.length)
  )
    v.invalid('سطوح تفصیلی معتبر نیست.');
  for (const n of accountingDetailLevels) {
    const required = attrs[`detail${n}Required`];
    if (required !== undefined && typeof required !== 'boolean')
      v.invalid('وضعیت سطح تفصیلی معتبر نیست.');
    if (
      (n > 6 || Array.isArray(attrs.detailLevels)) &&
      required &&
      !(
        Array.isArray(attrs.detailLevels) &&
        attrs.detailLevels.includes(String(n))
      )
    )
      v.invalid('سطح تفصیلی اجباری باید فعال باشد.');
    for (const suffix of ['TypeIds', 'NatureTypeIds']) {
      const ids = attrs[`detail${n}${suffix}`];
      if (ids !== undefined) {
        if (!Array.isArray(ids)) v.invalid('انواع تفصیلی معتبر نیست.');
        for (const id of ids) v.uuid(id);
      }
    }
    const controlled = attrs[`detail${n}NatureTypeIds`] as string[] | undefined;
    const allowed =
      (attrs[`detail${n}TypeIds`] as string[] | undefined) ??
      (attrs[`detail${n}TypeId`] ? [String(attrs[`detail${n}TypeId`])] : []);
    if (controlled?.some((id) => !allowed.includes(id)))
      v.invalid('نوع تفصیلی کنترل ماهیت باید در انواع مجاز انتخاب شود.');
  }
  if (attrs.defaultDescriptions) {
    let rows: unknown;
    try {
      rows = JSON.parse(String(attrs.defaultDescriptions));
    } catch {
      v.invalid('شرح‌های پیش فرض معتبر نیست.');
    }
    if (!Array.isArray(rows) || rows.length > 100)
      v.invalid('شرح‌های پیش فرض معتبر نیست.');
    for (const row of rows) {
      const item = v.object(row);
      v.text(item.text, 2000);
      v.text(item.textEn, 2000);
    }
  }
}

/** Account balance always participates; detail scopes add cumulative level balances. */
export function accountControlFilters(
  attrs: AccountingAttributes,
  row: AccountingDetailIds,
  typeIds: Record<string, string>,
): Record<string, string>[] {
  const filters: Record<string, string>[] = [{}];
  const prefix: Record<string, string> = {};
  for (const n of accountingDetailLevels) {
    const id = row[`detail${n}Id`];
    if (!id) continue;
    prefix[`detail${n}Id`] = id;
    const selected = attrs[`detail${n}NatureTypeIds`];
    if (
      attrs.natureControlScope === 'ALL_DETAILS' ||
      (attrs.natureControlScope === 'SELECTED_DETAIL' &&
        Array.isArray(selected) &&
        selected.includes(typeIds[id] ?? ''))
    )
      filters.push({ ...prefix });
  }
  return filters;
}
