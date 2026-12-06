# راهنمای اطلاعات پایه

<!-- nora-catalogue {"label":"اطلاعات پایه","choose":"نام بخش و کد دقیق رکورد مرجع را مشخص کنید.","ambiguous":"نتیجه یکتا یا کامل نیست. کد دقیق و بخش مرجع را در پنل بررسی کنید.","missing":"رکورد منطبق در محدوده مجاز پیدا نشد.","login":"نشست معتبر نیست؛ دوباره وارد شوید.","denied":"دسترسی مشاهده این مرجع وجود ندارد.","failed":"دریافت اطلاعات پایه ناموفق بود. دوباره تلاش کنید.","protected":"برای بررسی این مورد، همان بخش را در پنل باز کنید و کنترل دسترسی آن را دنبال کنید.","active":"فعال","inactive":"غیرفعال","common":"بخش مربوط را باز کنید، با کد یا نام جست‌وجو کنید و فیلتر وضعیت، تاریخ، ترتیب و صفحه‌بندی موجود را بررسی کنید. ثبت و ویرایش به مجوز مربوط وابسته است. برای تعارض نسخه، آخرین رکورد را دریافت کنید. اگر ذخیره نامطمئن بود، قبل از تکرار با کد جست‌وجو کنید. اگر حذف به‌دلیل وابستگی ممکن نیست، وابستگی را بررسی کنید و فقط در صورت مجوز و وجود اقدام مناسب، وضعیت را تغییر دهید."} -->

<a id="currencies"></a>

## ارز

<!-- nora-guide {"id":"currencies","href":"/master-data/finance","pattern":"ارز|کد ارز","related":["master-data/exchange-rates"]} -->

### مراحل

1. کد ارز، نام و وضعیت ارز را در فهرست ارزها بررسی کنید. برای مشاهده یا اصلاح نرخ، تاریخچه یا گردش تأیید نرخ همان ارز را باز کنید.

### راهنماهای مرتبط

- [نرخ ارز](#exchange-rates)

<a id="exchange-rates"></a>

## نرخ ارز

<!-- nora-guide {"id":"exchange-rates","href":"/master-data/finance","pattern":"نرخ ارز|نرخ دلار|نرخ یورو|تاریخچه نرخ|تأیید نرخ|تایید نرخ","related":[]} -->

### مراحل

1. ارز و بازه تاریخچه را انتخاب کنید. برای ثبت درخواست نرخ، نرخ و زمان اثر را بررسی کنید. گردش تأیید وضعیت در انتظار، رد و تأیید را نشان می‌دهد. تأیید یا رد با دلیل و مجوز مستقل انجام می‌شود. نرخ آینده را با نرخ مؤثر امروز یکی نگیرید و تاریخچه خالی را صفر فرض نکنید.

<a id="banks"></a>

## بانک

<!-- nora-guide {"id":"banks","href":"/master-data/finance","pattern":"بانک|لوگوی بانک","related":[]} -->

### مراحل

1. بانک مرجع را در بانک‌ها پیدا کنید. پروفایل و مشخصات بانک را بررسی کنید. برای حساب بانکی شرکت از مسیر مالی استفاده کنید.

<a id="bank-branches"></a>

## شعبه بانک

<!-- nora-guide {"id":"bank-branches","href":"/master-data/finance","pattern":"شعبه بانک|شعب بانک","related":[]} -->

### مراحل

1. در نمای بانک‌ها، بانک مربوط و سپس شعبه را بررسی کنید. هنگام ثبت، بانک مرجع و کد شعبه را تطبیق دهید.

<a id="payment-methods"></a>

## روش پرداخت

<!-- nora-guide {"id":"payment-methods","href":"/master-data/finance","pattern":"روش پرداخت|شیوه پرداخت","related":[]} -->

### مراحل

1. در روش پرداخت، کد، عنوان و وضعیت روش مرجع را بررسی کنید. ثبت روش مرجع پرداخت یک تراکنش را تسویه نمی‌کند.

<a id="countries"></a>

## کشور

<!-- nora-guide {"id":"countries","href":"/master-data/geography","pattern":"کشور|iso","related":[],"terms":["تعریف کشور"]} -->

### مراحل

1. در جغرافیا، کشور را با کد ISO یا نام پیدا کنید. کد و وضعیت مرجع را پیش از ثبت یا انتخاب در فرم وابسته بررسی کنید.

### مرجع

[sections.ts](../../../apps/web/src/modules/master-data/model/sections.ts)

[catalog.ts](../../../apps/web/src/modules/master-data/model/catalog.ts)

<a id="regions"></a>

## استان

<!-- nora-guide {"id":"regions","href":"/master-data/geography","pattern":"استان|ناحیه","related":[]} -->

### مراحل

1. در نمای شهرها و استان‌ها، کشور را مشخص و استان یا ناحیه را در همان محدوده بررسی کنید.

<a id="cities"></a>

## شهر

<!-- nora-guide {"id":"cities","href":"/master-data/geography","pattern":"شهر","related":[]} -->

### مراحل

1. در نمای شهرها و استان‌ها ابتدا کشور، سپس استان و شهر را بررسی کنید. کشور یا استان نامرتبط و مرجع غیرفعال می‌تواند انتخاب شهر را محدود کند.

<a id="airports"></a>

## فرودگاه

<!-- nora-guide {"id":"airports","href":"/master-data/geography","pattern":"فرودگاه|iata|icao","related":[]} -->

### مراحل

1. فرودگاه را با کد، کشور و شهر تطبیق دهید. کدهای IATA و ICAO، منطقه زمانی و مختصات را طبق فرم بررسی کنید.

<a id="rail-terminals"></a>

## ترمینال

<!-- nora-guide {"id":"rail-terminals","href":"/master-data/geography","pattern":"ترمینال|ایستگاه","related":[]} -->

### مراحل

1. در بخش جغرافیا، نمای ترمینال مربوط را باز کنید و شهر، مرجع بالادستی و وضعیت را مطابق فرم بررسی کنید.

<a id="organizations"></a>

## سازمان

<!-- nora-guide {"id":"organizations","href":"/master-data/organizations-suppliers","pattern":"سازمان|تامین کننده|همکاری","related":[]} -->

### مراحل

1. در سازمان‌ها و همکاران، سازمان یا تأمین‌کننده را پیدا کنید. وضعیت همکاری و مشخصات ثبت‌شده را بررسی کنید. قبل از ثبت دوباره، موارد مشابه را با کد یا نام جست‌وجو کنید.

<a id="brokers"></a>

## کارگزار

<!-- nora-guide {"id":"brokers","href":"/master-data/organizations-suppliers","pattern":"کارگزار","related":[]} -->

### مراحل

1. در نمای کارگزاران، مشخصات مرجع، دامنه همکاری و وضعیت را بررسی کنید. اگر بارگذاری لوگو خطا داد، نتیجه ثبت رکورد را جدا بررسی کنید.

<a id="travel-services"></a>

## خدمات سفر

<!-- nora-guide {"id":"travel-services","href":"/master-data/organizations-suppliers","pattern":"خدمات سفر|خدمت سازمان","related":[]} -->

### مراحل

1. خدمات سفر مرتبط را از نمای سازمان و همکاران بررسی کنید. ارتباط با سازمان یا کارگزار و وضعیت مرجع را تطبیق دهید.

<a id="organization-contacts"></a>

## تماس سازمان

<!-- nora-guide {"id":"organization-contacts","href":"/master-data/organizations-suppliers","pattern":"تماس سازمان|شماره کارگزار","related":[]} -->

### مراحل

1. تماس سازمان را از نمای همان سازمان بررسی کنید. برای نمایش مقدار کامل، مجوز و کنترل نمایش در خود پنل را دنبال کنید.

<a id="hotels"></a>

## هتل

<!-- nora-guide {"id":"hotels","href":"/master-data/accommodation","pattern":"هتل|ورود فایل هتل|تصویر هتل","related":["master-data/hotel-rates"],"terms":["تعریف هتل"]} -->

### مراحل

1. در اقامت، هتل را با شهر و نام یا کد پیدا کنید. کشور، شهر، پروفایل، فروش‌پذیری و تصاویر را کنترل کنید. برای ورود فایل، از قالب و ابزار همان نما استفاده کنید و خطای ساختار، تکرار و نتیجه جزئی را قبل از ارسال دوباره بررسی کنید.
2. هنگام افزودن تصویر هتل، عکس اصلی و گالری را جدا بررسی کنید. پس از رسیدن گالری به شش تصویر، برای افزودن عکس دیگر باید یک تصویر موجود را از گالری بردارید؛ کنترل عکس اصلی جداست.

### مرجع

[sections.ts](../../../apps/web/src/modules/master-data/model/sections.ts)

[hotel-images.tsx](../../../apps/web/src/modules/master-data/components/hotel-images.tsx)

[hotel-import-panel.tsx](../../../apps/web/src/modules/master-data/components/hotel-import-panel.tsx)

### راهنماهای مرتبط

- [نرخ پایه هتل](#hotel-rates)

<a id="hotel-chains"></a>

## زنجیره هتل

<!-- nora-guide {"id":"hotel-chains","href":"/master-data/accommodation","pattern":"زنجیره هتل","related":[]} -->

### مراحل

1. زنجیره را در اقامت پیدا کنید. نام، کد و وضعیت آن را بررسی کنید و رابطه را در فرم هتل مربوط انتخاب کنید.

<a id="composite-hotels"></a>

## هتل ترکیبی

<!-- nora-guide {"id":"composite-hotels","href":"/master-data/accommodation","pattern":"هتل ترکیبی","related":[]} -->

### مراحل

1. در هتل‌های ترکیبی، هتل‌های عضو را از مراجع موجود انتخاب کنید. عضویت ناسازگار و وضعیت هتل‌های عضو را پیش از ذخیره بررسی کنید.

<a id="airlines"></a>

## ایرلاین

<!-- nora-guide {"id":"airlines","href":"/master-data/transportation","pattern":"ایرلاین|شرکت هواپیمایی","related":[]} -->

### مراحل

1. در حمل‌ونقل، ایرلاین و کد مرجع آن را بررسی کنید. قواعد بار و کلاس را از نماهای مربوط پیگیری کنید.

<a id="aircraft-types"></a>

## نوع هواپیما

<!-- nora-guide {"id":"aircraft-types","href":"/master-data/transportation","pattern":"نوع هواپیما|مدل هواپیما","related":[]} -->

### مراحل

1. نوع هواپیما را با کد و عنوان جست‌وجو کنید و وضعیت مرجع را پیش از استفاده در تعریف پرواز بررسی کنید.

<a id="cabin-classes"></a>

## کلاس کابین

<!-- nora-guide {"id":"cabin-classes","href":"/master-data/transportation","pattern":"کلاس کابین|کلاس پرواز","related":[]} -->

### مراحل

1. کلاس کابین و کد مرجع را بررسی کنید. اگر کلاس در فرم عملیاتی ظاهر نمی‌شود، وضعیت و سازگاری با پرواز را بررسی کنید.

<a id="baggage-rules"></a>

## قواعد بار

<!-- nora-guide {"id":"baggage-rules","href":"/master-data/transportation","pattern":"قواعد بار|بار مجاز|چمدان","related":[]} -->

### مراحل

1. در حمل‌ونقل، قواعد بار را باز کنید و ایرلاین، کلاس، واحد و محدودیت را مطابق فرم بررسی کنید.

<a id="manifest-templates"></a>

## manifest

<!-- nora-guide {"id":"manifest-templates","href":"/master-data/transportation","pattern":"manifest|مانیفست","related":[]} -->

### مراحل

1. برای تعریف قالب، بخش قالب Manifest را باز کنید و الزامات نوع فایل و فیلدهای قالب را بررسی کنید. استفاده از قالب در عملیات پرواز انجام می‌شود.

<a id="rail-companies"></a>

## شرکت ریلی

<!-- nora-guide {"id":"rail-companies","href":"/master-data/transportation","pattern":"شرکت ریلی|شرکت قطار","related":[]} -->

### مراحل

1. از نمای شرکت‌های ریلی برای تعریف و بررسی کد و وضعیت شرکت استفاده کنید.

<a id="train-types"></a>

## نوع قطار

<!-- nora-guide {"id":"train-types","href":"/master-data/transportation","pattern":"نوع قطار","related":[]} -->

### مراحل

1. از نمای انواع قطار، نوع مرجع و وابستگی‌های قابل انتخاب در فرم را بررسی کنید.

<a id="bus-companies"></a>

## شرکت اتوبوس

<!-- nora-guide {"id":"bus-companies","href":"/master-data/transportation","pattern":"شرکت اتوبوس","related":[]} -->

### مراحل

1. از نمای شرکت‌های اتوبوسی، نام، کد و وضعیت مرجع شرکت را بررسی کنید.

<a id="bus-types"></a>

## نوع اتوبوس

<!-- nora-guide {"id":"bus-types","href":"/master-data/transportation","pattern":"نوع اتوبوس","related":[]} -->

### مراحل

1. نوع وسیله را در نمای انواع اتوبوس بررسی و در صورت مجوز طبق فرم تعریف کنید.

<a id="insurers"></a>

## شرکت بیمه

<!-- nora-guide {"id":"insurers","href":"/master-data/insurance","pattern":"شرکت بیمه|بیمه گر","related":[]} -->

### مراحل

1. در بخش بیمه، بیمه‌گر را ثبت یا جست‌وجو کنید و وضعیت آن را برای استفاده در طرح‌های بیمه بررسی کنید.

<a id="insurance-plans"></a>

## طرح بیمه

<!-- nora-guide {"id":"insurance-plans","href":"/master-data/insurance","pattern":"طرح بیمه","related":[]} -->

### مراحل

1. طرح را در بخش بیمه پیدا کنید و بیمه‌گر، پوشش و وضعیت را طبق فرم بررسی کنید. صدور بیمه‌نامه از عملیات مسافر انجام می‌شود.

<a id="insurance-coverages"></a>

## پوشش بیمه

<!-- nora-guide {"id":"insurance-coverages","href":"/master-data/insurance","pattern":"پوشش بیمه","related":[]} -->

### مراحل

1. در بخش پوشش‌ها، عنوان و کد مرجع را بررسی کنید. برای عدم نمایش در طرح، وضعیت و وابستگی طرح را کنترل کنید.

<a id="leaders"></a>

## لیدر

<!-- nora-guide {"id":"leaders","href":"/master-data/tours-travel-services","pattern":"لیدر|راهنمای تور","related":[]} -->

### مراحل

1. در تور و خدمات سفر، لیدر را جست‌وجو کنید و مشخصات و وضعیت ثبت‌شده را با فرم مرجع تطبیق دهید.

<a id="tour-types"></a>

## نوع تور

<!-- nora-guide {"id":"tour-types","href":"/master-data/tours-travel-services","pattern":"نوع تور|انواع تور","related":[]} -->

### مراحل

1. نوع تور و فیلدهای مرجع را در تور و خدمات سفر بررسی کنید. برای ساخت خود تور به فرم عملیاتی تور بروید.

<a id="transfer-types"></a>

## نوع ترانسفر

<!-- nora-guide {"id":"transfer-types","href":"/master-data/tours-travel-services","pattern":"نوع ترانسفر|انواع ترانسفر","related":[]} -->

### مراحل

1. نوع ترانسفر را در تور و خدمات سفر تعریف یا جست‌وجو کنید و وضعیت آن را پیش از مصرف در فرم خدمت بررسی کنید.

<a id="visa-services"></a>

## خدمت ویزا

<!-- nora-guide {"id":"visa-services","href":"/master-data/tours-travel-services","pattern":"خدمت ویزا|خدمات ویزا","related":[]} -->

### مراحل

1. در «اطلاعات پایه ← تور و خدمات سفر ← ویزا»، کشور مقصد و نوع ویزا را انتخاب کنید و اطلاعات، تصاویر و مدارک مورد نیاز را ببینید. این بخش مرجع اخذ ویزای هر کشور است. برای تعداد درخواست‌های داخلی، تماس‌های ارجاعی یا وظایف واحد ویزا، گردش‌کار مستقلی در سامانه ثبت نمی‌شود.

<a id="acquaintance-methods"></a>

## نحوه آشنایی

<!-- nora-guide {"id":"acquaintance-methods","href":"/master-data/sales-references","pattern":"نحوه آشنایی|روش آشنایی","related":[]} -->

### مراحل

1. روش آشنایی را در مراجع فروش ثبت یا اصلاح کنید. اگر گزینه در فرم مشتری نمایش داده نمی‌شود، وضعیت مرجع و دامنه فرم را بررسی کنید.

<a id="sales-channels"></a>

## کانال فروش

<!-- nora-guide {"id":"sales-channels","href":"/master-data/sales-references","pattern":"کانال فروش","related":[]} -->

### مراحل

1. کانال فروش را در مراجع فروش با کد یا نام جست‌وجو کنید. وضعیت فعال و محل مصرف کانال را در فرم فروش بررسی کنید.

<a id="hotel-rates"></a>

## نرخ پایه هتل

<!-- nora-guide {"id":"hotel-rates","href":"/master-data/accommodation/hotel-rates","section":"accommodation","pattern":"نرخ پایه هتل","special":true,"related":["hotel-purchase-rates/hotel-purchase-start"]} -->

### مراحل

1. شهر و هتل‌های فعال و فروش‌پذیر را انتخاب کنید. نرخ مثبت، ارز و دلیل ثبت یا اصلاح را بررسی کنید. نرخ پایه هتل با هزینه خرید و قیمت فروش قرارداد متفاوت است.

### راهنماهای مرتبط

- [انتخاب بخش در «قیمت خرید هتل»](hotel-purchase-rates.md#hotel-purchase-start)

<a id="files"></a>

## ورود یا خروج فایل

<!-- nora-guide {"id":"files","href":"/master-data","section":null,"pattern":"اکسل|excel|خروجی|ورود فایل|pdf","special":true,"related":[]} -->

### مراحل

1. در نمایی که ابزار فایل دارد، قالب، فیلترها و دامنه خروجی را بررسی کنید. قبل از ارسال دوباره، خطاهای ساختاری و نتیجه ثبت جزئی را کنترل کنید. درخواست خروجی PDF ممکن است در انتظار ساخت فایل باشد؛ آماده‌بودن فایل را در مسیر اسناد بررسی کنید.

<a id="audit"></a>

## تاریخچه و ممیزی

<!-- nora-guide {"id":"audit","href":"/master-data","section":null,"pattern":"audit|ممیزی|سابقه تغییر","special":true,"related":[]} -->

### مراحل

1. اگر نما تاریخچه یا Audit دارد، رکورد و بازه را انتخاب کنید. غیرفعال‌بودن دکمه یا نتیجه خالی را با مجوز و فیلترهای همان نما تطبیق دهید.
