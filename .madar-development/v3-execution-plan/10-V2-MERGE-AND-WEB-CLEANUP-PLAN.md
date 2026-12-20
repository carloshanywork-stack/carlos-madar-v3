# الخطة الشاملة (10): تنظيف MADAR V3 وإلغاء Windows/Android + دمج ميزات V2 في نظام ويب موحّد

> **الحالة:** ✅ جاهزة للتنفيذ الفوري (`M1 → M4`)
> **النطاق:** بيئة اختبارية معزولة تماماً داخل `C:\Users\Carlos.wok\Desktop\carlos-madar-v3` فقط.
> **ممنوع تماماً:** لمس أي ملف أو مستودع أو قاعدة بيانات خارج `carlos-madar-v3`، أو رفع مجلد `carlos-madar/` الخام إلى GitHub.

---

## 1. الهدف والمعمارية النهائية المستهدفة

تحويل المشروع إلى **تطبيق ويب واحد نظيف وخفيف وسريع** يجمع كل مزايا `MADAR V2` (الموجودة في `carlos-madar/madar-v2/`) فوق بنية `MADAR V3` الحالية (`system/` على الكوميت `17cbaff`):

- **الواجهة:** `system/apps/web/` — Vanilla JS/CSS بنظام `Calm ERP`، **9 Hubs بدون Scrollbar**، أرقام إنجليزية (`0-9`)، وضعان (فاتح/داكن)، موبايل (`390px`)، وCSP صارم (`script-src 'self'; style-src 'self'`).
- **الخادم:** `system/apps/api/server.mjs` + `integrations.mjs` + بروكسي Vercel (`api/v3.mjs` و`vercel.json`).
- **قاعدة البيانات:** `PostgreSQL 18.7` (`madar_v3_app`) للتشغيل، و`PGlite` / قواعد مؤقتة للاختبارات المعزولة.
- **التخزين المشفر:** `v3_local_encrypted` + `windows-dpapi-file-key-provider.mjs` + `windows-defender-amsi-scanner.mjs` (تبع السيرفر — **لا تُحذف**).
- **المستودع:** **`.git` واحد فقط** في الجذر (`carlos-madar-v3\.git`).
- **المحذوف نهائياً:** تطبيق Windows (`Electron`), تطبيق Android (`APK`/`SDK`/`Gradle`/`JDK17`), مجلد `carlos-madar/` (بما فيه `carlos-madar/.git` و`dist/` و`.apk` وV1)، والمجلدات المكررة غير المستخدمة في `_archive/`.

---

## 2. الأدوات والتبعيات المتاحة واللازمة للـ Agent

### أدوات النظام والتشغيل (Windows PowerShell 5.1)
- **مهم:** Shell هو **Windows PowerShell 5.1** (لا تستخدم `&&` أو `||` أو `rm -rf` أو `grep`؛ استخدم `;` و`if ($?)` و`Remove-Item -Recurse -Force` و`Select-String`).
- **Node.js >= 22** و`npm` (لتشغيل `check:syntax` و`verify:boundaries` و`check:db-schema` و`npm test` و`start:local`).
- **Git** (لإدارة الكوميتات و`git status` و`git diff` و`git push origin main`).
- **PostgreSQL 18.7 المحلي:** `system/.tools/postgresql-18.7/pgsql/bin/` (`pg_ctl.exe`, `postgres.exe`, `pg_dump.exe`, `pg_restore.exe`) — **يجب الاحتفاظ به**.
- **Playwright + Chromium المحلي:** `system/.tools/playwright-browsers/` — **يجب الاحتفاظ به** (يُستخدم في تصدير PDF وفي فحص Playwright E2E الشامل).

### حزم npm المعتمدة الموجودة في `system/package.json`
| الحزمة | الاستخدام | ملاحظة |
|---|---|---|
| `@electric-sql/pglite` | اختبارات DB/Migrations معزولة في الذاكرة | لا تمس قاعدة دائمة |
| `pg` | الاتصال بـ PostgreSQL 18.7 | للتشغيل والاختبارات التكاملية |
| `jszip` | إنشاء ملفات Excel (`.xlsx`) و**قراءة/إنشاء ZIP وDOCX** | البديل الآمن عن حزمة `xlsx` |
| `sharp` | تدوير وتصغير وضغط الصور في الذاكرة (`800px / JPEG 75`) | لا يعدّل بايتات `.m3f` الأصلية |
| `pptxgenjs` | توليد تقارير `CIB PPTX` 16:9 مع `Machine Index` | استبعاد الملاحظات الداخلية |
| `playwright` | توليد PDF عربي + اختبارات E2E البصرية والوظيفية | يستخدم `.tools/playwright-browsers/` |
| `sql.js` | مراجعة إن كان لا يزال مستخدماً خارج طابور Windows | احذفه من `package.json` فقط إن لم يوجد له import |

**ممنوع إضافة حزم بها ثغرات أو خارج الحاجة** (مثل `xlsx`، أو `better-sqlite3`، أو مكتبات CDN خارجية). لتوليد `DOCX` يمكن بناء OpenXML النظيف باستخدام **`jszip`** (بدون إضافة حزم ثقيلة)، ولقراءة CSV/XLSX البسيطة للاستيراد يمكن استخدام parser آمن أو `jszip` لقراءة `.xlsx`!

---

## 3. قائمة الملفات المحمية (ممنوع حذفها أو كسرها)

1. `system/src/files/windows-dpapi-file-key-provider.mjs` ← **يستورده `server.mjs` و`rehearse-recovery-local.mjs`**.
2. `system/src/files/windows-defender-amsi-scanner.mjs` ← **يستورده `server.mjs` و`rehearse-web-ui-local.mjs`**.
3. `system/src/workshop/pricing-calculator.mjs` ← **محرك `madar-v3-pricing-1` المقفول** (ممنوع إضافة تكلفة ساعة ماكينة/كهرباء، `actualCost` بـ `physicalPercent` دائماً).
4. `system/src/workshop/packaging-calculator.mjs` و`system/src/finance/offcut-service.mjs`.
5. `system/docs/PAYROLL-RULES.md` و`system/src/payroll/calculator.mjs` (30 يوم، أنصاف أيام، `÷ 60`، `÷ 270`).
6. `system/.tools/postgresql-18.7/` و`system/.tools/playwright-browsers/`.
7. `system/.local-data/postgres-integration/` و`system/.local-data/private-file-key.dpapi` (إن وُجدا).
8. `carlos-madar-v3/.git/` (الـ `.git` الرئيسي الوحيد!).
9. **قاعدة `WEB_ASSETS`:** أي `import` نسبي جديد في `system/apps/web/assets/app.mjs` يجب تسجيله في `WEB_ASSETS` داخل `system/apps/api/server.mjs` ونسخه داخل `system/scripts/build-vercel-preview.mjs`.
10. **الـ CSP والأرقام الإنجليزية:** ممنوع inline `<script>` / `style=""` / CDN خارجي، وكل الأرقام والتواريخ بـ `0-9` (`en-US` / `ar-EG-u-nu-latn` مع `dir="ltr"` للأكواد والتواريخ والإحداثيات والدرجات `90°`).

---

## 4. التفاصيل الكاملة للمراحل الأربع (`M1 → M4`)

### الشريحة M1 — إزالة تطبيقَي Windows وAndroid/APK بأمان + فتح الورشة على الويب

#### أ. قائمة الحذف الدقيقة (تحقق من عدم وجود أي import قبل حذف كل ملف)
- `system/apps/windows/`
- `system/apps/android/`
- `system/.artifacts/android/`
- `system/.artifacts/windows/`
- `system/.tools/android-sdk/`
- `system/.tools/android-cli-unpack/`
- `system/.tools/gradle-8.14.8/`
- `system/.tools/gradle-user-home/`
- `system/.tools/jdk17/`
- `system/.tools/jdk17-unpack/`
- `system/.local-data/android-avd/`, `android-tmp/`, `android-user/`, `gradle-user/`, `java-user/`
- سكربتات من `system/scripts/`:
  - `build-android-local.ps1`
  - `test-android-local.ps1`
  - `smoke-android-local.ps1`
  - `rehearse-windows-electron-local.mjs`
  - `generate-windows-icon.mjs`
- ملفات العميل فقط (ابحث بـ `Select-String` في كامل `system/` قبل الحذف):
  - `system/src/auth/windows-session-client.mjs` و`system/test/auth/windows-session-client.test.mjs`
  - `system/src/sync/electron-safe-storage-key-provider.mjs` و`system/test/sync/electron-safe-storage-key-provider.test.mjs`
  - راجع `system/src/sync/encrypted-sqlite-queue.mjs` و`sql.js` — احذفهما فقط إن لم يبقَ لهما أي مستخدم!

#### ب. تعديلات الكود الإلزامية في M1
1. **`system/package.json`:**
   - إزالة حقول `main` و`build` و`devDependencies.electron` و`devDependencies.electron-builder`.
   - إزالة سكربتات `start:windows`, `generate:windows-icon`, `rehearse:windows:local`, `rehearse:windows:packaged`, `build:windows`, `build:android:local`, `test:android:local`, `smoke:android:local`.
   - مراجعة `overrides` (`tar`, `image-size`) إن لم تعد مطلوبة.
2. **`system/src/workshop/work-order-service.mjs` (سطر 6):**
   - تغيير:
     ```js
     const WORKER_APPS = new Set(['windows']);
     ```
     إلى:
     ```js
     const WORKER_APPS = new Set(['web', 'windows']);
     ```
   - *(مهم جداً: بدونه لن يتمكن موظف الورشة `operations` من العمل من المتصفح!)*
   - تحديث أو إضافة اختبار يؤكد أن موظف `operations` بـ `appCode: 'web'` ينفّذ أوامر الورشة بنجاح **مع بقاء الحجب المالي الكامل (`403` وZero-Price)**.
3. **التحقق من `system/scripts/check-syntax.mjs` و`verify-boundaries.mjs` و`system/apps/web/assets/`:** التأكد من عدم وجود أي مرجع مكسور إلى `apps/windows` أو `apps/android`.
4. **تحديث `.madar-development/v3-execution-plan/00-MASTER-PLAN.md`:** وضع علامة «ملغى / خارج النطاق» على `08` و`09`.

#### ج. بوابة قبول M1
- `npm run check:syntax` (PASS)
- `npm run verify:boundaries` (PASS)
- `npm run check:db-schema` (PASS)
- `npm test` (PASS — 100%)
- كوميت: `chore(cleanup): remove Windows Electron and Android/APK apps and enable web for workshop workers` ← `git push origin main`.

---

### الشريحة M2 — دمج نواقص الصيانة والتقارير من `carlos-madar/madar-v2/` إلى `system/`

المصدر المرجعي (للقراءة فقط): `carlos-madar/madar-v2/server/modules/maintenance/` و`carlos-madar/madar-v2/client/src/modules/maintenance/`.

#### أ. الميزات المطلوب نقلها بمنطق V3 النظيف
1. **محرك مجلدات الرحلة (`trip-folder.js`, `photo-routing.js`, `sorting.js`):**
   - إنشاء `system/src/maintenance/trip-folder-service.mjs` يدعم:
     - رفع أرشيف `ZIP` (مع حماية ضد zip-slip / symlinks / حدود حجم وعدد ملفات، وقراءة آمنة عبر `jszip`).
     - تطبيع الأسماء العربية (الألف/الياء/التاء المربوطة/المسافات) لمطابقة الماكينات النشطة داخل **منطقة الأمر فقط** (`client_id` isolated).
     - تصنيف `before/after` بالترتيب: مجلدات فرعية ← بادئات أسماء الملفات ← وقت `EXIF` ← وقت اسم الملف ← `mtime` (والتعادلات في `before`).
     - حفظ المجلدات غير المطابقة في جدول **`maintenance_unmatched_folders`** (Additive Migration) ليراجعها الأدمن ويربطها يدوياً بماكينة متبقية في خطوة واحدة.
     - تخزين الصور الناتجة مشفرة داخل `v3_local_encrypted` (بدون كتابة صور مكشوفة في مجلد عام!).
2. **ملاحظات وتحليل المناطق وتاريخها (`area-notes.js`, `note-history.js`, `analysis.js`):**
   - إنشاء `system/src/maintenance/area-analysis-service.mjs` + عرض تبويب/بطاقة داخل `الصيانة الميدانية`.
3. **تقرير Word (`DOCX`) + فاصل الشهر في `PPTX` + الملاحظات العامة المرقّمة (`963b594`):**
   - **قاعدة خصوصية صارمة:** أضف عموداً جديداً **`public_note TEXT`** على `maintenance_cards` (Additive Migration) يمثل ملاحظة عامة صالحة للعميل تُعرض مرقّمة داخل **`PPTX`** و**`DOCX`** (تطبيق ميزة `963b594`)، بينما تبقى **`detail_note` و`private_note` و`internalNotes` و`follow_ups` سرية تماماً وخارج `PPTX` و`DOCX` (`PDF` فقط)!**
   - أضف شريحة **فاصل الشهر (`archive-month divider`)** في `PPTX` عند التصدير متعدد الشهور.
   - أضف `buildMaintenanceDocx()` داخل `report-document-service.mjs` باستخدام **`jszip`** (OpenXML RTL عربي مع تدوير الصور في الذاكرة حسب `rotation_angle` وضغط `Sharp 800px / JPEG 75` وفحص `SHA-256`).
4. **استيراد الماكينات بالجملة (CSV / XLSX آمن بدون حزمة `xlsx`):**
   - معاينة قبل التطبيق (`preview`) ثم `Upsert` بكود الماكينة الثابت (`code`) مع الحفاظ على `IDs` والعلاقات، وتعطيل الصفوف الغائبة فقط عند طلب `deactivateMissing = true` (ممنوع الحذف النهائي أو `TRUNCATE`).
   - استخدام `CSV` parser نظيف أو `jszip` لقراءة XML داخل `.xlsx` دون تثبيت `xlsx`!

#### ب. بوابة قبول M2
- تحديث أرقام `schema-draft.test.mjs` و`test-postgres-local.mjs` بدقة لكل عمود/جدول/قيد/فهرس أُضيف.
- اختبارات PGlite تثبت: (1) عزل `unmatched_folders` ورفض zip-slip، (2) ظهور `public_note` مرقّماً في `PPTX` و`DOCX` مع **استبعاد** `detail_note`/`internalNotes`، (3) استيراد CSV يحدّث بالكود الثابت ولا يحذف IDs.
- واجهة الويب: كل الميزات مدمجة بسلاسة داخل الـ Hub **`الصيانة الميدانية`** دون إضافة روابط للشريط الجانبي (يبقى 9 عناصر بلا Scrollbar!).
- كوميت: `feat(maintenance): merge V2 trip-folder engine, area analysis, DOCX export, public notes, and CSV machine import` ← `git push origin main`.

---

### الشريحة M3 — دمج نواقص المخزون والورشة والمالية والخرائط

المصدر المرجعي (للقراءة فقط): `carlos-madar/madar-v2/server/modules/warehouse/`, `workshop/`, `finance/`, `supervisor/`, `rep/`.

#### أ. الميزات المطلوب نقلها
1. **المخزون والبواقي (`المخزون والمشتريات` Hub):**
   - **باركود/ملصق البواقي (`offcut-barcode.js`):** عرض كود/ملصق قابل للطباعة لكل باقٍ في المخزن الفرعي (`Offcuts`) بأبعاده (`mm`) وخامته وقيمته الدفترية.
   - **الجرد والتسوية (`stock-count.service.js` + `dimensions.js`):** جلسة جرد فعلي، حساب الفروقات (عجز/زيادة)، واعتماد التسوية بقيد/حركة مخزنية متوازنة وتدقيق في `audit_log`.
2. **الورشة (`الورشة والإنتاج` Hub):**
   - **تخطيط قص القطاعات الطولية 1D (`profile-cut-planning.service.js`):** للألمنيوم/البروفيلات/الإطارات الطولية (مكمل لـ `rectangular-cut-planner.mjs` 2D).
   - **مقارنة التكلفة المتوقعة بالفعلية (`cost-comparison.service.js`):** تقرير تحليلي لكل أمر شغل (المتوقع من اللقطة vs الفعلي من الصرف والمصروفات المعتمدة) — **دون المساس بـ `pricing-calculator.mjs`**.
   - **قوالب الشغل (`job-templates.service.js`):** حفظ واستدعاء قوالب متكررة (مثلاً: كابينة ATM قياسية، لايت بوكس مقاس X) داخل شاشة العروض/الورشة.
3. **المالية والتشغيل (`الرئيسية` / `المالية والمحاسبة` / `الإدارة والنظام`):**
   - **الأهداف الشهرية (`business-targets.service.js`):** بطاقات هدف الإيراد/التحصيل ونسبة الإنجاز في لوحة القيادة (`0-9`).
   - **مصروفات خدمات الورشة (`workshop-service-expenses.service.js`):** تسجيل مصروفات مقاولي الباطن (مثل الدهان الإلكتروستاتيك) وربطها بأمر الشغل وقيد متوازن.
   - **Webhooks اختيارية لـ `n8n` (`n8n-delivery.js`):** موقّعة بـ `HMAC-SHA256` ومعطّلة افتراضياً (`N8N_WEBHOOK_URL` غير مضبوط = no-op آمن).
4. **رادار المشرف والعهدة (`الصيانة الميدانية` / `المخزون` / `الإدارة`):**
   - **البلاطات المحلية (`offline-tiles.js` / `offline-map-packs.js`):** دعم قراءة حزم بلاطات محلية من مسار مهيّأ (`MADAR_MAP_TILES_ROOT`) داخل `/api/v3/supervisor/map/tiles/:z/:x/:y` مع بقاء fallback الشبكة النظيف (`204`) عند عدم توفرها.
   - **العهدة وبلاغات الدعم (`rep/custody.js`, `rep/support.js`):** عرض رصيد عهدة المندوبين وبلاغات الدعم وتصفيتها داخل التبويبات القائمة.

#### ب. بوابة قبول M3
- اختبارات PGlite لكل خدمة جديدة (صفر تغيير في `pricing-calculator.mjs` أو `PAYROLL-RULES.md`).
- `check:syntax` + `verify:boundaries` + `check:db-schema` + `npm test` (PASS).
- كوميت: `feat(erp): merge V2 warehouse, workshop 1D cuts, cost comparison, targets, and custody parity` ← `git push origin main`.

---

### الشريحة M4 — التنظيف النهائي + حذف `carlos-madar/` و`.git` المتداخلة + فحص E2E لكل زر وأمر

#### أ. فحص ما قبل الحذف (Safety Pre-Check)
1. ابحث داخل `carlos-madar/` و`_archive/` عن أي `.env` (بدون طباعة الأسرار) أو ملفات `.sqlite`/`.db` بحجم `> 0` أو صور عملاء حقيقية أو مستندات مالية:
   - *(مؤكد مسبقاً: `carlos-madar/madar-v2/madar.db` = `0` بايت)*.
   - **إذا وُجدت أي بيانات حقيقية غير متوقعة داخل أي مجلد: توقف وأبلغ المستخدم فوراً قبل الحذف!**
2. تأكد بـ `Select-String` أنه لا يوجد أي ملف داخل `system/` أو `api/` يستورد من `carlos-madar/` أو `_archive/`.

#### ب. الحذف الآمن والتنظيف
1. احذف مجلد `carlos-madar/` بالكامل (يشمل **`carlos-madar/.git`** و`madar-v2/` و`dist/` و`.apk` و`system/` V1 و`.playwright-mcp/`).
2. افحص محتويات `_archive/` (`v1-system`, `v2-madar`, `madar-flow`, `n8n-leftover`, `root-noise`, `madar-v3-delivery`, `audit`, `vercel.json`) واحذف المكررات غير المستخدمة.
3. تأكد بالأمر:
   ```powershell
   Get-ChildItem -Path '.' -Recurse -Force -Directory -Filter '.git' -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch 'node_modules' } | Select-Object FullName
   ```
   أن النتيجة **`.git` واحد فقط** (`C:\Users\Carlos.wok\Desktop\carlos-madar-v3\.git`).
4. تأكد من أن `system/scripts/build-vercel-preview.mjs` ينسخ كل ملفات `system/apps/web/assets/` (بما فيها أي ملف `.mjs` جديد).

#### ج. مصفوفة الفحص الشامل لكل زر وأمر (`Zero-Broken-Button Playwright E2E Audit`)
شغّل المتصفح (Playwright/Chromium) على خادم حقيقي أو معاينة محدثة واختبر **كل قسم وتبويب وزر**:

| Hub | التبويبات المطلوب فتحها واختبار أزرارها وحواراتها |
|---|---|
| 1. `الرئيسية` | بطاقات KPIs + الأهداف الشهرية + طابور القرارات + التنقل السريع |
| 2. `العملاء والمواقع` | `العملاء` · `المناطق` · `المواقع` · `الماكينات` (إضافة/بحث/تاريخ الماكينة/استيراد CSV) |
| 3. `المبيعات` | `عروض الأسعار` (حاسبة التسعير + `multiplierOverride` نصي + `ETO` + `packaging` المتعارض + `VAT/WHT`) · `الفواتير والتحصيل` (زر `تحصيل وتوزيع` + `PDF` + قائمة `المزيد ▾`) |
| 4. `الورشة والإنتاج` | `أوامر الشغل` · `قوالب القص (DXF + 1D)` · `قوالب الشغل` · `مقارنة التكلفة` · `مساحة الفني` (اختبار دخول دور **`operations` على الويب** مع التحقق من Zero-Price!) |
| 5. `المخزون والمشتريات` | `المخزون والبواقي والعُهد` (باركود البواقي + الجرد والتسوية) · `المشتريات والموردون` |
| 6. `المالية والمحاسبة` | `الخزنة` · `دفتر الأستاذ العام` · `مصروفات خدمات الورشة` |
| 7. `الصيانة الميدانية` | `دورات الصيانة` (+ مجلدات الرحلة/ZIP + تحليل المناطق) · `التقارير (PDF/PPTX/DOCX)` · `مراجعة الصور` · `رادار المشرف` (الخريطة + تبويب المراجعات والتصحيحات + `Excel`) · `GPS والمسارات` · `الأرشيف` · `أسباب الأعطال والإجراءات` (التبويبات الـ 3) |
| 8. `الموظفون والرواتب` | `الموظفون` · `الحضور والورديات` · `الرواتب والسُلف` |
| 9. `الإدارة والنظام` | `الإشعارات` (زر الجرس) · `الحسابات والأجهزة` · `صحة النظام` · `إعدادات الشركة` |

**معايير القبول الصارمة لـ M4:**
- **صفر** أخطاء Console أو Uncaught Exceptions.
- **صفر** استجابات `4xx/5xx` غير مقصودة (بما فيها الخطوط و`favicon` وجميع ملفات `.mjs`).
- **صفر** أزرار لا تستجيب أو حوارات لا تُفتح/لا تُغلق أو عناصر مقصوصة أو `[hidden]` غير مخفي.
- التحقق على المقاسات: `1440×900` (فاتح)، `1280×720` (داكن)، و`390px` (موبايل) — `Zero-Scroll Sidebar` (9 عناصر) وأرقام إنجليزية (`0-9`) بالكامل.
- أصلح أي خلل يظهر فوراً ثم أعد الاختبار.
- شغّل `npm run check:syntax` + `npm run verify:boundaries` + `npm run check:db-schema` + `npm test` (كلها PASS).
- اعمل كوميت: `chore(merge): remove redundant carlos-madar V2 copy, nested git, archives, and verify full web E2E` ← `git push origin main`.

---

## 5. التقرير النهائي المطلوب من الـ Agent بعد إنهاء `M4`
1. قائمة كل ما حُذف + المساحة الموفرة على القرص (بالميجابايت/الجيجابايت).
2. تأكيد وجود `.git` واحد فقط في الجذر ونظافة `git status`.
3. جدول الكوميتات (`M1 → M4`) بأرقام الـ SHA ونتائج الاختبارات الفعلية.
4. نتيجة فحص Playwright الشامل لكل الـ 9 Hubs وكل التبويبات والأزرار (مع لقطات شاشة حديثة).
5. أي بنود يدوية متبقية خارج الكود (مثل فتح `DXF R12` في Corel/AutoCAD، فتح `PPTX`/`DOCX` في Office، وضبط متغيرات إنتاج `Cutover`).