# الواجهة البرمجية (API) — نَسَق

المرجع الآلي الكامل: [`openapi.yaml`](../openapi.yaml) (OpenAPI 3.1، مفحوص بـ Redocly). يفتح في Swagger Editor أو Redocly أو Postman (Import → OpenAPI).
اختبار `كل مسار في الخادم موثّق في openapi.yaml` يفشل إذا أُضيف مسار في الكود دون توثيقه.

## أساسيات

| البند | القيمة |
|---|---|
| العنوان | `http://localhost:3000` محليًا، أو عنوان Render/Railway بعد النشر |
| الصيغة | JSON في الطلب والاستجابة (عدا رفع الصور `multipart/form-data`) |
| المبالغ | أعداد صحيحة بالوحدة الصغرى (`39900` = 399.00). العملة: `settings.store.currency` |
| الصور | مسارات نسبية `/media/...`. الواجهة على نطاق آخر وتطبيق الجوال يضيفان عنوان الخادم قبلها |
| التخزين المؤقت | كل `/api/*` ترجع `Cache-Control: no-store`. الصور `/media` تُخزَّن 7 أيام |
| الأخطاء | `{ "error": "رسالة عربية للعرض", "code": "CODE" }` |

### الجلسة ورمز CSRF (لكل العملاء)

```
1. GET  /api/session                → { csrf, user, settings }   + كوكي جلسة HttpOnly
2. POST /api/cart/quote             ترويسة X-CSRF-Token: <csrf>
3. عند 403 و code = "CSRF"          → أعد الخطوة 1 ثم كرّر الطلب مرة واحدة
4. بعد الدخول (otp/verify)           → استخدم csrf الجديد من الاستجابة (الجلسة تُدوَّر)
```

### النطاقات وCORS

| الحالة | السلوك |
|---|---|
| الطلب من نفس نطاق الخادم | يعمل كما هو |
| الواجهة على Netlify **عبر الوكيل** (الوضع الموصى به) | المتصفح يرى نطاقًا واحدًا؛ كوكيز الطرف الأول؛ يلزم وضع نطاق Netlify في `ALLOWED_ORIGINS` (للمتجر) و`ADMIN_ORIGINS` (للوحة الإدارة) |
| الواجهة على Netlify **مباشرة** (`API_BASE_URL` = عنوان الخادم) | CORS بالكوكيز للنطاقات في `ALLOWED_ORIGINS` فقط، وكوكي المتجر `SameSite=None; Secure` بتفعيل `CROSS_SITE_COOKIES=1` |
| تطبيق الجوال | لا يرسل `Origin`؛ يعتمد على الكوكي ورمز CSRF |
| `/api/admin/*` من نطاق آخر | **لا CORS أبدًا**، وأي طلب يغيّر البيانات من `Origin` غير مسموح ← `403 ORIGIN` |
| `POST /api/payments/webhook` | بلا جلسة ولا CSRF؛ يتحقق من توقيع `Naseq-Signature` |

التفاصيل والأسباب في [DEPLOY_WEB.md](DEPLOY_WEB.md#الكوكيز-وcors-وcsrf-عند-اختلاف-النطاق).

## اللغة
أرسل `Accept-Language: ar | tr | en` (الافتراضي `ar`). المحتوى (أسماء المنتجات وأوصافها وألوانها، الأقسام، إعدادات المتجر، حالات الطلب) ورسالة `error` تُعاد بهذه اللغة، والاستجابة تحمل `Vary: Accept-Language`. القيم التي تُرسل في الطلبات لا تتغير: `sizes` و`color` في الفلتر تبقى عربية، ومعها للعرض `size_labels` في المنتج و`label` في ألوان `/api/filters`. البحث `q` يقبل الكلمات المترجمة أيضًا. التفاصيل في [`I18N.md`](I18N.md).

## رموز الأخطاء

| HTTP | `code` | المعنى | ما يفعله العميل |
|---|---|---|---|
| 400 | — | مدخلات غير صالحة (الرسالة تسمّي الحقل) | اعرض الرسالة |
| 400 | `OTP_INVALID` | رمز دخول خاطئ/منتهٍ/تجاوز 5 محاولات؛ الاستجابة تحمل `attempts_left` و`expired` | اعرض الرسالة وعدّاد المحاولات؛ اطلب رمزًا جديدًا عند الانتهاء |
| 200 | (`profile_required: true`) | بريد جديد تحقق رمزه بلا اسم/موافقة | اطلب الاسم والموافقة وأعد `verify` بالرمز نفسه |
| 409 | `RATE_JUMP` | تغيّر سعر صرف >25% دون `confirm` | اعرض التغيّر واطلب التأكيد |
| 400 | `MFA_INVALID` / `BAD_SIGNATURE` | رمز TOTP خاطئ / توقيع إشعار دفع غير صالح | — |
| 401 | `AUTH` | يلزم تسجيل الدخول | انتقل لشاشة الدخول |
| 401 | `BAD_LOGIN` | بريد أو كلمة مرور خاطئة (رسالة موحّدة) | — |
| 401 | `MFA_REQUIRED` | أكمل رمز التحقق الإضافي | — |
| 403 | `CSRF` | رمز CSRF مفقود أو قديم | أعد `GET /api/session` وكرّر |
| 403 | `ORIGIN` / `CORS` | نطاق غير مسموح | أضف النطاق في إعدادات الخادم |
| 403 | `FORBIDDEN` | صلاحية ناقصة (تُسجَّل في سجل الأمان والتدقيق) | — |
| 403 | `MFA_SETUP_REQUIRED` | التجاري يفرض TOTP قبل أي عملية إدارية | — |
| 404 | — | غير موجود (ومنه طلب عميل آخر، يُسجَّل) | — |
| 409 | `OUT_OF_STOCK` | نفدت الكمية؛ `lines` تذكر المتاح | حدّث السلة |
| 409 | — | `Idempotency-Key` استُخدم لطلب مختلف | ولّد مفتاحًا جديدًا |
| 413 | — | ملف أو جسم طلب كبير | — |
| 429 | `RATE_LIMIT` / `RESEND_COOLDOWN` / `DAILY_LIMIT` | تجاوز حد المعدل، أو 60 ث بين رمزين، أو الحد اليومي العام للرموز | انتظر؛ الرسالة عربية مفهومة |
| 502 | `MAIL_FAILED` | تعذّر إرسال الرمز (السبب يُسجَّل بلا رمز) | حاول بعد قليل |
| 503 | `MAIL_NOT_CONFIGURED` | لا مزوّد بريد مضبوط | أكمل الطلب كضيف |
| 503 | — | `/api/health` وقاعدة البيانات لا تستجيب | — |

## حدود المعدل

| المسار | الحد |
|---|---|
| كل `/api` | 600 طلب/دقيقة لكل IP |
| `POST /api/auth/otp/request` | 20/15د و40/ساعة لكل IP، 5/15د و8/ساعة لكل بريد، و60 ث بين طلبين لنفس البريد، وحد يومي عام `MAIL_DAILY_CAP` (80) |
| `POST /api/auth/otp/verify` | 30/15د و60/ساعة لكل IP، و5 محاولات لكل رمز |
| `POST /api/admin/login` | 10/15د لكل IP، 5/15د لكل بريد |
| `POST /api/checkout` | 20/10د · `POST /api/cart/quote` 120/د · التتبع 60/د · الرفع 60/د |

## المسارات العامة (المتجر وتطبيق الجوال) — بلا تسجيل دخول

| الطريقة والمسار | الوصف | الطلب | الاستجابة |
|---|---|---|---|
| `GET /api/health` | فحص الصحة (بلا تحويل HTTPS) | — | `{ ok, env, db, uptime_s }` |
| `GET /api/session` | الجلسة وCSRF والإعدادات العامة | — | `{ csrf, user, settings }` |
| `GET /api/categories` | الأقسام وعدد المنتجات المنشورة | — | `[{ slug, name, sort, products }]` |
| `GET /api/home` | أحدث 8 منتجات | — | `{ latest: Product[] }` |
| `GET /api/products` | القائمة | `category`, `q`, `size`, `color`, `min`, `max`, `featured=1`, `sort=new\|price_asc\|price_desc`, `page` (≤500), `limit` (≤48) | `{ items, total, page, pages, limit }` |
| `GET /api/products/{slug}` | التفاصيل | — | `Product + description, size_guide, model3d_url, variants[]` |
| `GET /api/filters` | خيارات الفلترة | `category` | `{ sizes, colors, price: {min,max} }` |
| `GET /api/gallery/{category}` | منتجات مشهد القسم | — | `{ items, scene }` |
| `POST /api/cart/quote` | تسعير على الخادم | `{ items: [{variant_id, qty}], zone_id? }` | `{ lines, subtotal, shipping, total, currency, zone, zones }` |
| `POST /api/checkout` | إنشاء طلب | ترويسة `Idempotency-Key` (16–80) + `{ name, email, phone, zone_id, payment_method: cod\|test, address: {city, district, street, notes?}, items }` | `201 { number, track_token, status, replayed, next }` |
| `GET /api/orders/track/{token}` | تتبع طلب ضيف | — | `Order` |
| `POST /api/auth/otp/request` | رمز دخول بالبريد | `{ email }` | `{ ok, expires_in: 600, resend_after: 45 }` |
| `POST /api/auth/otp/verify` | التحقق | `{ email, code }` | `{ ok, csrf }` |
| `POST /api/auth/logout` | خروج | — | `{ ok }` |
| `GET /api/dev/mailbox` | صندوق بريد العرض (العرض فقط) | `email` | رسائل |

### مثال: قائمة منتجات (استجابة فعلية من نسخة العرض، مختصرة)

```http
GET /api/products?category=clothing&limit=1
```
```json
{
  "items": [{
    "id": 6, "slug": "light-bomber-jacket", "name": "جاكيت بومبر خفيف",
    "subtitle": "نايلون مطفي ببطانة ناعمة", "category": "clothing", "type": "bomber",
    "price": 39900, "compare_price": null, "featured": true,
    "colors": [{ "id": 14, "name": "أسود", "hex": "#191918", "price": null, "in_stock": true },
               { "id": 15, "name": "عنابي", "hex": "#69323E", "price": null, "in_stock": true }],
    "sizes": ["S", "M", "L", "XL"], "in_stock": true,
    "image": { "id": 27, "color_id": 14, "role": "alone", "url_lg": "/media/demo/light-bomber-jacket-1-alone-lg.webp",
               "url_sm": "/media/demo/light-bomber-jacket-1-alone-sm.webp", "width": 1000, "height": 1250, "illustrative": 1 },
    "media": ["…"], "has3d": false
  }],
  "total": 6, "page": 1, "pages": 6, "limit": 1
}
```

### مثال: تفاصيل منتج — المخزون لكل لون × مقاس

```json
{
  "slug": "light-bomber-jacket", "price": 39900,
  "size_guide": "S: صدر ٩٦–١٠٠ سم | M: ١٠٢–١٠٦ | …",
  "variants": [
    { "id": 53, "color_id": 14, "size": "S", "sku": "BMB-061-1", "stock": 0 },
    { "id": 54, "color_id": 14, "size": "M", "sku": "BMB-061-2", "stock": 6 }
  ]
}
```
المقاس غير المتاح للون المختار = `stock: 0` أو لا يوجد `variant` لتلك التركيبة.

### مثال: خطأ

```json
HTTP/1.1 400
{ "error": "قيمة «العدد» يجب أن تكون عددًا صحيحًا بين 1 و48." }
```

### ما لا تكشفه المسارات العامة
لا تعيد هذه المسارات: مصدر الصور وترخيصها، المسودات والمؤرشفة، بيانات المستخدمين، كلمات المرور/أسرار TOTP، مفاتيح Idempotency، بريد وهاتف أصحاب الطلبات الأخرى. اختبار `تفاصيل المنتج… بدون بيانات إدارية` يفحص ذلك.

## حساب العميل — جلسة عميل

| المسار | الوصف |
|---|---|
| `GET /api/account/orders` | طلباته فقط (الشرط `user_id` داخل الاستعلام) |
| `GET /api/account/orders/{number}` | طلب واحد له؛ طلب غيره = 404 ويُسجَّل `order_access_denied` |
| `PUT /api/account/profile` | `{ name, phone }` |

## الدفع

| المسار | الوصف |
|---|---|
| `POST /api/payments/webhook` | إشعار المزوّد: `Naseq-Signature: t=<unix>,v1=<HMAC-SHA256(t.body)>` بمهلة 5 دقائق، مطابقة المبلغ والعملة، ومعرّف الحدث فريد. النتيجة `processed / duplicate / amount_mismatch / unknown_intent` |
| `GET/POST /api/pay/test/{intent}` | صفحة الدفع التجريبي — نسخة العرض فقط (404 في التجاري) |

## لوحة الإدارة — `/api/admin/*`

جلسة إدارة منفصلة (كوكي `SameSite=Strict`)، وكل عملية تفحص الدور والصلاحية على الخادم. في التشغيل التجاري لا تعمل أي عملية قبل تفعيل TOTP.

| الصلاحية | المسارات |
|---|---|
| (بلا دخول) | `GET status` → `{ signed_in, mfa_pending }` دائمًا 200 |
| (أي مدير/موظف) | `POST login`, `POST mfa/verify`, `POST logout`, `GET me`, `POST mfa/setup`, `POST mfa/enable`, `POST password`, `GET overview`, `GET categories`, `GET sizes`, `POST uploads` |
| `products` | `GET/POST products`, `GET/PUT products/{id}`, `POST products/{id}/status`, `POST products/{id}/media`, `POST products/{id}/media-order`, `PATCH/DELETE media/{id}`, `POST/DELETE products/{id}/model` |
| `galleries` | `GET galleries`, `PUT galleries/{category}`, `PUT home` |
| `orders` | `GET orders`, `GET/PATCH orders/{id}` (الانتقالات المسموحة فقط؛ «تم الشحن» يتطلب رقم تتبع) |
| `settings` | `GET settings`, `PUT settings/{store,brand,contact,policies,shipping}` |
| `payments` | `PUT settings/payments` |
| `audit` | `GET audit` |
| المالك فقط | `GET/POST users`, `PATCH users/{id}` |

مثال (موظف الطلبات يحاول تعديل منتج):
```http
PUT /api/admin/products/6        → 403 { "error": "ليست لديك صلاحية لتنفيذ هذه العملية.", "code": "FORBIDDEN" }
```
ويظهر في سجل التدقيق `permission_denied` باسم الموظف.

## تجربة سريعة بـ curl

```bash
B=http://localhost:3000
curl -s $B/api/health
curl -s "$B/api/products?category=shoes&limit=2&sort=price_asc"
# جلسة + CSRF + تسعير
CSRF=$(curl -s -c /tmp/j $B/api/session | node -pe 'JSON.parse(require("fs").readFileSync(0)).csrf')
curl -s -b /tmp/j -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' \
  -d '{"items":[{"variant_id":5,"qty":1}],"zone_id":"istanbul"}' $B/api/cart/quote
```
