# نشر الخادم (Backend) — Render أو Railway

الخادم يُنشر كـ **API فقط** (`STATIC_DIR=none` في صورة Docker). الواجهة ولوحة الإدارة تُنشران على Netlify من المستودع `naseq-web`، وتصلان للخادم عبر وكيل Netlify (راجع [DEPLOY_WEB.md](DEPLOY_WEB.md)).

## نوعان من النشر

| | نسخة عرض مستضافة (للتسليم) | تشغيل تجاري |
|---|---|---|
| `APP_ENV` | `demo` | `production` |
| البيانات | تُبنى تلقائيًا عند الإقلاع إذا كانت القاعدة فارغة (`scripts/start-hosted.mjs`) | فارغة؛ المالك يُنشأ بـ `npm run create-owner` |
| القرص | مؤقت مقبول (الخطة المجانية): تُعاد بيانات العرض بعد كل إعادة تشغيل | **قرص دائم إلزامي** (SQLite + الصور) |
| كلمات مرور الإدارة | من `DEMO_*_PASSWORD` (مع `DEMO_PUBLIC=1` يرفض الإقلاع بدونها) | كلمة مرور المالك + TOTP إجباري |
| الدفع | تجريبي + عند الاستلام | يتطلب ربط مزوّد تجاري |
| البريد | «صندوق بريد العرض» | `SMTP_URL` إلزامي |

> نسخة العرض المستضافة لا تُستخدم لبيع حقيقي: الدفع تجريبي والبيانات تُمسح.

## الطريقة 1: Render (Blueprint — الأسهل)

1. ارفع المستودع `naseq-backend` إلى GitHub.
2. في Render: **New → Blueprint** واختر المستودع. يقرأ Render الملف `render.yaml` وينشئ خدمة `naseq-api` من `Dockerfile`.
3. املأ المتغيرات التي عليها `sync: false`:

   | المتغير | القيمة |
   |---|---|
   | `PUBLIC_URL` | عنوان الخدمة، مثل `https://naseq-api.onrender.com` |
   | `ALLOWED_ORIGINS` | عنوان Netlify، مثل `https://naseq.netlify.app` |
   | `ADMIN_ORIGINS` | نفس عنوان Netlify (لتعمل لوحة الإدارة عبر الوكيل) |
   | `DEMO_OWNER_PASSWORD`، `DEMO_STAFF_PASSWORD`، `DEMO_CATALOG_PASSWORD` | كلمات مرور خاصة (12 حرفًا أو أكثر). **لا تستخدم كلمات المرور المنشورة في README** |

   `SESSION_SECRET` و`OTP_PEPPER` و`PAYMENT_WEBHOOK_SECRET` و`BACKUP_KEY` يولّدها Render تلقائيًا (`generateValue`).
4. **Apply**. أول إقلاع يستغرق نحو دقيقتين (بناء الصورة + بيانات العرض). يتابع Render المسار `/api/health`.
5. تحقق:
   ```bash
   curl https://naseq-api.onrender.com/api/health          # {"ok":true,"env":"demo","db":true,...}
   curl "https://naseq-api.onrender.com/api/products?limit=2"
   ```
6. إذا مرّت الواجهة عبر وكيل Netlify غيّر `TRUST_PROXY` إلى `2` حتى يُقرأ عنوان IP الحقيقي للزائر في تحديد المعدل والسجلات.

**ملاحظات الخطة المجانية:** الخدمة تنام بعد 15 دقيقة بلا زيارات، وأول طلب بعدها يأخذ قرابة دقيقة (إعادة بناء بيانات العرض). افتح الرابط قبل العرض بدقيقتين.

### Render بدون Blueprint (يدويًا)
New → Web Service → المستودع → Runtime: **Docker** → Health Check Path: `/api/health` → أضف نفس المتغيرات من الجدول أعلاه ومن `render.yaml`.

## الطريقة 2: Railway

1. New Project → Deploy from GitHub repo → `naseq-backend`. يكتشف Railway الـ `Dockerfile` تلقائيًا.
2. Variables: نفس متغيرات Render. ولّد الأسرار بـ:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. Settings → Networking → **Generate Domain**، ثم ضع العنوان في `PUBLIC_URL`.
4. للتشغيل التجاري أضف **Volume** مركّبًا على `/var/data`.
5. Settings → Deploy → Healthcheck Path: `/api/health`.

بدون Docker (Nixpacks): أمر البدء موجود في `Procfile` (`web: node … scripts/start-hosted.mjs`)، وNode ≥ 22.13 محدد في `package.json › engines`.

## التشغيل التجاري (عند البيع الفعلي)

1. خطة مدفوعة بقرص دائم مركّب على `/var/data` (Render: Disks، Railway: Volume).
2. المتغيرات:
   ```ini
   APP_ENV=production
   PUBLIC_URL=https://api.your-shop.com
   DB_PATH=/var/data/naseq.db
   MEDIA_DIR=/var/data/media
   TRUST_PROXY=1            # 2 مع وكيل Netlify
   ALLOWED_ORIGINS=https://your-shop.com
   ADMIN_ORIGINS=https://your-shop.com
   SMTP_URL=smtps://user:pass@smtp.provider.com:465
   MAIL_FROM="اسم المتجر <no-reply@your-shop.com>"
   SESSION_SECRET / OTP_PEPPER / PAYMENT_WEBHOOK_SECRET / BACKUP_KEY   # 32 حرفًا أو أكثر، عشوائية
   ```
   الخادم يرفض الإقلاع إذا كان أي سر ضعيفًا، أو `PUBLIC_URL` ليس https، أو `ALLOWED_ORIGINS` ليس https، أو قاعدة البيانات اسمها demo.
3. أنشئ المالك مرة واحدة من Shell المنصة:
   ```bash
   OWNER_EMAIL=you@shop.com OWNER_PASSWORD='كلمة-مرور-طويلة' npm run create-owner
   ```
4. ادخل اللوحة وفعّل TOTP (إجباري)، ثم أكمل الإعدادات.
5. النسخ الاحتياطي: `npm run backup -- --out /var/data/backups` بمهمة مجدولة (Render Cron Job / Railway Cron)، ثم انقل الملف المشفّر خارج المنصة. التفاصيل في [OPERATIONS.md](OPERATIONS.md#3-النسخ-الاحتياطي-والاستعادة).

## ما تم التحقق منه هنا وما لم يُتحقق منه

| البند | الحالة |
|---|---|
| خطوات الـ Dockerfile (تثبيت `npm ci --omit=dev` نظيف، نسخ المجلدات نفسها، `start-hosted` مع متغيرات Render) | ✅ نُفذت في مجلد نظيف: بنت بيانات العرض، و`/api/health` = 200، وكلمة مرور العرض المنشورة رُفضت، والجذر يصف الـ API |
| `docker build` الفعلي | ⚠️ لم يُنفَّذ: بيئة التطوير لا تصل إلى سجل Docker Hub لسحب `node:22-bookworm-slim`. شغّله على جهازك: `docker build -t naseq-api . && docker run -p 3000:3000 -e APP_ENV=demo naseq-api` |
| النشر على Render/Railway | ⏳ يحتاج حسابك (لا أنشئ حسابات باسمك) |
| اختبارات النشر الآلية | ✅ `tests/deploy.test.mjs`: فحص الصحة بلا تحويل، كوكي `SameSite=None; Secure` في الوضع المباشر، والإدارة `Strict`، ورفض الإعدادات الخاطئة |

## أعطال شائعة

| العَرَض | السبب والحل |
|---|---|
| `/api/health` يعمل لكن الواجهة تعطي `403 ORIGIN` | نطاق Netlify ليس في `ALLOWED_ORIGINS` (أو `ADMIN_ORIGINS` للوحة الإدارة). انتبه: بلا `/` في آخره |
| الخادم يتوقف فور الإقلاع برسالة عربية | اقرأ السجل: يذكر المتغير الناقص أو الضعيف بالاسم |
| `CROSS_SITE_COOKIES=1 يتطلب كوكيز Secure` | أضف `COOKIE_SECURE=1` (نسخة العرض) أو استخدم `APP_ENV=production` |
| كل الزوار يصيبهم حد المعدل معًا | `TRUST_PROXY` أقل من عدد الوكلاء (اجعله `2` مع وكيل Netlify) |
| اختفت المنتجات بعد إعادة النشر (تجاري) | لا يوجد قرص دائم على `/var/data` |
