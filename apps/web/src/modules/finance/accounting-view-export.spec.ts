import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  accountingViewRows,
  exportAccountingRows,
} from './accounting-view-export';
class Field {
  id = '';
  type = 'text';
  constructor(
    public value: string,
    private label: string,
    private sensitive = false,
  ) {}
  closest(selector: string) {
    return this.sensitive && selector.includes('data-accounting-sensitive')
      ? {}
      : null;
  }
  getAttribute(name: string) {
    return name === 'aria-label' ? this.label : null;
  }
}
class InputField extends Field {}
class TextAreaField extends Field {
  override type = 'textarea';
}
class SelectField extends Field {}
afterEach(() => vi.unstubAllGlobals());
describe('accounting export secret exclusions', () => {
  it('never collects a sensitive PEM textarea while retaining public fields', () => {
    vi.stubGlobal('HTMLInputElement', InputField);
    vi.stubGlobal('HTMLTextAreaElement', TextAreaField);
    vi.stubGlobal('HTMLSelectElement', SelectField);
    const fields = [
      new InputField('Synthetic public title', 'عنوان'),
      new TextAreaField('SYNTHETIC PRIVATE KEY MATERIAL', 'کلید خصوصی', true),
    ];
    const root = {
      querySelectorAll: (selector: string) =>
        selector === 'input,textarea,select' ? fields : [],
    };
    expect(accountingViewRows(root as unknown as HTMLElement)).toEqual([
      ['عنوان', 'Synthetic public title'],
    ]);
  });
});

describe('scoped financial exports', () => {
  it('rejects a stale spreadsheet before starting a download', async () => {
    await expect(
      exportAccountingRows([['001']], 'xlsx', () => false),
    ).rejects.toThrow('زمینه گزارش تغییر کرده است.');
  });
  it('checks the active user context again after waiting for PDF fonts', async () => {
    const createElement = vi.fn();
    vi.stubGlobal('document', {
      fonts: { ready: Promise.resolve() },
      createElement,
    });
    let active = true;
    const pending = exportAccountingRows([['001']], 'pdf', () => active);
    active = false;
    await expect(pending).rejects.toThrow('زمینه گزارش تغییر کرده است.');
    expect(createElement).not.toHaveBeenCalled();
  });
  it('rejects oversized PDFs before allocating any canvas', async () => {
    await expect(
      exportAccountingRows(
        Array.from({ length: 3401 }, () => ['0']),
        'pdf',
      ),
    ).rejects.toThrow('صد صفحه');
  });
});
