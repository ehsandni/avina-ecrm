# معماری Nora Airline CRM

### رسید مهمان و تخصیص به قرارداد در مرحلهٔ چهارم

اتصال سایت نیایش، تأیید امضاشده سامان را در `WebsiteContractPayment` ثبت می‌کند. داده‌های رسید شامل مبلغ ریالی، زمان، پایانه، مراجع تراکنش، نام و شماره قرارداد اعلامی است. برای دریافت‌های جدید متن امضاشده، امضا و حساب مقصد نیز نگهداری می‌شوند. مسیر عمومی دسترسی جست‌وجوی قرارداد ندارد. اثبات ارتباط سفارش و مشتری همچنان دریافت آنلاین عادی را از مسیر فروش عبور می‌دهد. هر دو مسیر برای یک شناسه بانکی مشترک، پیش از ایجاد اثر، مالکیت آن را کنترل می‌کنند.

کارتابل `/finance/guest-receipts` از همان رسید اصلی می‌خواند و جمع تسویه‌های بانکی تأییدشده و جمع تخصیص‌های قرارداد را جدا محاسبه می‌کند. ثبت مالی با کلید عملیات، مبلغ آزاد مشاهده‌شده، تأیید بررسی مدرک، علت تصمیم و نسخه قرارداد انجام می‌شود. مدرک تکمیلی باید نسخه پاک و مرتبط با همین رسید باشد. `SalesReceiptAllocation` تنها یک مبدأ دارد. برای مبدأ مهمان به دفتر، مشتری و قرارداد واقعی متصل می‌شود. محاسبه مانده و وضعیت تسویه از سرویس موجود فروش می‌گذرد.

موتور روزانه برای `GUEST_GATEWAY_RECEIPT` از حساب واسط درگاه به وجوه شناسایی‌نشده و برای `GUEST_RECEIPT_ALLOCATION` از همان حساب و تفصیلی وجوه شناسایی‌نشده به تفصیلی مشتری آرتیکل می‌سازد. هر مبدأ تنها یک اثر دارد. ثبت دوم به مبنای قطعی ثبت اول وابسته است. تسویه واقعی بانک در `GATEWAY_SETTLEMENT` باقی می‌ماند. نبود نگاشت، دوره یا مبنای قطعی، دلیل ساخت حساب یا سند حدسی نیست. پس از تکمیل تنظیمات، مالی می‌تواند ثبت حسابداری همان رسید را در کارتابل بررسی کند یا اثر خطادار را از کارتابل ثبت روزانه مجدداً بررسی کند.

وضعیت: معماری ثبت‌شده در مخزن، با بخش‌های هدف جداگانه

سبک: Modular Monolith + Monorepo، API-first، event-assisted

## محرک‌های معماری

- تراکنش اتمیک میان سفارش، خرید و ثبت مالی بدون پیچیدگی microservice زودهنگام
- توسعه هم‌زمان Full-Stack دو کامپیوتر با مرز ماژول، داده و قفل فایل مشترک روشن
- اتصال چند Provider ناسازگار از طریق Anti-corruption Layer
- حفظ پرداخت تاییدشده هنگام شکست booking/issue و پشتیبانی از جبران
- گزارش دقیق با grain کنترل‌شده و traceability کامل
- حداقل ۳۰ کارمند با قابلیت رشد، نه معماری توزیع‌شده بدون نیاز واقعی

## اجزای پیاده‌شده

- رابط کارکنان در `apps/web` با Next.js اجرا می‌شود و به API در `apps/api` با NestJS متصل است.
- PostgreSQL منبع دادهٔ عملیاتی است. Prisma schema و migrationهای نسخه‌دار در `packages/database/prisma` قرار دارند.
- `packages/contracts` علاوه بر DTOها، تعریف منابع و بعضی محاسبات مشترک Web و API را دارد. تفکیک این مسئولیت‌ها بخشی از کار معماری باقی‌مانده است.
- `apps/worker` فرایند مستقل تلفنی دارد. اسکن Documents می‌تواند در API یا فرایند اسکن جدا اجرا شود. رندر خروجی Reporting در thread جداست و درخواست HTTP منتظر نتیجه می‌ماند.
- مسیر معمول فایل‌های Documents از ذخیره‌سازی رمزگذاری‌شده روی فایل‌سیستم تنظیم‌شده استفاده می‌کند. Compose توسعه Redis و MinIO را فراهم می‌کند. وجود آن‌ها در Compose به معنای استفادهٔ همهٔ ماژول‌ها از صف یا Object Storage نیست.

## نمای Context هدف

```mermaid
flowchart LR
  Staff[Staff Browser] --> Web[Next.js Web]
  Site1[Website 1] --> Booking[Central Booking API]
  Site2[Website 2] --> Booking
  Web --> API[NestJS API]
  Booking --> API
  API --> PG[(PostgreSQL)]
  API --> Redis[(Redis)]
  API --> Object[(MinIO / S3)]
  API --> Queue[BullMQ]
  Worker[Worker] --> Queue
  Worker --> PG
  Worker --> Object
  API --> Providers[Travel Providers]
  API --> Gateways[Payment Gateways]
  Worker --> Messaging[SMS / Email]
  Worker --> Accounting[Accounting Connector]
```

## اجزای Monorepo هدف

```text
apps/web      Persian RTL staff UI; no direct database/provider access
apps/api      REST/Booking API, auth, orchestration, synchronous domain logic
apps/worker   Queue consumers: issue/retry/webhook/export/notification/sync
packages/contracts OpenAPI-derived/shared DTO and event contracts
packages/config validated environment/config packages
packages/database Prisma schema/client, immutable migrations after approval
packages/eslint-config shared flat ESLint configuration
packages/typescript-config shared strict TypeScript presets
infrastructure local compose, nginx and deployment assets
tests         cross-application contract, E2E and smoke suites
```

## معماری داخلی Backend

پیاده‌سازی فعلی برای همهٔ دامنه‌ها شکل یکسانی ندارد. ماژول‌های NestJS معمولاً controller،
service و در برخی دامنه‌ها repository و توابع مستقل دامنه دارند. منطق چند دامنه هنوز
در serviceهای بزرگ متمرکز است. تفکیک زیر جهت بازآرایی تدریجی است.

- Domain: قواعد و داده‌های دامنه، مستقل از Nest و Prisma
- Application: use case، مرز تراکنش و سیاست دسترسی
- Infrastructure: پیاده‌سازی repository، Provider، صف و ذخیره‌سازی
- Presentation: controller، اعتبارسنجی ورودی، guard و OpenAPI

مالکیت داده طبق `MODULE_BOUNDARIES.md` است. ماژول مصرف‌کننده باید از قرارداد عمومی
ماژول مالک استفاده کند. یک transaction هماهنگ‌کننده می‌تواند فرمان‌های عمومی چند
ماژول را اتمیک کند و قواعد هر داده در ماژول مالک باقی می‌ماند. آزمون
`apps/api/test/module-boundaries.spec.ts` وابستگی مستقیم به repository خصوصی را در
زیرپوشه‌های API کنترل می‌کند و استثناهای ترکیب ماژول‌ها را صریح ثبت می‌کند. تشخیص
query مستقیم روی جدول ماژول دیگر و import با مسیر محاسبه‌شده در پوشش این آزمون نیست.

## ماژول‌ها

ماژول‌های محصول: Dashboard، Customers، Customer Affairs، Sales Contracts، Ticket Catalog،
Reservation Operations، Procurement، Finance/Treasury، Marketing، B2B، Human Resources،
Tasks/Automation، Documents، Reporting/Exports، Integrations، IAM، Master Data و Settings.
IAM و Settings در UI زیر منوی واحد «مدیریت سیستم» نمایش داده می‌شوند، ولی مرز Backend
مستقل دارند. سرویس‌های افقی: Audit، Notification، Idempotency و Observability.

فروش مالک قرارداد و تخصیص customer/passenger به service item است؛ Ticket Catalog فقط
محصول/قیمت/ظرفیت بلیت را تعریف می‌کند؛ Reservation Operations snapshot تاییدشده فروش
را اجرا و بلیت/واچر/بیمه و Manifest را صادر می‌کند. شرح قطعی در
[TRAVEL_WORKFLOW_ARCHITECTURE.md](TRAVEL_WORKFLOW_ARCHITECTURE.md) و مالکیت داده در
`MODULE_BOUNDARIES.md` است.

Human Resources مالک Employee و lifecycle استخدام است. Employee به Customer یا Passenger
تبدیل یا در آن‌ها ادغام نمی‌شود؛ ارتباط اختیاری با IAM User فقط reference حساب ورود است.
Finance نیز فقط قرارداد کنترل‌شده ورودی پرداخت حقوق را مصرف می‌کند و به جدول یا داده حساس
HR دسترسی مستقیم ندارد.

## مدل مالکیت توسعه

PC-A و PC-B هر دو Full-Stack هستند و همه لایه‌های ماژول‌های تحت مالکیت خود را توسعه
می‌دهند. فقط Migration، Dependency/Lockfile، فایل‌های مرکزی و قراردادهای cross-module
نیازمند رزرو و هماهنگی قبلی هستند. نگاشت نهایی و قواعد قفل در
[MODULE_OWNERSHIP.md](MODULE_OWNERSHIP.md) ثبت شده است.

## قواعد consistency و الگوی اجرای هدف

- عملیات حیاتی در یک request و transaction پایگاه داده، strong consistency دارند.
- side effect بیرونی با Outbox ثبت و Worker تحویل می‌دهد؛ inbox/idempotency جلوی تکرار
  webhook/command را می‌گیرد.
- Queue پیام را at-least-once تحویل می‌دهد؛ handlerها باید idempotent باشند.
- cache هرگز source of truth نیست و invalidation/TTL صریح دارد.
- state transitionهای رزرو/پرداخت/صدور با optimistic version و history ثبت می‌شوند.

### جریان فروش دستی و اجرای سفر

```mermaid
sequenceDiagram
  participant C as Customer Affairs
  participant S as Sales Contracts
  participant R as Reservation Operations
  participant P as Procurement
  participant F as Finance
  participant D as Documents
  C->>S: qualified request
  S->>R: availability/hold request + proposed services
  R-->>S: availability, price validity, hold
  S->>S: assign passengers/services + activate contract
  par execution
    S->>R: immutable execution snapshot
    S->>F: financial case + payment terms
  end
  R->>P: purchase request(contract/service/supplier, negotiated price)
  P-->>F: approved purchase/payable source
  R->>D: issued ticket/voucher/policy + version
  F-->>S: financial release authorized
  S->>D: deliver released document to passenger
```

صدور عملیاتی، release مالی و delivery سه state مستقل هستند. رزرواسیون قرارداد یا
تخصیص مسافر را ویرایش نمی‌کند؛ نقص ورودی با correction request به فروش برمی‌گردد.

### جریان هدف رزرو آنلاین

```mermaid
sequenceDiagram
  participant W as Website
  participant A as Booking API
  participant P as Provider Adapter
  participant G as Payment Gateway
  participant Q as Worker/Queue
  W->>A: Search
  A->>P: normalized search/check
  P-->>A: normalized offers
  W->>A: Create order (Idempotency-Key)
  A->>P: price/availability recheck
  A->>G: create payment intent
  G-->>A: verified payment callback
  A->>A: record payment + ISSUE_PENDING + outbox
  A-->>W: accepted/current status
  Q->>P: book/confirm/issue idempotently
  alt issue succeeds
    P-->>Q: official reference/document data
    Q->>A: ISSUED + document + journals
  else issue fails
    P-->>Q: retryable/final error
    Q->>A: ISSUE_PENDING/FAILED + urgent task + alert
  end
```

Payment verification و ثبت آن قبل از queue اتمیک است. شکست Provider payment را حذف
نمی‌کند؛ retry محدود، manual follow-up یا refund با workflow مجزا انجام می‌شود.

## Legal Entity output boundary

Legal Entity فقط هویت issuer و Branding را مالک است و داده عملیاتی را scope نمی‌کند. تغییر
Context با `expectedVersion` اجباری و claim اتمیک انجام می‌شود؛ نسخه مجازی اولیه صفر است.
صدور سند فقط در Context مشخص مجاز است. `DocumentTemplatePolicyPort` داخلی، template/type/
version و الزام سربرگ را از منبع trusted resolve می‌کند؛ Adapter پیش‌فرض تا اتصال واقعی
Documents fail-closed است. Issue/Reissue به Branding Version append-only با FK مرکب متصل و
همراه policy provenance و Audit در transaction ثبت می‌شوند؛ `ALL` هیچ سند ترکیبی تولید نمی‌کند.

## قواعد داده و ذخیره‌سازی هدف

- PostgreSQL: همه داده پایدار، audit metadata، status history و reporting views
- Redis: cache کوتاه search، distributed lock، rate limit و BullMQ state
- Object Storage: binary؛ PostgreSQL فقط metadata، checksum، version و access policy
- مبلغ: Decimal + ISO currency؛ FX snapshot و rounding policy روی سند/transaction
- زمان: UTC؛ timezone/شمسی در boundary UI
- موجودی: query/materialized reporting از journal lines posted، نه فیلد قابل ویرایش

ERD و قواعد در `DATA_MODEL.md` و Data Dictionary در `DATA_DICTIONARY.md` است.

## API

REST versioned با JSON، OpenAPI، validation در boundary، error envelope ثابت، cursor/page
pagination متناسب با مورد، correlation ID و idempotency برای commandهای تکرارپذیر.
سایت‌ها Client Credential/Scope و rate limit مستقل دارند. جزئیات در `API_CONVENTIONS.md`.

## Security

JWT کوتاه‌عمر، refresh rotation/reuse detection، 2FA-ready، RBAC با scope سازمان/شعبه،
deny-by-default، encryption برای PII حساس، secret manager/environment injection، signed
URL کوتاه و audit append-only منطقی. اطلاعات کارت/CVV هرگز وارد سیستم نمی‌شود. جزئیات
در `SECURITY.md`.

## Reporting

Operational tables برای UI تراکنشی و approved views برای KPI/گزارش. Viewها grain صریح
دارند و measureهای contract/payment پیش از join با passenger/segment aggregate می‌شوند.
در مسیر فعلی، API دادهٔ مجاز را می‌خواند و thread جدا خروجی CSV، XLSX یا PDF را
می‌سازد. درخواست تا ذخیرهٔ خروجی باز می‌ماند. سقف هم‌زمانی و مهلت رندر در هر فرایند
اعمال می‌شوند. صف پایدار خروجی و خواندن تدریجی ردیف‌ها در برنامهٔ آینده‌اند.
`REPORTING.md` مرجع دامنه است.

## اهداف Observability و قابلیت عملیات

- structured JSON log با `traceId`, `requestId`, `userId/clientId`, `module`, `operation`
  و redaction؛ PII/secret در log ممنوع
- metrics: latency/error/throughput، queue lag، provider health، payment/issue mismatch
- tracing برای API → queue → Provider، Sentry برای exception و release correlation
- health: liveness جدا از readiness؛ readiness وابسته به PG/Redis و dependency critical
- audit با actor، action، entity، before/after redacted، reason، IP و timestamp

## استقرار

Compose توسعه و دروازه‌های GitHub در [DEPLOYMENT.md](DEPLOYMENT.md) مستند شده‌اند.
توپولوژی هدف و قواعد انتشار همان‌جا جدا از تنظیمات فعلی مخزن آمده‌اند.

## الزامات کیفی اولیه

- دسترس‌پذیری هدف و RPO/RTO هنوز تصمیم باز است.
- APIهای خواندنی معمول هدف p95 زیر 500ms بدون Provider؛ search بیرونی SLA جدا دارد.
- هر عملیات حساس trace/audit و هر dependency بیرونی timeout دارد.
- Accessibility پایه، RTL، keyboard navigation و stateهای Loading/Empty/Error/Permission.
- توسعه ابتدا modular monolith؛ extraction فقط با evidence مانند scale/failure/team boundary.

## ریسک‌های معماری

- ابهام مالی/مالیاتی می‌تواند schema و journal mapping را تغییر دهد.
- capability و reliability Providerها متفاوت است؛ contract نباید توانایی غیرواقعی فرض کند.
- گزارش grain اشتباه می‌تواند مبلغ را چندبرابر نشان دهد؛ view review اجباری است.
- PII مدارک هویتی retention و data residency تایید نشده است.
- توسعه دوکامپیوتری بدون reservation فایل/migration ریسک تعارض دارد؛ workflow اجباری است.

## Executive assistant boundary — EXECUTIVE-ASSISTANT-1011

The assistant UI is integrated at /assistant as the final direct main-menu link.
Its read backend is an independent Node 24 process in services/assistant; the
ERP remains a modular monolith. Next /api/assistant/executive is transport only.
The separate service revalidates the ERP user's active identity and uses fixed
authenticated Workbench GET APIs. The owner extended the shared SELF assistant
to all authenticated users on 2026-10-11; source data permissions remain mandatory.
No database or broad service
account access, LLM, external news, SQL or business writes are enabled.

Personal data has SELF scope; it must not be presented as company-wide data or
as a forecast. Six executive views preserve the reference information coverage
with explicit missing-source states. Deployment, retained audit, data-provider
policy, company-scoped source contracts and evaluated forecasts remain gates.
See docs/tasks/EXECUTIVE-ASSISTANT-1011.md and services/assistant/README.md.

## مرجع معماری مالی شش‌مرحله‌ای

مبنای کدینگ، رابطهٔ شرکت تجاری و دفتر، سطوح حساب، منبع آرتیکل و تحویل اسناد عملیاتی در [گزارش مرحلهٔ اول مالی](tasks/FIN-FOUNDATION-01.md) ثبت شده است.
