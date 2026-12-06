import { describe, expect, it } from 'vitest';
import type { AccountingAccountV1 } from '@nora/contracts';
import {
  accountToDraft,
  addChartDetailLevel,
  chartDetailLevels,
  changeChartDetailLevel,
  setChartDetailLevelTitle,
  chartDetailLevelTitle,
  chartPayload,
  descriptionRows,
  changeDetailType,
  detailTypeIds,
  chartChildAction,
} from './accounting-chart-form';

const account: AccountingAccountV1 = {
  id: 'account',
  bookId: 'book',
  code: '111001',
  title: 'Example',
  titleEn: 'English',
  parentId: 'parent',
  level: 'SUBSIDIARY',
  nature: 'DEBIT',
  permanent: true,
  active: true,
  version: 3,
  attributes: {
    description: 'Preserve me',
    natureControl: 'WARN',
    detail4TypeId: 'type-a',
    counterpartId: 'counterpart',
    multiCurrency: true,
    revaluable: true,
    defaultDescriptions: '[{"text":"A","textEn":"B"}]',
  },
};
describe('chart editor persistence', () => {
  it('creates only the next legal level under the exact selected parent, with no child under a subsidiary', () => {
    expect(chartChildAction()).toEqual({
      level: 'GROUP',
      parentId: '',
      label: 'گروه حساب جدید',
    });
    expect(
      chartChildAction({
        ...account,
        id: 'group',
        level: 'GROUP',
        code: '001',
      }),
    ).toEqual({ level: 'GENERAL', parentId: 'group', label: 'حساب کل جدید' });
    expect(
      chartChildAction({
        ...account,
        id: 'general',
        level: 'GENERAL',
        code: '00102',
      }),
    ).toEqual({
      level: 'SUBSIDIARY',
      parentId: 'general',
      label: 'حساب معین جدید',
    });
    expect(chartChildAction(account)).toBeNull();
    expect(
      chartChildAction({ ...account, level: 'GROUP', active: false }),
    ).toBeNull();
    expect(account.code).toBe('111001');
  });

  it('round-trips custom level titles without changing the independently active or mandatory levels', () => {
    const input = { detailLevels: ['7'], detail7Required: false };
    const attributes = setChartDetailLevelTitle(input, 7, 'طرف قرارداد');
    expect(
      chartDetailLevelTitle(
        chartPayload({ ...accountToDraft(account), attributes }).attributes,
        7,
      ),
    ).toBe('طرف قرارداد');
    expect(chartDetailLevelTitle(attributes, 6)).toBe('سطح شش');
    expect(attributes).toMatchObject(input);
  });
  it('adds account-specific dimensions from level eight to twelve and keeps intervening levels optional', () => {
    const defaults = { detailLevels: ['4', '6'], detail6Required: true };
    expect(chartDetailLevels(defaults)).toEqual([4, 5, 6, 7, 8]);
    let next = defaults;
    for (let i = 0; i < 4; i++)
      next = addChartDetailLevel(next) as typeof defaults;
    expect(chartDetailLevels(next).at(-1)).toBe(12);
    expect(addChartDetailLevel(next)).toBe(next);
    expect(chartDetailLevels(defaults).at(-1)).toBe(8);
    const selected = changeDetailType(next, 7, 'person', true);
    const disabled = changeChartDetailLevel(selected, 6, false);
    expect(disabled).toMatchObject({
      detailLevels: ['4', '7'],
      detail6Required: false,
      detail7Required: true,
      detail7TypeIds: ['person'],
      detailLevelLimit: '12',
    });
    expect(
      chartPayload({ ...accountToDraft(account), attributes: disabled })
        .attributes,
    ).toMatchObject({ detail7TypeIds: ['person'], detailLevelLimit: '12' });
  });
  it('keeps choices independent across all three levels and persists the newly exposed level', () => {
    const original = {
      detailLevels: ['4'],
      detail4TypeIds: ['cash'],
      detail6TypeIds: ['company'],
      detail5Required: false,
    };
    const edited = changeDetailType(original, 5, 'person', true);
    const draft = accountToDraft({ ...account, attributes: edited });
    const reopened = accountToDraft({ ...account, ...chartPayload(draft) });
    expect(detailTypeIds(reopened.attributes, 4)).toEqual(['cash']);
    expect(detailTypeIds(reopened.attributes, 5)).toEqual(['person']);
    expect(detailTypeIds(reopened.attributes, 6)).toEqual(['company']);
    expect(reopened.attributes.detailLevels).toEqual(['4', '5']);
    expect(reopened.attributes.detail5Required).toBe(false);
    expect(original.detailLevels).toEqual(['4']);
  });
  it('removes only the edited level choice and its nature control, including legacy choices', () => {
    const original = {
      detail4TypeId: 'cash',
      detail4NatureTypeIds: ['cash'],
      detail5TypeIds: ['cash'],
    };
    const edited = changeDetailType(original, 4, 'cash', false);
    expect(detailTypeIds(edited, 4)).toEqual([]);
    expect(edited.detail4TypeId).toBeUndefined();
    expect(edited.detail4NatureTypeIds).toEqual([]);
    expect(detailTypeIds(edited, 5)).toEqual(['cash']);
    expect(original.detail4TypeId).toBe('cash');
  });
  it('keeps existing description, warning policy, references and hidden-tab data on save', () => {
    const payload = chartPayload(accountToDraft(account), account.id);
    expect(payload.description).toBe('Preserve me');
    expect(payload.attributes).toMatchObject(account.attributes);
    expect(payload.attributes.natureControlScope).toBe('ACCOUNT');
    expect(payload.parentId).toBe('parent');
    expect(descriptionRows(payload.attributes)).toEqual([
      { text: 'A', textEn: 'B' },
    ]);
  });
  it('preserves an actual temporary account instead of resetting its type', () => {
    const draft = accountToDraft({ ...account, permanent: false });
    expect(draft.attributes.accountType).toBe('TEMPORARY');
    expect(chartPayload(draft).permanent).toBe(false);
  });
  it('migrates an edited type selection without a stale single-type constraint', () => {
    const draft = accountToDraft(account);
    draft.attributes.detail4TypeIds = ['type-b'];
    draft.attributes.detail4NatureTypeIds = ['type-a', 'type-b'];
    const payload = chartPayload(draft);
    expect(payload.attributes.detail4TypeId).toBeUndefined();
    expect(payload.attributes.detail4NatureTypeIds).toEqual(['type-b']);
    expect(account.attributes.detail4TypeId).toBe('type-a');
  });
  it('clears revaluation when currency is disabled and supports neutral nature', () => {
    const draft = accountToDraft(account);
    draft.nature = 'ANY';
    draft.attributes.multiCurrency = false;
    expect(chartPayload(draft)).toMatchObject({
      nature: 'ANY',
      attributes: { revaluable: false },
    });
  });
});
