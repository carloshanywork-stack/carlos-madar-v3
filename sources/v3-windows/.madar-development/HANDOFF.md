# مرجع مدار والتسليم للوكلاء

آخر مراجعة محلية في ٢١ ديسمبر ٢٠٢٦. هذا الجزء هو نقطة البدء الحالية، والسجل السابق محفوظ في آخر الملف. الهدف تجهيز V3 لاستبدال V2 مستقبلًا بقرار مستقل من المالك.

## تحديث 2026-12-26 — إغلاق جولة المعاينة المعزولة وتسعير عرض متعدد الخامات

اكتمل داخل `carlos-madar-v3` فقط: محرك `sheet-quote-pricing.mjs` المشترك، حفظ `sheetPricing` مع `item_components` و`cost_snapshots` في `quotation-approval-service.mjs` وتطبيق الضريبة المخزنة عند إصدار الفاتورة، لوحة تسعير متعدد الخامات في `app.mjs`، تحديث shim المعاينة في `build-vercel-preview.mjs` (26 ملفًا)، وبروفة `verify-preview-workflows.mjs` المعزولة باعتراض الطلبات. **التحقق:** المركزة **9/9 PASS** ×2، `check:syntax` **233 PASS**، `check:db-schema` **1/1 PASS**، `verify:boundaries` **PASS**، بروفتا المعاينة الجديدة والأقدم (بـ`PREVIEW_BROWSER_CHANNEL=msedge`) **PASS** بصفر أخطاء/طلبات خارجية، والمجموعة الكاملة على 3 دفعات **282/284 PASS**؛ الفشلان فقط `LOCAL_SCHEMA_MIGRATION_REQUIRED` في اختبارَي `overview-query` و`live-demo-e2e` لقراءتهما قاعدة `madar_v3_demo` الدائمة ذات المخطط الأقدم (لم تُلمس). **المتبقي:** عوائق خارجية فقط (`.cdr`، أجهزة Android، لقطة V2 التاريخية والمصفوفة، اعتماد المالك للسياسات/التصميم، مصادقة Vercel CLI). لا دمج في `main` ولا Push/نشر إنتاج ولا لمس خوادم/قواعد إنتاج أو V2.

## تحديث 2026-12-24 — إغلاق فجوات المراحل 05 و08 و10 داخل المجلد المعزول فقط

بموجب قيد العزل الإلزامي داخل `C:\Users\Carlos.wok\Desktop\carlos-madar-v3` (بلا تشغيل/إيقاف خوادم أو قواعد خارجية أو Ubuntu/PM2/V2): أُضيف `compareCuttingPlansV2` و`/api/v3/workshop/compare-plans-v2` ونافذة مقارنة الخطط (05)، وزر تطبيق حاسبة المالك V2 في عرض سعر جديد + العربون/الاستثناء الذري داخل `approveQuotationAndConvert` (08)، و`cancelWorkshopOrderWithSettlement` لمصفوفة 10,000/7,000 + شرط صورة الجودة + إصلاح عقد التسليم في `app.mjs` (10). **التحقق المعزول (PGlite بالذاكرة):** `stage10-cancel-and-delivery.test.mjs` **3/3 PASS**، المجموعة المرتبطة **18/18 PASS**، `check:syntax` **230 وحدة محلية PASS**، `check:db-schema` **1/1 PASS**، `verify:boundaries` **PASS**.

## تحديث 2026-12-24 — إغلاق الجولة المحلية للمراحل 01–14 + معاينة محلية معزولة

راجع `.madar-development/evidence/14-final-acceptance/README.md` ومجلدات الأدلة `01`–`04` و`06-07` و`14`. أُغلقت جميع ثغرات خصوصية الورشة (`listWorkshopExtraCosts`، `getCutPlanTemplatesOverview`، `getNotificationsOverview`، وتطهير `accepted_scope`) ورُبطت محركات السياسة V2 (`/api/v3/pricing/calculate-v2` و`/api/v3/workshop/cut-grid-v2`) وواجهة العملاء الموحدة وقواعد القرارات داخل إعدادات النظام. النتائج النهائية: `rbac-privacy-audit` **PASS**، `test:postgres:local` **PASS**، `rehearse:migration` **PASS**، `rehearse:recovery:local` **PASS (160 جدولًا + DPAPI)**، مجموعة المراحل 05–13 **71/71 PASS**، `rehearse-stage14.mjs` **PASS (7 لقطات)**. خادم معاينة محلي معزول متاح على `http://127.0.0.1:4174/` (قاعدة `madar_v3_preview`، بلا كلمات مرور في التوثيق). **المتبقي خارج النطاق المحلي:** قراءة `.cdr` الأصلية، أجهزة Android الفعلية، لقطة V2 المعتمدة ومصفوفة التحويل، واعتماد المالك للتصميم والسياسات المحاسبية.

## تحديث 2026-12-24 — المراحل 02 و03 و04 ومحركات 06/07 مكتملة محليًا (`VERIFIED LOCALLY`)

راجع مجلدات الأدلة: `evidence/02-visual-shell-access/` (15 لقطة شاشة)، `evidence/03-command-center/` (4 لقطات شاشة ومطابقة مالية وعزل واجهات)، `evidence/04-clients-master/` (تزامن PostgreSQL حقيقي للهواتف المصرية)، و`evidence/06-07-policy-engines/` (حد 85% شاملًا + رص بدون تدوير + تسعير ×3). أُخفي قسم «تكاليف إضافية» وأثر الربح عن دور `operations` في `app.mjs`. **الخطوة التالية:** ربط `owner-policy-v2.mjs` وعقد الفواتير/السندات (08/09) وواجهة إدارة العملاء والقواعد (04/12)، ثم استكمال 05 و10–14.

## تحديث 2026-12-24 — المرحلة 03 مكتملة محليًا (`VERIFIED LOCALLY`)

راجع `.madar-development/evidence/03-command-center/README.md`. بُني مركز القيادة والقرارات بترقية إضافية آمنة (`system/db/migrations/001-command-center.sql`) لا تغيّر بصمة `db/design/*.sql`، وخدمة `command-center-service.mjs` ومسارات `/api/v3/dashboard/{command-center,layouts,rules}`، وواجهة المالك المتكاملة مع داشبورد الورشة القابل للطي وحفظ الواجهات لكل مستخدم وجهاز. وأُصلحت خصوصية `overview-query-service.mjs` (دور `operations` يرى عدادات الورشة فقط). **النتائج:** `13/13 PASS` (PGlite + API + web shell)، `check:syntax` **223**، `verify:boundaries` PASS، بروفة Playwright **4 لقطات / 0 أخطاء**. **الخطوة التالية:** المرحلة **04 — العميل والملفات الأساسية** من `11-INTEGRATED-IMPLEMENTATION.md`.

## تحديث 2026-12-24 — المرحلة 02 مكتملة محليًا (`VERIFIED LOCALLY`)

راجع `.madar-development/evidence/02-visual-shell-access/README.md` و`stage02-report.json`. نجحت بروفة Playwright للمرحلة 02 (**15 لقطة شاشة 390/768/1366/1920 بالوضعين + 0 أخطاء متصفح/HTTP**) واختبارات `web-assets` + `web-shell-access` (**9/9 PASS**) و`check:syntax` (**221 module PASS**) و`verify:boundaries` و`check:db-schema` (**1/1 PASS**). أُصلح زر `#sidebar-close` على سطح المكتب/الهاتف وتسمية «حساب الأدمن» الثابتة لدور الورشة. PostgreSQL المحلي يعمل على `127.0.0.1:55432`. **الخطوة التالية:** المرحلة **03 — مركز القيادة والقرارات** من `11-INTEGRATED-IMPLEMENTATION.md` (مع حصر `pending_approvals`/`pending_conflicts` عن الورشة).

## تحديث 2026-12-24 — بدء المرحلة 01 واكتمال أدلتها

ابدأ من `.madar-development/evidence/01-foundation-inventory/README.md`. الملخص: الفرع `main` @ `76fa4ee`، Node v24.21.0/npm 11.19.0، تعديلات المالك محفوظة. بروفة المرحلة قابلة للتشغيل دون بيانات شركة بأمرين: `node .madar-development\evidence\01-foundation-inventory\rehearse-stage01.mjs` ثم `rehearse-controls.mjs` (19/19 فحص حدود عزل PASS، 31 صف وجهة، 252 عنصر تحكم، 32 بطاقة 00–31 متسلسلة). إصلاح مؤكد: شاشة عروض الأسعار لم تعد تطلب `/api/v3/directory?limit=100` (404) بل `/api/v3/sales/clients`، مع اختبار مانع (6/6 مركزة PASS). نتائج المجموعة الكاملة في `evidence/baseline-2026-12-24-tests.log` ورمز الخروج **1** في `baseline-2026-12-24-exit.txt`: `262 tests / 258 pass / 4 fail / 0 skipped`، والأربعة الفاشلة فقط هي `ECONNREFUSED 127.0.0.1:55432` لغياب PostgreSQL المحلي المعزول. لم يُجرَ أي Push/نشر/تعديل قاعدة أو V2. الخطوة التالية: المرحلة 02 (الهيكل البصري والوصول) من `11-INTEGRATED-IMPLEMENTATION.md`.

## طريقة قراءة المرجع

ابدأ بملخص النسخة ونتائج التشغيل وحدودها، ثم استخدم فهارس المصدر وعناصر التحكم والواجهات وقاعدة البيانات. المسار والسطر في الفهرس وسيلة لتتبع الدليل في لقطة الفحص. اقرأ تعليمات AGENTS.md الحالية وقارن المسارات بما هو موجود. تعليمات Ubuntu وPM2 لا تثبت حالة التشغيل على هذا الجهاز.

مخرجات المهمة هي تحديث التقريرين المحليين والمقارنة والاختبارات المعزولة. لا يشمل ذلك إصلاح كود المنتج أو النشر أو تحويل التشغيل. لا تحفظ قيم API keys في التوثيق أو Git. سجّل اسم المتغير والغرض ومصدر الحصول عليه، واستخدم مخزن أسرار البيئة المصرح به عند التنفيذ. لم تُقرأ القيم الحقيقية أو تُختبر صلاحيتها.

## الاختبارات المشتركة وحدود النتائج

أُنشئت نسختا مصدر مؤقتتان دون ملفات البيئة أو قواعد التشغيل أو بيانات العملاء أو الشهادات الخاصة. اكتمل تثبيت اعتماديات V2 من ذاكرة npm المحلية مع تعطيل lifecycle scripts. نُسخت اعتماديات V3 وأدوات PostgreSQL والمتصفح المحلية للنسخة المؤقتة. استُخدمت بيئة تشغيل مصغرة خالية من متغيرات الإنتاج، وحاجز Node يرفض الاتصال بوجهة خارج منافذ الاختبار المحلية. اختُبر الحاجز بطلب مرفوض، والمتصفح اعترض الطلبات خارج خادم التجربة.

في السيناريو المحاسبي المتطابق، إصدار فاتورة ١٠٬٠٠٠ جنيه لم يغير الخزنة، وتحصيل ٤٬٠٠٠ ترك ٦٬٠٠٠ مستحقة في النسختين. تكرار التحصيل لم يضاعف النقد. استدعاء خدمة V3 المباشر أعاد خطأ القيد 23505 في التكرار. هذا لا يصف API المزامنة، الذي يعيد إيصال العملية السابقة عبر operation-engine.mjs. يلزم اختبار تجربة المستخدم في السيناريو نفسه عبر API.

لم تُنجز رحلة واحدة موحدة من العميل حتى التقرير والاستعادة في كل نسخة. اختبارات المال والصور والمخزون والصيانة مستقلة. الجرد النصي لا يثبت تجربة كل زر أو حسم كل تحويل للبيانات.

## لقطة المصدر والعزل

V2 كان على main بالمعرّف 97ba920fe5776dba237864b3b12230af2796e351 وشجرته نظيفة. V3 بدأ بالمعرّف 8b92667458e69ecdf3402fc84871c71ba7585803 ومعه ٥٨٠ بند تغيير. أثناء العمل تغيّر HEAD خارجيًا إلى 76fa4ee498939eeaac31edf8b03256d95ee6d001 وبقي تعديل .gitignore. لم تُعكس هذه التغييرات. بصمات ملفات المصدر المنسوخة للاختبار ظلت ثابتة في فحص المقارنة. يعيد الوكيل القادم فحص الحالة قبل العمل.

ملفات البروفة والسجلات في %TEMP%/madar-review-01a298d5. لا تنشر السجلات الخام لأنها قد تتضمن جلسات تجريبية. النتائج الأساسية محفوظة في هذا المرجع. لم نصل إلى Ubuntu أو PM2 أو إنتاج V2. قواعد PostgreSQL التجريبية أُغلقت بعد الاختبار. هذه النتائج لا تصف Neon أو النشر السحابي أو جهاز عمل حقيقي.


## البنية الحالية لـV3

المشروع داخل system/. الخادم Node HTTP في apps/api/server.mjs، وتجميع الخدمات في apps/api/integrations.mjs، والواجهة HTML وCSS وES modules في apps/web/. قاعدة الخادم PostgreSQL عبر pg، وPGlite للاختبارات. المكتبات تشمل Sharp وPptxGenJS وJSZip وPlaywright. @vercel/blob معلنة في الجذر، ولا يثبت الإعلان تشغيل التخزين.

طبقات العمل تحت src/auth وmaintenance وworkshop وfinance وpayroll وfiles وsync وmigration وdiagnostics. المخطط أربعة ملفات POSTGRES-*-DRAFT.sql تحت db/design، وتُطبق فعليًا في الاختبارات. طبقة التشغيل المحلي تتحقق من البصمة وإصدار المخطط ٢. راجع MIGRATION-PLAN.md قبل تشغيل قاعدة محلية قديمة، فهناك ترقية سابقة توقفت لاختلاف المخطط.

الواجهة تضم ٩ مجموعات تنقل و٢٨ وجهة للأدمن في البروفة. التغييرات تمر بسجل العمليات v3-operation-dispatcher ومحرك operation-engine، الذي يراجع المستخدم والجهاز والصلاحية ومعرّف العملية والإيصال. مخزن الملفات المحلي مشفر ومفهرس في القاعدة. لا يُستنتج من هذه البنية اكتمال عميل Android أو Windows مستقل. لم يظهر مشروع Kotlin أو Java أو Electron خاص بعميل V3 ضمن الجرد، وتظل الكاميرا وGPS والعمل دون اتصال والتحديث على أجهزة فعلية بحاجة إلى إثبات.

المحول السحابي api/v3.mjs يقرأ MADAR_ORIGIN_URL وMADAR_SYNC_SECRET وBLOB_READ_WRITE_TOKEN. تحقق من فصل المصدر والمخزن والأسرار قبل استعماله. لم نقرأ القيم ولم نختبر نشر Vercel أو Neon. الصفحة المنشورة لا تثبت استقلال وجهات البيانات.

## نتائج V3 الحالية

الحزمة الكاملة النهائية complete3.log نجحت ٢٦١ من ٢٦١. جرى تجهيز demo مصطنعة جديدة وإضافة ملفات api/ اللازمة لنسخة الاختبار. المحاولات الأولى احتاجت قاعدة demo وبعضها انتهى بمهلة، ولا تُجمع أعدادها مع النتيجة النهائية.

اختبار PostgreSQL 18.7 نجح على قاعدة جديدة تضم ١٥٩ جدولًا و١٣٦٥ عمودًا و٢٠١٠ قيود و٣٦٣ فهرسًا. اختبر المعاملات والتراجع والتزامن والمزامنة والصلاحيات والمخزون والعهد والرواتب والخزنة وتوازن القيود. نجاح PGlite منفصل عن إثبات PostgreSQL.

بروفة الاستعادة الأصلية توقفت عند توقع قديم لعدد ١٥٦ جدولًا. تعديل التوقع داخل نسخة مؤقتة إلى ١٦٠، منها جدول probe، سمح بنجاح pg_dump/pg_restore ومقارنة المخطط والسجل واستعادة ملف مشفر عبر Windows DPAPI. حُذفت قواعد البروفة وdump وأُغلق الخادم. السكربت الأصلي لم يتغير، ويحتاج تحديث معيار القبول.

بروفة الواجهة القديمة توقفت عند theme-toggle المحذوف، ثم اسم قائمة قديم. فحص بديل مؤقت تتبع ٢٨ وجهة بالواجهة الحالية في عرضين، أي ٥٦ زيارة. لم يظهر تجاوز أفقي أو pageerror. بعض النقر برمجي عبر DOM، فلا يثبت إمكانية الضغط الطبيعي أو الوصول بلوحة المفاتيح لكل زر.

ظهر 404 في عروض الأسعار في العرضين. إعادة التجربة أثبتت الطلب GET /api/v3/directory?limit=100 من apps/web/assets/app.mjs:5813. الكود يمسك الفشل ويعرض قائمة عملاء فارغة. الخادم يوفر /api/v3/sales/clients. يلزم إصلاح العقد واختبار اختيار العميل وحفظ عرضه وإعادة فتحه. الحزمة الناجحة لا تغطي هذا العطل في ربط الشاشة.

بروفة الاستيراد أنشأت هدفين مستقلين في الذاكرة، وكررت استيراد عميل وماكينة وموظف دون تكرار. الفهرس القديم يضم ١٦٨ اسم جدول و١٨٨٩ سجل حقل. ١٦٥ جدولًا بقيت review-only. لا يثبت ذلك ترحيل المال أو الملفات أو تاريخ التشغيل. الفهرس يجمع V2 PostgreSQL وlegacy SQLite ويحتاج مطابقته مع كود V2 الحالي قبل حساب أي نسبة انتقال.

## اتخاذ قرارات التطوير

ابدأ بسيناريو المستخدم والنتيجة المطلوبة، وتتبع الشاشة وAPI والخدمة والجداول والملفات والصلاحية. اثبت المشكلة بحالة اختبار، وسجل أثر التغيير على التاريخ والمزامنة والاسترجاع. اقترح أصغر تعديل يحقق الهدف، ثم نفذ ضمن نطاق معتمد واختبر الحالة نفسها قبل التعديل وبعده.

مثلًا معيار قبول إصلاح عروض الأسعار هو تحميل العملاء المسموحين دون 404 واختيار عميل وإنشاء عرض مرتبط به وإعادة فتحه مع رفض غير المصرح. تتبع العقد الحالي يسبق اقتراح إضافة جدول جديد.

لكل مهمة معرّف ثابت ونطاق ملفات ومعيار قبول واختبار تراجع ودليل نتيجة وتاريخ ونسخة مصدر. مالك واحد للكتابة في المهمة. أي مراجع يقرأ الفروق والنتيجة قبل الاعتماد. تعليمات المستودع تحدد السماح بالتفويض، ولا تعني أسماء الأدوار تشغيل وكلاء بالتوازي.

## الأدوات والتكلفة

الجرد أكد Antigravity IDE وCursor وVS Code وClaude وBruno وGitHub Desktop وNode وADB. PostgreSQL وChromium وPlaywright موجودة في V3. لوحة Google One أظهرت AI Pro، وNeon أظهر Free، وفريق Vercel أظهر Hobby. اشتراكات Cursor وClaude ونوع باقة Codex لم تُتحقق. تأكد من الحساب المختار في Antigravity قبل الاستنتاج أنه يستفيد من Pro.

التوصية تكلفة إضافية صفر للتجربة المحلية. استخدم [Stitch](https://blog.google/innovation-and-ai/models-and-research/google-labs/stitch-updates/) لبديلين عربيين ببيانات وهمية مع مراجعة RTL والكثافة وحالات الفراغ والخطأ. [دعم Stitch](https://discuss.ai.google.dev/t/request-for-a-higher-stitch-daily-credit-limit/210687) ذكر سقف ٤٠٠ رصيد يوميًا، ويُراجع الرصيد الفعلي وقت التجربة. لا ترسل الأسرار أو بيانات العملاء لأداة تصميم.

استغل [Antigravity](https://antigravity.google/pricing) و[Google AI Pro](https://one.google.com/intl/ar_eg/about/google-ai-plans/) المتاحين قبل شراء محرر إضافي. [Bruno](https://www.usebruno.com/pricing) موجود لفحص API. [DBeaver Community](https://dbeaver.io/) اقتراح مجاني لفهم الجداول، ولم يُثبت. [Playwright](https://playwright.dev/docs/test-snapshots) موجود للمقارنة البصرية بعد اعتماد baseline صحيح.

[Neon Free](https://neon.com/pricing) تعرض ١GB و١٠٠ CU-hours شهريًا لكل مشروع بحسب مراجعة ٢١ ديسمبر ٢٠٢٦. [Vercel Hobby](https://vercel.com/pricing) للاستخدام الشخصي غير التجاري، وPro يبدأ من ٢٠ دولارًا شهريًا مع استهلاك إضافي محتمل. تشغيل الشركة يحتاج اختيار استضافة ملائمة ومراجعة الأسعار والشروط وقت القرار. لم نرقِّ أو ننشر أو نثبت إضافة.

تقييم Figma أو Supabase أو مولد تطبيقات يحتاج فجوة محددة في العمل الحالي. قرار الشراء يذكر المشكلة والحدود وتجربة قصيرة ووقتًا موفرًا قابلًا للقياس وتكلفة شهرية فعلية.


## مقارنة الوظائف بين النسختين

كل صف مراجعة أولية موثقة بنقاط مصدر. الفهارس التالية تغطي المواضع المكتشفة، والحالات غير المحسومة تظل مفتوحة. تصنيف تحسين أو نقص نهائي يحتاج قبولًا على السيناريو نفسه. أسماء جداول مرشحة لا تمنح تصريح ترحيل.

|المجال|مصدر V2 داخل madar-v2|مصدر V3 داخل system|جداول V2|جداول V3|نتيجة وحدود المقارنة|
|---|---|---|---|---|---|
|العملاء والماكينات|`client/src/modules/clients وmaintenance/MachinesDirectory.jsx`|`apps/web/assets/app.mjs وsrc/maintenance/directory-service.mjs`|`clients وmachines`|`clients وareas وsites وmachines`|تحقق فتح وحصر. مطابقة الأكواد والتاريخ والدمج تحتاج سيناريو موحد.|
|أوامر الصيانة|`server/modules/maintenance`|`src/maintenance/cycle-service.mjs`|`maintenance_orders وmaintenance_cards`|`maintenance_cycles وmaintenance_orders وmaintenance_cards`|اختبارات خدمة مستقلة. لا تُساوى الدورة بالأمر تلقائيًا.|
|الزيارات|`server/modules/rep وandroid`|`src/maintenance/assigned-work-service.mjs`|`rep_visits وrep_visit_photos`|`visits وfiles وfile_links`|يلزم اختبار انتقال الحالات وحفظ الأدلة على جهاز معزول.|
|الإشراف وGPS|`server/modules/supervisor وRepLocationService.java`|`src/maintenance/gps-session-service.mjs وsupervisor-radar-service.mjs`|`rep_duty_sessions وrep_gps_points`|`duty_sessions وgps_points وgps_stops`|قواعد التوقيت والدقة والرفض والموافقة تحتاج مطابقة. GPS الفعلي غير مختبر.|
|الصور|`server/modules/maintenance/thumbnails.js`|`src/files وsrc/maintenance/trip-folder-service.mjs`|`maintenance_card_photo_rotations وrep_visit_photos`|`files وfile_versions وfile_links`|V2 فشل thumbnail بعد التدوير. V3 ZIP والتخزين المشفر لهما اختبارات. بايتات تاريخ التشغيل لم تُقارن.|
|التقارير|`client/src/modules/archive وserver/modules/maintenance`|`src/maintenance/report-document-service.mjs`|`maintenance_cards وتبعيات الصور`|`report_versions وreport_selections`|يلزم مقارنة PDF/PPTX/DOCX على نفس الحالة ومراجعة إخفاء الملاحظات الداخلية.|
|الورشة|`server/modules/workshop`|`src/workshop/work-order-service.mjs`|`workshop_orders وworkshop_stage_logs`|`workshop_orders وwork_stages وwork_timers`|حالات المرحلة والتكاليف والتسليم تحتاج mapping دلالي.|
|التسعير والقص|`server/modules/workshop/cut-planning.service.js`|`src/workshop/pricing-service.mjs وcut-plan-service.mjs`|`quotation_snapshots وquotation_cut_snapshots`|`quotations وquote_versions وcut_plans`|اختبارات حساب مستقلة نجحت. نتائج نفس المدخلات لم تُقارن بندًا بندًا.|
|عروض الأسعار|`client/src/modules/workshop`|`apps/web/assets/app.mjs`|`product_quotations`|`quotations وquote_items`|عطل 404 مؤكد في قائمة العملاء في V3. الأولوية تشغيلية.|
|المشتريات|`server/modules/workshop/procurement.service.js`|`src/finance/inventory-custody-service.mjs`|`purchase_orders وgoods_receipts`|`purchases وpurchase_lines وgoods_receipts`|أثر الاستلام والمطابقة والفاتورة يجب فصله عن الطلب.|
|المخزون والبواقي|`server/modules/warehouse`|`src/finance/inventory-query-service.mjs`|`inventory_movements وsecondary_warehouse_offcuts`|`stock_movements وoffcuts وwarehouses`|يلزم مقارنة وحدات الصرف والحجز والتقريب والبواقي والجرد.|
|الفواتير والتحصيل|`server/modules/finance/invoices.service.js`|`src/finance/sales-invoice-service.mjs`|`invoices وfinance_settlement_operations`|`invoices وpayments وpayment_allocations`|نجح سيناريو ١٠٠٠٠/٤٠٠٠/٦٠٠٠. V3 يدعم توزيع دفعة عبر فواتير. يلزم عقد API موحد.|
|القيود والخزنة|`server/modules/finance/ledger.service.js`|`src/finance وsrc/payroll`|`journal_entries وjournal_lines وtreasury_entries`|`journal_entries وjournal_lines وtreasury_entries`|الأسماء المشتركة لا تثبت تطابق المصدر أو الوحدات. اختبارات التوازن مستقلة.|
|الموظفون والحضور|`server/modules/employees`|`src/payroll وapps/web/assets/erp-panels.mjs`|`employee_daily_attendance وemployees`|`attendance وemployees`|قارن المنطقة الزمنية والإضافي والجمعة والإجازات والاعتماد.|
|الرواتب والسلف|`server/modules/employees`|`src/payroll/run-service.mjs`|`payroll_runs وemployee_salary_advances`|`payroll_runs وadvances وpayroll_settlements`|يلزم مقارنة لقطة الراتب والاستقطاعات والترحيل الشهري.|
|الحسابات والأجهزة|`server/modules/auth`|`src/auth`|`users وsessions وnative_device_sessions`|`roles وpermissions وapp_access وdevices وsessions`|بنية الصلاحيات مختلفة. تتطلب مصفوفة دور وعملية وموافقة جهاز.|
|المزامنة والأحداث|`server/modules/operations وandroid/MadarSyncWorker`|`src/sync`|`operations_event_outbox وrep_attendance_sync_actions`|`sync_operations وsync_receipts وevent_outbox`|V3 إيصال إعادة العملية واختبارات تعارض. يلزم replay للمستند نفسه عبر المسارين.|
|النسخ والاستعادة|`server/modules/system/backup.js`|`scripts/rehearse-recovery-local.mjs`|`schema_migrations وملفات storage`|`backup_runs وrestore_tests وملفات مشفرة`|V3 الاستعادة نجحت ببروفة بتوقع عدد محدث. استعادة V2 شاملة غير منفذة في هذه المهمة.|
|الموبايل وWindows|`android/ وdesktop-app/`|`متطلبات الخطة وواجهة ويب متجاوبة`|`SQLite وملفات عميل V2`|`إسقاطات العميل في db/design/CLIENT-SCHEMA-PROJECTIONS.json`|لا دليل توزيع عميل V3 مستقل في هذا الجرد. لا اعتماد بدل V2 قبل اختبار جهاز.|

### مراجعة كل جدول وحقل في قاعدة V2 الجديدة

جميع الأعمدة أدناه مستخرجة من قاعدة اختبار مهيأة. تطابق الاسم هو مرشح نصي فقط. كل تحويل نوع أو FK أو دقة أو default أو trigger يحتاج مراجعة، حتى لو تطابق الاسم. أسماء V3 غير المقابلة تظهر في القائمة التالية. لا ننقل كلمات المرور أو الجلسات القديمة بمجرد تطابق الجدول.

<details>
<summary>account_mappings · 5 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`mapping_key`|`TEXT`|`account_mappings.mapping_key text`|REVIEW|
|`account_id`|`INTEGER`|`account_mappings.account_id uuid`|REVIEW|
|`approved`|`INTEGER`|`account_mappings.approved bool`|REVIEW|
|`updated_by`|`INTEGER`|`account_mappings.updated_by uuid`|REVIEW|
|`updated_at`|`TEXT`|`account_mappings.updated_at timestamptz`|REVIEW|

</details>

<details>
<summary>accounting_period_events · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`accounting_period_events.id uuid`|REVIEW|
|`year_month`|`TEXT`|غير محسوم|REVIEW|
|`action`|`TEXT`|`accounting_period_events.action text`|REVIEW|
|`actor_id`|`INTEGER`|`accounting_period_events.actor_id uuid`|REVIEW|
|`reason`|`TEXT`|`accounting_period_events.reason text`|REVIEW|
|`occurred_at`|`TEXT`|`accounting_period_events.occurred_at timestamptz`|REVIEW|

</details>

<details>
<summary>accounting_periods · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`accounting_periods.id uuid`|REVIEW|
|`year_month`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|`accounting_periods.status text`|REVIEW|
|`closed_at`|`TEXT`|`accounting_periods.closed_at timestamptz`|REVIEW|
|`closed_by`|`INTEGER`|`accounting_periods.closed_by uuid`|REVIEW|
|`notes`|`TEXT`|`accounting_periods.notes text`|REVIEW|
|`created_at`|`TEXT`|`accounting_periods.created_at timestamptz`|REVIEW|

</details>

<details>
<summary>accounts · 8 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`accounts.id uuid`|REVIEW|
|`code`|`TEXT`|`accounts.code text`|REVIEW|
|`name`|`TEXT`|`accounts.name text`|REVIEW|
|`account_type`|`TEXT`|`accounts.account_type text`|REVIEW|
|`parent_id`|`INTEGER`|`accounts.parent_id uuid`|REVIEW|
|`active`|`INTEGER`|`accounts.active bool`|REVIEW|
|`system_key`|`TEXT`|`accounts.system_key text`|REVIEW|
|`created_at`|`TEXT`|`accounts.created_at timestamptz`|REVIEW|

</details>

<details>
<summary>apk_releases · 12 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`version_code`|`INTEGER`|غير محسوم|REVIEW|
|`version_name`|`TEXT`|غير محسوم|REVIEW|
|`source_revision`|`TEXT`|غير محسوم|REVIEW|
|`source_tree_dirty`|`INTEGER`|غير محسوم|REVIEW|
|`apk_sha256`|`TEXT`|غير محسوم|REVIEW|
|`signer_certificate_sha256`|`TEXT`|غير محسوم|REVIEW|
|`artifact_path`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`published_by`|`INTEGER`|غير محسوم|REVIEW|
|`published_at`|`TEXT`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>attendance_overtime_requests · 11 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|غير محسوم|REVIEW|
|`work_date`|`TEXT`|غير محسوم|REVIEW|
|`requested_by`|`INTEGER`|غير محسوم|REVIEW|
|`reason`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`supervisor_id`|`INTEGER`|غير محسوم|REVIEW|
|`supervisor_note`|`TEXT`|غير محسوم|REVIEW|
|`decided_at`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>attendance_overtime_sessions · 26 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`request_id`|`INTEGER`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|غير محسوم|REVIEW|
|`work_date`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`clock_in_time`|`TEXT`|غير محسوم|REVIEW|
|`clock_in_source`|`TEXT`|غير محسوم|REVIEW|
|`clock_in_lat`|`REAL`|غير محسوم|REVIEW|
|`clock_in_lng`|`REAL`|غير محسوم|REVIEW|
|`clock_in_accuracy`|`REAL`|غير محسوم|REVIEW|
|`clock_in_location_at`|`TEXT`|غير محسوم|REVIEW|
|`clock_in_biometric_verified`|`INTEGER`|غير محسوم|REVIEW|
|`clock_out_time`|`TEXT`|غير محسوم|REVIEW|
|`clock_out_source`|`TEXT`|غير محسوم|REVIEW|
|`clock_out_lat`|`REAL`|غير محسوم|REVIEW|
|`clock_out_lng`|`REAL`|غير محسوم|REVIEW|
|`clock_out_accuracy`|`REAL`|غير محسوم|REVIEW|
|`clock_out_location_at`|`TEXT`|غير محسوم|REVIEW|
|`clock_out_biometric_verified`|`INTEGER`|غير محسوم|REVIEW|
|`clock_out_admin_note`|`TEXT`|غير محسوم|REVIEW|
|`total_hours`|`REAL`|غير محسوم|REVIEW|
|`overtime_hours`|`REAL`|غير محسوم|REVIEW|
|`normal_overtime_hours`|`REAL`|غير محسوم|REVIEW|
|`holiday_overtime_hours`|`REAL`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>audit_log · 8 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`audit_log.id uuid`|REVIEW|
|`actor_id`|`INTEGER`|`audit_log.actor_id uuid`|REVIEW|
|`action`|`TEXT`|`audit_log.action text`|REVIEW|
|`entity_type`|`TEXT`|`audit_log.entity_type text`|REVIEW|
|`entity_id`|`INTEGER`|`audit_log.entity_id uuid`|REVIEW|
|`old_values_json`|`TEXT`|غير محسوم|REVIEW|
|`new_values_json`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>cib_public_sites · 13 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`external_id`|`TEXT`|غير محسوم|REVIEW|
|`source`|`TEXT`|غير محسوم|REVIEW|
|`site_type`|`TEXT`|غير محسوم|REVIEW|
|`name_ar`|`TEXT`|غير محسوم|REVIEW|
|`name_en`|`TEXT`|غير محسوم|REVIEW|
|`governorate`|`TEXT`|غير محسوم|REVIEW|
|`address`|`TEXT`|غير محسوم|REVIEW|
|`latitude`|`REAL`|غير محسوم|REVIEW|
|`longitude`|`REAL`|غير محسوم|REVIEW|
|`verified_at`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>cib_site_machine_links · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`site_id`|`INTEGER`|غير محسوم|REVIEW|
|`machine_id`|`INTEGER`|غير محسوم|REVIEW|
|`match_method`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>client_machines · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`client_id`|`INTEGER`|غير محسوم|REVIEW|
|`machine_id`|`INTEGER`|غير محسوم|REVIEW|
|`site_area`|`TEXT`|غير محسوم|REVIEW|
|`active`|`INTEGER`|غير محسوم|REVIEW|
|`first_seen_at`|`TEXT`|غير محسوم|REVIEW|
|`last_seen_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>clients · 16 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`clients.id uuid`|REVIEW|
|`code`|`TEXT`|غير محسوم|REVIEW|
|`name`|`TEXT`|`clients.name text`|REVIEW|
|`name_ar`|`TEXT`|`clients.name_ar text`|REVIEW|
|`name_en`|`TEXT`|`clients.name_en text`|REVIEW|
|`contact_name`|`TEXT`|`clients.contact_name text`|REVIEW|
|`phone`|`TEXT`|`clients.phone text`|REVIEW|
|`email`|`TEXT`|`clients.email text`|REVIEW|
|`address`|`TEXT`|`clients.address text`|REVIEW|
|`notes`|`TEXT`|`clients.notes text`|REVIEW|
|`primary_color`|`TEXT`|`clients.primary_color text`|REVIEW|
|`secondary_color`|`TEXT`|`clients.secondary_color text`|REVIEW|
|`logo_path`|`TEXT`|غير محسوم|REVIEW|
|`storage_code`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|`clients.created_at timestamptz`|REVIEW|
|`deleted_at`|`TEXT`|`clients.deleted_at timestamptz`|REVIEW|

</details>

<details>
<summary>employee_daily_attendance · 28 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|غير محسوم|REVIEW|
|`work_date`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`overtime_hours`|`REAL`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`normal_overtime_hours`|`REAL`|غير محسوم|REVIEW|
|`holiday_overtime_hours`|`REAL`|غير محسوم|REVIEW|
|`clock_in_time`|`TEXT`|غير محسوم|REVIEW|
|`clock_in_source`|`TEXT`|غير محسوم|REVIEW|
|`clock_in_lat`|`REAL`|غير محسوم|REVIEW|
|`clock_in_lng`|`REAL`|غير محسوم|REVIEW|
|`clock_out_time`|`TEXT`|غير محسوم|REVIEW|
|`clock_out_source`|`TEXT`|غير محسوم|REVIEW|
|`total_hours`|`REAL`|غير محسوم|REVIEW|
|`regular_hours`|`REAL`|غير محسوم|REVIEW|
|`overtime_status`|`TEXT`|غير محسوم|REVIEW|
|`overtime_approved_by`|`INTEGER`|غير محسوم|REVIEW|
|`clock_out_admin_note`|`TEXT`|غير محسوم|REVIEW|
|`clock_in_accuracy`|`REAL`|غير محسوم|REVIEW|
|`clock_in_location_at`|`TEXT`|غير محسوم|REVIEW|
|`clock_out_lat`|`REAL`|غير محسوم|REVIEW|
|`clock_out_lng`|`REAL`|غير محسوم|REVIEW|
|`clock_out_accuracy`|`REAL`|غير محسوم|REVIEW|
|`clock_out_location_at`|`TEXT`|غير محسوم|REVIEW|
|`clock_in_biometric_verified`|`INTEGER`|غير محسوم|REVIEW|
|`clock_out_biometric_verified`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>employee_payroll_adjustments · 10 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|غير محسوم|REVIEW|
|`month_year`|`TEXT`|غير محسوم|REVIEW|
|`kind`|`TEXT`|غير محسوم|REVIEW|
|`amount_cents`|`INTEGER`|غير محسوم|REVIEW|
|`description`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`deleted_at`|`TEXT`|غير محسوم|REVIEW|
|`deleted_by`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>employee_salary_advances · 9 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|غير محسوم|REVIEW|
|`month_year`|`TEXT`|غير محسوم|REVIEW|
|`amount_cents`|`INTEGER`|غير محسوم|REVIEW|
|`treasury_entry_id`|`INTEGER`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`settled_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>employee_tool_custody · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|غير محسوم|REVIEW|
|`tool_name`|`TEXT`|غير محسوم|REVIEW|
|`serial_number`|`TEXT`|غير محسوم|REVIEW|
|`issued_at`|`TEXT`|غير محسوم|REVIEW|
|`returned_at`|`TEXT`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>employees · 15 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`employees.id uuid`|REVIEW|
|`name`|`TEXT`|غير محسوم|REVIEW|
|`department`|`TEXT`|غير محسوم|REVIEW|
|`job_title`|`TEXT`|غير محسوم|REVIEW|
|`phone`|`TEXT`|غير محسوم|REVIEW|
|`national_id`|`TEXT`|غير محسوم|REVIEW|
|`base_salary_cents`|`INTEGER`|غير محسوم|REVIEW|
|`can_login`|`INTEGER`|غير محسوم|REVIEW|
|`user_id`|`INTEGER`|غير محسوم|REVIEW|
|`active`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|`employees.created_at timestamptz`|REVIEW|
|`deleted_at`|`TEXT`|`employees.deleted_at timestamptz`|REVIEW|
|`daily_rate_cents`|`INTEGER`|غير محسوم|REVIEW|
|`hire_date`|`TEXT`|غير محسوم|REVIEW|
|`department_label`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>finance_purchase_invoice_operations · 5 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`actor_id`|`INTEGER`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`invoice_id`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>finance_settlement_operations · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`actor_id`|`INTEGER`|غير محسوم|REVIEW|
|`operation_type`|`TEXT`|غير محسوم|REVIEW|
|`invoice_id`|`INTEGER`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`response_json`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>goods_receipt_items · 9 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`goods_receipt_id`|`INTEGER`|غير محسوم|REVIEW|
|`po_item_id`|`INTEGER`|غير محسوم|REVIEW|
|`material_id`|`INTEGER`|غير محسوم|REVIEW|
|`quantity_received`|`REAL`|غير محسوم|REVIEW|
|`quantity_accepted`|`REAL`|غير محسوم|REVIEW|
|`quantity_rejected`|`REAL`|غير محسوم|REVIEW|
|`warehouse`|`TEXT`|غير محسوم|REVIEW|
|`inventory_movement_id`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>goods_receipt_operations · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`actor_id`|`INTEGER`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`goods_receipt_id`|`INTEGER`|غير محسوم|REVIEW|
|`response_json`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>goods_receipts · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`goods_receipts.id uuid`|REVIEW|
|`receipt_code`|`TEXT`|غير محسوم|REVIEW|
|`purchase_order_id`|`INTEGER`|غير محسوم|REVIEW|
|`status`|`TEXT`|`goods_receipts.status text`|REVIEW|
|`received_by`|`INTEGER`|`goods_receipts.received_by uuid`|REVIEW|
|`received_at`|`TEXT`|`goods_receipts.received_at timestamptz`|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>inventory_issue_operations · 5 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`actor_id`|`INTEGER`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`response_json`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>inventory_movements · 14 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`material_id`|`INTEGER`|غير محسوم|REVIEW|
|`offcut_id`|`INTEGER`|غير محسوم|REVIEW|
|`kind`|`TEXT`|غير محسوم|REVIEW|
|`quantity`|`REAL`|غير محسوم|REVIEW|
|`warehouse`|`TEXT`|غير محسوم|REVIEW|
|`reference`|`TEXT`|غير محسوم|REVIEW|
|`source_type`|`TEXT`|غير محسوم|REVIEW|
|`source_id`|`INTEGER`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`unit_cost_cents`|`INTEGER`|غير محسوم|REVIEW|
|`design_file_id`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>inventory_reservation_operations · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`actor_id`|`INTEGER`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`reservation_id`|`INTEGER`|غير محسوم|REVIEW|
|`response_json`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>inventory_reservations · 11 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`workshop_order_id`|`INTEGER`|غير محسوم|REVIEW|
|`material_id`|`INTEGER`|غير محسوم|REVIEW|
|`offcut_id`|`INTEGER`|غير محسوم|REVIEW|
|`warehouse`|`TEXT`|غير محسوم|REVIEW|
|`reserved_quantity`|`REAL`|غير محسوم|REVIEW|
|`design_file_id`|`INTEGER`|غير محسوم|REVIEW|
|`cut_snapshot_id`|`INTEGER`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>invoice_items · 10 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`invoice_items.id uuid`|REVIEW|
|`invoice_id`|`INTEGER`|`invoice_items.invoice_id uuid`|REVIEW|
|`line_number`|`INTEGER`|غير محسوم|REVIEW|
|`material_id`|`INTEGER`|غير محسوم|REVIEW|
|`material_code`|`TEXT`|غير محسوم|REVIEW|
|`material_name`|`TEXT`|غير محسوم|REVIEW|
|`unit`|`TEXT`|غير محسوم|REVIEW|
|`quantity`|`REAL`|`invoice_items.quantity numeric`|REVIEW|
|`unit_cost_cents`|`INTEGER`|غير محسوم|REVIEW|
|`line_total_cents`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>invoices · 21 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`invoices.id uuid`|REVIEW|
|`code`|`TEXT`|غير محسوم|REVIEW|
|`kind`|`TEXT`|`invoices.kind text`|REVIEW|
|`client_id`|`INTEGER`|`invoices.client_id uuid`|REVIEW|
|`workshop_order_id`|`INTEGER`|غير محسوم|REVIEW|
|`purchase_order_id`|`INTEGER`|غير محسوم|REVIEW|
|`goods_receipt_id`|`INTEGER`|غير محسوم|REVIEW|
|`supplier`|`TEXT`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|غير محسوم|REVIEW|
|`subtotal_cents`|`INTEGER`|غير محسوم|REVIEW|
|`tax_cents`|`INTEGER`|غير محسوم|REVIEW|
|`total_cents`|`INTEGER`|غير محسوم|REVIEW|
|`paid_total_cents`|`INTEGER`|غير محسوم|REVIEW|
|`remaining_cents`|`INTEGER`|غير محسوم|REVIEW|
|`payment_status`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|`invoices.status text`|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|`invoices.created_by uuid`|REVIEW|
|`created_at`|`TEXT`|`invoices.created_at timestamptz`|REVIEW|
|`deleted_at`|`TEXT`|`invoices.deleted_at timestamptz`|REVIEW|
|`quotation_id`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>journal_entries · 13 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`journal_entries.id uuid`|REVIEW|
|`source_type`|`TEXT`|`journal_entries.source_type text`|REVIEW|
|`source_id`|`TEXT`|`journal_entries.source_id uuid`|REVIEW|
|`source_key`|`TEXT`|غير محسوم|REVIEW|
|`entry_date`|`TEXT`|غير محسوم|REVIEW|
|`description`|`TEXT`|`journal_entries.description text`|REVIEW|
|`status`|`TEXT`|`journal_entries.status text`|REVIEW|
|`total_debit_cents`|`INTEGER`|غير محسوم|REVIEW|
|`total_credit_cents`|`INTEGER`|غير محسوم|REVIEW|
|`reverses_entry_id`|`INTEGER`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`posted_at`|`TEXT`|`journal_entries.posted_at timestamptz`|REVIEW|

</details>

<details>
<summary>journal_lines · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`journal_lines.id uuid`|REVIEW|
|`journal_entry_id`|`INTEGER`|`journal_lines.journal_entry_id uuid`|REVIEW|
|`line_number`|`INTEGER`|غير محسوم|REVIEW|
|`account_id`|`INTEGER`|`journal_lines.account_id uuid`|REVIEW|
|`description`|`TEXT`|`journal_lines.description text`|REVIEW|
|`debit_cents`|`INTEGER`|غير محسوم|REVIEW|
|`credit_cents`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>ledger_event_account_mappings · 10 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`event_key`|`TEXT`|غير محسوم|REVIEW|
|`line_key`|`TEXT`|غير محسوم|REVIEW|
|`side`|`TEXT`|غير محسوم|REVIEW|
|`account_id`|`INTEGER`|غير محسوم|REVIEW|
|`effective_from`|`TEXT`|غير محسوم|REVIEW|
|`approval_source`|`TEXT`|غير محسوم|REVIEW|
|`approved`|`INTEGER`|غير محسوم|REVIEW|
|`updated_by`|`INTEGER`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>machine_correction_rename_operations · 10 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`correction_id`|`INTEGER`|غير محسوم|REVIEW|
|`machine_id`|`INTEGER`|غير محسوم|REVIEW|
|`old_code`|`TEXT`|غير محسوم|REVIEW|
|`old_name_ar`|`TEXT`|غير محسوم|REVIEW|
|`new_code`|`TEXT`|غير محسوم|REVIEW|
|`new_name_ar`|`TEXT`|غير محسوم|REVIEW|
|`targets_json`|`TEXT`|غير محسوم|REVIEW|
|`state`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>machine_correction_requests · 18 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`action_uuid`|`TEXT`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`rep_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`machine_id`|`INTEGER`|غير محسوم|REVIEW|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`reported_code`|`TEXT`|غير محسوم|REVIEW|
|`reported_name`|`TEXT`|غير محسوم|REVIEW|
|`note`|`TEXT`|غير محسوم|REVIEW|
|`evidence_data`|`BLOB`|غير محسوم|REVIEW|
|`evidence_content_type`|`TEXT`|غير محسوم|REVIEW|
|`location_json`|`TEXT`|غير محسوم|REVIEW|
|`captured_at`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`resolved_machine_id`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|
|`request_type`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>machine_correction_reviews · 8 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`correction_id`|`INTEGER`|غير محسوم|REVIEW|
|`action`|`TEXT`|غير محسوم|REVIEW|
|`resolved_machine_id`|`INTEGER`|غير محسوم|REVIEW|
|`review_note`|`TEXT`|غير محسوم|REVIEW|
|`actor_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`approved_code`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>machine_notes_history · 9 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`machine_id`|`INTEGER`|غير محسوم|REVIEW|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`author_id`|`INTEGER`|غير محسوم|REVIEW|
|`author_name`|`TEXT`|غير محسوم|REVIEW|
|`author_role`|`TEXT`|غير محسوم|REVIEW|
|`note`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>machines · 15 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`machines.id uuid`|REVIEW|
|`code`|`TEXT`|`machines.code text`|REVIEW|
|`name_ar`|`TEXT`|`machines.name_ar text`|REVIEW|
|`name_en`|`TEXT`|`machines.name_en text`|REVIEW|
|`area`|`TEXT`|غير محسوم|REVIEW|
|`latitude`|`REAL`|`machines.latitude numeric`|REVIEW|
|`longitude`|`REAL`|`machines.longitude numeric`|REVIEW|
|`is_location_locked`|`INTEGER`|غير محسوم|REVIEW|
|`geofence_radius_meters`|`INTEGER`|`machines.geofence_radius_meters int4`|REVIEW|
|`area_name`|`TEXT`|غير محسوم|REVIEW|
|`active`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|`machines.created_at timestamptz`|REVIEW|
|`updated_at`|`TEXT`|`machines.updated_at timestamptz`|REVIEW|
|`deleted_at`|`TEXT`|`machines.deleted_at timestamptz`|REVIEW|
|`maintenance_note`|`TEXT`|`machines.maintenance_note text`|REVIEW|

</details>

<details>
<summary>maintenance_action_types · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`code`|`TEXT`|غير محسوم|REVIEW|
|`name`|`TEXT`|غير محسوم|REVIEW|
|`active`|`INTEGER`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_card_deletion_operations · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`targets_json`|`TEXT`|غير محسوم|REVIEW|
|`state`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_card_follow_ups · 18 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`assigned_employee_id`|`INTEGER`|غير محسوم|REVIEW|
|`assigned_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`assigned_employee_name_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`note`|`TEXT`|غير محسوم|REVIEW|
|`due_date`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`reminder_sent_at`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`updated_by`|`INTEGER`|غير محسوم|REVIEW|
|`completed_by`|`INTEGER`|غير محسوم|REVIEW|
|`cancelled_by`|`INTEGER`|غير محسوم|REVIEW|
|`completed_at`|`TEXT`|غير محسوم|REVIEW|
|`cancelled_at`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_card_inspection_details · 14 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`reason_id`|`INTEGER`|غير محسوم|REVIEW|
|`reason_label_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`category_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`category_group_id`|`INTEGER`|غير محسوم|REVIEW|
|`action_type_id`|`INTEGER`|غير محسوم|REVIEW|
|`action_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`part_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`note`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`updated_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_card_lines · 13 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`reason_id`|`INTEGER`|غير محسوم|REVIEW|
|`reason_label_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`category_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`action_meaning_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`quantity`|`INTEGER`|غير محسوم|REVIEW|
|`unit_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`quantity_provenance`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`updated_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_card_photo_deletions · 14 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`photo_kind`|`TEXT`|غير محسوم|REVIEW|
|`photo_id`|`INTEGER`|غير محسوم|REVIEW|
|`phase`|`TEXT`|غير محسوم|REVIEW|
|`filename`|`TEXT`|غير محسوم|REVIEW|
|`stored_path`|`TEXT`|غير محسوم|REVIEW|
|`list_position`|`INTEGER`|غير محسوم|REVIEW|
|`rotation_angle`|`INTEGER`|غير محسوم|REVIEW|
|`rotated_path`|`TEXT`|غير محسوم|REVIEW|
|`deleted_by`|`INTEGER`|غير محسوم|REVIEW|
|`deleted_at`|`TEXT`|غير محسوم|REVIEW|
|`expires_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_card_photo_reviews · 10 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`revision`|`INTEGER`|غير محسوم|REVIEW|
|`content_hash`|`TEXT`|غير محسوم|REVIEW|
|`submitted_by`|`INTEGER`|غير محسوم|REVIEW|
|`submitted_at`|`TEXT`|غير محسوم|REVIEW|
|`reviewed_by`|`INTEGER`|غير محسوم|REVIEW|
|`reviewed_at`|`TEXT`|غير محسوم|REVIEW|
|`review_note`|`TEXT`|غير محسوم|REVIEW|
|`provenance`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_card_photo_rotations · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`phase`|`TEXT`|غير محسوم|REVIEW|
|`filename`|`TEXT`|غير محسوم|REVIEW|
|`angle`|`INTEGER`|غير محسوم|REVIEW|
|`updated_by`|`INTEGER`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|
|`rotated_path`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_cards · 14 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`maintenance_cards.id uuid`|REVIEW|
|`order_id`|`INTEGER`|`maintenance_cards.order_id uuid`|REVIEW|
|`machine_id`|`INTEGER`|`maintenance_cards.machine_id uuid`|REVIEW|
|`before_photos_json`|`TEXT`|غير محسوم|REVIEW|
|`after_photos_json`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|`maintenance_cards.status text`|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`reason_ids_json`|`TEXT`|غير محسوم|REVIEW|
|`archived_at`|`TEXT`|غير محسوم|REVIEW|
|`archived_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|`maintenance_cards.created_at timestamptz`|REVIEW|
|`updated_at`|`TEXT`|`maintenance_cards.updated_at timestamptz`|REVIEW|
|`deleted_at`|`TEXT`|`maintenance_cards.deleted_at timestamptz`|REVIEW|
|`reason_id`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_machine_decommission_operations · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`machine_id`|`INTEGER`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`targets_json`|`TEXT`|غير محسوم|REVIEW|
|`state`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_order_deletion_operations · 8 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`client_code`|`TEXT`|غير محسوم|REVIEW|
|`order_code`|`TEXT`|غير محسوم|REVIEW|
|`original_path`|`TEXT`|غير محسوم|REVIEW|
|`staged_path`|`TEXT`|غير محسوم|REVIEW|
|`state`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_order_reps · 4 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`user_id`|`INTEGER`|غير محسوم|REVIEW|
|`assigned_by`|`INTEGER`|غير محسوم|REVIEW|
|`assigned_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_order_technicians · 2 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_orders · 17 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`maintenance_orders.id uuid`|REVIEW|
|`order_code`|`TEXT`|غير محسوم|REVIEW|
|`client_id`|`INTEGER`|غير محسوم|REVIEW|
|`status`|`TEXT`|`maintenance_orders.status text`|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`warranty_period_months`|`INTEGER`|غير محسوم|REVIEW|
|`petty_cash_disbursed_cents`|`INTEGER`|غير محسوم|REVIEW|
|`actual_expenses_cents`|`INTEGER`|غير محسوم|REVIEW|
|`petty_cash_refund_cents`|`INTEGER`|غير محسوم|REVIEW|
|`archived_at`|`TEXT`|غير محسوم|REVIEW|
|`archived_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|`maintenance_orders.created_by uuid`|REVIEW|
|`created_at`|`TEXT`|`maintenance_orders.created_at timestamptz`|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|
|`deleted_at`|`TEXT`|`maintenance_orders.deleted_at timestamptz`|REVIEW|
|`area`|`TEXT`|غير محسوم|REVIEW|
|`archive_month`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_reason_categories · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`code`|`TEXT`|غير محسوم|REVIEW|
|`name`|`TEXT`|غير محسوم|REVIEW|
|`active`|`INTEGER`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_reason_versions · 9 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`reason_id`|`INTEGER`|غير محسوم|REVIEW|
|`name`|`TEXT`|غير محسوم|REVIEW|
|`category`|`TEXT`|غير محسوم|REVIEW|
|`action_meaning`|`TEXT`|غير محسوم|REVIEW|
|`is_countable`|`INTEGER`|غير محسوم|REVIEW|
|`unit`|`TEXT`|غير محسوم|REVIEW|
|`changed_by`|`INTEGER`|غير محسوم|REVIEW|
|`changed_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_reasons · 9 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`name`|`TEXT`|غير محسوم|REVIEW|
|`active`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`category`|`TEXT`|غير محسوم|REVIEW|
|`action_meaning`|`TEXT`|غير محسوم|REVIEW|
|`is_countable`|`INTEGER`|غير محسوم|REVIEW|
|`unit`|`TEXT`|غير محسوم|REVIEW|
|`category_group_id`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_rep_photo_edits · 2 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`photo_id`|`INTEGER`|غير محسوم|REVIEW|
|`display_phase`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_unmatched_folder_deletion_operations · 10 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`folder_id`|`INTEGER`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`client_code`|`TEXT`|غير محسوم|REVIEW|
|`order_code`|`TEXT`|غير محسوم|REVIEW|
|`folder_name`|`TEXT`|غير محسوم|REVIEW|
|`source_name`|`TEXT`|غير محسوم|REVIEW|
|`targets_json`|`TEXT`|غير محسوم|REVIEW|
|`state`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>maintenance_unmatched_folders · 13 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`maintenance_unmatched_folders.id uuid`|REVIEW|
|`order_id`|`INTEGER`|`maintenance_unmatched_folders.order_id uuid`|REVIEW|
|`folder_name`|`TEXT`|`maintenance_unmatched_folders.folder_name text`|REVIEW|
|`source_name`|`TEXT`|غير محسوم|REVIEW|
|`before_photos_json`|`TEXT`|غير محسوم|REVIEW|
|`after_photos_json`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|`maintenance_unmatched_folders.status text`|REVIEW|
|`bound_machine_id`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|`maintenance_unmatched_folders.created_at timestamptz`|REVIEW|
|`bound_at`|`TEXT`|غير محسوم|REVIEW|
|`is_duplicate`|`INTEGER`|غير محسوم|REVIEW|
|`duplicate_of_folder`|`TEXT`|غير محسوم|REVIEW|
|`duplicate_machine_id`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>material_catalog_reference_prices · 12 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`catalog_id`|`INTEGER`|غير محسوم|REVIEW|
|`grade_label`|`TEXT`|غير محسوم|REVIEW|
|`list_key`|`TEXT`|غير محسوم|REVIEW|
|`price_cents`|`INTEGER`|غير محسوم|REVIEW|
|`currency`|`TEXT`|غير محسوم|REVIEW|
|`price_unit`|`TEXT`|غير محسوم|REVIEW|
|`effective_date`|`TEXT`|غير محسوم|REVIEW|
|`source_document`|`TEXT`|غير محسوم|REVIEW|
|`source_sha256`|`TEXT`|غير محسوم|REVIEW|
|`source_page`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>material_catalogs · 18 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`material_catalogs.id uuid`|REVIEW|
|`name`|`TEXT`|`material_catalogs.name text`|REVIEW|
|`category`|`TEXT`|غير محسوم|REVIEW|
|`item_kind`|`TEXT`|غير محسوم|REVIEW|
|`stock_unit`|`TEXT`|غير محسوم|REVIEW|
|`has_grades`|`INTEGER`|غير محسوم|REVIEW|
|`tracks_length`|`INTEGER`|غير محسوم|REVIEW|
|`tracks_width`|`INTEGER`|غير محسوم|REVIEW|
|`tracks_thickness`|`INTEGER`|غير محسوم|REVIEW|
|`tracks_color`|`INTEGER`|غير محسوم|REVIEW|
|`tracks_finish`|`INTEGER`|غير محسوم|REVIEW|
|`dimension_unit`|`TEXT`|غير محسوم|REVIEW|
|`active`|`INTEGER`|`material_catalogs.active bool`|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|
|`category_id`|`INTEGER`|`material_catalogs.category_id uuid`|REVIEW|
|`custom_fields_json`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>material_categories · 16 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`material_categories.id uuid`|REVIEW|
|`name`|`TEXT`|`material_categories.name text`|REVIEW|
|`item_kind`|`TEXT`|غير محسوم|REVIEW|
|`stock_unit`|`TEXT`|غير محسوم|REVIEW|
|`has_grades`|`INTEGER`|غير محسوم|REVIEW|
|`tracks_length`|`INTEGER`|غير محسوم|REVIEW|
|`tracks_width`|`INTEGER`|غير محسوم|REVIEW|
|`tracks_thickness`|`INTEGER`|غير محسوم|REVIEW|
|`tracks_color`|`INTEGER`|غير محسوم|REVIEW|
|`tracks_finish`|`INTEGER`|غير محسوم|REVIEW|
|`dimension_unit`|`TEXT`|غير محسوم|REVIEW|
|`custom_fields_json`|`TEXT`|غير محسوم|REVIEW|
|`active`|`INTEGER`|`material_categories.active bool`|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>material_reference_prices · 15 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`material_id`|`INTEGER`|غير محسوم|REVIEW|
|`list_key`|`TEXT`|غير محسوم|REVIEW|
|`grade_1_price_cents`|`INTEGER`|غير محسوم|REVIEW|
|`grade_2_price_cents`|`INTEGER`|غير محسوم|REVIEW|
|`grade_3_price_cents`|`INTEGER`|غير محسوم|REVIEW|
|`currency`|`TEXT`|غير محسوم|REVIEW|
|`price_unit`|`TEXT`|غير محسوم|REVIEW|
|`effective_date`|`TEXT`|غير محسوم|REVIEW|
|`sheet_weight_grams`|`INTEGER`|غير محسوم|REVIEW|
|`source_document`|`TEXT`|غير محسوم|REVIEW|
|`source_sha256`|`TEXT`|غير محسوم|REVIEW|
|`source_page`|`INTEGER`|غير محسوم|REVIEW|
|`tax_included`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>materials · 29 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`materials.id uuid`|REVIEW|
|`code`|`TEXT`|`materials.code text`|REVIEW|
|`name`|`TEXT`|`materials.name text`|REVIEW|
|`specification`|`TEXT`|غير محسوم|REVIEW|
|`unit`|`TEXT`|`materials.unit text`|REVIEW|
|`stock`|`REAL`|غير محسوم|REVIEW|
|`reserved_stock`|`REAL`|غير محسوم|REVIEW|
|`min_stock`|`REAL`|غير محسوم|REVIEW|
|`unit_cost_cents`|`INTEGER`|غير محسوم|REVIEW|
|`weighted_average_cost_cents`|`INTEGER`|غير محسوم|REVIEW|
|`replacement_cost_cents`|`INTEGER`|غير محسوم|REVIEW|
|`active`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|`materials.created_at timestamptz`|REVIEW|
|`deleted_at`|`TEXT`|غير محسوم|REVIEW|
|`family`|`TEXT`|غير محسوم|REVIEW|
|`sku`|`TEXT`|غير محسوم|REVIEW|
|`type`|`TEXT`|غير محسوم|REVIEW|
|`color`|`TEXT`|غير محسوم|REVIEW|
|`finish`|`TEXT`|غير محسوم|REVIEW|
|`thickness_mm`|`INTEGER`|غير محسوم|REVIEW|
|`thickness_microns`|`INTEGER`|غير محسوم|REVIEW|
|`width_mm`|`INTEGER`|غير محسوم|REVIEW|
|`height_mm`|`INTEGER`|غير محسوم|REVIEW|
|`barcode`|`TEXT`|غير محسوم|REVIEW|
|`is_customer_owned`|`INTEGER`|غير محسوم|REVIEW|
|`client_id`|`INTEGER`|غير محسوم|REVIEW|
|`catalog_id`|`INTEGER`|`materials.catalog_id uuid`|REVIEW|
|`grade_label`|`TEXT`|غير محسوم|REVIEW|
|`custom_attributes_json`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>monthly_business_targets · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`effective_month`|`TEXT`|غير محسوم|REVIEW|
|`sales_target_cents`|`INTEGER`|غير محسوم|REVIEW|
|`fixed_expense_budget_cents`|`INTEGER`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>n8n_event_deliveries · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`event_id`|`INTEGER`|غير محسوم|REVIEW|
|`attempts`|`INTEGER`|غير محسوم|REVIEW|
|`next_attempt_at`|`TEXT`|غير محسوم|REVIEW|
|`delivered_at`|`TEXT`|`n8n_event_deliveries.delivered_at timestamptz`|REVIEW|
|`last_error`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>native_device_session_tokens · 5 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`token_hash`|`TEXT`|غير محسوم|REVIEW|
|`session_id`|`TEXT`|غير محسوم|REVIEW|
|`family_id`|`TEXT`|غير محسوم|REVIEW|
|`generation`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>native_device_sessions · 14 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`TEXT`|غير محسوم|REVIEW|
|`user_id`|`INTEGER`|غير محسوم|REVIEW|
|`device_id`|`TEXT`|غير محسوم|REVIEW|
|`device_name`|`TEXT`|غير محسوم|REVIEW|
|`app_version`|`TEXT`|غير محسوم|REVIEW|
|`refresh_token_hash`|`TEXT`|غير محسوم|REVIEW|
|`token_family_id`|`TEXT`|غير محسوم|REVIEW|
|`family_generation`|`INTEGER`|غير محسوم|REVIEW|
|`offline_lease_expires_at`|`TEXT`|غير محسوم|REVIEW|
|`refresh_expires_at`|`TEXT`|غير محسوم|REVIEW|
|`last_used_at`|`TEXT`|غير محسوم|REVIEW|
|`revoked_at`|`TEXT`|غير محسوم|REVIEW|
|`revocation_reason`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>operations_event_outbox · 4 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`publication_key`|`TEXT`|غير محسوم|REVIEW|
|`event_type`|`TEXT`|غير محسوم|REVIEW|
|`payload_json`|`TEXT`|غير محسوم|REVIEW|
|`occurred_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>operations_events · 5 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`event_id`|`INTEGER`|`operations_events.event_id uuid`|REVIEW|
|`event_type`|`TEXT`|`operations_events.event_type text`|REVIEW|
|`payload_json`|`TEXT`|غير محسوم|REVIEW|
|`occurred_at`|`TEXT`|`operations_events.occurred_at timestamptz`|REVIEW|
|`publication_key`|`TEXT`|`operations_events.publication_key text`|REVIEW|

</details>

<details>
<summary>payroll_line_advances · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`payroll_run_id`|`INTEGER`|غير محسوم|REVIEW|
|`payroll_line_id`|`INTEGER`|`payroll_line_advances.payroll_line_id uuid`|REVIEW|
|`advance_id`|`INTEGER`|`payroll_line_advances.advance_id uuid`|REVIEW|
|`amount_cents`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>payroll_lines · 21 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`payroll_lines.id uuid`|REVIEW|
|`run_id`|`INTEGER`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|`payroll_lines.employee_id uuid`|REVIEW|
|`base_salary_cents`|`INTEGER`|غير محسوم|REVIEW|
|`present_days`|`INTEGER`|غير محسوم|REVIEW|
|`absent_days`|`INTEGER`|غير محسوم|REVIEW|
|`overtime_hours`|`REAL`|غير محسوم|REVIEW|
|`overtime_amount_cents`|`INTEGER`|غير محسوم|REVIEW|
|`deductions_cents`|`INTEGER`|غير محسوم|REVIEW|
|`net_salary_cents`|`INTEGER`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`normal_overtime_hours`|`REAL`|غير محسوم|REVIEW|
|`holiday_overtime_hours`|`REAL`|غير محسوم|REVIEW|
|`normal_overtime_amount_cents`|`INTEGER`|غير محسوم|REVIEW|
|`holiday_overtime_amount_cents`|`INTEGER`|غير محسوم|REVIEW|
|`bonus_cents`|`INTEGER`|غير محسوم|REVIEW|
|`advances_cents`|`INTEGER`|غير محسوم|REVIEW|
|`absence_deduction_cents`|`INTEGER`|غير محسوم|REVIEW|
|`other_deductions_cents`|`INTEGER`|غير محسوم|REVIEW|
|`employee_name`|`TEXT`|غير محسوم|REVIEW|
|`department`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>payroll_runs · 16 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`payroll_runs.id uuid`|REVIEW|
|`month_year`|`TEXT`|غير محسوم|REVIEW|
|`total_base_cents`|`INTEGER`|غير محسوم|REVIEW|
|`total_overtime_cents`|`INTEGER`|غير محسوم|REVIEW|
|`total_deductions_cents`|`INTEGER`|غير محسوم|REVIEW|
|`net_total_cents`|`INTEGER`|غير محسوم|REVIEW|
|`status`|`TEXT`|`payroll_runs.status text`|REVIEW|
|`finalized_at`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|`payroll_runs.created_at timestamptz`|REVIEW|
|`total_bonus_cents`|`INTEGER`|غير محسوم|REVIEW|
|`total_advances_cents`|`INTEGER`|غير محسوم|REVIEW|
|`disbursed_at`|`TEXT`|غير محسوم|REVIEW|
|`disbursed_treasury_entry_id`|`INTEGER`|غير محسوم|REVIEW|
|`reconciled_at`|`TEXT`|غير محسوم|REVIEW|
|`reconciled_by`|`INTEGER`|غير محسوم|REVIEW|
|`reconcile_reason`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>product_quotations · 23 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`quotation_code`|`TEXT`|غير محسوم|REVIEW|
|`client_id`|`INTEGER`|غير محسوم|REVIEW|
|`title`|`TEXT`|غير محسوم|REVIEW|
|`product_type`|`TEXT`|غير محسوم|REVIEW|
|`specifications_json`|`TEXT`|غير محسوم|REVIEW|
|`target_margin`|`REAL`|غير محسوم|REVIEW|
|`estimated_cost_cents`|`INTEGER`|غير محسوم|REVIEW|
|`net_sale_price_cents`|`INTEGER`|غير محسوم|REVIEW|
|`tax_cents`|`INTEGER`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`approved_by`|`INTEGER`|غير محسوم|REVIEW|
|`approved_at`|`TEXT`|غير محسوم|REVIEW|
|`estimate_started_at`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|
|`deleted_at`|`TEXT`|غير محسوم|REVIEW|
|`sales_tax_rate_bps`|`INTEGER`|غير محسوم|REVIEW|
|`gross_total_cents`|`INTEGER`|غير محسوم|REVIEW|
|`recipe_code`|`TEXT`|غير محسوم|REVIEW|
|`recipe_version`|`INTEGER`|غير محسوم|REVIEW|
|`inventory_mode`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>purchase_order_items · 8 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`purchase_order_id`|`INTEGER`|غير محسوم|REVIEW|
|`material_id`|`INTEGER`|غير محسوم|REVIEW|
|`purchase_request_id`|`INTEGER`|غير محسوم|REVIEW|
|`quantity`|`REAL`|غير محسوم|REVIEW|
|`unit_cost_cents`|`INTEGER`|غير محسوم|REVIEW|
|`line_total_cents`|`INTEGER`|غير محسوم|REVIEW|
|`received_quantity`|`REAL`|غير محسوم|REVIEW|

</details>

<details>
<summary>purchase_orders · 12 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`po_code`|`TEXT`|غير محسوم|REVIEW|
|`supplier`|`TEXT`|غير محسوم|REVIEW|
|`workshop_order_id`|`INTEGER`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`approved_by`|`INTEGER`|غير محسوم|REVIEW|
|`approved_at`|`TEXT`|غير محسوم|REVIEW|
|`expected_date`|`TEXT`|غير محسوم|REVIEW|
|`total_cents`|`INTEGER`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>purchase_requests · 9 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`request_code`|`TEXT`|غير محسوم|REVIEW|
|`workshop_order_id`|`INTEGER`|غير محسوم|REVIEW|
|`material_id`|`INTEGER`|غير محسوم|REVIEW|
|`requested_quantity`|`REAL`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>quotation_cut_snapshots · 14 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`quotation_id`|`INTEGER`|غير محسوم|REVIEW|
|`version_number`|`INTEGER`|غير محسوم|REVIEW|
|`kind`|`TEXT`|غير محسوم|REVIEW|
|`algorithm_version`|`TEXT`|غير محسوم|REVIEW|
|`input_fingerprint`|`TEXT`|غير محسوم|REVIEW|
|`price_fingerprint`|`TEXT`|غير محسوم|REVIEW|
|`stock_fingerprint`|`TEXT`|غير محسوم|REVIEW|
|`stale`|`INTEGER`|غير محسوم|REVIEW|
|`stale_details_json`|`TEXT`|غير محسوم|REVIEW|
|`override_reason`|`TEXT`|غير محسوم|REVIEW|
|`payload_json`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>quotation_snapshots · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`quotation_id`|`INTEGER`|غير محسوم|REVIEW|
|`version_number`|`INTEGER`|غير محسوم|REVIEW|
|`snapshot_payload_json`|`TEXT`|غير محسوم|REVIEW|
|`snapshot_hash`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_attendance_sync_actions · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`action_uuid`|`TEXT`|غير محسوم|REVIEW|
|`rep_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`attendance_id`|`INTEGER`|غير محسوم|REVIEW|
|`action`|`TEXT`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`occurred_at`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_automatic_diagnostics · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`report_uuid`|`TEXT`|غير محسوم|REVIEW|
|`rep_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`payload_json`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`archived_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_bug_report_attachments · 9 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`report_id`|`INTEGER`|غير محسوم|REVIEW|
|`stored_path`|`TEXT`|غير محسوم|REVIEW|
|`original_name`|`TEXT`|غير محسوم|REVIEW|
|`content_type`|`TEXT`|غير محسوم|REVIEW|
|`byte_size`|`INTEGER`|غير محسوم|REVIEW|
|`sha256`|`TEXT`|غير محسوم|REVIEW|
|`purged_at`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_bug_report_events · 8 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`report_id`|`INTEGER`|غير محسوم|REVIEW|
|`actor_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`event_type`|`TEXT`|غير محسوم|REVIEW|
|`old_values_json`|`TEXT`|غير محسوم|REVIEW|
|`new_values_json`|`TEXT`|غير محسوم|REVIEW|
|`note`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_bug_reports · 17 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`report_uuid`|`TEXT`|غير محسوم|REVIEW|
|`rep_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`category`|`TEXT`|غير محسوم|REVIEW|
|`severity`|`TEXT`|غير محسوم|REVIEW|
|`description`|`TEXT`|غير محسوم|REVIEW|
|`screen_name`|`TEXT`|غير محسوم|REVIEW|
|`app_version`|`TEXT`|غير محسوم|REVIEW|
|`device_model`|`TEXT`|غير محسوم|REVIEW|
|`android_version`|`TEXT`|غير محسوم|REVIEW|
|`sanitized_logs`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`github_status`|`TEXT`|غير محسوم|REVIEW|
|`github_issue_url`|`TEXT`|غير محسوم|REVIEW|
|`github_last_error`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_custody_operations · 12 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`rep_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`action`|`TEXT`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`material_id`|`INTEGER`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|غير محسوم|REVIEW|
|`quantity`|`REAL`|غير محسوم|REVIEW|
|`movement_id`|`INTEGER`|غير محسوم|REVIEW|
|`response_json`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_device_installations · 20 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`installation_id`|`TEXT`|غير محسوم|REVIEW|
|`rep_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`app_version_name`|`TEXT`|غير محسوم|REVIEW|
|`app_version_code`|`INTEGER`|غير محسوم|REVIEW|
|`device_manufacturer`|`TEXT`|غير محسوم|REVIEW|
|`device_model`|`TEXT`|غير محسوم|REVIEW|
|`os_version`|`TEXT`|غير محسوم|REVIEW|
|`api_level`|`INTEGER`|غير محسوم|REVIEW|
|`location_provider`|`TEXT`|غير محسوم|REVIEW|
|`has_fine_permission`|`INTEGER`|غير محسوم|REVIEW|
|`has_coarse_permission`|`INTEGER`|غير محسوم|REVIEW|
|`is_gps_enabled`|`INTEGER`|غير محسوم|REVIEW|
|`is_network_enabled`|`INTEGER`|غير محسوم|REVIEW|
|`clock_offset_ms`|`INTEGER`|غير محسوم|REVIEW|
|`clock_mismatch_detected`|`INTEGER`|غير محسوم|REVIEW|
|`last_location_error`|`TEXT`|غير محسوم|REVIEW|
|`last_seen_at`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_duty_sessions · 8 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`rep_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`started_at`|`TEXT`|غير محسوم|REVIEW|
|`ended_at`|`TEXT`|غير محسوم|REVIEW|
|`start_location_json`|`TEXT`|غير محسوم|REVIEW|
|`end_location_json`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_gps_points · 9 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`user_id`|`INTEGER`|غير محسوم|REVIEW|
|`duty_session_id`|`INTEGER`|غير محسوم|REVIEW|
|`work_date`|`TEXT`|غير محسوم|REVIEW|
|`latitude`|`REAL`|غير محسوم|REVIEW|
|`longitude`|`REAL`|غير محسوم|REVIEW|
|`accuracy`|`REAL`|غير محسوم|REVIEW|
|`speed`|`REAL`|غير محسوم|REVIEW|
|`recorded_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_gps_receipts · 4 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`user_id`|`INTEGER`|غير محسوم|REVIEW|
|`client_point_id`|`TEXT`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`point_id`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_location_breadcrumbs · 14 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`user_id`|`INTEGER`|غير محسوم|REVIEW|
|`duty_session_id`|`INTEGER`|غير محسوم|REVIEW|
|`work_date`|`TEXT`|غير محسوم|REVIEW|
|`latitude`|`REAL`|غير محسوم|REVIEW|
|`longitude`|`REAL`|غير محسوم|REVIEW|
|`accuracy`|`REAL`|غير محسوم|REVIEW|
|`speed`|`REAL`|غير محسوم|REVIEW|
|`recorded_at`|`TEXT`|غير محسوم|REVIEW|
|`is_stop`|`INTEGER`|غير محسوم|REVIEW|
|`stop_duration_minutes`|`INTEGER`|غير محسوم|REVIEW|
|`stop_name`|`TEXT`|غير محسوم|REVIEW|
|`stop_arrived_at`|`TEXT`|غير محسوم|REVIEW|
|`stop_departed_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_location_points · 8 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`rep_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`duty_session_id`|`INTEGER`|غير محسوم|REVIEW|
|`latitude`|`REAL`|غير محسوم|REVIEW|
|`longitude`|`REAL`|غير محسوم|REVIEW|
|`accuracy`|`REAL`|غير محسوم|REVIEW|
|`captured_at`|`TEXT`|غير محسوم|REVIEW|
|`received_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_machine_location_change_requests · 24 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`action_uuid`|`TEXT`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`rep_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`machine_id`|`INTEGER`|غير محسوم|REVIEW|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`visit_uuid`|`TEXT`|غير محسوم|REVIEW|
|`old_latitude`|`REAL`|غير محسوم|REVIEW|
|`old_longitude`|`REAL`|غير محسوم|REVIEW|
|`actual_confirmed_latitude`|`REAL`|غير محسوم|REVIEW|
|`actual_confirmed_longitude`|`REAL`|غير محسوم|REVIEW|
|`proposed_latitude`|`REAL`|غير محسوم|REVIEW|
|`proposed_longitude`|`REAL`|غير محسوم|REVIEW|
|`gps_accuracy`|`REAL`|غير محسوم|REVIEW|
|`distance_meters`|`REAL`|غير محسوم|REVIEW|
|`captured_at`|`TEXT`|غير محسوم|REVIEW|
|`note`|`TEXT`|غير محسوم|REVIEW|
|`evidence_path`|`TEXT`|غير محسوم|REVIEW|
|`evidence_content_type`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`reviewer_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`review_note`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`reviewed_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_machine_location_verifications · 11 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`action_uuid`|`TEXT`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`rep_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`machine_id`|`INTEGER`|غير محسوم|REVIEW|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`latitude`|`REAL`|غير محسوم|REVIEW|
|`longitude`|`REAL`|غير محسوم|REVIEW|
|`accuracy`|`REAL`|غير محسوم|REVIEW|
|`captured_at`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_machine_work_leases · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`rep_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`visit_uuid`|`TEXT`|غير محسوم|REVIEW|
|`expires_at_ms`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_visit_inspection_details · 12 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`visit_id`|`INTEGER`|غير محسوم|REVIEW|
|`reason_id`|`INTEGER`|غير محسوم|REVIEW|
|`reason_label_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`category_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`category_group_id`|`INTEGER`|غير محسوم|REVIEW|
|`action_type_id`|`INTEGER`|غير محسوم|REVIEW|
|`action_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`part_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`note`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_visit_lines · 11 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`visit_id`|`INTEGER`|غير محسوم|REVIEW|
|`reason_id`|`INTEGER`|غير محسوم|REVIEW|
|`reason_label_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`category_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`action_meaning_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`quantity`|`INTEGER`|غير محسوم|REVIEW|
|`unit_snapshot`|`TEXT`|غير محسوم|REVIEW|
|`quantity_provenance`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_visit_photos · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`visit_id`|`INTEGER`|غير محسوم|REVIEW|
|`phase`|`TEXT`|غير محسوم|REVIEW|
|`ordinal`|`INTEGER`|غير محسوم|REVIEW|
|`stored_path`|`TEXT`|غير محسوم|REVIEW|
|`captured_at`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_visit_reviews · 8 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`visit_id`|`INTEGER`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`review_note`|`TEXT`|غير محسوم|REVIEW|
|`reviewed_by`|`INTEGER`|غير محسوم|REVIEW|
|`reviewed_at`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`review_source`|`TEXT`|غير محسوم|REVIEW|
|`reason_codes_json`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>rep_visits · 26 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`visit_uuid`|`TEXT`|غير محسوم|REVIEW|
|`rep_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`card_id`|`INTEGER`|غير محسوم|REVIEW|
|`machine_id`|`INTEGER`|غير محسوم|REVIEW|
|`order_code`|`TEXT`|غير محسوم|REVIEW|
|`machine_code`|`TEXT`|غير محسوم|REVIEW|
|`region_name`|`TEXT`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`machine_condition`|`TEXT`|غير محسوم|REVIEW|
|`reason_ids_json`|`TEXT`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`captured_at`|`TEXT`|غير محسوم|REVIEW|
|`before_captured_at`|`TEXT`|غير محسوم|REVIEW|
|`after_captured_at`|`TEXT`|غير محسوم|REVIEW|
|`location_json`|`TEXT`|غير محسوم|REVIEW|
|`staging_path`|`TEXT`|غير محسوم|REVIEW|
|`final_path`|`TEXT`|غير محسوم|REVIEW|
|`before_path`|`TEXT`|غير محسوم|REVIEW|
|`after_path`|`TEXT`|غير محسوم|REVIEW|
|`failure_message`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|
|`completed_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>sales_invoice_lines · 9 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`invoice_id`|`INTEGER`|غير محسوم|REVIEW|
|`line_number`|`INTEGER`|غير محسوم|REVIEW|
|`description`|`TEXT`|غير محسوم|REVIEW|
|`quantity`|`REAL`|غير محسوم|REVIEW|
|`unit`|`TEXT`|غير محسوم|REVIEW|
|`unit_price_cents`|`INTEGER`|غير محسوم|REVIEW|
|`line_total_cents`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>schema_migrations · 2 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`version`|`TEXT`|غير محسوم|REVIEW|
|`applied_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>secondary_warehouse_offcuts · 30 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`material_id`|`INTEGER`|غير محسوم|REVIEW|
|`name`|`TEXT`|غير محسوم|REVIEW|
|`dimensions`|`TEXT`|غير محسوم|REVIEW|
|`quantity`|`REAL`|غير محسوم|REVIEW|
|`unit`|`TEXT`|غير محسوم|REVIEW|
|`unit_cost_cents`|`INTEGER`|غير محسوم|REVIEW|
|`origin_workshop_order_id`|`INTEGER`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|
|`is_scrap`|`INTEGER`|غير محسوم|REVIEW|
|`client_id`|`INTEGER`|غير محسوم|REVIEW|
|`is_customer_owned`|`INTEGER`|غير محسوم|REVIEW|
|`location`|`TEXT`|غير محسوم|REVIEW|
|`finish`|`TEXT`|غير محسوم|REVIEW|
|`tag_code`|`TEXT`|غير محسوم|REVIEW|
|`material_kind`|`TEXT`|غير محسوم|REVIEW|
|`length_mm`|`INTEGER`|غير محسوم|REVIEW|
|`width_mm`|`INTEGER`|غير محسوم|REVIEW|
|`section_width_mm`|`INTEGER`|غير محسوم|REVIEW|
|`section_height_mm`|`INTEGER`|غير محسوم|REVIEW|
|`thickness_microns`|`INTEGER`|غير محسوم|REVIEW|
|`color`|`TEXT`|غير محسوم|REVIEW|
|`valuation_status`|`TEXT`|غير محسوم|REVIEW|
|`valuation_reason`|`TEXT`|غير محسوم|REVIEW|
|`parent_offcut_id`|`INTEGER`|غير محسوم|REVIEW|
|`source_design_file_id`|`INTEGER`|غير محسوم|REVIEW|
|`source_cut_snapshot_id`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>sessions · 5 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`token_hash`|`TEXT`|`sessions.token_hash text`|REVIEW|
|`user_id`|`INTEGER`|`sessions.user_id uuid`|REVIEW|
|`expires_at`|`TEXT`|`sessions.expires_at timestamptz`|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`revoked_at`|`TEXT`|`sessions.revoked_at timestamptz`|REVIEW|

</details>

<details>
<summary>settings · 3 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`key`|`TEXT`|غير محسوم|REVIEW|
|`value`|`TEXT`|`settings.value jsonb`|REVIEW|
|`updated_at`|`TEXT`|`settings.updated_at timestamptz`|REVIEW|

</details>

<details>
<summary>stock_count_lines · 9 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`stock_count_lines.id uuid`|REVIEW|
|`session_id`|`INTEGER`|غير محسوم|REVIEW|
|`item_type`|`TEXT`|غير محسوم|REVIEW|
|`material_id`|`INTEGER`|`stock_count_lines.material_id uuid`|REVIEW|
|`offcut_id`|`INTEGER`|`stock_count_lines.offcut_id uuid`|REVIEW|
|`snapshot_quantity`|`REAL`|غير محسوم|REVIEW|
|`system_quantity_at_reconcile`|`REAL`|غير محسوم|REVIEW|
|`counted_quantity`|`REAL`|غير محسوم|REVIEW|
|`variance_quantity`|`REAL`|غير محسوم|REVIEW|

</details>

<details>
<summary>stock_count_sessions · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`status`|`TEXT`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`started_by`|`INTEGER`|غير محسوم|REVIEW|
|`started_at`|`TEXT`|غير محسوم|REVIEW|
|`closed_by`|`INTEGER`|غير محسوم|REVIEW|
|`closed_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>test_mock_purge_operations · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`order_code`|`TEXT`|غير محسوم|REVIEW|
|`targets_json`|`TEXT`|غير محسوم|REVIEW|
|`state`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>treasury_entries · 11 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`treasury_entries.id uuid`|REVIEW|
|`kind`|`TEXT`|`treasury_entries.kind text`|REVIEW|
|`category`|`TEXT`|غير محسوم|REVIEW|
|`amount_cents`|`INTEGER`|غير محسوم|REVIEW|
|`invoice_id`|`INTEGER`|غير محسوم|REVIEW|
|`maintenance_order_id`|`INTEGER`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|غير محسوم|REVIEW|
|`reference`|`TEXT`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>user_notifications · 10 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`user_id`|`INTEGER`|غير محسوم|REVIEW|
|`event_id`|`INTEGER`|غير محسوم|REVIEW|
|`event_type`|`TEXT`|غير محسوم|REVIEW|
|`message`|`TEXT`|غير محسوم|REVIEW|
|`href`|`TEXT`|غير محسوم|REVIEW|
|`occurred_at`|`TEXT`|غير محسوم|REVIEW|
|`read_at`|`TEXT`|غير محسوم|REVIEW|
|`dismissed_at`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>users · 14 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`users.id uuid`|REVIEW|
|`username`|`TEXT`|غير محسوم|REVIEW|
|`password_hash`|`TEXT`|`users.password_hash text`|REVIEW|
|`full_name`|`TEXT`|غير محسوم|REVIEW|
|`role`|`TEXT`|غير محسوم|REVIEW|
|`active`|`INTEGER`|غير محسوم|REVIEW|
|`failed_login_attempts`|`INTEGER`|غير محسوم|REVIEW|
|`locked_until`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|`users.created_at timestamptz`|REVIEW|
|`deleted_at`|`TEXT`|`users.deleted_at timestamptz`|REVIEW|
|`assigned_regions_json`|`TEXT`|غير محسوم|REVIEW|
|`is_online`|`INTEGER`|غير محسوم|REVIEW|
|`last_location_json`|`TEXT`|غير محسوم|REVIEW|
|`can_self_approve_visits`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_costing_rates · 11 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`labor_cents_per_hour`|`INTEGER`|غير محسوم|REVIEW|
|`machine_cents_per_hour`|`INTEGER`|غير محسوم|REVIEW|
|`power_cents_per_kwh`|`INTEGER`|غير محسوم|REVIEW|
|`power_included_in_machine_rate`|`INTEGER`|غير محسوم|REVIEW|
|`monthly_overhead_cents`|`INTEGER`|غير محسوم|REVIEW|
|`monthly_capacity_hours`|`REAL`|غير محسوم|REVIEW|
|`default_transport_cents`|`INTEGER`|غير محسوم|REVIEW|
|`default_tax_rate_bps`|`INTEGER`|غير محسوم|REVIEW|
|`updated_by`|`INTEGER`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_cut_return_operations · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`cut_snapshot_id`|`INTEGER`|غير محسوم|REVIEW|
|`source_offcut_id`|`INTEGER`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`response_json`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_design_files · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`original_name`|`TEXT`|غير محسوم|REVIEW|
|`stored_path`|`TEXT`|غير محسوم|REVIEW|
|`extension`|`TEXT`|غير محسوم|REVIEW|
|`byte_size`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_job_templates · 11 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`template_code`|`TEXT`|غير محسوم|REVIEW|
|`version_number`|`INTEGER`|غير محسوم|REVIEW|
|`label`|`TEXT`|غير محسوم|REVIEW|
|`payload_json`|`TEXT`|غير محسوم|REVIEW|
|`active`|`INTEGER`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_by`|`INTEGER`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|
|`template_kind`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_order_technicians · 2 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_orders · 21 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|`workshop_orders.id uuid`|REVIEW|
|`order_code`|`TEXT`|غير محسوم|REVIEW|
|`client_id`|`INTEGER`|غير محسوم|REVIEW|
|`quotation_id`|`INTEGER`|غير محسوم|REVIEW|
|`product_name`|`TEXT`|غير محسوم|REVIEW|
|`description`|`TEXT`|غير محسوم|REVIEW|
|`machine_type`|`TEXT`|غير محسوم|REVIEW|
|`status`|`TEXT`|`workshop_orders.status text`|REVIEW|
|`target_delivery_date`|`TEXT`|غير محسوم|REVIEW|
|`sale_price_cents`|`INTEGER`|غير محسوم|REVIEW|
|`sales_invoice_id`|`INTEGER`|غير محسوم|REVIEW|
|`delivered_at`|`TEXT`|غير محسوم|REVIEW|
|`created_by`|`INTEGER`|`workshop_orders.created_by uuid`|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|
|`deleted_at`|`TEXT`|غير محسوم|REVIEW|
|`archive_month`|`TEXT`|غير محسوم|REVIEW|
|`production_gate_version`|`INTEGER`|غير محسوم|REVIEW|
|`production_started_at`|`TEXT`|غير محسوم|REVIEW|
|`billing_mode`|`TEXT`|غير محسوم|REVIEW|
|`inventory_mode`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_overhead_rates · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`year_month`|`TEXT`|غير محسوم|REVIEW|
|`hourly_rate_cents`|`INTEGER`|غير محسوم|REVIEW|
|`rent_allocation_cents`|`INTEGER`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_production_material_requirements · 3 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`material_id`|`INTEGER`|غير محسوم|REVIEW|
|`required_quantity`|`REAL`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_production_offcut_requirements · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`offcut_id`|`INTEGER`|غير محسوم|REVIEW|
|`reservation_id`|`INTEGER`|غير محسوم|REVIEW|
|`design_file_id`|`INTEGER`|غير محسوم|REVIEW|
|`cut_snapshot_id`|`INTEGER`|غير محسوم|REVIEW|
|`required_quantity`|`REAL`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_production_preparations · 6 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`approved_design_file_id`|`INTEGER`|غير محسوم|REVIEW|
|`materials_mode`|`TEXT`|غير محسوم|REVIEW|
|`updated_by`|`INTEGER`|غير محسوم|REVIEW|
|`updated_at`|`TEXT`|غير محسوم|REVIEW|
|`cut_snapshot_id`|`INTEGER`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_quality_inspections · 8 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`inspector_user_id`|`INTEGER`|غير محسوم|REVIEW|
|`decision`|`TEXT`|غير محسوم|REVIEW|
|`defect_category`|`TEXT`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`photo_paths_json`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_service_expense_links · 9 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`workshop_order_id`|`INTEGER`|غير محسوم|REVIEW|
|`treasury_entry_id`|`INTEGER`|غير محسوم|REVIEW|
|`category`|`TEXT`|غير محسوم|REVIEW|
|`linked_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`reversed_at`|`TEXT`|غير محسوم|REVIEW|
|`reversed_by`|`INTEGER`|غير محسوم|REVIEW|
|`reversal_reason`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_service_expense_operations · 7 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`operation_id`|`TEXT`|غير محسوم|REVIEW|
|`actor_id`|`INTEGER`|غير محسوم|REVIEW|
|`operation_type`|`TEXT`|غير محسوم|REVIEW|
|`workshop_order_id`|`INTEGER`|غير محسوم|REVIEW|
|`payload_sha256`|`TEXT`|غير محسوم|REVIEW|
|`response_json`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_service_no_expense_confirmations · 8 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`workshop_order_id`|`INTEGER`|غير محسوم|REVIEW|
|`category`|`TEXT`|غير محسوم|REVIEW|
|`confirmed_by`|`INTEGER`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|
|`revoked_at`|`TEXT`|غير محسوم|REVIEW|
|`revoked_by`|`INTEGER`|غير محسوم|REVIEW|
|`revocation_reason`|`TEXT`|غير محسوم|REVIEW|

</details>

<details>
<summary>workshop_stage_logs · 9 حقل</summary>

|حقل V2|النوع|مرشح V3 بنفس الاسم فقط|القرار|
|---|---|---|---|
|`id`|`INTEGER`|غير محسوم|REVIEW|
|`order_id`|`INTEGER`|غير محسوم|REVIEW|
|`employee_id`|`INTEGER`|غير محسوم|REVIEW|
|`stage_name`|`TEXT`|غير محسوم|REVIEW|
|`action`|`TEXT`|غير محسوم|REVIEW|
|`duration_minutes`|`INTEGER`|غير محسوم|REVIEW|
|`technician_hourly_rate_cents`|`INTEGER`|غير محسوم|REVIEW|
|`notes`|`TEXT`|غير محسوم|REVIEW|
|`created_at`|`TEXT`|غير محسوم|REVIEW|

</details>

### جداول V3 بلا جدول V2 بنفس الاسم

`action_types`، `advance_events`، `advance_installments`، `advances`، `app_access`، `approval_requests`، `areas`، `auth_login_attempts`، `backup_runs`، `business_targets`، `card_reasons`، `client_code_aliases`، `conflicts`، `cost_centers`، `cost_snapshots`، `custody_accounts`، `custody_movements`، `custody_settlement_lines`، `custody_settlements`، `cut_parts`، `cut_plans`، `cut_sheets`، `deliveries`، `departments`، `design_files`، `device_actions`، `device_approvals`، `device_tokens`، `devices`، `diagnostics`، `duty_sessions`، `event_delivery_history`، `event_outbox`، `expense_categories`، `expenses`، `file_links`، `file_locations`، `file_operations`، `file_transfers`، `file_versions`، `files`، `follow_up_events`، `follow_ups`، `gps_points`، `gps_receipts`، `gps_stops`، `health_samples`، `incident_report_events`، `incident_reports`، `inspection_details`، `installments`، `invoice_versions`، `issued_numbers`، `item_components`، `job_templates`، `machine_change_requests`، `machine_history`، `maintenance_cycles`، `maintenance_revenues`، `material_prices`، `migration_batch_tables`، `migration_batches`، `notifications`، `number_ranges`، `offcut_allocations`، `offcut_cut_confirmations`، `offcut_sales`، `offcuts`، `offline_leases`، `order_areas`، `order_assignments`، `order_extra_costs`، `outbox`، `overhead_allocations`، `packaging_lines`، `payment_allocations`، `payments`، `payroll_adjustments`، `payroll_payments`، `payroll_settlements`، `permissions`، `purchase_lines`، `purchases`، `quotations`، `quote_items`، `quote_versions`، `reason_categories`، `reason_versions`، `reasons`، `receipts`، `reconciliation_issues`، `release_targets`، `releases`، `reminders`، `report_selections`، `report_versions`، `reservations`، `restore_tests`، `revenue_allocations`، `role_permissions`، `roles`، `route_events`، `route_plans`، `route_stops`، `salary_history`، `schedule_runs`، `schedules`، `sites`، `source_id_map`، `stage_logs`، `stock_counts`، `stock_movements`، `stop_machines`، `storage_migration_journal`، `sync_checkpoints`، `sync_operation_dependencies`، `sync_operations`، `sync_pull_events`، `sync_receipts`، `tracking_alerts`، `user_roles`، `visit_reasons`، `visit_reviews`، `visits`، `warehouses`، `work_sessions`، `workshop_material_cost_allocations`، `workshop_material_purchases`، `workshop_service_expenses`

هذه قائمة اختلاف أسماء، وقد تقابل تقسيمًا أو دمجًا أو وظيفة جديدة. لا تُصنف إضافة مكتملة دون تتبع السيناريو.

### قياس التغطية

الحصر الحالي يشمل 122 جدول V2 و159 جدول V3. يوجد 30 اسم جدول مشترك و140 اسم عمود مشترك ضمنها. كلها REVIEW للدلالة والترحيل. لا يُستخدم عدد التطابقات مقياسًا للاكتمال.

### سجل عمليات التغيير في V3

|العملية|الصلاحية|المعالج|
|---|---|---|
|`device.approve`|`devices.manage`|`applyDeviceDecision`|
|`maintenance.cycle.create`|`maintenance.manage`|`createMonthlyMaintenanceCycle`|
|`maintenance.area.publish`|`maintenance.manage`|`publishMaintenanceArea`|
|`maintenance.visit.start`|`visit.create`|`startMaintenanceVisit`|
|`maintenance.visit.finish`|`visit.create`|`finishMaintenanceVisit`|
|`maintenance.card.reopen`|`maintenance.manage`|`reopenMaintenanceCard`|
|`gps.duty.start`|`visit.create`|`startDutySession`|
|`gps.duty.stop`|`visit.create`|`stopDutySession`|
|`gps.points.append`|`visit.create`|`appendDutyGpsPoints`|
|`directory.client.create`|`directory.manage`|`createDirectoryClient`|
|`directory.area.create`|`directory.manage`|`createDirectoryArea`|
|`directory.site.create`|`directory.manage`|`createDirectorySite`|
|`directory.machine.create`|`directory.manage`|`createDirectoryMachine`|
|`directory.machine.code.change`|`directory.manage`|`changeDirectoryMachineCode`|
|`directory.machine.site.change`|`directory.manage`|`changeDirectoryMachineSite`|
|`employee.advance.issue`|`payroll.manage`|`issueEmployeeAdvance`|
|`treasury.receipt.create`|`finance.manage`|`recordTreasuryReceipt`|
|`treasury.transfer.create`|`finance.manage`|`recordMainAccountTransfer`|
|`treasury.expense.create`|`finance.manage`|`recordTreasuryExpense`|
|`maintenance.cib-revenue.record`|`finance.manage`|`recordMaintenanceCibRevenue`|
|`custody.account.open`|`finance.manage`|`openCustodyAccount`|
|`custody.cash.advance`|`finance.manage`|`advanceCashCustody`|
|`custody.cash.return`|`finance.manage`|`returnCashCustody`|
|`custody.settlement.create`|`finance.manage`|`createCustodySettlementDraft`|
|`custody.settlement.post`|`finance.manage`|`postCustodySettlement`|
|`inventory.material.create`|`finance.manage`|`createInventoryMaterial`|
|`inventory.warehouse.create`|`finance.manage`|`createMaintenanceWarehouse`|
|`inventory.reference-price.set`|`finance.manage`|`setReferenceMaterialPrice`|
|`inventory.offcut.create`|`finance.manage`|`createManualOffcut`|
|`inventory.offcut.reserve`|`finance.manage`|`reserveOffcut`|
|`inventory.offcut.release`|`finance.manage`|`releaseOffcutReservation`|
|`inventory.offcut.sell`|`finance.manage`|`sellOffcutAndDeposit`|
|`workshop.offcut.confirm-cut`|`workshop.production`|`confirmOffcutCut`|
|`workshop.offcut.cost.post`|`finance.manage`|`postOffcutCutCost`|
|`workshop.material-purchase.create`|`finance.manage`|`createWorkshopMaterialPurchase`|
|`workshop.material-cost.allocate`|`finance.manage`|`allocateWorkshopMaterialCost`|
|`inventory.purchase.create`|`finance.manage`|`createInventoryPurchase`|
|`custody.material.issue`|`finance.manage`|`issueMaterialCustody`|
|`custody.material.consume`|`finance.manage`|`consumeMaterialCustody`|
|`custody.material.return`|`finance.manage`|`returnMaterialCustody`|
|`payroll.payment.create`|`payroll.manage`|`payPayrollLine`|
|`payroll.run.prepare`|`payroll.manage`|`preparePayrollRun`|
|`payroll.run.approve`|`payroll.manage`|`approvePayrollRun`|
|`payroll.salary.approve`|`payroll.manage`|`approveSalaryHistory`|
|`payroll.adjustment.record`|`payroll.manage`|`recordPayrollAdjustment`|
|`payroll.line.settle`|`payroll.manage`|`settlePayrollLine`|
|`invoice.number-range.reserve`|`finance.manage`|`reserveOfflineInvoiceNumberRange`|
|`invoice.number.consume`|`finance.manage`|`consumeOfflineInvoiceNumber`|
|`invoice.number.cancel`|`finance.manage`|`cancelOfflineInvoiceNumber`|
|`sales.invoice.issue`|`finance.manage`|`issueSalesInvoice`|
|`sales.invoice.quick-issue`|`finance.manage`|`issueDirectSalesInvoice`|
|`sales.invoice.additional-issue`|`finance.manage`|`issueAdditionalSalesInvoice`|
|`sales.invoice.document-revise`|`finance.manage`|`revisePaidSalesInvoice`|
|`sales.payment.collect`|`finance.manage`|`collectSalesPayment`|
|`sales.invoice.cancel`|`finance.manage`|`cancelSalesInvoice`|
|`sales.overdue.reminders.generate`|`finance.manage`|`generateOverdueSalesReminders`|
|`workshop.order.accept`|`workshop.production`|`acceptWorkshopOrder`|
|`workshop.order.assign`|`workshop.production`|`assignWorkshopOrder`|
|`workshop.session.start`|`workshop.production`|`startWorkshopSession`|
|`workshop.session.pause`|`workshop.production`|`pauseWorkshopSession`|
|`workshop.session.resume`|`workshop.production`|`resumeWorkshopSession`|
|`workshop.stage.start`|`workshop.production`|`startWorkshopStage`|
|`workshop.stage.complete`|`workshop.production`|`completeWorkshopStage`|
|`workshop.order.complete`|`workshop.production`|`completeWorkshopOrder`|
|`workshop.extra-cost.submit`|`workshop.production`|`submitWorkshopExtraCost`|
|`workshop.extra-cost.approve`|`finance.manage`|`approveWorkshopExtraCost`|
|`workshop.extra-cost.reject`|`finance.manage`|`rejectWorkshopExtraCost`|
|`workshop.delivery.confirm`|`workshop.production`|`confirmWorkshopDelivery`|
|`quotation.create`|`finance.manage`|`createQuickQuotation`|
|`quotation.present`|`finance.manage`|`presentQuotation`|
|`quotation.approve`|`finance.manage`|`approveQuotationAndConvert`|

## فهرس المصدر القابل للمراجعة

المسارات أدناه تبدأ من `system/`. الأرقام تشير إلى أسطر لقطة الفحص. افتح القسم المطلوب أو ابحث بالاسم. استخرجنا 212 موضعًا لتعريفات الخادم و359 موضعًا لعناصر الويب و20 اسم إعداد من المصدر. قاعدة الاختبار أنشأت 159 جدولًا و1365 عمودًا. لا تجمع العدادات في نسبة واحدة.

### الخدمات والإعدادات

الأسماء مستخرجة من الوصول المباشر لمتغيرات البيئة. راجع أول موضع استخدام، ثم تتبع مصدر الحقن. تظل الإعدادات المحسوبة وحقول الأجهزة والإعدادات المحفوظة في القاعدة بحاجة لمراجعة مستقلة. العدد بجانب الموقع يشمل التكرار في المصدر، ولا يؤكد تفعيل الخدمة.

| المتغير | الاستخدام أو نقطة المراجعة | أول موضع | التكرار |
|---|---|---|---|
| `BLOB_READ_WRITE_TOKEN` | تخزين Blob · إعداد المخزن المنفصل لدى Vercel | `../api/v3.mjs:34` | 1 |
| `MADAR_DEVICE_APPROVAL_CODE` | ضبط التشغيل · اتبع شرط الاستخدام في المصدر | `apps/api/integrations.mjs:174` | 1 |
| `MADAR_LOCAL_URL` | اتصال أو وجهة · راجع العزل قبل التشغيل | `scripts/drain-cloud-buffer.mjs:5` | 1 |
| `MADAR_MAP_TILES_ROOT` | بيانات ومسارات · تأكد من الفصل الفيزيائي | `src/maintenance/supervisor-radar-service.mjs:706` | 1 |
| `MADAR_N8N_WEBHOOK_SECRET` | تكامل آلي · راجع مسار العمل واستبدله بمحاكٍ محلي | `src/operations/n8n-webhook-service.mjs:16` | 1 |
| `MADAR_N8N_WEBHOOK_URL` | تكامل آلي · راجع مسار العمل واستبدله بمحاكٍ محلي | `src/operations/n8n-webhook-service.mjs:15` | 1 |
| `MADAR_ORIGIN_URL` | اتصال أو وجهة · راجع العزل قبل التشغيل | `../api/v3.mjs:40` | 2 |
| `MADAR_SYNC_SECRET` | سر المزامنة · يطابق طرفي الاختبار فقط | `scripts/drain-cloud-buffer.mjs:6` | 4 |
| `MADAR_TRUSTED_PROXY_IPS` | اتصال أو وجهة · راجع العزل قبل التشغيل | `apps/api/server.mjs:237` | 1 |
| `MADAR_V3_API_PORT` | اتصال أو وجهة · راجع العزل قبل التشغيل | `src/safety/boundaries.mjs:79` | 1 |
| `MADAR_V3_DATA_ROOT` | بيانات ومسارات · تأكد من الفصل الفيزيائي | `apps/api/integrations.mjs:415` | 3 |
| `MADAR_V3_DEMO_PASSWORD` | حساس · مخزن الأسرار الخاص بالبيئة | `scripts/seed-demo-local.mjs:21` | 1 |
| `MADAR_V3_HOST` | اتصال أو وجهة · راجع العزل قبل التشغيل | `src/safety/boundaries.mjs:78` | 1 |
| `MADAR_V3_LOCAL_DB_NAME` | بيانات ومسارات · تأكد من الفصل الفيزيائي | `apps/api/server.mjs:2119` | 2 |
| `MADAR_V3_MODE` | ضبط التشغيل · اتبع شرط الاستخدام في المصدر | `apps/api/integrations.mjs:173` | 2 |
| `MADAR_V3_WEB_PORT` | اتصال أو وجهة · راجع العزل قبل التشغيل | `src/safety/boundaries.mjs:80` | 1 |
| `N8N_WEBHOOK_SECRET` | تكامل آلي · راجع مسار العمل واستبدله بمحاكٍ محلي | `src/operations/n8n-webhook-service.mjs:16` | 1 |
| `N8N_WEBHOOK_URL` | تكامل آلي · راجع مسار العمل واستبدله بمحاكٍ محلي | `src/operations/n8n-webhook-service.mjs:15` | 1 |
| `PLAYWRIGHT_BROWSERS_PATH` | بيانات ومسارات · تأكد من الفصل الفيزيائي | `scripts/install-report-browser.mjs:8` | 4 |
| `VERCEL_APP_URL` | اتصال أو وجهة · راجع العزل قبل التشغيل | `scripts/drain-cloud-buffer.mjs:4` | 1 |

<details>
<summary>نطاقات خارجية ظهرت كنصوص في الكود، بما فيها الأمثلة والبدائل</summary>

| النطاق | الموضع | التكرار |
|---|---|---|
| `*.vercel.app` | `scripts/drain-cloud-buffer.mjs:4` | 1 |

</details>

### الشاشات وعناصر التحكم

كل صف يحدد ملفًا وسطرًا ونوعًا واسمًا ظاهرًا أو معرّفًا إن أمكن. آخر عمود يبيّن معالجًا مباشرًا أو أقرب دالة في النص. المكوّنات المتكررة والقوالب قد تنتج أكثر من عنصر. هذا حصر نصي، والضغط الفعلي يثبت فقط في السيناريوهات الموثقة. لا نستنتج الصلاحيات من ظهور الزر.

<details>
<summary>app.mjs · 249</summary>

| المصدر | النوع | العلامة | المعالج أو السياق |
|---|---|---|---|
| `apps/web/assets/app.mjs:316` | `input` | `data-role` | `openInvoiceFilesDialog` |
| `apps/web/assets/app.mjs:318` | `button` | `data-role` | `openInvoiceFilesDialog` |
| `apps/web/assets/app.mjs:331` | `button` | `data-file-id` | `refresh` |
| `apps/web/assets/app.mjs:401` | `form` | `login-form` | `renderLogin` |
| `apps/web/assets/app.mjs:404` | `input` | `login` | `renderLogin` |
| `apps/web/assets/app.mjs:405` | `input` | `password` | `renderLogin` |
| `apps/web/assets/app.mjs:407` | `button` | `دخول إلى مدار` | `renderLogin` |
| `apps/web/assets/app.mjs:425` | `form` | `first-admin-form` | `renderFirstAdmin` |
| `apps/web/assets/app.mjs:428` | `input` | `first-login` | `renderFirstAdmin` |
| `apps/web/assets/app.mjs:429` | `input` | `first-password` | `renderFirstAdmin` |
| `apps/web/assets/app.mjs:430` | `input` | `password-confirmation` | `renderFirstAdmin` |
| `apps/web/assets/app.mjs:432` | `button` | `إنشاء حساب الأدمن` | `renderFirstAdmin` |
| `apps/web/assets/app.mjs:495` | `input` | `device-pin-input` | `login` |
| `apps/web/assets/app.mjs:495` | `button` | `device-pin-submit` | `login` |
| `apps/web/assets/app.mjs:594` | `button` | `data-mode` | `renderWorkspace` |
| `apps/web/assets/app.mjs:595` | `button` | `data-mode` | `renderWorkspace` |
| `apps/web/assets/app.mjs:604` | `button` | `mobile-menu` | `renderWorkspace` |
| `apps/web/assets/app.mjs:607` | `button` | `topbar-notifications` | `renderWorkspace` |
| `apps/web/assets/app.mjs:608` | `button` | `logout-button` | `renderWorkspace` |
| `apps/web/assets/app.mjs:616` | `button` | `create-button` | `renderWorkspace` |
| `apps/web/assets/app.mjs:919` | `button` | `ديناميكي` | `renderHubTabs` |
| `apps/web/assets/app.mjs:946` | `button` | `ديناميكي` | `makeButton` |
| `apps/web/assets/app.mjs:989` | `select` | `report-client` | `renderMaintenanceReports` |
| `apps/web/assets/app.mjs:990` | `input` | `report-month` | `renderMaintenanceReports` |
| `apps/web/assets/app.mjs:991` | `select` | `report-kind` | `renderMaintenanceReports` |
| `apps/web/assets/app.mjs:992` | `button` | `report-load` | `renderMaintenanceReports` |
| `apps/web/assets/app.mjs:993` | `button` | `report-create` | `renderMaintenanceReports` |
| `apps/web/assets/app.mjs:1122` | `textarea` | `ديناميكي` | `appendReportPublicNoteEditor` |
| `apps/web/assets/app.mjs:1129` | `button` | `ديناميكي` | `appendReportPublicNoteEditor` |
| `apps/web/assets/app.mjs:1150` | `input` | `ديناميكي` | `makeReportCandidateControl` |
| `apps/web/assets/app.mjs:1267` | `button` | `ديناميكي` | `renderMaintenanceReportVersions` |
| `apps/web/assets/app.mjs:1269` | `button` | `ديناميكي` | `renderMaintenanceReportVersions` |
| `apps/web/assets/app.mjs:1375` | `button` | `ديناميكي` | `renderMaintenanceReportPreview` |
| `apps/web/assets/app.mjs:1428` | `form` | `gps-filter` | `renderGpsConsole` |
| `apps/web/assets/app.mjs:1429` | `input` | `gps-date` | `renderGpsConsole` |
| `apps/web/assets/app.mjs:1430` | `input` | `gps-employee` | `renderGpsConsole` |
| `apps/web/assets/app.mjs:1431` | `button` | `عرض الجلسات` | `renderGpsConsole` |
| `apps/web/assets/app.mjs:1491` | `button` | `ديناميكي` | `renderGpsSessions` |
| `apps/web/assets/app.mjs:1500` | `button` | `ديناميكي` | `renderGpsSessions` |
| `apps/web/assets/app.mjs:1612` | `button` | `create-button` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1647` | `button` | `ديناميكي` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1664` | `input` | `ديناميكي` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1676` | `select` | `ديناميكي` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1685` | `select` | `ديناميكي` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1691` | `select` | `ديناميكي` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1698` | `select` | `ديناميكي` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1710` | `select` | `ديناميكي` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1720` | `select` | `ديناميكي` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1732` | `select` | `ديناميكي` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1742` | `select` | `ديناميكي` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1753` | `select` | `ديناميكي` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1766` | `select` | `ديناميكي` | `renderAdminConsole` |
| `apps/web/assets/app.mjs:1785` | `input` | `ديناميكي` | `renderDiagnosticImportControls` |
| `apps/web/assets/app.mjs:1790` | `button` | `ديناميكي` | `renderDiagnosticImportControls` |
| `apps/web/assets/app.mjs:1794` | `button` | `ديناميكي` | `renderDiagnosticImportControls` |
| `apps/web/assets/app.mjs:1951` | `button` | `ديناميكي` | `renderAdminResults` |
| `apps/web/assets/app.mjs:1954` | `button` | `ديناميكي` | `renderAdminResults` |
| `apps/web/assets/app.mjs:1971` | `button` | `ديناميكي` | `renderAdminUserRow` |
| `apps/web/assets/app.mjs:1986` | `button` | `ديناميكي` | `renderAdminDeviceRow` |
| `apps/web/assets/app.mjs:2036` | `button` | `ديناميكي` | `renderAdminConflictRow` |
| `apps/web/assets/app.mjs:2073` | `button` | `ديناميكي` | `categoryName` |
| `apps/web/assets/app.mjs:2081` | `form` | `ديناميكي` | `categoryName` |
| `apps/web/assets/app.mjs:2082` | `select` | `ديناميكي` | `categoryName` |
| `apps/web/assets/app.mjs:2087` | `textarea` | `ديناميكي` | `categoryName` |
| `apps/web/assets/app.mjs:2092` | `button` | `ديناميكي` | `categoryName` |
| `apps/web/assets/app.mjs:2145` | `button` | `ديناميكي` | `renderAdminReleaseRow` |
| `apps/web/assets/app.mjs:2159` | `button` | `ديناميكي` | `renderAdminReleaseRow` |
| `apps/web/assets/app.mjs:2255` | `button` | `ديناميكي` | `renderAdminApprovalRow` |
| `apps/web/assets/app.mjs:2443` | `button` | `inventory-refresh` | `renderInventoryConsole` |
| `apps/web/assets/app.mjs:2455` | `button` | `ديناميكي` | `renderInventoryConsole` |
| `apps/web/assets/app.mjs:2461` | `button` | `ديناميكي` | `renderInventoryConsole` |
| `apps/web/assets/app.mjs:2568` | `button` | `ديناميكي` | `renderInventoryTab` |
| `apps/web/assets/app.mjs:2593` | `button` | `ديناميكي` | `renderInventoryTab` |
| `apps/web/assets/app.mjs:2620` | `button` | `ديناميكي` | `renderInventoryTab` |
| `apps/web/assets/app.mjs:2622` | `button` | `ديناميكي` | `renderInventoryTab` |
| `apps/web/assets/app.mjs:2625` | `button` | `ديناميكي` | `renderInventoryTab` |
| `apps/web/assets/app.mjs:2651` | `button` | `ديناميكي` | `renderInventoryTab` |
| `apps/web/assets/app.mjs:2971` | `input` | `ديناميكي` | `updateSourceShare` |
| `apps/web/assets/app.mjs:3055` | `button` | `ديناميكي` | `updateSourceShare` |
| `apps/web/assets/app.mjs:3063` | `button` | `ديناميكي` | `createLine` |
| `apps/web/assets/app.mjs:3230` | `select` | `ديناميكي` | `labelField` |
| `apps/web/assets/app.mjs:3234` | `input` | `ديناميكي` | `labelField` |
| `apps/web/assets/app.mjs:3404` | `button` | `ديناميكي` | `valueLabel` |
| `apps/web/assets/app.mjs:3407` | `button` | `ديناميكي` | `valueLabel` |
| `apps/web/assets/app.mjs:3475` | `input` | `ديناميكي` | `buildFilters` |
| `apps/web/assets/app.mjs:3483` | `button` | `ديناميكي` | `buildFilters` |
| `apps/web/assets/app.mjs:3493` | `select` | `ديناميكي` | `selectFilter` |
| `apps/web/assets/app.mjs:3552` | `button` | `data-trip-order` | `cycleRows` |
| `apps/web/assets/app.mjs:3555` | `select` | `data-cycle-area` | `cycleRows` |
| `apps/web/assets/app.mjs:3556` | `select` | `data-cycle-rep` | `cycleRows` |
| `apps/web/assets/app.mjs:3557` | `input` | `ملاحظة اختيارية` | `cycleRows` |
| `apps/web/assets/app.mjs:3558` | `button` | `data-cycle-publish` | `cycleRows` |
| `apps/web/assets/app.mjs:3566` | `button` | `cycles-reopen-card` | `cycleRows` |
| `apps/web/assets/app.mjs:3567` | `button` | `cycles-refresh` | `cycleRows` |
| `apps/web/assets/app.mjs:3570` | `select` | `cycle-client` | `cycleRows` |
| `apps/web/assets/app.mjs:3571` | `input` | `cycle-month` | `cycleRows` |
| `apps/web/assets/app.mjs:3572` | `button` | `cycle-create` | `cycleRows` |
| `apps/web/assets/app.mjs:3583` | `input` | `trip-order-id` | `cycleRows` |
| `apps/web/assets/app.mjs:3584` | `input` | `trip-zip-file` | `cycleRows` |
| `apps/web/assets/app.mjs:3585` | `button` | `trip-zip-upload` | `cycleRows` |
| `apps/web/assets/app.mjs:3586` | `button` | `trip-folders-load` | `cycleRows` |
| `apps/web/assets/app.mjs:3595` | `select` | `analysis-client` | `cycleRows` |
| `apps/web/assets/app.mjs:3599` | `input` | `analysis-month` | `cycleRows` |
| `apps/web/assets/app.mjs:3600` | `button` | `analysis-load` | `cycleRows` |
| `apps/web/assets/app.mjs:3601` | `button` | `analysis-export` | `cycleRows` |
| `apps/web/assets/app.mjs:3841` | `select` | `data-unmatched-machine` | `renderUnmatchedFoldersList` |
| `apps/web/assets/app.mjs:3851` | `button` | `data-link-folder` | `renderUnmatchedFoldersList` |
| `apps/web/assets/app.mjs:3964` | `button` | `data-machine-notes` | `noteMachines` |
| `apps/web/assets/app.mjs:4034` | `select` | `machine-import-client` | `activeClients` |
| `apps/web/assets/app.mjs:4037` | `input` | `machine-import-file` | `activeClients` |
| `apps/web/assets/app.mjs:4038` | `select` | `machine-import-format` | `activeClients` |
| `apps/web/assets/app.mjs:4041` | `input` | `machine-import-deactivate` | `activeClients` |
| `apps/web/assets/app.mjs:4042` | `button` | `machine-import-preview` | `activeClients` |
| `apps/web/assets/app.mjs:4043` | `button` | `machine-import-apply` | `activeClients` |
| `apps/web/assets/app.mjs:4218` | `button` | `ديناميكي` | `renderResults` |
| `apps/web/assets/app.mjs:4220` | `button` | `ديناميكي` | `renderResults` |
| `apps/web/assets/app.mjs:4249` | `button` | `ديناميكي` | `renderRow` |
| `apps/web/assets/app.mjs:4250` | `button` | `ديناميكي` | `renderRow` |
| `apps/web/assets/app.mjs:4251` | `button` | `ديناميكي` | `renderRow` |
| `apps/web/assets/app.mjs:4333` | `form` | `ديناميكي` | `invoices` |
| `apps/web/assets/app.mjs:4338` | `input` | `receivedDate` | `invoices` |
| `apps/web/assets/app.mjs:4344` | `input` | `allocation-` | `invoices` |
| `apps/web/assets/app.mjs:4348` | `input` | `amountEgp` | `invoices` |
| `apps/web/assets/app.mjs:4350` | `button` | `تسجيل سند التحصيل والتوزيع` | `invoices` |
| `apps/web/assets/app.mjs:4351` | `button` | `data-role` | `invoices` |
| `apps/web/assets/app.mjs:4442` | `button` | `overview-refresh` | `renderOverviewConsole` |
| `apps/web/assets/app.mjs:4473` | `select` | `inv-status-filter` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4481` | `button` | `inv-new` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4482` | `button` | `inv-overdue` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4483` | `button` | `inv-client-statement` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4484` | `button` | `inv-number-ranges` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4485` | `button` | `inv-print` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4503` | `button` | `data-inv-pay` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4505` | `button` | `data-inv-pdf` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4509` | `button` | `data-inv-versions` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4510` | `button` | `data-inv-files` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4511` | `button` | `ديناميكي` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4512` | `button` | `data-inv-resend` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4514` | `button` | `ديناميكي` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4517` | `button` | `data-inv-additional` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4517` | `button` | `data-inv-revise` | `renderInvoicesConsole` |
| `apps/web/assets/app.mjs:4643` | `button` | `inv-generate-overdue-reminders` | `itemDescriptions` |
| `apps/web/assets/app.mjs:4648` | `button` | `data-overdue-statement` | `itemDescriptions` |
| `apps/web/assets/app.mjs:4689` | `button` | `inv-st-pdf` | `showCustomerStatement` |
| `apps/web/assets/app.mjs:4764` | `form` | `عميل نقدي (Walk-in)` | `winDevices` |
| `apps/web/assets/app.mjs:4770` | `select` | `clientId` | `winDevices` |
| `apps/web/assets/app.mjs:4771` | `input` | `invoiceDate` | `winDevices` |
| `apps/web/assets/app.mjs:4772` | `input` | `dueDate` | `winDevices` |
| `apps/web/assets/app.mjs:4775` | `button` | `inv-add-item` | `winDevices` |
| `apps/web/assets/app.mjs:4777` | `select` | `discountType` | `winDevices` |
| `apps/web/assets/app.mjs:4778` | `input` | `discountValue` | `winDevices` |
| `apps/web/assets/app.mjs:4779` | `input` | `taxPercent` | `winDevices` |
| `apps/web/assets/app.mjs:4783` | `button` | `إصدار الفاتورة` | `winDevices` |
| `apps/web/assets/app.mjs:4784` | `button` | `data-role` | `winDevices` |
| `apps/web/assets/app.mjs:4812` | `input` | `وصف الصنف / الخدمة` | `addItemRow` |
| `apps/web/assets/app.mjs:4813` | `input` | `data-field` | `addItemRow` |
| `apps/web/assets/app.mjs:4814` | `input` | `سعر الوحدة (ج.م)` | `addItemRow` |
| `apps/web/assets/app.mjs:4815` | `button` | `حذف البند` | `addItemRow` |
| `apps/web/assets/app.mjs:4945` | `button` | `tr-new-receipt` | `renderTreasuryConsole` |
| `apps/web/assets/app.mjs:4946` | `button` | `tr-new-expense` | `renderTreasuryConsole` |
| `apps/web/assets/app.mjs:4947` | `button` | `tr-transfer` | `renderTreasuryConsole` |
| `apps/web/assets/app.mjs:4948` | `button` | `tr-cib-revenue` | `renderTreasuryConsole` |
| `apps/web/assets/app.mjs:4949` | `button` | `tr-profitability` | `renderTreasuryConsole` |
| `apps/web/assets/app.mjs:4950` | `button` | `tr-refresh` | `renderTreasuryConsole` |
| `apps/web/assets/app.mjs:5145` | `select` | `wk-status-filter` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5152` | `button` | `wk-cut-plan` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5153` | `button` | `wk-new-extra-cost` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5161` | `button` | `data-wk-action` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5162` | `button` | `data-wk-action` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5164` | `button` | `data-wk-timer` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5165` | `button` | `data-wk-stage` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5166` | `button` | `data-wk-action` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5168` | `button` | `data-wk-action` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5183` | `button` | `data-ec-pdf` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5185` | `button` | `data-ec-approve` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5186` | `button` | `data-ec-reject` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5223` | `form` | `wk-cut-form` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5225` | `select` | `materialId` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5226` | `input` | `sheetW` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5227` | `input` | `sheetL` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5228` | `input` | `sheetQty` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5229` | `input` | `kerfMm` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5230` | `input` | `partId` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5231` | `input` | `partW` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5232` | `input` | `partL` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5233` | `input` | `partQty` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5234` | `input` | `allowRotation` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5237` | `button` | `حساب ومعاينة القص` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5238` | `button` | `data-role` | `renderWorkshopConsole` |
| `apps/web/assets/app.mjs:5455` | `button` | `hc-refresh` | `renderHealthCenterConsole` |
| `apps/web/assets/app.mjs:5480` | `button` | `hc-emergency-reconcile` | `renderHealthCenterConsole` |
| `apps/web/assets/app.mjs:5492` | `button` | `hc-file-integrity` | `renderHealthCenterConsole` |
| `apps/web/assets/app.mjs:5493` | `button` | `hc-deleted-links` | `renderHealthCenterConsole` |
| `apps/web/assets/app.mjs:5500` | `button` | `unlinked-files-preview` | `renderHealthCenterConsole` |
| `apps/web/assets/app.mjs:5506` | `button` | `orphan-blobs-preview` | `renderHealthCenterConsole` |
| `apps/web/assets/app.mjs:5512` | `button` | `quarantine-blobs-refresh` | `renderHealthCenterConsole` |
| `apps/web/assets/app.mjs:5517` | `button` | `file-review-refresh` | `renderHealthCenterConsole` |
| `apps/web/assets/app.mjs:5610` | `button` | `data-orphan-restore` | `refreshQuarantinedBlobs` |
| `apps/web/assets/app.mjs:5650` | `button` | `data-orphan-quarantine` | `refreshQuarantinedBlobs` |
| `apps/web/assets/app.mjs:5695` | `button` | `data-file-content-scan` | `refreshPendingReviews` |
| `apps/web/assets/app.mjs:5764` | `form` | `ديناميكي` | `openSimpleActionDialog` |
| `apps/web/assets/app.mjs:5770` | `select` | `ديناميكي` | `openSimpleActionDialog` |
| `apps/web/assets/app.mjs:5773` | `input` | `ديناميكي` | `openSimpleActionDialog` |
| `apps/web/assets/app.mjs:5780` | `button` | `ديناميكي` | `openSimpleActionDialog` |
| `apps/web/assets/app.mjs:5781` | `button` | `data-role` | `openSimpleActionDialog` |
| `apps/web/assets/app.mjs:5822` | `select` | `qt-status-filter` | `renderQuotationsConsole` |
| `apps/web/assets/app.mjs:5828` | `button` | `qt-pricing-calc` | `renderQuotationsConsole` |
| `apps/web/assets/app.mjs:5829` | `button` | `qt-packaging-calc` | `renderQuotationsConsole` |
| `apps/web/assets/app.mjs:5830` | `button` | `qt-new` | `renderQuotationsConsole` |
| `apps/web/assets/app.mjs:5847` | `button` | `data-qt-present` | `renderQuotationsConsole` |
| `apps/web/assets/app.mjs:5849` | `button` | `data-qt-pdf` | `renderQuotationsConsole` |
| `apps/web/assets/app.mjs:5853` | `button` | `data-qt-invoice-pdf` | `renderQuotationsConsole` |
| `apps/web/assets/app.mjs:5854` | `button` | `data-qt-resend` | `renderQuotationsConsole` |
| `apps/web/assets/app.mjs:5859` | `button` | `data-qt-approve` | `renderQuotationsConsole` |
| `apps/web/assets/app.mjs:5861` | `button` | `data-qt-ref-diff` | `renderQuotationsConsole` |
| `apps/web/assets/app.mjs:5917` | `form` | `عميل نقدي / غير محدد` | `ensureInventoryLoaded` |
| `apps/web/assets/app.mjs:5923` | `select` | `clientId` | `ensureInventoryLoaded` |
| `apps/web/assets/app.mjs:5924` | `input` | `displayNumber` | `ensureInventoryLoaded` |
| `apps/web/assets/app.mjs:5925` | `input` | `validUntil` | `ensureInventoryLoaded` |
| `apps/web/assets/app.mjs:5929` | `button` | `qt-add-item` | `ensureInventoryLoaded` |
| `apps/web/assets/app.mjs:5935` | `button` | `حفظ عرض السعر` | `ensureInventoryLoaded` |
| `apps/web/assets/app.mjs:5936` | `button` | `data-role` | `ensureInventoryLoaded` |
| `apps/web/assets/app.mjs:5958` | `input` | `وصف البند` | `addItemRow` |
| `apps/web/assets/app.mjs:5959` | `input` | `الكمية` | `addItemRow` |
| `apps/web/assets/app.mjs:5960` | `input` | `سعر الوحدة (ج.م)` | `addItemRow` |
| `apps/web/assets/app.mjs:5961` | `button` | `حذف البند` | `addItemRow` |
| `apps/web/assets/app.mjs:6088` | `button` | `pay-new-run` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6089` | `button` | `pay-new-adv` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6090` | `button` | `pay-new-salary` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6091` | `button` | `pay-new-adjustment` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6092` | `button` | `pay-cost-centers` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6093` | `button` | `pay-refresh` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6108` | `button` | `data-pay-approve` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6110` | `button` | `data-pay-report` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6111` | `button` | `data-pay-pdf` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6112` | `button` | `data-pay-xlsx` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6135` | `button` | `data-pay-file` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6136` | `button` | `data-pay-salary` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6137` | `button` | `data-pay-adjust` | `renderPayrollConsole` |
| `apps/web/assets/app.mjs:6278` | `button` | `data-run-pdf` | `openRunDetail` |
| `apps/web/assets/app.mjs:6279` | `button` | `data-run-xlsx` | `openRunDetail` |
| `apps/web/assets/app.mjs:6298` | `button` | `data-line-pay` | `openRunDetail` |
| `apps/web/assets/app.mjs:6300` | `button` | `data-line-settle` | `openRunDetail` |
| `apps/web/assets/app.mjs:6301` | `button` | `data-payslip-pdf` | `openRunDetail` |
| `apps/web/assets/app.mjs:6302` | `button` | `data-payslip-xlsx` | `openRunDetail` |
| `apps/web/assets/app.mjs:6425` | `button` | `data-emp-payslip-pdf` | `openEmployeeFile` |
| `apps/web/assets/app.mjs:6426` | `button` | `data-emp-payslip-xlsx` | `openEmployeeFile` |
| `apps/web/assets/app.mjs:6470` | `button` | `data-cc-pdf` | `loadCostCenters` |
| `apps/web/assets/app.mjs:6471` | `button` | `data-cc-xlsx` | `loadCostCenters` |

</details>

<details>
<summary>erp-panels.mjs · 11</summary>

| المصدر | النوع | العلامة | المعالج أو السياق |
|---|---|---|---|
| `apps/web/assets/erp-panels.mjs:47` | `button` | `erp-target-edit` | `appendTargetsPanel` |
| `apps/web/assets/erp-panels.mjs:48` | `button` | `erp-target-refresh` | `appendTargetsPanel` |
| `apps/web/assets/erp-panels.mjs:96` | `button` | `erp-cut1d-open` | `appendWorkshopErpPanels` |
| `apps/web/assets/erp-panels.mjs:97` | `button` | `erp-tpl-new` | `appendWorkshopErpPanels` |
| `apps/web/assets/erp-panels.mjs:199` | `button` | `erp-stock-count-new` | `appendInventoryErpPanels` |
| `apps/web/assets/erp-panels.mjs:200` | `button` | `erp-inventory-erp-refresh` | `appendInventoryErpPanels` |
| `apps/web/assets/erp-panels.mjs:248` | `button` | `data-approve-sc` | `appendInventoryErpPanels` |
| `apps/web/assets/erp-panels.mjs:270` | `button` | `data-barcode-offcut` | `appendInventoryErpPanels` |
| `apps/web/assets/erp-panels.mjs:310` | `button` | `erp-wse-new` | `appendServiceExpensesPanel` |
| `apps/web/assets/erp-panels.mjs:311` | `button` | `erp-wse-refresh` | `appendServiceExpensesPanel` |
| `apps/web/assets/erp-panels.mjs:367` | `button` | `erp-support-refresh` | `appendOpsErpPanels` |

</details>

<details>
<summary>supervisor-map.mjs · 8</summary>

| المصدر | النوع | العلامة | المعالج أو السياق |
|---|---|---|---|
| `apps/web/assets/supervisor-map.mjs:6` | `button` | `تكبير` | `createSupervisorMap` |
| `apps/web/assets/supervisor-map.mjs:7` | `button` | `تصغير` | `createSupervisorMap` |
| `apps/web/assets/supervisor-map.mjs:8` | `button` | `احتواء الكل` | `createSupervisorMap` |
| `apps/web/assets/supervisor-map.mjs:9` | `button` | `ملء الشاشة` | `createSupervisorMap` |
| `apps/web/assets/supervisor-map.mjs:12` | `button` | `▶ تشغيل المسار` | `createSupervisorMap` |
| `apps/web/assets/supervisor-map.mjs:13` | `input` | `الخط الزمني للمسار` | `createSupervisorMap` |
| `apps/web/assets/supervisor-map.mjs:14` | `select` | `سرعة التشغيل` | `createSupervisorMap` |
| `apps/web/assets/supervisor-map.mjs:21` | `button` | `نسخ الإحداثيات` | `createSupervisorMap` |

</details>

<details>
<summary>v2-screens.mjs · 86</summary>

| المصدر | النوع | العلامة | المعالج أو السياق |
|---|---|---|---|
| `apps/web/assets/v2-screens.mjs:32` | `button` | `إعادة المحاولة` | `renderStateCard` |
| `apps/web/assets/v2-screens.mjs:61` | `button` | `sup-export-xlsx` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:62` | `button` | `sup-refresh` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:67` | `button` | `data-suptab` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:68` | `button` | `data-suptab` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:74` | `select` | `sup-rep-select` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:77` | `button` | `data-preset` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:78` | `button` | `data-preset` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:80` | `input` | `sup-from` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:81` | `input` | `sup-to` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:82` | `input` | `sup-show-sites` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:89` | `input` | `sup-rep-search` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:104` | `button` | `sup-lb-prev` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:105` | `button` | `sup-lb-next` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:106` | `button` | `sup-lb-close` | `renderSupervisorRadarConsole` |
| `apps/web/assets/v2-screens.mjs:184` | `button` | `ديناميكي` | `reps` |
| `apps/web/assets/v2-screens.mjs:262` | `button` | `data-lat` | `noDataDays` |
| `apps/web/assets/v2-screens.mjs:315` | `input` | `ملاحظة قرار الموقع (اختياري)` | `renderReviews` |
| `apps/web/assets/v2-screens.mjs:316` | `button` | `ديناميكي` | `renderReviews` |
| `apps/web/assets/v2-screens.mjs:317` | `button` | `ديناميكي` | `renderReviews` |
| `apps/web/assets/v2-screens.mjs:326` | `input` | `—` | `renderReviews` |
| `apps/web/assets/v2-screens.mjs:333` | `button` | `data-visit` | `renderReviews` |
| `apps/web/assets/v2-screens.mjs:342` | `input` | `ملاحظة المراجعة (إجبارية عند طلب إعادة التصوير)` | `renderReviews` |
| `apps/web/assets/v2-screens.mjs:343` | `button` | `ديناميكي` | `renderReviews` |
| `apps/web/assets/v2-screens.mjs:344` | `button` | `ديناميكي` | `renderReviews` |
| `apps/web/assets/v2-screens.mjs:358` | `input` | `sup-qa-select-all` | `renderReviews` |
| `apps/web/assets/v2-screens.mjs:359` | `button` | `sup-qa-approve-all` | `renderReviews` |
| `apps/web/assets/v2-screens.mjs:504` | `input` | `gl-month` | `renderGeneralLedgerConsole` |
| `apps/web/assets/v2-screens.mjs:505` | `button` | `gl-refresh` | `renderGeneralLedgerConsole` |
| `apps/web/assets/v2-screens.mjs:544` | `button` | `pur-refresh` | `renderPurchasesConsole` |
| `apps/web/assets/v2-screens.mjs:586` | `input` | `att-month` | `renderAttendanceConsole` |
| `apps/web/assets/v2-screens.mjs:587` | `button` | `att-refresh` | `renderAttendanceConsole` |
| `apps/web/assets/v2-screens.mjs:625` | `button` | `tech-refresh` | `renderTechnicianWorkspaceConsole` |
| `apps/web/assets/v2-screens.mjs:658` | `button` | `pr-refresh` | `renderPhotoReviewConsole` |
| `apps/web/assets/v2-screens.mjs:673` | `button` | `ديناميكي` | `load` |
| `apps/web/assets/v2-screens.mjs:674` | `button` | `ديناميكي` | `load` |
| `apps/web/assets/v2-screens.mjs:675` | `button` | `ديناميكي` | `load` |
| `apps/web/assets/v2-screens.mjs:684` | `button` | `ديناميكي` | `load` |
| `apps/web/assets/v2-screens.mjs:685` | `button` | `ديناميكي` | `load` |
| `apps/web/assets/v2-screens.mjs:716` | `button` | `ae-refresh` | `renderArchiveEmployeesConsole` |
| `apps/web/assets/v2-screens.mjs:730` | `button` | `ديناميكي` | `load` |
| `apps/web/assets/v2-screens.mjs:767` | `button` | `not-refresh` | `renderNotificationsConsole` |
| `apps/web/assets/v2-screens.mjs:780` | `button` | `ديناميكي` | `load` |
| `apps/web/assets/v2-screens.mjs:804` | `form` | `settings-form` | `renderSystemSettingsConsole` |
| `apps/web/assets/v2-screens.mjs:805` | `input` | `set-scope` | `renderSystemSettingsConsole` |
| `apps/web/assets/v2-screens.mjs:806` | `input` | `set-key` | `renderSystemSettingsConsole` |
| `apps/web/assets/v2-screens.mjs:807` | `input` | `set-val` | `renderSystemSettingsConsole` |
| `apps/web/assets/v2-screens.mjs:808` | `button` | `حفظ الإعداد` | `renderSystemSettingsConsole` |
| `apps/web/assets/v2-screens.mjs:853` | `button` | `ct-refresh` | `renderCutTemplatesConsole` |
| `apps/web/assets/v2-screens.mjs:891` | `button` | `mod-save-order` | `renderMaintenanceOrderDetailConsole` |
| `apps/web/assets/v2-screens.mjs:914` | `select` | `data-index` | `renderPhotos` |
| `apps/web/assets/v2-screens.mjs:919` | `select` | `زاوية التدوير` | `renderPhotos` |
| `apps/web/assets/v2-screens.mjs:925` | `button` | `data-index` | `renderPhotos` |
| `apps/web/assets/v2-screens.mjs:926` | `button` | `data-index` | `renderPhotos` |
| `apps/web/assets/v2-screens.mjs:997` | `form` | `ديناميكي` | `cardDescriptionsHtml` |
| `apps/web/assets/v2-screens.mjs:998` | `select` | `reasonVersionId` | `cardDescriptionsHtml` |
| `apps/web/assets/v2-screens.mjs:1002` | `select` | `actionTypeId` | `cardDescriptionsHtml` |
| `apps/web/assets/v2-screens.mjs:1006` | `input` | `partLabel` | `cardDescriptionsHtml` |
| `apps/web/assets/v2-screens.mjs:1007` | `input` | `quantity` | `cardDescriptionsHtml` |
| `apps/web/assets/v2-screens.mjs:1008` | `input` | `quantityJustification` | `cardDescriptionsHtml` |
| `apps/web/assets/v2-screens.mjs:1009` | `input` | `detailNote` | `cardDescriptionsHtml` |
| `apps/web/assets/v2-screens.mjs:1010` | `button` | `حفظ وصف الكارت` | `cardDescriptionsHtml` |
| `apps/web/assets/v2-screens.mjs:1103` | `button` | `mc-refresh` | `renderMaintenanceCatalogConsole` |
| `apps/web/assets/v2-screens.mjs:1106` | `button` | `data-subtab` | `renderMaintenanceCatalogConsole` |
| `apps/web/assets/v2-screens.mjs:1107` | `button` | `data-subtab` | `renderMaintenanceCatalogConsole` |
| `apps/web/assets/v2-screens.mjs:1108` | `button` | `data-subtab` | `renderMaintenanceCatalogConsole` |
| `apps/web/assets/v2-screens.mjs:1124` | `form` | `mc-reason-form` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1126` | `select` | `categoryId` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1131` | `input` | `code` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1134` | `input` | `label` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1137` | `select` | `actionMeaning` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1146` | `select` | `defaultUnit` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1152` | `input` | `isCountable` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1153` | `button` | `حفظ السبب` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1160` | `select` | `mc-status-filter` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1174` | `button` | `ديناميكي` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1221` | `form` | `mc-cat-form` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1222` | `input` | `code` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1223` | `input` | `label` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1224` | `button` | `حفظ التصنيف` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1231` | `button` | `ديناميكي` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1250` | `form` | `mc-act-form` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1251` | `input` | `code` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1252` | `input` | `label` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1253` | `button` | `حفظ الإجراء` | `filtered` |
| `apps/web/assets/v2-screens.mjs:1260` | `button` | `ديناميكي` | `filtered` |

</details>

<details>
<summary>index.html · 5</summary>

| المصدر | النوع | العلامة | المعالج أو السياق |
|---|---|---|---|
| `apps/web/index.html:17` | `form` | `record-form` | `—` |
| `apps/web/index.html:20` | `button` | `إغلاق` | `—` |
| `apps/web/index.html:25` | `button` | `إلغاء` | `—` |
| `apps/web/index.html:26` | `button` | `submit-record` | `—` |
| `apps/web/index.html:32` | `button` | `machine-history-close` | `—` |

</details>

### دليل مسارات الخادم

التصنيف تقريبي حسب كلمات المسار. علامة ↳ تعني تطابق مسار أو بادئة داخل فرع وتحتاج قراءة شرط HTTP المحيط. لا تُعد كل بادئة واجهة مستقلة. عمود الواجهة يذكر أول استدعاء نصي مطابق أو بادئة قريبة، ولا يثبت تنفيذ الطلب. الشرطة تعني أن الربط النصي غير محسوم.

<details>
<summary>النظام ومراجعة التصنيف · 26</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| GET | `/api/v3/health` | `apps/api/server.mjs:277` | `apps/web/assets/app.mjs:4259` |
| ↳ | `/api/v3/admin/emergency/` | `apps/api/server.mjs:397` | `—` |
| GET | `/api/v3/admin/emergency/status` | `apps/api/server.mjs:405` | `apps/web/assets/app.mjs:5449` |
| POST | `/api/v3/admin/emergency/heartbeat` | `apps/api/server.mjs:408` | `—` |
| POST | `/api/v3/admin/emergency/reconcile` | `apps/api/server.mjs:412` | `apps/web/assets/app.mjs:5530` |
| GET | `/api/v3/admin/health-center` | `apps/api/server.mjs:425` | `apps/web/assets/app.mjs:5447` |
| GET | `/api/v3/dashboard/overview` | `apps/api/server.mjs:439` | `apps/web/assets/app.mjs:4412` |
| GET | `/api/v3/setup/status` | `apps/api/server.mjs:781` | `apps/web/assets/app.mjs:4261` |
| POST | `/api/v3/setup/admin` | `apps/api/server.mjs:793` | `apps/web/assets/app.mjs:452` |
| ↳ | `/api/v3/admin/approvals` | `apps/api/server.mjs:1132` | `apps/web/assets/app.mjs:1870` |
| ↳ | `/api/v3/admin/approvals` | `apps/api/server.mjs:1141` | `apps/web/assets/app.mjs:1870` |
| ↳ | `/api/v3/admin/approvals/:id/decision` | `apps/api/server.mjs:1155` | `apps/web/assets/app.mjs:2366` |
| ↳ | `/api/v3/admin/diagnostics` | `apps/api/server.mjs:1205` | `apps/web/assets/app.mjs:1871` |
| GET | `/api/v3/admin/diagnostics` | `apps/api/server.mjs:1213` | `apps/web/assets/app.mjs:1871` |
| POST | `/api/v3/admin/diagnostics/import` | `apps/api/server.mjs:1229` | `apps/web/assets/app.mjs:1835` |
| ↳ | `/api/v3/admin/diagnostics/:id/status` | `apps/api/server.mjs:1236` | `apps/web/assets/app.mjs:2099` |
| ↳ | `/api/v3/admin/releases` | `apps/api/server.mjs:1249` | `apps/web/assets/app.mjs:1872` |
| GET | `/api/v3/admin/releases` | `apps/api/server.mjs:1257` | `apps/web/assets/app.mjs:1872` |
| POST | `/api/v3/admin/releases` | `apps/api/server.mjs:1273` | `apps/web/assets/app.mjs:1872` |
| ↳ | `/api/v3/admin/releases/:id/status` | `apps/api/server.mjs:1282` | `apps/web/assets/app.mjs:2172` |
| GET | `/api/v3/admin/audit` | `apps/api/server.mjs:1295` | `apps/web/assets/app.mjs:1872` |
| ↳ | `/api/v3/admin/audit` | `apps/api/server.mjs:1298` | `apps/web/assets/app.mjs:1872` |
| ↳ | `/api/v3/v2-screens/` | `apps/api/server.mjs:1952` | `—` |
| GET | `/api/v3/v2-screens/settings` | `apps/api/server.mjs:1988` | `apps/web/assets/v2-screens.mjs:818` |
| POST | `/api/v3/v2-screens/settings` | `apps/api/server.mjs:1990` | `apps/web/assets/v2-screens.mjs:818` |
| ↳ | `/api/v3/erp/` | `apps/api/server.mjs:2022` | `—` |

</details>

<details>
<summary>التسعير والعروض · 11</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| POST | `/api/v3/pricing/calculate` | `apps/api/server.mjs:293` | `apps/web/assets/app.mjs:2852` |
| ↳ | `/api/v3/pricing/calculate` | `apps/api/server.mjs:296` | `apps/web/assets/app.mjs:2852` |
| POST | `/api/v3/pricing/packaging-estimate` | `apps/api/server.mjs:311` | `apps/web/assets/app.mjs:2870` |
| POST | `/api/v3/pricing/quotes` | `apps/api/server.mjs:311` | `apps/web/assets/app.mjs:2847` |
| ↳ | `/api/v3/pricing/packaging-estimate` | `apps/api/server.mjs:318` | `apps/web/assets/app.mjs:2870` |
| ↳ | `/api/v3/pricing/quotes` | `apps/api/server.mjs:321` | `apps/web/assets/app.mjs:2847` |
| GET | `/api/v3/pricing/quotes/` | `apps/api/server.mjs:333` | `apps/web/assets/app.mjs:2836` |
| ↳ | `/api/v3/pricing/quotes/:id/reference-changes` | `apps/api/server.mjs:336` | `apps/web/assets/app.mjs:2836` |
| GET | `/api/v3/sales/quotations` | `apps/api/server.mjs:471` | `apps/web/assets/app.mjs:5812` |
| ↳ | `/api/v3/sales/quotations/:id/pdf` | `apps/api/server.mjs:474` | `apps/web/assets/app.mjs:6012` |
| ↳ | `/api/v3/sales/quotations` | `apps/api/server.mjs:495` | `apps/web/assets/app.mjs:5812` |

</details>

<details>
<summary>الفواتير والتحصيل · 13</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| GET | `/api/v3/sales/customers/` | `apps/api/server.mjs:350` | `apps/web/assets/app.mjs:4656` |
| ↳ | `/api/v3/sales/customers/:id/statement(/pdf)?` | `apps/api/server.mjs:353` | `apps/web/assets/app.mjs:4656` |
| GET | `/api/v3/sales/overdue` | `apps/api/server.mjs:375` | `apps/web/assets/app.mjs:4638` |
| ↳ | `/api/v3/sales/overdue` | `apps/api/server.mjs:378` | `apps/web/assets/app.mjs:4638` |
| GET | `/api/v3/sales/clients` | `apps/api/server.mjs:453` | `apps/web/assets/app.mjs:4467` |
| ↳ | `/api/v3/sales/clients` | `apps/api/server.mjs:456` | `apps/web/assets/app.mjs:4467` |
| GET | `/api/v3/sales/invoices/` | `apps/api/server.mjs:514` | `apps/web/assets/app.mjs:181` |
| ↳ | `/api/v3/sales/invoices/:id/pdf` | `apps/api/server.mjs:517` | `apps/web/assets/app.mjs:181` |
| ↳ | `/api/v3/sales/invoices/:id/document` | `apps/api/server.mjs:518` | `apps/web/assets/app.mjs:181` |
| ↳ | `/api/v3/sales/invoices/:id/versions` | `apps/api/server.mjs:519` | `apps/web/assets/app.mjs:181` |
| POST | `/api/v3/sales/invoices/` | `apps/api/server.mjs:545` | `apps/web/assets/app.mjs:181` |
| ↳ | `/api/v3/sales/invoices/:id/resend` | `apps/api/server.mjs:548` | `apps/web/assets/app.mjs:181` |
| GET | `/api/v3/sales/invoices` | `apps/api/server.mjs:562` | `apps/web/assets/app.mjs:4321` |

</details>

<details>
<summary>الموظفون والرواتب · 17</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| GET | `/api/v3/payroll/overview` | `apps/api/server.mjs:580` | `apps/web/assets/app.mjs:6079` |
| GET | `/api/v3/payroll/` | `apps/api/server.mjs:594` | `—` |
| ↳ | `/api/v3/payroll/runs/:id/report` | `apps/api/server.mjs:603` | `apps/web/assets/app.mjs:6271` |
| ↳ | `/api/v3/payroll/runs/:id/report/pdf` | `apps/api/server.mjs:604` | `apps/web/assets/app.mjs:6271` |
| ↳ | `/api/v3/payroll/runs/:id/report/xlsx` | `apps/api/server.mjs:605` | `apps/web/assets/app.mjs:6271` |
| ↳ | `/api/v3/payroll/employees/:id/file` | `apps/api/server.mjs:606` | `apps/web/assets/app.mjs:6376` |
| ↳ | `/api/v3/payroll/employees/:id/payslips/:id` | `apps/api/server.mjs:607` | `apps/web/assets/app.mjs:6376` |
| ↳ | `/api/v3/payroll/employees/:id/payslips/:id/pdf` | `apps/api/server.mjs:608` | `apps/web/assets/app.mjs:6376` |
| ↳ | `/api/v3/payroll/employees/:id/payslips/:id/xlsx` | `apps/api/server.mjs:609` | `apps/web/assets/app.mjs:6376` |
| ↳ | `/api/v3/payroll/cost-centers` | `apps/api/server.mjs:642` | `apps/web/assets/app.mjs:6464` |
| ↳ | `/api/v3/payroll/cost-centers/pdf` | `apps/api/server.mjs:642` | `—` |
| ↳ | `/api/v3/payroll/cost-centers/xlsx` | `apps/api/server.mjs:642` | `—` |
| ↳ | `/api/v3/payroll/cost-centers` | `apps/api/server.mjs:647` | `apps/web/assets/app.mjs:6464` |
| ↳ | `/api/v3/admin/employees/options` | `apps/api/server.mjs:1032` | `apps/web/assets/app.mjs:2290` |
| ↳ | `/api/v3/admin/employees/options` | `apps/api/server.mjs:1035` | `apps/web/assets/app.mjs:2290` |
| GET | `/api/v3/v2-screens/attendance` | `apps/api/server.mjs:1972` | `apps/web/assets/v2-screens.mjs:596` |
| GET | `/api/v3/v2-screens/archive-employees` | `apps/api/server.mjs:1982` | `apps/web/assets/v2-screens.mjs:722` |

</details>

<details>
<summary>المالية · 8</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| GET | `/api/v3/treasury/overview` | `apps/api/server.mjs:666` | `apps/web/assets/app.mjs:4937` |
| GET | `/api/v3/finance/profitability` | `apps/api/server.mjs:683` | `apps/web/assets/app.mjs:4980` |
| ↳ | `/api/v3/finance/profitability` | `apps/api/server.mjs:686` | `apps/web/assets/app.mjs:4980` |
| GET | `/api/v3/v2-screens/accounting` | `apps/api/server.mjs:1968` | `apps/web/assets/v2-screens.mjs:514` |
| GET | `/api/v3/erp/finance/targets` | `apps/api/server.mjs:2050` | `apps/web/assets/erp-panels.mjs:40` |
| POST | `/api/v3/erp/finance/targets` | `apps/api/server.mjs:2056` | `apps/web/assets/erp-panels.mjs:40` |
| GET | `/api/v3/erp/finance/workshop-service-expenses` | `apps/api/server.mjs:2058` | `apps/web/assets/erp-panels.mjs:304` |
| POST | `/api/v3/erp/finance/workshop-service-expenses` | `apps/api/server.mjs:2060` | `apps/web/assets/erp-panels.mjs:304` |

</details>

<details>
<summary>الورشة · 13</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| GET | `/api/v3/workshop/extra-costs` | `apps/api/server.mjs:707` | `apps/web/assets/app.mjs:5139` |
| ↳ | `/api/v3/workshop/extra-costs` | `apps/api/server.mjs:710` | `apps/web/assets/app.mjs:5139` |
| GET | `/api/v3/workshop/orders/admin` | `apps/api/server.mjs:727` | `apps/web/assets/app.mjs:5129` |
| GET | `/api/v3/workshop/orders` | `apps/api/server.mjs:745` | `—` |
| ↳ | `/api/v3/workshop/orders` | `apps/api/server.mjs:748` | `—` |
| POST | `/api/v3/workshop/cut-plans/propose` | `apps/api/server.mjs:763` | `apps/web/assets/app.mjs:5272` |
| ↳ | `/api/v3/workshop/cut-plans/propose` | `apps/api/server.mjs:766` | `apps/web/assets/app.mjs:5272` |
| GET | `/api/v3/v2-screens/technician` | `apps/api/server.mjs:1974` | `apps/web/assets/v2-screens.mjs:631` |
| GET | `/api/v3/v2-screens/cut-templates` | `apps/api/server.mjs:1992` | `apps/web/assets/v2-screens.mjs:859` |
| POST | `/api/v3/erp/workshop/profile-cut-plan` | `apps/api/server.mjs:2042` | `apps/web/assets/erp-panels.mjs:120` |
| GET | `/api/v3/erp/workshop/cost-comparison` | `apps/api/server.mjs:2044` | `apps/web/assets/erp-panels.mjs:176` |
| GET | `/api/v3/erp/workshop/job-templates` | `apps/api/server.mjs:2046` | `apps/web/assets/erp-panels.mjs:149` |
| POST | `/api/v3/erp/workshop/job-templates` | `apps/api/server.mjs:2048` | `apps/web/assets/erp-panels.mjs:149` |

</details>

<details>
<summary>الحسابات والصلاحيات · 10</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| POST | `/api/v3/auth/devices/approve-by-code` | `apps/api/server.mjs:842` | `apps/web/assets/app.mjs:504` |
| POST | `/api/v3/auth/sessions` | `apps/api/server.mjs:875` | `apps/web/assets/app.mjs:481` |
| POST | `/api/v3/auth/logout` | `apps/api/server.mjs:912` | `apps/web/assets/app.mjs:712` |
| GET | `/api/v3/auth/me` | `apps/api/server.mjs:926` | `apps/web/assets/app.mjs:519` |
| ↳ | `/api/v3/admin/users` | `apps/api/server.mjs:1061` | `apps/web/assets/app.mjs:1867` |
| ↳ | `/api/v3/admin/users` | `apps/api/server.mjs:1070` | `apps/web/assets/app.mjs:1867` |
| POST | `/api/v3/admin/users` | `apps/api/server.mjs:1086` | `apps/web/assets/app.mjs:1867` |
| ↳ | `/api/v3/admin/users/:id/status` | `apps/api/server.mjs:1092` | `apps/web/assets/app.mjs:2320` |
| ↳ | `/api/v3/admin/devices` | `apps/api/server.mjs:1104` | `apps/web/assets/app.mjs:1868` |
| ↳ | `/api/v3/admin/devices` | `apps/api/server.mjs:1107` | `apps/web/assets/app.mjs:1868` |

</details>

<details>
<summary>المزامنة والأحداث · 14</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| POST | `/api/v3/sync/push` | `apps/api/server.mjs:948` | `apps/web/assets/app.mjs:3425` |
| GET | `/api/v3/sync/operations/` | `apps/api/server.mjs:964` | `—` |
| ↳ | `/api/v3/sync/operations/:id` | `apps/api/server.mjs:966` | `—` |
| GET | `/api/v3/sync/pull` | `apps/api/server.mjs:982` | `—` |
| ↳ | `/api/v3/sync/pull` | `apps/api/server.mjs:985` | `—` |
| GET | `/api/v3/sync/snapshots` | `apps/api/server.mjs:1007` | `—` |
| ↳ | `/api/v3/sync/snapshots` | `apps/api/server.mjs:1010` | `—` |
| ↳ | `/api/v3/admin/conflicts` | `apps/api/server.mjs:1167` | `apps/web/assets/app.mjs:1869` |
| ↳ | `/api/v3/admin/conflicts` | `apps/api/server.mjs:1176` | `apps/web/assets/app.mjs:1869` |
| ↳ | `/api/v3/admin/conflicts/:id/decision` | `apps/api/server.mjs:1193` | `apps/web/assets/app.mjs:2358` |
| ↳ | `/api/v3/v2-screens/notifications/:id/read` | `apps/api/server.mjs:1961` | `apps/web/assets/v2-screens.mjs:788` |
| GET | `/api/v3/v2-screens/notifications` | `apps/api/server.mjs:1984` | `apps/web/assets/v2-screens.mjs:773` |
| GET | `/api/v3/erp/operations/n8n/status` | `apps/api/server.mjs:2062` | `apps/web/assets/erp-panels.mjs:355` |
| POST | `/api/v3/erp/operations/n8n/test` | `apps/api/server.mjs:2064` | `—` |

</details>

<details>
<summary>الصيانة · 23</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| ↳ | `/api/v3/admin/maintenance/cycles` | `apps/api/server.mjs:1318` | `apps/web/assets/app.mjs:3508` |
| ↳ | `/api/v3/admin/maintenance/cycle-references` | `apps/api/server.mjs:1319` | `apps/web/assets/app.mjs:3509` |
| GET | `/api/v3/admin/maintenance/cycles` | `apps/api/server.mjs:1327` | `apps/web/assets/app.mjs:3508` |
| GET | `/api/v3/admin/maintenance/cycle-references` | `apps/api/server.mjs:1337` | `apps/web/assets/app.mjs:3509` |
| POST | `/api/v3/admin/maintenance/cycles` | `apps/api/server.mjs:1342` | `apps/web/assets/app.mjs:3508` |
| ↳ | `/api/v3/maintenance/analysis/` | `apps/api/server.mjs:1373` | `—` |
| ↳ | `/api/v3/maintenance/orders/` | `apps/api/server.mjs:1374` | `apps/web/assets/app.mjs:3691` |
| ↳ | `/api/v3/maintenance/unmatched-folders/` | `apps/api/server.mjs:1375` | `apps/web/assets/app.mjs:3864` |
| ↳ | `/api/v3/maintenance/cards/` | `apps/api/server.mjs:1377` | `apps/web/assets/app.mjs:1133` |
| ↳ | `/api/v3/maintenance/orders/:id/(unmatched-folders trip-folders/import)` | `apps/api/server.mjs:1400` | `apps/web/assets/app.mjs:3691` |
| ↳ | `/api/v3/maintenance/unmatched-folders/:id/link` | `apps/api/server.mjs:1401` | `apps/web/assets/app.mjs:3864` |
| ↳ | `/api/v3/maintenance/cards/:id/public-note` | `apps/api/server.mjs:1403` | `apps/web/assets/app.mjs:1133` |
| GET | `/api/v3/maintenance/analysis/records` | `apps/api/server.mjs:1420` | `apps/web/assets/app.mjs:3771` |
| GET | `/api/v3/maintenance/analysis/notes` | `apps/api/server.mjs:1423` | `apps/web/assets/app.mjs:3772` |
| GET | `/api/v3/rep/maintenance-work` | `apps/api/server.mjs:1692` | `—` |
| ↳ | `/api/v3/rep/maintenance-work` | `apps/api/server.mjs:1695` | `—` |
| ↳ | `/api/v3/v2-screens/visits/:id/review` | `apps/api/server.mjs:1959` | `apps/web/assets/v2-screens.mjs:689` |
| ↳ | `/api/v3/v2-screens/maintenance/orders/:id` | `apps/api/server.mjs:1962` | `apps/web/assets/v2-screens.mjs:967` |
| ↳ | `/api/v3/v2-screens/maintenance/cards/:id/reasons` | `apps/api/server.mjs:1964` | `apps/web/assets/v2-screens.mjs:1054` |
| GET | `/api/v3/v2-screens/maintenance/catalog` | `apps/api/server.mjs:1999` | `apps/web/assets/v2-screens.mjs:968` |
| POST | `/api/v3/v2-screens/maintenance/catalog/categories` | `apps/api/server.mjs:2001` | `apps/web/assets/v2-screens.mjs:1237` |
| POST | `/api/v3/v2-screens/maintenance/catalog/action-types` | `apps/api/server.mjs:2004` | `apps/web/assets/v2-screens.mjs:1266` |
| POST | `/api/v3/v2-screens/maintenance/catalog/reasons` | `apps/api/server.mjs:2007` | `apps/web/assets/v2-screens.mjs:1183` |

</details>

<details>
<summary>الدليل · 13</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| ↳ | `/api/v3/admin/maintenance/cycles/:id/areas` | `apps/api/server.mjs:1355` | `apps/web/assets/app.mjs:3661` |
| ↳ | `/api/v3/maintenance/machines/import/` | `apps/api/server.mjs:1376` | `—` |
| ↳ | `/api/v3/maintenance/machines/` | `apps/api/server.mjs:1378` | `apps/web/assets/app.mjs:3376` |
| ↳ | `/api/v3/maintenance/machines/:id/notes` | `apps/api/server.mjs:1402` | `apps/web/assets/app.mjs:3376` |
| GET | `/api/v3/maintenance/analysis/areas` | `apps/api/server.mjs:1417` | `apps/web/assets/app.mjs:3770` |
| POST | `/api/v3/maintenance/machines/import/preview` | `apps/api/server.mjs:1434` | `apps/web/assets/app.mjs:4087` |
| POST | `/api/v3/maintenance/machines/import/apply` | `apps/api/server.mjs:1438` | `apps/web/assets/app.mjs:4126` |
| GET | `/api/v3/maintenance/machines/` | `apps/api/server.mjs:1455` | `apps/web/assets/app.mjs:3376` |
| ↳ | `/api/v3/maintenance/machines/:id/history` | `apps/api/server.mjs:1458` | `apps/web/assets/app.mjs:3376` |
| GET | `/api/v3/maintenance/reports/clients` | `apps/api/server.mjs:1503` | `apps/web/assets/app.mjs:1024` |
| GET | `/api/v3/maintenance/directory` | `apps/api/server.mjs:1665` | `apps/web/assets/app.mjs:3451` |
| ↳ | `/api/v3/maintenance/directory` | `apps/api/server.mjs:1668` | `apps/web/assets/app.mjs:3451` |
| ↳ | `/api/v3/v2-screens/machine-requests/:id/decide` | `apps/api/server.mjs:1960` | `apps/web/assets/v2-screens.mjs:693` |

</details>

<details>
<summary>التقارير · 9</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| GET | `/api/v3/maintenance/analysis/export` | `apps/api/server.mjs:1426` | `apps/web/assets/app.mjs:3790` |
| GET | `/api/v3/maintenance/reports` | `apps/api/server.mjs:1481` | `apps/web/assets/app.mjs:1233` |
| GET | `/api/v3/maintenance/reports/photo-preview` | `apps/api/server.mjs:1489` | `apps/web/assets/app.mjs:1198` |
| GET | `/api/v3/maintenance/reports/candidates` | `apps/api/server.mjs:1509` | `apps/web/assets/app.mjs:1055` |
| POST | `/api/v3/maintenance/reports` | `apps/api/server.mjs:1519` | `apps/web/assets/app.mjs:1233` |
| GET | `/api/v3/maintenance/reports` | `apps/api/server.mjs:1525` | `apps/web/assets/app.mjs:1233` |
| ↳ | `/api/v3/maintenance/reports/:id/export` | `apps/api/server.mjs:1540` | `apps/web/assets/app.mjs:1323` |
| ↳ | `/api/v3/maintenance/reports/:id` | `apps/api/server.mjs:1557` | `apps/web/assets/app.mjs:1323` |
| GET | `/api/v3/erp/operations/support-reports` | `apps/api/server.mjs:2066` | `apps/web/assets/erp-panels.mjs:356` |

</details>

<details>
<summary>الإشراف والموقع · 17</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| GET | `/api/v3/admin/gps/duty-sessions` | `apps/api/server.mjs:1570` | `apps/web/assets/app.mjs:1459` |
| ↳ | `/api/v3/admin/gps/duty-sessions` | `apps/api/server.mjs:1573` | `apps/web/assets/app.mjs:1459` |
| GET | `/api/v3/admin/gps/routes/propose` | `apps/api/server.mjs:1595` | `apps/web/assets/app.mjs:1543` |
| ↳ | `/api/v3/admin/gps/routes/propose` | `apps/api/server.mjs:1598` | `apps/web/assets/app.mjs:1543` |
| ↳ | `/api/v3/supervisor/` | `apps/api/server.mjs:1873` | `—` |
| ↳ | `/api/v3/supervisor/reps/:id/route` | `apps/api/server.mjs:1894` | `apps/web/assets/v2-screens.mjs:288` |
| ↳ | `/api/v3/supervisor/corrections/:id/(approve reject)` | `apps/api/server.mjs:1895` | `apps/web/assets/v2-screens.mjs:372` |
| ↳ | `/api/v3/supervisor/visits/:id/review` | `apps/api/server.mjs:1896` | `apps/web/assets/v2-screens.mjs:398` |
| ↳ | `/api/v3/supervisor/card-photos/:id/review` | `apps/api/server.mjs:1897` | `—` |
| GET | `/api/v3/supervisor/radar` | `apps/api/server.mjs:1899` | `apps/web/assets/v2-screens.mjs:428` |
| GET | `/api/v3/supervisor/location-confirmations` | `apps/api/server.mjs:1907` | `apps/web/assets/v2-screens.mjs:429` |
| GET | `/api/v3/supervisor/qa/queue` | `apps/api/server.mjs:1913` | `apps/web/assets/v2-screens.mjs:430` |
| POST | `/api/v3/supervisor/visits/approve-all` | `apps/api/server.mjs:1921` | `apps/web/assets/v2-screens.mjs:416` |
| GET | `/api/v3/supervisor/reports/approved-visits.xlsx` | `apps/api/server.mjs:1924` | `apps/web/assets/v2-screens.mjs:489` |
| GET | `/api/v3/supervisor/map/status` | `apps/api/server.mjs:1933` | `—` |
| GET | `/api/v3/supervisor/events` | `apps/api/server.mjs:1935` | `—` |
| GET | `/api/v3/v2-screens/supervisor` | `apps/api/server.mjs:1966` | `—` |

</details>

<details>
<summary>المخزون والمشتريات · 10</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| GET | `/api/v3/inventory/overview` | `apps/api/server.mjs:1615` | `apps/web/assets/app.mjs:2477` |
| ↳ | `/api/v3/inventory/overview` | `apps/api/server.mjs:1618` | `apps/web/assets/app.mjs:2477` |
| GET | `/api/v3/inventory/offcuts` | `apps/api/server.mjs:1633` | `apps/web/assets/app.mjs:2963` |
| ↳ | `/api/v3/inventory/offcuts` | `apps/api/server.mjs:1636` | `apps/web/assets/app.mjs:2963` |
| GET | `/api/v3/v2-screens/purchases` | `apps/api/server.mjs:1970` | `apps/web/assets/v2-screens.mjs:550` |
| ↳ | `/api/v3/erp/inventory/offcuts/:id/barcode` | `apps/api/server.mjs:2029` | `apps/web/assets/erp-panels.mjs:275` |
| ↳ | `/api/v3/erp/inventory/stock-counts/:id/approve` | `apps/api/server.mjs:2030` | `apps/web/assets/erp-panels.mjs:253` |
| GET | `/api/v3/erp/inventory/stock-counts` | `apps/api/server.mjs:2034` | `apps/web/assets/erp-panels.mjs:225` |
| POST | `/api/v3/erp/inventory/stock-counts` | `apps/api/server.mjs:2036` | `apps/web/assets/erp-panels.mjs:225` |
| GET | `/api/v3/erp/inventory/custody` | `apps/api/server.mjs:2040` | `apps/web/assets/erp-panels.mjs:241` |

</details>

<details>
<summary>الملفات والصور · 28</summary>

| الفعل | المسار أو النمط | المصدر | مرجع واجهة محتمل |
|---|---|---|---|
| ↳ | `/api/v3/files` | `apps/api/server.mjs:1717` | `—` |
| ↳ | `/api/v3/admin/files` | `apps/api/server.mjs:1717` | `—` |
| ↳ | `/api/v3/files/transfers/:id(?:/(chunks complete))?` | `apps/api/server.mjs:1723` | `apps/web/assets/app.mjs:288` |
| ↳ | `/api/v3/files/downloads/:id(?:/chunks)?` | `apps/api/server.mjs:1724` | `apps/web/assets/app.mjs:253` |
| ↳ | `/api/v3/files/:id/links` | `apps/api/server.mjs:1725` | `apps/web/assets/app.mjs:299` |
| ↳ | `/api/v3/files/links/:id/detach` | `apps/api/server.mjs:1726` | `—` |
| ↳ | `/api/v3/admin/files/links/:id/restore` | `apps/api/server.mjs:1727` | `—` |
| ↳ | `/api/v3/admin/files/:id/scan` | `apps/api/server.mjs:1728` | `apps/web/assets/app.mjs:5706` |
| ↳ | `/api/v3/admin/files/quarantine/:id/restore` | `apps/api/server.mjs:1729` | `apps/web/assets/app.mjs:5620` |
| ↳ | `/api/v3/files/downloads/` | `apps/api/server.mjs:1731` | `apps/web/assets/app.mjs:253` |
| ↳ | `/api/v3/files/links` | `apps/api/server.mjs:1732` | `apps/web/assets/app.mjs:325` |
| ↳ | `/api/v3/admin/files/links/deleted` | `apps/api/server.mjs:1732` | `apps/web/assets/app.mjs:5558` |
| ↳ | `/api/v3/admin/files/integrity` | `apps/api/server.mjs:1732` | `apps/web/assets/app.mjs:5544` |
| ↳ | `/api/v3/admin/files/unlinked` | `apps/api/server.mjs:1732` | `apps/web/assets/app.mjs:5574` |
| ↳ | `/api/v3/admin/files/pending-scan` | `apps/api/server.mjs:1732` | `apps/web/assets/app.mjs:5685` |
| ↳ | `/api/v3/admin/files/blobs/orphans` | `apps/api/server.mjs:1732` | `apps/web/assets/app.mjs:5641` |
| ↳ | `/api/v3/admin/files/quarantine` | `apps/api/server.mjs:1732` | `apps/web/assets/app.mjs:5601` |
| POST | `/api/v3/files/transfers` | `apps/api/server.mjs:1737` | `apps/web/assets/app.mjs:279` |
| POST | `/api/v3/files/downloads` | `apps/api/server.mjs:1740` | `apps/web/assets/app.mjs:242` |
| GET | `/api/v3/files/links` | `apps/api/server.mjs:1789` | `apps/web/assets/app.mjs:325` |
| GET | `/api/v3/admin/files/links/deleted` | `apps/api/server.mjs:1803` | `apps/web/assets/app.mjs:5558` |
| GET | `/api/v3/admin/files/integrity` | `apps/api/server.mjs:1813` | `apps/web/assets/app.mjs:5544` |
| GET | `/api/v3/admin/files/unlinked` | `apps/api/server.mjs:1819` | `apps/web/assets/app.mjs:5574` |
| GET | `/api/v3/admin/files/blobs/orphans` | `apps/api/server.mjs:1828` | `apps/web/assets/app.mjs:5641` |
| GET | `/api/v3/admin/files/quarantine` | `apps/api/server.mjs:1842` | `apps/web/assets/app.mjs:5601` |
| GET | `/api/v3/admin/files/pending-scan` | `apps/api/server.mjs:1850` | `apps/web/assets/app.mjs:5685` |
| ↳ | `/api/v3/v2-screens/maintenance/orders/:id/photos/reorder` | `apps/api/server.mjs:1963` | `apps/web/assets/v2-screens.mjs:967` |
| GET | `/api/v3/v2-screens/photo-review` | `apps/api/server.mjs:1976` | `apps/web/assets/v2-screens.mjs:664` |

</details>

### مخطط قاعدة الاختبار

علامة ! تعني أن العمود مطلوب في المخطط، وPK للمفتاح الأساسي وU لفهرس فريد. القوائم مستخرجة بعد تهيئة قاعدة جديدة. راجع تعريفات SQL الأصلية للقيود الشرطية والقيم الافتراضية والمشغلات ودقة الأنواع.

<details>
<summary>المالية · 9</summary>

#### `account_mappings` · 6

`id uuid !`، `mapping_key text !`، `account_id uuid !`، `approved bool !`، `updated_by uuid`، `updated_at timestamptz !`

`FOREIGN KEY (account_id) REFERENCES accounts(id)`، `FOREIGN KEY (updated_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (mapping_key)`

#### `accounting_period_events` · 7

`id uuid !`، `period_id uuid !`، `action text !`، `actor_id uuid`، `reason text`، `occurred_at timestamptz !`، `operation_id uuid !`

`FOREIGN KEY (actor_id) REFERENCES users(id)`، `FOREIGN KEY (period_id) REFERENCES accounting_periods(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `accounting_periods` · 7

`id uuid !`، `month text !`، `status text !`، `closed_at timestamptz`، `closed_by uuid`، `notes text`، `created_at timestamptz !`

`FOREIGN KEY (closed_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (month)`

#### `accounts` · 8

`id uuid !`، `code text !`، `name text !`، `account_type text !`، `parent_id uuid`، `active bool !`، `system_key text`، `created_at timestamptz !`

`FOREIGN KEY (parent_id) REFERENCES accounts(id)`، `PRIMARY KEY (id)`، `UNIQUE (code)`، `UNIQUE (system_key)`

#### `custody_accounts` · 8

`id uuid !`، `employee_id uuid !`، `kind text !`، `status text !`، `opened_at timestamptz !`، `closed_at timestamptz`، `operation_id uuid !`، `warehouse_id uuid`

`FOREIGN KEY (employee_id) REFERENCES employees(id)`، `FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)`، `PRIMARY KEY (id)`، `UNIQUE (employee_id, kind, opened_at)`، `UNIQUE (operation_id)`، `UNIQUE (warehouse_id)`

#### `expense_categories` · 8

`id uuid !`، `code text !`، `name text !`، `normalized_name text !`، `account_id uuid`، `active bool !`، `created_at timestamptz !`، `updated_at timestamptz !`

`FOREIGN KEY (account_id) REFERENCES accounts(id)`، `PRIMARY KEY (id)`، `UNIQUE (code)`، `UNIQUE (normalized_name)`

#### `expenses` · 9

`id uuid !`، `treasury_entry_id uuid !`، `category_id uuid`، `description text !`، `amount_piasters int8 !`، `spent_at timestamptz !`، `spent_by uuid`، `evidence_file_id uuid`، `operation_id uuid !`

`FOREIGN KEY (category_id) REFERENCES expense_categories(id)`، `FOREIGN KEY (evidence_file_id) REFERENCES files(id)`، `FOREIGN KEY (spent_by) REFERENCES users(id)`، `FOREIGN KEY (treasury_entry_id) REFERENCES treasury_entries(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `treasury_entries` · 11

`id uuid !`، `direction text !`، `kind text !`، `amount_piasters int8 !`، `source_type text !`، `source_id uuid !`، `operation_id uuid !`، `occurred_at timestamptz !`، `posted_by uuid`، `status text !`، `reversal_of uuid`

`FOREIGN KEY (posted_by) REFERENCES users(id)`، `FOREIGN KEY (reversal_of) REFERENCES treasury_entries(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `workshop_service_expenses` · 10

`id uuid !`، `workshop_order_id uuid`، `vendor_name text !`، `service_type text !`، `amount_piasters int8 !`، `notes text`، `status text !`، `operation_id uuid !`، `occurred_at timestamptz !`، `created_by uuid`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (workshop_order_id) REFERENCES workshop_orders(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

</details>

<details>
<summary>النظام ومراجعة التصنيف · 39</summary>

#### `action_types` · 4

`id uuid !`، `code text !`، `label text !`، `status text !`

`PRIMARY KEY (id)`، `UNIQUE (code)`

#### `app_access` · 5

`user_id uuid !`، `app_code text !`، `enabled bool !`، `changed_by uuid`، `changed_at timestamptz !`

`FOREIGN KEY (changed_by) REFERENCES users(id)`، `FOREIGN KEY (user_id) REFERENCES users(id)`، `PRIMARY KEY (user_id, app_code)`

#### `approval_requests` · 8

`id uuid !`، `operation_id uuid !`، `required_permission text !`، `expected_version int4`، `state text !`، `reviewer_id uuid`، `reason text`، `decided_at timestamptz`

`FOREIGN KEY (operation_id) REFERENCES sync_operations(operation_id)`، `FOREIGN KEY (reviewer_id) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `audit_log` · 11

`id uuid !`، `actor_id uuid`، `device_id uuid`، `operation_id uuid`، `action text !`، `entity_type text !`، `entity_id uuid`، `occurred_at timestamptz !`، `before_data jsonb`، `after_data jsonb`، `request_id uuid`

`FOREIGN KEY (actor_id) REFERENCES users(id)`، `FOREIGN KEY (device_id) REFERENCES devices(id)`، `PRIMARY KEY (id)`

#### `business_targets` · 8

`id uuid !`، `effective_month text !`، `sales_target_piasters int8 !`، `fixed_expense_budget_piasters int8 !`، `notes text`، `created_by uuid`، `created_at timestamptz !`، `version int4 !`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (effective_month)`

#### `cost_centers` · 5

`id uuid !`، `code text !`، `name text !`، `department_id uuid`، `active bool !`

`FOREIGN KEY (department_id) REFERENCES departments(id)`، `PRIMARY KEY (id)`، `UNIQUE (code)`

#### `cost_snapshots` · 7

`id uuid !`، `quote_version_id uuid !`، `formula_version text !`، `input_snapshot jsonb !`، `total_cost_piasters int8 !`، `calculated_at timestamptz !`، `calculated_by uuid`

`FOREIGN KEY (calculated_by) REFERENCES users(id)`، `FOREIGN KEY (quote_version_id) REFERENCES quote_versions(id)`، `PRIMARY KEY (id)`، `UNIQUE (quote_version_id, formula_version, calculated_at)`

#### `deliveries` · 9

`id uuid !`، `workshop_order_id uuid !`، `delivered_by uuid`، `accepted_by uuid`، `delivered_at timestamptz !`، `accepted_at timestamptz`، `delivered_quantity numeric !`، `evidence_file_id uuid`، `operation_id uuid !`

`FOREIGN KEY (accepted_by) REFERENCES users(id)`، `FOREIGN KEY (delivered_by) REFERENCES users(id)`، `FOREIGN KEY (evidence_file_id) REFERENCES files(id)`، `FOREIGN KEY (workshop_order_id) REFERENCES workshop_orders(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `departments` · 8

`id uuid !`، `code text !`، `name text !`، `status text !`، `created_at timestamptz !`، `updated_at timestamptz !`، `version int4 !`، `deleted_at timestamptz`

`PRIMARY KEY (id)`، `UNIQUE (code)`

#### `diagnostics` · 11

`id uuid !`، `user_id uuid`، `device_id uuid`، `app_code text !`، `report_uuid uuid !`، `category text !`، `severity text !`، `redacted_payload jsonb !`، `status text !`، `created_at timestamptz !`، `archived_at timestamptz`

`FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (user_id) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (report_uuid)`

#### `follow_ups` · 11

`id uuid !`، `machine_id uuid !`، `source_visit_id uuid`، `source_month text !`، `due_month text !`، `follow_up_text text !`، `status text !`، `decision_by uuid`، `decision_at timestamptz`، `created_at timestamptz !`، `version int4 !`

`FOREIGN KEY (decision_by) REFERENCES users(id)`، `FOREIGN KEY (machine_id) REFERENCES machines(id)`، `FOREIGN KEY (source_visit_id) REFERENCES visits(id)`، `PRIMARY KEY (id)`

#### `health_samples` · 8

`id uuid !`، `component text !`، `status text !`، `observed_at timestamptz !`، `duration_ms int8`، `value_piasters int8`، `counters jsonb !`، `detail_code text`

`PRIMARY KEY (id)`

#### `inspection_details` · 5

`id uuid !`، `visit_id uuid !`، `detail_key text !`، `value jsonb !`، `source_version int4 !`

`FOREIGN KEY (visit_id) REFERENCES visits(id)`، `PRIMARY KEY (id)`، `UNIQUE (visit_id, detail_key)`

#### `installments` · 7

`id uuid !`، `invoice_id uuid !`، `installment_number int4 !`، `due_date date !`، `amount_piasters int8 !`، `status text !`، `version int4 !`

`FOREIGN KEY (invoice_id) REFERENCES invoices(id)`، `PRIMARY KEY (id)`، `UNIQUE (invoice_id, installment_number)`

#### `issued_numbers` · 9

`id uuid !`، `range_id uuid !`، `document_kind text !`، `year int4 !`، `number int8 !`، `entity_id uuid`، `state text !`، `consumed_at timestamptz !`، `operation_id uuid !`

`FOREIGN KEY (range_id) REFERENCES number_ranges(id)`، `PRIMARY KEY (id)`، `UNIQUE (document_kind, year, number)`، `UNIQUE (operation_id)`

#### `item_components` · 8

`id uuid !`، `quote_item_id uuid !`، `material_id uuid !`، `dimensions jsonb !`، `quantity numeric !`، `unit text !`، `waste_factor numeric !`، `display_position int4 !`

`FOREIGN KEY (material_id) REFERENCES materials(id)`، `FOREIGN KEY (quote_item_id) REFERENCES quote_items(id)`، `PRIMARY KEY (id)`

#### `journal_entries` · 11

`id uuid !`، `period_id uuid !`، `source_type text !`، `source_id uuid !`، `event_id uuid !`، `status text !`، `occurred_at timestamptz !`، `posted_at timestamptz`، `posted_by uuid`، `reversal_of uuid`، `description text`

`FOREIGN KEY (period_id) REFERENCES accounting_periods(id)`، `FOREIGN KEY (posted_by) REFERENCES users(id)`، `FOREIGN KEY (reversal_of) REFERENCES journal_entries(id)`، `PRIMARY KEY (id)`، `UNIQUE (event_id)`

#### `journal_lines` · 7

`id uuid !`، `journal_entry_id uuid !`، `account_id uuid !`، `cost_center_id uuid`، `debit_piasters int8 !`، `credit_piasters int8 !`، `description text`

`FOREIGN KEY (account_id) REFERENCES accounts(id)`، `FOREIGN KEY (cost_center_id) REFERENCES cost_centers(id)`، `FOREIGN KEY (journal_entry_id) REFERENCES journal_entries(id)`، `PRIMARY KEY (id)`

#### `number_ranges` · 9

`id uuid !`، `document_kind text !`، `year int4 !`، `device_id uuid !`، `first_number int8 !`، `last_number int8 !`، `allocated_by uuid !`، `allocated_at timestamptz !`، `revoked_at timestamptz`

`FOREIGN KEY (allocated_by) REFERENCES users(id)`، `FOREIGN KEY (device_id) REFERENCES devices(id)`، `PRIMARY KEY (id)`، `UNIQUE (document_kind, year, device_id, first_number)`

#### `offline_leases` · 9

`id uuid !`، `user_id uuid !`، `device_id uuid !`، `issued_by uuid !`، `issued_at timestamptz !`، `expires_at timestamptz !`، `allowed_scope jsonb !`، `revoked_at timestamptz`، `operation_id uuid !`

`FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (issued_by) REFERENCES users(id)`، `FOREIGN KEY (user_id) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `order_assignments` · 8

`id uuid !`، `order_id uuid !`، `employee_id uuid !`، `assigned_by uuid`، `assigned_at timestamptz !`، `unassigned_at timestamptz`، `status text !`، `reason text`

`FOREIGN KEY (assigned_by) REFERENCES users(id)`، `FOREIGN KEY (employee_id) REFERENCES employees(id)`، `FOREIGN KEY (order_id) REFERENCES maintenance_orders(id)`، `PRIMARY KEY (id)`

#### `order_extra_costs` · 12

`id uuid !`، `workshop_order_id uuid !`، `category text !`، `amount_piasters int8 !`، `evidence_file_id uuid`، `entered_by uuid`، `approved_by uuid`، `rejected_by uuid`، `rejected_at timestamptz`، `rejection_reason text`، `occurred_at timestamptz !`، `operation_id uuid !`

`FOREIGN KEY (approved_by) REFERENCES users(id)`، `FOREIGN KEY (entered_by) REFERENCES users(id)`، `FOREIGN KEY (evidence_file_id) REFERENCES files(id)`، `FOREIGN KEY (rejected_by) REFERENCES users(id)`، `FOREIGN KEY (workshop_order_id) REFERENCES workshop_orders(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `outbox` · 6

`operation_id uuid !`، `device_id uuid !`، `dependency_operation_id uuid`، `retry_count int4 !`، `next_attempt_at timestamptz`، `state text !`

`FOREIGN KEY (dependency_operation_id) REFERENCES sync_operations(operation_id)`، `FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (operation_id) REFERENCES sync_operations(operation_id)`، `PRIMARY KEY (operation_id)`

#### `reason_categories` · 4

`id uuid !`، `code text !`، `label text !`، `status text !`

`PRIMARY KEY (id)`، `UNIQUE (code)`

#### `reason_versions` · 5

`id uuid !`، `reason_id uuid !`، `version int4 !`، `label text !`، `effective_at timestamptz !`

`FOREIGN KEY (reason_id) REFERENCES reasons(id)`، `PRIMARY KEY (id)`، `UNIQUE (reason_id, version)`

#### `reasons` · 7

`id uuid !`، `category_id uuid !`، `code text !`، `status text !`، `action_meaning text`، `is_countable bool !`، `default_unit text`

`FOREIGN KEY (category_id) REFERENCES reason_categories(id)`، `PRIMARY KEY (id)`، `UNIQUE (code)`

#### `reconciliation_issues` · 10

`id uuid !`، `batch_id uuid !`، `source_table text !`، `source_id text`، `issue_code text !`، `redacted_evidence jsonb !`، `proposed_resolution text`، `status text !`، `resolved_by uuid`، `resolved_at timestamptz`

`FOREIGN KEY (batch_id) REFERENCES migration_batches(id)`، `FOREIGN KEY (resolved_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (batch_id, source_table, source_id, issue_code)`

#### `release_targets` · 7

`id uuid !`، `release_id uuid !`، `platform text !`، `minimum_version_code int8`، `maximum_version_code int8`، `schema_version int4 !`، `optional_update bool !`

`FOREIGN KEY (release_id) REFERENCES releases(id)`، `PRIMARY KEY (id)`، `UNIQUE (release_id, platform)`

#### `releases` · 11

`id uuid !`، `app_code text !`، `version_code int8 !`، `version_name text !`، `source_revision text !`، `source_tree_dirty bool !`، `artifact_sha256 text !`، `signer_certificate_sha256 text`، `status text !`، `created_at timestamptz !`، `created_by uuid`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (app_code, version_code)`

#### `reminders` · 8

`id uuid !`، `invoice_id uuid !`، `installment_id uuid`، `due_rule text !`، `due_at timestamptz !`، `generated_at timestamptz`، `status text !`، `operation_id uuid !`

`FOREIGN KEY (installment_id) REFERENCES installments(id)`، `FOREIGN KEY (invoice_id) REFERENCES invoices(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `reservations` · 10

`id uuid !`، `material_id uuid`، `offcut_id uuid`، `warehouse_id uuid`، `order_id uuid`، `quantity numeric !`، `status text !`، `created_at timestamptz !`، `released_at timestamptz`، `operation_id uuid !`

`FOREIGN KEY (material_id) REFERENCES materials(id)`، `FOREIGN KEY (offcut_id) REFERENCES offcuts(id)`، `FOREIGN KEY (order_id) REFERENCES workshop_orders(id)`، `FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `route_plans` · 7

`id uuid !`، `duty_session_id uuid !`، `service_date date !`، `version int4 !`، `state text !`، `created_by uuid`، `created_at timestamptz !`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (duty_session_id) REFERENCES duty_sessions(id)`، `PRIMARY KEY (id)`، `UNIQUE (duty_session_id, version)`

#### `route_stops` · 7

`id uuid !`، `route_plan_id uuid !`، `site_id uuid !`، `display_position int4 !`، `planned_from timestamptz`، `planned_to timestamptz`، `state text !`

`FOREIGN KEY (route_plan_id) REFERENCES route_plans(id)`، `FOREIGN KEY (site_id) REFERENCES sites(id)`، `PRIMARY KEY (id)`، `UNIQUE (route_plan_id, display_position)`

#### `schedule_runs` · 8

`id uuid !`، `schedule_id uuid !`، `state text !`، `started_at timestamptz !`، `completed_at timestamptz`، `event_id uuid`، `detail_code text`، `operation_id uuid !`

`FOREIGN KEY (event_id) REFERENCES operations_events(event_id)`، `FOREIGN KEY (schedule_id) REFERENCES schedules(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `schedules` · 9

`id uuid !`، `schedule_key text !`، `timezone text !`، `event_type text !`، `enabled bool !`، `schedule_spec text !`، `next_run_at timestamptz`، `updated_by uuid`، `updated_at timestamptz !`

`FOREIGN KEY (updated_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (schedule_key)`

#### `settings` · 7

`id uuid !`، `scope text !`، `setting_key text !`، `value jsonb !`، `updated_by uuid`، `updated_at timestamptz !`، `version int4 !`

`FOREIGN KEY (updated_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (scope, setting_key)`

#### `source_id_map` · 7

`id uuid !`، `source_system text !`، `source_table text !`، `old_id text !`، `new_id uuid !`، `batch_id uuid !`، `mapped_at timestamptz !`

`FOREIGN KEY (batch_id) REFERENCES migration_batches(id)`، `PRIMARY KEY (id)`، `UNIQUE (source_system, source_table, old_id)`

#### `stage_logs` · 8

`id uuid !`، `workshop_order_id uuid !`، `employee_id uuid`، `stage_name text !`، `action text !`، `occurred_at timestamptz !`، `notes text`، `operation_id uuid !`

`FOREIGN KEY (employee_id) REFERENCES employees(id)`، `FOREIGN KEY (workshop_order_id) REFERENCES workshop_orders(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `tracking_alerts` · 9

`id uuid !`، `duty_session_id uuid !`، `alert_kind text !`، `severity text !`، `source_event_id uuid`، `detected_at timestamptz !`، `state text !`، `reviewed_by uuid`، `review_reason text`

`FOREIGN KEY (duty_session_id) REFERENCES duty_sessions(id)`، `FOREIGN KEY (reviewed_by) REFERENCES users(id)`، `PRIMARY KEY (id)`

</details>

<details>
<summary>الموظفون والرواتب · 9</summary>

#### `advance_events` · 9

`id uuid !`، `advance_id uuid !`، `event_type text !`، `amount_piasters int8 !`، `occurred_at timestamptz !`، `operation_id uuid !`، `payroll_line_id uuid`، `created_by uuid`، `notes text`

`FOREIGN KEY (advance_id) REFERENCES advances(id)`، `FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (payroll_line_id) REFERENCES payroll_lines(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `advance_installments` · 7

`id uuid !`، `advance_id uuid !`، `due_month text !`، `amount_piasters int8 !`، `status text !`، `created_at timestamptz !`، `version int4 !`

`FOREIGN KEY (advance_id) REFERENCES advances(id)`، `PRIMARY KEY (id)`

#### `advances` · 7

`id uuid !`، `employee_id uuid !`، `issued_piasters int8 !`، `issued_at timestamptz !`، `reason text`، `operation_id uuid !`، `created_by uuid`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (employee_id) REFERENCES employees(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `employees` · 10

`id uuid !`، `department_id uuid`، `employee_code text !`، `full_name text !`، `start_date date`، `status text !`، `created_at timestamptz !`، `updated_at timestamptz !`، `version int4 !`، `deleted_at timestamptz`

`FOREIGN KEY (department_id) REFERENCES departments(id)`، `PRIMARY KEY (id)`، `UNIQUE (employee_code)`

#### `payroll_adjustments` · 11

`id uuid !`، `employee_id uuid !`، `adjustment_date date !`، `kind text !`، `amount_piasters int8 !`، `days numeric`، `hours numeric`، `reason text !`، `operation_id uuid !`، `created_by uuid`، `created_at timestamptz !`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (employee_id) REFERENCES employees(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `payroll_line_advances` · 4

`payroll_line_id uuid !`، `advance_id uuid !`، `applied_piasters int8 !`، `operation_id uuid !`

`FOREIGN KEY (advance_id) REFERENCES advances(id)`، `FOREIGN KEY (payroll_line_id) REFERENCES payroll_lines(id)`، `PRIMARY KEY (payroll_line_id, advance_id)`، `UNIQUE (operation_id)`

#### `payroll_lines` · 9

`id uuid !`، `payroll_run_id uuid !`، `employee_id uuid !`، `basic_piasters int8 !`، `additions_piasters int8 !`، `deductions_piasters int8 !`، `advance_piasters int8 !`، `net_piasters int8 !`، `snapshot jsonb !`

`FOREIGN KEY (employee_id) REFERENCES employees(id)`، `FOREIGN KEY (payroll_run_id) REFERENCES payroll_runs(id)`، `PRIMARY KEY (id)`، `UNIQUE (payroll_run_id, employee_id)`

#### `payroll_runs` · 11

`id uuid !`، `operation_id uuid !`، `approved_operation_id uuid`، `month text !`، `status text !`، `prepared_by uuid`، `prepared_at timestamptz`، `approved_by uuid`، `approved_at timestamptz`، `created_at timestamptz !`، `version int4 !`

`FOREIGN KEY (approved_by) REFERENCES users(id)`، `FOREIGN KEY (prepared_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (approved_operation_id)`، `UNIQUE (month)`، `UNIQUE (operation_id)`

#### `salary_history` · 6

`id uuid !`، `employee_id uuid !`، `effective_month text !`، `basic_piasters int8 !`، `approved_by uuid`، `created_at timestamptz !`

`FOREIGN KEY (approved_by) REFERENCES users(id)`، `FOREIGN KEY (employee_id) REFERENCES employees(id)`، `PRIMARY KEY (id)`، `UNIQUE (employee_id, effective_month)`

</details>

<details>
<summary>الدليل · 9</summary>

#### `areas` · 9

`id uuid !`، `client_id uuid !`، `name text !`، `normalized_name text !`، `status text !`، `created_at timestamptz !`، `updated_at timestamptz !`، `version int4 !`، `deleted_at timestamptz`

`FOREIGN KEY (client_id) REFERENCES clients(id)`، `PRIMARY KEY (id)`

#### `client_code_aliases` · 5

`id uuid !`، `client_id uuid !`، `source_system text !`، `old_code text !`، `created_at timestamptz !`

`FOREIGN KEY (client_id) REFERENCES clients(id)`، `PRIMARY KEY (id)`، `UNIQUE (source_system, old_code)`

#### `clients` · 18

`id uuid !`، `client_code text !`، `name text !`، `name_ar text`، `name_en text`، `contact_name text`، `phone text`، `email text`، `address text`، `notes text`، `primary_color text`، `secondary_color text`، `legacy_storage_code text`، `status text !`، `created_at timestamptz !`، `updated_at timestamptz !`، `version int4 !`، `deleted_at timestamptz`

`PRIMARY KEY (id)`، `UNIQUE (client_code)`

#### `machine_change_requests` · 10

`id uuid !`، `machine_id uuid !`، `requester_id uuid !`، `requested_fields jsonb !`، `evidence jsonb !`، `status text !`، `reviewer_id uuid`، `reviewed_at timestamptz`، `decision_reason text`، `created_at timestamptz !`

`FOREIGN KEY (machine_id) REFERENCES machines(id)`، `FOREIGN KEY (requester_id) REFERENCES users(id)`، `FOREIGN KEY (reviewer_id) REFERENCES users(id)`، `PRIMARY KEY (id)`

#### `machine_history` · 9

`id uuid !`، `machine_id uuid !`، `field_name text !`، `old_value jsonb`، `new_value jsonb`، `effective_at timestamptz !`، `actor_id uuid`، `operation_id uuid`، `reason text !`

`FOREIGN KEY (actor_id) REFERENCES users(id)`، `FOREIGN KEY (machine_id) REFERENCES machines(id)`، `PRIMARY KEY (id)`

#### `machines` · 19

`id uuid !`، `client_id uuid !`، `site_id uuid`، `code text !`، `name_ar text`، `name_en text`، `legacy_area text`، `legacy_area_name text`، `location_locked bool !`، `geofence_radius_meters int4 !`، `maintenance_note text !`، `status text !`، `latitude numeric`، `longitude numeric`، `effective_month text`، `created_at timestamptz !`، `updated_at timestamptz !`، `version int4 !`، `deleted_at timestamptz`

`FOREIGN KEY (client_id) REFERENCES clients(id)`، `FOREIGN KEY (site_id) REFERENCES sites(id)`، `PRIMARY KEY (id)`

#### `order_areas` · 3

`order_id uuid !`، `area_id uuid !`، `display_position int4 !`

`FOREIGN KEY (area_id) REFERENCES areas(id)`، `FOREIGN KEY (order_id) REFERENCES maintenance_orders(id)`، `PRIMARY KEY (order_id, area_id)`

#### `sites` · 9

`id uuid !`، `area_id uuid !`، `name text !`، `latitude numeric`، `longitude numeric`، `address text`، `created_at timestamptz !`، `updated_at timestamptz !`، `version int4 !`

`FOREIGN KEY (area_id) REFERENCES areas(id)`، `PRIMARY KEY (id)`

#### `stop_machines` · 3

`route_stop_id uuid !`، `machine_id uuid !`، `display_position int4 !`

`FOREIGN KEY (machine_id) REFERENCES machines(id)`، `FOREIGN KEY (route_stop_id) REFERENCES route_stops(id)`، `PRIMARY KEY (route_stop_id, machine_id)`، `UNIQUE (route_stop_id, display_position)`

</details>

<details>
<summary>الحسابات والصلاحيات · 12</summary>

#### `auth_login_attempts` · 5

`login_key_hash text !`، `failure_count int2 !`، `window_started_at timestamptz !`، `locked_until timestamptz`، `updated_at timestamptz !`

`PRIMARY KEY (login_key_hash)`

#### `device_actions` · 9

`id uuid !`، `device_id uuid !`، `action text !`، `requested_by uuid !`، `requested_at timestamptz !`، `expires_at timestamptz !`، `state text !`، `acknowledged_at timestamptz`، `operation_id uuid !`

`FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (requested_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `device_approvals` · 7

`id uuid !`، `device_id uuid !`، `decision text !`، `actor_id uuid !`، `reason text`، `decided_at timestamptz !`، `operation_id uuid !`

`FOREIGN KEY (actor_id) REFERENCES users(id)`، `FOREIGN KEY (device_id) REFERENCES devices(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `device_tokens` · 7

`id uuid !`، `device_id uuid !`، `token_hash text !`، `purpose text !`، `created_at timestamptz !`، `expires_at timestamptz !`، `revoked_at timestamptz`

`FOREIGN KEY (device_id) REFERENCES devices(id)`، `PRIMARY KEY (id)`، `UNIQUE (token_hash)`

#### `devices` · 11

`id uuid !`، `owner_user_id uuid !`، `app_code text !`، `platform text !`، `installation_id text !`، `status text !`، `version int4 !`، `approved_by uuid`، `approved_at timestamptz`، `created_at timestamptz !`، `revoked_at timestamptz`

`FOREIGN KEY (approved_by) REFERENCES users(id)`، `FOREIGN KEY (owner_user_id) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (app_code, installation_id)`

#### `permissions` · 4

`id uuid !`، `code text !`، `scope text !`، `action text !`

`PRIMARY KEY (id)`، `UNIQUE (code)`

#### `role_permissions` · 2

`role_id uuid !`، `permission_id uuid !`

`FOREIGN KEY (permission_id) REFERENCES permissions(id)`، `FOREIGN KEY (role_id) REFERENCES roles(id)`، `PRIMARY KEY (role_id, permission_id)`

#### `roles` · 3

`id uuid !`، `code text !`، `name text !`

`PRIMARY KEY (id)`، `UNIQUE (code)`

#### `sessions` · 7

`id uuid !`، `user_id uuid !`، `device_id uuid !`، `token_hash text !`، `issued_at timestamptz !`، `expires_at timestamptz !`، `revoked_at timestamptz`

`FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (user_id) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (token_hash)`

#### `user_roles` · 6

`user_id uuid !`، `role_id uuid !`، `app_code text !`، `valid_from timestamptz !`، `revoked_at timestamptz`، `granted_by uuid`

`FOREIGN KEY (granted_by) REFERENCES users(id)`، `FOREIGN KEY (role_id) REFERENCES roles(id)`، `FOREIGN KEY (user_id) REFERENCES users(id)`، `PRIMARY KEY (user_id, role_id, app_code, valid_from)`

#### `users` · 11

`id uuid !`، `employee_id uuid`، `login text !`، `login_key text !`، `password_hash text !`، `status text !`، `last_login_at timestamptz`، `created_at timestamptz !`، `updated_at timestamptz !`، `version int4 !`، `deleted_at timestamptz`

`FOREIGN KEY (employee_id) REFERENCES employees(id)`، `PRIMARY KEY (id)`، `UNIQUE (employee_id)`، `UNIQUE (login_key)`

#### `work_sessions` · 7

`id uuid !`، `workshop_order_id uuid !`، `employee_id uuid !`، `started_at timestamptz !`، `ended_at timestamptz`، `status text !`، `operation_id uuid !`

`FOREIGN KEY (employee_id) REFERENCES employees(id)`، `FOREIGN KEY (workshop_order_id) REFERENCES workshop_orders(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

</details>

<details>
<summary>الاستعادة والترحيل · 4</summary>

#### `backup_runs` · 11

`id uuid !`، `target_kind text !`، `target_label text !`، `status text !`، `started_at timestamptz !`، `completed_at timestamptz`، `byte_size int8`، `artifact_sha256 text`، `error_code text`، `initiated_by uuid`، `operation_id uuid !`

`FOREIGN KEY (initiated_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `migration_batch_tables` · 11

`batch_id uuid !`، `source_table text !`، `target_table text`، `source_schema_fingerprint text !`، `source_content_sha256 text !`، `source_row_count int4 !`، `imported_count int4 !`، `reused_count int4 !`، `issue_count int4 !`، `exception_counts jsonb !`، `status text !`

`FOREIGN KEY (batch_id) REFERENCES migration_batches(id)`، `PRIMARY KEY (batch_id, source_table)`

#### `migration_batches` · 10

`id uuid !`، `source_system text !`، `source_schema_fingerprint text !`، `target_schema_version int4 !`، `batch_key text !`، `status text !`، `started_at timestamptz`، `completed_at timestamptz`، `created_by uuid`، `notes text`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (batch_key)`

#### `restore_tests` · 9

`id uuid !`، `backup_run_id uuid !`، `isolation_label text !`، `status text !`، `started_at timestamptz !`، `completed_at timestamptz`، `restored_schema_version int4`، `manifest_sha256 text`، `evidence jsonb !`

`FOREIGN KEY (backup_run_id) REFERENCES backup_runs(id)`، `PRIMARY KEY (id)`

</details>

<details>
<summary>الصيانة · 9</summary>

#### `card_reasons` · 9

`card_id uuid !`، `reason_version_id uuid !`، `action_type_id uuid`، `display_position int4 !`، `part_label text`، `detail_note text`، `quantity numeric`، `unit_snapshot text`، `quantity_justification text`

`FOREIGN KEY (action_type_id) REFERENCES action_types(id)`، `FOREIGN KEY (card_id) REFERENCES maintenance_cards(id)`، `FOREIGN KEY (reason_version_id) REFERENCES reason_versions(id)`، `PRIMARY KEY (card_id, reason_version_id, display_position)`

#### `maintenance_cards` · 10

`id uuid !`، `order_id uuid !`، `machine_id uuid !`، `status text !`، `permit_required bool !`، `public_note text`، `created_at timestamptz !`، `updated_at timestamptz !`، `version int4 !`، `deleted_at timestamptz`

`FOREIGN KEY (machine_id) REFERENCES machines(id)`، `FOREIGN KEY (order_id) REFERENCES maintenance_orders(id)`، `PRIMARY KEY (id)`، `UNIQUE (order_id, machine_id)`

#### `maintenance_cycles` · 7

`id uuid !`، `client_id uuid !`، `month text !`، `status text !`، `created_at timestamptz !`، `created_by uuid`، `version int4 !`

`FOREIGN KEY (client_id) REFERENCES clients(id)`، `FOREIGN KEY (created_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (client_id, month)`

#### `maintenance_orders` · 10

`id uuid !`، `cycle_id uuid !`، `status text !`، `opened_at timestamptz`، `closed_at timestamptz`، `reopen_reason text`، `created_at timestamptz !`، `created_by uuid`، `version int4 !`، `deleted_at timestamptz`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (cycle_id) REFERENCES maintenance_cycles(id)`، `PRIMARY KEY (id)`

#### `maintenance_revenues` · 7

`id uuid !`، `client_id uuid !`، `month text !`، `amount_piasters int8 !`، `source_reference text`، `operation_id uuid !`، `created_at timestamptz !`

`FOREIGN KEY (client_id) REFERENCES clients(id)`، `PRIMARY KEY (id)`، `UNIQUE (client_id, month)`، `UNIQUE (operation_id)`

#### `maintenance_unmatched_folders` · 16

`id uuid !`، `client_id uuid !`، `order_id uuid !`، `month text !`، `folder_name text !`، `normalized_name text !`، `phase text !`، `photo_count int4 !`، `status text !`، `linked_card_id uuid`، `linked_by uuid`، `linked_at timestamptz`، `storage_manifest jsonb !`، `created_at timestamptz !`، `updated_at timestamptz !`، `version int4 !`

`FOREIGN KEY (client_id) REFERENCES clients(id)`، `FOREIGN KEY (linked_by) REFERENCES users(id)`، `FOREIGN KEY (linked_card_id) REFERENCES maintenance_cards(id)`، `FOREIGN KEY (order_id) REFERENCES maintenance_orders(id)`، `PRIMARY KEY (id)`، `UNIQUE (order_id, folder_name)`

#### `visit_reasons` · 9

`visit_id uuid !`، `reason_version_id uuid !`، `action_type_id uuid`، `display_position int4 !`، `part_label text`، `detail_note text`، `quantity numeric`، `unit_snapshot text`، `quantity_justification text`

`FOREIGN KEY (action_type_id) REFERENCES action_types(id)`، `FOREIGN KEY (reason_version_id) REFERENCES reason_versions(id)`، `FOREIGN KEY (visit_id) REFERENCES visits(id)`، `PRIMARY KEY (visit_id, reason_version_id, display_position)`

#### `visit_reviews` · 7

`id uuid !`، `visit_id uuid !`، `reviewer_id uuid !`، `decision text !`، `reason text`، `reviewed_at timestamptz !`، `operation_id uuid !`

`FOREIGN KEY (reviewer_id) REFERENCES users(id)`، `FOREIGN KEY (visit_id) REFERENCES visits(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `visits` · 10

`id uuid !`، `card_id uuid !`، `rep_employee_id uuid !`، `started_at timestamptz !`، `ended_at timestamptz`، `outcome text !`، `public_reason text`، `private_note text`، `source_operation_id uuid !`، `created_at timestamptz !`

`FOREIGN KEY (card_id) REFERENCES maintenance_cards(id)`، `FOREIGN KEY (rep_employee_id) REFERENCES employees(id)`، `PRIMARY KEY (id)`، `UNIQUE (source_operation_id)`

</details>

<details>
<summary>المزامنة والأحداث · 12</summary>

#### `conflicts` · 9

`id uuid !`، `operation_id uuid !`، `current_version int4 !`، `current_value jsonb !`، `proposed_value jsonb !`، `state text !`، `decision_by uuid`، `decision_reason text`، `decided_at timestamptz`

`FOREIGN KEY (decision_by) REFERENCES users(id)`، `FOREIGN KEY (operation_id) REFERENCES sync_operations(operation_id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `event_delivery_history` · 7

`event_id uuid !`، `attempts int4 !`، `next_attempt_at timestamptz`، `delivered_at timestamptz`، `last_error_code text`، `updated_at timestamptz !`، `imported_as_history bool !`

`FOREIGN KEY (event_id) REFERENCES operations_events(event_id)`، `PRIMARY KEY (event_id)`

#### `event_outbox` · 4

`publication_key text !`، `event_id uuid !`، `state text !`، `created_at timestamptz !`

`FOREIGN KEY (event_id) REFERENCES operations_events(event_id)`، `PRIMARY KEY (publication_key)`

#### `follow_up_events` · 7

`id uuid !`، `follow_up_id uuid !`، `from_status text`، `to_status text !`، `actor_id uuid`، `occurred_at timestamptz !`، `reason text`

`FOREIGN KEY (actor_id) REFERENCES users(id)`، `FOREIGN KEY (follow_up_id) REFERENCES follow_ups(id)`، `PRIMARY KEY (id)`

#### `n8n_event_deliveries` · 11

`id uuid !`، `event_type text !`، `payload_json jsonb !`، `signature_sha256 text`، `target_host text`، `http_status int4`، `status text !`، `error_message text`، `created_at timestamptz !`، `delivered_at timestamptz`، `created_by uuid`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `PRIMARY KEY (id)`

#### `notifications` · 9

`id uuid !`، `recipient_user_id uuid`، `app_code text`، `event_type text !`، `payload jsonb !`، `created_at timestamptz !`، `read_at timestamptz`، `expires_at timestamptz`، `operation_id uuid`

`FOREIGN KEY (recipient_user_id) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `operations_events` · 6

`event_id uuid !`، `event_type text !`، `payload jsonb !`، `occurred_at timestamptz !`، `publication_key text`، `created_by uuid`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `PRIMARY KEY (event_id)`، `UNIQUE (publication_key)`

#### `route_events` · 9

`id uuid !`، `route_plan_id uuid !`، `stop_id uuid`، `event_kind text !`، `actor_id uuid`، `device_id uuid`، `occurred_at timestamptz !`، `payload jsonb !`، `operation_id uuid !`

`FOREIGN KEY (actor_id) REFERENCES users(id)`، `FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (route_plan_id) REFERENCES route_plans(id)`، `FOREIGN KEY (stop_id) REFERENCES route_stops(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `sync_checkpoints` · 6

`id uuid !`، `user_id uuid !`، `device_id uuid !`، `app_code text !`، `cursor int8 !`، `updated_at timestamptz !`

`FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (user_id) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (user_id, device_id, app_code)`

#### `sync_operation_dependencies` · 2

`operation_id uuid !`، `dependency_operation_id uuid !`

`FOREIGN KEY (dependency_operation_id) REFERENCES sync_operations(operation_id)`، `FOREIGN KEY (operation_id) REFERENCES sync_operations(operation_id)`، `PRIMARY KEY (operation_id, dependency_operation_id)`

#### `sync_operations` · 13

`operation_id uuid !`، `device_id uuid !`، `actor_id uuid !`، `entity_type text !`، `entity_id uuid !`، `base_version int4`، `schema_version int4 !`، `occurred_at timestamptz !`، `received_at timestamptz`، `payload_hash text !`، `payload jsonb !`، `state text !`، `result jsonb`

`FOREIGN KEY (actor_id) REFERENCES users(id)`، `FOREIGN KEY (device_id) REFERENCES devices(id)`، `PRIMARY KEY (operation_id)`

#### `sync_pull_events` · 10

`cursor int8 !`، `operation_id uuid !`، `actor_id uuid !`، `device_id uuid !`، `entity_type text !`، `entity_id uuid !`، `result_state text !`، `entity_version int4`، `occurred_at timestamptz !`، `recorded_at timestamptz !`

`FOREIGN KEY (actor_id) REFERENCES users(id)`، `FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (operation_id) REFERENCES sync_operations(operation_id)`، `PRIMARY KEY (cursor)`، `UNIQUE (operation_id)`

</details>

<details>
<summary>المخزون والمشتريات · 16</summary>

#### `custody_movements` · 13

`id uuid !`، `custody_account_id uuid !`، `material_id uuid`، `direction text !`، `quantity numeric`، `amount_piasters int8`، `maintenance_order_id uuid`، `workshop_order_id uuid`، `source_type text !`، `source_id uuid !`، `operation_id uuid !`، `occurred_at timestamptz !`، `created_by uuid`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (custody_account_id) REFERENCES custody_accounts(id)`، `FOREIGN KEY (maintenance_order_id) REFERENCES maintenance_orders(id)`، `FOREIGN KEY (material_id) REFERENCES materials(id)`، `FOREIGN KEY (workshop_order_id) REFERENCES workshop_orders(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `material_catalogs` · 5

`id uuid !`، `category_id uuid`، `code text !`، `name text !`، `active bool !`

`FOREIGN KEY (category_id) REFERENCES material_categories(id)`، `PRIMARY KEY (id)`، `UNIQUE (code)`

#### `material_categories` · 4

`id uuid !`، `code text !`، `name text !`، `active bool !`

`PRIMARY KEY (id)`، `UNIQUE (code)`

#### `material_prices` · 9

`id uuid !`، `material_id uuid !`، `price_kind text !`، `price_piasters int8 !`، `unit text !`، `effective_from timestamptz !`، `effective_to timestamptz`، `approved_by uuid`، `operation_id uuid !`

`FOREIGN KEY (approved_by) REFERENCES users(id)`، `FOREIGN KEY (material_id) REFERENCES materials(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `materials` · 13

`id uuid !`، `catalog_id uuid`، `code text !`، `name text !`، `unit text !`، `width numeric`، `length numeric`، `thickness numeric`، `orientation text`، `status text !`، `created_at timestamptz !`، `updated_at timestamptz !`، `version int4 !`

`FOREIGN KEY (catalog_id) REFERENCES material_catalogs(id)`، `PRIMARY KEY (id)`، `UNIQUE (code)`

#### `offcut_allocations` · 11

`id uuid !`، `offcut_id uuid !`، `cut_plan_id uuid`، `workshop_order_id uuid`، `planned_width numeric`، `planned_length numeric`، `allow_rotation bool !`، `quantity numeric !`، `status text !`، `operation_id uuid !`، `created_at timestamptz !`

`FOREIGN KEY (cut_plan_id) REFERENCES cut_plans(id)`، `FOREIGN KEY (offcut_id) REFERENCES offcuts(id)`، `FOREIGN KEY (workshop_order_id) REFERENCES workshop_orders(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `offcut_cut_confirmations` · 24

`id uuid !`، `allocation_id uuid !`، `source_offcut_id uuid !`، `workshop_order_id uuid !`، `operation_id uuid !`، `confirmed_by uuid !`، `planned_width numeric !`، `planned_length numeric !`، `actual_width numeric !`، `actual_length numeric !`، `actual_rotation bool !`، `remainder_disposition text !`، `remainder_side text`، `remainder_offcut_id uuid`، `consumed_area numeric !`، `remainder_area numeric !`، `consumed_value_piasters int8 !`، `remainder_value_piasters int8 !`، `reason text`، `cost_status text !`، `cost_reviewed_by uuid`، `cost_reviewed_at timestamptz`، `cost_operation_id uuid`، `confirmed_at timestamptz !`

`FOREIGN KEY (allocation_id) REFERENCES offcut_allocations(id)`، `FOREIGN KEY (confirmed_by) REFERENCES users(id)`، `FOREIGN KEY (cost_reviewed_by) REFERENCES users(id)`، `FOREIGN KEY (remainder_offcut_id) REFERENCES offcuts(id)`، `FOREIGN KEY (source_offcut_id) REFERENCES offcuts(id)`، `FOREIGN KEY (workshop_order_id) REFERENCES workshop_orders(id)`، `PRIMARY KEY (id)`، `UNIQUE (allocation_id)`، `UNIQUE (cost_operation_id)`، `UNIQUE (operation_id)`، `UNIQUE (remainder_offcut_id)`

#### `offcuts` · 18

`id uuid !`، `material_id uuid !`، `origin_type text !`، `origin_id uuid !`، `width numeric !`، `length numeric !`، `thickness_mm numeric`، `shape jsonb !`، `remaining_area numeric !`، `book_value_piasters int8 !`، `quality text !`، `warehouse_id uuid`، `status text !`، `created_at timestamptz !`، `version int4 !`، `operation_id uuid !`، `created_by uuid`، `source_purchase_id uuid`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (material_id) REFERENCES materials(id)`، `FOREIGN KEY (source_purchase_id) REFERENCES workshop_material_purchases(id)`، `FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `purchase_lines` · 7

`id uuid !`، `purchase_id uuid !`، `material_id uuid !`، `quantity numeric !`، `unit text !`، `unit_cost_piasters int8 !`، `display_position int4 !`

`FOREIGN KEY (material_id) REFERENCES materials(id)`، `FOREIGN KEY (purchase_id) REFERENCES purchases(id)`، `PRIMARY KEY (id)`، `UNIQUE (purchase_id, display_position)`، `UNIQUE (purchase_id, material_id)`

#### `purchases` · 14

`id uuid !`، `supplier_name text`، `purchased_at timestamptz !`، `total_piasters int8 !`، `payment_method text !`، `warehouse_id uuid !`، `paid_from text !`، `custody_account_id uuid`، `maintenance_order_id uuid`، `workshop_order_id uuid`، `status text !`، `operation_id uuid !`، `created_by uuid`، `created_at timestamptz !`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (custody_account_id) REFERENCES custody_accounts(id)`، `FOREIGN KEY (maintenance_order_id) REFERENCES maintenance_orders(id)`، `FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)`، `FOREIGN KEY (workshop_order_id) REFERENCES workshop_orders(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `stock_count_lines` · 7

`id uuid !`، `stock_count_id uuid !`، `material_id uuid`، `offcut_id uuid`، `expected_quantity numeric`، `observed_quantity numeric !`، `reason text`

`FOREIGN KEY (material_id) REFERENCES materials(id)`، `FOREIGN KEY (offcut_id) REFERENCES offcuts(id)`، `FOREIGN KEY (stock_count_id) REFERENCES stock_counts(id)`، `PRIMARY KEY (id)`

#### `stock_counts` · 7

`id uuid !`، `warehouse_id uuid !`، `counted_at timestamptz !`، `status text !`، `counted_by uuid`، `approved_by uuid`، `operation_id uuid !`

`FOREIGN KEY (approved_by) REFERENCES users(id)`، `FOREIGN KEY (counted_by) REFERENCES users(id)`، `FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `stock_movements` · 12

`id uuid !`، `material_id uuid !`، `warehouse_id uuid !`، `movement_kind text !`، `quantity_delta numeric !`، `amount_piasters int8`، `source_type text !`، `source_id uuid !`، `operation_id uuid !`، `occurred_at timestamptz !`، `created_by uuid`، `reversal_of uuid`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (material_id) REFERENCES materials(id)`، `FOREIGN KEY (reversal_of) REFERENCES stock_movements(id)`، `FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `warehouses` · 6

`id uuid !`، `code text !`، `name text !`، `kind text !`، `location text`، `active bool !`

`PRIMARY KEY (id)`، `UNIQUE (code)`

#### `workshop_material_cost_allocations` · 15

`id uuid !`، `purchase_id uuid !`، `material_id uuid !`، `allocation_kind text !`، `workshop_order_id uuid`، `offcut_id uuid`، `quantity numeric !`، `amount_piasters int8 !`، `cost_center_id uuid`، `reason text !`، `operation_id uuid !`، `allocated_by uuid`، `allocated_at timestamptz !`، `status text !`، `reversal_of uuid`

`FOREIGN KEY (allocated_by) REFERENCES users(id)`، `FOREIGN KEY (cost_center_id) REFERENCES cost_centers(id)`، `FOREIGN KEY (material_id) REFERENCES materials(id)`، `FOREIGN KEY (offcut_id) REFERENCES offcuts(id)`، `FOREIGN KEY (purchase_id) REFERENCES workshop_material_purchases(id)`، `FOREIGN KEY (reversal_of) REFERENCES workshop_material_cost_allocations(id)`، `FOREIGN KEY (workshop_order_id) REFERENCES workshop_orders(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `workshop_material_purchases` · 13

`id uuid !`، `material_id uuid !`، `quantity numeric !`، `unit text !`، `total_piasters int8 !`، `unit_cost_piasters int8 !`، `purchased_at timestamptz !`، `paid_from text !`، `custody_account_id uuid`، `status text !`، `operation_id uuid !`، `created_by uuid`، `created_at timestamptz !`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (custody_account_id) REFERENCES custody_accounts(id)`، `FOREIGN KEY (material_id) REFERENCES materials(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

</details>

<details>
<summary>الفواتير والتحصيل · 14</summary>

#### `custody_settlement_lines` · 7

`id uuid !`، `settlement_id uuid !`، `material_id uuid !`، `warehouse_id uuid !`، `quantity numeric !`، `amount_piasters int8 !`، `display_position int4 !`

`FOREIGN KEY (material_id) REFERENCES materials(id)`، `FOREIGN KEY (settlement_id) REFERENCES custody_settlements(id)`، `FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)`، `PRIMARY KEY (id)`، `UNIQUE (settlement_id, material_id)`

#### `custody_settlements` · 9

`id uuid !`، `custody_account_id uuid !`، `settled_at timestamptz !`، `status text !`، `cash_piasters int8 !`، `notes text`، `approved_by uuid`، `operation_id uuid !`، `posted_operation_id uuid`

`FOREIGN KEY (approved_by) REFERENCES users(id)`، `FOREIGN KEY (custody_account_id) REFERENCES custody_accounts(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`، `UNIQUE (posted_operation_id)`

#### `goods_receipts` · 7

`id uuid !`، `purchase_id uuid !`، `warehouse_id uuid !`، `received_at timestamptz !`، `received_by uuid`، `operation_id uuid !`، `status text !`

`FOREIGN KEY (purchase_id) REFERENCES purchases(id)`، `FOREIGN KEY (received_by) REFERENCES users(id)`، `FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `gps_receipts` · 7

`id uuid !`، `device_id uuid !`، `event_id uuid !`، `point_id uuid`، `received_at timestamptz !`، `state text !`، `reject_reason text`

`FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (point_id) REFERENCES gps_points(id)`، `PRIMARY KEY (id)`، `UNIQUE (device_id, event_id)`

#### `invoice_items` · 8

`id uuid !`، `invoice_id uuid !`، `description text !`، `quantity numeric !`، `unit_price_piasters int8 !`، `line_total_piasters int8 !`، `tax_rate numeric`، `display_position int4 !`

`FOREIGN KEY (invoice_id) REFERENCES invoices(id)`، `PRIMARY KEY (id)`، `UNIQUE (invoice_id, display_position)`

#### `invoice_versions` · 7

`id uuid !`، `invoice_id uuid !`، `version int4 !`، `snapshot jsonb !`، `changed_by uuid`، `changed_at timestamptz !`، `reason text !`

`FOREIGN KEY (changed_by) REFERENCES users(id)`، `FOREIGN KEY (invoice_id) REFERENCES invoices(id)`، `PRIMARY KEY (id)`، `UNIQUE (invoice_id, version)`

#### `invoices` · 18

`id uuid !`، `document_number text !`، `kind text !`، `client_id uuid`، `status text !`، `currency text !`، `subtotal_piasters int8 !`، `discount_piasters int8 !`، `discount_rate_bps int4`، `tax_piasters int8 !`، `total_piasters int8 !`، `due_date date`، `created_at timestamptz !`، `created_by uuid`، `issued_at timestamptz`، `issued_by uuid`، `version int4 !`، `deleted_at timestamptz`

`FOREIGN KEY (client_id) REFERENCES clients(id)`، `FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (issued_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (document_number)`

#### `offcut_sales` · 10

`id uuid !`، `offcut_id uuid !`، `sold_for_piasters int8 !`، `book_value_piasters int8 !`، `receipt_id uuid !`، `treasury_entry_id uuid !`، `operation_id uuid !`، `sold_at timestamptz !`، `sold_by uuid`، `reason text !`

`FOREIGN KEY (offcut_id) REFERENCES offcuts(id)`، `FOREIGN KEY (receipt_id) REFERENCES receipts(id)`، `FOREIGN KEY (sold_by) REFERENCES users(id)`، `FOREIGN KEY (treasury_entry_id) REFERENCES treasury_entries(id)`، `PRIMARY KEY (id)`، `UNIQUE (offcut_id)`، `UNIQUE (operation_id)`، `UNIQUE (receipt_id)`، `UNIQUE (treasury_entry_id)`

#### `payment_allocations` · 7

`id uuid !`، `payment_id uuid !`، `installment_id uuid`، `invoice_id uuid !`، `amount_piasters int8 !`، `operation_id uuid !`، `created_at timestamptz !`

`FOREIGN KEY (installment_id) REFERENCES installments(id)`، `FOREIGN KEY (invoice_id) REFERENCES invoices(id)`، `FOREIGN KEY (payment_id) REFERENCES payments(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `payments` · 10

`id uuid !`، `client_id uuid`، `method text !`، `amount_piasters int8 !`، `received_at timestamptz !`، `received_by uuid`، `receipt_id uuid`، `operation_id uuid !`، `status text !`، `reversal_of uuid`

`FOREIGN KEY (client_id) REFERENCES clients(id)`، `FOREIGN KEY (receipt_id) REFERENCES receipts(id)`، `FOREIGN KEY (received_by) REFERENCES users(id)`، `FOREIGN KEY (reversal_of) REFERENCES payments(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `payroll_payments` · 7

`id uuid !`، `payroll_line_id uuid !`، `paid_piasters int8 !`، `paid_at timestamptz !`، `receipt_id uuid`، `operation_id uuid !`، `paid_by uuid`

`FOREIGN KEY (paid_by) REFERENCES users(id)`، `FOREIGN KEY (payroll_line_id) REFERENCES payroll_lines(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `payroll_settlements` · 7

`id uuid !`، `payroll_line_id uuid !`، `settled_piasters int8 !`، `settled_at timestamptz !`، `settled_by uuid`، `operation_id uuid !`، `notes text`

`FOREIGN KEY (payroll_line_id) REFERENCES payroll_lines(id)`، `FOREIGN KEY (settled_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`، `UNIQUE (payroll_line_id)`

#### `receipts` · 9

`id uuid !`، `treasury_entry_id uuid`، `document_number text`، `payer text`، `method text !`، `amount_piasters int8 !`، `received_at timestamptz !`، `received_by uuid`، `operation_id uuid !`

`FOREIGN KEY (received_by) REFERENCES users(id)`، `FOREIGN KEY (treasury_entry_id) REFERENCES treasury_entries(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `sync_receipts` · 5

`operation_id uuid !`، `received_at timestamptz !`، `payload_hash text !`، `result_state text !`، `response jsonb !`

`FOREIGN KEY (operation_id) REFERENCES sync_operations(operation_id)`، `PRIMARY KEY (operation_id)`

</details>

<details>
<summary>الورشة · 5</summary>

#### `cut_parts` · 9

`id uuid !`، `cut_sheet_id uuid !`، `design_part_id text !`، `transform jsonb !`، `width numeric !`، `length numeric !`، `spacing numeric !`، `rotation_degrees numeric !`، `display_position int4 !`

`FOREIGN KEY (cut_sheet_id) REFERENCES cut_sheets(id)`، `PRIMARY KEY (id)`

#### `cut_plans` · 9

`id uuid !`، `quote_version_id uuid`، `workshop_order_id uuid`، `source_design_file_id uuid !`، `algorithm_version text !`، `status text !`، `created_at timestamptz !`، `created_by uuid`، `selected_at timestamptz`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (quote_version_id) REFERENCES quote_versions(id)`، `FOREIGN KEY (source_design_file_id) REFERENCES design_files(id)`، `FOREIGN KEY (workshop_order_id) REFERENCES workshop_orders(id)`، `PRIMARY KEY (id)`

#### `cut_sheets` · 6

`id uuid !`، `cut_plan_id uuid !`، `material_id uuid !`، `sheet_width numeric !`، `sheet_length numeric !`، `sheet_index int4 !`

`FOREIGN KEY (cut_plan_id) REFERENCES cut_plans(id)`، `FOREIGN KEY (material_id) REFERENCES materials(id)`، `PRIMARY KEY (id)`، `UNIQUE (cut_plan_id, sheet_index)`

#### `job_templates` · 10

`id uuid !`، `code text !`، `name text !`، `category text !`، `default_complexity text !`، `spec_json jsonb !`، `active bool !`، `created_by uuid`، `created_at timestamptz !`، `updated_at timestamptz !`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (code)`

#### `workshop_orders` · 9

`id uuid !`، `approved_quote_version_id uuid !`، `responsible_employee_id uuid`، `display_number text !`، `status text !`، `accepted_scope jsonb !`، `approved_at timestamptz !`، `created_by uuid`، `version int4 !`

`FOREIGN KEY (approved_quote_version_id) REFERENCES quote_versions(id)`، `FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (responsible_employee_id) REFERENCES employees(id)`، `PRIMARY KEY (id)`، `UNIQUE (approved_quote_version_id)`، `UNIQUE (display_number)`

</details>

<details>
<summary>الملفات والصور · 7</summary>

#### `design_files` · 8

`id uuid !`، `workshop_order_id uuid`، `quote_version_id uuid`، `file_id uuid !`، `file_role text !`، `version int4 !`، `created_by uuid`، `created_at timestamptz !`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (file_id) REFERENCES files(id)`، `FOREIGN KEY (quote_version_id) REFERENCES quote_versions(id)`، `FOREIGN KEY (workshop_order_id) REFERENCES workshop_orders(id)`، `PRIMARY KEY (id)`

#### `file_links` · 10

`id uuid !`، `file_id uuid !`، `entity_type text !`، `entity_id uuid !`، `role text !`، `display_position int4 !`، `rotation_angle int4 !`، `created_by uuid`، `created_at timestamptz !`، `deleted_at timestamptz`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (file_id) REFERENCES files(id)`، `PRIMARY KEY (id)`

#### `file_operations` · 7

`id uuid !`، `file_id uuid !`، `operation_kind text !`، `operation_id uuid !`، `actor_id uuid`، `occurred_at timestamptz !`، `details jsonb !`

`FOREIGN KEY (actor_id) REFERENCES users(id)`، `FOREIGN KEY (file_id) REFERENCES files(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `file_transfers` · 11

`id uuid !`، `file_id uuid !`، `device_id uuid !`، `direction text !`، `expected_sha256 text !`، `expected_bytes int8 !`، `completed_bytes int8 !`، `state text !`، `started_at timestamptz !`، `completed_at timestamptz`، `operation_id uuid !`

`FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (file_id) REFERENCES files(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `file_versions` · 8

`id uuid !`، `file_id uuid !`، `version int4 !`، `sha256 text !`، `byte_size int8 !`، `created_at timestamptz !`، `created_by uuid`، `source_file_id uuid`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (file_id) REFERENCES files(id)`، `FOREIGN KEY (source_file_id) REFERENCES files(id)`، `PRIMARY KEY (id)`، `UNIQUE (file_id, version)`

#### `files` · 8

`id uuid !`، `sha256 text !`، `byte_size int8 !`، `mime_type text !`، `display_name text !`، `scan_state text !`، `created_by uuid`، `created_at timestamptz !`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `PRIMARY KEY (id)`

#### `storage_migration_journal` · 10

`id uuid !`، `batch_id uuid !`، `file_id uuid`، `source_key_hash text !`، `target_key text`، `expected_sha256 text`، `actual_sha256 text`، `byte_size int8`، `status text !`، `checked_at timestamptz`

`FOREIGN KEY (batch_id) REFERENCES migration_batches(id)`، `FOREIGN KEY (file_id) REFERENCES files(id)`، `PRIMARY KEY (id)`، `UNIQUE (batch_id, source_key_hash)`

</details>

<details>
<summary>المندوب · 1</summary>

#### `duty_sessions` · 11

`id uuid !`، `employee_id uuid !`، `device_id uuid !`، `started_at timestamptz !`، `ended_at timestamptz`، `status text !`، `start_event_id uuid !`، `end_event_id uuid`، `started_offline bool !`، `closed_offline bool !`، `version int4 !`

`FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (employee_id) REFERENCES employees(id)`، `PRIMARY KEY (id)`، `UNIQUE (end_event_id)`، `UNIQUE (start_event_id)`

</details>

<details>
<summary>الإشراف والموقع · 5</summary>

#### `file_locations` · 7

`id uuid !`، `file_id uuid !`، `storage_target text !`، `relative_key text !`، `verified_at timestamptz`، `verified_sha256 text`، `status text !`

`FOREIGN KEY (file_id) REFERENCES files(id)`، `PRIMARY KEY (id)`، `UNIQUE (storage_target, relative_key)`

#### `gps_points` · 10

`id uuid !`، `duty_session_id uuid !`، `device_id uuid !`، `event_id uuid !`، `observed_at timestamptz !`، `latitude numeric !`، `longitude numeric !`، `accuracy_meters numeric`، `source text !`، `created_at timestamptz !`

`FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (duty_session_id) REFERENCES duty_sessions(id)`، `PRIMARY KEY (id)`، `UNIQUE (device_id, event_id)`

#### `gps_stops` · 8

`id uuid !`، `duty_session_id uuid !`، `started_at timestamptz !`، `ended_at timestamptz !`، `latitude numeric !`، `longitude numeric !`، `point_count int4 !`، `derivation_version text !`

`FOREIGN KEY (duty_session_id) REFERENCES duty_sessions(id)`، `PRIMARY KEY (id)`

#### `overhead_allocations` · 9

`id uuid !`، `source_type text !`، `source_id uuid !`، `cost_center_id uuid !`، `basis text !`، `basis_version int4 !`، `amount_piasters int8 !`، `calculated_at timestamptz !`، `operation_id uuid !`

`FOREIGN KEY (cost_center_id) REFERENCES cost_centers(id)`، `PRIMARY KEY (id)`، `UNIQUE (operation_id)`

#### `revenue_allocations` · 5

`id uuid !`، `revenue_id uuid !`، `machine_id uuid !`، `weight numeric !`، `allocated_piasters int8 !`

`FOREIGN KEY (machine_id) REFERENCES machines(id)`، `FOREIGN KEY (revenue_id) REFERENCES maintenance_revenues(id)`، `PRIMARY KEY (id)`، `UNIQUE (revenue_id, machine_id)`

</details>

<details>
<summary>التقارير · 4</summary>

#### `incident_report_events` · 8

`id uuid !`، `incident_report_id uuid !`، `actor_id uuid`، `event_type text !`، `old_values jsonb`، `new_values jsonb`، `note text`، `created_at timestamptz !`

`FOREIGN KEY (actor_id) REFERENCES users(id)`، `FOREIGN KEY (incident_report_id) REFERENCES incident_reports(id)`، `PRIMARY KEY (id)`

#### `incident_reports` · 13

`id uuid !`، `report_uuid uuid !`، `reporter_user_id uuid`، `device_id uuid`، `category text !`، `severity text !`، `description text !`، `screen_name text`، `app_version text`، `redacted_logs jsonb !`، `status text !`، `created_at timestamptz !`، `updated_at timestamptz !`

`FOREIGN KEY (device_id) REFERENCES devices(id)`، `FOREIGN KEY (reporter_user_id) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (report_uuid)`

#### `report_selections` · 9

`id uuid !`، `report_version_id uuid !`، `card_id uuid !`، `file_id uuid`، `reason_version_id uuid`، `action_type_id uuid`، `source_visit_id uuid`، `display_position int4 !`، `selection_kind text !`

`FOREIGN KEY (action_type_id) REFERENCES action_types(id)`، `FOREIGN KEY (card_id) REFERENCES maintenance_cards(id)`، `FOREIGN KEY (file_id) REFERENCES files(id)`، `FOREIGN KEY (reason_version_id) REFERENCES reason_versions(id)`، `FOREIGN KEY (report_version_id) REFERENCES report_versions(id)`، `FOREIGN KEY (source_visit_id) REFERENCES visits(id)`، `PRIMARY KEY (id)`، `UNIQUE (report_version_id, card_id, selection_kind, display_position)`

#### `report_versions` · 12

`id uuid !`، `client_id uuid !`، `month text !`، `report_kind text !`، `version int4 !`، `status text !`، `generated_by uuid`، `generated_at timestamptz`، `operation_id uuid !`، `request_fingerprint text !`، `snapshot_json jsonb !`، `created_at timestamptz !`

`FOREIGN KEY (client_id) REFERENCES clients(id)`، `FOREIGN KEY (generated_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (client_id, month, report_kind, version)`، `UNIQUE (operation_id)`

</details>

<details>
<summary>التسعير والعروض · 4</summary>

#### `packaging_lines` · 8

`id uuid !`، `quote_version_id uuid !`، `description text !`، `quantity numeric !`، `unit_cost_piasters int8 !`، `manual_override bool !`، `override_reason text`، `display_position int4 !`

`FOREIGN KEY (quote_version_id) REFERENCES quote_versions(id)`، `PRIMARY KEY (id)`

#### `quotations` · 7

`id uuid !`، `client_id uuid`، `display_number text !`، `status text !`، `created_by uuid`، `created_at timestamptz !`، `version int4 !`

`FOREIGN KEY (client_id) REFERENCES clients(id)`، `FOREIGN KEY (created_by) REFERENCES users(id)`، `PRIMARY KEY (id)`، `UNIQUE (display_number)`

#### `quote_items` · 6

`id uuid !`، `quote_version_id uuid !`، `description text !`، `quantity numeric !`، `selling_price_piasters int8 !`، `display_position int4 !`

`FOREIGN KEY (quote_version_id) REFERENCES quote_versions(id)`، `PRIMARY KEY (id)`، `UNIQUE (quote_version_id, display_position)`

#### `quote_versions` · 10

`id uuid !`، `quotation_id uuid !`، `version int4 !`، `status text !`، `selected_cost_snapshot_id uuid`، `chosen_multiplier numeric`، `chosen_margin_piasters int8`، `valid_until date`، `created_at timestamptz !`، `created_by uuid`

`FOREIGN KEY (created_by) REFERENCES users(id)`، `FOREIGN KEY (quotation_id) REFERENCES quotations(id)`، `FOREIGN KEY (selected_cost_snapshot_id) REFERENCES cost_snapshots(id)`، `PRIMARY KEY (id)`، `UNIQUE (quotation_id, version)`

</details>

### مراجع الصيانة والاختبارات

<details>
<summary>ملفات المصدر حسب المجلد</summary>

- `apps/api` ← `integrations.mjs`، `server.mjs`
- `apps/web/assets` ← `app.mjs`، `erp-panels.mjs`، `gps-track-presentation.mjs`، `supervisor-map.mjs`، `v2-screens.mjs`
- `apps/web` ← `index.html`
- `scripts` ← `bootstrap-local-db.mjs`، `build-vercel-preview.mjs`، `check-syntax.mjs`، `drain-cloud-buffer.mjs`، `generate-migration-review-catalog.mjs`، `generate-schema-projections.mjs`، `generate-synthetic-report-evidence.mjs`، `install-report-browser.mjs`، `local-postgres-control.mjs`، `migrate-local-schema-v2.mjs`، `rehearse-recovery-local.mjs`، `rehearse-synthetic-migration.mjs`، `rehearse-web-ui-local.mjs`، `seed-demo-local.mjs`، `seed-local-demo.mjs`، `seed-realistic-app-data.mjs`، `start-local.mjs`، `test-postgres-local.mjs`، `verify-app-demo.mjs`، `verify-boundaries.mjs`
- `scripts/fixtures` ← `migration-plan-review-fixture.mjs`
- `src/auth` ← `admin-access-service.mjs`، `audit-service.mjs`، `authorization-seed.mjs`، `device-approval.mjs`، `first-admin-setup.mjs`، `sessions.mjs`
- `src/core` ← `api-errors.mjs`، `document-pdf-service.mjs`، `excel-export-service.mjs`
- `src/dashboard` ← `overview-query-service.mjs`، `v2-screens-service.mjs`
- `src/db` ← `local-runtime-database.mjs`، `local-schema-bootstrap.mjs`، `local-schema-migrations.mjs`، `postgres-transaction-adapter.mjs`
- `src/diagnostics` ← `admin-diagnostics-service.mjs`، `diagnostic-report.mjs`
- `src/files` ← `encrypted-local-file-store.mjs`، `encrypted-transfer-staging-store.mjs`، `file-content-review-service.mjs`، `file-link-service.mjs`، `file-metadata-service.mjs`، `file-transfer-service.mjs`، `windows-defender-amsi-scanner.mjs`، `windows-dpapi-file-key-provider.mjs`
- `src/finance` ← `business-targets-service.mjs`، `custody-settlement-service.mjs`، `finance-report-service.mjs`، `inventory-custody-service.mjs`، `inventory-query-service.mjs`، `invoice-document-service.mjs`، `offcut-barcode.mjs`، `offcut-service.mjs`، `offline-invoice-numbers.mjs`، `offline-invoice-reconciliation.mjs`، `sales-invoice-service.mjs`، `stock-count-service.mjs`، `treasury-service.mjs`، `workshop-material-service.mjs`، `workshop-service-expenses-service.mjs`
- `src/maintenance` ← `area-analysis-service.mjs`، `assigned-work-service.mjs`، `cycle-service.mjs`، `directory-query-service.mjs`، `directory-service.mjs`، `gps-session-service.mjs`، `machine-history-service.mjs`، `machine-import-service.mjs`، `maintenance-catalog-service.mjs`، `maintenance-sort.mjs`، `report-document-service.mjs`، `report-version-service.mjs`، `route-proposal-service.mjs`، `supervisor-radar-service.mjs`، `trip-folder-service.mjs`
- `src/migration` ← `synthetic-import.mjs`، `synthetic-rehearsal-fixture.mjs`
- `src/operations` ← `custody-and-support-service.mjs`، `n8n-webhook-service.mjs`
- `src/payroll` ← `advance-plan.mjs`، `calculator.mjs`، `database-service.mjs`، `payroll-admin-service.mjs`، `payroll-query-service.mjs`، `run-service.mjs`
- `src/safety` ← `boundaries.mjs`، `owned-loopback-server.mjs`
- `src/sync` ← `approval-review-service.mjs`، `change-feed-service.mjs`، `conflict-review-service.mjs`، `emergency-coordinator.mjs`، `local-queue.mjs`، `loopback-sync-transport.mjs`، `operation-dispatcher.mjs`، `operation-engine.mjs`، `operation-receipt-service.mjs`، `queued-downloads-service.mjs`، `v3-operation-dispatcher.mjs`
- `src/system` ← `health-center-service.mjs`، `release-management-service.mjs`
- `src/workshop` ← `cost-comparison-service.mjs`، `cut-plan-service.mjs`، `job-templates-service.mjs`، `offcut-cost-review-service.mjs`، `offcut-cut-service.mjs`، `packaging-calculator.mjs`، `pricing-calculator.mjs`، `pricing-service.mjs`، `profile-cut-planner.mjs`، `quotation-approval-service.mjs`، `quotation-document-service.mjs`، `quote-pricing-service.mjs`، `rectangular-cut-planner.mjs`، `work-order-service.mjs`
- `../api` ← `v3.mjs`، `proxy-guard.mjs`

</details>

<details>
<summary>ملفات الاختبار وحجم التعريفات المباشرة</summary>

| الملف | تعريفات نصية |
|---|---|
| `test/api/admin-access.test.mjs` | 1 |
| `test/api/admin-diagnostics.test.mjs` | 2 |
| `test/api/admin-emergency.test.mjs` | 2 |
| `test/api/admin-releases.test.mjs` | 2 |
| `test/api/approval-review.test.mjs` | 1 |
| `test/api/assigned-maintenance-work.test.mjs` | 2 |
| `test/api/audit-read.test.mjs` | 3 |
| `test/api/auth-source-rate-limit.test.mjs` | 5 |
| `test/api/conflict-review.test.mjs` | 1 |
| `test/api/cut-plans.test.mjs` | 2 |
| `test/api/device-approval-code.test.mjs` | 6 |
| `test/api/directory-read.test.mjs` | 1 |
| `test/api/file-transfers.test.mjs` | 4 |
| `test/api/gps-playback.test.mjs` | 1 |
| `test/api/live-demo-e2e.test.mjs` | 1 |
| `test/api/machine-history.test.mjs` | 1 |
| `test/api/maintenance-cycles.test.mjs` | 2 |
| `test/api/maintenance-reports.test.mjs` | 1 |
| `test/api/offcuts.test.mjs` | 2 |
| `test/api/operation-receipt.test.mjs` | 2 |
| `test/api/pricing.test.mjs` | 4 |
| `test/api/route-proposal.test.mjs` | 1 |
| `test/api/sales-statement.test.mjs` | 3 |
| `test/api/slice-03-zero-price-and-lifecycle.test.mjs` | 2 |
| `test/api/sync-pull.test.mjs` | 2 |
| `test/api/sync-push.test.mjs` | 3 |
| `test/api/vercel-proxy-guard.test.mjs` | 4 |
| `test/api/web-assets.test.mjs` | 5 |
| `test/api/workshop-orders.test.mjs` | 1 |
| `test/auth/admin-access.test.mjs` | 2 |
| `test/auth/export-and-file-permissions.test.mjs` | 2 |
| `test/auth/first-admin-setup.test.mjs` | 1 |
| `test/auth/sessions.test.mjs` | 1 |
| `test/dashboard/overview-query.test.mjs` | 1 |
| `test/dashboard/v2-screens.test.mjs` | 2 |
| `test/db/local-runtime-bootstrap.test.mjs` | 1 |
| `test/db/local-schema-bootstrap.test.mjs` | 2 |
| `test/db/local-schema-migrations.test.mjs` | 1 |
| `test/db/postgres-transaction-adapter.test.mjs` | 4 |
| `test/db/schema-draft.test.mjs` | 1 |
| `test/diagnostics/admin-diagnostics-service.test.mjs` | 3 |
| `test/diagnostics/diagnostic-report.test.mjs` | 6 |
| `test/erp/v2-merge-m3.test.mjs` | 4 |
| `test/files/encrypted-local-file-store.test.mjs` | 3 |
| `test/files/file-metadata-service.test.mjs` | 1 |
| `test/files/file-transfer-service.test.mjs` | 5 |
| `test/files/windows-dpapi-file-key-provider.test.mjs` | 3 |
| `test/finance/custody-settlement-service.test.mjs` | 1 |
| `test/finance/customer-sales-statement-document.test.mjs` | 1 |
| `test/finance/finance-report-service.test.mjs` | 1 |
| `test/finance/inventory-custody-service.test.mjs` | 1 |
| `test/finance/master-plan-examples.test.mjs` | 5 |
| `test/finance/offcut-service.test.mjs` | 2 |
| `test/finance/offline-invoice-numbers.test.mjs` | 1 |
| `test/finance/sales-invoice-service.test.mjs` | 7 |
| `test/finance/slice-04-finance-gl.test.mjs` | 2 |
| `test/finance/workshop-material-service.test.mjs` | 1 |
| `test/maintenance/assigned-work-service.test.mjs` | 2 |
| `test/maintenance/cycle-service.test.mjs` | 1 |
| `test/maintenance/directory-query-service.test.mjs` | 1 |
| `test/maintenance/directory-service.test.mjs` | 1 |
| `test/maintenance/gps-session-service.test.mjs` | 2 |
| `test/maintenance/gps-track-presentation.test.mjs` | 3 |
| `test/maintenance/machine-history.test.mjs` | 2 |
| `test/maintenance/maintenance-catalog-and-pptx.test.mjs` | 2 |
| `test/maintenance/report-document-service.test.mjs` | 3 |
| `test/maintenance/report-version-service.test.mjs` | 3 |
| `test/maintenance/route-proposal-service.test.mjs` | 2 |
| `test/maintenance/supervisor-radar-v2.test.mjs` | 2 |
| `test/maintenance/v2-merge-m2.test.mjs` | 5 |
| `test/migration/migration-plan-review.test.mjs` | 1 |
| `test/migration/source-review-catalog.test.mjs` | 1 |
| `test/migration/synthetic-import.test.mjs` | 4 |
| `test/payroll/calculator.test.mjs` | 4 |
| `test/payroll/payroll-admin.test.mjs` | 1 |
| `test/safety/boundaries.test.mjs` | 5 |
| `test/safety/owned-loopback-server.test.mjs` | 1 |
| `test/sync/android-envelope-contract.test.mjs` | 1 |
| `test/sync/approval-review.test.mjs` | 2 |
| `test/sync/change-feed.test.mjs` | 5 |
| `test/sync/cloud-buffer-drain.test.mjs` | 1 |
| `test/sync/conflict-review.test.mjs` | 4 |
| `test/sync/emergency-coordinator.test.mjs` | 8 |
| `test/sync/local-queue.test.mjs` | 7 |
| `test/sync/loopback-sync-transport.test.mjs` | 3 |
| `test/sync/operation-engine.test.mjs` | 1 |
| `test/sync/phase3-sync-and-health.test.mjs` | 3 |
| `test/system/health-center.test.mjs` | 2 |
| `test/system/local-postgres-control.test.mjs` | 8 |
| `test/system/release-management-service.test.mjs` | 3 |
| `test/workshop/extra-cost-and-direct-sale.test.mjs` | 2 |
| `test/workshop/packaging-calculator.test.mjs` | 2 |
| `test/workshop/pricing-calculator.test.mjs` | 4 |
| `test/workshop/quotation-approval.test.mjs` | 1 |
| `test/workshop/quote-pricing-service.test.mjs` | 2 |
| `test/workshop/rectangular-cut-planner.test.mjs` | 4 |
| `test/workshop/work-order-service.test.mjs` | 3 |

</details>

## حالة المراحل الثمانية والاستئناف

| المرحلة | النتيجة | ما بقي |
|---|---|---|
| ١. خط البداية | فحص المستودعين وبصمات المصدر | إعادة الفحص عند كل استئناف |
| ٢. الجرد | فهارس API والعناصر والجداول والإعدادات | ربط دلالي يدوي لكل عنصر ديناميكي |
| ٣. العزل | نسخ مؤقتة وحجب اتصالات وقواعد مصطنعة | اختبار الأجهزة والخدمات الفعلية في بيئة منفصلة |
| ٤. دورة العمل | سيناريو مالي متطابق ناجح | رحلة موحدة كاملة من العميل للاستعادة |
| ٥. الوحدات والمنصات | حزمة V3 ناجحة وحزمة V2 بنتائج معلنة وفحص تنقل الويب | كل زر وكل دور وكل منصة فعلية |
| ٦. الترحيل والاستعادة | استيراد تجريبي ٣ جداول واستعادة V3 مصطنعة | ١٦٥ جدولًا في الفهرس القديم ومطابقة تاريخ فعلي مصرح به |
| ٧. المرجعان | محدثان مع السجل السابق | إغلاق الفجوات بالتجارب التالية |
| ٨. التسليم | أدلة وحدود وأولويات موثقة | الاعتماد للاستبدال غير متحقق |

قرار الجاهزية الحالي أن V3 يحتاج استكمال التحقق قبل استبدال V2. لا توجد نسبة كلية يمكن إثباتها الآن. تغطية فتح الواجهات ٣٠/٣٠ زيارة مخططة لـV2 و٥٦/٥٦ لـV3، لكنها لا تشمل الأفعال. نسبة عناصر التحكم المجربة غير محسوبة لعدم وجود سجل فعل موحد لكل زر. نسبة الترحيل الحقيقي غير محسوبة.

الأولوية الأولى توحيد فهرس المصدر مع SQLite الحالية، ثم ربط جدول وحقول كل دورة عمل بالهدف، واختبار الأرصدة والمعرفات والمرفقات والتكرار. الأولوية التالية إصلاح ربط العملاء في عروض V3 واختبارات الواجهة القديمة، والتحقيق في مصغرات V2 كفجوة مقارنة. إصلاح المنتج خارج تفويض التوثيق الحالي.

أي وكيل جديد يبدأ بقراءة هذا المرجع وAGENTS.md وفحص Git، ثم يختار بندًا محددًا، ويسجل معرّفه ونسخة المصدر والأدلة والنتيجة وأول خطوة آمنة. عند تغيير ملف مصدر يُعاد فحص البنود التي تعتمد عليه. نجاح فحص جديد لا يمحو فشلًا سابقًا دون تفسير السبب.


## السجل السابق المحفوظ

هذا سجل تاريخي. تواريخ الاختبارات والمسارات فيه تخص وقت كتابتها، ويُقدَّم عليه التحقق الأحدث أعلاه.

<details>
<summary>فتح التقرير السابق</summary>

# MADAR V3 — تسليم العمل والاستئناف

## أحدث نقطة — 2026-12-16، Card25 releases ومعاينة static
- شريحة إدارة الإصدارات مربوطة بالجداول الموجودة `releases` و`release_targets` وبصلاحية `devices.manage` الحالية؛ لا schema/migration/data changes. الاختبارات الجديدة للخدمة وAPI جزء من suite.
- build preview: `madar-v3/scripts/build-vercel-preview.mjs` ← `.artifacts/vercel-preview`; شريط RTL يعلن بوضوح أن كل البيانات صناعية. الـshim لا يتصل بالخادم أو DB ولا يحتفظ بأي write.
- التحقق: suite كاملة **218/218 PASS**، syntax **189 modules PASS**، boundaries PASS، Playwright static preview **29 check PASS / 0 errors / 0 horizontal overflow** بما فيها تفاصيل الرواتب/ملف الموظف/مراكز التكلفة، والدليل `evidence/vercel-static-preview-rehearsal-2026-12-16.json`.
- baseline: fingerprints السابقة لم تُظهر فرقًا، لكن verifier فشل بسبب أن SHA الـHEAD المثبت فيه `7bf30cbe…` أقدم من checkout الحالي `30f171145…`. لا تُغيّر baseline لمجرد إسكات التنبيه دون قرار واعٍ.
- Card25 تظل IN_PROGRESS كبطاقة كلية (تسجيل الأجهزة/توزيع التحديثات/Android runtime واعتماديات 21–24 مفتوحة). Card04 ما زالت محجوبة بمصدر تاريخي/مصفوفة معتمدة. Android بلا جهاز، LAN/NSIS التفاعلي والسياسات المالية غير محسومة. لا تدّعِ V3 كاملة أو RC تشغيلية.
- محاولة Vercel CLI رجعت `login_required` (saved login expired)، ولم تنشئ deployment أو URL. أعد تسجيل الدخول من حساب المالك ثم أعد `vercel deploy ... --temporary --yes --json`؛ تحقق من الرابط الحي وبلغ المالك بضرورة claim خلال 60 دقيقة للحفاظ عليه.

## أحدث نقطة — 2026-12-15، ترشيح تذبذب GPS للعرض وإصلاح خدمة الوحدة
- أُضيف `madar-v3/apps/web/assets/gps-track-presentation.mjs` ويُستخدم في `renderGpsTrack` للعرض فقط: التقسيم عند فجوة >300ث ثم تجميع نقاط التذبذب <12م لكل مقطع دون تعديل النقاط الأصلية. `apps/api/server.mjs` أصبح يخدم `/assets/gps-track-presentation.mjs` من allowlist الثابت.
- سبب فشل بروفة الويب الأولى كان 404 للوحدة الجديدة فعطل تحميل module graph قبل نموذج أول أدمن. أضيف اختبار regression يجلب كل relative import في `app.mjs` ويتأكد من 200/JavaScript/nosniff.
- التحقق: focused **8/8 PASS**؛ full serial suite **213/213 PASS** (308977ms)؛ syntax **185**؛ boundaries PASS؛ baseline **152/152**؛ UI rehearsal **23 لقطة، 0 browser errors/overflow** مع تثبيت عرض جلسة صناعية: **11 نقطة خام** في الصف مقابل **2 segments / 4 vertices** في SVG. التقرير `evidence/web-ui-visual-review-2026-12-15-549dd19a.json` ولقطة `evidence/2026-12-15-web-ui-549dd19a-gps-routes-desktop.png`؛ الدليل `evidence/gps-jitter-presentation-2026-12-15.json`.
- **الخطوة التالية:** استمر في أول مطلب مستقل قابل للتحقق؛ لا تُعلن Android runtime أو Card04 أو RC دون جهاز/لقطة ومطابقات معتمدة. التغييرات ما زالت غير ملتزمة وغير مدفوعة.

## نقطة سابقة — 2026-12-15، تكامل رفع صور Android
- بعد full suite **208/208 PASS** وWindows Defender UI rehearsal، فُحص تدفق الصور وظهرت عيوب contract وتشغيل: wrong init fields، parse transferId wrong key، link role invalid، وعدم تنفيذ upload أصلًا من `SyncQueueWorker`.
- تم إصلاح transport لمطابقة API والـresume offset/operation IDs الحتمية، اختيار `before`/`after` صريح من المستخدم، Room migration additive 1→2 لحفظ role، وفك encrypted photo في ذاكرة محدودة للتحقق ثم upload chunks. لا plaintext temp، ولا delete للأصل المشفر، والخادم يبقي scan-pending بعد upload.
- أضيف اختبار loopback HTTP فعلي بخادم `ServerSocket` صناعي داخل JVM: يختبر resume من offset غير صفري، كل chunks، complete/fileId، ثم link لدور الصورة. الاختبار نجح لكل flavor في build؛ لا خدمة خارجية.
- `npm run build:android:local`: PASS؛ **31/31 unit** rep وadmin، debug وAndroidTest compile وunsigned release PASS. APK SHA-256 الحالي: REP `142127589A9695B1A9F02098E4127B9622900EADEF4C5A125C693F7FBD5B67A3`، ADMIN `9D7AA95F1B2F62FD54CFF230E5CC18F8D29828984E87A8C964E636A4750586C7`. `check:syntax`183، boundaries PASS، baseline152/152.
- Runtime camera/Room migration/Keystore/process-death لم يُختبر، ولا جهاز/AVD متاح. Card07/22 لا تزالان IN_PROGRESS. الـHTTP test هو local JVM loopback وليس Android أو API server حقيقيًا.
- **الخطوة التالية:** استمر في فجوة مستقلة، واجمع اختبار runtime عند توفر جهاز مصرح به؛ لا تخلط loopback/build pass مع التشغيل الفعلي.

## أحدث نقطة استئناف — 2026-12-15، دورة مراجعة المحتوى المحلي للمرفق
- تُشغّل V3 على Windows `Microsoft Defender AMSI` لفحص البايتات المفكوكة في الذاكرة، دون كتابة plaintext temp. health gate يتطلب Defender/AM service/real-time وتوقيعات ≤7 أيام. أي provider unavailable أو timeout أو نتيجة غير معروفة/تغير مصدر يبقي الملف pending؛ لا manual attestation.
- `GET /api/v3/admin/files/pending-scan` و`POST /api/v3/admin/files/:id/scan` محميان بالأدمن. clean يكتب accepted + `file_operations` + `audit_log` ذريًا؛ detected يكتب rejected ويعزل location. اختبار workflow يثبت pending يمنع التنزيل، ثم clean يجعل linked download متاحًا؛ synthetic detected branch quarantines.
- **الاختبارات:** focused files/API **7/7 PASS**؛ بروفة Windows/Defender فعلية: 23 screenshot و0 browser errors/overflow؛ لقطة `evidence/2026-12-15-web-ui-8f706e6e-defender-file-review-accepted-desktop.png` والتقرير `evidence/web-ui-visual-review-2026-12-15-8f706e6e.json`; syntax183 وboundaries PASS وbaseline152/152.
- full serial suite بعد إدخال scanner اكتملت: **208/208 PASS**. الدليل الشامل `evidence/card07-content-review-2026-12-15.json`.
- **الخطوة التالية حينها:** استكمال Android attachment sync؛ اكتمل جزء العقد/الرفع واختبار JVM لاحقًا كما في أحدث نقطة أعلى الملف. هذه نتيجة فحص محلي وليست ضمانًا مطلقًا؛ لم تُستخدم حمولة malware ولم يُختبر Android runtime.

## أحدث نقطة استئناف — 2026-12-15، واجهة معاينة سجلات الملفات غير المرتبطة
- داخل مركز صحة النظام أضيف زر وجدول معاينة، موصولان بـ`GET /api/v3/admin/files/unlinked?limit=1..100`. سجل التدقيق الصناعي أُدخل إلى قاعدة rehearsal مؤقتة فقط، واستُخدم المسار من الواجهة الحية في بروفة المتصفح.
- **22 screenshot PASS، 0 browser errors/overflow**؛ `file-transfer-service` + `file-transfers API` **5/5 PASS**، full serial suite **206/206 PASS**، syntax181، boundaries PASS، baseline152/152. لقطة: `.madar-development/evidence/2026-12-15-web-ui-unlinked-file-preview-desktop.png`. الدليل التفصيلي `evidence/card07-unlinked-file-preview-2026-12-15.json`.
- المعاينة index-only: تستبعد كل مراجع الأعمال والروابط المحذوفة، لا تفحص القرص، وتظهر `deletionEligible=false`. لا حذف/تعديل.
- **الخطوة التالية:** مواصلة مراجع المرفقات/المزامنة. التنظيف المادي يتطلب تصميم الاستعادة والمصالحة أولًا.

## أحدث نقطة استئناف — 2026-12-15، إصلاح idempotency لرفع المرفقات
- في `madar-v3/src/files/file-transfer-service.mjs` أصبحت إعادة استعمال `operationId` تتطلب تطابق `displayName` كذلك، وإلا ترفض بـ`FILE_TRANSFER_ID_REUSED`. الاختبار يثبت قبول replay المطابق ورفض اسم مختلف على نفس بصمة/حجم الملف.
- التحقق لهذه الشريحة: transfer service **3/3 PASS**، syntax **181**، boundaries PASS، baseline **152/152**. لم تُعد suite الكاملة بعد هذا التغيير.
- Card07 باقية IN_PROGRESS: لا scanner/approval موثوق، ولا واجهة مرفقات متكاملة أو sync Android أو إدارة orphan blobs. ملفات SALE تبقى كما في النقطة أدناه؛ لا سياسة ائتمانية/ضريبية مستحدثة.
- **آخر نقطة:** idempotency guard للمرفقات. **الخطوة التالية:** متابعة gaps مستقلة في V3 فقط، ثم full regression عند تجميع تغييرات مناسبة وتحديث الدليل؛ لا تعديل V2 أو Git stage/commit/push.

## أحدث نقطة استئناف — 2026-12-15، إكمال شريحة SALE-02/03 والتحقق الشامل
- SALE-02/03: أضيفت reminders محلية مخزنة مرة واحدة لكل فاتورة متأخرة (بدون إرسال خارجي)، عكس إلغاء منشور مع مردود/محتفظ به وتكلفة الأمر وسجل إصدارات، مراجعة مستند غير مالية بعد السداد، وفاتورة إضافية مرتبطة بعد السداد. كشف العميل وPDF يعرضان المردود كحركة مستقلة ويحسبان الرصيد الصافي، وإصدارات الفاتورة قابلة للاستعراض والتنزيل برقم النسخة؛ تقرير ربح الأمر يستخدم أحدث snapshot فقط ويحسب الإيراد المحتفظ به بعد الإلغاء.
- حدود المحاسبة المعلنة: إلغاء الفاتورة ذات الضريبة يفشل مغلقًا حتى اعتماد معالجة الضريبة؛ التذكير داخلي فقط؛ لم تُضف بعد تسوية صريحة قابلة للتطبيق لائتمان العميل أو تصحيح مالي للفاتورة (المراجعة تغيّر أوصاف البنود فقط). يلزم اعتماد محاسبي قبل أموال حقيقية.
- التحقق بعد هذه الجولة: focused sales/docs/API/workshop **13/13 PASS**، full serial suite **205/205 PASS**، syntax **181 module PASS**، boundaries PASS، baseline **152/152**، UI rehearsal **21/21** و0 browser errors، وpackaged Windows rehearsal PASS. local Windows rehearsal skipped safely لأن 4174 مشغول؛ لم يُرسل أي طلب. الدليل `evidence/sale-02-03-lifecycle-2026-12-15.json`.
- لا تزال Cards 04–31 بدرجاتها المسجلة؛ Card04 التاريخية بلا snapshot/mappings، وأجهزة Android وLAN/installer التفاعلي وCard28–30 غير مثبتة. لا تعلن اكتمالًا أو RC، وواصل المتطلبات المستقلة ضمن `madar-v3/`.
- لا تستخدم subagents أو خارج Windows. لا تلمس `madar-v2/`, `system/`, Ubuntu أو `main`، ولا stage/commit/push.

## نقطة سابقة — 2026-12-15، PAY-01/02 + تقرير FIN-02 جزئي
- الحالة الحية أدق من نقاط الملف التاريخية: payroll admin backend/API/UI موجود بالفعل، وأضيف له اختبار تكامل PGlite شامل؛ الـfinance profitability service/API/UI جديدة ومركّزة الاختبار. focused **2/2 PASS** وsyntax للتغييرات **PASS**.
- الملفات الرئيسية: `madar-v3/src/payroll/payroll-admin-service.mjs`, `madar-v3/test/payroll/payroll-admin.test.mjs`, `madar-v3/src/finance/finance-report-service.mjs`, `madar-v3/test/finance/finance-report-service.test.mjs`, `madar-v3/apps/api/{integrations.mjs,server.mjs}`, `madar-v3/apps/web/assets/app.mjs`.
- التغطية المالية: P&L من قيود المرحلة، خزنة فعلية، invoice allocation/receivables، cost centers مع payroll وoverhead، وربح مباشر للأوامر بربط invoice snapshot والكلفة المباشرة المثبتة. التقرير ليس رأيًا محاسبيًا؛ المخططات/المراكز/الحسابات والتوزيعات تحتاج اعتمادًا. الاختبارات لا تمثل بيانات أو أموال حقيقية.
- **الخطوة التالية بالترتيب:** 1) full serial `npm test -- --test-concurrency=1` و`npm run check:syntax`; 2) `npm run rehearse:web-ui:local` بعد تغييرات payroll/finance؛ 3) إضافة SALE-02/03 (statement PDF، overdue reminders، allocation UI، overpaid، cancel/reversal/return/revision/additional invoices) باختبارات معزولة؛ 4) متابعة ملفات/sync؛ 5) مزامنة حزمة التسليم وتوليد manifest جديد بعد استقرار الكود.
- لا تستخدم subagents أو خارج Windows. لا تلمس `madar-v2/`, `system/`, Ubuntu أو `main`، ولا stage/commit/push. الفرع/HEAD ما زالا `feat/cloud-neon-vercel` / `7bf30cbe1a9601fa09958481f91f84aa589a13bc`.
- متابعة SALE: أضيف كشف عميل PDF وoverdue list endpoint/واجهة، وتوزيع تحصيل oldest-first قابل للتعديل. focused sales/docs routes PASS وبروفة UI 21/21. **إعادة full suite لازمة بعد آخر التعديلات**؛ status `overpaid` والمرتجعات/العكس/الإصدارات الإضافية لم تُنفّذ. لا يوجد persisted reminder scheduler أو outbound sending.
- إعادة الانحدار تمت: serial `npm test` **201/201 PASS**، syntax **181 module PASS**، boundaries + baseline PASS، web rehearsal 21 screenshots PASS بعد تغييرات SALE. لا توجد أوامر npm عامة `check`/`build` في package V3.

## استكمال جميع العيوب الإلزامية (DEFECT 01 → 07) والتكامل الكامل — 2026-12-15
- **حالة التسليم الصريحة**: `READY FOR OWNER COMPARISON (WITH DOCUMENTED EXTERNAL BLOCKERS)` — كل العيوب البرمجية والتكاملية الداخلية (DEFECT 01–07) منفذة ومختبرة ومزامنة. العوائق الخارجية المتبقية فقط: اختبار أجهزة Android فعلية، تثبيت/ترقية NSIS التفاعلي، LAN حي بين جهازي Windows، ولقطة المصدر التاريخية لـCard04.
- **DEFECT 01 & 02 + Bug إصلاح GPS في الخادم**:
  - `V3SyncTransport.java` و`SyncQueueWorker.java`: تحويل `gps.point.record` إلى `gps.points.append`، وتطبيع `gps.duty.start` / `gps.duty.stop` / `gps.points.append` لتطابق العقد الصارم في `gps-session-service.mjs`، وإرسال غلاف `operation-engine.mjs` الرسمي (`operationId`, `entityType`, `entityId`, `schemaVersion: 1`, `baseVersion`, `occurredAt`).
  - اكتُشف وأُصلح bug خطير في `src/maintenance/gps-session-service.mjs`: كان يفشل بـ`500 INTERNAL_ERROR` عند استدعائه داخل `applyOperation` بسبب فحص `db.transaction` على client معاملة نشطة، وغياب `status: 'applied'` و`entityVersion` في رد `appendDutyGpsPoints`.
  - اختبار التكامل `test/sync/android-envelope-contract.test.mjs` + `gps-session-service.test.mjs`: **3/3 PASS**.
- **DEFECT 03 (Android Auth & Provisioning)**:
  - أُضيف `V3AuthClient.java` و`V3AuthClientTest.java` وشاشة ربط خادم V3 وتسجيل الدخول/الخروج داخل `MainActivity.java` مع حفظ الجلسة المشفرة بـ`LocalCipher` وجدولة المزامنة الدورية والفورية.
- **DEFECT 04 (MADAR Admin Android)**:
  - أُضيف `AdminConsoleRenderer.java` واستُبدلت شاشة placeholder بالكامل بتطبيق إدارة online-only يضم: الملخص الحي، صحة النظام ومنسق طوارئ LAN، الأجهزة (موافقة/رفض)، التعارضات (حسم)، الاعتمادات (موافقة/رفض)، وجلسات GPS اليوم.
- **DEFECT 05 (Windows Full Workspace Integration)**:
  - أُضيفت نافذة مساحة العمل المعزولة (`openWorkspaceWindow` + IPC `madar-v3:open-workspace`) في `apps/windows/{main.cjs,preload.cjs,index.html,app.mjs}`. اجتاز `rehearse:windows:local` و`rehearse:windows:packaged` (**PASS**).
- **DEFECT 06 (Transactional Business Interfaces)**:
  - أُضيف `submitV3SyncOperation()` ونماذج/أزرار معاملات حقيقية في `apps/web/assets/app.mjs` للخزنة (إيراد نقدي + مصروف)، والفواتير (تحصيل دفعة نقدية)، وأوامر الورشة (استلام / إنهاء / تأكيد التسليم). اجتاز `rehearse:web-ui:local` (**19/19 لقطة PASS، 0 أخطاء متصفح/HTTP/CSP، 0 overflow**).
- **DEFECT 07 (Delivery Mirror & Hashes)**:
  - `MADAR-V3-Setup-3.0.0-rc.0-x64.exe`: **142,168,083 بايت**، SHA-256 `E7F037F24A080E8A8B92C96AF0832CB5500DF0F5AF69BC71D2236AFB835F0E3C`.
  - `MADAR-REP-3.0.0-rc.0-test.apk`: **12,650,109 بايت**، SHA-256 `E9D0F8F80ECD290EB7723C2B8D4323A64C0F5F14E7144B4BB5E5E890BD2D5031` (**29/29 unit PASS**).
  - `MADAR-ADMIN-3.0.0-rc.0-test.apk`: **12,650,109 بايت**، SHA-256 `676247B1767085C15C377407DBA193D3948E2C2C23C057ECC4D0CF0656BC62BF` (**29/29 unit PASS**).
  - مزامنة `C:\Users\Carlos.wok\Desktop\MADAR-V3-DELIVERY`: **245/245** ملف مصدر (**0 missing / 0 mismatches**)، **19** لقطة شاشة، **454** ملفًا مفهرسًا في `SHA256SUMS.txt`.
  - `check:syntax`: **169/169 PASS**؛ `verify:boundaries`: **PASS**؛ `verify-baseline.mjs`: **152/152 PASS**؛ صفر `git push`، صفر لمس لـ`madar-v2/` أو `system/` أو `main` أو Ubuntu.


## جولة إصلاح العيوب الإلزامية والتحقق الشامل (DEFECT 01, 02, 07 + 188/188 + Playwright 19/19) — 2026-12-15
- **حالة التسليم الصريحة**: `PARTIAL DELIVERY WITH DOCUMENTED BLOCKERS` (محلي فقط على Windows · الفرع `feat/cloud-neon-vercel` · صفر `git push` · صفر لمس لـ`madar-v2/` أو `system/` أو `main` أو Ubuntu).
- **DEFECT 01 (تعارض أمر GPS)**: أُصلح `V3SyncTransport.java` و`SyncQueueWorker.java` لتحويل `gps.point.record` إلى `gps.points.append` وتغليف النقطة المفردة بشكل `{ dutySessionId, points: [...] }` مع الحفاظ على التوافق مع `gps.point` و`gps.points.append`.
- **DEFECT 02 (غلاف المزامنة Android ↔ Backend)**: صُحح `buildPushBatchBody()` و`SyncQueueWorker.java` لإرسال العقد الرسمي لـ`operation-engine.mjs`: `operationId`, `entityType`, `entityId`, `schemaVersion: 1`, `baseVersion` (بدل `expectedVersion`), `occurredAt`.
- **DEFECT 07 (انجراف حزمة التسليم)**: تمت مزامنة `C:\Users\Carlos.wok\Desktop\MADAR-V3-DELIVERY` بالاتجاهين: **241/241** ملف مصدر (**0 missing, 0 mismatches**)، **19** لقطة شاشة حديثة، و**450** ملفًا مفهرسًا في `SHA256SUMS.txt`.
- **البناءات الأحدث**:
  - Windows installer: `MADAR-V3-Setup-3.0.0-rc.0-x64.exe` (**142,167,635 بايت**، SHA-256 `674160635BDE657771C2C4A3EA2709E8A6A46D64DAFD693863EC297D98A34A4D`) — اجتاز `rehearse:windows:packaged` (**PASS**).
  - Android Rep APK: `MADAR-REP-3.0.0-rc.0-test.apk` (**12,650,109 بايت**، SHA-256 `642304FC05388C76477B5BD066DAE6F3BA65BC4FD1117D583C25D62983C78F64`) — **25/25 unit PASS**.
  - Android Admin APK: `MADAR-ADMIN-3.0.0-rc.0-test.apk` (**12,650,109 بايت**، SHA-256 `60C52030435BDB8F1D59986DA0AAB2C78415590997DB560936358F64F771A8B3`) — **25/25 unit PASS**.
- **الاختبارات والتحقق**:
  - full regression suite (`npm test -- --test-concurrency=1`): **188/188 PASS** (0 fail / 0 skip، يشمل أمثلة §11 الرقمية الخمسة وتزامن 10 مندوبين على 10 جلسات PostgreSQL).
  - Playwright Arabic RTL UI (`rehearse:web-ui:local`): **19/19 لقطة PASS**، **0 أخطاء متصفح/HTTP/CSP**، **0 overflow**؛ تم إصلاح موضع لوحة طوارئ LAN و`state.entity` والـbreadcrumbs و`style-src 'self'` وKPI overflow-wrap.
  - `rehearse:recovery:local`: **PASS** (155/1292/1920/348 وتنظيف كامل).
  - `check:syntax`: **167/167 PASS**؛ `verify:boundaries`: **PASS**؛ `verify-baseline.mjs`: **152/152 PASS**.
- **الموانع المتبقية الصريحة**: DEFECT 03 (شاشات provisioning/تسجيل الدخول داخل Android)، DEFECT 04 (استبدال placeholder تطبيق MADAR Admin Android)، DEFECT 05/06 (استكمال دمج كل مسارات الأعمال والإدخال/التعديل/الاعتماد داخل Windows والويب)، اختبار أجهزة Android فعلية وتثبيت/ترقية NSIS التفاعلي وLAN حي بين جهازي Windows، وCard04 (لقطة مصدر تاريخية وموافقات mappings معتمدة).


## استكمال وتكامل رئيسي (Windows Installer + Android Sync + Phase 24 LAN) — 2026-12-15
- **حل بناء مثبت Windows (Phase 21)**: شُخص خطأ `TypeError: fetch failed` داخل `electron-builder` 27.0.0-alpha.17 وأُصلح عبر تمرير `--config.electronDist=node_modules/electron/dist` في `package.json` (`build:windows`) بالاعتماد على الكاش المحلي دون تحميل شبكي. بُني المثبت الجديد بنجاح واجتاز `rehearse:windows:packaged`:
  - `MADAR-V3-Setup-3.0.0-rc.0-x64.exe`: **142,167,559 بايت**، SHA-256 `3859D265233F3848425604F16CC14FDC2CF1B900A105ED28F91E8A45E17E6A8D`.
- **استكمال نقل مزامنة Android (Phase 22)**:
  - حُدّث `V3Dao.java` بـ`listPendingOperations` و`findOperation` و`listPendingPhotos` و`updatePhotoUploadState` و`upsertAssignedMachineAndVisit`.
  - حُدّث `V3SyncTransport.java` للإرسال للمسار الصحيح `POST /api/v3/sync/push`، وسحب النتائج `GET /api/v3/sync/pull` والمهام `GET /api/v3/rep/maintenance-work`، والرفع المجزأ للصور `/api/v3/files/transfers`، وتحليل JSON آمن يعمل في اختبارات JVM دون الاعتماد على stub `org.json`.
  - حُدّث `SyncScheduler.java` لتشفير `session_bearer_token` عبر `LocalCipher` وإضافة `enqueuePeriodic`.
  - حُدّث `SyncQueueWorker.java` لاستهلاك عمليات Room المعلقة فعليًا، وحفظ نتائج `applied` / `conflict` / `pending_admin` / `rejected` / `retry`، والإبلاغ الصادق عن الحالة.
  - نجح `npm run build:android:local` بالكامل: **25/25 rep**, **25/25 admin** + debug/AndroidTest/unsigned release.
    - `MADAR-REP-3.0.0-rc.0-test.apk`: **12,650,109 بايت**، SHA-256 `ABB952546FEEBBA9742C47BCAC5215E51CEB159A4ACFFBDA35143AFAD49E6138`.
    - `MADAR-ADMIN-3.0.0-rc.0-test.apk`: **12,650,109 بايت**، SHA-256 `8C3F898778FF6A23AA60D56EF7F0D9F91F61B3D09B743AD504E75262AF57CDAB`.
- **تكامل منسق الطوارئ والشبكة المحلية (Phase 24)**:
  - وُسّع `src/sync/emergency-coordinator.mjs` بحل split-brain، وتشفير رسائل LAN بـ`AES-256-GCM` مع AAD وحماية `epoch`، وحارس عداد الفواتير ضد الـrollback والنفاد، وسياسات الـfallback عند امتلاء المساحة/نفاد الحصة، و`createEmergencyCoordinatorRuntime()`.
  - رُبطت المسارات `/api/v3/admin/emergency/status` و`/heartbeat` و`/reconcile` في `apps/api/integrations.mjs` و`apps/api/server.mjs`، وأُضيفت لوحة حالة منسق الطوارئ داخل مركز صحة النظام في `apps/web/assets/app.mjs`.
- **التحقق وحزمة التسليم**:
  - اختبارات `live-demo-e2e` + `overview-query` + `health-center` + `emergency-coordinator`: **12/12 PASS**.
  - `check:syntax`: **167 وحدة PASS**؛ `verify:boundaries`: **PASS**؛ `verify-baseline.mjs`: **152/152** مطابق (صفر لمس لـ`madar-v2/` أو `system/` أو `main`).
  - مزامنة `C:\Users\Carlos.wok\Desktop\MADAR-V3-DELIVERY`: **240** ملف مصدر متطابق (**21** محدّث) و**444** ملفًا مفهرسًا في `SHA256SUMS.txt`.
- **القيود المتبقية الصريحة**: لم يُختبر Android runtime على جهاز فعلي أو تثبيت/ترقية NSIS التفاعلي؛ المصالحة التاريخية في Card04 ما زالت تحتاج snapshot تاريخي وموافقات mapping معتمدة؛ لم يُجرَ أي اتصال بسيرفر Ubuntu أو V2.


## استكمال وتكامل رئيسي — 2026-12-15
- **قاعدة عرض تجريبية معزولة (`madar_v3_demo`)**: أُضيف `madar-v3/scripts/seed-demo-local.mjs` وأُنشئت القاعدة المعزولة على PostgreSQL المحلي `127.0.0.1:55432` (idempotent، دون لمس `madar_v3_local` أو V2): 3 أقسام، 10 موظفين وحسابات (2 أدمن، 5 مندوبين، 3 ورشة)، 30 عميلًا، 20 منطقة، 60 موقعًا، 500 ماكينة، 12 شهر صيانة، 10 حسابات محاسبية، 12 فترة مفتوحة، 500 حركة خزنة، 150 فاتورة، و100 عرض سعر معتمد مرتبط بـ100 أمر ورشة. الدليل `madar-v3/docs/DEMO-ENVIRONMENT.md`.
- **ربط تطبيق Windows والـAPI بالقاعدة المعزولة (معالجة `AUTH_NOT_CONFIGURED`)**: حُدّث `src/db/local-runtime-database.mjs` لدعم `MADAR_V3_LOCAL_DB_NAME` المقيد بـallowlist (`/^madar_v3_[a-z0-9_]{1,32}$/`)، وحُدّث `apps/windows/main.cjs` و`apps/api/server.mjs` (`--demo-db`). اجتاز `rehearse:windows:local` (PASS).
- **خدمات وواجهات جديدة**:
  - مركز صحة النظام (Phase 27): `src/system/health-center-service.mjs` + `GET /api/v3/admin/health-center`.
  - محرك وضع الطوارئ والمنسق المؤقت لـWindows (Phase 24): `src/sync/emergency-coordinator.mjs`.
  - واجهات لوحة القيادة والمبيعات/الفواتير (مع طباعة A4) والخزنة وأوامر الورشة وصحة النظام: `src/dashboard/overview-query-service.mjs` + `apps/web/assets/app.mjs` و`app.css`.
- **نقل مزامنة Android الحقيقي**: أُضيف `V3SyncTransport.java` وحُدّث `SyncQueueWorker.java` مع `V3SyncTransportTest.java`. نجح `npm run build:android:local` بالكامل (**22/22 rep**, **22/22 admin**, debug + AndroidTest compile + unsigned release).
  - `MADAR-REP-3.0.0-rc.0-test.apk` (12,650,109 بايت، SHA-256 `379D001CCF4A21EB66D204861F7A3A8C8593A970EEEF301ED81FA73E546DE8C2`)
  - `MADAR-ADMIN-3.0.0-rc.0-test.apk` (12,650,109 بايت، SHA-256 `073F966272D4872A92D028B2392E859E42F03DD5B743AB90702520469C4568F7`)
- **التحقق**: اختبارات الوحدات والتكامل الجديدة **6/6 PASS** + `live-demo-e2e.test.mjs` **PASS (509ms)** + `check:syntax` (**166 وحدة PASS**) + `verify:boundaries` (**PASS**) + `rehearse:recovery:local` (**PASS**، 155/1292/1920/348 وتنظيف كامل) + `rehearse:windows:local` (**PASS**).
- **القيود المتبقية**: إعادة بناء `build:windows` تعثرت بخطأ `TypeError: fetch failed` داخل `electron-builder` (المثبت السابق `142,078,331 بايت` محفوظ دون تغيير). لم يُنفذ Android runtime على جهاز فعلي، والمصالحة التاريخية في Card04 ما زالت تحتاج snapshot وموافقات mapping، و`madar-v2/` و`system/` لم يُلمسا.


## أحدث تقدم — 2026-12-15، Card08 تزامن العمليات
- أضيف `test/sync/operation-engine.test.mjs` لاختبار PGlite، واختبار PostgreSQL loopback داخل القاعدة المؤقتة: **10/10** هويات مندوب منفصلة و10 backend sessions/handlers متداخلة، وكل مندوب سحب نتيجته وحدها. عمليتان على نفس الماكينة والإصدار حفظتا `applied` و`conflict` دون دمج صامت. المركّز **11/11 PASS**.
- full suite الحالية **176/176 PASS** خلال **219863ms**؛ syntax159، boundaries PASS، baseline152/152. الدليل `evidence/card08-ten-representative-concurrency-2026-12-15.json`.
- حد الإثبات: PostgreSQL محلي مؤقت على loopback، وليس إنتاجًا أو شبكة/أجهزة حقيقية؛ الاختبار لا يثبت throughput إنتاج. التغيير test-only داخل `madar-v3/`؛ لا تغيير installer.
- حزمة التسليم متزامنة ومتحقق منها: 433/433 ملفًا وبصمة، 232/232 مصدرًا مطابقًا، وكل قوائم الأخطاء فارغة؛ الدليل `evidence/delivery-validation-2026-12-15.json`. استمر في أول الأعمال المستقلة المتبقية؛ Card04 ما زالت تحتاج snapshot تاريخيًا ومصفوفة mappings معتمدة، ولا تتجاوز ذلك بالتخمين.

## أحدث تقدم — 2026-12-15، Card06 تنظيف rate-limit rows
- `src/auth/sessions.mjs` يحذف hashes لمحاولات الدخول بعد انتهاء نافذة الـ15 دقيقة وانتهاء القفل، مستفيدًا من فهرس `updated_at`. focused auth **8/8 PASS**، full suite **175/175 PASS**، syntax159، boundaries PASS، baseline152/152.
- الدليل `evidence/auth-login-attempt-expiry-cleanup-2026-12-15.json`. لا IP/source throttle؛ لا تغييرات خارج `madar-v3/` و`.madar-development/` وحزمة التسليم.
- أُعيد بناء Windows بعد التغيير: **142,078,331 بايت**، SHA-256 `87E4D2C6A969B755306AD116B547274207B7B252F6D680B75B27B9B239AF111F`؛ `build:windows` وsource/packaged smokes PASS. المثبت السابق 142,078,490-byte محفوظ باسم `MADAR-V3-Setup-pre-auth-expiry-cleanup-2026-12-15.exe`.
- حزمة MADAR-V3-DELIVERY الحالية: **432/432 ملفًا وبصمة؛ 232/232 source mirror**، بلا missing/extra/mismatch أو broken links أو empty/prohibited files؛ التفاصيل في `evidence/delivery-validation-2026-12-15.json`.
- أول blocker كلي لا يتغير: Card04 reconciliation التاريخي بلا snapshot/mappings مصرح بها؛ Android runtime بلا جهاز/AVD. تابع المستقل فقط ولا تلمس V2 أو Ubuntu.

## أحدث تقدم — 2026-12-15، Card05 قائمة مهام المندوب
- خدمة/API `GET /api/v3/rep/maintenance-work` تقرأ فقط بطاقات العمل المفتوحة المسندة للموظف المرتبط بجلسة المندوب، بصفحات keyset وصلاحية `maintenance.work.read` وإسقاط بيانات آمن. الدليل `evidence/card05-assigned-work-2026-12-15.json`.
- suite أُعيدت في جلسة الاستئناف: **175/175 PASS**، 0 failed/skipped، 149790ms؛ syntax **159 module PASS**؛ boundaries PASS؛ baseline **152/152**. PostgreSQL المحلي المؤقت اختبر API المصادق عليه، وPGlite يرفض علاقات site/area العابرة لعميل آخر.
- لا يُعد هذا Android/Windows offline client أو global entity pull payload/snapshots؛ المزامنة والتكافؤ الشامل مع V2 ما زالا جزئيين. تابع Card05 و08 ببيانات V3 صناعية فقط.
- بناء tenant ownership في Card05، **142,078,490 بايت**، SHA-256 `9E0941F34C0AC180A43EC9CDD8012B10D3D75B82958FFCD127293548870C777B`؛ أُرشف قبل بناء Card06. installer نفسه لم يُشغّل/يُثبّت. الدليل `evidence/windows-card05-ownership-rebuild-2026-12-15.json`.
- حزمة MADAR-V3-DELIVERY بعد المزامنة: **429/429 ملفًا وبصمة؛ 232/232 source mirror**، بلا missing/extra/mismatch أو broken links أو empty/prohibited files. الدليل `evidence/delivery-validation-2026-12-15.json`. أُدرج المثبت السابق في manifest وحُفظت نسخة التحقق الحالية.
- لم تُفتح قاعدة V3 المحلية الدائمة ذات fingerprint قديم. لا V2/Ubuntu أو stage/commit/push/deployment/cutover.

## أحدث تقدم — 2026-12-15، بروفة ترحيل مستقلة
- شغّل scripts/rehearse-synthetic-migration.mjs على هدفَي PGlite مستقلين: كل هدف يستورد 3 سجلات صناعية، يعيدها بلا ازدواج، ويصنف 165 جدولًا بلا mapping معتمد كـreview-only. الدليل evidence/card04-isolated-migration-rehearsal-2026-12-15.json.
- Full suite 171/171 PASS؛ focused migration 6/6؛ syntax156؛ boundaries PASS؛ baseline152/152.
- لا تُعلن مطابقة التاريخ الحقيقي: لا snapshot أو mappings معتمدة. Card04 IN_PROGRESS لنطاق reconciliation، لكن DB-02 للـsynthetic engine/replay موثق. استمر في عقود Card05 المستقلة ببيانات V3 صناعية، وابقِ Card28/التسليم النهائي مفتوحين.
- حزمة MADAR-V3-DELIVERY قيد تحديث المصدر/الأدلة والمصفوفة؛ العدد النهائي يؤخذ من validator. لا V2/Ubuntu أو stage/commit/push/deployment/cutover.

## أحدث نقطة استئناف — 2026-12-15، Card25 admin diagnostics
- أُنجزت شريحة قراءة ومراجعة تقارير التشخيص داخل V3: استيراد JSON يدوي allowlisted ومنقح مجددًا، admin-only permissions، status transitions مع resolution note منقحة، وaudit_log. الدليل evidence/diagnostics-admin-verification-2026-12-15.json.
- التحقق: full suite 171/171 PASS، syntax 156، boundaries PASS، baseline 152/152؛ واجهة الويب 14 لقطة / 0 أخطاء browser أو HTTP، import → reviewing → resolved + history.
- Card25 تظل IN_PROGRESS؛ Android لا runtime بلا جهاز/AVD، ولا تسجيل أجهزة أو updates/distribution. Card21–24 لم تكتمل.
- محرك Card04 اجتاز بروفة DB-02 الصناعية؛ المصالحة التاريخية تظل غير مثبتة وتمنع Card28. استمر في عقود Card05 المستقلة ببيانات V3 صناعية، ولا تخمّن أو تتصل بـV2/Ubuntu.
- عند نقطة Card25 السابقة كان تحقق MADAR-V3-DELIVERY 421/421 و229/229؛ تحقق 427/427 و232/232 المذكور في سجل Card05 الأول كان قبل tenant hardening وإعادة بناء installer. الحزمة تظل جزئية بسبب Card04 والاعتماديات والأجهزة وبوابات §13؛ لا stage/commit/push أو deployment/cutover.

## Card25 — Windows + Android diagnostics slices — 2026-12-15
- Windows slice موثقة في `evidence/card25-diagnostics-2026-12-15.json`: diagnostics 6/6، كتابة مؤقتة فعلية ومنع overwrite، source/packaged smoke PASS، وinstaller unsigned. نافذة Windows الأصلية لم تُجرّب تفاعليًا.
- Android slice الجديدة موثقة في `evidence/android-card25-diagnostics-2026-12-15.json`: rep/admin report allowlist، review checkbox، path/secret redaction، preview ثم حفظ يدوي بـSAF، بلا مرفقات أو شبكة. 4/4 diagnostics لكل flavor، و19/19 unit لكل من rep/admin؛ debug + AndroidTest compilation + unsigned release variants PASS.
- Mobile Dev أكد devices=[]؛ لا runtime أو نافذة save dialog أو UI smoke للـAPK الحالي. أضيفت APKات debug بأسماء جديدة مع الحفاظ على الملفات الأقدم؛ البصمات مرفقة في تقرير Android. لا توقيع توزيع.
- Card25 لا تزال IN_PROGRESS بسبب device registration، updates/distribution، Android runtime، واعتماديات 21–24؛ أضيفت متابعة الحالة وسجل التدقيق للأدمن. شريحة محرك Card04 تقدمت بأهداف مستقلة وتصنيف الكتالوج؛ التاريخ الحقيقي وmappings لا يزالان غير متاحين.
- حزمة التسليم بعد التحديث: **421/421 ملفًا وبصمة**، مصدر **229/229** مطابق، 0 links مكسورة و0 ملفات فارغة/محظورة؛ التحقق في `evidence/delivery-validation-2026-12-15.json`.
- استكمال اللمسات المستقلة مسموح ضمن madar-v3/ و`.madar-development/` وحزمة التسليم فقط. لا Ubuntu/V2/main أو نشر/cutover أو stage/commit/push.## Card04 — hardening محرك المراجعة — 2026-12-15
- تم إصلاح lookup قواعد الجداول/كتالوج المراجعة ليتجاهل خصائص الوراثة، وحُجزت كل صفوف المعرّف المكرر بقضية منفصلة بلا import أو source map. الاختبار المركز 3/3؛ suite 159/159؛ بروفة الترحيل 3 imported ثم 3 reused؛ syntax151 وboundaries PASS.
- راجع `evidence/card04-importer-hardening-2026-12-15.json`. أعد فحص baseline والحزمة بعد نسخ الملفات المحدثة. Card04 ما زالت IN_PROGRESS لغياب snapshot تاريخي مصرح به وقرارات mappings؛ لا تستنتج المطابقة من عينة صناعية.
- حدود العمل كما هي: لا اتصال/تعديل V2 أو Ubuntu، ولا نشر أو cutover أو stage/commit/push.

## استكمال Android Card22 — 2026-12-15، انتقالات الزيارة
- `VisitTransitionPolicy` يفرض `planned → in_progress → completed` ويربط الحالات بأحداثها وأسباب الإنهاء المقبولة، ويحمي هوية الزيارة والإصدار ووقت الإغلاق. `V3Dao.transitionVisitAndOperation` يقرأ الحالة الحالية داخل transaction، يرفض stale UI أو أي انتقال غير صحيح، ثم يحفظ الزيارة والحدث المشفر معًا قبل تحديث الواجهة.
- اختبارات GPS/FSM/label **15/15 PASS لكل flavor**. `RoomInvariantTest` يشمل stale-state rejection بجانب rollback؛ AndroidTest compiled فقط. تفاصيل البناء والبصمات في `evidence/android-visit-fsm-2026-12-15.json` و`madar-v3/.artifacts/android/android-build.json`.
- أعادت Mobile Dev `devices=[]`. لم تُشغل instrumentation أو SQLCipher/GPS/UI runtime؛ لا تعتبر Card22 مكتملة. Android يظل بلا مصادقة أو API/مزامنة، وأول blocker عام Card04 لغياب snapshot/mappings تاريخية معتمدة.
- البصمات الحالية: REP test APK `B703ECFAE2C957036CFBD9C7439573157EA8C3B0E320CE35160C9A2BA6A630A0`؛ ADMIN test APK `E390E759C7B36E0BCAABD8AFDE8EEC254ABC30A74569D8F3C12CF4A9BD093C77`؛ كل منهما 12,650,109 بايت. يرفض DAO أي insert غير `planned/not_started` ويمنع upsert عام للزيارات؛ نُفذت 15/15 unit tests لكل flavor.

## استئناف والتحقق — 2026-12-15
- أُضيف اختبار collision لخادم loopback يثبت `EADDRINUSE` دون probe للمستمع الشاغل. الاختبار المركّز 3/3؛ full suite الأحدث **159/159** (كان 158/158 وقت هذه الجولة)؛ syntax **151**؛ boundaries PASS؛ source وpackaged smoke PASS؛ installer build PASS (142,068,826 bytes، SHA-256 `C63B4352A723B4BE1F07AB7734A51558C3BF2AC40B2117E6474A56F5185DF629`)؛ baseline الأحدث قيد إعادة التحقق.
- الـpackaged smoke لا يثبت auth فعليًا: الـAPI الافتراضي يرجع `AUTH_NOT_CONFIGURED` بأمان. Card21 ما زالت IN_PROGRESS. Card04 هي أول بطاقة غير مكتملة؛ لا يوجد source snapshot تاريخي مصرح به أو mappings معتمدة. Mobile Dev أظهر `devices=[]` ولا يوجد Android AVD/جهاز لاختبار SQLCipher runtime.
- وفق §12، أكمل المستقل فقط ولا تبدأ ما يعتمد على نتيجة محجوبة؛ Card24–29 تحتاج عملاء/أجهزة وتكاملات غير جاهزة. لا تختلق بيانات أو mappings. سجّل متطلبات المالك بوضوح.
- Card22 تقدم جزئي: `LocationFixQualityGate` يمنع mock/stale points، ينتظر GPS بدقة ≤15m حتى 60s ثم يختار أفضل fallback، ويعيد اكتشاف مزود الموقع. أضيفت FSM ذرية لزيارة المندوب مع رفض الشاشة stale ونص نتيجة يفصل التصريح/المتابعة. 15/15 unit tests لكل rep/admin flavor وfull Android build + AndroidTest compilation PASS؛ راجع `evidence/android-visit-fsm-2026-12-15.json`. لا runtime بسبب غياب target في Mobile Dev، و60s policy غير قابلة لضبط الأدمن بعد.
- baseline: 152/152 بصمة مطابقة. تغييرات MADAR V2 الموجودة كانت سابقة ومحفوظة؛ لا Ubuntu، لا تعديل V2، لا stage/commit/push، ولا cutover. الفرع وHEAD كما هما.
- جرى بناء المثبت واختبار النسخة المجمعة فقط، لا تشغيل installer أو تثبيت/ترقية فعلية. حزمة المراجعة خارج المستودع تضم 388 ملفًا و388 بصمة و222/222 مصدرًا مطابقًا؛ تحقّق مجددًا من `SHA256SUMS.txt` بعد آخر نسخ للوثائق.

## استكمال Windows auth — 2026-12-14
- الشريحة أضافت نموذج دخول عربي وعميل جلسة Windows مشفرًا بـElectron safeStorage. الاختبارات المركزة تغطي pending → authenticated → restore → logout بخدمة V3 صناعية محلية؛ Electron smokes تؤكد أن API الافتراضي غير المجهز يرجع `AUTH_NOT_CONFIGURED` بأمان. main يرفض listener مشغولًا ولا يثق في health غير موثق.
- `npm test -- --test-concurrency=1`: 157/157 PASS شاملًا PostgreSQL المحلي المؤقت. `check:syntax`: 147؛ `verify:boundaries`: PASS؛ source وpackaged smoke: PASS؛ build NSIS x64: PASS، unsigned؛ baseline 152/152.
- installer الحالي `madar-v3/.artifacts/windows/MADAR-V3-Setup-3.0.0-rc.0-x64.exe` (142,068,186 bytes، SHA-256 `DD3694E87CA846A51C0A93017A9362170429774E10AD0E67A016A869F08970A4`). النسخة المجمعة بعد hardening اجتازت smoke. الدليل `.madar-development/evidence/windows-auth-slice-2026-12-14.json`.
- لا تعتبر login جاهزًا فعليًا: الـAPI المملوك لبدء التطبيق الافتراضي لا يحتوي auth/database integration ويرجع `AUTH_NOT_CONFIGURED`. Card21 ما زالت IN_PROGRESS، وأول فجوة عامة Card04 لغياب snapshot/mappings معتمدة؛ Android runtime وCards المتبقية و§13 تمنع RC. أبقِ الحزمة جزئية.
- حزمة `C:\Users\Carlos.wok\Desktop\MADAR-V3-DELIVERY` تحدّثت بالمصدر والinstaller والتقارير والدليل؛ 375 ملفًا غير المانيفست/375 بصمة، 214/214 مصدر مطابق، 0 روابط نسبية مكسورة، و0 ملفات فارغة/محظورة. أُعيد توليد SHA256SUMS بعد الفحص. لا Ubuntu/V2/main أو stage/commit/push/cutover.

## Supplemental verification — 2026-12-14, packaged Electron safeStorage
- Re-ran npm run rehearse:windows:local and npm run rehearse:windows:packaged: both PASS. The packaged Electron 45.7.0 executable reopened the isolated encrypted queue profile through the native safeStorage API; its database had no plaintext SQLite header/table name, and the protected-key marker was present.
- Evidence: .madar-development/evidence/windows-safe-storage-runtime-2026-12-14.json; executable SHA-256 2B21EFAB0BC217961639896102B0E062E0AF498E971260A6542B8AE56952C4B1.
- Scope limit: the queue was empty; no installer, business workflow, Node 22 host matrix, or installed-user profile was tested. Card21 remains IN_PROGRESS.

## آخر استئناف — 2026-12-14، Android Room encryption
- آخر build PASS (2026-12-14T09:47:49.4747066Z): rep/admin debug + AndroidTest compile + unsigned release. ملفات APK الحالية تحت madar-v3/.artifacts/android/. SQLCipher 4.21.0؛ runtime instrumentation/UI ما زال BLOCKED لغياب جهاز في Mobile Dev.
- آخر build PASS: rep/admin debug + AndroidTest compile + unsigned release. أربع instrumentation methods مجمعة، لم تُشغّل؛ Mobile Dev لا يرى محاكي V3 المحلي تحت `.tools/`. لا تستخدم ADB بديلًا.
- الاختبارات الحالية: Node 155/155، syntax 145، schema 1/1، boundaries PASS، baseline 152/152. Card04 scenario review: 20 جدولًا/34 صفًا صناعيًا منقحًا، بلا إدخال أو source maps؛ التقرير evidence/card04-migration-plan-review-2026-12-14.json.
- APKات الاختبار الحالية في madar-v3/.artifacts/android/ وSQLCipher 4.21.0. Delivery mirror: 212/212 مصدر مطابق، 328/328 بصمة صحيحة، لا روابط مكسورة أو ملفات محظورة/فارغة.
- حالة عامة: Card04 أول فجوة ما زالت بلا snapshot/mappings تاريخية؛ Cards21–30/§13 ليست مكتملة. لا V2/Ubuntu/main/deploy، لا stage/commit/push/cutover. واصل المستقل فقط.

## استئناف موثق — 2026-12-14، Windows Card21 جزئية
- تثبّتت الحالة محليًا: الفرع feat/cloud-neon-vercel عند 7bf30cbe1a9601fa09958481f91f84aa589a13bc، وbaseline 152/152. لا stage/commit/push؛ لا تعدّل ملفات الجذر أو MADAR V2 أو server.
- حزمة Windows موجودة في madar-v3/.artifacts/windows/. افحص evidence/windows-card21-evidence-2026-12-14.json قبل إعادة أي smoke. Electron 45.7.0 وNSIS installer unsigned؛ electron-builder 27.0.0-alpha.17 pre-release بأثر تدقيق نظيف، ومثبت الاختبار يُشغّل من win-unpacked من دون تثبيت. Card21 ليست كاملة.
- نتيجة وقت تحديث Windows السابق: suite 154/154، syntax142، audit0، schema1/1، boundaries PASS، migration 3/3، recovery155/1292/1920/348، web UI11/0 أخطاء، baseline152/152.
- لا تعاود محاولة تنظيف %APPDATA%\MADAR V3 باستخدام shell/بديل؛ المراجعة رفضت الحذف التكراري، والملف ناتج من smoke ويحتوي بيانات اختبار مشفرة. اذكر هذا الأثر عند تسليم الحالة. جميع مرات الاختبار التالية أعادت توجيه بيانات APPDATA إلى .local-data/ ولم تعد تكتب هناك.
- استكمل أول شرط غير متحقق Card04 قدر الإمكان ضمن مصادر القراءة المسموحة، ثم بقية المراحل المستقلة تلقائيًا. Card21: أكمل واجهات/حسابات/مزامنة Windows والتنزيل/LAN/استئناف التصميم؛ Card22–30 وما يلزم لـ§13 مفتوح. لا تعلن RC ولا تقطع إلى الإنتاج.

## نقطة الاستئناف الأحدث — 2026-12-14 بعد التحقق الكامل وتحديث عينة Card12
- تحقق شامل: `npm test -- --test-concurrency=1` **150/150**؛ `test:postgres:local` PASS؛ `check:db-schema` **1/1**؛ syntax **136**؛ boundaries PASS؛ migration 3 imported ثم 3 reused بلا issues؛ recovery **155/1292/1920/348** مع cleanup؛ baseline **152/152**.
- PDF/PPTX: الحالات والتواريخ أصبحت عربية؛ عينة PDF صفحتان وPPTX يضم 7 صور ويستبعد الملاحظات الداخلية. عينات rasterized بصريًا موجودة تحت `.madar-development/evidence/report-export-current-*`. لا عينة بنك أو صورة من runtime ولا مراجعة لواجهة التطبيق.
- قاعدة `madar_v3_local`: فُحصت على loopback بقراءة الحالة والعدادات والقيود فقط. بصمة v1 غير مدعومة، 151/1208/1778/323، وصفوف report صفرية. migration CLI رفض `LOCAL_SCHEMA_MIGRATION_UNSUPPORTED` قبل backup أو كتابة؛ القاعدة لم تتغير. لا تشغّل runtime الدائم عليها.
- أحدث الخطوات المنفذة في `madar-v3/`: ترجمة الحالات/التواريخ في المستند، فحص معاينة الصور الفارغة، تحسين رمز رفض migration، ومولد دليل report صناعي.
- بعد تحديث الحزمة: استمر من البطاقات المستقلة غير المكتملة (Card04 محجوبة بغياب snapshot/mapping، ثم Cards21–31 بحسب التبعيات). لا تخترع بيانات ولا تمس V2/Ubuntu. لا cutover أو stage/commit/push.

## نقطة الاستئناف الأحدث — 2026-12-14 بعد بروفة استعادة Card26 الجزئية
- نفذ `madar-v3/scripts/rehearse-recovery-local.mjs` بروفة PostgreSQL 18.7 محلية فقط على cluster V3 المخصص `127.0.0.1:55432`. dump/restore نجح، تطابقت الأعداد `155/1292/1920/348`، واستعاد probe اصطناعي؛ التنظيف تحقق من غياب قواعد الاختبار ومجلد dump. الدليل `.madar-development/evidence/recovery-rehearsal-2026-12-14.json`.
- أضيف الأمر `npm run rehearse:recovery:local` والتوثيق `madar-v3/docs/RECOVERY-KIT.md`. هذا مكوّن تعافٍ محدود؛ Card26 غير مكتملة ولا يُدّعى استرجاع ملفات/مفاتيح/SQLite أو وجهة ثانية أو أجهزة.
- بعد التغيير: `npm test -- --test-concurrency=1` **145/145 PASS**؛ `check:syntax` **129**؛ boundaries PASS (3 مسارات/3 وجهات محجوبة)، migration rehearsal 3 imported ثم 3 reused بلا issues، baseline **152/152**.
- الاستئناف التالي: أول شرط غير محسوم يظل Card04 بسبب غياب لقطة مصدر وموافقات mapping؛ استمر في المستقل غير المحجوب. Card21–25 و27–30 وأدلة §13 لا تزال مفتوحة. لا Ubuntu/V2/main/deploy ولا stage/commit/push/cutover؛ حافظ على كل التغييرات القائمة.
- حدث محتويات التسليم بصراحة كجزئي، ثم أعد فحص بصمات SHA-256 وأكد عدم وجود ملفات بيئة/بيانات/مفاتيح أو artifacts اختبار مؤقتة.

## نقطة الاستئناف الأحدث — 2026-12-14 بعد واجهة Cards 12–13
- تمت مطابقة الخطة v2.0 §00/12/13/14 والواقع المحلي. الفرع `feat/cloud-neon-vercel`، HEAD `7bf30cbe1a9601fa09958481f91f84aa589a13bc`. احفظ كل التغييرات الموجودة تحت `madar-v2/` كما هي؛ لا اتصال بـUbuntu ولا main ولا DB أو تخزين V2، ولا stage/commit/push.
- Card12: endpoint آمن لمعاينة thumbnails، اختيار الصور، وعرض ملاحظات داخلية للأدمن ثم اختيارها اختياريًا لـPDF بعد صورة على نفس الكارت؛ تنزيل PDF/PPTX عربي وRTL مع فحص البايتات. أدلة صناعية وفحص بصري موجودان. عينة البنك/صورة runtime ومخطط local DB v2 ما زالت مفتوحة للترحيل.
- Card13: web UI لتاريخ الخدمة تعرض الجلسات والنقاط/fills والمسافة كتقدير خطي وخطًا نسبيًا مقطوعًا عند فجوة 5 دقائق؛ route proposal قراءة فقط. لا خريطة طريق أو Android foreground/background أو أجهزة.
- `npm test -- --test-concurrency=1`: **145/145 PASS**؛ schema PostgreSQL **154/1290/1917/347**؛ `check:syntax` 128 وحدة؛ boundaries PASS (3 مسارات و3 وجهات محجوبة)؛ migration rehearsal الصناعي 3 imported ثم 3 reused بلا issues؛ baseline 152/152.
- بدأنا من أول فجوة مسجلة Card04. لا لقطة V2 أو mapping تاريخي معتمد، لذلك لا تُدخل بيانات أو تخترع مطابقة. أكمل مستقلًا ما يمكن ضمن Cards21–30، وسجل الانسداد عند الحاجة؛ لا تقطع أو تنشر.
- Computer Use عبر node_repl فشل مرتين بـ`os error 267` عند بدء المساعد؛ لا screenshots. Mobile Dev أعاد `devices=[]` عند طلب AVD؛ 4173/4174 مغلقان؛ PostgreSQL اختبار pre-existing loopback 55432 PID 52392 مستمر بلا تغيير. Java/Gradle/Android SDK ليست في PATH.
- تم تحديث حزمة `MADAR-V3-DELIVERY` إلى 184 ملفًا/183 بصمة، وتضم مصدر V3 الحالي والمخططات والوثائق والتقارير. تظل **تسليمًا جزئيًا** لغياب installer/APKs/Recovery Kit/screenshots والمطابقة التاريخية. لا تنشئ ملفات فارغة لهذه المخرجات.

## نقطة الاستئناف الأحدث — 2026-12-14 بعد Cards 18–20
- التحقق الكامل: `npm test` **136/136** بلا فشل أو skip؛ PostgreSQL **154/1282/1902/343**؛ syntax **119 وحدة**؛ boundaries PASS (3 مسارات و3 وجهات محجوبة)؛ بروفة صناعية 3 imported ثم 3 reused بلا issues؛ baseline **152/152**.
- Card18: `rectangular-cut-planner.mjs` و`cut-plan-service.mjs` يقترحان قص المستطيلات فقط، ويفحصان البواقي المتاحة، ويخرجان SVG آمنًا. لا حجز أو اعتماد أو CDR أو تحقق Corel؛ `sheetStockVerified=false` صراحة.
- Card19: `sales-invoice-service.mjs` يصدر فاتورة بيع على Windows من رقم محجوز فقط، ويثبت الخصم/الضريبة في snapshot، ويطلب mappings معتمدة قبل القيد. التحصيل النقدي ينشئ treasury entry وreceipt وpayment allocations وقيد AR متوازنًا، و`GET /api/v3/sales/customers/{id}/statement` يعرض بيان العميل للأدمن المالي. الخدمة backend فقط؛ لا UI/PDF/أمر ورشة/موافقة عرض/عكس أو تسوية، ومراجعة المحاسبة لازمة.
- Card20: `work-order-service.mjs` يقبل queued ويقفل المسؤول على عامل واحد، ويدير segments للمؤقت واستلام/إنهاء مراحل النطاق، ويرفض إنهاء الطلب مع مؤقت شغال أو مراحل ناقصة. العامل يرسل مصروفًا إضافيًا للمراجعة؛ الأدمن يسجل التسليم؛ list API يعرض وصف/كمية وكود/اسم الخامة وأبعادًا allowlisted فقط، واختبار سعر داخل JSON يؤكد عدم التسرب. لا Windows UI أو إدارة assignment/quote approval أو اعتماد المصروف، ولا اختبار مرئي.
- تغييرات المخطط أضافت حقول خصم واستحقاق بالفاتورة، قيد اتساق الإجمالي، وخففت responsible employee ليبدأ الأمر دون تعيين؛ العدّ الحالي 154/1282/1902/343. لا تعدل `MADAR-V3-MASTER-PLAN.md`.
- الخطوة التالية: أكمل ما يمكن من Cards 04–15 المفتوحة (أولها 04 بلا snapshot/mapping معتمد) ثم تطبيق Windows Card21؛ تابع بقية المستقلات مع احترام الاعتماديات. قبل إعلان RC يلزم الفحص المرئي وبقية Card20/21–30 وأدلة الأجهزة الفعلية والمراجعة النهائية و§13–14. لا تحدث مجلد التسليم القديم حتى يتولد package كامل وصادق.
- الموانع/الحدود: لا snapshot V2 أو mapping تاريخي معتمد؛ Computer Use فشل `os error 267` دون screenshot؛ لا scanner معتمد أو Java/Android/Room/Keystore أو أجهزة فعلية؛ عداد Offline لا يقاوم restore لنسخة SQLite أقدم. قاعدة `madar_v3_local` أقدم ولم تُفتح/تُرحّل. API/Web لا يستمعان؛ PostgreSQL اختبار محلي `127.0.0.1:55432` ظل قائمًا كما وُجد.
- لا Ubuntu أو V2 أو `system/` أو main أو إعداد نشر/cutover. لا stage/commit/push. كل كود جديد تحت `madar-v3/` والمتابعة في `.madar-development/` مع بقاء تغييرات V2 كما وُجدت.

## نقطة تحقق سابقة — 2026-12-14 بعد العداد المحلي لـNUM-01
- تم استكمال شريحة Card 07: API upload/download قابل للاستكمال، staging مشفر، `file_links` وصلاحيات كيان الزيارة/الكارت، soft-delete للرابط، restore preview وتقرير integrity. Windows DPAPI موصول في `api:local:db` بمفتاحين مشتقين منفصلين. الكود والاختبارات والوثيقة في `madar-v3/` فقط.
- Card 08 وNUM-01: الاختبار يشغل API حقيقيًا على `127.0.0.1:4174` ويستخدم TCP loopback من queue worker؛ إذا كان المنفذ مشغولًا يتخطى من غير الاتصال بالعملية الموجودة. أضيفت خدمة backend لحجز أرقام سنوية غير متداخلة لجهاز Windows أدمن معتمد، واستهلاك الرقم كـreserved وإلغاؤه دون إعادة استخدامه. محليًا، تثبيت range واستهلاك الرقم وإضافة أمر `invoice.number.consume` يحدثون داخل معاملة SQLite واحدة؛ replay يحافظ على الرقم، وفشل إدراج الأمر يتراجع عن cursor والحجز.
- تحقق كامل وقتها: `npm test` 105/105، syntax 89، schema 150/1204/1770/323، boundaries PASS، migration rehearsal 3 imported ثم 3 reused، baseline 152/152. معاينة الويب المؤقتة اتقفلت وحُذف سكربتها؛ لا حساب أدمن دائم أو password.
- استئناف التنفيذ: أول عائق متبقٍ في Card 04 هو غياب V2 source snapshot وقرارات mappings؛ لا تخمين. أكمل بقية المتطلبات المستقلة تلقائيًا. الملفات تحتاج scan/UI، وAndroid Room/Keystore/device وscreenshots بلا دليل. NUM-01 ما زال دون خدمة إنشاء فاتورة، والعداد داخل SQLite لا يقاوم restore/reinstall/سحب الجهاز. أداة المتصفح فشلت للمرة الثالثة قبل فتحه (`os error 267`). لا تعتبر 07/08 مكتملتين. لا RC أو حزمة نهائية حتى الآن.
- الحماية ما زالت فعالة: لا Ubuntu/V2/system/main أو deployment، ولا stage/commit/push أو cutover. لا توسع خارج `madar-v3/` والكود المحلي في `.madar-development/`؛ preserve all pre-existing V2 work.

## نقطة تحقق سابقة — 2026-12-14 قبل Card 07
- تحققنا من الجذر والفرع وHEAD الأصلي `7bf30cbe1a9601fa09958481f91f84aa589a13bc`؛ لا commit أو stage أو push. بصمات 152 مسارًا سابقًا تطابق، والتغييرات الجديدة محصورة في `madar-v3/` و`.madar-development/`. لم نعدل أي ملف من MADAR V2 أو نتصل بخادم.
- Card 05: خدمة/API/واجهة لمراجعة التعارضات وطلبات الاعتماد؛ القرار يعيد فحص الصلاحية داخل المعاملة ويحدّث conflict/approval/operation/receipt/pull/audit. دمج الموقع يقتصر على مواقع العميل نفسه؛ الاعتماد القديم يقفل stale بعد savepoint ولا ينفذ جزئيًا.
- Card 06: واجهة إدارة حسابات وأجهزة وسجل نشاط منقح. صلاحيات `users.manage` و`conflicts.manage` و`approvals.manage`; bootstrap الحالي 3 أدوار و12 صلاحية و12 grant للأدمن.
- Card 09/10: shell الويب يعرض التعارضات وسجل النشاط؛ تاريخ كود/موقع الماكينة أصبح له service/API/واجهة ضمن allowlist. لا مراجعة مرئية حتى الآن.
- اختبارات آخر مجموعة: `npm test` 90/90؛ syntax 77؛ boundaries PASS؛ بروفة الترحيل PASS 3 imported ثم 3 reused؛ baseline 152/152. bootstrap موجود ولا حساب أدمن منشأ. smoke التشغيل loopback/root/RTL/CSP/setupRequired=true PASS، والسيرفر أُوقف.
- مهارة المتصفح فشلت ثلاث مرات قبل التحكم بسبب خطأ بدء helper `os error 267`; أُغلقت المعاينة المؤقتة وحُذف سكربتها. سجّل ذلك كحاجز فحص مرئي، واستمر في الاختبارات/التطوير الممكن.
- اقرأ CURRENT-STATE وPROGRESS وبطاقات §§ 04–10 عند الاستئناف. تبعية البيانات التاريخية ممنوعة التخمين؛ لا تبدأ تحويل تاريخي بلا snapshot وقواعد معتمدة. استمر تلقائيًا في البطاقات المستقلة. لا تنشئ أو تضع كلمة مرور أدمن في DB الدائمة، لا تعدّل الخطة الرئيسية أو الحزمة الجزئية بعد.

## المرجع والحماية
- المرجع الثابت: `MADAR-V3-MASTER-PLAN.md` v2.0. HEAD الأصلي `7bf30cbe1a9601fa09958481f91f84aa589a13bc` والفرع المحلي `feat/cloud-neon-vercel`؛ لا commit أو stage أو push.
- لا دخول أو كتابة على Ubuntu، ولا تشغيل لاختبارات V2 أو `system/` أو تطبيقات الجذر. لا تعديل لـ`madar-v2/` أو قواعده أو التخزين أو إعداداته أو `main`. كل كود جديد في `madar-v3/` والمتابعة في `.madar-development/`.
- `verify-baseline.mjs` أكد أن بصمات 152 مسارًا سابقًا ما زالت مطابقة. حافظ على التغييرات السابقة كما هي.

## الحالة الحالية
- PostgreSQL 18.7 المحلي للتكامل فقط على `127.0.0.1:55432`. `npm run test:postgres:local` ينشئ قاعدة عشوائية ويحذفها بعد الفحص. يوجد bootstrap وAPI محلي اختياري مع `--with-local-db`، لكن لا API server دائم.
- schema الحالي 150 جدولًا و1204 أعمدة و1770 constraint و323 index؛ `files_hash_size_idx` فريد لضمان dedupe، و`issued_numbers_entity_once_idx` يمنع أكثر من رقم للكيان. تشمل الإضافات `auth_login_attempts` و`sync_pull_events` وإسقاط نوع `SMALLINT` للعملاء المحليين.
- 00–03 VERIFIED ضمن الأدلة؛ 04 IN_PROGRESS لأن قواعد الاستيراد الفعلية ما زالت fixture clients/machines/employees، وباقي المطابقات تحتاج مراجعة؛ 05/06/07/08/10/11/14/15 جزئية؛ 09 و12–13 و16–31 لم تنفذ.
- payroll: إعداد snapshot من salary history المعتمد والحركات الشهرية، توقف البيانات الناقصة/القرار اليدوي، اعتماد يطبق أقساط السلف ويثبت journal؛ دفعات جزئية. خزنة: إيراد نقدي ومصروف بمركز وفئة وتحويل من/إلى الحساب الرئيسي عبر clearing؛ CIB يسجل في البنك أو الخزنة ويوزع القروش حتميًا على ماكينات عليها زيارة/أمر/كارت مكتمل. كلها أوامر في سجل V3 الثابت وتُختبر على بيانات مصطنعة.
- أضيف `db/design/SOURCE-REVIEW-CATALOG.json`: 1889 تعريف حقل و168 اسم جدول من مصدرين ساكنين. 165 جدولًا بلا قاعدة معتمدة يظهر كـREVIEW_TABLE؛ اختُبر عدم استيراده أو كشف قيم الصفوف وإعادة issue بلا ازدواج.
- نتائج الجولة السابقة قبل إضافة الملفات وواجهاتها: `npm test` 72/72، `check:syntax` 58 وحدة، `verify:boundaries` PASS (3 مسارات و3 وجهات محجوبة)، baseline 152/152. نتائج الاختبارات الأحدث موجودة في قسم Card 07 أعلى الملف وفي TEST-RESULTS.
- بطاقة 09 بدأت: web shell عربية RTL على origin API، دخول، قائمة الدليل، theme، بحث/فلاتر وصفحات وأوامر الهوية. تحتاج runtime DB/bootstrap، اختبار متصفح وصور فعلية، dashboard ومسودات/تبويبات وباقي الأقسام. بطاقة 10 جزئية: CRUD/قراءة الدليل وسجل تغيرات code/site مغطاة في PGlite وPostgreSQL؛ لا UI visual أو reader لتاريخ الهوية. بطاقة 11 جزئية.
- معاينة browser تعذرت: أداة `node_repl` فشلت مرتين قبل تشغيل المتصفح برسالة `failed to start helper: The directory name is invalid. (os error 267)`. API local على `127.0.0.1:4174` بدأ للاختبار ثم أُوقف؛ لم تُدخل بيانات دخول ولم يبق server شغالًا.
- المرحلة التالية: شغّل معاينة مرئية بعد إصلاح computer-use helper، وابدأ runtime DB/bootstrap محلي صريح مع إعداد أول admin آمن، ثم وسّع 09/10 دون تعريض الاتصال خارج loopback. أكمل بعدها 05 snapshots و07 روابط/رفع/scan؛ لا توسّع mapping في 04 بالتخمين. راجع `PROGRESS.md` و`KNOWN-ISSUES.md`.

## حدود مثبتة أو مفتوحة
- لا بيانات مصدر أو أسرار أو ملفات حقيقية فُتحت. 1268 قرار حقل و36 split و23 archive قيد المراجعة؛ لا يمكن ادعاء ترحيل تاريخ V2.
- Java غير متاحة في PATH ولا جهاز Android اختُبر. Windows DPAPI لمفتاح الملفات اختُبر فعليًا؛ Android Room/Keystore ما زالا مفتوحين. طابور SQLite اختُبر على Node 24 فقط.
- لا واجهات أعمال مكتملة أو تقارير مالية أو مخزن/عهدة مكتملين. API local DB option موجود؛ لا account admin مُنشأ في قاعدة V3. المرفقات أصبحت متصلة بالفهرس والـAPI ضمن حدود Card 07؛ لا scanner/approval workflow أو UI أو دعم هاتف. تفاصيل محاسبة الخصومات ومراكز الأقسام تحتاج مراجعة قبل تشغيل حقيقي.
- `C:\Users\Carlos.wok\Desktop\MADAR-V3-DELIVERY` يحتوي حزمة جزئية قديمة؛ manifest 61 ملفًا و60 بصمة غير محدث بعد توسعة المصدر. لا installer/APK/Recovery Kit/screenshots، ولا تُسمه RC جاهزًا.

## تعليمات الاستمرار
- لا تعِد إنشاء/استرجاع ملفات V2، ولا تشغل سكربتات أو أوامر في V2 أو system.
- لا تستخدم `git checkout/reset/clean/stash` أو stage شامل، ولا تتصل بخدمة خارجية.
- بعد كل مجموعة: اختبارات V3 المحددة، syntax، boundary، baseline، وتحديث ملفات التتبع بأرقام حقيقية. لا تكتب VERIFIED لمتطلب ما لم يكتمل نطاق قبوله.
- لا تعديل للخطة الرئيسية أو إعدادات النشر. لا production cutover.

## مذكرة الاستئناف الأحدث — 2026-12-14
اكتملت جولة إعادة التحقق المرئي والاختبارات وتجهيز الحزمة الجزئية. حزمة `C:\Users\Carlos.wok\Desktop\MADAR-V3-DELIVERY` تضم 255 ملفًا/254 بصمة سليمة، source 165/165 مطابق، 11 لقطة، 0 روابط نسبية مكسورة و0 ملفات فارغة/محظورة. نتائج suite 150/150 وبقية الفحوص موثقة في `TEST-RESULTS.md` و`evidence/validation-summary-2026-12-14.json`. أول شرط غير مكتمل Card04؛ لا source snapshot أو mappings معتمدة. Cards21–30 و§13 لا تزال غير مكتملة. لا Ubuntu/V2/main أو stage/commit/push/cutover.

## أحدث استئناف — 2026-12-14، Android ونتائج الاختبار
- نقطة الاستئناف: أول شرط غير مكتمل هو Card04؛ لا snapshot تاريخي أو mappings مصرح/معتمد. أكمل الأجزاء المستقلة حسب التبعيات ولا تنتظر موافقة بين المراحل. لا اتصال Ubuntu/V2 ولا cutover.
- أُضيف Android rep/admin debug/test داخل madar-v3/apps/android. آخر build: APK للمندوب والإدارة، وrelease غير موقع غير موزع. Instrumentation 2/2 PASS وsmoke emulator API36 PASS بلقطات نظيفة بإعداد 1GB. Android API/المصادقة/المزامنة/خريطة الإدارة واختبار الهاتف غير متاحة بعد؛ Cards22–23 IN_PROGRESS.
- نتيجة تاريخية من checkpoint سابق: Node suite 154/154، syntax143، schema-draft1/1، boundaries PASS، migration3/3، baseline152/152؛ أحدث suite 155/155 موثق في TEST-RESULTS.md.
- أعد مزامنة MADAR-V3-DELIVERY من مصدر madar-v3 فقط دون بيانات build أو مفاتيح. أرفق APKات debug كأدلة اختبار صريحة، صور Android، تقارير JSON، أحدث سجلات التقدم والاختبار، وحدّث SHA256SUMS. افحص الروابط والبصمات بعد ذلك.
- لا تحذف أثر smoke السابق في %APPDATA%\MADAR V3؛ طلب التنظيف التكراري رُفض آليًا. البيانات synthetic فقط. لا stage/commit/push أو تعديل خارج قائمة الكتابة المسموحة.

## حالة التسليم بعد تحديث Android — 2026-12-14
- 313 ملفًا في الحزمة غير SHA256SUMS.txt؛ manifest 313 بصمة؛ 208 ملف مصدر يطابق madar-v3 بايتًا ببايت.
- نتيجة تاريخية قبل إضافة اختبار Card04: 154/154 في 131,949.5ms؛ الأحدث 155/155 في evidence/card04-migration-plan-review-2026-12-14.json.
- استمر من أول شرط Card04 ثم بقية الميزات المستقلة؛ وجود APKات debug لا يعني أن Cards22–23 مكتملة.



</details>
