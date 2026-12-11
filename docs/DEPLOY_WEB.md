# نشر الواجهة على Netlify — نَسَق

المستودع `naseq-web` موقع ساكن بلا خطوة تجميع ثقيلة: `public/` (المتجر + لوحة الإدارة) وسكربت بناء صغير يولّد ثلاثة ملفات حسب عنوان الخادم.

| الملف المولَّد | الوظيفة |
|---|---|
| `dist/js/config.js` | `API_BASE` و`MEDIA_BASE` (فارغان في وضع الوكيل) |
| `dist/_redirects` | وكيل `/api/*` و`/media/*` إلى الخادم، ثم `/admin/*` و`/*` إلى صفحاتهما (الروابط العميقة) |
| `dist/_headers` | ترويسات الأمان نفسها التي يرسلها الخادم (CSP، nosniff، منع الإطار، HSTS) + تخزين مؤقت طويل للخطوط |

## قبل البدء
1. انشر الخادم أولًا ([DEPLOY_BACKEND.md](DEPLOY_BACKEND.md)) واحصل على عنوانه، مثل `https://naseq-api.onrender.com`.
2. تأكد أن `curl https://naseq-api.onrender.com/api/health` يعيد `"ok":true`.

## الخطوات
1. ارفع المستودع `naseq-web` إلى GitHub.
2. في Netlify: **Add new site → Import an existing project → GitHub** واختر `naseq-web`.
3. إعدادات البناء تُقرأ من `netlify.toml` تلقائيًا:
   - Build command: `node scripts/build.mjs`
   - Publish directory: `dist`
   - Node: 22
4. **Site configuration → Environment variables** أضف:

   | المتغير | القيمة |
   |---|---|
   | `API_BASE_URL` | `https://naseq-api.onrender.com` (أصل النطاق فقط، https، بلا `/` أخيرة) |
   | `WEB_API_MODE` | `proxy` (اتركه فارغًا = proxy) |

   البناء يفشل برسالة عربية واضحة إذا كان العنوان ناقصًا أو http أو فيه مسار.
5. **Deploy site**. سيظهر رابط مثل `https://naseq-xyz.netlify.app`. غيّر الاسم من **Site configuration → Change site name** إلى `naseq` مثلًا.
6. عد إلى إعدادات الخادم على Render وضع رابط Netlify في:
   - `ALLOWED_ORIGINS=https://naseq.netlify.app`
   - `ADMIN_ORIGINS=https://naseq.netlify.app`
   - `TRUST_PROXY=2`

   ثم أعد تشغيل الخدمة.
7. تحقق:
   ```bash
   curl https://naseq.netlify.app/api/health                  # يمر عبر الوكيل إلى الخادم
   curl -I https://naseq.netlify.app/c/clothing                # 200 + Content-Security-Policy
   curl -I https://naseq.netlify.app/admin/login               # 200 (رابط عميق)
   ```
   وافتح في المتصفح: الرئيسية، `/c/shoes`، صفحة منتج، أضف للسلة، أكمل طلبًا بالدفع عند الاستلام، وادخل `/admin/login`.

## الكوكيز وCORS وCSRF عند اختلاف النطاق

**القرار: وضع الوكيل هو الافتراضي.** Netlify يمرّر `/api/*` و`/media/*` إلى الخادم، فيرى المتصفح نطاقًا واحدًا (`naseq.netlify.app`):

| | وضع الوكيل `proxy` (افتراضي) | الوضع المباشر `direct` |
|---|---|---|
| عنوان الطلبات في المتصفح | `https://naseq.netlify.app/api/...` | `https://naseq-api.onrender.com/api/...` |
| كوكي المتجر | طرف أول، `SameSite=Lax` (كما كان) | طرف ثالث، `SameSite=None; Secure` (يتطلب `CROSS_SITE_COOKIES=1`) |
| كوكي الإدارة | طرف أول، `SameSite=Strict` (كما كان) | لوحة الإدارة تبقى عبر الوكيل بـ `Strict` |
| CORS | غير مطلوب للمتصفح | مطلوب: `ALLOWED_ORIGINS` بالكوكيز للنطاق المحدد فقط |
| Safari وحظر كوكيز الطرف الثالث | لا يتأثر | **قد يفقد الزائر السلة والدخول** في Safari وفي وضع التصفح الخاص |
| CSP | `connect-src 'self'` فقط | `'self'` + نطاق الخادم وحده |

لماذا لا يضعف الأمان:
- **CSRF**: نفس الآلية في الوضعين، أي رمز مرتبط بالجلسة في الترويسة `X-CSRF-Token`. والنطاق الغريب لا يستطيع قراءة الرمز من `/api/session` لأن CORS لا يُفتح له.
- **فحص `Origin`** (جديد): أي طلب يغيّر البيانات ويحمل `Origin` غير مسموح يُرفض بـ `403 ORIGIN` حتى مع رمز CSRF صحيح، ويُسجَّل `origin_rejected` في سجل الأمان.
- **`/api/admin`** لا يحصل على CORS أبدًا، ولا تُقبل عملياته إلا من نطاق الخادم أو من `ADMIN_ORIGINS` (الوكيل).
- `SameSite=None` لا يُفعَّل تلقائيًا. يحتاج تفعيلًا صريحًا، والخادم يرفض الإقلاع به بدون `Secure`.
- الكوكيز تبقى `HttpOnly` وبالبادئة `__Host-` في التجاري.

متى تختار الوضع المباشر؟ فقط إذا منعتك المنصة من الوكيل. الكلفة: كوكيز طرف ثالث تتعطل في بعض المتصفحات.

## الوضع المباشر (اختياري)
- Netlify: `WEB_API_MODE=direct`
- الخادم: `CROSS_SITE_COOKIES=1` مع `ALLOWED_ORIGINS=https://naseq.netlify.app` (ولوحة الإدارة: `ADMIN_ORIGINS` بنفس القيمة)
- الصور تُطلب مباشرة من الخادم؛ الخادم يرسل لها `Cross-Origin-Resource-Policy: cross-origin`.

## التجربة محليًا (كما على Netlify)
```bash
# في naseq-backend
ALLOWED_ORIGINS=http://localhost:8888 ADMIN_ORIGINS=http://localhost:8888 TRUST_PROXY=2 STATIC_DIR=none npm start
# في naseq-web
API_BASE_URL=http://127.0.0.1:3000 npm run build
npm run preview                       # http://localhost:8888 — يقرأ _redirects و_headers
python3 scripts/e2e.py --base http://localhost:8888 --shots deliverables/web-screenshots
```
`scripts/preview.mjs` محاكٍ مبسّط لـ Netlify للاختبار فقط.

## ما تم التحقق منه (2026-12-03)
| الفحص | النتيجة |
|---|---|
| `web/tests/build.test.mjs`: config و_redirects و_headers لكل وضع، ورفض الإعدادات الخاطئة | ✅ 3/3 |
| المتصفح (Chrome، 1366 و390) في **وضع الوكيل**: 5 صفحات + طلب كامل بالدفع عند الاستلام + دخول الإدارة | ✅ بلا أخطاء console ولا طلبات فاشلة. الكوكيز: `naseq_sid` Lax و`naseq_admin` Strict على نطاق الواجهة |
| المتصفح في **الوضع المباشر** (واجهة `localhost:8889`، خادم `127.0.0.1:3001`، أي موقعان مختلفان) | ✅ نفس الرحلة. الكوكيز: `__Host-naseq_sid` على نطاق الخادم `SameSite=None; Secure`، و`__Host-naseq_admin` على نطاق الواجهة `Strict` |
| النشر الفعلي على Netlify | ⏳ يحتاج حسابك |

## أعطال شائعة
| العَرَض | الحل |
|---|---|
| فشل البناء: «ضع API_BASE_URL…» | أضف المتغير في Netlify وأعد النشر (**Deploys → Trigger deploy → Clear cache and deploy**) |
| الصفحة تعمل والمنتجات لا تظهر، و`/api/health` يعطي 502 | الخادم نائم أو العنوان خاطئ: افتح عنوان Render مباشرة وانتظر دقيقة |
| «طلب من نطاق غير مسموح» عند الشراء أو الدخول | رابط Netlify (بالضبط، بلا `/`) غير موجود في `ALLOWED_ORIGINS`/`ADMIN_ORIGINS` |
| رابط مثل `/p/...` يعطي 404 | `_redirects` غير منشور: تأكد أن Publish directory = `dist` |
| غيّرت النطاق إلى نطاق خاص | حدّث `ALLOWED_ORIGINS` و`ADMIN_ORIGINS` بالنطاق الجديد |
