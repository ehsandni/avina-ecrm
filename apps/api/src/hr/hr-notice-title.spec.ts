import { it, expect } from 'vitest';
import { hrNoticeTitle } from './hr-notice-title';
const notice = {
  action: 'record.create',
  title: 'تغییر منابع انسانی ثبت شد',
  record: { section: 'requests', tab: 'radanLeave' },
  employee: { name: 'نمونه' },
};
it('describes the affected resource and protects employee names', () => {
  expect(hrNoticeTitle(notice, false)).toBe('درخواست مرخصی ثبت شد');
  expect(hrNoticeTitle({ ...notice, sensitive: true }, true)).not.toContain(
    'نمونه',
  );
  expect(hrNoticeTitle({ ...notice, action: 'record.cancel' }, true)).toBe(
    'درخواست مرخصی لغو شد · نمونه',
  );
});
it('keeps specific titles and avoids inventing unknown events', () => {
  expect(hrNoticeTitle({ ...notice, title: 'عنوان اصلی' }, true)).toBe(
    'عنوان اصلی',
  );
  expect(hrNoticeTitle({ ...notice, action: 'future' }, false)).toBe(
    notice.title,
  );
});
