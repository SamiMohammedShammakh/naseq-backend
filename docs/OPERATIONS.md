# دليل التشغيل والنشر — نَسَق

## 1. البيئات

| | نسخة العرض (`APP_ENV=demo`) | التشغيل التجاري (`APP_ENV=production`) |
|---|---|---|
| قاعدة البيانات | `data/demo.db` | `data/naseq.db` (يرفض الإقلاع إن كان الاسم يحتوي demo) |
| الوسائط | `data/demo-media/` | `data/media/` |
| البريد | «صندوق بريد العرض» داخل الواجهة | SMTP فعلي (إلزامي) |
| الدفع التجريبي | متاح | معطّل على الخادم مهما كانت الإعدادات |
| حسابات العرض (`is_demo`) | تعمل | مرفوضة عند الدخول |
| بيانات العرض `npm run seed` | متاحة | يرفض العمل |
| الأسرار | قيم عرض | يرفض الإقلاع بقيم العرض أو بأقل من 32 حرفًا |
| HTTPS | اختياري | إجباري (تحويل 301 + HSTS + كوكيز `__Host-` و`Secure`) |
| التحقق الإضافي للإدارة | اختياري | إجباري لكل مالك وموظف |

استخدم خادمًا (أو على الأقل مجلدًا وملف `.env`) منفصلًا لكل بيئة. لا تنسخ قاعدة بيانات العرض إلى التجاري.

## 2. تجهيز متجر تجاري

```bash
git clone <المستودع> naseq && cd naseq
npm ci --omit=dev
cp .env.example .env
```
عدّل `.env`:
```ini
APP_ENV=production
PUBLIC_URL=https://shop.example.com
DB_PATH=./data/naseq.db
MEDIA_DIR=./data/media
SESSION_SECRET=<64 حرفًا عشوائيًا>
OTP_PEPPER=<64 حرفًا عشوائيًا>
PAYMENT_WEBHOOK_SECRET=<من مزوّد الدفع>
BACKUP_KEY=<64 حرفًا — احفظه خارج الخادم>
MAIL_PROVIDER=resend
RESEND_API_KEY=<من Resend — في البيئة فقط>
MAIL_FROM="اسم المتجر <no-reply@mail.shop.example.com>"
MAIL_DAILY_CAP=80
RATES_API_KEY=<اختياري: التحديث التلقائي لأسعار الصرف>
TRUST_PROXY=1
```
ولّد القيم العشوائية: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
الأفضل وضع الأسرار في مدير أسرار الاستضافة (متغيرات بيئة) بدل الملف، وألا يُرفع `.env` إلى Git (مستثنى في `.gitignore`).

```bash
OWNER_EMAIL=owner@shop.com OWNER_PASSWORD='كلمة-مرور-طويلة' npm run create-owner
npm start
```
ثم ادخل `/admin/login`، فعّل التحقق الإضافي (إجباري)، وأكمل: إعدادات المتجر ← الهوية ← الشحن ← الدفع ← المنتجات ← المعارض.

### تشغيل دائم (systemd)
```ini
[Service]
WorkingDirectory=/srv/naseq
ExecStart=/usr/bin/node --no-warnings=ExperimentalWarning server/index.js
Restart=always
User=naseq
EnvironmentFile=/etc/naseq.env
```

### Nginx أمام التطبيق (HTTPS)
```nginx
server {
  listen 443 ssl http2;
  server_name shop.example.com;
  ssl_certificate     /etc/letsencrypt/live/shop.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/shop.example.com/privkey.pem;
  client_max_body_size 25m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
server { listen 80; server_name shop.example.com; return 301 https://$host$request_uri; }
```
مع `TRUST_PROXY=1` يقرأ التطبيق عنوان الزائر الصحيح (لتحديد المعدل والسجلات).

**ملاحظة توسّع:** SQLite مع WAL يكفي لمحل واحد على خادم واحد. تحديد المعدل محفوظ في الذاكرة؛ عند التشغيل على أكثر من نسخة، انقله إلى Redis أو إلى الوكيل.

## 3. النسخ الاحتياطي والاستعادة

```bash
npm run backup                       # → backups/naseq-production-<التاريخ>.naseqbak (مشفّر AES-256-GCM)
npm run restore -- backups/<ملف> /tmp/restore-check   # يستعيد في مجلد منفصل ويتحقق
```
النسخة تحتوي لقطة متسقة من قاعدة البيانات (`VACUUM INTO`) وكل الوسائط، مع بصمة SHA-256 لكل جزء. الاستعادة ترفض الكتابة فوق بيانات التشغيل الحالية، وتتحقق من: فك التشفير، البصمات، `PRAGMA integrity_check`، عدد السجلات، ووجود كل ملف صورة مذكور في قاعدة البيانات.

**جدولة مقترحة** (cron يومي + نسخ الملف خارج الخادم):
```cron
15 3 * * * cd /srv/naseq && npm run backup -- --out /srv/backups && rclone copy /srv/backups remote:naseq-backups
```

**نتيجة تجربة الاستعادة (2026-12-01، نسخة العرض):**
```json
{ "integrity": "ok", "counts": { "products": 16, "variants": 135, "orders": 7, "users": 5, "media": 76, "audit_log": 2 }, "missing_media_files": 0, "ok": true }
```
وتجربة الاستعادة بمفتاح خاطئ: رُفضت برسالة «تعذّر فك التشفير».

**للاستعادة الفعلية:** أوقف الخدمة، انسخ `naseq.db` والمجلد `media` من مجلد الاستعادة إلى مسارات `DB_PATH` و`MEDIA_DIR`، ثم شغّل الخدمة.

## 4. الدفع

البنية جاهزة: الطلب يُنشأ بحالة «بانتظار الدفع» ويحجز المخزون، ثم يصل إشعار موقّع من المزوّد إلى `POST /api/payments/webhook`. الخادم:
1. يتحقق من التوقيع (HMAC-SHA256 على `timestamp.body`، صلاحية 5 دقائق).
2. يطابق معرّف العملية والمبلغ والعملة مع الطلب.
3. يسجّل معرّف الحدث (فريد) فلا يعالج الإشعار نفسه مرتين.
4. عند النجاح: «مؤكد/مدفوع». عند الفشل أو الإلغاء: يُلغى الطلب ويعود المخزون. الطلبات غير المدفوعة تُلغى تلقائيًا بعد 30 دقيقة.

**المزوّد التجاري لم يُربط بعد** — يُختار بعد تحديد بلد التاجر وعملته (أمثلة شائعة في السعودية والخليج: Moyasar، Tap، HyperPay، Stripe حيث يتوفر). الربط = محوّل صغير في `server/lib/orders.js` ينشئ عملية الدفع عند المزوّد ويحوّل إشعاره إلى صيغة الحدث أعلاه (نفس مسار التحقق). اختبر قبل التفعيل: النجاح، الرفض، الإلغاء، تكرار الإشعار، إشعار بمبلغ مختلف (كلها مغطاة باختبارات للمزوّد التجريبي).

**ما يحتاجه التاجر لتفعيل الدفع:** سجل تجاري ساري، حساب بنكي باسم المنشأة (IBAN)، هوية المفوّض، رابط المتجر وسياساته منشورة (الاسترجاع والخصوصية والتواصل)، فتح حساب لدى المزوّد واجتياز التحقق، ثم مفاتيح API الحية وسر الإشعارات (توضع في إعدادات الخادم فقط).

## 5. الشحن

مناطق الشحن ورسومها والشحن المجاني فوق مبلغ معيّن تُدار من «إعدادات المتجر». رقم التتبع وشركة الشحن يُدخلان يدويًا من شاشة الطلب ويظهران للعميل.
**ما يحتاجه التاجر للشحن الفعلي:** عقد مع شركة شحن تركية (مثل Yurtiçi Kargo أو Aras Kargo أو MNG Kargo أو PTT Kargo أو HepsiJet، أو منصة تجميع)، مع مراجعة قوالب روابط التتبع في `public/js/shared/carriers.js`، عنوان الاستلام، سياسة الدفع عند الاستلام لدى الشركة إن فُعّل، ومفاتيح API إن أراد إنشاء البوالص آليًا (تكامل اختياري لاحق).

## 6. البريد
**الدخول في الإنتاج يتطلب مزوّد بريد مضبوطًا.** رموز الدخول والتسجيل تُرسل فعليًا عبر Resend (الأساسي)، أو Brevo، أو SMTP (احتياطي). بلا مزوّد بمفتاحه يرفض الخادم الإقلاع في التشغيل التجاري، ولا يرجع أبدًا إلى «صندوق بريد العرض». الإعداد الكامل (الحساب، والنطاق، وSPF وDKIM وDMARC، والمفتاح في Render، والتجربة) في [EMAIL_SETUP.md](EMAIL_SETUP.md).

- الحد اليومي العام `MAIL_DAILY_CAP` (80 افتراضيًا، لأن خطة Resend المجانية 100 رسالة يوميًا): عند بلوغه يرى العميل رسالة مفهومة، ويُسجَّل `otp_daily_cap_reached` في التدقيق.
- فشل الإرسال يظهر في سجل الأمان (`mail_failed`) مع سبب عام (مثل `http_403`)، بلا رمز ولا محتوى.
- أسعار الصرف يدوية من «الإدارة › أسعار الصرف». حدّث الأسعار الابتدائية قبل الإطلاق (انظر [CURRENCY.md](CURRENCY.md)).

## 7. قائمة ما قبل الإطلاق
- [ ] `APP_ENV=production` وأسرار قوية في مدير الأسرار
- [ ] HTTPS يعمل و`PUBLIC_URL` يبدأ بـ https
- [ ] مالك حقيقي أُنشئ بـ `create-owner` وفعّل التحقق الإضافي
- [ ] SMTP مجرّب (طلب رمز دخول حقيقي)
- [ ] مزوّد الدفع مربوط ومختبر بالحالات الخمس
- [ ] مناطق الشحن والسياسات (الشحن، الاسترجاع، الخصوصية) محدثة ومراجعة قانونيًا
- [ ] منتجات حقيقية بصور مصرّح بها ودليل مقاسات
- [ ] `npm test` و`npm run scan:secrets` و`npm run audit:deps` ناجحة
- [ ] نسخة احتياطية مجدولة + تجربة استعادة ناجحة
- [ ] **رحلة طلب كاملة ناجحة في البيئة النهائية بدفع وشحن فعليين** (معيار الجاهزية التجارية)
