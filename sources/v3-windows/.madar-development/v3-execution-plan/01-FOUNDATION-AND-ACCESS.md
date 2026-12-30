# النقطة (1): البنية والتشغيل والوصول والأمان (Foundation & Access)

> **الأولوية:** P0 | **الحالة:** ✅ معتمد (كل الأسئلة محلولة)

## أسئلة منطقية مطروحة وإجاباتها المعتمدة (Recommended)

### س1: كيف يُشغّل النظام أثناء التطوير vs الإنتاج؟
- **ج:** التطوير محلياً على Windows باستخدام `system/.tools/postgresql-18.7/pgsql/bin/pg_ctl.exe` ومجلد البيانات `system/.local-data/postgres-integration` (`127.0.0.1:55432`)، وخادم الـ API (`127.0.0.1:4174`). الإنتاج والنقل النهائي على سيرفر خاص مع `Tailscale Funnel` + `Vercel Proxy` (`api/v3.mjs`) + `Vercel Blob` كـ Buffer وفق [PRODUCTION-CUTOVER-RUNBOOK.md](../PRODUCTION-CUTOVER-RUNBOOK.md).
- **إضافة مطلوبة:** إنشاء سكربت موحد `start:local` في `system/package.json` يتحقق هل PostgreSQL يعمل على `55432`، وإن لم يكن يشغّله عبر `pg_ctl` ثم يبدأ `server.mjs --start-local --with-local-db` على `madar_v3_app` لتفادي `ECONNREFUSED`.

### س2: أي قاعدة بيانات هي المعتمدة؟ وما مصير `madar_v3_local` و`madar_v3_demo`؟
- **ج:** القاعدة الوحيدة المعتمدة للتشغيل النظيف هي **`madar_v3_app`** (156 جدولاً، schema `v2`) مع حساب الأدمن الفعلي (وبيانات `seed-realistic-app-data.mjs` عند الحاجة للاختبار).
- **ممنوع:** استخدام `madar_v3_local` (schema `v1` مختلف البصمة؛ لا يُرقّى قسرياً)، أو إعادة الاعتماد على `--demo-db` (`madar_v3_demo` محذوفة).
- **ممنوع في الاختبارات:** توجيه أي اختبار آلي لقاعدة دائمة؛ الاختبارات تستخدم PGlite أو قواعد `madar_v3_it_*` مؤقتة فقط.

### س3: كيف يعمل Rate Limiting للدخول خلف `Tailscale Funnel` دون قفل النظام؟
- **المشكلة المكتشفة:** `normalizeLoginSource` في `system/apps/api/server.mjs` يقرأ `socket.remoteAddress`. مع `Tailscale Funnel` كل الطلبات تأتي من `127.0.0.1`؛ فـ 20 محاولة خاطئة من شخص واحد تغلق الدخول على الجميع!
- **القرار (Recommended):**
  1. عدم الثقة التلقائية في `X-Forwarded-For` من أي مصدر.
  2. إضافة متغير بيئة اختياري `MADAR_TRUSTED_PROXY_IPS` (افتراضياً فارغ) مع هيدر خاص/موثق من `api/v3.mjs` أو الاعتماد على `auth_login_attempts` (لكل `login_key` hash + تنظيف بعد 15 دقيقة — موجود بالفعل) إلى جانب `source` عندما يكون الطلب من بروكسي موثوق فقط.
  3. توثيق سلوك القفل لكل مستخدم مقابل لكل IP وكتابة اختبار وحدة لكلتي الحالتين.

### س4: كيف نؤمّن كود اعتماد الأجهزة (`8563`) لحين بناء OTP؟
- **المشكلة المكتشفة:** `system/apps/api/integrations.mjs` يسطّر `process.env.MADAR_DEVICE_APPROVAL_CODE || '8563'`.
- **القرار (Recommended):**
  1. إبقاء آلية الكود الثابت مؤقتاً لحين بناء نظام OTP لاحقاً.
  2. السماح بالقيمة الافتراضية `'8563'` **فقط** في وضع `MADAR_V3_MODE === 'local-test'`; أما في الإنتاج فيجب أن يفشل المسار مغلقاً (`503 AUTH_NOT_CONFIGURED`) إذا لم يُضبط `MADAR_DEVICE_APPROVAL_CODE` في `.env` بقيمة سرية قوية (>= 6 خانات).
  3. استخدام `crypto.timingSafeEqual` لمقارنة `approvalCode` و`MADAR_SYNC_SECRET` (في `api/v3.mjs` أيضاً) لمنع timing attacks.
  4. تطبيق نفس حدود المحاولات على `POST /api/v3/auth/devices/approve-by-code` ومنع اعتماد جهاز لتطبيق غير مصرح لدور المستخدم (مثلاً منع `rep` من اعتماد جهاز `web`).

### س5: كيف يعمل تفريغ `Vercel Blob` الاحتياطي (`offline buffer`)؟
- **ج:** `api/v3.mjs` يخزن حالياً فقط `POST /api/v3/sync/push` في `Vercel Blob` عند تعذر الوصول للأصل (502/timeout). يتم ضبط `MADAR_SYNC_SECRET` في Vercel ومحلياً وتشغيل `system/scripts/drain-cloud-buffer.mjs --loop` كخدمة/مهمة مجدولة عند النقل النهائي للسيرفر.
- **حالة حافة:** إذا كان `origin` يعيد `502 Bad Gateway` غير JSON (مثل Tailscale عندما يكون السيرفر مطفأً)، يجب أن يعيد `api/v3.mjs` استجابة JSON منظمة `{ error: { code: 'ORIGIN_OFFLINE', message: '...' } }` حتى لا ترى الواجهة رسالة مبهمة (`تعذر إكمال الطلب.`).

### س6: ما هي سياسة النسخ الاحتياطي والتعافي والاستمرارية؟
- **ج:** بروفة `rehearse-recovery-local.mjs` يجب أن تغطي 3 عناصر: (1) `pg_dump`/`pg_restore` لقاعدة `madar_v3_app`، (2) مخزن الملفات المشفرة `.m3f`، (3) مفاتيح `windows-dpapi` مع التحقق من تطابق SHA-256، مع نسخة ثانية خارج الجهاز (Encrypted off-site) قبل الـ Go-Live.

### س7: كيف تُدار الجلسة (Session) وRefresh والتخزين؟
- **ج:** الويب يحفظ `madar-v3-web-token` و`madar-v3-web-section` في `localStorage` ويستعيدهما عبر `GET /api/v3/auth/me` ويمسحهما عند `401` أو `logout`. تطبيق الويندوز لا يمرر bearer token للـ renderer ويحفظه في `safeStorage` داخل main process فقط.

## معايير القبول (Acceptance Criteria)
- تشغيل `npm run start:local` يرفع Postgres + API بدون أخطاء.
- `approve-by-code` يرفض الطلب في وضع الإنتاج إن غاب `MADAR_DEVICE_APPROVAL_CODE` ويستخدم `timingSafeEqual`.
- `api/v3.mjs` يعيد JSON `ORIGIN_OFFLINE` عند `502` HTML من Tailscale، ويستخدم `timingSafeEqual` لـ `MADAR_SYNC_SECRET`.
- اختبار يثبت أن `20` محاولة دخول خاطئة من مستخدم واحد عبر بروكسي موثوق لا تقفل مستخدماً آخر على `127.0.0.1`.

## تذكير Cutover (Production)
- عند الانتقال للسيرفر الخاص يجب ضبط `MADAR_V3_MODE` (وضع الإنتاج وليس `local-test`) و`MADAR_DEVICE_APPROVAL_CODE` بقيمة سرية من 6 أرقام على الأقل، و`MADAR_TRUSTED_PROXY_IPS` لعناوين البروكسي الموثوق (مثل Tailscale loopback) قبل فتح الوصول، مع `MADAR_SYNC_SECRET` و`MADAR_ORIGIN_URL` على Vercel. بدون ذلك يفشل اعتماد الأجهزة مغلقاً بـ`503 AUTH_NOT_CONFIGURED` ولا يُقبل `X-Forwarded-For` من مصدر غير موثوق.