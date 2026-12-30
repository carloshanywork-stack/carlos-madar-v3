# دليل النقل النهائي لسيرفر التشغيل (المرحلة 5 — Card 30)

## 1. تهيئة السيرفر المحلي (Windows / Ubuntu Production)
1. التأكد من تشغيل `PostgreSQL 18.7` على `127.0.0.1:55432` وتهيئة قاعدة `madar_v3_app` (`156` جدولاً):
   ```powershell
   cd system
   npm run db:bootstrap:local
   ```
2. تشغيل الـ API المحلي على منفذ `4174`:
   ```powershell
   npm run api:local
   ```
3. إنشاء حساب الأدمن الأول عبر `POST /api/v3/setup/first-admin` أو من شاشة الإعداد الأولى في المتصفح.

## 2. ربط Tailscale Funnel و Vercel Proxy
1. تشغيل Tailscale Funnel على المنفذ `4174`:
   ```bash
   tailscale funnel --bg 4174
   ```
2. التحقق من رابط Funnel العام (مثال: `https://<machine>.ts.net`) وتجربة `GET /api/v3/health`.
3. في لوحة تحكم **Vercel** (`carlos-madar-v3`):
   - ضبط `MADAR_ORIGIN_URL` = رابط `Tailscale Funnel` (بدون `/` في النهاية).
   - ضبط `MADAR_SYNC_SECRET` = مفتاح عشوائي قوي (32+ حرف).
   - التأكد من تفعيل `BLOB_READ_WRITE_TOKEN` لمخزن `Vercel Blob (1 GB Buffer)`.
4. التحقق من حالة الوسيط عبر:
   `GET https://carlos-madar-v3.vercel.app/api/v3/cloud-buffer/status`

## 3. تفعيل التفريغ السحابي التلقائي (`drain-cloud-buffer`)
تشغيل سكربت التفريغ على السيرفر المحلي في وضع المراقبة المستمرة:
```powershell
cd system
$env:MADAR_SYNC_SECRET="<المفتاح>"
node scripts/drain-cloud-buffer.mjs --loop --interval-ms=30000
```

## 4. بروفة التعافي والقبول النهائي
- تشغيل بروفة التعافي الشاملة (PostgreSQL + المخزن المشفر + DPAPI):
  ```powershell
  npm run rehearse:recovery:local
  ```
- تشغيل التحقق الشامل قبل التسليم:
  ```powershell
  npm run check:syntax; npm run check:db-schema; npm run verify:boundaries; npm test -- --test-concurrency=1
  ```
