# برنامه انتقال، انتشار و بازیابی مالی

## تغییر مالک ثبت در هر دفتر

این برنامه برای هر یک از سه شرکت جدا اجرا می‌شود. هیچ تاریخ شروع عملیاتی در این تحویل تعیین نشده است.

| دسته | مسیر مبدأ | مالک مقصد در صورت تأیید | مبنای ورود | کنترل هم‌پوشانی |
|---|---|---|---|---|
| فروش و خرید | رویداد/تصمیم معتبر فروش یا خرید و مسیر قدیمی همان دفتر | نوبت TRADE در دفتر و روز مصوب | فقط نسخه جدید عملیات پس از زمان شروع مصوب دفتر | سند قدیمی متصل یا رزرو فعال، قبل از ساخت اثر بررسی شود |
| دریافت و پرداخت | دریافت واقعی، پرداخت واقعی، واریز بانک | نوبت FUNDS | مبلغ/ارز و مدرک واقعی، نسخه معتبر | دریافت، تخصیص و تسویه سه مرجع مستقل باقی بمانند |
| چک و ضمانت | رویداد معتبر مدرک | FUNDS یا قاعده صریح بدون ثبت | نوع، مرحله، معین و مجوز دفتر | فقط وصول یا برداشت واقعی می‌تواند نقدینگی را تغییر دهد |
| وجوه مهمان نیایش | رسید تأییدشده، تسویه و تخصیص | اثر وجه شناسایی‌نشده و اثر انتقال مستقل | فقط در نگاشت و دفتر مجاز نیایش | هنگام تخصیص، اثر بانک مجدد تولید نشود |

برای هر دفتر و زیرنوع، فهرست عملیات قبلاً ثبت‌شده، پیش‌نویس باز، تأییدشدهٔ ثبت‌نشده و منابع بدون پیوند را پیش از شروع تطبیق دهید. در جدول تحویل مالکیت، شناسه و نسخه عملیات، زمان شروع آتی، شناسه اثر/سند قبلی، مسئول و حالت زمان‌بند را ثبت کنید. منبع تاریخی فاقد پیوند نیازمند بررسی موردی است. در صورت توقف، نوبت جدید را ببندید و مالک هر اثر ثبت‌شده را حفظ کنید. از اجرای هم‌زمان دو مسیر برای همان کلید جلوگیری کنید.

## فهرست Migrationهای موجود

[دروازه معماری مرحله چهار](FIN-POSTING-04-DATA-ARCHITECTURE-GATE.md) مبنای جداسازی اثر و آرتیکل است. جدول زیر از SQL موجود در شاخه ساخته شده است. اعمال روی سازمان به تأیید جدا برای همان نسخه، پشتیبان معتبر و آزمون قفل/زمان اجرای دیتابیس مقصد نیاز دارد. قبل از هر فایل، وجود نسخه پیشین و سلامت قیود را کنترل کنید. اگر اعمال شکست خورد، عملیات بعدی را متوقف و وضعیت کاتالوگ و دفتر Migration را با SQL مقایسه کنید.

| فایل و مرحله | جدول‌های ایجاد/تغییر | قیود و حفاظت در SQL | داده / اثر مهم |
|---|---|---|---|
| [20261129153000_finance_operational_purchase_review](../../packages/database/prisma/migrations/20261129153000_finance_operational_purchase_review/migration.sql) · ۰۲ | FinanceTicketPurchaseCostRevision, finance_operational_requests | FK, unique, index, check, NOT NULL | DDL؛ قیود ممکن است برای بررسی یا ساخت ایندکس قفل بگیرند |
| [20261129153500_finance_purchase_review_due_date](../../packages/database/prisma/migrations/20261129153500_finance_purchase_review_due_date/migration.sql) · ۰۲ | finance_operational_requests | check, NOT NULL | DDL؛ قیود ممکن است برای بررسی یا ساخت ایندکس قفل بگیرند |
| [20261130090000_finance_contract_workflow](../../packages/database/prisma/migrations/20261130090000_finance_contract_workflow/migration.sql) · ۰۳ | finance_check_events, finance_checks, finance_contract_authorizations, finance_gateway_settlement_allocations, finance_gateway_settlements, finance_guarantee_cycles, finance_operational_requests | FK, unique, index, NOT NULL | DDL؛ قیود ممکن است برای بررسی یا ساخت ایندکس قفل بگیرند |
| [20261130091000_finance_workflow_constraints](../../packages/database/prisma/migrations/20261130091000_finance_workflow_constraints/migration.sql) · ۰۳ | finance_checks, finance_contract_authorizations, finance_gateway_settlement_allocations, finance_gateway_settlements, finance_guarantee_cycles | check, NOT NULL | DDL؛ قیود ممکن است برای بررسی یا ساخت ایندکس قفل بگیرند |
| [20261201090000_finance_check_movements](../../packages/database/prisma/migrations/20261201090000_finance_check_movements/migration.sql) · ۰۳ | finance_check_events, finance_checks | FK, unique, index, check, NOT NULL | DDL؛ قیود ممکن است برای بررسی یا ساخت ایندکس قفل بگیرند |
| [20261201170000_accounting_daily_posting](../../packages/database/prisma/migrations/20261201170000_accounting_daily_posting/migration.sql) · ۰۴ | accounting_journals, accounting_posting_effects, accounting_posting_lines, accounting_posting_policies, accounting_posting_rules, accounting_posting_runs, accounting_posting_slots, accounting_self_approvals | FK, unique, index, check, trigger, function, NOT NULL | DDL؛ قیود ممکن است برای بررسی یا ساخت ایندکس قفل بگیرند |
| [20261201173000_daily_posting_recovery](../../packages/database/prisma/migrations/20261201173000_daily_posting_recovery/migration.sql) · ۰۴ | accounting_posting_effects | check, trigger, function, NOT NULL | DDL؛ قیود ممکن است برای بررسی یا ساخت ایندکس قفل بگیرند |
| [20261201174500_daily_journal_protection](../../packages/database/prisma/migrations/20261201174500_daily_journal_protection/migration.sql) · ۰۴ | accounting_posting_effects | FK, unique, index, check, trigger, function, NOT NULL | DDL؛ قیود ممکن است برای بررسی یا ساخت ایندکس قفل بگیرند |
| [20261201180000_daily_review_ownership](../../packages/database/prisma/migrations/20261201180000_daily_review_ownership/migration.sql) · ۰۴ | accounting_posting_reservations | FK, index, trigger, function, NOT NULL | DDL؛ قیود ممکن است برای بررسی یا ساخت ایندکس قفل بگیرند |
| [20261201181500_daily_amendment_basis](../../packages/database/prisma/migrations/20261201181500_daily_amendment_basis/migration.sql) · ۰۴ | accounting_posting_effects | unique, index, check, trigger, function, NOT NULL | DDL؛ قیود ممکن است برای بررسی یا ساخت ایندکس قفل بگیرند |
| [20261201183000_daily_unchanged_review](../../packages/database/prisma/migrations/20261201183000_daily_unchanged_review/migration.sql) · ۰۴ | accounting_posting_effects | check, NOT NULL | DDL؛ قیود ممکن است برای بررسی یا ساخت ایندکس قفل بگیرند |
| [20261202090000_verified_guest_receipts](../../packages/database/prisma/migrations/20261202090000_verified_guest_receipts/migration.sql) · ۰۴ / مهمان | accounting_posting_effects, sales_receipt_allocations, website_contract_payments | FK, unique, index, check, trigger, function, NOT NULL | دستور سطح اول DROP؛ متن SQL مبنای بررسی است |
| [20261202090500_guest_receipt_attestation](../../packages/database/prisma/migrations/20261202090500_guest_receipt_attestation/migration.sql) · ۰۴ / مهمان | website_contract_payments | SQL فایل | DDL؛ قیود ممکن است برای بررسی یا ساخت ایندکس قفل بگیرند |

## پشتیبان و آزمون بازیابی

در پایگاه مستقل، نسخه قدیمی ۲۷۹ Migration داشت؛ نسخه جدید ۲۸۷. مسیر ارتقا هشت فایل پس از مرحله سوم را اجرا کرد. ایجاد پایگاه‌های خالی نیز زنجیره موجود کامل را آزمود. از هر جدول عمومی به جز دفتر داخلی Prisma در نسخه قبلی شمار ردیف و اثر محتوای همه ستون‌های قبلی، مستقل از ترتیب، ثبت شد. پس از ارتقا ستون‌های قدیمی دوباره خوانده شدند. dump سفارشی PostgreSQL در پایگاه مستقل دوم با تراکنش واحد restore شد و همه ستون‌های جدید نیز مقایسه شدند. این آزمون، بازگشت از خرابی واقعی سازمان یا پشتیبان رسانه‌های خارج پایگاه را پوشش نمی‌دهد.

- ارتقا: 359 جدول و 15575 ردیف آزمایشی، تفاوت محتوای قدیمی 0.
- بازیابی: 367 جدول، 15575 ردیف، اختلاف 0. حجم dump برابر 2793954 بایت؛ زمان کل 103.74 ثانیه.
- نمونه شامل sales_contracts = 246, accounting_journals = 128, accounting_journal_lines = 266, finance_checks = 56, finance_operational_requests = 283, document_versions = 300 است.

پیش از انتشار مجاز، نرم‌افزار/Commit، نسخه و تنظیمات PostgreSQL، Schema، تاریخچه Migration، پیکربندی شرکت‌ها و قواعد، صف و وضعیت زمان‌بند را همراه سند محتویات نسخه ثبت کنید. فایل‌های پیوست را با شناسه نسخه، checksum، سیاست رمزگذاری و روش بازیابی کلیدها در محل مجاز جداگانه پوشش دهید. کلید یا مدرک مشتری را در مخزن پروژه قرار ندهید. زمان توقف و نقطه بازیابی مورد قبول را مالک سرویس تعیین کند.

پس از بازیابی مجاز، با زمان‌بند متوقف، شماره‌های قبلی، کلیدهای یکتا و روابط قرارداد، شمار اسناد و آرتیکل، تراز دفتر، مانده هر ارز، تخصیص رسید، آخرین نوبت و مالک اثر را با snapshot مقایسه کنید. پیوست نمونه را از مسیر خواندن مجاز باز کنید. بازپخش کنترل‌شده یک درخواست ثبت‌شده باید همان نتیجه را بدهد. آزمون بازپخش در موتور مستقل انجام شد؛ اجرای بازپخش روی همین clone بازیابی‌شده به‌طور جدا در آمار لحاظ نشده است.

## ترتیب انتشار پیشنهادی

۱. مالک محصول و مالی، محدوده هر دفتر، نسخه نهایی و مسئول توقف را امضا کنند. موارد P0/P1 مرتبط باید بسته شوند. تأیید فنی، پذیرش نقش‌ها، تأیید حساب‌ها و مجوز انتشار چهار امضای مستقل دارند.

۲. پشتیبان آزموده‌شده تهیه و زمان‌بند دفتر را در حالت توقف نگه دارید. حجم و قفل‌های DDL، فضای آزاد، اتصال‌های فعال و نسخه سازگار سرویس قبلی را کنترل کنید. مهاجرت را فقط برای نسخه و محیطی اجرا کنید که مجوز کتبی دارد.

۳. سرویس سازگار و سپس وب را منتشر کنید. در همان محدوده فقط خواندن دفتر، دوره، یک سند قدیمی، یک آرتیکل، کارتابل و گزارش را کنترل کنید. شمار ردیف و تراز را با قبل مقایسه کنید. انتشار وب مجوز شروع زمان‌بند نیست.

۴. پس از پذیرش جدا، یک دفتر و دامنه مصوب را فعال کنید. در نوبت اول، تاریخ واقعی/تأیید/سند، جمع بدهکار/بستانکار، کلید اثر، شماره سند، صف خطا، مانده مشتری، پرداخت کارگزار و تسویه بانک را تطبیق دهید. گسترش به دفتر بعدی نیاز به پذیرش همان دفتر دارد.

## توقف و بازگشت

با ثبت مضاعف، نشت بین شرکت‌ها، سند نامتوازن، تغییر سند قطعی، شکست اتمیک یا مانده غلط، اجرای جدید و dispatch محدوده متاثر را متوقف کنید و نسخه نرم‌افزار، صف، نوبت، گروه‌ها و زمان آخرین ثبت موفق را حفظ کنید. مسئول مالی اثرهای واقعاً ثبت‌شده را با دفتر مقایسه کند. در خطر زیرساختی مشترک، تمام دفاتر متاثر متوقف شوند.

بازگردانی برنامه فقط پس از اثبات سازگاری آن با Schema جاری انجام شود. برای ناسازگاری ساختاری ابتدا در نسخه مجزا بازیابی و تطبیق کنید. Restore قدیمی روی پایگاه فعال می‌تواند عملیات معتبر بعد از پشتیبان را از بین ببرد؛ برای آنها برنامه حفظ/بازیابی نقطه‌ای با مالک لازم است. سند قطعی با اثر اصلاحی دارای مدرک و مرجع به اصل اصلاح می‌شود. بازگشت به مسیر قدیمی، مجوز ثبت دوباره اثرهای روز جدید نیست.
