import {
  accountingDetailLevels,
  accountingDetailLevelLimit,
  accountingDetailTypeIds as detailTypeIds,
  isAccountingDetailLevelEnabled,
  maxAccountingDetailLevel,
  type AccountingAccountV1,
  type AccountingAttributes,
  type AccountingDetailLevel,
} from '@nora/contracts';

export const accountTypeOptions = [
  ['PERMANENT', 'دائم'],
  ['TEMPORARY', 'موقت'],
  ['MEMORANDUM', 'انتظامی'],
] as const;
export const accountNatureOptions = [
  ['ANY', 'مهم نیست'],
  ['DEBIT', 'بدهکار'],
  ['CREDIT', 'بستانکار'],
] as const;
export const natureControlOptions = [
  ['NONE', 'بدون کنترل'],
  ['ACCOUNT', 'معین'],
  ['ALL_DETAILS', 'معین و تمام سطوح تفصیلی'],
  ['SELECTED_DETAIL', 'معین و تفصیل انتخابی'],
] as const;
export const taxTypeOptions = [
  'مالیات بر ارزش افزوده پرداختنی',
  'عوارض پرداختنی',
  'پیش پرداخت مالیات بر ارزش افزوده',
  'پیش پرداخت عوارض',
  'مالیات تکلیفی',
];
export const subsidiaryTabs = [
  'سطوح تفصیلی',
  'طرف مقابل',
  'تعیین ویژگی مالیاتی',
  'شرح های پیش فرض',
] as const;
export type ChartDraft = {
  code: string;
  title: string;
  titleEn: string;
  description: string;
  level: AccountingAccountV1['level'];
  parentId: string;
  nature: AccountingAccountV1['nature'];
  active: boolean;
  attributes: AccountingAttributes;
};

/** Creation is always relative to a tree node; a subsidiary is a leaf. */
export function chartChildAction(parent?: AccountingAccountV1) {
  if (parent && (!parent.active || parent.level === 'SUBSIDIARY')) return null;
  return parent?.level === 'GROUP'
    ? { level: 'GENERAL' as const, parentId: parent.id, label: 'حساب کل جدید' }
    : parent?.level === 'GENERAL'
      ? {
          level: 'SUBSIDIARY' as const,
          parentId: parent.id,
          label: 'حساب معین جدید',
        }
      : { level: 'GROUP' as const, parentId: '', label: 'گروه حساب جدید' };
}

export type ChartDetailLevel = AccountingDetailLevel;
export { detailTypeIds };

export const chartDetailLevelTitles = {
  4: 'سطح چهار',
  5: 'سطح پنج',
  6: 'سطح شش',
  7: 'سطح هفت',
  8: 'سطح هشت',
  9: 'سطح نه',
  10: 'سطح ده',
  11: 'سطح یازده',
  12: 'سطح دوازده',
} as const;

export function chartDetailLevelTitle(
  attributes: AccountingAttributes,
  level: ChartDetailLevel,
) {
  const titles = attributes.detailLevelTitles;
  return (
    (Array.isArray(titles) && titles[level - 4]?.trim()) ||
    chartDetailLevelTitles[level]
  );
}

export function setChartDetailLevelTitle(
  attributes: AccountingAttributes,
  level: ChartDetailLevel,
  value: string,
) {
  const previous = attributes.detailLevelTitles;
  const titles = chartDetailLevels(attributes).map((n) =>
    n === level
      ? value
      : Array.isArray(previous)
        ? (previous[n - 4] ?? '')
        : '',
  );
  return { ...attributes, detailLevelTitles: titles };
}

export function chartDetailLevels(attributes: AccountingAttributes) {
  return accountingDetailLevels.filter(
    (level) => level <= accountingDetailLevelLimit(attributes),
  );
}

export function addChartDetailLevel(attributes: AccountingAttributes) {
  const limit = accountingDetailLevelLimit(attributes);
  return limit < maxAccountingDetailLevel
    ? { ...attributes, detailLevelLimit: String(limit + 1) }
    : attributes;
}

export function changeChartDetailLevel(
  attributes: AccountingAttributes,
  level: ChartDetailLevel,
  checked: boolean,
): AccountingAttributes {
  return {
    ...attributes,
    detailLevels: chartDetailLevels(attributes)
      .filter((item) =>
        item === level
          ? checked
          : isAccountingDetailLevelEnabled(attributes, item),
      )
      .map(String),
    [`detail${level}Required`]: checked,
  };
}

export function changeDetailType(
  attributes: AccountingAttributes,
  level: ChartDetailLevel,
  id: string,
  checked: boolean,
): AccountingAttributes {
  const selected = detailTypeIds(attributes, level);
  const ids = checked
    ? [...new Set([...selected, id])]
    : selected.filter((value) => value !== id);
  const next: AccountingAttributes = {
    ...attributes,
    [`detail${level}TypeIds`]: ids,
  };
  if (checked && !isAccountingDetailLevelEnabled(attributes, level)) {
    const enabled = changeChartDetailLevel(attributes, level, true);
    next.detailLevels = enabled.detailLevels!;
    if (level > 6) next[`detail${level}Required`] = true;
  }
  delete next[`detail${level}TypeId`];
  const controlled = next[`detail${level}NatureTypeIds`];
  if (Array.isArray(controlled))
    next[`detail${level}NatureTypeIds`] = controlled.filter((value) =>
      ids.includes(value),
    );
  return next;
}
export function accountToDraft(account: AccountingAccountV1): ChartDraft {
  return {
    code: account.code,
    title: account.title,
    titleEn: account.titleEn ?? '',
    description:
      account.description ?? String(account.attributes.description ?? ''),
    level: account.level,
    parentId: account.parentId ?? '',
    nature: account.nature,
    active: account.active,
    attributes: {
      ...account.attributes,
      accountType:
        account.attributes.accountType ??
        (account.permanent ? 'PERMANENT' : 'TEMPORARY'),
      natureControlScope:
        account.attributes.natureControlScope ??
        (account.attributes.natureControl &&
        account.attributes.natureControl !== 'NONE'
          ? 'ACCOUNT'
          : 'NONE'),
    },
  };
}
export function chartPayload(draft: ChartDraft, id?: string) {
  const attributes = { ...draft.attributes };
  // Keep a legacy warning policy when an existing record is opened and saved.
  attributes.natureControl =
    attributes.natureControlScope === 'NONE'
      ? 'NONE'
      : attributes.natureControl === 'WARN'
        ? 'WARN'
        : 'BLOCK';
  if (attributes.multiCurrency !== true) attributes.revaluable = false;
  for (const n of accountingDetailLevels) {
    const ids = attributes[`detail${n}TypeIds`];
    if (Array.isArray(ids)) {
      delete attributes[`detail${n}TypeId`];
      const controlled = attributes[`detail${n}NatureTypeIds`];
      if (Array.isArray(controlled))
        attributes[`detail${n}NatureTypeIds`] = controlled.filter((id) =>
          ids.includes(id),
        );
    }
  }
  return {
    ...draft,
    ...(id ? { id } : {}),
    attributes,
    permanent: attributes.accountType !== 'TEMPORARY',
  };
}
export function descriptionRows(
  attributes: AccountingAttributes,
): { text: string; textEn: string }[] {
  try {
    const rows: unknown = JSON.parse(
      String(attributes.defaultDescriptions ?? '[]'),
    );
    return Array.isArray(rows)
      ? rows.filter(
          (row): row is { text: string; textEn: string } =>
            !!row &&
            typeof row.text === 'string' &&
            typeof row.textEn === 'string',
        )
      : [];
  } catch {
    return [];
  }
}
