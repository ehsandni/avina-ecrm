# دفتر اجرای آزمون‌های مرحله ششم

محیط Windows و داده ساختگی، پایه ead888c54 و نسخه کاری همین تحویل روی finance. اجرای پایه در checkout آن زمان، و بازآزمایی تغییرات در checkout شاخه finance بود. شمارش هر نوبت مستقل است. مجموعه منتخب ۲۹۶ فایلی سرویس در اجرای پایه با اجرای کامل ۷۱۳ فایلی دامنه یکسان ندارد. دو فایل دارای شکست در اجرای کامل، جداگانه روی کامیت پایه اجرا شدند. نتیجه ناموفق با اجرای موفق بعدی جمع نشده است. هنگام اجرای هم‌زمان چند وظیفه سنگین، محدودیت حافظه Node برخی اجراها را قطع کرد. ساخت و آزمون‌های اجرایی یک‌به‌یک تکرار شدند.

|مجموعه|فایل گزارش|قبول|شکست assertion|معلق شمارش‌شده توسط Vitest|نتیجه کل اجرا|
|---|---|---:|---:|---:|---|
|مجموعهٔ گستردهٔ منتخب سرویس در ead888c54 (۲۹۶ فایل)|api|2165|0|203|PASS|
|مبنای گسترده وب در ead888c54|web|6439|5|9|FAIL|
|قراردادهای مشترک|contracts|290|0|0|PASS|
|هشت مجموعه PostgreSQL دفتر، مالی، قرارداد و رسید مهمان|pg|149|0|0|PASS|
|کدینگ و شماره‌گذاری روی پایگاه پاک|foundation|14|0|0|PASS|
|عملیات تکمیلی و کارگزار روی پایگاه مستقل|completion|10|0|0|PASS|
|سه سطح مستقل و آرتیکل تاریخی پس از غیرفعال‌سازی (سه آزمون انتخابی)|dimensions-acceptance|3|0|68|PASS|
|مجموعه کامل دفتر شامل افتتاحیه، تفصیلی شناور و آرتیکل قطعی|ledger-acceptance|71|0|0|PASS|
|قواعد صدور، تفصیلی معتبر، نرخ و تعارض|rules-acceptance|8|0|0|PASS|
|گردش قرارداد و خروجی واقعی سرویس|exports|4|0|0|PASS|
|تکرار آزمون ۹۵ گروه و سند بزرگ پس از اصلاح انتخاب سال|large-retry|21|0|0|PASS|
|۱۷ آزمون گردش عملیات شامل خرید ۸۰ و چک ۵۰ میلیون|check-acceptance|17|0|0|PASS|
|اجرای نهایی رویداد و موتور ثبت، دو دفتر و چهار نوع عملیات|batch-acceptance|21|0|0|PASS|
|۱۹ آزمون نهایی شامل تأیید واقعی دریافت، فروش نقدی/خرید، چک، مهلت و استقلال مجوزها|cash-acceptance|19|0|0|PASS|
|خرید و تنخواه، PostgreSQL مستقل|purchases|61|0|0|PASS|
|حقوق، پرداخت و بلیت، PostgreSQL مستقل|payments|14|0|0|PASS|
|رزرو، بیمه، ثبت خرید و HR، PostgreSQL مستقل|owners|57|0|0|PASS|
|وب مالی و فروش با PDF فعال|finweb|358|1|0|FAIL|
|تکرار آزمون فروش و چیدمان آن|salesretry|28|0|0|PASS|
|قرارداد تقویم سامانه|calendar|4|0|0|PASS|
|حفاظت خروجی در تعویض زمینه و اندازه PDF|export-guards|4|0|0|PASS|
|تطبیق نسخه انگلیسی وب، پیام‌های API و ویرایشگر مستقل|finance-english|3|0|0|PASS|
|اجرای گسترده هم‌زمان با سایر بررسی‌ها؛ کمبود حافظه و تغییر کد در حین اجرا|final-web|6408|6|10|FAIL|
|بازاجرای دو فایل اسناد و نشست روی نسخه پایه بدون اصلاحات مالی|existing-boundaries|2|3|0|FAIL|
|اجرای کل API با یک worker (۷۱۳ فایل)|verified-api|5334|3|778|FAIL|
|اجرای نهایی وب با یک worker|verified-web|6446|0|10|FAIL (فرمان با کد ۱)|
|تکرار دو کنترل فهرست دستیار روی نسخه پایه|base-asset-checks|0|1|0|FAIL (فرمان با کد ۱)|

### فرمان و ترتیب بازآزمایی

۱. روی نسخه مندرج در بخش تحویل، وابستگی‌های قفل‌شده و Prisma Client را آماده کنید. برای آزمون‌های پایگاه، نشانی پایگاه مستقل مجاز را به متغیر همان مجموعه بدهید. خود مجموعه نیز نام و میزبان آزمایشی را کنترل می‌کند. رسیدهای آزمایشی باید در پایگاه مستقل guest و مجموعه تکمیلی در پایگاه اختصاصی خودشان باشند.

۲. فرمان اجرای گسترده هر بسته به صورت `pnpm --filter @nora/api exec vitest run --maxWorkers=1` و `pnpm --filter @nora/web exec vitest run --maxWorkers=1` است. اجرای JSON از `--reporter=json --outputFile=<test-report>` استفاده کرد. اجرای نهایی وب برای نوسان میزبان محدودیت hook را ۶۰ و آزمون فاقد زمان صریح را ۳۰ ثانیه گذاشت. قراردادهای مشترک با `pnpm --filter @nora/contracts exec vitest run` اجرا شدند.

۳. تست‌های پوشه `apps/api/test` مربوط به دفتر، گردش مالی، سال مالی، کارتابل، رویداد و رسید مهمان به‌طور مستقل با مسیر فایل و متغیر پایگاه همان مجموعه اجرا شدند. مجموعه پایه حسابداری با متغیر `ACCOUNTING_TEST_DATABASE_URL` به PostgreSQL آزمایشی اختصاصی متصل می‌شود. در تست‌های خرید و پرداخت محلی از یک PostgreSQL موقت با Schema فعلی و اجرای ترتیبی فایل‌ها استفاده شد. ردیف dimensions-acceptance فقط سه مورد انتخاب‌شده با فیلتر نام را اجرا می‌کند. ردیف ledger-acceptance کل همان فایل (۷۱ مورد) را بدون فیلتر اجرا می‌کند. آزمون‌های وب مالی با Chrome/PDF طبق [مرحله پنجم](FIN-UI-REPORTS-05.md) اجرا شدند.

۴. کنترل ساخت شامل `pnpm --filter @nora/api typecheck`، `pnpm --filter @nora/web typecheck`، `pnpm --filter @nora/api build` و `pnpm --filter @nora/web exec next build --webpack` است. Node برای ساخت بزرگ با سقف heap شش گیگابایت اجرا شد. مشاهده شواهد مرورگر شامل کلیک روی دکمه خود مؤلفه، انتظار برای دانلود، خواندن امضای PDF و خواندن سلول‌های Excel بود.

کد خروج فرمان‌های ترتیبی (۰ یعنی موفق): api-build = 0، api-ts = 0، web-ts = 0، web-build = 0، browser-reports = 0، browser-journal = 0، payments = 0، owners = 0.

### خطاها و نتیجه اصلاح

- در تست‌های ثبت روزانه، انتخاب اولین دوره باز به ترتیب ردیف وابسته بود. با ذخیره شناسه دقیق دوره در fixture، مجموعه مجدداً اجرا شد. پرداخت بدون علت بازگشت برای اصلاح در داده آزمون حقوق نیز اصلاح شد؛ هر دو حالت با علت و بدون علت بررسی می‌شوند.
- ذخیره دوباره صندوق تنخواه با شناسه‌ای که خود فرم برمی‌گرداند در مسیر واقعی رد می‌شد. آزمون خرید و تنخواه، ذخیره همان شناسه و منع شناسه متعلق به صندوق دیگر را بررسی می‌کند.
- اولین اجرای کمکی بیمه از زمان پاک‌سازی پایگاه موقت عبور کرد. در تکرار هم‌زمان تحت فشار حافظه، برخی workerها و مهلت‌های آماده‌سازی هم شکست خوردند. این اجراها تأیید سبز محسوب نمی‌شوند. نتیجه اجرای مستقل در جدول بالاست.
- در نسخه پایه، پوشش ترجمه و کاتالوگ آفلاین خطا داشت. پس از اصلاح فرم تاریخ، ۶۴۲ متن مالی هنوز ترجمه نداشت. ترجمه وب این متن‌ها و ۱۹۱ مدخل لازم در API تکمیل شد. نتیجه بازآزمایی در ردیف finance-english آمده است. در اجرای اولیه و نهایی اسکریپت‌های کنترل مستندات دستیار اختلاف atlas/فهرست گردش‌ها را گزارش کردند. بازسازی این فهرست‌های سراسری مستلزم بازبینی منبع ماژول‌ها توسط مالک دستیار است. جدول بعدی موارد باقی‌مانده اجرای نهایی را عیناً مشخص می‌کند.

**اجرای کل API با یک worker (۷۱۳ فایل)**

- documents.boundary.spec.ts — keeps persistence inside the owning module and avoids foreign repositories
- iam-session-reference.spec.ts — keeps the bound reference through normal refresh while checking the active family / ordinary access-token authentication only queries ACTIVE sessions

**اجرای نهایی وب با یک worker**

۶٬۴۴۶ assertion موفق و صفر assertion ناموفق گزارش شد. Vitest عدد ۱۰ را در numPendingTests گزارش کرد. دو assertion دیگر در فایل‌های atlas و workflow به علت شکست ابزار آماده‌سازی اجرا نشدند (مجموع گزارشگر ۶٬۴۵۸). خروج واقعی pnpm برابر ۱ است. لاگ اجرای پایه نیز برای هر دو فهرست اختلاف نشان داد. در تکرار محدود پایه، workflow دوباره اختلاف داشت و اجرای atlas از زمان مجاز عبور کرد.

### ثبت موارد اجرا‌نشده

در گزارش قدیمی مرحله چهارم فقط تعداد ۷۰ و ۲ در دسترس بود. فهرست زیر اجتماع موارد pending/skipped در اجرای پایه و آخرین اجرای گسترده‌ این تحویل است. برای هر نام، نتیجه اجرای مستقل بعدی در صورت وجود آمده است. دو آزمون آماده‌سازی ناموفق ممکن است assertion معلق داشته باشند و خارج از شمار numPendingTests گزارش شوند. نام‌ها بدون تکرار ثبت شده‌اند.

#### assistant-read.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/assistant-read/assistant-read.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, ERP_ASSISTANT_READ_PORT, IAM_ACCESS_TOKEN_SECRET, MASTER_DATA_IMPORT_TOKEN_KEY_BASE64, NORA_RUN_ASSISTANT_POSTGRES_TESTS

- isolated PostgreSQL → native report API → independent assistant executes real owner queries, native JWT authorization, currency math and no business writes — اجرای مستقل موفق احراز نشد [verified-api]

#### b2b.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/b2b/b2b.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: NORA_RUN_B2B_POSTGRES_TESTS

- B2B transactions on disposable PostgreSQL 18 allows adjacent nonoverlapping dates and independent commission kind — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 allows only one optimistic concurrent edit and rolls back the stale edit — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 also prevents a previous draft editor from reviewing a version submitted by somebody else — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 automatically persists a canonical dossier for brokers without an opt-in payload — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 automatically persists a canonical dossier for suppliers without an opt-in payload — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 blocks lifecycle activation without changing the persisted version or history — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 creates, edits and permanently deletes an address through its owner with scope and audit atomicity — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 edits draft rates precisely, prevents stale or foreign deletes, and rolls back deletion when audit fails — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 edits/deletes real reference quotes atomically, excludes removed rows and retains audit evidence — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 freezes submitted content, requires an independent reviewer, and preserves active terms through a rejected amendment — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 isolates supplier, broker and agency profiles on the same real organization FK — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 links a legacy partner exactly once under25 concurrent retries without an agency role — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 persists a bank without manual code and preserves its identity on blank-code edits — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 persists exact manual USD currency metadata with CAS and database constraints — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 persists independent per-unit toman metadata without reinterpreting legacy USD rates — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 persists payment reference and expanded type, preserves legacy edits and enforces the FK — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 persists scoped organization-user grants with optimistic concurrency and atomic audit — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 persists signatory limits, scopes edits/deletes and atomically audits optimistic updates — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 projects dated activity across owners, preserves deleted history and enforces scope with stable pages — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 projects real purchases/payments by role and flags superseded paid obligations — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 protects immutable SQL history, child terms, foreign keys and branch isolation — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 registers reference quotes without checker authority and immediately reads exact current/history values — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 rejects a stale profile version and records only the accepted update — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 rejects cross-organization contact/proofless activation and rolls back signatory writes when auditing fails — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 retains role FK evidence when editing an organization with a financial request — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 rolls back the complete draft and its idempotency receipt if audit insertion fails — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 rolls back the rate when its audit fails — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 round-trips brokers contacts/address and preserves canonical edits on rename — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 round-trips suppliers contacts/address and preserves canonical edits on rename — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 saves a broker with identical office/mobile and Caps Lock email, then splits and clears roles — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 serializes approvals of overlapping agreements and approves only one — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 serializes concurrent overlapping rates and commits only one rate and audit — اجرای مستقل موفق احراز نشد [verified-api]
- B2B transactions on disposable PostgreSQL 18 stores exact multi-currency decimals and serializes duplicate commands without duplicate audits — اجرای مستقل موفق احراز نشد [verified-api]

#### call-center-access.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/customer-affairs/call-center-access.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_CALL_CENTER_POSTGRES_TESTS

- Call Center explicit scope and legacy compatibility (PostgreSQL) assigns an unowned contact only to an active member of the same team — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) checks server branch scope even for a manager — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) does not infer authority from a display title and retains old native access — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) does not let removing all granular ticks regain legacy read — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) enforces real ownership writes through the authenticated HTTP/validation boundary — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) installs the additive owner FK, owner CAS and scoped/FK indexes — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) keeps inactive colleagues within unit-owned history without permitting them as assignment recipients — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) limits callback managers to their own organizational units and rejects cross-unit save requests — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) manager sees own current HR team but not another team in the same branch — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) persists and replays own requests/follow-ups, checks revisions and rejects forged recipients — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) reads own contacts, not same-branch peers — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) rechecks current unit membership instead of trusting a previously loaded assignee list — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) rechecks native outbound authority independently from the role name — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) refuses own workflow operations on a peer contact and recipients outside the unit — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) resolves changed or absent units on the server, not from actor-supplied fields — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) scopes real SQL KPI/report counts independently from forged team/agent filters — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) search/history/note endpoints cannot bypass ownership — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) serializes owner changes, records history and prevents expert/foreign-team reassignment — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center explicit scope and legacy compatibility (PostgreSQL) uses a real persisted offer for this call only, never foreign contact history or expert routing authority — اجرای مستقل موفق احراز نشد [verified-api]

#### call-center-answered-access.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/customer-affairs/call-center-answered-access.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_CALL_CENTER_POSTGRES_TESTS

- trusted answered responsibility (disposable PostgreSQL) applies contact policy to search, KPIs, dossier, history, direct call and recording reads — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) backfills older retained answer receipts only when the authoritative HR mapping is unchanged, and reports missing payloads — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) backfills retained answers idempotently without changing business payloads, manual ownership, offers or commands — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) derives request authority from live HR grade and unit, including stale-session revocation — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) does not infer an outbound originator from a shared extension or synthetic offer — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) does not silently grant from historical labels or unknown snapshots; localhost legacy policy stays available — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) does not trust role labels, legacy global usernames, manual completion or synthetic evidence — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) filters units by exact-call responsibility rather than the ingestion service account — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) gives configured executive/demo all active branches only inside Call Center, never mutates original actor — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) grants no account for an unlinked extension and keeps earliest durable answer through concurrent/out-of-order receipts — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) grants only the actual answering account; creator, ring, offer, manual owner and claim grant nothing — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) isolates calls sharing a phone while managers retain current-team visibility — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) keeps SQL KPIs and all KPI modal rows within the same answered-contact scope — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) preserves exact manual-create retry receipts without granting dossier access or accepting another creator — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) resolves all linked employees on a shared extension and supports two own extensions — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) retains every answering employee after transfer, late/end events and duplicate receipts — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) routes retained missed calls, grants only the assigned employee and clears resolved callbacks without fabricating answers — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) serves actual encrypted recording bytes only to the pinned active executive, never answering accounts, managers or demo — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) shows employee inbound/outbound contacts to an HR manager with own-only read permissions — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) shows unanswered outbound calls to the validated originating account in ORM and SQL lists — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) uses live HR unit/grade despite stale IAM profiles and rejects foreign branches — اجرای مستقل موفق احراز نشد [verified-api]
- trusted answered responsibility (disposable PostgreSQL) uses receipt-time identity even if an extension changes before Worker processing — اجرای مستقل موفق احراز نشد [verified-api]

#### call-center-read.spec.ts

[فایل مجموعه](../../apps/api/src/customer-affairs/call-center-read.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_CALL_CENTER_POSTGRES_TESTS

- Call Center package two PostgreSQL counts branch KPI calls with Tehran boundaries, null outcomes and unresolved missed callers — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package two PostgreSQL counts repeated contacts once using the latest matching source in the report window — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package two PostgreSQL counts unique callback numbers and resolves only after a later real conversation — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package two PostgreSQL denies cross-branch/revoked reads, foreign history and invalid ranges — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package two PostgreSQL offers shared-phone identities only with native permission and records explicit replay-safe links — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package two PostgreSQL ranks only matching outbound calls across all contacts and decrypts bounded summaries — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package two PostgreSQL reconciles legacy optional identity flags without changing call facts and refreshes report/filter results — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package two PostgreSQL refuses a shifted page after a new call instead of silently skipping — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package two PostgreSQL reproduces call/contact/source totals without join multiplication — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package two PostgreSQL returns only 20 summaries and decrypts at most one call per summary — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package two PostgreSQL searches beyond first page and equivalent exact phones without scanning decrypted history — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package two PostgreSQL separates current responsibility from historical completion and uses the correct denominator — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package two PostgreSQL uses stable bounded keyset history across thousands of calls and notes — اجرای مستقل موفق احراز نشد [verified-api]

#### call-center-request-review.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/customer-affairs/call-center-request-review.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_CALL_CENTER_POSTGRES_TESTS

- Call Center request follow-up review PostgreSQL does not acknowledge an unseen follow-up inserted while the request is being read — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL does not let the current team manager or expert clear another manager review — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL does not silently acknowledge pending review for older clients without a review token — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL enforces creator-only request history with the production answered-call policy as well — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL exposes a related saved subject and minimal contact header without opening unrelated history — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL isolates receipts, queue rows and decisions by branch — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL keeps one pending receipt when the same completed call is saved concurrently — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL keeps the database outcome constraint after accepting wrong-number results — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL only records a real, linked post-request call saved by its assigned expert — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL records a decision once, preserves ownership and only a different call reopens review — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL records a review through the actual claimed popup SAVE only after a result is saved — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL records a review through the actual completion-token call SAVE and keeps retries idempotent — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL rejects stale approval when another saved call arrived without changing request version — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL requires an active creating manager and keeps unprivileged creator access unchanged — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL returns an exact-request response after a narrow creator edits without acknowledging review — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL routes an assigned expert saved ANSWERED call to its creating manager without reassignment — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL routes an assigned expert saved BUSY call to its creating manager without reassignment — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL routes an assigned expert saved FAILED call to its creating manager without reassignment — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL routes an assigned expert saved NO_ANSWER call to its creating manager without reassignment — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center request follow-up review PostgreSQL routes an assigned expert saved WRONG_NUMBER call to its creating manager without reassignment — اجرای مستقل موفق احراز نشد [verified-api]

#### call-center-workflow.spec.ts

[فایل مجموعه](../../apps/api/src/customer-affairs/call-center-workflow.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: CALL_CENTER_CLOSURE_MANAGER_IDS, DATABASE_URL, NORA_RUN_CALL_CENTER_POSTGRES_TESTS

- Call Center package one PostgreSQL blocks forged management edits but allows agent reason/result updates without changing protected fields — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL counts requests once, chooses the earliest open action and excludes waiting/closed requests from missing-action work — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL creates exactly one request under concurrent retries without plaintext private content — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL creates in waiting-agent state and rejects new waiting-customer or closed requests — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL deduplicates due reminders and invalidates the old schedule on rescheduling — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL enforces resource branch, workflow permission and optimistic request versions — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL filters closed requests before paging without changing the default dossier history — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL isolates anonymous callers while preserving an identical replay — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL links a saved call to its own contact request with replay safety — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL lists all authorized branches including closed requests independently of selected branch — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL loads a selected request and closes it with encrypted result and one configured manager notification — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL orders queue by creation time with stable ties even after an old request changes — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL publishes active authorized same-branch identities only — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL rejects a forged request owner even when the other account is active in the same branch — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL requires a nonblank reason on creation and every request state edit without mutating stored data — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL requires a result, prevents closing with open work and preserves final actions — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL requires destination permission and keeps referrals replay-safe without duplicate cases — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL serializes a reused task ID across two different requests — اجرای مستقل موفق احراز نشد [verified-api]
- Call Center package one PostgreSQL stores a single Tasks-owned follow-up under retries and rejects stale edits — اجرای مستقل موفق احراز نشد [verified-api]

#### call-center.spec.ts

[فایل مجموعه](../../apps/api/src/customer-affairs/call-center.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_CALL_CENTER_POSTGRES_TESTS

- durable Call Center PostgreSQL workflow commits exactly one call and audit under ten concurrent retries — اجرای مستقل موفق احراز نشد [verified-api]
- durable Call Center PostgreSQL workflow denies foreign branches, contact IDs and missing read/write/route authority — اجرای مستقل موفق احراز نشد [verified-api]
- durable Call Center PostgreSQL workflow groups normalized follow-ups within one branch and preserves call chronology — اجرای مستقل موفق احراز نشد [verified-api]
- durable Call Center PostgreSQL workflow keeps notes replay-safe, encrypted and durable across service recreation — اجرای مستقل موفق احراز نشد [verified-api]
- durable Call Center PostgreSQL workflow paginates bounded contact summaries without duplicating rows — اجرای مستقل موفق احراز نشد [verified-api]

#### workbench-hr-request.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/customer-affairs/workbench-hr-request.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_WORKBENCH_REQUEST_POSTGRES_TESTS

- transactional Workbench HR leave approval does not create leave for rejected or revision decisions — اجرای مستقل موفق احراز نشد [verified-api]
- transactional Workbench HR leave approval repairs valid legacy settings drafts with an audit while preserving inactive and invalid records — اجرای مستقل موفق احراز نشد [verified-api]
- transactional Workbench HR leave approval rolls back approval when the policy quota is insufficient; approved replay consumes once and replaces absence — اجرای مستقل موفق احراز نشد [verified-api]
- transactional Workbench HR leave approval routes once after recipient consent without consuming leave before HR review — اجرای مستقل موفق احراز نشد [verified-api]

#### workbench-request.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/customer-affairs/workbench-request.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_WORKBENCH_REQUEST_POSTGRES_TESTS

- isolated PostgreSQL + HTTP Workbench sender/recipient workflow delivers exactly once to the selected real unit member; persists file-free request, scoped inbox and Workbench notifications — اجرای مستقل موفق احراز نشد [verified-api]

#### customer-dossier.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/customers/customer-dossier.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_REPORTING_POSTGRES_TESTS

- customer dossier PostgreSQL isolation keeps other customers, branches, owners, archived contracts and fellow passenger payments out of real results — اجرای مستقل موفق احراز نشد [verified-api]

#### documents-scan-lease.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/documents/documents-scan-lease.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_DOCUMENT_SCAN_POSTGRES_TEST

- reclaims a crashed scanner without letting its stale result release the document — اجرای مستقل موفق احراز نشد [verified-api]

#### finance-payroll.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/finance/operations/finance-payroll.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_FINANCE_POSTGRES_TESTS

- Salary workflow isolated real PostgreSQL atomically submits a private worksheet once, follows Finance decisions and blocks self-approval/payment/reopening — موفق (payments) [api, verified-api]
- Salary workflow isolated real PostgreSQL creates and replays a manual operational case through the currency owner — موفق (payments) [api, verified-api]
- Salary workflow isolated real PostgreSQL executes the real HR approval command and safely retries the same salary-table submission — موفق (payments) [api, verified-api]
- Salary workflow isolated real PostgreSQL replaces a returned unpaid salary source with a new approved input without rewriting history — موفق (payments) [api, verified-api]
- Salary workflow isolated real PostgreSQL replays submission, prevents duplicate employee-period cases, and seals approved HR input — موفق (payments) [api, verified-api]
- Salary workflow isolated real PostgreSQL requires review then approval, rejects wrong branch and missing payment permission — موفق (payments) [api, verified-api]
- Salary workflow isolated real PostgreSQL serializes competing payments, supports exact partial settlement and safe replay — موفق (payments) [api, verified-api]

#### finance-ticket-payment.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/finance/ticket-cost/finance-ticket-payment.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_FINANCE_POSTGRES_TESTS

- Finance ticket payment isolated PostgreSQL atomically prices recurring capacity under real row locks, replays concurrently, and feeds exact contract cost — موفق (payments) [api, verified-api]
- Finance ticket payment isolated PostgreSQL persists a foreign supplier payment without an account and retains replay identity — موفق (payments) [api, verified-api]
- Finance ticket payment isolated PostgreSQL persists foreign debt units and actual IRR cash under real account, event and replay constraints — موفق (payments) [api, verified-api]
- Finance ticket payment isolated PostgreSQL projects only the latest cost and its payment history for each requested purchase — موفق (payments) [api, verified-api]
- Finance ticket payment isolated PostgreSQL reads only the latest revision of each selected procurement invoice — موفق (payments) [api, verified-api]
- Finance ticket payment isolated PostgreSQL rejects a stale concurrent installment and replays a completed settlement — موفق (payments) [api, verified-api]
- Finance ticket payment isolated PostgreSQL serializes concurrent retries into one persistent payment revision — موفق (payments) [api, verified-api]

#### hr-attendance-activation.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/hr/hr-attendance-activation.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_HR_PENALTY_POSTGRES_TESTS

- persists exclusion through sync, reactivation, replay and transaction rollback without changing raw punches — موفق (owners) [api, verified-api]

#### hr-penalties.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/hr/hr-penalties.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_HR_PENALTY_POSTGRES_TESTS

- persisted attendance penalty settings uses persisted rates and live approved exemptions without changing device punches — موفق (owners) [api, verified-api]

#### hr-weekly-shifts.pg.spec.ts

[فایل مجموعه](../../apps/api/src/hr/hr-weekly-shifts.pg.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, HR_WEEKLY_SHIFTS_DATABASE_TEST

- Weekly shifts PostgreSQL assigns every selected employee atomically, replays once and rejects foreign staff — موفق (owners) [api, verified-api]
- Weekly shifts PostgreSQL does not generate device workdays before the configured cutoff — موفق (owners) [api, verified-api]
- Weekly shifts PostgreSQL processes paired device punches, scheduled absence, rest days and overnight shifts — موفق (owners) [api, verified-api]
- Weekly shifts PostgreSQL recalculates saved attendance after assignment/edit and credits approved hourly leave — موفق (owners) [api, verified-api]
- Weekly shifts PostgreSQL rejects invalid ranges and protects any overlapping closed period — موفق (owners) [api, verified-api]
- Weekly shifts PostgreSQL saves and edits multiple weekdays, applies each day and rejects any overlapping selection — موفق (owners) [api, verified-api]
- Weekly shifts PostgreSQL shows an open current shift as present and approved whole-day leave as leave — موفق (owners) [api, verified-api]
- Weekly shifts PostgreSQL shows no-work days without an assignment and waits until a scheduled shift ends — موفق (owners) [api, verified-api]
- Weekly shifts PostgreSQL supports versioned editing and deletion and exposes only own shifts in Workbench — موفق (owners) [api, verified-api]
- Weekly shifts PostgreSQL updates employee active status with versioning, validation and branch authorization — موفق (owners) [api, verified-api]
- Weekly shifts PostgreSQL uses 14:00 on Thursday in multi-day office shifts and preserves device provenance — موفق (owners) [api, verified-api]

#### hr.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/hr/hr.postgres.spec.ts) · نیازمند کانتینر اختصاصی آزمون؛ گردش مربوط از این مجموعه تأیید سرتاسری ندارد. متغیرهای مرتبط: HR_PRIVATE_ENCRYPTION_KEY_BASE64, NORA_HR_TEST_CONTAINER, NORA_HR_TEST_ENV_FILE, NORA_HR_TEST_PORT, NORA_HR_TEST_SLOW_HOST, NORA_RUN_HR_POSTGRES_TESTS

- HR real authenticated PostgreSQL commands allows a current direct manager to approve only their team — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands allows scoped organization reparenting and rejects cycles — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands allows self leave requests only for the linked employee and rejects unauthorized approval — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands applies due approved job changes automatically on authorized reads without replay — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands approves every nominated stage before final effects and prevents bypass — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands atomically creates the Radan personnel identity and contacts with replay, permission and rollback guards — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands atomically edits the complete personnel form with private snapshot, rollback and permission guards — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands creates a stable employee and assignment once under concurrent idempotent requests — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands creates employees from onboarding once and does not apply future promotions early — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands derives correction current hours from actual punches and rejects mismatched requested dates — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands edits a leave policy with a legacy missing organization branch reference — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands edits employee assignment across authorized branches and preserves protected identity and historic records — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands enforces branch/self visibility in bootstrap and HTTP mutations — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands enforces monthly leave deadlines, substitute consent and hourly attendance in one persisted workflow — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands filters titles, business dates and expiry before pagination without sensitive-search leaks — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands grants exact monthly minutes, retries once and conserves carry/burn/buyback — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands grants, consumes and reverses immutable leave entries exactly once — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands imports payslip Excel through authenticated multipart without touching Finance — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands keeps explicit HR companies consistent across organizational ancestry, moves and deletion — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands links applicants to authorized openings and persists changes without trusting copied job text — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands links employee companies separately from IAM scope and validates direct correction destinations — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands links the employee group selector using actual memberships and branch validation — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands loads new master currencies in HR and persists Decimal amounts while rejecting inactive currencies — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands loses exactly one stale concurrent edit and rejects unknown job titles — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands materializes and synchronizes shared branch definitions with real source FKs and rejects partial-scope writes — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands paginates employee options without leaking inactive, deleted or other-branch records — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands persists Radan identity encrypted and never returns ciphertext or private audit values — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands persists an existing Documents reference in HR and rejects cross-branch attachment on create and edit — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands persists and isolates referrals, replies, idempotency, deadlines and source references — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands persists employee extensions through create, replay, partial edit and clear with scope and CAS guards — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands persists expense mission links and rejects scope, stale-version and approval bypasses — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands persists organization employee nodes and positions with CAS, hierarchy guards and safe node deletion — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands persists soft deletion and notification reads without leaking another branch — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands posts mission costs atomically once and preserves authorized manual attendance corrections — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands preserves appended working-hour and transfer fields when legacy clients edit older payload lengths — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands preserves contract parent IDs, decimal currency amounts and masks sensitive results — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands processes overnight attendance in UTC and blocks closed-period clock edits — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands reads complete scoped attendance report data including overlapping requests and undated references — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands records signed contract copies through Documents, activates in range and ends with audited reason — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands rejects absent authentication through the real cookie guard — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands rejects cross-company chart parents and duplicate employee nodes under concurrent requests — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands rejects fake financial outcomes and unsupported storage payloads — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands resolves shared unit parent references to the matching native branch — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands round trips IAM selection through HR and exposes only a scoped minimal directory — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands round trips multiple normalized extensions and retains them on unrelated edits — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands runs inline transfers atomically across branches and reports exact scoped balances through HTTP — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands saves a calendar atomically and assigns an immutable schedule snapshot — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands saves device credentials atomically inside the device form without exposing them — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands serves complete scoped dashboard aggregates through authenticated HTTP without leaking another branch — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands shares only job-title metadata across branches and atomically corrects employee assignments with canonical references — اجرای مستقل موفق احراز نشد [api, verified-api]
- HR real authenticated PostgreSQL commands transfers company memberships without moving attendance and keeps company filters editable — اجرای مستقل موفق احراز نشد [api, verified-api]

#### manual-access.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/iam/manual-access.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: IAM_V3_TEST_DATABASE_URL

- manual access on an isolated PostgreSQL database completes checked page prerequisites for arbitrary users, preserving revocation and other accounts — اجرای مستقل موفق احراز نشد [verified-api]
- manual access on an isolated PostgreSQL database maps existing grants, keeps shared memberships and leaves all genuinely new permissions off — اجرای مستقل موفق احراز نشد [verified-api]
- manual access on an isolated PostgreSQL database opts only the edited user into sticky Call Center scope and preserves revisions/delegation/audit — اجرای مستقل موفق احراز نشد [verified-api]
- manual access on an isolated PostgreSQL database protects the last effective access administrator even though the old administrator membership remains — اجرای مستقل موفق احراز نشد [verified-api]
- manual access on an isolated PostgreSQL database rejects stale previews without changing any user — اجرای مستقل موفق احراز نشد [verified-api]
- manual access on an isolated PostgreSQL database revokes native API authority on the next authentication projection and restores it only when checked — اجرای مستقل موفق احراز نشد [verified-api]

#### ghestiroo.contract.spec.ts

[فایل مجموعه](../../apps/api/src/integrations/ghestiroo.contract.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: GHESTIROO_SYNTHETIC_CONTRACT

- Real Python/Node connector contract authenticates, reads exact prices and creates a one-use grant across both codebases — اجرای مستقل موفق احراز نشد [verified-api]

#### hr-routing.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/integrations/issabel/hr-routing.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_CALL_CENTER_POSTGRES_TESTS

- HR-driven routing lifecycle (isolated PostgreSQL) routes all shared accounts and aliases, follows edits/unlink/delete, and preserves old answer evidence — اجرای مستقل موفق احراز نشد [verified-api]

#### issabel.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/integrations/issabel/issabel.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_CALL_CENTER_POSTGRES_TESTS

- Issabel actual PostgreSQL delivery accepts only the configured relay connection and uses the same durable processing path — اجرای مستقل موفق احراز نشد [verified-api]
- Issabel actual PostgreSQL delivery completes one durable call with retry/CAS, scoped access and no offers; preserves operator data after late facts — اجرای مستقل موفق احراز نشد [verified-api]
- Issabel actual PostgreSQL delivery enforces branch/permissions, stable commands, live authorization, extension ownership, rate budget and no duplicate dispatch — اجرای مستقل موفق احراز نشد [verified-api]
- Issabel actual PostgreSQL delivery isolates concurrent abandoned and answered roots with duplicate delivery and no offers — اجرای مستقل موفق احراز نشد [verified-api]
- Issabel actual PostgreSQL delivery offers outbound calls only to the mapped user and prefills contact identity without old notes — اجرای مستقل موفق احراز نشد [verified-api]
- Issabel actual PostgreSQL delivery persists first outbound contact immediately, assigns its mapped originator once and isolates shared extensions — اجرای مستقل موفق احراز نشد [verified-api]
- Issabel actual PostgreSQL delivery persists native sales queue calls across retries/restart and out-of-order projection with zero offers even with mappings — اجرای مستقل موفق احراز نشد [verified-api]
- Issabel actual PostgreSQL delivery preserves local caller and safely recovers legacy blank caller once — اجرای مستقل موفق احراز نشد [verified-api]
- Issabel actual PostgreSQL delivery real-provider path stays closed to synthetic/public receive, deduplicates facts, persists and projects real inbound calls without terminating other legs — اجرای مستقل موفق احراز نشد [verified-api]
- Issabel actual PostgreSQL delivery retains continuity gaps across restart without exposing another branch or private facts — اجرای مستقل موفق احراز نشد [verified-api]
- Issabel actual PostgreSQL delivery stores actual encrypted audio with replay/collision, completeness/checksum and retention enforcement, then publishes one recording reference — اجرای مستقل موفق احراز نشد [verified-api]
- Issabel actual PostgreSQL delivery stores private answer history atomically and selects the latest eligible agent without routing or offers — اجرای مستقل موفق احراز نشد [verified-api]

#### recovery.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/integrations/issabel/recovery.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_CALL_CENTER_POSTGRES_TESTS

- CDR recovery PostgreSQL boundary coalesces live and recovered receipts into the same root call — اجرای مستقل موفق احراز نشد [verified-api]
- CDR recovery PostgreSQL boundary durably initializes once and compares checkpoints under concurrent writers — اجرای مستقل موفق احراز نشد [verified-api]
- CDR recovery PostgreSQL boundary projects old unanswered history once without an offer, even with mapped notifications — اجرای مستقل موفق احراز نشد [verified-api]

#### jahan-bastan.contract.spec.ts

[فایل مجموعه](../../apps/api/src/integrations/jahan-bastan.contract.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: NORA_JAHAN_SYNTHETIC_CONTRACT

- Real Jahan Bastan / Nora HTTP contract imports and encrypts a real bundle, tests identity, uses native commands, rotates and revokes — اجرای مستقل موفق احراز نشد [verified-api]

#### telephony.spec.ts

[فایل مجموعه](../../apps/api/src/integrations/telephony.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_CALL_CENTER_POSTGRES_TESTS

- telephony real durable pipeline disables synthetic harness in production even when explicitly switched on — اجرای مستقل موفق احراز نشد [verified-api]
- telephony real durable pipeline enforces server tab lease, claim version, deferred recovery and business completion after end — اجرای مستقل موفق احراز نشد [verified-api]
- telephony real durable pipeline persists before dispatch; duplicates and concurrent processing create one call — اجرای مستقل موفق احراز نشد [verified-api]
- telephony real durable pipeline preserves terminal state through out-of-order rings and late recording; one business call for multiple legs — اجرای مستقل موفق احراز نشد [verified-api]
- telephony real durable pipeline retains recoverable failures and permits audited replay of dead letters — اجرای مستقل موفق احراز نشد [verified-api]
- telephony real durable pipeline serializes two agents and preserves access history on an explicit transfer — اجرای مستقل موفق احراز نشد [verified-api]
- telephony real durable pipeline snapshots mapping at receipt; later changes do not reassign pending history — اجرای مستقل موفق احراز نشد [verified-api]
- telephony real durable pipeline unknown extension is retained for authorized review without broadcast — اجرای مستقل موفق احراز نشد [verified-api]

#### marketing-records.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/marketing/marketing-records.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_MARKETING_POSTGRES_TESTS

- Marketing records PostgreSQL transaction proof allows exactly one concurrent CAS update and one matching command/audit — اجرای مستقل موفق احراز نشد [verified-api]
- Marketing records PostgreSQL transaction proof filters campaigns before paging and orders exact numeric budgets — اجرای مستقل موفق احراز نشد [verified-api]
- Marketing records PostgreSQL transaction proof pages entry sources and campaign audiences with scoped counts and literal name search — اجرای مستقل موفق احراز نشد [verified-api]
- Marketing records PostgreSQL transaction proof pages filtered promotions without exposing another branch or deleted rows — اجرای مستقل موفق احراز نشد [verified-api]
- Marketing records PostgreSQL transaction proof pages segments with literal normalized search and exact scoped totals — اجرای مستقل موفق احراز نشد [verified-api]
- Marketing records PostgreSQL transaction proof persists COUPON form payload and canonical audience across a new service/list read — اجرای مستقل موفق احراز نشد [verified-api]
- Marketing records PostgreSQL transaction proof persists OFFER form payload and canonical audience across a new service/list read — اجرای مستقل موفق احراز نشد [verified-api]
- Marketing records PostgreSQL transaction proof persists entry sources and named leads, deletes campaign audiences and campaigns with scoped replay/CAS — اجرای مستقل موفق احراز نشد [verified-api]
- Marketing records PostgreSQL transaction proof proves same-key replay and rejects altered payload in the real database — اجرای مستقل موفق احراز نشد [verified-api]
- Marketing records PostgreSQL transaction proof rejects invalid references, duplicate code, invalid rules and denied writes without inserting a record — اجرای مستقل موفق احراز نشد [verified-api]
- Marketing records PostgreSQL transaction proof rolls back entity, command and audit when the final audit insert fails — اجرای مستقل موفق احراز نشد [verified-api]
- Marketing records PostgreSQL transaction proof updates/deletes offers with CAS and omits deleted rows from reload — اجرای مستقل موفق احراز نشد [verified-api]

#### hotel-import-profile.integration.spec.ts

[فایل مجموعه](../../apps/api/src/master-data/hotel-import-profile.integration.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: HOTEL_PROFILE_DATABASE_URL

- hotel workbook to editable profile on isolated PostgreSQL persists 14-column sample rows, fills a missing field, reopens it, and skips duplicates — اجرای مستقل موفق احراز نشد [verified-api]
- hotel workbook to editable profile on isolated PostgreSQL persists extended sample rows, fills a missing field, reopens it, and skips duplicates — اجرای مستقل موفق احراز نشد [verified-api]
- hotel workbook to editable profile on isolated PostgreSQL persists legacy sample rows, fills a missing field, reopens it, and skips duplicates — اجرای مستقل موفق احراز نشد [verified-api]
- hotel workbook to editable profile on isolated PostgreSQL persists long-facilities sample rows, fills a missing field, reopens it, and skips duplicates — اجرای مستقل موفق احراز نشد [verified-api]

#### messaging-file.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/messaging/messaging-file.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_MESSAGING_FILE_POSTGRES_TESTS

- real PostgreSQL and multipart chat attachment delivery allows only current group managers to remove or promote members and retains message history — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery notifies the mentioned group member once, without notifying an outsider — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery persists group edits, restricts editors, transfers ownership and revokes access after leaving — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery persists replies and per-user reactions for direct recipients — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery persists replies and per-user reactions for group recipients — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery removes a direct chat only for one user and restores it on a new incoming message — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery searches older history with isolated cursor pages and does not mark search as read — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery serves the Workbench photo to conversation members only — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery uploads, sends and delivers direct / test.jfif unchanged — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery uploads, sends and delivers direct / test.pdf unchanged — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery uploads, sends and delivers direct / test.png unchanged — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery uploads, sends and delivers direct / test.xls unchanged — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery uploads, sends and delivers direct / test.xlsx unchanged — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery uploads, sends and delivers group / test.jfif unchanged — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery uploads, sends and delivers group / test.pdf unchanged — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery uploads, sends and delivers group / test.png unchanged — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery uploads, sends and delivers group / test.xls unchanged — اجرای مستقل موفق احراز نشد [verified-api]
- real PostgreSQL and multipart chat attachment delivery uploads, sends and delivers group / test.xlsx unchanged — اجرای مستقل موفق احراز نشد [verified-api]

#### procurement.exports.spec.ts

[فایل مجموعه](../../apps/api/src/procurement/procurement.exports.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, PROCUREMENT_API_DATABASE_TEST

- Durable Procurement export queue rechecks current authority before a queued upload and rejects key reuse with changed input — موفق (purchases) [api, verified-api]
- Durable Procurement export queue rejects ALL issuer PDF and an expired queued session without generating a file — موفق (purchases) [api, verified-api]
- Durable Procurement export queue serializes duplicate jobs and recovers an already-archived file without a second upload — موفق (purchases) [api, verified-api]

#### procurement.registrations.pg.spec.ts

[فایل مجموعه](../../apps/api/src/procurement/procurement.registrations.pg.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, PROCUREMENT_REGISTRATIONS_DATABASE_TEST

- Petty registrations PostgreSQL proof debits exact decimals once across simultaneous retries and rejects changed payloads — موفق (owners) [api, verified-api]
- Petty registrations PostgreSQL proof denies foreign branches, noncustodians and nonpositive amounts without a movement — موفق (owners) [api, verified-api]
- Petty registrations PostgreSQL proof hides reversed mission registrations while preserving the ledger entry — موفق (owners) [api, verified-api]
- Petty registrations PostgreSQL proof lists persisted registrations by title/date/branch without adjustment rows — موفق (owners) [api, verified-api]
- Petty registrations PostgreSQL proof never overdraws competing registrations — موفق (owners) [api, verified-api]
- Petty registrations PostgreSQL proof persists the receipt document/version with the debit in the same immutable record — موفق (owners) [api, verified-api]
- Petty registrations PostgreSQL proof rolls balance back if the receipt foreign key disappears and rejects cross-branch receipts — موفق (owners) [api, verified-api]
- Petty registrations PostgreSQL proof stores inclusive commission and metadata without a second debit, and rejects changed retries — موفق (owners) [api, verified-api]

#### procurement.service.spec.ts

[فایل مجموعه](../../apps/api/src/procurement/procurement.service.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, PROCUREMENT_API_DATABASE_TEST

- Procurement service with PostgreSQL Finance retries create one source/outbox, and returns create a correction without changing Finance-owned payment data — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL allows exactly one concurrent update and retains the winning version — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL allows only one concurrent request to claim the same item ID under different create keys — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL also rejects and deletes a pending order commitment atomically without bypassing its independent reviewer — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL appends idempotent receipt corrections, preserves original evidence and protects invoiced acceptance — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL blocks closing accepted GOODS until every unit has an invoice handed to Finance — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL blocks closing accepted SERVICE until every unit has an invoice handed to Finance — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL blocks cumulative over-ordering, over-receipt and records identical receipt retry only once — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL blocks selecting an expired quotation — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL cannot reuse an old order approval after reducing and reapproving the request quantity — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL concurrent identical create retries persist one request and one audit, but changed input gets 409 — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL creates a form order atomically, with warranty, scoped listing and final approval still required — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL creates and publishes atomically and leaves no draft when validation fails — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL debits the independent petty ledger atomically on publication, prevents overspend and records no draft expense — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL enforces branch, own and current employee unit visibility and command permission — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL handles repeated simultaneous deletion without an internal server error or a duplicate deletion receipt — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL includes receipt corrections and subtracts accepted returns when checking closure obligations — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL keeps an amended order bound to its selected supplier and currency — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL keeps history immutable outside the exact-request purge and keeps deletion receipts immutable — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL keeps page two scoped to own/unit identities before loading draft payloads — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL late and partial queues track outstanding accepted quantity and exclude completed delivery — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL leaves a complete draft intact when the production policy port is unconfigured — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL matches cumulative partial invoices and reports price/currency differences without silently accepting them — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL normalizes supplier/issuer invoice identity and rolls duplicate attempts back — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL offers approved purchase requests without existing orders and excludes unapproved requests before order-selector pagination — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL offers only current unexpired selections whose suppliers remain active — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL permanently deletes the entire uncommitted order graph without leaving restrictive foreign keys — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL permits closing an unfulfilled request after CANCEL_ORDER without inventing an invoice — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL permits closing an unfulfilled request after CLOSE_REMAINDER without inventing an invoice — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL permits replacing rejected returns and deducts only accepted returns during invoice matching — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL persists and publishes optional unit, need text and goods description without changing the audit actor — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL persists normalized categories within the authorized branch and retains legacy request categories — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL persists order amendments as new approved versions and preserves omitted metadata and exact documents — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL persists uploaded invoice references in amended orders and immutable order versions — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL preserves zero/incomplete quantities, full HR unit identifiers and prevents cross-request item theft — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL publishes a complete draft without inventing an approval policy — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL reads the latest eligible invoice revision and all correction events past 500 tied rows — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL rejects a follow-up recipient who is not an authorized same-branch buyer — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL rejects an order supplier that differs from the approved selected quotation — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL rejects and permanently deletes atomically only for the independent approver with deletion permission — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL rejects deletion of an accepted Finance commitment at both API and history-trigger boundaries — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL rejects form order without quote-select permission before writing any quotation — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL rejects malformed or oversized amended order metadata without changing the saved version — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL rejects stale quotations and selections after a scope revision and excludes old prices from fresh comparison — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL rejects unverified invoice versions and unauthorized attachments without changing the order — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL replaces pending order approval on amendment and retires it on cancellation — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL reports each currency independently and enforces own, unit and branch scope in aggregate queries — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL requires explicit receipt disposition even after its discrepancy is marked resolved — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL requires sequential independent request decisions and final order decisions before issuing — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL requires service acceptance evidence before matching or Finance submission — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL rolls back quote, selection and version when the form order has an invalid tracking code — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL routes a created request to an authorized buyer for follow-up without creating approval authority — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL saves order-bound discrepancy and documented return form submissions once and reloads their dates and evidence — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL stores an incomplete draft and rolls back unsuccessful submission without losing its contents — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL stores discrepancy date and rejects return using a different order context — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL supersedes pending approvals when editing a submitted request and creates fresh approval steps — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL uses the original requester unit for an authorized purchaser from another unit — موفق (purchases) [api, verified-api]
- Procurement service with PostgreSQL uses the real Notifications owner transaction without duplicates on retry or failed decisions — موفق (purchases) [api, verified-api]

#### reporting-fact-scan.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/reporting/reporting-fact-scan.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_REPORTING_POSTGRES_TESTS

- travel fact batches on PostgreSQL preserves timestamp ties and branch scope across a batch boundary — اجرای مستقل موفق احراز نشد [verified-api]
- travel fact batches on PostgreSQL reconciles two sold hotel stays against the latest persisted reservation voucher in a rolled-back transaction — اجرای مستقل موفق احراز نشد [verified-api]

#### insurance-lock.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/reservations/insurance/insurance-lock.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, INSURANCE_POLICY_TEST

- insurance transaction locks through the real Prisma PostgreSQL adapter deserializes, excludes competing correction/confirmation and releases on commit — موفق (owners) [api, verified-api]
- insurance transaction locks through the real Prisma PostgreSQL adapter deserializes, excludes competing correction/confirmation and releases on rollback — موفق (owners) [api, verified-api]
- insurance transaction locks through the real Prisma PostgreSQL adapter reproduces the unsupported void result without touching policy data — موفق (owners) [api, verified-api]

#### standalone-insurance.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/reservations/insurance/standalone-insurance.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, INSURANCE_POLICY_TEST

- standalone insurance through real Prisma/PostgreSQL transactions creates no contract/customer, replays safely, audits reads, enforces CAS/branches and rolls back a mid-save failure — موفق (owners) [api, verified-api]

#### reservation-hotel-purchase.integration.spec.ts

[فایل مجموعه](../../apps/api/src/reservations/reservation-hotel-purchase.integration.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: HOTEL_PRICING_TEST_DATABASE_URL

- hotel purchase PostgreSQL controls denies missing permission and foreign branch without recording a cost — موفق (owners) [api, verified-api]
- hotel purchase PostgreSQL controls only lets one concurrent expected version win — موفق (owners) [api, verified-api]
- hotel purchase PostgreSQL controls preserves both purchase and arrangement versions through the public read/update boundary — موفق (owners) [api, verified-api]
- hotel purchase PostgreSQL controls records append-only revisions, preserves snapshot and replays exact retries — موفق (owners) [api, verified-api]
- hotel purchase PostgreSQL controls rejects cross-currency costs and requests without hotel — موفق (owners) [api, verified-api]

#### reservation-purchases-inbox.spec.ts

[فایل مجموعه](../../apps/api/src/reservations/reservation-purchases-inbox.spec.ts) · نیازمند کانتینر اختصاصی آزمون؛ گردش مربوط از این مجموعه تأیید سرتاسری ندارد. متغیرهای مرتبط: RESERVATION_PURCHASE_QUERY_CONTAINER

- purchase selection SQL with isolated temporary PostgreSQL fixtures includes unpurchased contracts, respects branches and filters before pagination — اجرای مستقل موفق احراز نشد [api, verified-api]

#### reservation-ticket-documents.spec.ts

[فایل مجموعه](../../apps/api/src/reservations/reservation-ticket-documents.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: TICKET_DOCUMENTS_TEST_DATABASE_URL

- ticket issuance locks on PostgreSQL registers a manual number through real Prisma advisory locks without void decoding — موفق (owners) [api, verified-api]

#### atlas-panel.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/sales/assistant-agent/atlas-panel.postgres.spec.ts) · زیرساخت اختصاصی مدل/داده دستیار؛ این مجموعه پذیرش گردش مالی نیست. متغیرهای مرتبط: NORA_AGENT_TEST_DATABASE_URL, NORA_RUN_AGENT_POSTGRES_TESTS

- reconciles the Sales dashboard and scoped Nora reads on one disposable database — اجرای مستقل موفق احراز نشد [api, verified-api]

#### live-acceptance.spec.ts

[فایل مجموعه](../../apps/api/src/sales/assistant-agent/live-acceptance.spec.ts) · زیرساخت اختصاصی مدل/داده دستیار؛ این مجموعه پذیرش گردش مالی نیست. متغیرهای مرتبط: ASSISTANT_AGENT_DATABASE_URL, ASSISTANT_AGENT_ENABLED, DATABASE_URL, NORA_AGENT_ACCEPTANCE_RECEIPT_DIR, NORA_AGENT_TEST_DATABASE_URL, NORA_RUN_AGENT_LIVE_TESTS

- isolated PostgreSQL model SQL boundary live 10: denied — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 11: usd — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 12: irr — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 13: discount — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 14: cancelled — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 15: draft — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 16: midnight — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 17: gregorian — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 18: jalali — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 19: month — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 1: all — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 20: compare — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 21: passengers — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 22: ages — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 23: services — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 24: fanout — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 25: top — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 26: payments — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 27: no-payments — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 28: unsupported — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 29: source-down — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 2: branch — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 30: revoked — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 3: own — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 4: company — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 5: hidden — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 6: exact — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 7: persian — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 8: ambiguous — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary live 9: missing — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary native count reader matches independent scoped fixture references without model calls — اجرای مستقل موفق احراز نشد [api, verified-api]

#### query.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/sales/assistant-agent/query.postgres.spec.ts) · زیرساخت اختصاصی مدل/داده دستیار؛ این مجموعه پذیرش گردش مالی نیست. متغیرهای مرتبط: ASSISTANT_AGENT_DATABASE_URL, ASSISTANT_AGENT_ENABLED, DATABASE_URL, NORA_AGENT_TEST_DATABASE_URL, NORA_RUN_AGENT_POSTGRES_TESTS

- isolated PostgreSQL model SQL boundary caps rows, retains date-only values and rejects ambiguous output aliases — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary database grants deny base tables and writes, and no context means no rows — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary filters ownership, branch, selected company and hidden rows without model predicates — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary keeps pending payments separate and prevents ungranted payment reads — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary preserves Decimal precision/currency and preaggregates before passenger joins — اجرای مستقل موفق احراز نشد [api, verified-api]
- isolated PostgreSQL model SQL boundary transaction-local scope does not leak between pooled users or failures — اجرای مستقل موفق احراز نشد [api, verified-api]

#### sales-dashboard-customers.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/sales/sales-dashboard-customers.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_REPORTING_POSTGRES_TESTS

- Sales customer purchase cohorts on migrated PostgreSQL checks earlier company history outside the selected branch while current candidates stay scoped — موفق (owners) [api, verified-api]
- Sales customer purchase cohorts on migrated PostgreSQL classifies an earlier paid purchase under another owner without exposing foreign purchases — موفق (owners) [api, verified-api]
- Sales customer purchase cohorts on migrated PostgreSQL counts each buyer only once despite multiple contracts and receipts in the window — موفق (owners) [api, verified-api]
- Sales customer purchase cohorts on migrated PostgreSQL does not treat an older unpaid contract as a successful earlier purchase — موفق (owners) [api, verified-api]
- Sales customer purchase cohorts on migrated PostgreSQL retains a cancelled historical paid purchase as customer conversion evidence — موفق (owners) [api, verified-api]
- Sales customer purchase cohorts on migrated PostgreSQL uses inclusive from and exclusive to at Tehran midnight without losing earlier history — موفق (owners) [api, verified-api]
- Sales customer purchase cohorts on migrated PostgreSQL uses the later of Finance receipt and contract confirmation for delayed success — موفق (owners) [api, verified-api]

#### checkout-capacity.integration.spec.ts

[فایل مجموعه](../../apps/api/src/ticket-catalog/checkout-capacity.integration.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: CHECKOUT_HOLD_TEST_DATABASE_URL, SITE_COMMERCE_BINDINGS

- isolated PostgreSQL checkout inventory atomically consumes its pinned hold into one permanent allocation and replays bind/confirm — اجرای مستقل موفق احراز نشد [verified-api]
- isolated PostgreSQL checkout inventory concurrent last-seat requests yield exactly one hold and never oversell — اجرای مستقل موفق احراز نشد [verified-api]
- isolated PostgreSQL checkout inventory executes the checkout advisory command without deserializing PostgreSQL void — اجرای مستقل موفق احراز نشد [verified-api]
- isolated PostgreSQL checkout inventory expired unpinned reservation cannot enter bank and becomes available — اجرای مستقل موفق احراز نشد [verified-api]
- isolated PostgreSQL checkout inventory keeps an expired bank-pending order visible and occupied until an explicit failed-payment release — اجرای مستقل موفق احراز نشد [verified-api]
- isolated PostgreSQL checkout inventory pins one attempt, never renews expiry and keeps unknown bank result counted — اجرای مستقل موفق احراز نشد [verified-api]
- isolated PostgreSQL checkout inventory refreshes the roster after ordinary expiry and proves those seats are genuinely reservable again — اجرای مستقل موفق احراز نشد [verified-api]
- isolated PostgreSQL checkout inventory roster exposes buyer only to branch-authorized operators — اجرای مستقل موفق احراز نشد [verified-api]
- isolated PostgreSQL checkout inventory roundtrip with unavailable return acquires neither direction — اجرای مستقل موفق احراز نشد [verified-api]

#### ticket-duplicate-archive.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/ticket-catalog/ticket-duplicate-archive.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: TICKET_DUPLICATE_TEST_DATABASE_URL

- duplicate flight PostgreSQL proof archives only unused exact copies, preserves referenced/priced stock and all IDs, and is idempotent — اجرای مستقل موفق احراز نشد [verified-api]
- duplicate flight PostgreSQL proof serializes concurrent distinct keys and preserves same-key retries, cabin/date distinctions and edit protection — اجرای مستقل موفق احراز نشد [verified-api]

#### ticket-management.integration.spec.ts

[فایل مجموعه](../../apps/api/src/ticket-catalog/ticket-management.integration.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: TICKET_MANAGEMENT_TEST_DATABASE_URL

- ticket management PostgreSQL lifecycle creates ten distinct services, rejects duplicate stock, and edits/archives safely — اجرای مستقل موفق احراز نشد [verified-api]
- ticket management PostgreSQL lifecycle keeps expired nonarchived capacity visible in management history without exposing it to default future listings — اجرای مستقل موفق احراز نشد [verified-api]
- ticket management PostgreSQL lifecycle runs the actual HTTP create/edit/status/delete routes and rejects unauthorized and stale writes — اجرای مستقل موفق احراز نشد [verified-api]

#### ticket-return-window.integration.spec.ts

[فایل مجموعه](../../apps/api/src/ticket-catalog/ticket-return-window.integration.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: TICKET_RETURN_WINDOW_TEST_DATABASE_URL

- ticket return window on PostgreSQL persists limits and filters reverse offers at inclusive Max after browser-independent reload — اجرای مستقل موفق احراز نشد [verified-api]
- ticket return window on PostgreSQL preserves supply and baggage for an older revision client and enforces SQL baggage constraints — اجرای مستقل موفق احراز نشد [verified-api]
- ticket return window on PostgreSQL prevents partial capacity allocation for a forged out-of-window return, then reserves a valid later-week return — اجرای مستقل موفق احراز نشد [verified-api]
- ticket return window on PostgreSQL protects a linked offer window and enforces the SQL range constraint — اجرای مستقل موفق احراز نشد [verified-api]

#### ticket-runtime.integration.spec.ts

[فایل مجموعه](../../apps/api/src/ticket-catalog/ticket-runtime.integration.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: TRAVEL_TEST_DATABASE_URL

- travel runtime PostgreSQL integration atomically prevents overselling and reports remaining capacity — اجرای مستقل موفق احراز نشد [verified-api]
- travel runtime PostgreSQL integration keeps mixed-currency contracts unsettled until every currency is covered, and dispatches the durable outbox — اجرای مستقل موفق احراز نشد [verified-api]
- travel runtime PostgreSQL integration receives a versioned immutable request once across concurrent retries — اجرای مستقل موفق احراز نشد [verified-api]
- travel runtime PostgreSQL integration replays publication, rejects key reuse and checks authorization before persistence — اجرای مستقل موفق احراز نشد [verified-api]
- travel runtime PostgreSQL integration searches return offers beyond the outbound window and scopes to authorized branches — اجرای مستقل موفق احراز نشد [verified-api]
- travel runtime PostgreSQL integration versions hotel arrangements within the reservation branch and existing passengers — اجرای مستقل موفق احراز نشد [verified-api]

#### ticket-sale-commissions.integration.spec.ts

[فایل مجموعه](../../apps/api/src/ticket-catalog/ticket-sale-commissions.integration.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: TEST_DATABASE_URL

- ticket sale commissions PostgreSQL copies company percent from a lower pair to all priced singles and pairs and reopens as the same percent — اجرای مستقل موفق احراز نشد [verified-api]
- ticket sale commissions PostgreSQL keeps other destinations independent, recomputes after base repricing, and protects revision history — اجرای مستقل موفق احراز نشد [verified-api]
- ticket sale commissions PostgreSQL persists and reopens partner percentages for both single and pair fares, excluding unpriced and other branches — اجرای مستقل موفق احراز نشد [verified-api]
- ticket sale commissions PostgreSQL rejects stale copies, cross-branch writes and concurrent stale overwrites — اجرای مستقل موفق احراز نشد [verified-api]
- ticket sale commissions PostgreSQL rolls back the entire bulk operation if a later row cannot be written — اجرای مستقل موفق احراز نشد [verified-api]

#### ticket-sale-routes.postgres.spec.ts

[فایل مجموعه](../../apps/api/src/ticket-catalog/ticket-sale-routes.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_TICKET_ROUTES_POSTGRES_TESTS, TICKET_ROUTES_TEST_DATABASE_URL

- commercial destinations share real PostgreSQL inventory serializes two destination sales against the same offer and rejects excess capacity, stale versions, unconfigured routes and foreign branches — اجرای مستقل موفق احراز نشد [verified-api]

#### tour-runtime.integration.spec.ts

[فایل مجموعه](../../apps/api/src/ticket-catalog/tour-runtime.integration.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: TRAVEL_TEST_DATABASE_URL

- tour persistence and shared stock persists an incomplete definition, blocks departure, and allows completing its route later — اجرای مستقل موفق احراز نشد [verified-api]
- tour persistence and shared stock stores an immutable package and rejects replay mismatch/unauthorized commands — اجرای مستقل موفق احراز نشد [verified-api]
- tour persistence and shared stock tour and standalone reservations cannot oversell the same offers; repetition preserves old stock — اجرای مستقل موفق احراز نشد [verified-api]

#### accounting-company-ledger.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/accounting-company-ledger.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است.

- company ledgers on isolated PostgreSQL accepts direct numeric years, preserves existing titles and rolls back invalid allocations — موفق (pg) [verified-api]
- company ledgers on isolated PostgreSQL creates fiscal year and allocation atomically, supports replay, rejects overlap and stale edits — موفق (pg) [verified-api]
- company ledgers on isolated PostgreSQL forces canonical title, preserves metadata and serializes concurrent company creation — موفق (pg) [verified-api]
- company ledgers on isolated PostgreSQL isolates reads and commands, rejects stale company and aggregate writes — موفق (pg) [verified-api]
- company ledgers on isolated PostgreSQL persists root/group/general/subsidiary hierarchy and independent detail levels, retaining only existing inactive choices — موفق (pg) [verified-api]
- company ledgers on isolated PostgreSQL preserves closed, cancelled-journal, moved-journal-history and general-document allocations — موفق (pg) [verified-api]
- company ledgers on isolated PostgreSQL preserves legacy ledger IDs and currency and only binds them explicitly — موفق (pg) [verified-api]
- company ledgers on isolated PostgreSQL protects report and year-end read endpoints with the same live company context — موفق (pg) [verified-api]
- company ledgers on isolated PostgreSQL removes only an unused allocation with company/permission/CAS/replay guards and prevents stale resurrection — موفق (pg) [verified-api]

#### accounting-completion.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/accounting-completion.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است.

- independent completion on isolated PostgreSQL counts the original issuer, later editors and reviewers distinctly and drills into the same scoped journals — موفق (completion) [verified-api]
- independent completion on isolated PostgreSQL creates operational accounts and preserves cashier assignment intervals through changes — موفق (completion) [verified-api]
- independent completion on isolated PostgreSQL filters by whole-document debit before account selection and uses the same scope for drilldown — موفق (completion) [verified-api]
- independent completion on isolated PostgreSQL gates only required row mappings, preserves text codes and freezes finalized report values — موفق (completion) [verified-api]
- independent completion on isolated PostgreSQL isolates branches and reports unfinished and temporary balances without writes — موفق (completion) [verified-api]
- independent completion on isolated PostgreSQL keeps a 20,000 purchase open after dispatch and settles 5,000 exactly once on a clean broker receipt — موفق (completion) [verified-api]
- independent completion on isolated PostgreSQL matches a bank statement only to posted ledger movements and preserves exact cents — موفق (completion) [verified-api]
- independent completion on isolated PostgreSQL paginates 52 posted lines with exact whole-filter totals and excludes the draft — موفق (completion) [verified-api]
- independent completion on isolated PostgreSQL persists seller data, keeps the connector inactive and preserves replay/version guards — موفق (completion) [verified-api]
- independent completion on isolated PostgreSQL persists the existing tax threshold adapter with exact derived values — موفق (completion) [verified-api]

#### accounting-detail-owners.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/accounting-detail-owners.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DETAIL_OWNER_TEST_DATABASE_URL

- typed detail owners on disposable PostgreSQL adds only missing seven-digit definitions and preserves pre-existing widths and IDs — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL creates, selects, reloads and edits BRANCH — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL creates, selects, reloads and edits CASH — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL creates, selects, reloads and edits COST_CENTER — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL creates, selects, reloads and edits FISCAL_YEAR — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL creates, selects, reloads and edits FUND — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL creates, selects, reloads and edits PETTY_CASH — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL creates, selects, reloads and edits PROJECT — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL detects a concurrent change made through the native cashbox and reads its latest location — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL generates distinct zero-padded detail codes on simultaneous creation — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL keeps lookups in one book and bounds pagination — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL pads manual codes and offers the first free seven-digit code for the same type — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL refuses rebinding a detail after a journal line refers to it — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL rejects a new detail bound to an inactive source — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL rejects cross-book references, missing fields, unauthorized writes and a fabricated bank owner — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL rejects multiple main branches and source-type mismatches — اجرای مستقل موفق احراز نشد [verified-api]
- typed detail owners on disposable PostgreSQL selects a real bank account and retains the restrictive link — اجرای مستقل موفق احراز نشد [verified-api]

#### accounting-root-chart.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/accounting-root-chart.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است.

- Group/general chart through native commands on isolated PostgreSQL creates 13 groups and 36 generals independently in three books, retains old accounts, creates no subsidiaries and replays safely — اجرای مستقل موفق احراز نشد [verified-api]

#### accounting-standard.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/accounting-standard.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است.

- standard catalogues and mappings on isolated PostgreSQL keeps legacy configuration JSON untouched when projecting local row identifiers — اجرای مستقل موفق احراز نشد [verified-api]
- standard catalogues and mappings on isolated PostgreSQL loads all observed current catalogues and copies codes without copying operational mappings — اجرای مستقل موفق احراز نشد [verified-api]
- standard catalogues and mappings on isolated PostgreSQL preserves leading zeros, prevents referenced entity deletion and reports each posted amount once across three levels — اجرای مستقل موفق احراز نشد [verified-api]
- standard catalogues and mappings on isolated PostgreSQL rejects foreign-book, wrong-level and unauthorized maps atomically — اجرای مستقل موفق احراز نشد [verified-api]
- standard catalogues and mappings on isolated PostgreSQL serializes versions, replays one command and records both map and unmap snapshots — اجرای مستقل موفق احراز نشد [verified-api]

#### accounting-taxpayer-draft.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/accounting-taxpayer-draft.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: ACCOUNTING_DESIGN_TEST_DATABASE_URL, FINANCE_TAXPAYER_SECRET_KEY

- local taxpayer drafts on isolated PostgreSQL keeps cancellation dates valid and never invents an official cancellation number — اجرای مستقل موفق احراز نشد [verified-api]
- local taxpayer drafts on isolated PostgreSQL rejects private values, unknown fields and inactive schedule filters without persistence — اجرای مستقل موفق احراز نشد [verified-api]
- local taxpayer drafts on isolated PostgreSQL stores private material encrypted and excludes it from list, command receipts and the book snapshot — اجرای مستقل موفق احراز نشد [verified-api]
- local taxpayer drafts on isolated PostgreSQL stores source public fields with replay/version guards and no claimed external result — اجرای مستقل موفق احراز نشد [verified-api]

#### accounting-workflows.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/accounting-workflows.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: ACCOUNTING_TEST_DATABASE_URL, DATABASE_URL, NORA_RUN_FINANCIAL_EVENT_POSTGRES_TESTS

- accounting workflow completion on isolated PostgreSQL accrues gross = net + deductions once and covers the later Finance net approval — موفق (pg) [verified-api]
- accounting workflow completion on isolated PostgreSQL does not capture pending, rejected, scheduled or incompletely marked receipts, and handles approval before Sales confirmation — موفق (pg) [verified-api]
- accounting workflow completion on isolated PostgreSQL does not reserve a financial source in a book that disallows posting — موفق (pg) [verified-api]
- accounting workflow completion on isolated PostgreSQL keeps currencies separate, supersedes changed unlinked sources and rejects cancelled/foreign-branch sources — موفق (pg) [verified-api]
- accounting workflow completion on isolated PostgreSQL recognises agent fee only, rejects a fee above the source and cross-branch access — موفق (pg) [verified-api]
- accounting workflow completion on isolated PostgreSQL recognises only evidenced principal revenue, preserves source and requires independent posting — موفق (pg) [verified-api]
- accounting workflow completion on isolated PostgreSQL records realised FX without a second bank line and preserves historical failed-purchase lots — موفق (pg) [verified-api]
- accounting workflow completion on isolated PostgreSQL releases earned agency fees from the original foreign deferred lot, retaining the approved rate and tracking dimensions — موفق (pg) [verified-api]
- accounting workflow completion on isolated PostgreSQL retains payout evidence, records failed purchase and caps concurrent manual refunds — موفق (pg) [verified-api]
- accounting workflow completion on isolated PostgreSQL retains the exact partial carrying basis and blocks reversing an earlier settlement used by a later payment — موفق (pg) [verified-api]
- accounting workflow completion on isolated PostgreSQL rolls Finance approval and its receipt event back together if contract accounting capture fails — موفق (pg) [verified-api]
- accounting workflow completion on isolated PostgreSQL uses previous revaluation in settlement and cancels its carrying adjustment on failure — موفق (pg) [verified-api]
- accounting workflow completion on isolated PostgreSQL waits for Finance inbox approval, captures the contract once across replay and partial receipts, and releases deferred liability without duplicating receivables — موفق (pg) [verified-api]

#### accounting-year-end-design.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/accounting-year-end-design.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: ACCOUNTING_DESIGN_TEST_DATABASE_URL

- I01–I05 year-end design on isolated PostgreSQL adjusts only explicitly selected contrary-nature accounts with a distinct permanent counterpart — اجرای مستقل موفق احراز نشد [verified-api]
- I01–I05 year-end design on isolated PostgreSQL carries the foreign position to the counterpart instead of erasing it during adjustment — اجرای مستقل موفق احراز نشد [verified-api]
- I01–I05 year-end design on isolated PostgreSQL closes a genuinely empty period without inventing a financial voucher — اجرای مستقل موفق احراز نشد [verified-api]
- I01–I05 year-end design on isolated PostgreSQL preserves tracked balances and prevents editing generated tracking — اجرای مستقل موفق احراز نشد [verified-api]
- I01–I05 year-end design on isolated PostgreSQL previews and posts 60/40 closing once; final and opening restore historical balances — اجرای مستقل موفق احراز نشد [verified-api]
- I01–I05 year-end design on isolated PostgreSQL reissues a cancelled generated draft without erasing history or restoring its old copy — اجرای مستقل موفق احراز نشد [verified-api]
- I01–I05 year-end design on isolated PostgreSQL rejects stale preview, unfinished final, cross-branch reads and missing adjustment rules — اجرای مستقل موفق احراز نشد [verified-api]
- I01–I05 year-end design on isolated PostgreSQL reports exact scoped posted totals, matrix axes and cross-branch isolation — اجرای مستقل موفق احراز نشد [verified-api]

#### accounting.migration.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/accounting.migration.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: ACCOUNTING_MIGRATION_TEST_DATABASE_URL

- accounting parity migration history rehearsal leaves pre-migration cancelled/restored facts unknown and records only a prospective restore — اجرای مستقل موفق احراز نشد [verified-api]

#### accounting.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/accounting.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است.

- accounting on isolated PostgreSQL adds current line descriptions to its scoped subsidiary without lost updates — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL allows editorial changes on used accounts while protecting posting rules — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL calculates document turnover from complete temporary records and excludes memorandum and legacy drafts — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL canonical request replay tolerates property order and cancelled drafts restore — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL carries turnover balances across pages within one journal — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL checks live approval policy version again before posting — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL computes dormant, nature-conflict and comparative reports in one scoped snapshot — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL conserves allocation, deduplicates source basis, and leaves draft effects out of reports — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL deletes only unused base records with version, scope, permission and replay guards — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL deletes unused accounts, details, groups and templates without deleting historical dependencies — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL denies another branch and denies missing action permissions — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL enforces concurrent group/template CAS, exact percentages, replacement rollback and same-book database constraints — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL enforces detail type classification and parent rules and allocates codes atomically — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL enforces traceability and blocking nature checks on posting — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL executes only the supported all-temporary closing template shape — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL exports immutable mapped batches and rejects missing export permission — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL filters document lines before pagination and guards source numbering preview versions — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL generates automatic temporary transfers from real source balances and rejects stale bases — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL generates source revaluation from currency balances and protects its immutable basis — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL imports journal batches atomically with regular validation and command replay — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL issues statements from selected saved articles with immutable snapshots and version guards — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL keeps codes independent by type, pads 20 digits, rejects duplicate titles and zero width — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL keeps report totals at leaf level and paged turnover running balances consistent — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL marks a pre-event cancelled journal as historical and records only prospective restore evidence — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL moves returned drafts atomically, resets approval residue and appends immutable events once — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL opens the next year with historical FX lots after rates expire and reports only the selected period — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL orders 'close' before the competing 'journal-save' command on a distinct empty target — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL orders 'close' before the competing 'move-drafts' command on a distinct empty target — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL orders 'move' before the competing 'journal-save' command on a distinct empty target — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL orders 'move' before the competing 'move-drafts' command on a distinct empty target — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL permits only one concurrent post with unique serial — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL persists and posts level 12 without level six and reads the saved article — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL persists and posts level 7 without level six and reads the saved article — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL persists and posts level 8 without level six and reads the saved article — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL persists incomplete drafts without effects — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL persists ledger form metadata with version and replay guards — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL persists observed chart form tabs, neutral nature and scoped type references — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL persists observed detail setup, fixed classification length and server-authored notes — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL persists observed document template roles with scoped FKs and optional-date notes — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL persists same-book groups and typed templates with atomic CAS membership — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL posts atomically and database rejects modification of posted effects — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL posts the complete reviewed interval atomically and rejects stale previews — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL preserves command audit evidence at the database boundary — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL reassigns maker after a successful other-actor journal-save and enforces independent approval — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL reassigns maker after a successful other-actor move-drafts and enforces independent approval — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL records direct reversal and nested generated journal creation prospectively — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL registers conversion definitions with scoped type FKs, version checks and immutable system titles — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL registers general documents from posted journals without posting financial effects twice — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL rejects closure with pending documents and rejects posting after closure — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL rejects deletion of FK-used and JSON-used records without losing financial data — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL rejects every numbered/source/generated provenance shape through both move paths without effects — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL rejects fake tax receipts and incomplete connector activation — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL rejects invalid closing percentages and unsupported legacy revaluation selections without effects — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL rejects missing permission and foreign maker through journal-save without effects — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL rejects missing permission and foreign maker through move-drafts without effects — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL rejects move authority/provenance violations and serializes both move entrypoints against transitions — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL replays same command, rejects key reuse and stale changes — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL requires balanced rows and independent checker — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL reversal retains original and offsets only once posted — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL reviews a temporary document atomically while preserving independent checker and version guards — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL reviews selected documents as one transaction and audits the supplied explanation — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL rolls duplicate and mixed eligible/forbidden batch moves back completely — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL rolls journal, command and events back when prospective event insertion fails — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL saves FK-backed subsidiary mappings atomically and rejects stale or out-of-scope rows — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL separates memorandum saving from complete temporary documents and audits the transition — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL serializes journal-save into a distinct otherwise-closable target period — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL serializes move-drafts into a distinct otherwise-closable target period — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL sorts exact document amounts before paging and uses public identity names — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL transfers mapped main-ledger journals atomically with destination audit and duplicate protection — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL uses confirmed finance source amount, branch scope and deduplication — موفق (ledger-acceptance) [verified-api]
- accounting on isolated PostgreSQL uses immutable approved FX snapshots, revalues exact quantities, and rejects changed basis — موفق (ledger-acceptance) [verified-api]

#### bank-accounts.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/bank-accounts.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_BANK_ACCOUNT_POSTGRES_TESTS

- company bank accounts on disposable PostgreSQL handles25 concurrent retries once and rejects duplicate normalized numbers atomically — اجرای مستقل موفق احراز نشد [verified-api]
- company bank accounts on disposable PostgreSQL persists and reloads an external source with true NULL scope, validates its database constraint and reencrypts conversion — اجرای مستقل موفق احراز نشد [verified-api]
- company bank accounts on disposable PostgreSQL persists multiple accounts per bank, masks lists, reveals only explicitly and keeps other banks/branches separate — اجرای مستقل موفق احراز نشد [verified-api]
- company bank accounts on disposable PostgreSQL rolls creation/update back if the audit writer fails and reveals nothing on audit failure — اجرای مستقل موفق احراز نشد [verified-api]
- company bank accounts on disposable PostgreSQL uses CAS for concurrent edits and preserves omissions/explicit clears with immutable audit — اجرای مستقل موفق احراز نشد [verified-api]

#### correspondence-numbering.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/correspondence-numbering.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: CORRESPONDENCE_TEST_DATABASE_URL

- correspondence numbering on isolated PostgreSQL serializes concurrent issues, replays simultaneous retries and separates brands — اجرای مستقل موفق احراز نشد [verified-api]

#### documents-demo.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/documents-demo.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: NORA_DEMO_TEST_ENV_FILE, NORA_RUN_DOCUMENTS_DEMO_POSTGRES_TESTS

- Documents demo on isolated PostgreSQL and encrypted local storage applies once with CLEAN scans and encrypted files, then reuses without duplicates — اجرای مستقل موفق احراز نشد [verified-api]
- Documents demo on isolated PostgreSQL and encrypted local storage fails closed before writing when antivirus is unavailable — اجرای مستقل موفق احراز نشد [verified-api]
- Documents demo on isolated PostgreSQL and encrypted local storage preserves user-edited metadata and exposes previewable rows through the real service — اجرای مستقل موفق احراز نشد [verified-api]
- Documents demo on isolated PostgreSQL and encrypted local storage previews all records without writing database or storage — اجرای مستقل موفق احراز نشد [verified-api]

#### exchange-offices.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/exchange-offices.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_BANK_ACCOUNT_POSTGRES_TESTS

- exchange office funds with native payment transactions debits exactly once on concurrent replay and preserves the other currency, with real payment linkage — اجرای مستقل موفق احراز نشد [verified-api]
- exchange office funds with native payment transactions keeps a funded transfer open and rolls back receipt confirmation if the accounting event fails — اجرای مستقل موفق احراز نشد [verified-api]
- exchange office funds with native payment transactions keeps exact currency totals, filters offices and records audited manual corrections — اجرای مستقل موفق احراز نشد [verified-api]
- exchange office funds with native payment transactions rejects insufficient funds and races without leaving a payment or negative balance — اجرای مستقل موفق احراز نشد [verified-api]
- exchange office funds with native payment transactions requires only title, validates provided fields, masks deleted entries and checks manage permission — اجرای مستقل موفق احراز نشد [verified-api]

#### finance-coding.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/finance-coding.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: FIN_CODING_TEST_DATABASE_URL, NORA_RUN_LEDGER_PARITY_POSTGRES_TESTS

- FIN-CODING-001 on isolated PostgreSQL accepts manual codes on both linked customer types without renumbering the saved detail on edit — موفق (foundation) [verified-api]
- FIN-CODING-001 on isolated PostgreSQL defines the four categories under the existing ledger permission and preserves same-title records — موفق (foundation) [verified-api]
- FIN-CODING-001 on isolated PostgreSQL issues the first three per type across two ledgers, serializes concurrent writes and replays a request — موفق (foundation) [verified-api]
- FIN-CODING-001 on isolated PostgreSQL keeps the earliest free staff code when higher codes are entered manually and prevents cross-ledger duplicates — موفق (foundation) [verified-api]
- FIN-CODING-001 on isolated PostgreSQL links the compact B2C form to an active Customer and rejects a visitor or unlinked new title — موفق (foundation) [verified-api]
- FIN-CODING-001 on isolated PostgreSQL links the native company profile to the corporate customer detail in its own branch — موفق (foundation) [verified-api]
- FIN-CODING-001 on isolated PostgreSQL round-trips profile fields and masks identifiers in the title list — موفق (foundation) [verified-api]
- FIN-CODING-001 on isolated PostgreSQL skips occupied legacy values, preserves issued and legacy codes, and does not recycle deleted codes — موفق (foundation) [verified-api]

#### finance-contract-workflow.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/finance-contract-workflow.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است.

- Phase 03 on disposable PostgreSQL allows independent issue but protects the linked travel file from sales until release — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL keeps an 80m toman purchase open until the bank debits its 50m cheque exactly once — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL keeps previous money on conversion and waits for finance and new guarantees — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL reconciles a 120m toman claim, a 20m receipt and two 50m cheques through posted articles — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL records actual partial cheque collection and disbursement once against a real source — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL records separate authority once and invalidates it when agreed conditions change — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL rejects foreign branch and shared-branch ambiguity before granting Finance authority — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL reports the contract balance separately for each original currency — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL retains each final packet review independently of open money — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL retains legacy permission and gates deposit operations independently from release — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL routes DEPOSIT cancellation through reservations and finance then reopens the same contract — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL routes INSTALLMENTS cancellation through reservations and finance then reopens the same contract — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL sends an HR claim once and records the real petty payment with receipt evidence — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL settles a 100m toman cash sale independently of its 65m unpaid hotel purchase — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL starts one deadline after every required image, preserves it on replacement, and keeps timely receipt independent of approval — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL starts the guarantee clock for a travel-day balance without implying collection, issuance or release — موفق (cash-acceptance) [verified-api]
- Phase 03 on disposable PostgreSQL ties two receipts to a single net payout and prevents allocating either twice — موفق (cash-acceptance) [verified-api]

#### finance-fiscal-context.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/finance-fiscal-context.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است.

- Finance fiscal context on isolated PostgreSQL anchors new Finance requests to their origin year/company while keeping cross-year settlement possible — موفق (pg) [verified-api]
- Finance fiscal context on isolated PostgreSQL applies the same source-year guard to completion reports and browsing — موفق (pg) [verified-api]
- Finance fiscal context on isolated PostgreSQL binds new money facts to the selected year without modifying their immutable fingerprint or legacy facts — موفق (pg) [verified-api]
- Finance fiscal context on isolated PostgreSQL does not choose a year implicitly and retains persisted default across users and sessions — موفق (pg) [verified-api]
- Finance fiscal context on isolated PostgreSQL enforces one default in the database and serializes simultaneous default changes with CAS — موفق (pg) [verified-api]
- Finance fiscal context on isolated PostgreSQL filters journal reads at the source and rejects cross-year IDs and dates before changing records — موفق (pg) [verified-api]
- Finance fiscal context on isolated PostgreSQL filters tax periods and cancellation drafts before paging and guards old-year deletion — موفق (pg) [verified-api]
- Finance fiscal context on isolated PostgreSQL reads an exact historical journal without changing the active year, while normal lists and authorization remain scoped — موفق (pg) [verified-api]
- Finance fiscal context on isolated PostgreSQL rejects stale calendar versions inside the write transaction and preserves empty defaults — موفق (pg) [verified-api]

#### finance-foundation-numbering.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/finance-foundation-numbering.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: FIN_FOUNDATION_TEST_DATABASE_URL

- company contract issuance on a fresh migrated fixture does not wrap an exhausted series — موفق (foundation) [verified-api]
- company contract issuance on a fresh migrated fixture persists the generated number, issuer, and create audit through SalesRepository — موفق (foundation) [verified-api]
- company contract issuance on a fresh migrated fixture recovers the Academy storefront via its order and limits Finance to the shared parent issuers — موفق (foundation) [verified-api]
- company contract issuance on a fresh migrated fixture selects a real sales detail in the parent book and reads it with the Academy contract — موفق (foundation) [verified-api]
- company contract issuance on a fresh migrated fixture serializes concurrent writes, skips a higher import, rolls back on failure and never recycles an issued number — موفق (foundation) [verified-api]
- company contract issuance on a fresh migrated fixture starts all three series, changes year at Tehran midnight, and preserves old display numbers — موفق (foundation) [verified-api]

#### finance-sale-review.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/finance-sale-review.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است.

- operational reviews on isolated PostgreSQL approves a 45m toman hotel purchase, settles 20m once and tracks two receipts plus three separate purchases — موفق (exports) [verified-api]
- operational reviews on isolated PostgreSQL keeps a guarantee in custody without moving cash or settling the contract — موفق (exports) [verified-api]
- operational reviews on isolated PostgreSQL reviews an unpaid sale once, protects its source and reopens changed prices — موفق (exports) [verified-api]
- operational reviews on isolated PostgreSQL shows a priced ticket only in its designated book, even when branches are shared — موفق (exports) [verified-api]

#### financial-events.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/financial-events.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: ACCOUNTING_TEST_DATABASE_URL, DATABASE_URL, NORA_RUN_FINANCIAL_EVENT_POSTGRES_TESTS

- confirmed financial events on isolated PostgreSQL allocates a posted receipt without another cash movement and reverses it immutably — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL captures once under concurrent replay and rejects changed source facts — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL creates one balanced immutable source draft with local date and rejects cross-branch access — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL dispatches only new exact-match sources using live authority and never approves them — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL does not close a period merely because its financial draft was cancelled — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL keeps the period open while a confirmed financial source has no journal — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL keeps two legacy receipts for the same request independently traceable across replay — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL posts the same financial date in two independent ledgers concurrently and confines drill-down to its owner — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL prepares two receipts in one journal, isolates a missing rule, finalizes once and defers a late receipt — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL records late posting with its reason and rebuilds only an observed unposted draft — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL records the full manual IRR petty-cash cycle without treating funding as expense — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL records the full manual USD petty-cash cycle without treating funding as expense — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL recovers after rollback, posts 95 complete groups, isolates five and uses only two journals across worker restarts — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL requires independent approval and preserves the existing ADJUSTMENT form workflow — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL requires independent approval and preserves the existing CHECK form workflow — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL requires independent approval and preserves the existing COMMISSION form workflow — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL retains an unposted source when period, mapping or currency is invalid — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL rolls back business facts when durable source capture fails — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL settles an agency contract from actual receipts and reopens the remainder after a partial refund — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL uses the book-local cutoff inclusively at millisecond precision — موفق (batch-acceptance) [verified-api]
- confirmed financial events on isolated PostgreSQL values foreign events at their approved operation-time rate and reports currencies separately — موفق (batch-acceptance) [verified-api]

#### guest-receipts.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/guest-receipts.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: GUEST_RECEIPT_TEST_DATABASE_URL

- guest receipts in an isolated finance database keeps the original and declared numbers distinct, books no money on review, and applies the same partial allocation once — موفق (pg) [verified-api]
- guest receipts in an isolated finance database posts the approved gateway clearing and customer reclassification to the real ledger without duplicating money — موفق (pg) [verified-api]
- guest receipts in an isolated finance database preserves an authenticated order receipt and bars duplicate use of its gateway identity — موفق (pg) [verified-api]
- guest receipts in an isolated finance database rejects wrong book, currency, customer, excess amount, missing evidence and cross-company access — موفق (pg) [verified-api]
- guest receipts in an isolated finance database serializes competing approvals with different keys and rejects stale free balances — موفق (pg) [verified-api]
- guest receipts in an isolated finance database settles the bank first, then allocates to the contract without changing the bank settlement — موفق (pg) [verified-api]

#### internal-correspondence-multi.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/internal-correspondence-multi.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: CORRESPONDENCE_MULTI_TEST_DATABASE_URL

- multi-recipient correspondence isolated PostgreSQL atomically delivers once to multiple recipients and rejects changed replay sets — اجرای مستقل موفق احراز نشد [verified-api]
- multi-recipient correspondence isolated PostgreSQL forwards descriptions to every selected destination, with atomic validation and replay — اجرای مستقل موفق احراز نشد [verified-api]
- multi-recipient correspondence isolated PostgreSQL prefers the personnel name, job title and organizational unit for an internal account — اجرای مستقل موفق احراز نشد [verified-api]
- multi-recipient correspondence isolated PostgreSQL rejects inactive recipients, unissued numbers and foreign edits without creating records — اجرای مستقل موفق احراز نشد [verified-api]
- multi-recipient correspondence isolated PostgreSQL sends exactly once under parallel retries and exposes only the destination inbox — اجرای مستقل موفق احراز نشد [verified-api]
- multi-recipient correspondence isolated PostgreSQL stores file bytes once and exposes attachments only to letter participants — اجرای مستقل موفق احراز نشد [verified-api]
- multi-recipient correspondence isolated PostgreSQL supports recipient editing, conflicts, forwarding statuses, filtering and global hard deletion — اجرای مستقل موفق احراز نشد [verified-api]

#### internal-correspondence.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/internal-correspondence.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: CORRESPONDENCE_TEST_DATABASE_URL

- internal correspondence isolated real PostgreSQL rejects inactive recipients, unissued numbers and foreign edits without creating records — اجرای مستقل موفق احراز نشد [verified-api]
- internal correspondence isolated real PostgreSQL sends exactly once under parallel retries and exposes only the destination inbox — اجرای مستقل موفق احراز نشد [verified-api]
- internal correspondence isolated real PostgreSQL supports recipient editing, conflicts, forwarding statuses, filtering and global hard deletion — اجرای مستقل موفق احراز نشد [verified-api]

#### ledger-company.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/ledger-company.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: LEDGER_COMPANY_TEST_DATABASE_URL

- ledger company on PostgreSQL saves a company, preserves its organization FK, and rolls both records back on failure — اجرای مستقل موفق احراز نشد [verified-api]

#### ledger-person.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/ledger-person.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: LEDGER_PERSON_TEST_DATABASE_URL

- ledger person on PostgreSQL commits one protected person with typed child rows, enforces branch, version and identity on edit — اجرای مستقل موفق احراز نشد [verified-api]

#### master-data-deletion.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/master-data-deletion.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_DELETE_POSTGRES_TESTS

- safe deletion on isolated PostgreSQL 18 allows Draft deletion but retains approved currency-rate history and currency dependencies — اجرای مستقل موفق احراز نشد [verified-api]
- safe deletion on isolated PostgreSQL 18 allows only one of two concurrent deletions and only one deletion audit — اجرای مستقل موفق احراز نشد [verified-api]
- safe deletion on isolated PostgreSQL 18 blocks a bank referenced by a branch and rolls back its version claim — اجرای مستقل موفق احراز نشد [verified-api]
- safe deletion on isolated PostgreSQL 18 keeps all incoming Master Data foreign keys restrictive, including consumer FKs — اجرای مستقل موفق احراز نشد [verified-api]
- safe deletion on isolated PostgreSQL 18 physically removes an unused bank while preserving its previous audit and recording deletion — اجرای مستقل موفق احراز نشد [verified-api]
- safe deletion on isolated PostgreSQL 18 rolls back owned links when an organization is still used; removes only owned links when free — اجرای مستقل موفق احراز نشد [verified-api]
- safe deletion on isolated PostgreSQL 18 rolls back physical deletion and owned associations if audit append fails — اجرای مستقل موفق احراز نشد [verified-api]

#### master-data-demo.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/master-data-demo.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: NORA_DEMO_TEST_ENV_FILE, NORA_RUN_DEMO_POSTGRES_TESTS

- Master Data demo on isolated PostgreSQL 18 applies once, preserves existing and edited records, and never duplicates on rerun — اجرای مستقل موفق احراز نشد [verified-api]
- Master Data demo on isolated PostgreSQL 18 deactivates and reactivates every reference with audit and optimistic locking, without deleting relations — اجرای مستقل موفق احراز نشد [verified-api]
- Master Data demo on isolated PostgreSQL 18 executes both allowlisted filters for every catalog on PostgreSQL — اجرای مستقل موفق احراز نشد [verified-api]
- Master Data demo on isolated PostgreSQL 18 exposes all samples through list/detail with real relations and protected contacts, without FX or fake connections — اجرای مستقل موفق احراز نشد [verified-api]
- Master Data demo on isolated PostgreSQL 18 previews every fixture through real validation and rolls back all records and audit entries — اجرای مستقل موفق احراز نشد [verified-api]
- Master Data demo on isolated PostgreSQL 18 refreshes only untouched demo data atomically, previews safely and never overwrites subsequent user edits — اجرای مستقل موفق احراز نشد [verified-api]
- Master Data demo on isolated PostgreSQL 18 rolls back the entire batch on a collision without overwriting an existing record — اجرای مستقل موفق احراز نشد [verified-api]
- Master Data demo on isolated PostgreSQL 18 stores country order with real constraints, authorization-attributed audit and optimistic version — اجرای مستقل موفق احراز نشد [verified-api]
- Master Data demo on isolated PostgreSQL 18 verifies the manual migration inverse only in this disposable database — اجرای مستقل موفق احراز نشد [verified-api]

#### master-data-meal-service-forms.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/master-data-meal-service-forms.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: NORA_MEAL_TEST_ENV_FILE, NORA_MEAL_TEST_SEED, NORA_RUN_MEAL_POSTGRES_TESTS, NORA_TEST_POSTGRES_CONTAINER

- meal/service forms on isolated PostgreSQL 18 activation clears review and real hotel usage remains derived from links — اجرای مستقل موفق احراز نشد [verified-api]
- meal/service forms on isolated PostgreSQL 18 enforces database uniqueness and review/inactive check — اجرای مستقل موفق احراز نشد [verified-api]
- meal/service forms on isolated PostgreSQL 18 exports real status using the same review filter — اجرای مستقل موفق احراز نشد [verified-api]
- meal/service forms on isolated PostgreSQL 18 filters review versus inactive distinctly; legacy active lookup excludes review — اجرای مستقل موفق احراز نشد [verified-api]
- meal/service forms on isolated PostgreSQL 18 partial edit preserves code/meals/review; stale version cannot overwrite — اجرای مستقل موفق احراز نشد [verified-api]
- meal/service forms on isolated PostgreSQL 18 persists standard code, array, review and audit atomically — اجرای مستقل موفق احراز نشد [verified-api]
- meal/service forms on isolated PostgreSQL 18 preserves legacy codes, custom meals, inactive states and seed idempotency — اجرای مستقل موفق احراز نشد [verified-api]
- meal/service forms on isolated PostgreSQL 18 rejects unauthorized status mutation without changing content or audit — اجرای مستقل موفق احراز نشد [verified-api]

#### master-data-partner-forms.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/master-data-partner-forms.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: NORA_RUN_PARTNER_POSTGRES_TESTS, NORA_TEST_POSTGRES_CONTAINER

- partner forms on isolated PostgreSQL 18 atomically imports brokers into an editable organization without an agency role and skips retries — اجرای مستقل موفق احراز نشد [verified-api]
- partner forms on isolated PostgreSQL 18 atomically imports suppliers into an editable organization without an agency role and skips retries — اجرای مستقل موفق احراز نشد [verified-api]
- partner forms on isolated PostgreSQL 18 creates, reads, edits, clears and audits brokers without disclosing contacts — اجرای مستقل موفق احراز نشد [verified-api]
- partner forms on isolated PostgreSQL 18 enforces same-organization FK at the database layer and blocks identity transfer/deletion — اجرای مستقل موفق احراز نشد [verified-api]
- partner forms on isolated PostgreSQL 18 persists a standalone supplier and clears its protected phone on edit — اجرای مستقل موفق احراز نشد [verified-api]
- partner forms on isolated PostgreSQL 18 rejects invalid person type and supports legacy unspecified identity without guessing — اجرای مستقل موفق احراز نشد [verified-api]

#### master-data-transport-forms.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/master-data-transport-forms.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: NORA_RUN_TRANSPORT_POSTGRES_TESTS, NORA_TEST_POSTGRES_CONTAINER, NORA_TRANSPORT_TEST_ENV_FILE

- transport forms on isolated PostgreSQL 18 creates/edits/audits aircraft-types with permissions, constraints and optimistic lock — اجرای مستقل موفق احراز نشد [verified-api]
- transport forms on isolated PostgreSQL 18 creates/edits/audits airlines with permissions, constraints and optimistic lock — اجرای مستقل موفق احراز نشد [verified-api]
- transport forms on isolated PostgreSQL 18 creates/edits/audits baggage-rules with permissions, constraints and optimistic lock — اجرای مستقل موفق احراز نشد [verified-api]
- transport forms on isolated PostgreSQL 18 creates/edits/audits bus-companies with permissions, constraints and optimistic lock — اجرای مستقل موفق احراز نشد [verified-api]
- transport forms on isolated PostgreSQL 18 creates/edits/audits bus-types with permissions, constraints and optimistic lock — اجرای مستقل موفق احراز نشد [verified-api]
- transport forms on isolated PostgreSQL 18 creates/edits/audits rail-companies with permissions, constraints and optimistic lock — اجرای مستقل موفق احراز نشد [verified-api]
- transport forms on isolated PostgreSQL 18 creates/edits/audits train-types with permissions, constraints and optimistic lock — اجرای مستقل موفق احراز نشد [verified-api]
- transport forms on isolated PostgreSQL 18 persists/clears train facilities, blocks missing FK and preserves audit/legacy values — اجرای مستقل موفق احراز نشد [verified-api]
- transport forms on isolated PostgreSQL 18 rejects invalid baggage values and retains omitted validity on patch — اجرای مستقل موفق احراز نشد [verified-api]
- transport forms on isolated PostgreSQL 18 safely deletes a train type with owned facility links without deleting the facility — اجرای مستقل موفق احراز نشد [verified-api]

#### master-data-travel-reference-forms.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/master-data-travel-reference-forms.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_TRAVEL_FORM_POSTGRES_TESTS, NORA_TRAVEL_TEST_DATABASE_MODULE

- travel reference forms on isolated PostgreSQL 18 does not save either field or status without status permission — اجرای مستقل موفق احراز نشد [verified-api]
- travel reference forms on isolated PostgreSQL 18 enforces SQL integrity for expiry with fixed days — اجرای مستقل موفق احراز نشد [verified-api]
- travel reference forms on isolated PostgreSQL 18 enforces SQL integrity for maximum above limit — اجرای مستقل موفق احراز نشد [verified-api]
- travel reference forms on isolated PostgreSQL 18 enforces SQL integrity for minimum above maximum — اجرای مستقل موفق احراز نشد [verified-api]
- travel reference forms on isolated PostgreSQL 18 enforces SQL integrity for minimum below one — اجرای مستقل موفق احراز نشد [verified-api]
- travel reference forms on isolated PostgreSQL 18 enforces SQL integrity for minimum without maximum — اجرای مستقل موفق احراز نشد [verified-api]
- travel reference forms on isolated PostgreSQL 18 enforces SQL integrity for missing country — اجرای مستقل موفق احراز نشد [verified-api]
- travel reference forms on isolated PostgreSQL 18 enforces SQL integrity for negative days — اجرای مستقل موفق احراز نشد [verified-api]
- travel reference forms on isolated PostgreSQL 18 enforces SQL integrity for unknown validity mode — اجرای مستقل موفق احراز نشد [verified-api]
- travel reference forms on isolated PostgreSQL 18 preserves legacy data and defaults after every migration — اجرای مستقل موفق احراز نشد [verified-api]
- travel reference forms on isolated PostgreSQL 18 rolls back the whole edit and claimed version if writing Audit fails — اجرای مستقل موفق احراز نشد [verified-api]
- travel reference forms on isolated PostgreSQL 18 stores capacity, description and status together, auditing one version and rejecting stale edits — اجرای مستقل موفق احراز نشد [verified-api]
- travel reference forms on isolated PostgreSQL 18 switches visa validity both ways without carrying contradictory days and persists its guide — اجرای مستقل موفق احراز نشد [verified-api]

#### party-receipts.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/party-receipts.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_FINANCIAL_EVENT_POSTGRES_TESTS

- party receipts atomic PostgreSQL FIFO returns one committed batch to two concurrent retries of the same operation — اجرای مستقل موفق احراز نشد [verified-api]
- party receipts atomic PostgreSQL FIFO rolls back every payment and audit if financial capture fails mid-batch — اجرای مستقل موفق احراز نشد [verified-api]
- party receipts atomic PostgreSQL FIFO serializes concurrent operations so only one stale-preview command can allocate — اجرای مستقل موفق احراز نشد [verified-api]
- party receipts atomic PostgreSQL FIFO settles six contracts and part of seventh, keeps IRR debt, and retries without another bank receipt — اجرای مستقل موفق احراز نشد [verified-api]

#### password-change.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/password-change.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_PASSWORD_POSTGRES_TESTS

- password change on isolated PostgreSQL accepts a four-character numeric self-service password and permits the next login — اجرای مستقل موفق احراز نشد [verified-api]
- password change on isolated PostgreSQL administrator reset revokes target access/refresh, keeps administrator session and allows only the new credential — اجرای مستقل موفق احراز نشد [verified-api]
- password change on isolated PostgreSQL administrator reset rolls back credentials and session revocation when audit fails — اجرای مستقل موفق احراز نشد [verified-api]
- password change on isolated PostgreSQL allows only one concurrent password change from the same session — اجرای مستقل موفق احراز نشد [verified-api]
- password change on isolated PostgreSQL changes only the current user, revokes every session, rejects old login and retains secret-free audit — اجرای مستقل موفق احراز نشد [verified-api]
- password change on isolated PostgreSQL commits failure counts, limits repeated guesses and preserves the hash — اجرای مستقل موفق احراز نشد [verified-api]
- password change on isolated PostgreSQL produces browser-compatible V1 sessions for login and rotation — اجرای مستقل موفق احراز نشد [verified-api]
- password change on isolated PostgreSQL rejects an old-password login paused before password change committed — اجرای مستقل موفق احراز نشد [verified-api]
- password change on isolated PostgreSQL rejects refresh paused before password change committed — اجرای مستقل موفق احراز نشد [verified-api]
- password change on isolated PostgreSQL rejects short/same passwords and wrong-user or revoked sessions — اجرای مستقل موفق احراز نشد [verified-api]
- password change on isolated PostgreSQL rolls back password and revocation if audit fails — اجرای مستقل موفق احراز نشد [verified-api]

#### reporting-export-queue.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/reporting-export-queue.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_REPORTING_EXPORT_QUEUE_POSTGRES_TESTS

- Reporting export queue on isolated PostgreSQL persists a single claim, fences stale workers and publishes run and artifact together — اجرای مستقل موفق احراز نشد [verified-api]
- Reporting export queue on isolated PostgreSQL returns only distinct dashboard labels inside the fact scope — اجرای مستقل موفق احراز نشد [verified-api]

#### reservation-note-mail.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/reservation-note-mail.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: RESERVATION_MAIL_TEST_DATABASE_URL

- reservation note outbox on dedicated PostgreSQL bounds explicit temporary SMTP rejection retries to five attempts — اجرای مستقل موفق احراز نشد [verified-api]
- reservation note outbox on dedicated PostgreSQL claims once across API replicas and commits acceptance with one recipient notification — اجرای مستقل موفق احراز نشد [verified-api]
- reservation note outbox on dedicated PostgreSQL does not send a queued note after cancellation — اجرای مستقل موفق احراز نشد [verified-api]
- reservation note outbox on dedicated PostgreSQL does not send under a changed company identity — اجرای مستقل موفق احراز نشد [verified-api]
- reservation note outbox on dedicated PostgreSQL enforces revision/contact foreign keys and one email per command revision — اجرای مستقل موفق احراز نشد [verified-api]
- reservation note outbox on dedicated PostgreSQL never auto-resubmits an uncertain DATA result — اجرای مستقل موفق احراز نشد [verified-api]
- reservation note outbox on dedicated PostgreSQL rolls back the revision and email together on transaction failure — اجرای مستقل موفق احراز نشد [verified-api]
- reservation note outbox on dedicated PostgreSQL surfaces a crashed claim as unknown without resending — اجرای مستقل موفق احراز نشد [verified-api]

#### sales-contract-number.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/sales-contract-number.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: DATABASE_URL, NORA_RUN_SALES_NUMBER_POSTGRES_TESTS

- rollback-safe contract numbering on PostgreSQL allows the last six-digit number then fails without wrapping or inserting a contract — اجرای مستقل موفق احراز نشد [verified-api]
- rollback-safe contract numbering on PostgreSQL commits concurrent unique numbers without gaps under Serializable contention — اجرای مستقل موفق احراز نشد [verified-api]
- rollback-safe contract numbering on PostgreSQL preserves imported numbers and does not reuse the old sequence high-water mark — اجرای مستقل موفق احراز نشد [verified-api]
- rollback-safe contract numbering on PostgreSQL rolls back both allocated number and inserted contract on a later failure — اجرای مستقل موفق احراز نشد [verified-api]

#### terminal-form.postgres.spec.ts

[فایل مجموعه](../../apps/api/test/terminal-form.postgres.spec.ts) · در اجرای گستردهٔ فهرست‌شده این مورد اجرا نشد. شرط هر مجموعه در فایل پیوندشده قابل بررسی است. نتیجه اجرای مستقل در صورت وجود مقابل هر نام درج شده است. متغیرهای مرتبط: NORA_RUN_TERMINAL_POSTGRES_TESTS, NORA_TERMINAL_TEST_CLIENT, NORA_TERMINAL_TEST_SEED, NORA_TEST_POSTGRES_CONTAINER

- terminal form on isolated PostgreSQL 18 accepts overnight hours and optional-field clearing with actual SQL constraints — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 database rejects invalid direct writes: "closesAt" = '06:00' — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 database rejects invalid direct writes: "closesAt" = '24:01' — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 database rejects invalid direct writes: "closesAt" = NULL — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 database rejects invalid direct writes: "gateCount" = -1 — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 database rejects invalid direct writes: "gateCount" = 2147483648 — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 database rejects invalid direct writes: "isUnderMaintenance" = true, "isActive" = true — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 database rejects invalid direct writes: "opensAt" = '06:60' — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 database rejects invalid direct writes: "opensAt" = '24:00' — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 database rejects invalid direct writes: "opensAt" = NULL — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 database rejects invalid direct writes: "operatingHoursMode" = 'ALL_DAY' — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 database rejects invalid direct writes: "operatingHoursMode" = 'INVALID' — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 database rejects invalid direct writes: "operatingHoursMode" = NULL — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 preserves existing terminals through migration and a second seed without inventing metadata — اجرای مستقل موفق احراز نشد [verified-api]
- terminal form on isolated PostgreSQL 18 round-trips new fields, derived airport metadata, partial patches, status and audit — اجرای مستقل موفق احراز نشد [verified-api]

#### data-atlas.spec.ts

[فایل مجموعه](../../apps/web/src/modules/assistant/data-atlas.spec.ts) · کنترل جداگانه دارایی‌های تولیدشده دستیار؛ شکست آماده‌سازی یا drift هم در اجرای وسیع گزارش شده است.

- rebuilds the physical and product source inventory offline without drift — اجرای مستقل موفق احراز نشد [verified-web, web]

#### workflow-coverage.spec.ts

[فایل مجموعه](../../apps/web/src/modules/assistant/workflow-coverage.spec.ts) · کنترل جداگانه دارایی‌های تولیدشده دستیار؛ شکست آماده‌سازی یا drift هم در اجرای وسیع گزارش شده است.

- checks the ERP workflow coverage inventory and acceptance gates against current sources — اجرای مستقل موفق احراز نشد [verified-web, web]

#### dashboard.spec.ts

[فایل مجموعه](../../apps/web/src/modules/dashboard/model/dashboard.spec.ts) · اجرای اختیاری، ابزار یا fixture محلی؛ اثر پذیرش به همین مسیر محدود است.

- dashboard permission and data states keeps UI implementation details in a dedicated component test suite — اجرای مستقل موفق احراز نشد [verified-web, web]

#### finance-pdf.spec.ts

[فایل مجموعه](../../apps/web/src/modules/finance/server/finance-pdf.spec.ts) · نیازمند fixture، مرورگر یا runtime اختصاصی همان مجموعه؛ پذیرش آن بخش مستقل است. متغیرهای مرتبط: NORA_RUN_FINANCE_PDF_QA

- Finance printable Persian receipt renders a genuine PDF with the installed headless browser — موفق (finweb) [verified-web]

#### organization-xlsx.local.spec.ts

[فایل مجموعه](../../apps/web/src/modules/organizations/model/organization-xlsx.local.spec.ts) · اجرای اختیاری، ابزار یا fixture محلی؛ اثر پذیرش به همین مسیر محدود است. متغیرهای مرتبط: AGENCY_WORKBOOK_PATH

- reads the supplied workbook without following hyperlinks — اجرای مستقل موفق احراز نشد [verified-web, web]

#### shared-hotel-supplier-form.spec.tsx

[فایل مجموعه](../../apps/web/src/modules/reservations/model/shared-hotel-supplier-form.spec.tsx) · اجرای اختیاری، ابزار یا fixture محلی؛ اثر پذیرش به همین مسیر محدود است. متغیرهای مرتبط: SHARED_SUPPLIER_PDF_SMOKE

- renders the consolidated shared-broker PDF for visual review — اجرای مستقل موفق احراز نشد [verified-web, web]

#### reservation-pdf-runtime.spec.ts

[فایل مجموعه](../../apps/web/src/modules/reservations/server/reservation-pdf-runtime.spec.ts) · نیازمند fixture، مرورگر یا runtime اختصاصی همان مجموعه؛ پذیرش آن بخش مستقل است. متغیرهای مرتبط: RESERVATION_PDF_RUNTIME_SMOKE, SALES_PDF_NAZANIN_PATH

- renders six synthetic passengers on one actual A4 page without a configured font path — اجرای مستقل موفق احراز نشد [verified-web, web]

#### ticket-latin-font.spec.ts

[فایل مجموعه](../../apps/web/src/modules/reservations/server/ticket-latin-font.spec.ts) · نیازمند fixture، مرورگر یا runtime اختصاصی همان مجموعه؛ پذیرش آن بخش مستقل است. متغیرهای مرتبط: TICKET_LATIN_QA_DIR, TICKET_PDF_RUNTIME_SMOKE

- renders a synthetic ticket PDF with English numerals and arrival/departure headings — اجرای مستقل موفق احراز نشد [verified-web, web]

#### ticket-pdf-runtime.spec.ts

[فایل مجموعه](../../apps/web/src/modules/reservations/server/ticket-pdf-runtime.spec.ts) · نیازمند fixture، مرورگر یا runtime اختصاصی همان مجموعه؛ پذیرش آن بخش مستقل است. متغیرهای مرتبط: TICKET_PDF_RUNTIME_SMOKE

- ticket PDF runtime discovery renders a real PDF with the repository brand asset — اجرای مستقل موفق احراز نشد [verified-web, web]

#### voucher-continuity-runtime.spec.ts

[فایل مجموعه](../../apps/web/src/modules/reservations/server/voucher-continuity-runtime.spec.ts) · نیازمند fixture، مرورگر یا runtime اختصاصی همان مجموعه؛ پذیرش آن بخش مستقل است. متغیرهای مرتبط: VOUCHER_CONTINUITY_SMOKE, VOUCHER_PDF_PYTHON

- prints consecutive passenger rows over real PDF pages without repeating hotel sections — اجرای مستقل موفق احراز نشد [verified-web, web]

#### contract-pdf-runtime.spec.ts

[فایل مجموعه](../../apps/web/src/modules/sales/server/contract-pdf-runtime.spec.ts) · نیازمند fixture، مرورگر یا runtime اختصاصی همان مجموعه؛ پذیرش آن بخش مستقل است. متغیرهای مرتبط: CONTRACT_PDF_QA_OUTPUT, CONTRACT_PDF_RUNTIME_SMOKE

- contract PDF runtime renders actual PDF bytes with the installed local runtime — اجرای مستقل موفق احراز نشد [verified-web, web]

#### issued-pdf.spec.ts

[فایل مجموعه](../../apps/web/src/modules/ticket-catalog/server/issued-pdf.spec.ts) · نیازمند fixture، مرورگر یا runtime اختصاصی همان مجموعه؛ پذیرش آن بخش مستقل است. متغیرهای مرتبط: ISSUED_PDF_RUNTIME_SMOKE

- renders a real PDF from server report data — اجرای مستقل موفق احراز نشد [verified-web, web]
