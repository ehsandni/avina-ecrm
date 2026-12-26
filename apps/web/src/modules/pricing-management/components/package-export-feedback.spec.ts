import { describe, expect, it } from 'vitest';
import { packageExportFeedback } from './package-export-feedback';

const origin = 'https://erp.example';
const frame = {} as Window;
const signal = { type: 'rubi-package-export', kind: 'package', ok: true };
function receive(data: unknown, source = frame, from = origin) {
  return packageExportFeedback({ data, source, origin: from }, frame, origin);
}

describe('package export results from the embedded generator', () => {
  it.each([
    ['package', 'خروجی پکیج'],
    ['gallery', 'خروجی گالری پکیج'],
    ['banner', 'خروجی بنر'],
    ['combo', 'خروجی بنر ترکیبی'],
    ['sticker', 'خروجی استیکر'],
    ['charter', 'خروجی اکسل چارتری'],
  ])('reports only a confirmed %s result', (kind, title) => {
    const done = receive({ ...signal, kind });
    expect(done).toMatchObject({ key: title, title, tone: 'success' });
    const failed = receive({
      ...signal,
      kind,
      ok: false,
      message: 'sensitive-file-name',
    });
    expect(failed).toMatchObject({ key: title, title, tone: 'error' });
    expect(failed?.description).not.toContain('sensitive-file-name');
  });

  it('ignores other editors, standalone windows and different origins', () => {
    expect(receive(signal, {} as Window)).toBeUndefined();
    expect(receive(signal, frame, 'https://example.net')).toBeUndefined();
    expect(
      packageExportFeedback(
        { data: signal, source: null, origin },
        null,
        origin,
      ),
    ).toBeUndefined();
  });

  it('does not duplicate daily publication, previews or incomplete events', () => {
    for (const data of [
      null,
      {},
      { ...signal, ok: 1 },
      { ...signal, kind: 'unknown' },
      { ...signal, type: 'rubi-daily-package-publish' },
      { ...signal, type: 'rubi-package-ready' },
    ])
      expect(receive(data)).toBeUndefined();
  });
});
