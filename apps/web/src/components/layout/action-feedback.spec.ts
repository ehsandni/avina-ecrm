import { formFeedback } from '@/lib/form-feedback';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { actionFeedback, type ActionResult } from './action-feedback';
import { createTrackedFetch } from './change-notifications';

const base = 'https://erp.example/api/v1';

describe('transient ERP outcomes', () => {
  it.each([
    ['POST', 'workbench/notes', 'ثبت یادداشت'],
    ['POST', 'reservations/hotel-rates/packs/selected/archive', 'حذف پکیج هتل'],
    [
      'POST',
      'reservations/hotel-rates/combined-packs/selected/archive',
      'حذف پکیج هتل',
    ],
    ['POST', 'reservations/hotel-rates/packs/ranges', 'ثبت بازه‌های پکیج هتل'],
    ['PATCH', 'reservations/hotel-rates/packs/item', 'ویرایش پکیج هتل'],
    ['POST', 'finance/inbox/sales/sale/receipt/void', 'ابطال دریافت'],
    [
      'POST',
      'finance/receipt-allocations/receipt/item/reverse',
      'برگشت تخصیص دریافت',
    ],
    ['POST', 'finance/followup/views/name/remove', 'حذف نمای پیگیری مالی'],
    [
      'POST',
      'finance/accounting/books/book/tax/type/item/delete',
      'حذف اطلاعات مالیاتی',
    ],
    ['PATCH', 'finance/banks/bank/accounts/item', 'ویرایش حساب بانکی'],
    ['POST', 'hr/attendance/device/sync', 'همگام‌سازی دستگاه حضور و غیاب'],
    ['POST', 'hr/attendance/close', 'بستن دوره کارکرد'],
    ['POST', 'hr/shifts/item/assign', 'تخصیص شیفت'],
    ['POST', 'customer-affairs/tickets/item/reopen', 'بازگشایی تیکت'],
    ['POST', 'customer-affairs/tickets/item/close', 'بستن تیکت'],
    [
      'PATCH',
      'customer-affairs/workbench/requests/id/substitute',
      'بررسی جانشینی مرخصی',
    ],
    ['DELETE', 'messaging/conversations/room/members/person', 'حذف عضو گروه'],
    [
      'PUT',
      'messaging/conversations/room/members/person/owner',
      'انتقال مالکیت گروه',
    ],
    [
      'POST',
      'sales/site-commerce/v1/site/profiles/hotel/item/withdraw',
      'لغو انتشار در سایت',
    ],
    ['PATCH', 'sales/contracts/item/notice', 'ویرایش یادداشت قرارداد'],
    [
      'POST',
      'b2b/agencies/item/agreements/drafts',
      'ذخیره پیش‌نویس قرارداد آژانس',
    ],
    ['DELETE', 'iam/access-options/roles/role', 'حذف نقش کاربری'],
    [
      'POST',
      'settings/procurement-approval-policies/item/deactivate',
      'غیرفعال‌سازی قاعده تأیید خرید',
    ],
    [
      'POST',
      'system-management/v1/sessions/users/person/revoke',
      'پایان دادن به نشست‌های کاربر',
    ],
    ['DELETE', 'finance/banks/id/accounts/id', 'حذف حساب بانکی'],
    ['DELETE', 'b2b/agencies/id/agreed-rates/id', 'حذف نرخ توافقی آژانس'],
    ['DELETE', 'b2b/agencies/id/signatories/id', 'حذف صاحب امضای آژانس'],
    ['DELETE', 'master-data/currency-rates/id', 'حذف نرخ ارز'],
    ['DELETE', 'master-data/organizations/id/addresses/id', 'حذف نشانی سازمان'],
    ['PATCH', 'messaging/conversations/id', 'ویرایش گروه'],
    ['DELETE', 'messaging/conversations/id', 'حذف گفت‌وگو'],
    ['PATCH', 'workbench/notes/id', 'ویرایش یادداشت'],
    ['DELETE', 'workbench/calendar/id', 'حذف رویداد تقویم'],
    ['POST', 'customers', 'ثبت مشتری'],
    ['PATCH', 'customers/id', 'ویرایش مشتری'],
    ['POST', 'customer-affairs/tickets/id/referrals', 'ارجاع تیکت'],
    [
      'POST',
      'customer-affairs/call-center/contacts/id/requests',
      'ثبت درخواست تماس',
    ],
    ['PATCH', 'customer-affairs/workbench/hr-requests/id', 'رسیدگی به درخواست'],
    ['POST', 'sales/contracts/id/price-correction', 'اصلاح قیمت قرارداد'],
    ['POST', 'sales/pricing/hotel-sales/id/publish', 'انتشار قیمت'],
    ['PATCH', 'reservations/requests/id/workflow', 'ثبت تغییرات رزرو'],
    ['POST', 'ticket-catalog/offers', 'ثبت بلیط'],
    ['PATCH', 'ticket-catalog/offers/batch', 'تغییر گروهی بلیط‌ها'],
    ['DELETE', 'ticket-catalog/offers/batch', 'حذف گروهی بلیط‌ها'],
    [
      'PATCH',
      'ticket-catalog/offers/sale-commissions',
      'ذخیره کمیسیون فروش بلیط',
    ],
    ['DELETE', 'ticket-catalog/sale-price-targets/id', 'حذف قیمت فروش بلیط'],
    ['POST', 'procurement/requests', 'ثبت درخواست خرید'],
    ['DELETE', 'procurement/requests/id', 'حذف درخواست خرید'],
    ['POST', 'finance/inbox/purchases/invoices/id/payments', 'ثبت پرداخت'],
    [
      'POST',
      'finance/accounting/books/id/actions/journal-save',
      'ذخیره سند حسابداری',
    ],
    ['POST', 'hr/employees', 'ثبت کارمند'],
    ['POST', 'hr/leave/minutes', 'ثبت تغییرات مانده مرخصی'],
    [
      'POST',
      'finance/accounting/books/id/actions/submit',
      'ارسال سند برای تأیید',
    ],
    [
      'POST',
      'finance/accounting/books/id/actions/document-import-run',
      'ورود اسناد حسابداری',
    ],
    ['PATCH', 'hr/employees/id', 'ویرایش پرونده کارمند'],
    ['DELETE', 'hr/employees/id', 'حذف کارمند'],
    ['PUT', 'b2b/agencies/id/profile', 'به‌روزرسانی اطلاعات آژانس'],
    ['POST', 'correspondence/v1/internal', 'ارسال نامه'],
    ['POST', 'reports/saved', 'ذخیره گزارش'],
    ['POST', 'reports/exports/id/retry', 'درخواست مجدد خروجی'],
    ['POST', 'reports/export-jobs/id/retry', 'درخواست مجدد خروجی'],
    [
      'POST',
      'system-management/v1/jobs/reporting-exports/id/retry',
      'درخواست مجدد خروجی',
    ],
    ['DELETE', 'documents/id', 'حذف سند'],
    ['PATCH', 'master-data/hotel-rate-periods/id', 'ویرایش دوره نرخ هتل'],
    ['POST', 'reservations/requests/id/documents', 'ثبت مدارک رزرو'],
    ['DELETE', 'master-data/hotels/id', 'حذف اطلاعات پایه'],
    ['PATCH', 'master-data/hotels/id/status', 'تغییر وضعیت اطلاعات پایه'],
    ['POST', 'integrations/v1/sites/id/connection', 'ذخیره تنظیمات اتصال'],
    ['POST', 'integrations/v1/registry', 'ذخیره تنظیمات یکپارچه‌سازی'],
    ['PATCH', 'iam/users/id/manual-access', 'تغییر دسترسی کاربر'],
    ['POST', 'system-management/v1/settings', 'ذخیره تنظیمات سیستم'],
    ['PATCH', 'legal-entities/id', 'ویرایش شرکت'],
  ])(
    'labels %s %s without echoing any record identifiers',
    (method, path, title) => {
      const message = actionFeedback({ method, path, status: 204 });
      expect(message).toMatchObject({ title, tone: 'success' });
      expect(message?.description).toBeTruthy();
      expect(JSON.stringify(message)).not.toContain('id');
    },
  );

  it.each([
    ['cancel', 'حذف سند حسابداری'],
    ['restore', 'بازیابی پیش‌نویس سند'],
    ['reverse', 'ایجاد پیش‌نویس برگشتی'],
    ['post', 'ثبت قطعی سند حسابداری'],
    ['approve', 'تأیید سند حسابداری'],
    ['journal-delete-documents', 'حذف اسناد حسابداری'],
    ['journal-statement-cancel', 'ابطال اعلامیه بدهکار و بستانکار'],
    ['unreview-documents', 'لغو بررسی اسناد انتخابی'],
    ['close-period', 'بستن دوره مالی'],
    ['delete-period', 'حذف دوره مالی'],
    ['delete-base-record', 'حذف اطلاعات پایه حسابداری'],
    ['document-transfer-run', 'انتقال اسناد حسابداری'],
    ['financial-rule-disable', 'غیرفعال‌سازی قاعده مالی'],
    ['daily-policy', 'ذخیره سیاست ثبت روزانه'],
    ['daily-rule', 'ذخیره قاعده ثبت روزانه'],
    ['daily-override', 'اصلاح دستی آرتیکل روزانه'],
    ['daily-retry', 'ارسال مجدد عملیات روزانه'],
    ['bank-statement-import', 'ورود صورتحساب بانکی'],
    ['bank-statement-match', 'تطبیق ردیف بانکی'],
    ['bank-statement-unmatch', 'لغو تطبیق ردیف بانکی'],
    ['bank-statement-match-check', 'تطبیق چک'],
    ['bank-statement-unmatch-check', 'لغو تطبیق چک'],
    ['general-document-date', 'تغییر تاریخ سند کل'],
    ['save-detail-type-conversion', 'ذخیره مبدل نوع تفصیل'],
    ['delete-detail-type-conversion', 'حذف مبدل نوع تفصیل'],
    ['standard-map', 'ثبت نگاشت کد استاندارد'],
    ['standard-unmap', 'حذف نگاشت کد استاندارد'],
    ['standard-code-save', 'ذخیره کد استاندارد'],
    ['standard-code-delete', 'حذف کد استاندارد'],
    ['save-subsidiary-mappings', 'ذخیره نگاشت دفتر کل فرعی'],
    ['automatic-run', 'صدور سند خودکار'],
  ])(
    'names the specific accounting command %s on success and failure',
    (command, title) => {
      const path = 'finance/accounting/books/book/actions/' + command;
      for (const [status, tone] of [
        [200, 'success'],
        [409, 'warning'],
        [503, 'error'],
      ] as const) {
        expect(actionFeedback({ method: 'POST', path, status })).toMatchObject({
          title,
          tone,
          key: title,
        });
      }
    },
  );

  it.each([
    'customers/registration-lookup',
    'reservations/hotel-rates/packs/item/calculate',
    'finance/inbox/unknown',
    'hr/shifts/item/check',
    'sales/pricing/packages/item/forecast',
    'customers/duplicate-candidates',
    'sales/people/registration-lookup',
    'sales/pricing/quotes',
    'customer-affairs/call-center/search',
    'customer-affairs/call-center/without-outcome',
    'customer-affairs/call-center/today-calls',
    'customer-affairs/call-center/week-calls',
    'customer-affairs/call-center/missed-callbacks',
    'customer-affairs/call-center/report',
    'customer-affairs/call-center/telephony/lease',
    'customer-affairs/call-center/telephony/id/actions',
    'customer-affairs/workbench/hr-requests/id/seen',
    'hr/notifications/id/read',
    'sales/assistant-agent/query',
    'sales/assistant-agent/rolling-sales',
    'notifications/read-all',
    'messaging/conversations/id/read',
    'messaging/conversations/id/messages',
    'finance/accounting/books/id/actions/journal-statement-preview',
    'finance/accounting/books/id/actions/number-journal-preview',
    'finance/accounting/books/id/actions/document-posting-preview',
    'finance/accounting/books/id/actions/journal-currencies',
    'finance/accounting/books/id/actions/journal-unknown',
    'finance/accounting/books/id/actions/export-batch',
    'finance/accounting/books/id/actions/daily-run',
    'finance/accounting/books/id/actions/daily-finalize',
    'master-data/partner-dossiers/brokers/prepare',
    'master-data/hotels',
    'master-data/manifest-templates',
    'master-data/hotel-images',
    'reservations/requests/id/ticket-documents',
    'reservations/requests/id/insurance/prepare',
    'sales/contracts/id/insurance/prepare',
    'iam/auth/refresh',
    'iam/auth/login',
    'iam/auth/logout',
    'reports/month/query',
    'reports/month/preview-run',
    'reports/month/export-jobs',
    'master-data/hotel-imports/preview',
    'master-data/exports/xlsx/download',
    'finance/accounting/books/id/actions/journal-statement-preview',
    'finance/accounting/books/id/actions/year-end-preview',
    'messaging/conversations/id/messages/id/reaction',
    'correspondence/v1/internal/id/read',
    'integrations/v1/ghestiroo/dashboard',
    'system-management/v1/numbering-schemes/id/preview',
    'customer-affairs/workbench/requests',
    'workbench/feedback/feedback-id/attachments',
    'sales/contracts',
    'sales/contracts/submit',
    'sales/contracts/lookup',
    'sales/contracts/id/confirm',
    'sales/contracts/id/payments',
    'sales/contracts/id/payments/payment/receipts',
    'documents/upload',
    'documents/bulk',
    'marketing/campaigns',
    'unknown',
  ])(
    'keeps queries, background traffic and form-owned outcomes silent for %s',
    (path) => {
      for (const status of [200, 400, 503])
        expect(actionFeedback({ method: 'POST', path, status })).toBeNull();
    },
  );

  it.each([
    [0, 'error'],
    [201, 'success'],
    [202, 'info'],
    [207, 'warning'],
    [400, 'warning'],
    [403, 'error'],
    [404, 'error'],
    [409, 'warning'],
    [412, 'warning'],
    [413, 'error'],
    [422, 'warning'],
    [429, 'warning'],
    [500, 'error'],
    [504, 'error'],
  ])('distinguishes HTTP %i from a completed write', (status, tone) => {
    const result = actionFeedback({
      method: 'POST',
      path: 'customers',
      status,
    });
    expect(result).toMatchObject({ tone, title: 'ثبت مشتری' });
    if (tone !== 'success') expect(result?.description).not.toContain('موفقیت');
  });
});

describe('action feedback and notification history share the existing fetch observer', () => {
  afterEach(() => vi.unstubAllGlobals());

  function observe(fetcher: typeof fetch, api = base) {
    const bell = vi.fn();
    const toast = vi.fn();
    const onAction = (result: ActionResult) => {
      const message = actionFeedback(result);
      if (message) toast(message);
    };
    const tracked = createTrackedFetch(
      fetcher,
      api,
      bell,
      () => 'test',
      () => new Date(),
      onAction,
    );
    return { bell, toast, tracked };
  }

  it('shows a confirmed HR command without creating a second bell notification', async () => {
    const response = Response.json(
      { secret: 'private value' },
      { status: 201 },
    );
    const { bell, toast, tracked } = observe(
      vi.fn().mockResolvedValue(response),
    );
    const input = new Request(base + '/hr/employees/?name=private', {
      method: 'POST',
      body: 'private',
    });
    expect(await tracked(input)).toBe(response);
    expect(response.bodyUsed).toBe(false);
    expect(bell).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tone: 'success' }),
    );
    expect(JSON.stringify(toast.mock.calls)).not.toContain('private');
  });

  it('does not notify for other origins, other API roots, redirects, reads or a transient 401', async () => {
    const ok = new Response(null, { status: 204 });
    const redirected = new Response('login');
    Object.defineProperty(redirected, 'redirected', { value: true });
    const fetcher = vi
      .fn()
      .mockResolvedValue(ok)
      .mockResolvedValueOnce(redirected)
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    const { toast, tracked } = observe(fetcher);
    await tracked(base + '/customers', { method: 'POST' });
    await tracked(base + '/customers', { method: 'POST' });
    await tracked(base + '/customers');
    await tracked('https://outside.example/api/v1/customers', {
      method: 'POST',
    });
    await tracked(base + 'extra/customers', { method: 'POST' });
    expect(toast).not.toHaveBeenCalled();
    await tracked(new URL(base + '/customers'), { method: 'post' });
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it('defers only the marked step, even with simultaneous writes on the same path', async () => {
    let finish!: (value: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const fetcher = vi
      .fn()
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockRejectedValueOnce(new Error('offline'));
    const { tracked, bell, toast } = observe(fetcher);
    const path = base + '/reservations/hotel-rates/packs';
    const batch = tracked(path, { method: 'POST', ...formFeedback });
    await tracked(path, { method: 'POST' });
    finish(Response.json({ ok: true }));
    await batch;
    await expect(
      tracked(path, { method: 'PATCH', ...formFeedback }),
    ).rejects.toThrow('offline');
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'ذخیره پکیج هتل',
        tone: 'success',
      }),
    );
    expect(bell).toHaveBeenCalledTimes(2);
  });

  it('supports a relative API base and query strings', async () => {
    vi.stubGlobal('location', new URL('https://erp.example/workbench'));
    const { toast, tracked } = observe(
      vi.fn().mockResolvedValue(new Response(null, { status: 409 })),
      '/api/v1/',
    );
    await tracked('/api/v1/workbench/notes/item/?version=23', {
      method: 'PATCH',
    });
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tone: 'warning', title: 'ویرایش یادداشت' }),
    );
  });

  it('preserves aborts, network errors and response identity even when feedback fails', async () => {
    const abort = new DOMException('cancelled', 'AbortError');
    const network = new TypeError('network');
    const response = new Response('ok');
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(abort)
      .mockRejectedValueOnce(network)
      .mockResolvedValue(response);
    const { toast, tracked, bell } = observe(fetcher);
    const write = () => tracked(base + '/customers', { method: 'POST' });
    await expect(write()).rejects.toBe(abort);
    expect(toast).not.toHaveBeenCalled();
    await expect(write()).rejects.toBe(network);
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tone: 'error' }),
    );
    expect(bell).not.toHaveBeenCalled();
    toast.mockImplementation(() => {
      throw new Error('test failure');
    });
    await expect(write()).resolves.toBe(response);
    expect(bell).toHaveBeenCalledTimes(1);
  });
});
