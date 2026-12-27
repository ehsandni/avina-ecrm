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
  ['journal-save', 'ذخیره سند حسابداری'],
  ['journal-document-save', 'ذخیره سند حسابداری'],
  ['journal-memorandum-save', 'ذخیره یادداشت سند'],
  ['journal-notes-save', 'ذخیره یادداشت‌های سند'],
  ['journal-delete-documents', 'حذف اسناد حسابداری'],
  ['journal-statement-save', 'ذخیره اعلامیه بدهکار و بستانکار'],
  ['journal-statement-cancel', 'ابطال اعلامیه بدهکار و بستانکار'],
  ['review-document', 'بررسی سند حسابداری'],
  ['review-documents', 'بررسی اسناد انتخابی'],
  ['review-all-documents', 'تغییر وضعیت بررسی همه اسناد'],
  ['unreview-document', 'لغو بررسی سند حسابداری'],
  ['unreview-documents', 'لغو بررسی اسناد انتخابی'],
  ['post-documents', 'قطعی کردن اسناد حسابداری'],
  ['reorder-journals', 'مرتب‌سازی اسناد حسابداری'],
  ['move-drafts', 'انتقال پیش‌نویس‌های حسابداری'],
  ['number-drafts', 'شماره‌گذاری پیش‌نویس‌ها'],
  ['submit', 'ارسال سند برای تأیید'],
  ['approve', 'تأیید سند حسابداری'],
  ['post', 'ثبت قطعی سند حسابداری'],
  ['return', 'بازگشت سند به پیش‌نویس'],
  ['cancel', 'حذف سند حسابداری'],
  ['restore', 'بازیابی پیش‌نویس سند'],
  ['reverse', 'ایجاد پیش‌نویس برگشتی'],
  // Running and finalizing a batch can return BLOCKED or ERROR with HTTP 200.
  // The accounting workspace handles those two after reading the result.
  ['daily-policy', 'ذخیره سیاست ثبت روزانه'],
  ['daily-rule', 'ذخیره قاعده ثبت روزانه'],
  ['daily-override', 'اصلاح دستی آرتیکل روزانه'],
  ['daily-retry', 'ارسال مجدد عملیات روزانه'],
  ['daily-correct', 'اصلاح آرتیکل روزانه'],
  ['workflow-cancel', 'لغو گردش کار حسابداری'],
  ['bank-statement-import', 'ورود صورتحساب بانکی'],
  ['bank-statement-match', 'تطبیق ردیف بانکی'],
  ['bank-statement-unmatch', 'لغو تطبیق ردیف بانکی'],
  ['bank-statement-match-check', 'تطبیق چک'],
  ['bank-statement-unmatch-check', 'لغو تطبیق چک'],
  ['bank-statement-finalize', 'نهایی کردن صورتحساب بانکی'],
  ['save-book', 'ذخیره دفتر حسابداری'],
  ['save-beneficiary', 'ذخیره ذی‌نفع'],
  ['tax-reference-import', 'ورود اطلاعات مرجع مالیاتی'],
  ['tax-map-save', 'ذخیره تطبیق مالیاتی'],
  ['seasonal-finalize', 'نهایی کردن گزارش فصلی'],
  ['seasonal-region', 'ثبت منطقه گزارش فصلی'],
  ['workflow-create', 'ایجاد گردش کار حسابداری'],
  ['workflow-journal', 'بررسی سند گردش کار'],
  ['close-period', 'بستن دوره مالی'],
  ['year-end-final', 'نهایی کردن پایان سال مالی'],
  ['document-import-run', 'ورود اسناد حسابداری'],
  ['document-transfer-run', 'انتقال اسناد حسابداری'],
  ['general-document-date', 'تغییر تاریخ سند کل'],
  ['save-detail-type-conversion', 'ذخیره مبدل نوع تفصیل'],
  ['delete-detail-type-conversion', 'حذف مبدل نوع تفصیل'],
  ['standard-map', 'ثبت نگاشت کد استاندارد'],
  ['standard-unmap', 'حذف نگاشت کد استاندارد'],
  ['standard-code-save', 'ذخیره کد استاندارد'],
  ['standard-code-delete', 'حذف کد استاندارد'],
  ['save-subsidiary-mappings', 'ذخیره نگاشت دفتر کل فرعی'],
  ['general-document-issue', 'صدور سند کل'],
  ['delete-base-record', 'حذف اطلاعات پایه حسابداری'],
  ['revaluation-run', 'اجرای تسعیر ارز'],
  ['create-batch', 'ایجاد دسته حسابداری'],
  ['allocation-run', 'اجرای تخصیص'],
  ['financial-rule-disable', 'غیرفعال‌سازی قاعده مالی'],
  ['financial-rule-save', 'ذخیره قاعده مالی'],
  ['financial-event-journal', 'ثبت سند رویداد مالی'],
  ['source-journal', 'ثبت سند از منبع'],
  ['save-fx', 'ذخیره نرخ ارز دفتر'],
  ['approve-fx', 'تأیید نرخ ارز دفتر'],
  ['setup-finance-coding-types', 'تنظیم انواع کدینگ مالی'],
  ['save-detail-owner', 'ذخیره صاحب حساب تفصیلی'],
  ['save-treasury-instrument', 'ذخیره ابزار خزانه‌داری'],
  ['save-configuration', 'ذخیره تنظیمات حسابداری'],
  ['set-default-period', 'تعیین دوره مالی پیش‌فرض'],
  ['delete-period', 'حذف دوره مالی'],
  ['save-period', 'ذخیره دوره مالی'],
  ['save-account', 'ذخیره حساب'],
  ['save-detail', 'ذخیره حساب تفصیلی'],
  ['save-account-group', 'ذخیره گروه حساب'],
  ['save-detail-group', 'ذخیره گروه تفصیلی'],
  ['save-template', 'ذخیره الگوی حسابداری'],
  ['document-revaluation-run', 'تسعیر اسناد حسابداری'],
  ['add-line-default-description', 'افزودن شرح پیش‌فرض آرتیکل'],
  ['automatic-run', 'صدور سند خودکار'],
]);

const commands: readonly (readonly [RegExp, string])[] = [
  // The new request form itself owns creation, including the tracking code.
  [/^workbench\/note-folders$/, 'ایجاد پوشه یادداشت'],
  [/^workbench\/daily-packages$/, 'ارسال پکیج روزانه'],
  [/^workbench\/profile$/, 'به‌روزرسانی پروفایل'],
  [/^workbench\/profile\/photo$/, 'تغییر عکس پروفایل'],
  [/^workbench\/feedback\/hr\/[^/]+$/, 'حذف نظرسنجی'],
  [
    /^customer-affairs\/workbench\/(?:hr-)?requests\/[^/]+\/forward$/,
    'ارجاع درخواست',
  ],
  [
    /^customer-affairs\/workbench\/(?:hr-)?requests\/[^/]+\/mission-finance$/,
    'ویرایش اطلاعات مالی مأموریت',
  ],
  [
    /^customer-affairs\/workbench\/(?:hr-)?requests\/[^/]+\/substitute$/,
    'بررسی جانشینی مرخصی',
  ],
  [
    /^customer-affairs\/workbench\/(?:hr-)?requests\/[^/]+$/,
    'رسیدگی به درخواست',
  ],
  [/^customer-affairs\/internal\/[^/]+\/referrals\/[^/]+$/, 'پاسخ به ارجاع'],
  [/^messaging\/conversations\/groups$/, 'ایجاد گروه'],
  [/^messaging\/conversations\/[^/]+\/forwards$/, 'بازارسال پیام'],
  [
    /^messaging\/conversations\/[^/]+\/members\/[^/]+\/owner$/,
    'انتقال مالکیت گروه',
  ],
  [/^messaging\/conversations\/[^/]+\/members\/[^/]+$/, 'حذف عضو گروه'],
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
  [/^customer-affairs\/leads\/[^/]+\/qualification$/, 'ارزیابی سرنخ'],
  [/^customer-affairs\/leads\/[^/]+\/handoffs$/, 'تحویل سرنخ'],
  [
    /^customer-affairs\/tickets\/[^/]+\/satisfaction-invitations$/,
    'ایجاد پیوند رضایت‌سنجی',
  ],
  [/^customer-affairs\/tickets\/[^/]+\/sms$/, 'درخواست ارسال پیامک'],
  [/^customer-affairs\/tickets\/[^/]+\/referrals$/, 'ارجاع تیکت'],
  [/^customer-affairs\/tickets\/[^/]+\/escalate$/, 'ارجاع تیکت به سرپرست'],
  [/^customer-affairs\/tickets\/[^/]+\/resolve$/, 'ثبت حل تیکت'],
  [/^customer-affairs\/tickets\/[^/]+\/close$/, 'بستن تیکت'],
  [/^customer-affairs\/tickets\/[^/]+\/reopen$/, 'بازگشایی تیکت'],
  [/^customer-affairs\/referrals\/[^/]+$/, 'ثبت نتیجه ارجاع'],
  [/^customer-affairs\/corrective-actions\/[^/]+$/, 'ویرایش اقدام اصلاحی'],
  [/^customer-affairs\/handoffs\/[^/]+\/respond$/, 'پاسخ به تحویل سرنخ'],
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
  [/^sales\/contracts\/[^/]+\/passenger-corrections$/, 'اصلاح مشخصات مسافر'],
  [/^sales\/contracts\/[^/]+\/passenger-completion$/, 'تکمیل مشخصات مسافر'],
  [/^sales\/contracts\/[^/]+\/amend$/, 'اصلاح قرارداد فروش'],
  [/^sales\/contracts\/[^/]+\/party$/, 'ویرایش طرف قرارداد'],
  [/^sales\/contracts\/[^/]+\/notice$/, 'ویرایش یادداشت قرارداد'],
  [/^sales\/contracts\/[^/]+\/purchases\//, 'ثبت خرید قرارداد'],
  [/^sales\/pricing\/.+\/publish$/, 'انتشار قیمت'],
  [/^sales\/pricing\/packages\/[^/]+\/archive$/, 'بایگانی پکیج'],
  [/^sales\/pricing\/packages\/[^/]+\/stop$/, 'توقف فروش پکیج'],
  [/^sales\/pricing\/tour-drafts$/, 'ذخیره پیش‌نویس تور'],
  [/^sales\/pricing\/floating-tours\/[^/]+\/period$/, 'ذخیره دوره تور'],
  [/^sales\/pricing\/packages$/, 'ذخیره پکیج فروش'],
  [/^sales\/pricing\/banner-templates$/, 'ذخیره قالب بنر'],
  [/^sales\/pricing\/tour-departures\/periods$/, 'ذخیره دوره حرکت تور'],
  [
    /^sales\/pricing\/packages\/[^/]+\/periods\/[^/]+\/rules$/,
    'ذخیره قواعد قیمت‌گذاری',
  ],
  [
    /^sales\/pricing\/packages\/[^/]+\/departures\/[^/]+\/price-versions$/,
    'ذخیره نسخه قیمت',
  ],
  [/^sales\/pricing\/floating-tours\/[^/]+\/commit$/, 'ثبت قیمت تور شناور'],
  [
    /^sales\/pricing\/tour-drafts\/[^/]+\/charter-excel\/prices$/,
    'ثبت قیمت‌های چارتر',
  ],
  [
    /^sales\/site-commerce\/v1\/[^/]+\/publications\/[^/]+\/[^/]+$/,
    'تغییر وضعیت انتشار در سایت',
  ],
  [
    /^sales\/site-commerce\/v1\/[^/]+\/profiles\/[^/]+\/[^/]+\/withdraw$/,
    'لغو انتشار در سایت',
  ],
  [
    /^sales\/site-commerce\/v1\/[^/]+\/hotel-profiles\/[^/]+$/,
    'ذخیره مشخصات هتل در سایت',
  ],
  [
    /^sales\/site-commerce\/v1\/[^/]+\/visa-profiles\/[^/]+$/,
    'ذخیره مشخصات ویزا در سایت',
  ],
  [
    /^sales\/site-commerce\/v1\/[^/]+\/geography-profiles\/[^/]+\/[^/]+$/,
    'ذخیره مشخصات مقصد در سایت',
  ],
  [/^ticket-catalog\/offers\/[^/]+\/status$/, 'تغییر وضعیت بلیط'],
  [/^ticket-catalog\/offers\/batch(?:\/resize)?$/, 'تغییر گروهی بلیط‌ها'],
  [
    /^ticket-catalog\/(?:offers\/[^/]+\/(?:round-trip-sale-price\/[^/]+|standalone-sale-price)|sale-price-targets)$/,
    'ثبت قیمت فروش بلیط',
  ],
  [/^ticket-catalog\/tours\/departures$/, 'ثبت حرکت تور'],
  [
    /^ticket-catalog\/tours\/departures\/[^/]+\/status$/,
    'تغییر وضعیت حرکت تور',
  ],
  [/^reservations\/requests\/[^/]+\/passengers\//, 'ویرایش مشخصات مسافر'],
  [/^reservations\/requests\/[^/]+\/documents$/, 'ثبت مدارک رزرو'],
  [
    /^reservations\/requests\/[^/]+\/supplier-email$/,
    'ارسال ایمیل تأمین‌کننده',
  ],
  [/^reservations\/requests\/[^/]+\/finance-review$/, 'ارسال برای بررسی مالی'],
  [/^reservations\/requests\/[^/]+\/workflow$/, 'ثبت تغییرات رزرو'],
  [/^reservations\/requests\/[^/]+\/delivery$/, 'ثبت تحویل مدارک رزرو'],
  [/^reservations\/requests\/[^/]+\/arrangement$/, 'ذخیره چیدمان اتاق‌ها'],
  [
    /^reservations\/requests\/[^/]+\/voucher-brokers\/[^/]+\/leaders$/,
    'ثبت تورلیدر واچر',
  ],
  [/^reservations\/requests\/[^/]+\/service-purchases$/, 'ثبت خرید خدمات رزرو'],
  [/^reservations\/requests\/[^/]+\/hotel-purchase$/, 'ثبت خرید هتل'],
  [
    /^reservations\/requests\/[^/]+\/purchase-batches$/,
    'ثبت گروهی خریدهای رزرو',
  ],
  [
    /^reservations\/requests\/[^/]+\/service-purchases\/[^/]+\/payment$/,
    'ثبت پرداخت خرید',
  ],
  [
    /^reservations\/hotel-rates\/(?:combined-)?packs\/[^/]+\/archive$/,
    'حذف پکیج هتل',
  ],
  [/^reservations\/hotel-rates\/combined-packs$/, 'ذخیره پکیج ترکیبی هتل'],
  [/^reservations\/hotel-rates\/packs\/ranges$/, 'ثبت بازه‌های پکیج هتل'],
  [/^reservations\/hotel-rates\/packs\/[^/]+$/, 'ویرایش پکیج هتل'],
  [/^reservations\/hotel-rates\/packs$/, 'ذخیره پکیج هتل'],
  [
    /^reservations\/hotel-rates\/coefficient-defaults$/,
    'ذخیره ضرایب پیش‌فرض هتل',
  ],
  [/^reservations\/hotel-rates\/shared-periods$/, 'ذخیره دوره مشترک نرخ هتل'],
  [/^reservations\/hotel-rates$/, 'به‌روزرسانی نرخ هتل'],
  [
    /^reservations\/insurance\/settings\/festival$/,
    'ذخیره تنظیمات جشنواره بیمه',
  ],
  [/^reservations\/insurance\/settings$/, 'ذخیره تنظیمات بیمه'],
  [/^reservations\/insurance\/policies\/[^/]+\/cancel$/, 'لغو بیمه‌نامه'],
  [/^reservations\/insurance\/standalone$/, 'ثبت درخواست بیمه‌نامه'],
  [/^reservations\/insurance\/standalone\/[^/]+$/, 'ویرایش درخواست بیمه‌نامه'],

  [/^procurement\/requests\/[^/]+\/commands$/, 'رسیدگی به درخواست خرید'],
  [/^procurement\/petty-registrations$/, 'ثبت تنخواه'],
  [/^procurement\/petty-fund$/, 'ذخیره موجودی و حساب تنخواه'],
  [/^procurement\/categories$/, 'ذخیره دسته‌بندی خرید'],
  [/^procurement\/ticket-purchases$/, 'ثبت خرید بلیط'],
  [/^procurement\/ticket-purchases\/group-costs$/, 'ثبت گروهی هزینه بلیط‌ها'],
  [/^procurement\/ticket-purchases\/[^/]+\/costs$/, 'ثبت هزینه خرید بلیط'],
  [/^finance\/.+\/payments$/, 'ثبت پرداخت'],
  [/^finance\/inbox\/purchase-reviews\/[^/]+\/[^/]+\/decision$/, 'بررسی خرید'],
  [/^finance\/inbox\/sale-contracts\/[^/]+\/decision$/, 'بررسی مالی قرارداد'],
  [/^finance\/inbox\/sales\/[^/]+\/decision$/, 'بررسی دریافت فروش'],
  [
    /^finance\/inbox\/purchases\/invoices\/[^/]+\/decision$/,
    'بررسی فاکتور خرید',
  ],
  [
    /^finance\/inbox\/purchases\/corrections\/[^/]+\/decision$/,
    'بررسی اصلاح خرید',
  ],
  [
    /^finance\/contract-workflow\/checks\/[^/]+\/decisions$/,
    'ثبت تصمیم درباره چک',
  ],
  [/^finance\/requests\/[^/]+\/case-review$/, 'بررسی پرونده مالی'],
  [/^finance\/requests\/[^/]+\/action$/, 'رسیدگی به درخواست مالی'],
  [/^finance\/gateway-bank-settlements\/[^/]+\/decision$/, 'بررسی تسویه درگاه'],
  [/^finance\/requests$/, 'ثبت درخواست مالی'],
  [/^finance\/banks\/[^/]+\/accounts$/, 'ثبت حساب بانکی'],
  [
    /^finance\/banks\/[^/]+\/accounts\/[^/]+\/details$/,
    'ثبت جزئیات حساب بانکی',
  ],
  [/^finance\/banks\/[^/]+\/accounts\/[^/]+$/, 'ویرایش حساب بانکی'],
  [/^finance\/accounting\/books$/, 'ایجاد دفتر حسابداری'],
  [
    /^finance\/accounting\/books\/[^/]+\/tax\/[^/]+\/[^/]+\/delete$/,
    'حذف اطلاعات مالیاتی',
  ],
  [/^finance\/accounting\/books\/[^/]+\/tax\/[^/]+$/, 'ثبت اطلاعات مالیاتی'],
  [
    /^finance\/accounting\/books\/[^/]+\/taxpayer\/drafts\/[^/]+$/,
    'ذخیره پیش‌نویس مالیاتی',
  ],
  [
    /^finance\/accounting\/books\/[^/]+\/taxpayer\/seller$/,
    'ذخیره مشخصات فروشنده',
  ],
  [
    /^finance\/(?:customer|reservation)-document-delivery\//,
    'ثبت مجوز تحویل مدارک',
  ],
  [/^finance\/party-receipts$/, 'ثبت واریزی طرف قرارداد'],
  [/^finance\/receipt-allocations\/[^/]+$/, 'تخصیص دریافت'],
  [
    /^finance\/receipt-allocations\/[^/]+\/[^/]+\/reverse$/,
    'برگشت تخصیص دریافت',
  ],
  [/^finance\/guest-receipts\/[^/]+\/allocate$/, 'تخصیص دریافت مهمان'],
  [/^finance\/guest-receipts\/[^/]+\/accounting$/, 'ثبت حسابداری دریافت مهمان'],
  [/^finance\/settlement-accounts$/, 'ذخیره حساب تسویه'],
  [/^finance\/gateway-bank-settlements$/, 'ثبت تسویه درگاه بانکی'],
  [/^finance\/purchase-fx\/[^/]+$/, 'ثبت نرخ ارز خرید'],
  [
    /^finance\/inbox\/purchase-reviews\/[^/]+\/[^/]+\/payable$/,
    'ثبت بدهی خرید',
  ],
  [/^finance\/inbox\/sales\/[^/]+\/[^/]+\/void$/, 'ابطال دریافت'],
  [/^finance\/ticket-purchases\/[^/]+\/costs$/, 'ثبت هزینه خرید بلیط'],
  [
    /^finance\/contract-workflow\/[^/]+\/authorizations$/,
    'ثبت مجوز مالی قرارداد',
  ],
  [
    /^finance\/contract-workflow\/[^/]+\/instruments$/,
    'ثبت ابزار پرداخت قرارداد',
  ],
  [/^finance\/contract-workflow\/[^/]+\/guarantees$/, 'ثبت ضمانت قرارداد'],
  [/^finance\/contract-workflow\/checks\/[^/]+\/replacement$/, 'جایگزینی چک'],
  [/^finance\/followup\/views$/, 'ذخیره نمای پیگیری مالی'],
  [/^finance\/followup\/views\/[^/]+\/remove$/, 'حذف نمای پیگیری مالی'],
  [/^finance\/followup\/policy$/, 'ذخیره تنظیمات پیگیری مالی'],
  [/^finance\/bank-controls\/designations$/, 'تأیید صاحب حساب'],
  [/^finance\/bank-controls\/advances$/, 'ثبت حواله بدون تسویه خرید'],

  [/^hr\/payroll-worksheets\/[^/]+\/approve$/, 'تأیید کاربرگ حقوق'],
  [/^hr\/payroll-worksheets\/[^/]+\/reopen$/, 'بازگشایی کاربرگ حقوق'],
  [/^hr\/attendance\/activation$/, 'تغییر وضعیت کارکرد'],
  [/^hr\/attendance\/[^/]+\/manual$/, 'ثبت دستی تردد'],
  [/^hr\/attendance\/device\/sync$/, 'همگام‌سازی دستگاه حضور و غیاب'],
  [/^hr\/attendance\/process$/, 'محاسبه کارکرد'],
  [/^hr\/attendance\/close$/, 'بستن دوره کارکرد'],
  [/^hr\/leave-substitutes\/[^/]+$/, 'بررسی جانشینی مرخصی'],
  [/^hr\/shifts\/weekly$/, 'ذخیره شیفت هفتگی'],
  [/^hr\/shifts\/[^/]+\/calendar$/, 'ذخیره تقویم شیفت'],
  [/^hr\/shifts\/[^/]+\/assign$/, 'تخصیص شیفت'],
  [/^hr\/leave\/grants$/, 'ثبت سهمیه مرخصی'],
  [/^hr\/leave\/minutes$/, 'ثبت تغییرات مانده مرخصی'],
  [/^hr\/connections$/, 'ثبت درخواست پرسنلی'],
  [/^hr\/connections\/[^/]+\/response$/, 'پاسخ به درخواست پرسنلی'],
  [/^hr\/records\/[^/]+\/mission-finance$/, 'ارسال درخواست پرداخت مأموریت'],
  [/^hr\/records\/[^/]+\/contract-state$/, 'تغییر وضعیت قرارداد پرسنلی'],
  [/^hr\/payslips\/import$/, 'ورود فیش‌های حقوقی'],
  [/^hr\/payroll-finance\/[^/]+\/action$/, 'بررسی مالی حقوق'],
  [/^hr\/payroll-finance$/, 'ثبت اطلاعات مالی حقوق'],
  [/^hr\/companies$/, 'ثبت شرکت'],
  [/^b2b\/agencies\/[^/]+\/agreements\/[^/]+\/submit$/, 'ارسال قرارداد آژانس'],
  [/^b2b\/agencies\/[^/]+\/agreements\/[^/]+\/review$/, 'بررسی قرارداد آژانس'],
  [
    /^b2b\/agencies\/[^/]+\/agreements\/drafts$/,
    'ذخیره پیش‌نویس قرارداد آژانس',
  ],
  [/^b2b\/agencies\/[^/]+\/agreements(?:\/[^/]+)?$/, 'ذخیره قرارداد آژانس'],
  [/^b2b\/agencies\/[^/]+\/credit-policy$/, 'ذخیره شرایط اعتباری آژانس'],
  [
    /^b2b\/agencies\/[^/]+\/agreed-rates(?:\/[^/]+)?$/,
    'ذخیره نرخ توافقی آژانس',
  ],
  [/^b2b\/agencies\/[^/]+\/profile$/, 'به‌روزرسانی اطلاعات آژانس'],
  [/^b2b\/agencies\/[^/]+\/signatories(?:\/[^/]+)?$/, 'ذخیره صاحب امضای آژانس'],
  [/^b2b\/agencies\/[^/]+\/users(?:\/[^/]+)?$/, 'ذخیره کاربر آژانس'],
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
  [/^iam\/access-options\/roles\/[^/]+$/, 'حذف نقش کاربری'],
  [/^iam\/access-options\/templates$/, 'ذخیره الگوی دسترسی'],
  [/^iam\/access-options$/, 'تنظیم سطح دسترسی'],
  [
    /^settings\/procurement-approval-policies\/[^/]+\/deactivate$/,
    'غیرفعال‌سازی قاعده تأیید خرید',
  ],
  [/^settings\/procurement-approval-policies$/, 'تنظیم تأیید خرید'],
  [
    /^system-management\/v1\/sessions\/users\/[^/]+\/revoke$/,
    'پایان دادن به نشست‌های کاربر',
  ],
  [/^system-management\/v1\/sessions\/[^/]+\/revoke$/, 'پایان دادن به نشست'],
  [/^system-management\/v1\/backup-requests$/, 'درخواست پشتیبان‌گیری'],
  [/^system-management\/v1\/numbering-schemes\/[^/]+\/issue$/, 'صدور شماره'],
  [/^system-management\/v1\/contract-templates$/, 'ذخیره قالب قرارداد'],
  [/^system-management\/v1\/templates$/, 'ذخیره قالب'],
  [/^system-management\/v1\/numbering-schemes$/, 'ذخیره الگوی شماره‌گذاری'],
  [/^system-management\/v1\/notification-channels$/, 'ذخیره کانال اعلان'],
  [/^system-management\/v1\/feature-flags$/, 'تغییر وضعیت قابلیت‌ها'],
  [/^system-management\/v1\/settings$/, 'ذخیره تنظیمات سیستم'],
  [/^legal-entities\/contract-archive\/restore$/, 'بازیابی قرارداد'],
  [/^legal-entities\/[^/]+\/status$/, 'تغییر وضعیت شرکت'],
  [/^integrations\/v1\/ghestiroo\/admin-grants$/, 'مدیریت دسترسی قسطی‌رو'],
  [/^integrations\/v1\/sites\/[^/]+\/bundle$/, 'ذخیره بسته اتصال سایت'],
  [/^integrations\/v1\/sites\/[^/]+\/lifecycle$/, 'تغییر وضعیت اتصال سایت'],
  [
    /^integrations\/v1\/(?:sites\/[^/]+|ghestiroo)\/connection$/,
    'ذخیره تنظیمات اتصال',
  ],
  [/^integrations\/v1\/registry$/, 'ذخیره تنظیمات یکپارچه‌سازی'],
  [/^integrations\/v1\/registry\/initialize$/, 'راه‌اندازی یکپارچه‌سازی'],
  [/^integrations\/telephony\/connections$/, 'ذخیره تنظیمات تلفن'],
  [/^integrations\/telephony\/mappings$/, 'ذخیره نگاشت داخلی‌ها'],
  [/^integrations\/v1\/seo\/[^/]+\/settings$/, 'ذخیره تنظیمات سئو'],
  [
    /^integrations\/v1\/seo\/[^/]+\/editorial-drafts$/,
    'ذخیره پیش‌نویس محتوای سئو',
  ],
  [
    /^integrations\/v1\/seo\/[^/]+\/observations\/[^/]+$/,
    'ثبت نتیجه بررسی سئو',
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
    if (method === 'DELETE') {
      if (/^finance\/banks\/[^/]+\/accounts\/[^/]+$/.test(path))
        return 'حذف حساب بانکی';
      if (/^b2b\/agencies\/[^/]+\/agreed-rates\/[^/]+$/.test(path))
        return 'حذف نرخ توافقی آژانس';
      if (/^b2b\/agencies\/[^/]+\/signatories\/[^/]+$/.test(path))
        return 'حذف صاحب امضای آژانس';
      if (/^master-data\/currency-rates\/[^/]+$/.test(path))
        return 'حذف نرخ ارز';
      if (/^master-data\/organizations\/[^/]+\/addresses\/[^/]+$/.test(path))
        return 'حذف نشانی سازمان';
    }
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
  'ارسال مجدد عملیات روزانه': 'عملیات برای بررسی مجدد آماده شد.',
  'اصلاح دستی آرتیکل روزانه':
    'اصلاح ذخیره شد. وضعیت ثبت روزانه را در کارتابل بررسی کنید.',
  'حذف پکیج هتل': 'پکیج از فهرست پکیج‌های فعال حذف شد.',
  'ابطال دریافت': 'دریافت انتخاب‌شده باطل شد.',
  'حذف سند حسابداری': 'سند به فهرست اسناد حذف‌شده منتقل شد.',
  'ارسال سند برای تأیید': 'سند در انتظار تأیید است.',
  'بستن تیکت': 'تیکت بسته شد.',
  'بازگشایی تیکت': 'تیکت دوباره برای پیگیری باز شد.',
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
  if (
    /^sales\/site-commerce\/v1\/[^/]+\/publications\/ticket\/[^/]+$/.test(path)
  ) {
    if (status === 409 || status === 412)
      return {
        key,
        title,
        tone: 'warning',
        description:
          'وضعیت انتشار این پرواز تغییر کرده است. فهرست را دوباره دریافت کنید و انتخاب سایت را بررسی کنید.',
      };
    if (status === 400 || status === 422)
      return {
        key,
        title,
        tone: 'warning',
        description: 'علت رد انتشار زیر نام سایت مقصد نمایش داده شده است.',
      };
    if (status >= 500)
      return {
        key,
        title,
        tone: 'error',
        description: 'سرویس انتشار پاسخ معتبر نداد. دوباره تلاش کنید.',
      };
  }
  return failureToast(title, status);
}
