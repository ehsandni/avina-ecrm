# ابزارهای مدیریت سئوی روبی

مسیر کاربر **یکپارچه‌سازی ← مدیریت سئو ← انتخاب برند ← گردش‌کارهای سئو** است. هر یافته به زمان مشاهده، شواهد، کار مبدأ، وضعیت پیگیری، مسئول و موعد متصل است. پنل برای هر ابزار پیکربندی و زمان آخرین پاسخ موفق را جداگانه نشان می‌دهد. کلید سایت، انتشار نسخه و بازگردانی در API روبی می‌ماند.

| ابزار | راه اتصال | کاربرد |
| --- | --- | --- |
| [CrawlSEO](https://github.com/crawlseo/crawlseo) | MCP خواندنی، توکن و شناسهٔ سایت | آخرین خزش، مشکلات، Core Web Vitals و فرصت‌ها. خزش دوره‌ای را در خود CrawlSEO تنظیم کنید. |
| [OpenSERP](https://github.com/karust/openserp) | HTTP، آدرس پایهٔ نمونهٔ خودمیزبان | نمونهٔ نتایج فارسی، رتبه و رقیب، استخراج متن منابع و بررسی اشارهٔ برند |
| [OpenSEO](https://github.com/every-app/open-seo) | MCP با توکن و پروژهٔ جدا برای هر برند، به‌علاوهٔ مهارت keyword-clustering | خوشه و نیت، پروفایل بک‌لینک و دامنه‌های ارجاع‌دهنده. تحلیل تجاری به اعتبار DataForSEO نیاز دارد. |
| [SEO Machine](https://github.com/TheCraigHewitt/seomachine) | دستورالعمل‌های نسخهٔ مشخص با خروجی JSON در دستیار روبی یا Claude Code | بریف، نگارش فارسی، بازنویسی و پیشنهاد لینک داخلی |
| [SquirrelScan](https://github.com/squirrelscan/squirrelscan) | باینری رسمی محلی | بررسی محدود صفحات با قواعد محتوا، خزش، تصویر، لینک و عملکرد |
| [BeyondSEO](https://github.com/beyondtahir/beyondseo) | دو playbook روابط عمومی و پیگیری در اجراکنندهٔ مدل | پیشنهاد ناشر و پیش‌نویس مکاتبه برای مسئول پیگیری |
| [Google Analytics MCP](https://github.com/googleanalytics/google-analytics-mcp) | Streamable HTTP با OAuth خواندنی و Property همان برند | نشست ارگانیک و رویداد موفق، با فیلتر hostname و کانال |

## راه‌اندازی

۱. از پایگاه‌دادهٔ روبی نسخهٔ پشتیبان معمول محیط بگیرید و روی پایگاه محیط مقصد migrationهای متعارف پروژه را اجرا کنید. جدول افزوده‌شده `seo_observations` است. نگاشت شعبه در `SITE_COMMERCE_BINDINGS` و آداپتورهای موجود سه سایت باید برای همان محیط پیکربندی شده باشند.

۲. نمونهٔ [تنظیمات ارائه‌دهندگان](../../infrastructure/seo-providers.example.json) را خارج از مخزن و خواندنی برای کاربر کانتینر نگه دارید. مقدار `SEO_TOOLS_CONFIG_PATH` مسیر مطلق همان فایل است. آدرس و شناسهٔ هر نمونه را از پنل واقعی همان سرویس کپی کنید. برای ابزار آماده‌نشده کل شیء مربوط را حذف کنید. برای هر برند Property عددی گوگل باید با `ga4PropertyId` در [تنظیمات سایت](../../infrastructure/seo-sites.example.json) یکسان باشد. نام `keyEvent` را پس از مشاهدهٔ یک تبدیل موفق پر کنید. برای API و Analytics MCP به سرویس‌اکانت همان برند دسترسی خواندن بدهید. API روبی توکن کوتاه‌عمر `analytics.readonly` را می‌سازد. آن را فقط به نمونهٔ داخلی مورد اعتماد Analytics MCP بفرستید. نمونهٔ رسمی را با `analytics-mcp --transport http --host 0.0.0.0 --port 8000` روی شبکهٔ خصوصی اجرا کنید. برای اتصال بیرونی از HTTPS استفاده کنید.

۳. سرویس‌های CrawlSEO، OpenSEO و OpenSERP را روی شبکهٔ قابل دسترس اجراکننده آماده کنید. در CrawlSEO کلید خواندن MCP و Site ID را انتخاب کنید. از صفحهٔ MCP در OpenSEO آدرس دقیق و توکن/API key پروژه را بردارید. اتصال DataForSEO بک‌لینک با هزینه به حساب همان پروژه ثبت می‌شود. `labsMarket` اختیاری است و فقط برای بازار پشتیبانی‌شدهٔ مشخص قابل تنظیم است. برای ایران و فارسی از GSC و نمونهٔ SERP استفاده می‌شود. `openserp.url` آدرس پایهٔ سرویس دارای مسیر `/google/search` است. `previewOrigin` اختیاری است و باید پیش‌نمایش همان برند با همان مسیر صفحه، در دسترس شبکهٔ خصوصی ابزار باشد.

۴. برای API و اجراکننده یک `SEO_TOOLS_TOKEN` تصادفی با حداقل ۳۲ کاراکتر بسازید. `ANTHROPIC_API_KEY` فقط در اجراکننده مصرف می‌شود. تصویر Docker، باینری و ده فایل منتخب شامل مجوزها را با نسخه و SHA-256 ثبت‌شده در [فهرست نسخه‌ها](../../services/seo-tools/upstreams.json) دریافت می‌کند. چهار سرویس بیرونی به‌طور مستقل به‌روزرسانی می‌شوند. کلون هفت مخزن در روبی لازم نیست.

```sh
docker compose -f infrastructure/compose.apps.yaml -f infrastructure/compose.assistant.yaml -f infrastructure/compose.seo.yaml -f infrastructure/compose.seo-tools.yaml config --quiet
docker compose -f infrastructure/compose.apps.yaml -f infrastructure/compose.assistant.yaml -f infrastructure/compose.seo.yaml -f infrastructure/compose.seo-tools.yaml up -d --build seo-tools api seo-worker web
```

برای استفاده از دو سرویس محلی اختیاری، همان ترکیب Compose را با `--profile seo-local-sources up -d --build openserp analytics-mcp` اجرا کنید. نسخهٔ OpenSERP با digest تصویر و بستهٔ Analytics MCP با SHA-256 ثابت شده‌اند. CrawlSEO و OpenSEO را می‌توان از [راهنمای خودمیزبانی CrawlSEO](https://github.com/crawlseo/crawlseo#readme) و [راهنمای Docker برای OpenSEO](https://github.com/every-app/open-seo/blob/main/docs/SELF_HOSTING_DOCKER.md) راه‌اندازی کرد.

۵. در `SEO_SITES_JSON` همان محیط برای برند آزمایشی `providerWorkflows: true` بگذارید. برای نگارش با SEO Machine مقدار `writer` را `seo-machine` انتخاب کنید. گفت‌وگوی عمومی تنظیم مدل موجود را مصرف می‌کند. `schedule` برای زمان‌بندی و `allowWrites` برای ذخیرهٔ پیش‌نویس و انتشار، دو کنترل موجود روبی هستند. ابتدا یک بررسی دستی اجرا کنید و زمان آخرین پاسخ موفق را در پنل ببینید. برای توقف کارهای جدید، زمان‌بندی و انتخاب ابزار یا نویسنده را به تنظیم قبلی برگردانید. تاریخچه برای پیگیری در پایگاه باقی می‌ماند.

## برنامه و حدود داده

- هر روز پایش، ممیزی داخلی و بازرسی ایندکس اجرا می‌شوند. هفتگی کلمات، رقبا، بررسی فنی، افت محتوا، لینک‌ها و پیگیری ناشران بررسی می‌شوند. سفارش پیش‌نویس هفتگی همان سفارش قبلی روبی است.
- تقویم و گزارش ماهانه برای هر برند جداگانه ثبت می‌شوند. گزارش دو ماه تقویمی کامل میلادی در منطقهٔ زمانی همان برند را می‌سنجد. مقدار ناموجود، کمبود کلید و خطای ارائه‌دهنده همراه وضعیت ثبت می‌شود. در جداول دارای سقف نمونه، تعداد یا مجموع به همان صفحات نمونه مربوط است.
- پیش‌نویس و نسخهٔ عمومی دو بررسی مستقل دارند. اگر پیش‌نمایش سایت پیکربندی نشده باشد، SquirrelScan رندر محلی و خصوصی همان پیش‌نویس را می‌سنجد. ویراستار می‌تواند مقاله یا راهنمای نیایش، مقالهٔ قسطی‌رو، مقاله یا پیشنهاد ویرایش تور مجاز جهان‌باستان را از مسیر عادی تأیید کند. هر پیش‌نویس تحقیقی به شواهد متنی از دست‌کم دو ناشر نیاز دارد. پس از تأیید، روبی نسخه و HTML را می‌سنجد و Google URL Inspection را جداگانه پیگیری می‌کند. Google وضعیت ایندکس را تعیین می‌کند.
- ثبت تماس با ناشر و ارسال ایمیل در اختیار تیم روابط عمومی است. وقتی متن استخراج‌شدهٔ ناشر لینک به صفحهٔ عمومی برند دارد، URL مشاهده‌شده در داده‌های همان فرصت ثبت می‌شود.
- پایش روزانه دادهٔ خامِ بازپخش کارهای خاتمه‌یافته و پاسخ‌های حجیمِ بیش از ۹۰ روز را پاک می‌کند. خلاصهٔ یافته و پیگیری آن حفظ می‌شود. سقف صفحات، اندازهٔ پاسخ، تعداد ردیف‌ها و سهمیهٔ روزانهٔ مدل اعمال می‌شود. هزینهٔ دلاری اعلام‌شدهٔ Claude کنار کار همان برند ثبت می‌شود. برای هزینهٔ تجاری که سرویس در پاسخ اعلام نمی‌کند، صورتحساب DataForSEO را با حساب ارائه‌دهنده تطبیق دهید.

## آزمون

```sh
node --test services/seo-tools/*.test.mjs services/assistant/seo-compose.test.mjs
pnpm db:generate
pnpm --filter @nora/config --filter @nora/database --filter @nora/contracts -r build
pnpm --filter @nora/worker build
pnpm --filter @nora/api test --run test/seo-workflow.spec.ts
```

برای آزمون یکپارچهٔ Nest، متغیر `RUBI_SEO_TEST_DATABASE_URL` باید به یک PostgreSQL محلی و مهاجرت‌یافته با نام `seo_workflow_test_*` روی پورت آزمایشی اشاره کند. `RUBI_SEO_TEST_REDIS_URL` مسیر Redis محلی تست BullMQ است.

اجراکننده با تنظیم SEO_MODEL_BASE_URL و SEO_MODEL_TOKEN همان دستورالعمل‌های SEO Machine و BeyondSEO را از طریق مدل پیکربندی‌شدهٔ دستیار سئوی روبی اجرا می‌کند. کنترل سهمیه و اعتبارسنجی منابع در روبی انجام می‌شود. کلید Groq در دستیار می‌ماند. مکاتبات تولیدشده پیش‌نویس هستند.
