# مرحلهٔ ۰۲ از ۰۶ مالی نورا | کارتابل و اسناد عملیاتی

## Architecture Review

مالی چهار اتفاق را با شناسهٔ جدا دنبال می‌کند. فروش به قرارداد، خرید به ردیف خرید خدمت یا نسخهٔ هزینهٔ بلیت یا فاکتور خرید، دریافت به ردیف دریافت مشتری و پرداخت به قسط پرداخت‌شده وصل است. شمارهٔ قرارداد برای یافتن عملیات مرتبط کاربرد دارد. دو قسط یک قرارداد دو شناسه دارند. مبنا شاخهٔ `finance` پس از تحویل مرحلهٔ اول در `5fde5d9ee` است.

## Previous Phase Verification

شماره‌گذاری قراردادها، کدینگ، تقویم مالی و ارتباط جهان آکادمی با دفتر جهان باستان از مرحلهٔ اول استفاده می‌شوند. فروش آکادمی صادرکنندهٔ تجاری، مشتری و سایت خود را دارد. رسیدگی مالی از دفتر جهان باستان استفاده می‌کند. نبود تفصیلی تنظیم‌شده با عنوان «تعیین نشده» قابل تشخیص است. [گزارش تحویل مرحلهٔ اول](FIN-FOUNDATION-01.md)

## Gap Analysis

| قابلیت | قبل | رفتار مورد انتظار و تغییر این مرحله | فایل یا API اصلی | محدودیت یا شرط |
|---|---|---|---|---|
| بررسی فروش | مشاهدهٔ دریافت‌های قرارداد | فروش تأییدشده پیش از وصول در کارتابل قابل بررسی است. تغییر مؤثر اطلاعات تجاری، بررسی تازه می‌خواهد. | finance-sale-review.public.ts | مانده تابع گردش دریافت است. |
| بررسی خرید خدمت و بلیت | ثبت هزینه و اقساط خرید | تصمیم به ردیف واقعی و دفتر وصل است. هر نسخهٔ جدید خرید جدا بررسی می‌شود. | purchase-review.ts | تصمیم مالی به نسخهٔ جاری و دورهٔ معتبر نیاز دارد. |
| فاکتور خرید سازمانی | گردش تأیید، برگشت و پرداخت در ماژول خرید | مجوز عمل، نسخه و ارسال تکراری کنترل می‌شوند. | finance-inbox.service.ts | گردش مالک برای رد نهایی مستقل از برگشت اصلاحی وضعیت مجزا ندارد. |
| سند دریافت و پرداخت | مدارک و پرداخت در مسیرهای متعدد | در دریافت دستی نیازمند مدرک، نسخهٔ سالم همان رسید بررسی می‌شود. برای حوالهٔ مستقیم جدید تأمین‌کننده مدرک همان عملیات پیش از ثبت بررسی می‌شود. | sales-payment-receipts.ts، transfer-proof.ts | مدارک و حساب‌های قبلی از مسیر قبلی خوانده می‌شوند. |
| وضعیت ثبت دفتری | پیوند سند یا رویداد موجود | وضعیت بررسی مالی و وضعیت واقعی رویداد یا سند به‌صورت جدا در جزئیات قابل خواندن‌اند. | operational-basis.ts، finance-source-references.tsx | تاریخ عملیات یا حساب مجهول خالی می‌ماند. |
| بازگشت نتیجه به مبدأ | تصمیم‌های پرداخت و تأیید خرید یکجا دنبال می‌شدند | رزرواسیون و خرید بلیت، نتیجه و دلیل مالی را کنار خرید مربوط نشان می‌دهند. | reservation-inbox.tsx، ticket-purchases/workspace.tsx | خرید اصلاح‌شده با شناسهٔ جدید بررسی می‌شود. |
| دفتر بلیت قدیمی | بعضی هزینه‌ها فقط شعبه داشتند | دفتر خرید جدید ثبت می‌شود. سابقهٔ قدیمی با ارتباط معتبر دفتر فیلتر می‌شود. | ticket-book-scope.ts | در شعبهٔ مشترک، دفتر مبهم نیازمند تعیین تکلیف توسط مالک است. |

## Operational Document Architecture

| نوع | هویت و مالک | تأیید و مانده |
|---|---|---|
| فروش | SalesContract و نسخهٔ فروش. فروشنده از ارتباط HR، مشتری و پرداخت‌کننده از قرارداد و سایت از سفارش وب خوانده می‌شوند. | تصمیم با شناسهٔ عملیات و نسخه روی تاریخچهٔ قرارداد نوشته می‌شود. تأیید فروش مستقلاً قابل انجام است. |
| خرید | ReservationServicePurchase در رزرواسیون، FinanceTicketPurchaseCostRevision در گردش خرید بلیت، ProcurementInvoice و نسخهٔ تحویل در خرید سازمانی | نوع PURCHASE_REVIEW در FinanceOperationalRequest و FinanceOperationalRevision برای خدمت و بلیت استفاده می‌شود. دیدن یک خرید در صف ردیف جدید در پایگاه ایجاد نمی‌کند. |
| دریافت | SalesContractPaymentEntry و تخصیص‌های واقعی دریافت | ادعای مشتری، دریافت چک، وصول چک و دریافت وجه جدا هستند. چک ضمانت ماندهٔ وصول‌شده را افزایش نمی‌دهد. |
| پرداخت | نسخهٔ پرداخت بلیت، خدمت، فاکتور یا درخواست عملیاتی مالی | شمارهٔ عملیات هر قسط، مبلغ، ارز و مدرک آن قابل پیگیری است. در پرداخت با صرافی، رسید کارگزار مبنای تسویه تا مبلغ همان رسید است. |

برای تصمیم جدید، سرویس مالکیت منبع، شرکت، شعبه، دفتر، دوره و نسخه را کنترل می‌کند. کلید بازپخش با اطلاعات تصمیم سنجیده می‌شود. تصمیم، سابقه و تغییر وضعیت در یک تراکنش ثبت می‌شوند. رقابت دو تصمیم روی نسخهٔ واحد باید یک برنده داشته باشد. پرداخت با مبلغ یا منبع متفاوت تحت کلید استفاده‌شده تعارض است. جمع و مانده با Decimal و کد ارز محاسبه می‌شوند. در مثال‌های آزمون، مبلغ ریالی ده برابر تومان است.

**تنخواه**. ارجاع مأموریت از منابع انسانی از مسیر referToPetty به رابط خرید و ProcurementPettyEntry می‌رسد. شناسهٔ ثبت تنخواه در دادهٔ ارجاع نگهداری می‌شود. صندوق و اقلام تنخواه در خرید و درخواست و نسخه‌های تصمیم یا پرداخت در مالی پیگیری می‌شوند. تنخواه و هزینهٔ عمومی می‌توانند شمارهٔ قرارداد خالی داشته باشند.

## Financial Inbox Architecture

مسیر کاربر «مالی ← کارتابل درخواست‌ها» است. فهرست صفحه‌بندی‌شده از GET /finance/inbox/page و سوابق دریافتی و پرداختی از GET /finance/transaction-history خوانده می‌شوند. دسته‌های فروش، خرید، دریافت، پرداخت، خزانه و چک، تنخواه و اصلاح قابل جست‌وجو هستند. ردیف‌های در انتظار، تأییدشده و بایگانی از هم جدا هستند. یک چک می‌تواند در دو فیلتر پیدا شود و همچنان یک عملیات باشد. مبالغ مختلف یک قرارداد چندارزی با جمع اسمی ارزها نمایش داده نمی‌شوند.

کارشناس با انتخاب ردیف، منبع، طرف حساب، مبلغ و ارز، شماره و پیوند قرارداد در صورت وجود، تاریخچه، دلیل و پیوند سند قابل دسترس را می‌بیند. برای فروش و خرید خدمت یا بلیت، «تأیید»، «رد» و «بازگشت برای اصلاح» مطابق اختیار کاربر نمایش داده می‌شود. رد و بازگشت دلیل لازم دارند. نمایش نتیجه بعد از پاسخ سرور به‌روز می‌شود. نتیجهٔ خرید خدمت و بلیت در صفحهٔ واحد مبدأ نیز قابل خواندن است.

## Accounting Integration Safety

| عمل | اثر حسابداری قابل پیگیری |
|---|---|
| تصمیم جدید بررسی فروش، خدمت یا بلیت | تصمیم عملیاتی و تاریخچه ثبت می‌شوند. این مسیر فرمان صدور پیش‌نویس، سند قطعی یا ثبت دفتر کل ندارد. |
| تأیید دریافت واجد شرایط | مسیر قبلی می‌تواند CUSTOMER_RECEIPT و در وضعیت مجاز، رویداد نسخه‌دار خود قرارداد را بسازد. سند فروش به‌عنوان سند دریافت معرفی نمی‌شود. |
| تأیید فاکتور سازمانی | مسیر قبلی SUPPLIER_INVOICE_APPROVED را طبق تنظیم فعال‌سازی فعلی تولید می‌کند. |
| پرداخت واقعی | مسیرهای موجود بلیت، خدمت و فاکتور می‌توانند رویداد قابل‌پرداخت و رویداد پرداخت خود را طبق نوع منبع ثبت کنند. بازپخش همان عملیات، قسط تازه ایجاد نمی‌کند. |
| رد، بازگشت یا اخذ چک ضمانت | این اقدامات به‌تنهایی دریافت یا پرداخت تازه ایجاد نمی‌کنند. سوابق تصمیم برای کاربر مجاز باقی می‌مانند. |

پردازشگر موجود با تطبیق یک الگوی فعال و اختیار معتبر می‌تواند پیش‌نویس بسازد. وضعیت POSTED از سند واقعی خوانده می‌شود. وضعیت خطای پردازش، انتظار، پیش‌نویس، قطعی، سابقهٔ اصلاحی و نیاز به تنظیم از هم متمایزند. در references.operation هویت، گروه پیشنهادی، نسخه، دفتر در صورت احراز، مبلغ و ارز، تاریخ واقعی موجود، تاریخ تأیید و شناسهٔ اثر مرتبط ارائه می‌شود. ایجاد موتور تجمیع روزانه، تخصیص آرتیکل و اجرای ساعت ۲۳:۳۰ متعلق به مرحلهٔ چهارم است. قابلیت موجود صدور دفتر کل از مسیر خود ادامه دارد.

برای طراحی مرحلهٔ چهارم، اگر هر آرتیکل دقیقاً یک رویداد دارد، ارتباط واقعی آرتیکل به رویداد کفایت می‌کند. در تجمیع چند منبع به یک آرتیکل، جدول تخصیص با شناسهٔ آرتیکل، شناسهٔ رویداد، ارز و مبلغ سهم هر منبع لازم است. مجموع سهم‌ها باید با مبلغ آرتیکل و مجموع بدهکار با بستانکار سند برابر باشد. یکتایی فعلی journalId و بازپخش فرمان مجموعهٔ منابع باید پیش از انتخاب طرح نهایی بررسی شوند.

## Permission Matrix

| عمل | اختیار و محدوده |
|---|---|
| مشاهدهٔ کارتابل | finance.read و محدودهٔ شعبه و شرکت فعال؛ نتیجهٔ مجاز منبع و دفتر مبنای فهرست و جست‌وجو است. |
| بررسی فروش | finance.sale.approve یا finance.sale.reject، بازگشت با finance.review.return. |
| بررسی خرید | finance.purchase.approve یا finance.purchase.reject برای خدمت و بلیت، بازگشت با finance.review.return. فاکتور سازمانی از تصمیم‌های مورد پشتیبانی خرید استفاده می‌کند. |
| تأیید دریافت و ثبت پرداخت | finance.receipt.approve یا finance.payment.create طبق عمل، سپس کنترل حساب، روش، مبلغ و مدرک. |
| مشاهدهٔ سند دفتری | مجوز خواندن سند حسابداری و دفتر مربوط. مشاهدهٔ ردیف عملیاتی به‌تنهایی مجوز خواندن شماره یا جزئیات سند ایجاد نمی‌کند. |
| نقش‌های عملیاتی | نتیجهٔ تصمیم از رابط مالک روی خرید مجاز همان واحد خوانده می‌شود. فعال‌کردن مجوزها برای کاربران واقعی از مدیریت نقش‌ها انجام می‌شود. |

مدل فعلی دسترسی شرکت بر زمینهٔ شرکت منتخب، شعب مجاز، صادرکننده و دفتر تکیه دارد. تعیین اینکه دو کارمند یک شعبهٔ مشترک صرفاً حق انتخاب دو شرکت متفاوت را دارند، به ماتریس انتساب صریح کاربر یا نقش به شرکت نیاز دارد. رابطهٔ مستقیم تفصیلی حسابداری به کارمند نیز در مدل موجود وجود ندارد. هیچ‌کدام از روی نام معادل‌سازی نشده‌اند.

## Database Impact

دو فایل SQL با مجوز مالک فقط در PostgreSQL آزمایشی اجرا شدند. اولی روابط اختیاری servicePurchaseId و ticketCostId را با منع حذف منبع و ایندکس یکتا، و bookId هزینهٔ بلیت را اضافه می‌کند. قید جدول برای PURCHASE_REVIEW دقیقاً یک منبع، نسخهٔ مثبت، دورهٔ مالی و وضعیت معتبر می‌خواهد. دومی اجازه می‌دهد سررسید بررسی خرید خالی باشد. الزام سررسید سایر انواع درخواست در پایگاه پابرجاست. این فایل‌ها حاوی UPDATE، DELETE یا backfill نیستند. راه‌اندازی واقعی نیازمند اعمال تغییر ساختار و همگام‌سازی کاتالوگ مجوزها در انتشار جداگانه است.

## Backward Compatibility

شماره قرارداد، کد تفصیلی و سند قطعی سابق در این تغییر بازنویسی نمی‌شوند. پروندهٔ قدیمی بی‌دفتر از روی اسم یا شمارهٔ آزاد به شرکتی منتسب نمی‌شود. ثبت مستقل بررسی خرید، مسیر پرداخت موجود را برای سوابق قبلی حفظ می‌کند. در مورد رد یا بازگشت ثبت‌شده، پرداخت جدید همان نسخه کنترل می‌شود. برای تنخواه و پرداخت‌های قبلی از مدل موجود استفاده می‌شود.

## Handoff to Phase 03

ورودی‌های معتبر عبارت‌اند از قرارداد و پرداخت فروش، خرید واقعی خدمت، نسخهٔ هزینهٔ بلیت، تحویل فاکتور، تصمیم عملیاتی، هویت شاخه/دفتر و شواهد پرداخت. برای ثبت تصمیم از POST /finance/inbox/sale-contracts/:contractId/decision یا POST /finance/inbox/purchase-reviews/:type/:id/decision استفاده شود. type یکی از SERVICE و TICKET است. بدنه شامل operationId، sourceVersion، expectedFinanceVersion، action و reason است. تصمیم‌های مجاز APPROVE، REJECT و CORRECTION_REQUIRED هستند. برای اقساط از API پرداخت همان منبع و برای نمایش اثر از references.operation استفاده شود.

موارد باز برای تصمیم مالک، وضعیت رد نهایی فاکتور سازمانی در ماژول خرید، محدودیت اختصاصی شرکت برای کارمند دارای شعبهٔ مشترک و نگاشت مستقیم تفصیلی پرسنل‌اند. درآمد، تضامین، مهلت چک، واچر و سیاست کنسلی تعمیم داده نشده‌اند. نقطهٔ تحویل، کامیت این گزارش در شاخهٔ finance است و با `git log -1 -- docs/tasks/FIN-OPERATIONS-02.md` در نسخهٔ تحویلی قابل بازیابی است.

## Test Results

| آزمون | نتیجه و شاهد |
|---|---|
| فروش و پیش‌پرداخت | قرارداد ۱۰۰ میلیون تومانی، تأیید فروش قبل از وصول، تسویهٔ صفر هنگام تأیید و ماندهٔ ۷۰ میلیون پس از دریافت ۳۰ میلیون. |
| خرید و قسط | خرید هتل ۴۵ میلیون، پرداخت اولیه صفر، قسط ۲۰ میلیون، مانده ۲۵ میلیون. ارسال دوباره فقط یک نسخهٔ پرداخت باقی گذاشت. |
| چند عملیات و تغییر نسخه | دو دریافت و سه خرید مربوط به یک قرارداد شناسه‌های مستقل دارند. تغییر قیمت فروش بررسی تازه ایجاد کرد. برگشت خرید برای اصلاح دلیل قابل خواندن داشت و پرداخت جدید همان نسخه متوقف شد. |
| دسترسی و رقابت | مشاهده و تصمیم روی منبع شرکت یا شعبهٔ خارج از محدوده رد شد. هزینهٔ بلیت در شعبهٔ مشترک فقط در دفتر تخصیص‌یافته قابل بررسی بود. دو تصمیم متعارض روی نسخهٔ یکسان یک برنده داشتند. |
| مدارک و اثر دفتری | کلید تکراری، مبلغ تغییرکرده، مدرک ناسازگار، وصول چک و جلوگیری از رویداد دفتری دوباره بررسی شدند. |
| عملیات غیرقراردادی | آزمون PostgreSQL رویدادهای مالی، چرخهٔ تنخواه دستی شامل تأمین، خرج، افزایش وجه، برگشت و ماندهٔ صندوق را پوشش داد. |
| رگرسیون مرحلهٔ اول | شماره‌گذاری و اتصال آکادمی، کدها و خواندن سوابق بر پایگاه‌های آزمایشی بررسی شدند. هشت آزمون کدینگ روی پایگاه آزمایشی جدا و seedشده موفق شدند. آمار ۲۹۹ مورد در گزارش مرحلهٔ اول مربوط به اجرای همان مرحله است. |

در اجرای نهایی، هر ۱۸ مجموعهٔ متمرکز API و PostgreSQL با ۱۸۶ آزمون موفق شد. در وب، ۶۳ آزمون در ۱۱ مجموعه، و در قراردادهای مشترک، ۲۸۶ آزمون در ۶۲ مجموعه موفق شدند. این سه اجرا مجموعاً ۵۳۵ آزمون دارند. آزمون‌های تکراری هنگام رفع خطا دوباره در این عدد منظور نشده‌اند. ساخت Nest و ساخت تولیدی Next.js با webpack، بررسی TypeScript پروژه‌های API و وب، و lint فایل‌های تغییرکرده موفق بود. اعتبارسنجی Prisma موفق شد و گزارش وضعیت پایگاه آزمایشی، هر ۲۷۶ migration مخزن را اعمال‌شده نشان داد. این نتایج مربوط به محیط محلی‌اند.

در یک اجرای موازی، آماده‌سازی پایگاه بلیت از زمان مجاز گذشت و ساخت Nest به سقف حافظهٔ Node رسید. پس از اجرای مجدد، هفت آزمون واقعی بلیت و ساخت Nest موفق شدند. در آزمون بازخوانی دریافت هم فهرست فیلدهای مورد انتظار با دلیل تصمیم، بررسی‌کننده و زمان تأیید به‌روز شد. PostgreSQL driver در اجرای آزمون‌ها هشدار منسوخ‌شدن اجرای چند query هم‌زمان روی یک client را ثبت کرد.

## UI Evidence

این تصویر از مؤلفه‌های واقعی نمایش فروش و پیوند مدارک نورا با پاسخ احرازهویت‌شدهٔ GET /finance/inbox/page روی پایگاه آزمایشی و CSS ساخته‌شدهٔ سایت تهیه شد. قرارداد DEMO-0206 دادهٔ ساختگی است. تصویر، جزئیات ردیف فروش قبل از تأیید را نشان می‌دهد. [تصویر جزئیات فروش](FIN-OPERATIONS-02-sale.png)

پس از ورود با کاربر آزمایشی، درخواست تأیید از مسیر عمومی API دوبار با کلید یکسان ارسال شد. یک تصمیم در فهرست تأییدشده باقی ماند و وضعیت پرداخت UNPAID بود. بررسی خودکار مجوز اجرای وب‌سرور تعاملی محلی را با پیام «blocked by policy» رد کرد. تصویر رندر مستقل مؤلفه و آزمون HTTP انجام شده‌اند. کار با دکمه‌ها در مرورگر سایت اصلی یا یک نشست کامل Next.js در این تحویل تأیید نشده است.

## Changed Files

| علت تغییر | فایل‌ها |
|---|---|
| ثبت محدودهٔ تغییر و تحویل شاخهٔ مالی. | `WORK_ASSIGNMENTS.md` |
| فهرست، فرمان‌های کارتابل، تحویل، گردش و خروجی مالی. | `apps/api/src/finance/document-delivery/finance-delivery.module.ts`<br>`apps/api/src/finance/finance-export.ts`<br>`apps/api/src/finance/finance-history.ts`<br>`apps/api/src/finance/finance-inbox-query.spec.ts`<br>`apps/api/src/finance/finance-inbox-query.ts`<br>`apps/api/src/finance/finance-inbox.controller.ts`<br>`apps/api/src/finance/finance-inbox.service.spec.ts`<br>`apps/api/src/finance/finance-inbox.service.ts`<br>`apps/api/src/finance/finance-procurement-reliability.spec.ts`<br>`apps/api/src/finance/partners/partner-finance.module.ts` |
| کنترل شرکت، دفتر، دوره و ماندهٔ انتقالی. | `apps/api/src/finance/fiscal-context/finance-fiscal-inbox.ts`<br>`apps/api/src/finance/fiscal-context/finance-fiscal-storage.ts`<br>`apps/api/src/finance/fiscal-context/finance-fiscal.interceptor.ts` |
| تصمیم مستقل خرید، منبع عملیاتی، آمادگی حسابداری، دسترسی و فاکتور. | `apps/api/src/finance/operations/finance-invoice-queue-read.ts`<br>`apps/api/src/finance/operations/finance-payroll.service.ts`<br>`apps/api/src/finance/operations/operational-basis.spec.ts`<br>`apps/api/src/finance/operations/operational-basis.ts`<br>`apps/api/src/finance/operations/purchase-review.ts`<br>`apps/api/src/finance/operations/validate-source-review.ts` |
| مدرک پرداخت، حساب ذی‌نفع، دفتر و کنترل اقساط تکراری. | `apps/api/src/finance/payments/bank-controls.controller.ts`<br>`apps/api/src/finance/payments/broker-transfer.ts`<br>`apps/api/src/finance/payments/obligation-read.ts`<br>`apps/api/src/finance/payments/payment-replay.spec.ts`<br>`apps/api/src/finance/payments/payment-replay.ts`<br>`apps/api/src/finance/payments/payment-source.ts`<br>`apps/api/src/finance/payments/transfer-proof.spec.ts`<br>`apps/api/src/finance/payments/transfer-proof.ts` |
| پیوند دقیق سند، قرارداد و وضعیت حسابداری عملیات. | `apps/api/src/finance/source-read/finance-source-references.service.ts`<br>`apps/api/src/finance/source-read/finance-source-references.spec.ts` |
| زمینهٔ دفتر خرید بلیت، تصمیم منبع و پرداخت قابل بازپخش. | `apps/api/src/finance/ticket-cost/finance-ticket-cost.service.ts`<br>`apps/api/src/finance/ticket-cost/record-purchase-group.ts`<br>`apps/api/src/finance/ticket-cost/ticket-book-scope.ts` |
| خواندن مشخصات پرسنل از رابط مالک. | `apps/api/src/hr/finance-sales-staff.public.ts` |
| اطلاعات نقش کاربر برای سابقهٔ تصمیم. | `apps/api/src/iam/iam.service.ts` |
| انتقال مالکیت و نتیجهٔ بررسی بین خرید و مالی. | `apps/api/src/procurement/bank-obligation.public.ts`<br>`apps/api/src/procurement/procurement-public.service.ts` |
| مرجع خرید خدمات، وضعیت تصمیم و شعبهٔ مجاز. | `apps/api/src/reservations/bank-obligation.public.ts`<br>`apps/api/src/reservations/reservations-public.service.ts` |
| خواندن و تصمیم نسخه‌دار فروش، تأیید دریافت و مالکیت قرارداد. | `apps/api/src/sales/contract-company-scope.public.ts`<br>`apps/api/src/sales/finance-bank-contract.public.ts`<br>`apps/api/src/sales/finance-sale-review.public.ts`<br>`apps/api/src/sales/sales-finance-inbox.spec.ts`<br>`apps/api/src/sales/sales-payment-receipts.spec.ts`<br>`apps/api/src/sales/sales-payment-receipts.ts`<br>`apps/api/src/sales/sales.module.ts`<br>`apps/api/src/sales/sales.repository.ts`<br>`apps/api/src/sales/sales.service.ts` |
| آزمون یکپارچگی با پایگاه PostgreSQL. | `apps/api/test/finance-sale-review.postgres.spec.ts` |
| رابط فارسی کارتابل، مدارک، نقش‌ها، کار با نسخه و آزمون نمایش. | `apps/web/src/modules/finance/components/finance-inbox-live-workspace.tsx`<br>`apps/web/src/modules/finance/components/finance-payroll-actions.tsx`<br>`apps/web/src/modules/finance/components/finance-request-receipts.spec.tsx`<br>`apps/web/src/modules/finance/components/finance-request-receipts.tsx`<br>`apps/web/src/modules/finance/components/finance-sale-review.spec.tsx`<br>`apps/web/src/modules/finance/components/finance-sale-review.tsx`<br>`apps/web/src/modules/finance/components/finance-source-references.tsx`<br>`apps/web/src/modules/finance/components/purchase-review-outcome.tsx`<br>`apps/web/src/modules/finance/fiscal-request-state.ts` |
| نمایش نتیجه و علت بررسی خرید خدمت در واحد مبدأ. | `apps/web/src/modules/reservations/components/reservation-inbox.tsx` |
| نمایش نتیجه و علت بررسی خرید بلیت در واحد مبدأ. | `apps/web/src/modules/ticket-purchases/workspace.tsx` |
| گزارش، شواهد و وضعیت تحویل. | `docs/PROJECT_STATUS.md`<br>`docs/tasks/FIN-OPERATIONS-02-sale.png`<br>`docs/tasks/FIN-OPERATIONS-02.md` |
| قرارداد مشترک API، مجوز، اطلاعات منبع و نتایج تصمیم. | `packages/contracts/src/finance/index.ts`<br>`packages/contracts/src/finance/source-references.ts`<br>`packages/contracts/src/iam/index.ts`<br>`packages/contracts/src/sales/index.ts`<br>`packages/contracts/src/travel/index.ts`<br>`packages/contracts/src/travel/ticket-purchase-inbox.ts` |
| روابط، محدودیت‌ها و فایل‌های تغییر ساختار پایگاه. | `packages/database/prisma/migrations/20261129153000_finance_operational_purchase_review/migration.sql`<br>`packages/database/prisma/migrations/20261129153500_finance_purchase_review_due_date/migration.sql`<br>`packages/database/prisma/schema.prisma` |
| کاتالوگ مجوزهای ناظر بر تصمیم‌ها. | `packages/database/src/permission-seed-data.ts` |
