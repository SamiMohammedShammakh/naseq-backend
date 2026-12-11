# سجل مصادر الأصول وتراخيصها

| الأصل | المكان | المصدر | الترخيص / حق الاستخدام | ملاحظات للتسليم |
|---|---|---|---|---|
| لوحة الهوية والشعار الأصلي «نَسَق \| NASEQ» | `assets-src/naseq-identity-board.png`، `assets-src/naseq-logo-original.png` | مقدَّمة من صاحب المشروع | ملك صاحب المشروع | تُسلَّم للمشتري مع حقوق العلامة حسب الاتفاق |
| رمز N بصيغة SVG + الأيقونة | `public/brand/*.svg` | أُعيد رسمه متجهيًا من الشعار الأصلي ضمن المشروع | ملك صاحب المشروع | يُستبدل من الإعدادات لمحل آخر |
| صور المنتجات التوضيحية (76 صورة)، مشاهد الرئيسية الثلاثة، عدّة العرض الحي | تُولَّد في `data/demo-media/demo/` و`demo-upload-kit/` | رسوم أصلية بالكود: `scripts/lib/illustrations.mjs` | ملك المشروع، استخدام تجاري مسموح | موسومة «صورة توضيحية»؛ ليست منتجات حقيقية |
| النموذج ثلاثي الأبعاد للسنيكرز | `assets-src/3d/naseq-classic-sneaker.glb` | مولّد بالكود: `scripts/generate-3d-sneaker.py` (trimesh) | ملك المشروع | توضيحي؛ استبدله بنموذج مطابق للمنتج الفعلي |
| صور منتجات نسخة العرض (11 صورة لـ 7 منتجات) | `assets-src/photos/*` + `manifest.json` (المصدر والترخيص وملاحظة المطابقة لكل صورة) | **مولّدة** بـ Figma AI (gpt-image-2.5-flare) من حساب صاحب المشروع: 3 صور عارض (2026-12-03) و7 صور (2026-12-04). الأحذية والحقيبة فُرّغت خلفياتها محليًا بـ rembg (MIT) ونموذج isnet-general-use؛ اللون العنابي للحقيبة تلوين رقمي لصورة الكونياك نفسها. بطاقات الصفحة الرئيسية مركّبة من الصور نفسها | ملك صاحب المشروع | كلها `kind=ai` وتُوسم للعميل «صورة توضيحية (مولّدة)»؛ شريط «نسخة عرض تجريبية» أعلى كل صفحة |
| مقاطع الفيديو | `deliverables/videos/naseq-tr-*.mp4` | سُجّلت آليًا من المتجر نفسه (Playwright: `scenes_e2e.py --record` و`order_e2e.py --record`) | ملك المشروع | — |
| لقطات شاشة الويب | `deliverables/web-screenshots/` (المستودع naseq-web: `screenshots/`) | التُقطت آليًا من المتجر نفسه (Playwright) | ملك المشروع | تُظهر رسومًا توضيحية موسومة |
| بيانات الجوال التجريبية وصورها (76 صورة صغيرة) | `mobile/assets/mock/`، `mobile/src/api/mock/data.json` | مصدَّرة من نسخة العرض (`scripts/export-mock.mjs`) | ملك المشروع | نفس الرسوم التوضيحية أعلاه |
| أيقونة التطبيق وشاشة البدء | `mobile/assets/*.png` | مولّدة من رمز N (`public/brand/mark.svg`) | ملك صاحب المشروع | — |
| مخطط ERD وتقرير قاعدة البيانات | `deliverables/sql/` | مولّدة بالكود من `NASEQ_Database.sql` | ملك المشروع | — |
| خط Tajawal | `public/fonts/tajawal-*` | Fontsource (Google Fonts) | SIL Open Font License 1.1 | يسمح بالاستخدام التجاري والتضمين |
| خط IBM Plex Sans Arabic | `public/fonts/ibm-plex-sans-arabic-*` | Fontsource | SIL Open Font License 1.1 | — |
| model-viewer | `public/vendor/model-viewer.min.js` | Google (`@google/model-viewer` 4.4) | Apache-2.0 | يتضمن three.js (MIT) |
| Expo، React Native، React Navigation، TanStack Query، expo-image | `mobile/node_modules` | npm | MIT | تطبيق الجوال |
| خطوط Expo Google Fonts (Tajawal، IBM Plex Sans Arabic) | `mobile/node_modules/@expo-google-fonts` | Google Fonts | SIL OFL 1.1 | — |
| @expo/vector-icons (Ionicons) | `mobile/node_modules` | npm | MIT | — |
| Graphviz | `deliverables/sql/tools` | نظام | EPL | رسم ERD فقط |
| express 4، multer 2، qrcode | `node_modules` | npm | MIT | — |
| sharp | `node_modules` | npm | Apache-2.0 (libvips: LGPL-3.0 كمكتبة مرتبطة ديناميكيًا) | — |
| nodemailer | `node_modules` | npm | MIT-0 | — |

## قواعد الأصول الجديدة
1. **صور المنتجات الفعلية:** من تصوير المحل، أو من المورد مع إذن مكتوب بالاستخدام على الموقع.
2. **صور «على العارض» المولّدة** (ChatGPT Images، Adobe Firefly…): استخدم صورة القطعة الحقيقية مرجعًا، ثبّت وضعية العارض والكاميرا والإضاءة، وراجع اللون والقصّة والخامة والطول والخياطة وتفاصيل النعل قبل النشر. فعّل «صورة توضيحية» عند الرفع، وسجّل المصدر في حقلَي «المصدر» و«الترخيص» (يُخزَّنان مع كل صورة في جدول `media`). راجع شروط الأداة للاستخدام التجاري؛ Adobe Firefly يقدّم صورًا مصمَّمة للاستخدام التجاري، وشروط OpenAI تمنح المستخدم حقوق المخرجات وفق سياساتها.
3. **الخلفيات والعناصر:** Lummi وShapefest — تحقق من ترخيص كل ملف قبل الاستخدام وأضفه لهذا الجدول. Recent.design للاستلهام البصري فقط.
4. **النماذج ثلاثية الأبعاد:** Meshy أو غيره من صور يملك المتجر حقها، وراجع مطابقة النموذج للمنتج.
5. عند تسليم المشروع لمشترٍ: سلّم هذا السجل محدّثًا، واحذف أي أصل لا يمكن نقل حقه.
