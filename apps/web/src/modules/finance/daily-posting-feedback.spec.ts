import { describe, expect, it, vi } from 'vitest';
import { subscribeToToasts } from '@/components/ui/toast';
import { dailyBatchResult, dailyBatchTitle } from './daily-posting-feedback';
import { loadExportData } from './accounting-view-export';

describe('daily posting results', () => {
  it.each([
    ['daily-run', 'اجرای ثبت روزانه'],
    ['daily-finalize', 'تأیید نهایی سند روزانه'],
  ])(
    'reports one business outcome for %s without exposing accounting data',
    (action, title) => {
      expect(dailyBatchTitle(action)).toBe(title);
      for (const [result, tone] of [
        [{ state: 'POSTED', posted: 1 }, 'success'],
        [{ state: 'POSTED', failed: 2 }, 'warning'],
        [{ state: 'POSTED', alreadyPosted: 1 }, 'info'],
        [{ state: 'POSTED', posted: 0, alreadyPosted: 0, retry: true }, 'info'],
        [{ state: 'ERROR' }, 'error'],
        [{ state: 'BLOCKED' }, 'warning'],
        [{ state: 'PREPARED' }, 'info'],
        [{ state: 'PREPARED', failed: 1 }, 'warning'],
        [{ state: 'DEFERRED', failed: 1 }, 'warning'],
        [{ state: 'DEFERRED' }, 'info'],
        [{ state: 'EMPTY' }, 'info'],
        [{ state: 'NO_ENTRY' }, 'info'],
        [{ state: 'RUNNING' }, 'info'],
        [{ state: 'UNRECOGNIZED' }, 'warning'],
      ] as const) {
        const toast = dailyBatchResult(title, {
          ...result,
          journalId: 'private-id',
          reason: 'private-payload',
        });
        expect(toast).toMatchObject({
          key: title,
          title,
          tone,
          description: expect.any(String),
        });
        expect(JSON.stringify(toast)).not.toContain('private');
      }
      expect(dailyBatchResult(title, null).tone).toBe('warning');
    },
  );

  it('leaves other accounting commands to the shared observer', () => {
    expect(dailyBatchTitle('daily-retry')).toBeUndefined();
    expect(dailyBatchTitle('daily-policy')).toBeUndefined();
    expect(dailyBatchTitle('daily-run-preview')).toBeUndefined();
  });
});

describe('accounting export data stage', () => {
  it.each([
    'دریافت اطلاعات اسناد کل',
    'دریافت اطلاعات فهرست اسناد',
    'دریافت اطلاعات گردش حساب',
  ])(
    'reports a failure before file generation once and leaves success to the download for %s',
    async (title) => {
      const receive = vi.fn();
      const unsubscribe = subscribeToToasts(receive);
      try {
        const response = { data: ['private row'] };
        await expect(
          loadExportData(title, Promise.resolve(response)),
        ).resolves.toBe(response);
        const abort = new DOMException('left', 'AbortError');
        await expect(loadExportData(title, Promise.reject(abort))).rejects.toBe(
          abort,
        );
        expect(receive).not.toHaveBeenCalled();
        const error = Object.assign(new Error('private data'), { status: 403 });
        await expect(loadExportData(title, Promise.reject(error))).rejects.toBe(
          error,
        );
        expect(receive).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ key: title, title, tone: 'error' }),
        );
        expect(JSON.stringify(receive.mock.calls)).not.toContain('private');
      } finally {
        unsubscribe();
      }
    },
  );
});
