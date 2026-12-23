# نَسَق | NASEQ — الخادم (Backend API)

خادم متجر **نَسَق** للملابس والأحذية والإكسسوارات. يقدّم واجهة REST بصيغة JSON للمتجر على الويب ([naseq-web](https://github.com/YOUR_GITHUB_USERNAME/naseq-web)) ولتطبيق الجوال ([naseq-mobile](https://github.com/YOUR_GITHUB_USERNAME/naseq-mobile)) وللوحة الإدارة. فيه أدوار وصلاحيات، ودخول برمز البريد، وتحقق ثنائي (TOTP) للإدارة، وطلبات بمخزون محجوز، ودفع بإشعارات موقّعة، وعشرة ضوابط أمان مختبرة.

| المتجر (Netlify) | مشهد الأحذية | صفحة المنتج |
|---|---|---|
| ![](docs/screenshots/web-01-home.png) | ![](docs/screenshots/web-03-shoes-scene.png) | ![](docs/screenshots/web-04-product.png) |


## اللغات
الواجهة البرمجية تعيد المحتوى ورسائل الأخطاء بلغة ترويسة `Accept-Language` (`ar` افتراضيًا، `tr`، `en`) دون أي تغيير في قاعدة البيانات. التفاصيل في [`docs/I18N.md`](docs/I18N.md).
## التقنيات

| الجزء | الاختيار |
|---|---|
| التشغيل | **Node.js 22.13+**، **Express 4** |
| قاعدة البيانات | **SQLite** المدمجة في Node (`node:sqlite`) بنمط WAL، وترحيلات تلقائية في `server/db.js` |
| التصميم العلائقي الكامل | **PostgreSQL**: `db/naseq_database.sql` (25 جدولًا، 3NF، مشغّلات، دالة، عروض، استعلامات تحليلية) |
| الصور | `sharp`: إعادة ترميز WebP/AVIF، وحذف بيانات EXIF، ورفض غير الصور |
| الأمان | scrypt، وTOTP (RFC 6238)، وCSRF مرتبط بالجلسة، وفحص Origin، وCORS بقائمة سماح، وتحديد معدل، وCSP، وHSTS، وسجل تدقيق |
| التوثيق | `openapi.yaml` (OpenAPI 3.1) + [`docs/API.md`](docs/API.md) |
| الاختبارات | `node:test`: 32 اختبار قبول وأمان وAPI ونشر |
| النشر | `Dockerfile` + `render.yaml` (Render) + `Procfile` (Railway) |

## التشغيل محليًا خطوة بخطوة

```bash
git clone https://github.com/YOUR_GITHUB_USERNAME/naseq-backend.git
cd naseq-backend
npm install
cp .env.example .env          # قيم العرض جاهزة، لا تحتاج تعديلًا محليًا
npm run seed                  # بيانات العرض: 16 منتجًا وصورها والحسابات (قرابة دقيقة)
npm start                     # http://localhost:3000
```

- `http://localhost:3000/api/health` → `{"ok":true,...}`
- `http://localhost:3000/api/products?category=shoes&limit=4`
- واجهة المتجر ولوحة الإدارة: انسخ [naseq-web](https://github.com/YOUR_GITHUB_USERNAME/naseq-web) **بجانب** هذا المجلد (`../naseq-web`)، فيخدمها الخادم تلقائيًا على `http://localhost:3000` و`/admin/login`.

```bash
npm test                      # كل الاختبارات
npm run scan:secrets          # فحص الأسرار
npm run audit:deps            # فحص ثغرات المكتبات
```

## الحسابات التجريبية (نسخة العرض المحلية فقط)

| الحساب | البريد | كلمة المرور | الصلاحيات |
|---|---|---|---|
| المالك | `owner@naseq.demo` | `Naseq@Owner2026` | كل شيء |
| موظف الطلبات | `staff@naseq.demo` | `Naseq@Staff2026` | الطلبات والشحن فقط |
| موظف الكتالوج | `catalog@naseq.demo` | `Naseq@Catalog2026` | المنتجات والمعارض |
| عميل | `sara@example.com` | دخول برمز يظهر في «صندوق بريد العرض» | — |

النسخة المستضافة على الإنترنت **لا تقبل** هذه الكلمات: تأخذ كلمات مرور خاصة من `DEMO_*_PASSWORD` (مع `DEMO_PUBLIC=1`). والتشغيل التجاري يرفض حسابات العرض كليًا.

## متغيرات البيئة (`.env.example`)

| المتغير | الوظيفة |
|---|---|
| `APP_ENV` | `demo` (العرض) أو `production` (التجاري: يرفض الإقلاع بأسرار ضعيفة) |
| `PORT`، `PUBLIC_URL` | المنفذ والرابط العام |
| `DB_PATH`، `MEDIA_DIR` | قاعدة SQLite ومجلد الصور |
| `SESSION_SECRET`، `OTP_PEPPER`، `PAYMENT_WEBHOOK_SECRET`، `BACKUP_KEY` | أسرار (32+ حرفًا عشوائيًا في التجاري) |
| `SMTP_URL`، `MAIL_FROM` | البريد (إلزامي في التجاري) |
| `TRUST_PROXY` | عدد الوكلاء أمام التطبيق (1 خلف Render، و2 مع وكيل Netlify) |
| `ALLOWED_ORIGINS` | نطاقات الواجهة المسموح لها باستدعاء `/api` (CORS بالكوكيز) |
| `ADMIN_ORIGINS` | نطاقات لوحة الإدارة عبر الوكيل (لا CORS للإدارة أبدًا) |
| `CROSS_SITE_COOKIES` | `1` لوضع الواجهة المباشر بلا وكيل (يتطلب Secure) |
| `COOKIE_SECURE` | كوكيز Secure خارج التجاري |
| `STATIC_DIR` | مجلد الواجهة، أو `none` لخادم API فقط |
| `DEMO_PUBLIC`، `DEMO_OWNER_PASSWORD`… | نسخة عرض مستضافة بكلمات مرور خاصة |

## الواجهة البرمجية

كل المسارات تحت `/api`. المرجع الكامل في [`docs/API.md`](docs/API.md) و[`openapi.yaml`](openapi.yaml) (افتحه في [Swagger Editor](https://editor.swagger.io)).

| مثال | الوصف |
|---|---|
| `GET /api/health` | فحص الصحة |
| `GET /api/categories` | الأقسام وعدد منتجاتها |
| `GET /api/products?category=&q=&sort=&page=&limit=` | قائمة بترقيم وفلترة وبحث |
| `GET /api/products/{slug}` | التفاصيل: ألوان، ومقاسات، ومخزون لكل تركيبة، وصور |
| `POST /api/cart/quote` | تسعير السلة على الخادم |
| `POST /api/checkout` | طلب بمفتاح `Idempotency-Key` |
| `/api/admin/*` | لوحة الإدارة (جلسة منفصلة + صلاحيات) |

## النشر
- الخادم على Render أو Railway: [`docs/DEPLOY_BACKEND.md`](docs/DEPLOY_BACKEND.md)
- الواجهة على Netlify: [`docs/DEPLOY_WEB.md`](docs/DEPLOY_WEB.md)
- التشغيل التجاري والنسخ الاحتياطي: [`docs/OPERATIONS.md`](docs/OPERATIONS.md)

## قاعدة البيانات وSQL
[`db/`](db/): ملف `naseq_database.sql` لـ PostgreSQL مع تقرير Word ومخطط ERD وسجل التشغيل، وسكربت يعيد توليدها. الشرح في [`db/README.md`](db/README.md).

## هيكل المستودع
```
server/        app.js، config.js، db.js (الترحيلات)، routes/ (store، admin)، lib/ (الأمان، الطلبات، الكتالوج، الصور، التشفير)
scripts/       seed، create-owner، backup/restore، scan-secrets، start-hosted
tests/         acceptance، api، deploy، environments
db/            PostgreSQL: SQL + تقرير + ERD + أدوات التوليد
docs/          API، النشر، الأمان، التشغيل، دليل الإدارة، سيناريو العرض
openapi.yaml   Dockerfile   render.yaml   Procfile
```

## الأمان
تقرير الضوابط العشرة وطريقة اختبار كل منها: [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md). لا أسرار في المستودع (`npm run scan:secrets`)، والملف `.env` مستثنى من Git.

## الترخيص
جميع الحقوق محفوظة: راجع [`LICENSE`](LICENSE). تراخيص الأصول والمكتبات في [`docs/ASSETS_LICENSES.md`](docs/ASSETS_LICENSES.md).
