import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  emptyDocumentFilter,
  readDocumentFilters,
} from './accounting-document-filter';

describe('explicit reload of saved document filters', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('distinguishes a blocked read from an empty list without exposing the exception', () => {
    vi.stubGlobal('localStorage', {
      getItem() {
        throw new Error('restricted document store');
      },
    });
    const result = readDocumentFilters('test', 'journal');
    expect(result.tone).toBe('error');
    expect(result.message).not.toContain('restricted document store');
    expect(result.filters).toEqual([]);
  });

  it.each([null, '[]'])('handles an empty list (%s)', (encoded) => {
    vi.stubGlobal('localStorage', { getItem: () => encoded });
    expect(readDocumentFilters('test', 'journal')).toMatchObject({
      tone: 'info',
      message: 'فیلتر ذخیره‌شده‌ای برای این بخش وجود ندارد.',
      filters: [],
    });
  });
  it.each(['{bad', '{}', 'null'])(
    'warns when the saved list cannot be decoded (%s)',
    (encoded) => {
      vi.stubGlobal('localStorage', { getItem: () => encoded });
      expect(readDocumentFilters('test', 'journal')).toMatchObject({
        tone: 'warning',
        filters: [],
      });
    },
  );
  it('reports an incomplete list and keeps only usable filters for this domain', () => {
    const saved = { name: 'report', filter: emptyDocumentFilter() };
    const storage = {
      getItem: () =>
        JSON.stringify([
          saved,
          { name: 'bad', filter: null },
          {
            name: 'other',
            filter: {
              ...emptyDocumentFilter(),
              children: [
                { type: 'rule', field: 'revaluationRate', operator: 'eq' },
              ],
            },
          },
        ]),
      setItem: vi.fn(),
    };
    vi.stubGlobal('localStorage', storage);
    expect(readDocumentFilters('test', 'journal')).toMatchObject({
      tone: 'warning',
      filters: [saved],
    });
    expect(storage.setItem).not.toHaveBeenCalled();
  });
  it('prompts for selection without claiming to have applied a filter', () => {
    const saved = { name: 'report', filter: emptyDocumentFilter() };
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify([saved]) });
    expect(readDocumentFilters('test', 'general')).toEqual({
      tone: 'info',
      filters: [saved],
      message: 'فیلتر موردنظر را از فهرست انتخاب کنید.',
    });
  });
});
