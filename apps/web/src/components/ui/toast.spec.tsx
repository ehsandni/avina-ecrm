import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchX } from 'lucide-react';
import { DisplayLocaleContext } from '@/i18n/locale-context';
import { ToastCard, ToastViewport } from './toast-viewport';
import {
  addToast,
  showActionFailure,
  showToast,
  subscribeToToasts,
  type VisibleToast,
} from './toast';
import {
  copyLink,
  downloadStarted,
  downloadRequested,
  downloadFailed,
  downloadLocalFile,
  reportWorkbookImport,
  withDownloadFeedback,
} from './file-feedback';

const sample: VisibleToast = {
  id: 1,
  tone: 'success',
  title: 'درخواست شما با موفقیت ثبت شد',
  description: 'کد پیگیری: ۱۲۳۴۵',
};

describe('ERP action toasts', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('only acknowledges a browser-managed link, without claiming the file is saved', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToToasts(listener);
    try {
      downloadRequested('دریافت مفاد قرارداد');
      expect(listener).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          tone: 'info',
          title: 'دریافت مفاد قرارداد',
        }),
      );
    } finally {
      unsubscribe();
    }
  });

  it('renders no stale content on the server', () => {
    expect(renderToStaticMarkup(<ToastViewport />)).toBe('');
  });

  it.each([
    ['success', 'status', 'circle-check', 5000],
    ['info', 'status', 'info', 5000],
    ['warning', 'status', 'triangle-alert', 8000],
    ['error', 'alert', 'circle-x', 8000],
  ] as const)(
    'uses the %s icon, live region, and dismiss control',
    (tone, role, icon, duration) => {
      const html = renderToStaticMarkup(
        <ToastCard message={{ ...sample, tone }} onDismiss={vi.fn()} />,
      );
      expect(html).toContain(`data-erp-toast="${tone}"`);
      expect(html).toContain(`role="${role}"`);
      expect(html).toContain('aria-atomic="true"');
      expect(html).toContain(`lucide-${icon}`);
      expect(html).toContain(sample.title);
      expect(html).toContain(sample.description);
      expect(html).toContain('aria-label="بستن اعلان"');
      expect(html).toContain('type="button"');
      expect(html).toContain(`--toast-duration:${duration}ms`);
      expect(html).toContain('<circle');
    },
  );

  it('keeps the customer lookup icon and longer duration in English', () => {
    const html = renderToStaticMarkup(
      <DisplayLocaleContext.Provider value="en">
        <ToastCard
          message={{
            tone: 'info',
            title: 'مشتری پیدا نشد',
            label: 'اعلان جست‌وجوی مشتری',
            icon: SearchX,
            description:
              'نام را بررسی کنید یا مشخصات مشتری جدید را در فرم وارد کنید.',
            durationMs: 10000,
          }}
          onDismiss={vi.fn()}
        />
      </DisplayLocaleContext.Provider>,
    );
    expect(html).toContain('lucide-search-x');
    expect(html).toContain('--toast-duration:10000ms');
    expect(html).toContain('Check the name');
    expect(html).not.toMatch(/[\u0600-\u06ff]/);
  });

  it('restarts identical messages, supersedes retries and bounds the newest-first stack', () => {
    const duplicate = addToast([sample], { ...sample, id: 2 });
    expect(duplicate.map((t) => t.id)).toEqual([2]);
    const old = { ...sample, id: 3, key: 'save', tone: 'error' as const };
    const retried = addToast([old], { ...sample, id: 4, key: 'save' });
    expect(retried.map((t) => t.id)).toEqual([4]);
    const result = [5, 6, 7, 8].reduce(
      (queue, id) => addToast(queue, { ...sample, id, key: String(id) }),
      retried,
    );
    expect(result.map((t) => t.id)).toEqual([8, 7, 6]);
  });

  it('isolates a broken listener from the operation and other listeners', () => {
    const release = subscribeToToasts(() => {
      throw new Error('test listener failure');
    });
    const receive = vi.fn();
    const unsubscribe = subscribeToToasts(receive);
    try {
      expect(() => showToast(sample)).not.toThrow();
      expect(receive).toHaveBeenCalledExactlyOnceWith(sample);
    } finally {
      unsubscribe();
      release();
    }
  });

  it('does not replay events across user scopes or display raw error details', () => {
    const receive = vi.fn();
    showToast(sample);
    const unsubscribe = subscribeToToasts(receive);
    try {
      showActionFailure('ثبت درخواست', {
        status: 403,
        message: 'private text',
      });
      showActionFailure(
        'ثبت درخواست',
        new DOMException('cancel', 'AbortError'),
      );
    } finally {
      unsubscribe();
    }
    showToast(sample);
    expect(receive).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tone: 'error' }),
    );
    expect(JSON.stringify(receive.mock.calls)).not.toContain('private text');
  });

  it('waits for the download, preserves errors and ignores aborts', async () => {
    const receive = vi.fn();
    const unsubscribe = subscribeToToasts(receive);
    try {
      const file = { name: 'private-file' };
      const completed = withDownloadFeedback(Promise.resolve(file));
      expect(receive).not.toHaveBeenCalled();
      expect(await completed).toBe(file);
      const error = new Error('private-error');
      await expect(withDownloadFeedback(Promise.reject(error))).rejects.toBe(
        error,
      );
      const abort = new DOMException('cancelled', 'AbortError');
      await expect(withDownloadFeedback(Promise.reject(abort))).rejects.toBe(
        abort,
      );
      expect(receive.mock.calls.map(([toast]) => toast.tone)).toEqual([
        'success',
        'error',
      ]);
      expect(JSON.stringify(receive.mock.calls)).not.toContain('private');
    } finally {
      unsubscribe();
    }
  });

  it('reports the local handoff only after it succeeds and handles restricted or cancelled files', () => {
    const events: string[] = [];
    const release = subscribeToToasts((message) =>
      events.push(message.tone + ' ' + message.title),
    );
    try {
      downloadLocalFile('sample', () => {
        events.push('handoff');
      });
      downloadLocalFile('report', () => {
        throw Error('private');
      });
      const failure = new Error('test handoff failed');
      expect(() =>
        downloadLocalFile(
          'preserve',
          () => {
            throw failure;
          },
          'rethrow',
        ),
      ).toThrow(failure);
      downloadFailed('cancel', new DOMException('private', 'AbortError'));
      downloadFailed('audio', { status: 403, message: 'private' });
      downloadStarted('contract');
    } finally {
      release();
    }
    expect(events).toEqual([
      'handoff',
      'success sample',
      'error report',
      'error preserve',
      'error audio',
      'success contract',
    ]);
  });

  it('summarizes each import once and warns for partial or uncertain results', () => {
    const receive = vi.fn();
    const unsubscribe = subscribeToToasts(receive);
    try {
      reportWorkbookImport([{ result: 'created' }, { result: 'created' }]);
      reportWorkbookImport([{ result: 'created' }, { result: 'failed' }, {}]);
      reportWorkbookImport([{ result: 'skipped' }, { result: 'review' }]);
      expect(receive.mock.calls.map(([toast]) => toast.tone)).toEqual([
        'success',
        'warning',
        'warning',
      ]);
      expect(receive.mock.calls[1]?.[0].title).toBe('ورود اطلاعات متوقف شد');
    } finally {
      unsubscribe();
    }
  });

  it('only confirms copying when the clipboard succeeds and never displays the link', async () => {
    const receive = vi.fn();
    const unsubscribe = subscribeToToasts(receive);
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error('blocked'))
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      expect(await copyLink('private-link')).toBe(false);
      expect(await copyLink('private-link')).toBe(true);
    } finally {
      unsubscribe();
    }
    expect(receive.mock.calls.map(([toast]) => toast.tone)).toEqual([
      'warning',
      'success',
    ]);
    expect(JSON.stringify(receive.mock.calls)).not.toContain('private-link');
  });
});

it('retains a persistent rate notice when more transient notices arrive', () => {
  const sticky = { ...sample, id: 100, durationMs: 0 };
  let items: VisibleToast[] = [sticky];
  for (let id = 1; id <= 6; id++)
    items = addToast(items, { ...sample, id, title: String(id) });
  expect(items.some((item) => item.id === 100)).toBe(true);
  expect(items).toHaveLength(4);
  const html = renderToStaticMarkup(
    <ToastCard message={sticky} onDismiss={vi.fn()} />,
  );
  expect(html).not.toContain('pathLength');
  expect(html).toContain('بستن اعلان');
});
