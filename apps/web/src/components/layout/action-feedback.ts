import { failureToast, type ToastMessage } from '@/components/ui/toast';

export interface ActionResult {
  method: string;
  path: string;
  status: number;
}

// Only known, user-initiated writes have a label. A POST can also be a lookup,
// a report, a preview, a lease renewal or one step in a longer form submission.
type Resource = readonly [create: string, edit: string, remove?: string];
const resources: Readonly<Record<string, Resource>> = {
  'workbench/notes': ['ثبت یادداشت', 'ویرایش یادداشت', 'حذف یادداشت'],
  'workbench/calendar': [
    'ثبت رویداد تقویم',
    'ویرایش رویداد تقویم',
    'حذف رویداد تقویم',
  ],
  customers: ['ثبت مشتری', 'ویرایش مشتری', 'حذف مشتری'],
  'customers/ledger-companies': ['ثبت شخص حقوقی', 'ویرایش شخص حقوقی'],
  'customers/ledger-persons': ['ثبت شخص حقیقی', 'ویرایش شخص حقیقی'],
  'customer-affairs/leads': ['ثبت سرنخ', 'ویرایش سرنخ'],
  'customer-affairs/tickets': ['ثبت تیکت', 'ویرایش تیکت'],
  'ticket-catalog/offers': ['ثبت بلیط', 'ویرایش بلیط', 'حذف بلیط'],
  'ticket-catalog/tours/packages': ['ثبت تور', 'ویرایش تور', 'حذف تور'],
  'procurement/requests': [
    'ثبت درخواست خرید',
    'ویرایش درخواست خرید',
    'حذف درخواست خرید',
  ],
  'finance/exchange-offices': ['ثبت صرافی', 'ویرایش صرافی', 'حذف صرافی'],
  'hr/employees': ['ثبت کارمند', 'ویرایش پرونده کارمند', 'حذف کارمند'],
  'hr/records': [
    'ثبت اطلاعات منابع انسانی',
    'ویرایش اطلاعات منابع انسانی',
    'حذف اطلاعات منابع انسانی',
  ],
  'hr/payroll-worksheets': ['ثبت کاربرگ حقوق', 'ویرایش کاربرگ حقوق'],
  'iam/users': ['ثبت کاربر', 'ویرایش کاربر', 'حذف کاربر'],
  'correspondence/v1/internal': ['ارسال نامه', 'ویرایش نامه', 'حذف نامه'],
};

// Accounting uses POST for both previews and writes. Keep the command names
// explicit so a new report or preview cannot claim to have saved a journal.
const accountingActions = new Map<string, string>([
  ...[
    'journal-save',
    'journal-document-save',
    'journal-memorandum-save',
    'journal-notes-save',
    'journal-delete-documents',
    'journal-statement-save',
    'journal-statement-cancel',
    'review-document',
    'review-documents',
    'review-all-documents',
    'unreview-document',
    'unreview-documents',
    'post-documents',
    'reorder-journals',
    'move-drafts',
    'number-drafts',
    'submit',
    'approve',
    'post',
    'return',
    'cancel',
    'restore',
    'reverse',
  ].map((name) => [name, 'ثبت تغییرات سند حسابداری'] as const),
  ...[
    'daily-correct',
    'workflow-cancel',
    'bank-statement-finalize',
    'save-book',
    'save-beneficiary',
    'tax-reference-import',
    'tax-map-save',
    'seasonal-finalize',
    'seasonal-region',
    'workflow-create',
    'workflow-journal',
    'close-period',
    'year-end-final',
    'document-import-run',
    'document-transfer-run',
    'general-document-issue',
    'delete-base-record',
    'revaluation-run',
    'create-batch',
    'allocation-run',
    'financial-rule-disable',
    'financial-rule-save',
    'financial-event-journal',
    'source-journal',
    'save-fx',
    'approve-fx',
    'setup-finance-coding-types',
    'save-detail-owner',
    'save-treasury-instrument',
    'save-configuration',
    'set-default-period',
    'delete-period',
    'save-period',
    'save-account',
    'save-detail',
    'save-account-group',
    'save-detail-group',
    'save-template',
    'document-revaluation-run',
    'add-line-default-description',
    'automatic-run',
  ].map((name) => [name, 'ثبت تغییرات حسابداری'] as const),
]);

const commands: readonly (readonly [RegExp, string])[] = [
  // The new request form itself owns creation, including the tracking code.
  [/^workbench\/note-folders$/, 'ایجاد پوشه یادداشت'],
  [/^workbench\/daily-packages$/, 'ارسال پکیج روزانه'],
  [/^workbench\/profile(?:\/photo)?$/, 'به‌روزرسانی پروفایل'],
  [/^workbench\/feedback\/hr\/[^/]+$/, 'حذف نظرسنجی'],
  [
    /^customer-affairs\/workbench\/(?:hr-)?requests\/[^/]+\/forward$/,
    'ارجاع درخواست',
  ],
  [
    /^customer-affairs\/workbench\/(?:hr-)?requests\/[^/]+(?:\/(?:mission-finance|substitute))?$/,
    'رسیدگی به درخواست',
  ],
  [/^customer-affairs\/internal\/[^/]+\/referrals\/[^/]+$/, 'پاسخ به ارجاع'],
  [/^messaging\/conversations\/groups$/, 'ایجاد گروه'],
  [/^messaging\/conversations\/[^/]+\/forwards$/, 'بازارسال پیام'],
  [/^messaging\/conversations\/[^/]+\/members\//, 'تغییر اعضای گروه'],
  [/^correspondence\/v1\/internal\/with-attachments$/, 'ارسال نامه'],
  [/^correspondence\/v1\/internal\/[^/]+\/forward$/, 'ارجاع نامه'],
  [/^correspondence\/v1\/numbers$/, 'ثبت شماره نامه'],

  [/^customers\/[^/]+\/status$/, 'تغییر وضعیت مشتری'],
  [/^customers\/[^/]+\/contacts$/, 'ثبت اطلاعات تماس'],
  [/^customers\/[^/]+\/addresses$/, 'ثبت نشانی مشتری'],
  [/^customers\/[^/]+\/companions$/, 'ثبت همراه'],
  [/^customers\/[^/]+\/consents$/, 'ثبت رضایت مشتری'],
  [/^customers\/duplicate-candidates\/[^/]+\/review$/, 'بررسی مشتری تکراری'],
  [/^customer-affairs\/(?:tickets|leads)\/[^/]+\/timeline$/, 'ثبت پیگیری'],
  [
    /^customer-affairs\/(?:tickets|leads)\/[^/]+\/transition$/,
    'تغییر وضعیت پرونده',
  ],
  [/^customer-affairs\/leads\/[^/]+\/customer$/, 'تبدیل سرنخ به مشتری'],
  [
    /^customer-affairs\/leads\/[^/]+\/(?:qualification|handoffs)$/,
    'بررسی سرنخ',
  ],
  [
    /^customer-affairs\/tickets\/[^/]+\/satisfaction-invitations$/,
    'ایجاد پیوند رضایت‌سنجی',
  ],
  [/^customer-affairs\/tickets\/[^/]+\/sms$/, 'درخواست ارسال پیامک'],
  [/^customer-affairs\/tickets\/[^/]+\/referrals$/, 'ارجاع تیکت'],
  [
    /^customer-affairs\/tickets\/[^/]+\/(?:escalate|resolve|close|reopen)$/,
    'تغییر وضعیت تیکت',
  ],
  [
    /^customer-affairs\/(?:referrals|corrective-actions|handoffs)\//,
    'ثبت نتیجه پیگیری',
  ],
  [
    /^customer-affairs\/call-center\/(?:contacts|calls)\/[^/]+\/requests?$/,
    'ثبت درخواست تماس',
  ],
  [/^customer-affairs\/call-center\/requests\/[^/]+\/referrals$/, 'ارجاع تماس'],
  [
    /^customer-affairs\/call-center\/requests\/[^/]+\/follow-ups$/,
    'ثبت پیگیری تماس',
  ],
  [
    /^customer-affairs\/call-center\/contacts\/[^/]+\/notes$/,
    'ثبت یادداشت تماس',
  ],
  [/^customer-affairs\/call-center\/calls$/, 'ثبت تماس'],
  [
    /^customer-affairs\/call-center\/requests\/[^/]+\/customer$/,
    'اتصال مشتری به درخواست تماس',
  ],
  [
    /^customer-affairs\/call-center\/contacts\/[^/]+\/owner$/,
    'تغییر مسئول پیگیری تماس',
  ],

  // Contract submission, confirmation and payment evidence are multi-step.
  [/^sales\/contracts\/[^/]+\/cancel$/, 'لغو قرارداد'],
  [/^sales\/contracts\/[^/]+\/reservation-request$/, 'ارسال درخواست رزرو'],
  [/^sales\/contracts\/[^/]+\/price-correction$/, 'اصلاح قیمت قرارداد'],
  [
    /^sales\/contracts\/[^/]+\/(?:passenger-corrections|passenger-completion)$/,
    'اصلاح مشخصات مسافر',
  ],
  [/^sales\/contracts\/[^/]+\/(?:amend|party|notice)$/, 'ویرایش قرارداد'],
  [/^sales\/contracts\/[^/]+\/purchases\//, 'ثبت خرید قرارداد'],
  [/^sales\/pricing\/.+\/publish$/, 'انتشار قیمت'],
  [/^sales\/pricing\/packages\/[^/]+\/archive$/, 'بایگانی پکیج'],
  [/^sales\/pricing\/packages\/[^/]+\/stop$/, 'توقف فروش پکیج'],
  [/^sales\/pricing\/tour-drafts$/, 'ذخیره پیش‌نویس تور'],
  [/^sales\/pricing\/floating-tours\/[^/]+\/period$/, 'ذخیره دوره تور'],
  [
    /^sales\/pricing\/(?:packages|banner-templates|tour-departures\/periods|.+\/(?:rules|price-versions|commit|prices))$/,
    'ذخیره قیمت‌گذاری',
  ],
  [
    /^sales\/site-commerce\/v1\/[^/]+\/(?:publications|profiles|hotel-profiles|visa-profiles|geography-profiles)\//,
    'به‌روزرسانی اطلاعات سایت',
  ],
  [/^ticket-catalog\/offers\/[^/]+\/status$/, 'تغییر وضعیت بلیط'],
  [/^ticket-catalog\/offers\/batch(?:\/resize)?$/, 'تغییر گروهی بلیط‌ها'],
  [
    /^ticket-catalog\/(?:offers\/[^/]+\/(?:round-trip-sale-price\/[^/]+|standalone-sale-price)|sale-price-targets)$/,
    'ثبت قیمت فروش بلیط',
  ],
  [
    /^ticket-catalog\/tours\/departures(?:\/[^/]+\/status)?$/,
    'ثبت اطلاعات حرکت تور',
  ],
  [/^reservations\/requests\/[^/]+\/passengers\//, 'ویرایش مشخصات مسافر'],
  [/^reservations\/requests\/[^/]+\/documents$/, 'ثبت مدارک رزرو'],
  [
    /^reservations\/requests\/[^/]+\/supplier-email$/,
    'ارسال ایمیل تأمین‌کننده',
  ],
  [/^reservations\/requests\/[^/]+\/finance-review$/, 'ارسال برای بررسی مالی'],
  [
    /^reservations\/requests\/[^/]+\/(?:workflow|delivery|arrangement|voucher-brokers\/[^/]+\/leaders)$/,
    'ثبت تغییرات رزرو',
  ],
  [
    /^reservations\/requests\/[^/]+\/(?:service-purchases|hotel-purchase|purchase-batches)$/,
    'ثبت خرید رزرو',
  ],
  [
    /^reservations\/requests\/[^/]+\/service-purchases\/[^/]+\/payment$/,
    'ثبت پرداخت خرید',
  ],
  [/^reservations\/hotel-rates(?:\/.*)?$/, 'به‌روزرسانی نرخ هتل'],
  [/^reservations\/insurance\/settings(?:\/festival)?$/, 'ذخیره تنظیمات بیمه'],
  [/^reservations\/insurance\/policies\/[^/]+\/cancel$/, 'لغو بیمه‌نامه'],
  [/^reservations\/insurance\/standalone(?:\/[^/]+)?$/, 'ثبت بیمه‌نامه'],

  [/^procurement\/requests\/[^/]+\/commands$/, 'رسیدگی به درخواست خرید'],
  [
    /^procurement\/(?:petty-registrations|petty-fund|categories)$/,
    'ثبت اطلاعات تنخواه',
  ],
  [/^procurement\/ticket-purchases(?:\/.*)?$/, 'ثبت خرید بلیط'],
  [/^finance\/.+\/payments$/, 'ثبت پرداخت'],
  [/^finance\/.+\/(?:decisions?|case-review|action)$/, 'ثبت تصمیم مالی'],
  [/^finance\/requests$/, 'ثبت درخواست مالی'],
  [
    /^finance\/banks\/[^/]+\/accounts(?:\/[^/]+(?:\/details)?)?$/,
    'تغییر حساب بانکی',
  ],
  [/^finance\/accounting\/books$/, 'ایجاد دفتر حسابداری'],
  [
    /^finance\/accounting\/books\/[^/]+\/(?:tax|taxpayer)\//,
    'ثبت اطلاعات مالیاتی',
  ],
  [
    /^finance\/(?:customer|reservation)-document-delivery\//,
    'ثبت مجوز تحویل مدارک',
  ],
  [
    /^finance\/(?:party-receipts|receipt-allocations|guest-receipts)(?:\/.*)?$/,
    'ثبت تغییرات رسید',
  ],
  [
    /^finance\/(?:settlement-accounts|gateway-bank-settlements)$/,
    'ثبت اطلاعات تسویه',
  ],
  [
    /^finance\/(?:inbox|contract-workflow|bank-controls|purchase-fx|ticket-purchases|followup)\//,
    'ثبت تغییرات مالی',
  ],

  [/^hr\/payroll-worksheets\/[^/]+\/approve$/, 'تأیید کاربرگ حقوق'],
  [/^hr\/payroll-worksheets\/[^/]+\/reopen$/, 'بازگشایی کاربرگ حقوق'],
  [
    /^hr\/attendance\/(?:[^/]+\/manual|activation|process|close|device\/sync)$/,
    'به‌روزرسانی حضور و غیاب',
  ],
  [/^hr\/(?:shifts|leave-substitutes)\//, 'تنظیم برنامه کاری'],
  [/^hr\/leave\/grants$/, 'ثبت سهمیه مرخصی'],
  [/^hr\/leave\/minutes$/, 'ثبت تغییرات مانده مرخصی'],
  [/^hr\/connections(?:\/[^/]+\/response)?$/, 'ثبت نتیجه درخواست پرسنلی'],
  [
    /^hr\/records\/[^/]+\/(?:mission-finance|contract-state)$/,
    'به‌روزرسانی پرونده پرسنلی',
  ],
  [/^hr\/(?:payroll-finance|payslips\/import)/, 'ثبت اطلاعات حقوق'],
  [/^hr\/companies$/, 'ثبت شرکت'],
  [/^b2b\/agencies\/[^/]+\/agreements\/[^/]+\/submit$/, 'ارسال قرارداد آژانس'],
  [/^b2b\/agencies\/[^/]+\/agreements\/[^/]+\/review$/, 'بررسی قرارداد آژانس'],
  [/^b2b\/agencies\/[^/]+\/agreements(?:\/[^/]+)?$/, 'ذخیره قرارداد آژانس'],
  [
    /^b2b\/agencies\/[^/]+\/(?:credit-policy|agreed-rates)/,
    'ثبت شرایط مالی آژانس',
  ],
  [
    /^b2b\/agencies\/[^/]+\/(?:profile|signatories|users)/,
    'به‌روزرسانی اطلاعات آژانس',
  ],
  [/^b2b\/website-agency-accounts\/[^/]+\/approve$/, 'تأیید حساب آژانس'],

  [/^documents\/[^/]+\/restore$/, 'بازیابی سند'],
  [/^documents\/incoming\/upload$/, 'ثبت نامه وارده'],
  [/^reports\/saved\/[^/]+\/shares$/, 'اشتراک‌گذاری گزارش'],
  [/^master-data\/currency-rates\/[^/]+\/approve$/, 'تأیید نرخ ارز'],
  [/^master-data\/currency-rates\/[^/]+\/reject$/, 'رد نرخ ارز'],
  [/^master-data\/currency-rates\/quotes$/, 'ثبت نرخ ارز'],
  [/^master-data\/hotel-rate-periods$/, 'ثبت دوره نرخ هتل'],
  [/^master-data\/hotel-imports\/[^/]+\/commit$/, 'ورود اطلاعات هتل‌ها'],
  [
    /^master-data\/partner-dossiers\/(?:brokers|suppliers)\/(?!prepare$)[^/]+$/,
    'اتصال پرونده طرف همکاری',
  ],
  [
    /^master-data\/(?!currencies\/)[^/]+\/[^/]+\/status$/,
    'تغییر وضعیت اطلاعات پایه',
  ],
  [
    /^master-data\/organizations\/[^/]+\/addresses\/[^/]+$/,
    'ثبت تغییرات نشانی',
  ],
  [/^iam\/users\/[^/]+\/status$/, 'تغییر وضعیت کاربر'],
  [/^iam\/users\/[^/]+\/password$/, 'تغییر رمز عبور کاربر'],
  [/^iam\/users\/[^/]+\/(?:access|manual-access)$/, 'تغییر دسترسی کاربر'],
  [/^iam\/users\/[^/]+\/details$/, 'ویرایش کاربر'],
  [/^iam\/access-options(?:\/.*)?$/, 'تنظیم سطح دسترسی'],
  [/^settings\/procurement-approval-policies(?:\/.*)?$/, 'تنظیم تأیید خرید'],
  [/^system-management\/v1\/sessions\/.+\/revoke$/, 'پایان دادن به نشست'],
  [/^system-management\/v1\/backup-requests$/, 'درخواست پشتیبان‌گیری'],
  [/^system-management\/v1\/numbering-schemes\/[^/]+\/issue$/, 'صدور شماره'],
  [/^system-management\/v1\/(?:contract-templates|templates)$/, 'ذخیره قالب'],
  [
    /^system-management\/v1\/(?:settings|numbering-schemes|notification-channels|feature-flags)$/,
    'ذخیره تنظیمات سیستم',
  ],
  [/^legal-entities\/contract-archive\/restore$/, 'بازیابی قرارداد'],
  [/^legal-entities\/[^/]+\/status$/, 'تغییر وضعیت شرکت'],
  [
    /^integrations\/v1\/(?:sites\/[^/]+|ghestiroo)\/(?:connection|bundle|lifecycle|admin-grants)$/,
    'ذخیره تنظیمات اتصال',
  ],
  [/^integrations\/v1\/registry$/, 'ذخیره تنظیمات یکپارچه‌سازی'],
  [/^integrations\/v1\/registry\/initialize$/, 'راه‌اندازی یکپارچه‌سازی'],
  [/^integrations\/telephony\/(?:connections|mappings)$/, 'ذخیره تنظیمات تلفن'],
  [
    /^integrations\/v1\/seo\/[^/]+\/(?:settings|editorial-drafts|observations\/[^/]+)$/,
    'ذخیره تغییرات سئو',
  ],
];

function actionTitle(method: string, path: string) {
  if (
    method === 'POST' &&
    /^(?:reports\/(?:exports|export-jobs)|system-management\/v1\/jobs\/reporting-exports)\/[^/]+\/retry$/.test(
      path,
    )
  )
    return 'درخواست مجدد خروجی';
  if (
    /(?:^|[/-])(?:preview|validate|validation|query|search|exports?|read|seen|test)(?:[/-]|$)/.test(
      path,
    )
  )
    return;
  if (method === 'POST') {
    const accounting =
      /^finance\/accounting\/books\/[^/]+\/actions\/([^/]+)$/.exec(path);
    if (accounting?.[1]) return accountingActions.get(accounting[1]);
    if (path === 'reports/saved') return 'ذخیره گزارش';
    if (
      path === 'documents/upload' ||
      path === 'documents/bulk' ||
      path === 'sales/contracts/submit'
    )
      return;
    if (Object.hasOwn(resources, path)) return resources[path]?.[0];
  } else {
    if (method === 'PATCH' && /^sales\/contracts\/[^/]+$/.test(path))
      return 'ویرایش قرارداد';
    if (path === 'ticket-catalog/offers/batch')
      return method === 'DELETE' ? 'حذف گروهی بلیط‌ها' : 'تغییر گروهی بلیط‌ها';
    if (path === 'ticket-catalog/offers/sale-commissions')
      return 'ذخیره کمیسیون فروش بلیط';
    if (
      method === 'DELETE' &&
      /^ticket-catalog\/sale-price-targets\/[^/]+$/.test(path)
    )
      return 'حذف قیمت فروش بلیط';
    if (/^messaging\/conversations\/[^/]+$/.test(path))
      return method === 'DELETE' ? 'حذف گفت‌وگو' : 'ویرایش گروه';
    const parent = path.slice(0, path.lastIndexOf('/'));
    if (Object.hasOwn(resources, parent))
      return resources[parent]?.[method === 'DELETE' ? 2 : 1];
    if (
      method === 'DELETE' &&
      /^master-data\/(?!manifest-templates\/)[^/]+\/[^/]+$/.test(path)
    )
      return 'حذف اطلاعات پایه';
    if (
      method === 'PATCH' &&
      /^master-data\/hotel-rate-periods\/[^/]+$/.test(path)
    )
      return 'ویرایش دوره نرخ هتل';
    if (method === 'PATCH' && /^master-data\/currency-rates\/[^/]+$/.test(path))
      return 'ویرایش نرخ ارز';
    if (method === 'DELETE' && /^documents\/[^/]+$/.test(path))
      return 'حذف سند';
    if (method === 'DELETE' && /^reports\/saved\/[^/]+$/.test(path))
      return 'حذف گزارش ذخیره‌شده';
    if (
      /^legal-entities\/[^/]+$/.test(path) &&
      path !== 'legal-entities/context'
    )
      return 'ویرایش شرکت';
    if (
      /^customer-affairs\/workbench\/(?:hr-)?requests\/[^/]+$/.test(path) &&
      method === 'DELETE'
    )
      return 'حذف درخواست';
  }
  return commands.find(([pattern]) => pattern.test(path))?.[1];
}

const successDetails: Readonly<Record<string, string>> = {
  'ثبت یادداشت': 'یادداشت به فهرست شما اضافه شد.',
  'ثبت رویداد تقویم': 'رویداد در تقویم شما ثبت شد.',
  'ثبت مشتری': 'پرونده مشتری ایجاد شد.',
  'ثبت کارمند': 'پرونده کارمند ایجاد شد.',
  'ثبت درخواست خرید': 'درخواست خرید با موفقیت ثبت شد.',
  'ثبت درخواست مالی': 'درخواست مالی با موفقیت ثبت شد.',
  'ثبت پرداخت': 'پرداخت ثبت شد. جزئیات آن را در سوابق پرداخت ببینید.',
  'ارسال نامه': 'نامه با موفقیت ارسال شد.',
  'ارجاع درخواست': 'درخواست برای بررسی ارجاع شد.',
  'ثبت تیکت': 'تیکت به فهرست پیگیری اضافه شد.',
  'ذخیره گزارش': 'گزارش به فهرست گزارش‌های ذخیره‌شده اضافه شد.',
  'درخواست مجدد خروجی': 'درخواست مجدد ثبت شد. وضعیت پردازش را بررسی کنید.',
};

export function actionFeedback({
  method,
  path,
  status,
}: ActionResult): ToastMessage | null {
  // A 401 can trigger a transparent refresh and replay. The owning form
  // handles expired sessions. Never surface either the URL or server payload.
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) || status === 401)
    return null;
  const title = actionTitle(method, path);
  if (!title) return null;
  const key = title;
  if (status === 202)
    return {
      key,
      title,
      tone: 'info',
      description: 'درخواست دریافت شد و در صف پردازش است.',
    };
  if (status === 207)
    return {
      key,
      title,
      tone: 'warning',
      description: 'نتیجه هر مورد را در فهرست بررسی کنید.',
    };
  if (status >= 200 && status < 300)
    return {
      key,
      title,
      tone: 'success',
      description:
        successDetails[title] ??
        (method === 'DELETE'
          ? 'مورد انتخاب‌شده حذف شد.'
          : method === 'POST'
            ? 'عملیات با موفقیت انجام شد.'
            : 'تغییرات ذخیره شد.'),
    };
  return failureToast(title, status);
}
