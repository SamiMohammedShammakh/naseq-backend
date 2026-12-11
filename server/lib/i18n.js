// اللغات على الخادم: العربية (لغة البيانات الأصلية) والتركية والإنجليزية.
// - اللغة تُقرأ من ترويسة Accept-Language (الواجهة والتطبيق يرسلانها صراحةً: ar | tr | en) أو ?lang=.
// - المحتوى (أسماء المنتجات، الأوصاف، الألوان، الأقسام، نصوص الإعدادات) يُترجم بقاموس مفتاحه النص العربي نفسه:
//   إن عدّل المالك النص العربي ولم يضف ترجمته، يظهر النص العربي الجديد بدل ترجمة قديمة لا تطابقه.
//   ترجمات إضافية يضيفها المالك تُحفظ في إعداد «i18n» بالشكل { content: { "النص العربي": { tr, en } } }.
// - رسائل الأخطاء تُترجم في طبقة واحدة (res.json) فلا تتغير شيفرة المسارات ولا الاختبارات العربية.
// - قاعدة البيانات نفسها لم تتغير: لا أعمدة ولا جداول جديدة.
import { getSetting } from '../db.js';

export const LANGS = ['ar', 'tr', 'en'];

export function reqLang(req) {
  const q = String(req.query?.lang || '');
  if (LANGS.includes(q)) return q;
  const h = String(req.get?.('accept-language') || '').split(',')[0].trim().slice(0, 2).toLowerCase();
  return LANGS.includes(h) ? h : 'ar';
}

/* ───────── المحتوى: النص العربي ← [التركية، الإنجليزية] ───────── */
const C = {
  // الأقسام والعناوين
  'الملابس': ['Giyim', 'Clothing'],
  'الأحذية': ['Ayakkabı', 'Shoes'],
  'الإكسسوارات': ['Aksesuar', 'Accessories'],
  'نَسَق': ['NASEQ', 'NASEQ'],
  'على العارض': ['mankende', 'on the model'],
  // المنتجات التجريبية
  'تيشيرت قطني أساسي': ['Basic pamuklu tişört', 'Essential cotton tee'],
  'قطن ثقيل ٢٢٠ غرام بقصّة مريحة': ['220 g kalın pamuk, rahat kesim', 'Heavy 220 g cotton, relaxed fit'],
  'جاكيت أوفرشيرت قطني': ['Pamuklu gömlek ceket', 'Cotton overshirt jacket'],
  'تويل قطني ثقيل بجيبين بأغطية': ['Kapaklı iki cepli kalın pamuk twill', 'Heavy cotton twill with two flap pockets'],
  'معطف صوف مزدوج الأزرار': ['Kruvaze yün palto', 'Double-breasted wool coat'],
  'صوف مخلوط بستة أزرار وطول فوق الركبة': ['Altı düğmeli yün karışımı, diz üstü boy', 'Wool blend, six buttons, above-the-knee length'],
  'سنيكرز جلد كلاسيك': ['Klasik deri sneaker', 'Classic leather sneaker'],
  'جلد ناعم بكعب عنابي ونعل مخيط': ['Bordo topuklu yumuşak deri, dikişli taban', 'Soft leather, burgundy heel tab and stitched sole'],
  'لوفر جلد مصقول': ['Parlak deri loafer', 'Polished leather loafer'],
  'جلد عجل بنعل جلدي وكعب منخفض': ['Dana derisi, deri taban ve alçak topuk', 'Calf leather, leather sole and low heel'],
  'بوت تشيلسي سويدي': ['Süet Chelsea bot', 'Suede Chelsea boot'],
  'سويد ناعم وجوانب مطاطية': ['Yumuşak süet, lastikli yanlar', 'Soft suede with elastic side panels'],
  'حقيبة كتف جلدية': ['Deri çapraz çanta', 'Leather crossbody bag'],
  'جلد طبيعي بقفل ذهبي وحزام قابل للتعديل': ['Hakiki deri, altın renkli kilit ve ayarlanabilir askı', 'Genuine leather, gold clasp and adjustable strap'],
  'قطعة أساسية مصممة لتُنسَّق مع بقية تشكيلة نَسَق. الخامة مختارة للاستخدام اليومي وتحافظ على شكلها بعد الغسيل.\n**العناية:** غسيل بارد على ٣٠° وتجفيف بالهواء.': [
    'NASEQ koleksiyonunun geri kalanıyla kombinlenmek üzere tasarlanmış temel bir parça. Kumaşı günlük kullanım için seçildi ve yıkandıktan sonra formunu korur.\n**Bakım:** 30°’de soğuk yıkayın, havada kurutun.',
    'A core piece designed to pair with the rest of the NASEQ collection. The fabric is chosen for everyday wear and keeps its shape after washing.\n**Care:** Cold wash at 30° and air dry.'],
  'S: صدر ٩٦–١٠٠ سم | M: ١٠٢–١٠٦ | L: ١٠٨–١١٢ | XL: ١١٤–١١٨\nالعارض طوله ١٨٥ سم ويرتدي مقاس M.': [
    'S: göğüs 96–100 cm | M: 102–106 | L: 108–112 | XL: 114–118\nManken 185 cm boyunda ve M beden giyiyor.',
    'S: chest 96–100 cm | M: 102–106 | L: 108–112 | XL: 114–118\nThe model is 185 cm tall and wears size M.'],
  'زوج مصمم للمشي اليومي براحة، بنعل داخلي مبطّن قابل للإزالة. اختر مقاسك المعتاد.\n**العناية:** نظّف بقطعة قماش رطبة واتركه يجف بعيدًا عن الحرارة.': [
    'Gün boyu rahat yürümek için tasarlanmış, çıkarılabilir yastıklı iç tabanlı bir çift. Her zamanki bedeninizi seçin.\n**Bakım:** Nemli bir bezle silin ve ısıdan uzakta kurumaya bırakın.',
    'A pair made for comfortable everyday walking, with a removable cushioned insole. Choose your usual size.\n**Care:** Wipe with a damp cloth and let it dry away from heat.'],
  'المقاسات أوروبية: ٤٠ = ٢٥٫٥ سم | ٤١ = ٢٦ | ٤٢ = ٢٦٫٧ | ٤٣ = ٢٧٫٣ | ٤٤ = ٢٨ سم (طول القدم).': [
    'Avrupa numaraları: 40 = 25,5 cm | 41 = 26 | 42 = 26,7 | 43 = 27,3 | 44 = 28 cm (ayak uzunluğu).',
    'EU sizes: 40 = 25.5 cm | 41 = 26 | 42 = 26.7 | 43 = 27.3 | 44 = 28 cm (foot length).'],
  'تفصيلة تُكمل الإطلالة، مصنوعة بخياطة يدوية مزدوجة وحواف مصبوغة.\n**العناية:** تجنّب الماء المباشر واستخدم مرطب جلد كل بضعة أشهر.': [
    'Kombini tamamlayan bir detay; çift el dikişi ve boyalı kenarlarla üretildi.\n**Bakım:** Doğrudan sudan koruyun ve birkaç ayda bir deri bakım kremi kullanın.',
    'A finishing detail for the look, made with double hand stitching and painted edges.\n**Care:** Keep away from direct water and use a leather conditioner every few months.'],
  'الحزام: ٩٠ لخصر ٧٦–٨٤ سم | ١٠٠ لخصر ٨٥–٩٤ | ١١٠ لخصر ٩٥–١٠٤.': [
    'Kemer: 90 → bel 76–84 cm | 100 → bel 85–94 | 110 → bel 95–104.',
    'Belt: 90 for waist 76–84 cm | 100 for waist 85–94 | 110 for waist 95–104.'],
  // الألوان والمقاسات
  'عاجي': ['Fildişi', 'Ivory'],
  'زيتوني': ['Haki yeşil', 'Olive'],
  'جملي': ['Deve tüyü', 'Camel'],
  'عاجي وعنابي': ['Fildişi ve bordo', 'Ivory & burgundy'],
  'بني داكن': ['Koyu kahve', 'Dark brown'],
  'بني رملي': ['Kum kahve', 'Sand brown'],
  'كونياك': ['Konyak', 'Cognac'],
  'عنابي': ['Bordo', 'Burgundy'],
  'أسود': ['Siyah', 'Black'],
  'أبيض': ['Beyaz', 'White'],
  'مقاس واحد': ['Tek beden', 'One size'],
  // إعدادات المتجر التجريبية
  'ملابس وأحذية وإكسسوارات بنَسَق واحد': ['Giyim, ayakkabı ve aksesuar — tek bir uyum içinde', 'Clothing, shoes and accessories in one harmony'],
  'نسخة عرض تجريبية للدورة — المنتجات والأسعار ورسوم الشحن غير حقيقية، والصور مولّدة وموسومة': [
    'Kurs için demo sürüm — ürünler, fiyatlar ve kargo ücretleri gerçek değildir; görseller yapay zekâ ile üretilmiş ve işaretlenmiştir',
    'Course demo — products, prices and shipping fees are not real; images are AI-generated and labelled'],
  'إسطنبول — كاديكوي (عنوان تجريبي)': ['İstanbul — Kadıköy (demo adres)', 'Istanbul — Kadıköy (demo address)'],
  'يوميًا ١٠:٠٠ – ٢٢:٠٠ (بتوقيت تركيا)': ['Her gün 10:00 – 22:00 (Türkiye saati)', 'Daily 10:00 – 22:00 (Turkey time)'],
  'نسخة عرض: المدد والرسوم أدناه تجريبية.\nنجهّز الطلبات خلال يوم عمل واحد. التوصيل داخل إسطنبول خلال ١–٢ يوم عمل، وأنقرة وإزمير وبورصة وأنطاليا خلال ٢–٣ أيام، وبقية الولايات التركية خلال ٢–٤ أيام عمل. يصلك رقم التتبع بالبريد فور الشحن.': [
    'Demo sürüm: aşağıdaki süreler ve ücretler örnektir.\nSiparişler 1 iş günü içinde hazırlanır. İstanbul içi teslimat 1–2 iş günü; Ankara, İzmir, Bursa ve Antalya 2–3 gün; diğer iller 2–4 iş günüdür. Takip numaranız kargoya verilir verilmez e-postayla gönderilir.',
    'Demo version: the times and fees below are examples.\nOrders are prepared within one business day. Delivery takes 1–2 business days within Istanbul, 2–3 days to Ankara, Izmir, Bursa and Antalya, and 2–4 business days to other provinces. Your tracking number is emailed as soon as it ships.'],
  'نسخة عرض: يمكنك الاستبدال أو الاسترجاع خلال ١٤ يومًا من الاستلام بشرط أن تكون القطعة بحالتها الأصلية مع البطاقة. الأحذية تُعاد في علبتها. يُسترد المبلغ بطريقة الدفع نفسها.': [
    'Demo sürüm: Ürün orijinal hâlinde ve etiketiyle olmak koşuluyla, teslimden itibaren 14 gün içinde değişim veya iade yapabilirsiniz. Ayakkabılar kutusuyla iade edilir. Ücret aynı ödeme yöntemiyle iade edilir.',
    'Demo version: You can exchange or return within 14 days of delivery, provided the item is in its original condition with the tag. Shoes are returned in their box. Refunds go back to the original payment method.'],
  'نسخة عرض: نجمع الاسم والبريد والجوال والعنوان لتنفيذ الطلب فقط، ولا نبيع البيانات ولا نخزّن بيانات البطاقات. في المتجر الفعلي تُراجع هذه السياسة وفق قانون حماية البيانات الشخصية التركي (KVKK).': [
    'Demo sürüm: Adınızı, e-postanızı, telefonunuzu ve adresinizi yalnızca siparişi yerine getirmek için topluyoruz; verileri satmıyor ve kart bilgisi saklamıyoruz. Gerçek mağazada bu politika 6698 sayılı Kişisel Verilerin Korunması Kanunu’na (KVKK) göre gözden geçirilir.',
    'Demo version: We collect your name, email, phone and address only to fulfil your order; we don’t sell data or store card details. In the live store this policy is reviewed under Turkey’s Personal Data Protection Law (KVKK).'],
  'إسطنبول': ['İstanbul', 'Istanbul'],
  '١–٢ يوم عمل': ['1–2 iş günü', '1–2 business days'],
  'أنقرة وإزمير وبورصة وأنطاليا': ['Ankara, İzmir, Bursa ve Antalya', 'Ankara, Izmir, Bursa & Antalya'],
  '٢–٣ أيام عمل': ['2–3 iş günü', '2–3 business days'],
  'بقية الولايات التركية': ['Diğer iller', 'Other provinces in Turkey'],
  '٢–٤ أيام عمل': ['2–4 iş günü', '2–4 business days'],
  'معرض الملابس': ['Giyim galerisi', 'Clothing gallery'],
  'اختر قطعة وشاهدها على العارض مباشرة': ['Bir parça seçin ve anında mankende görün', 'Pick a piece and see it on the model instantly'],
  'رفّ الأحذية': ['Ayakkabı rafı', 'Shoe shelf'],
  'اختر زوجًا ليصعد إلى المنصة': ['Sahneye çıkması için bir çift seçin', 'Pick a pair to bring it up to the stage'],
  'تفاصيل تُكمل الإطلالة': ['Kombini tamamlayan detaylar', 'Details that complete the look'],
  'اختر اللون وشاهد المشهد يتغيّر معه': ['Bir renk seçin, sahne de onunla değişsin', 'Pick a colour and watch the scene change with it'],
  'تنسيقك الكامل في مكان واحد.': ['Tüm kombininiz tek bir yerde.', 'Your complete look in one place.'],
  'إطلالات كاملة بخامات دافئة': ['Sıcak kumaşlarla eksiksiz kombinler', 'Complete looks in warm fabrics'],
  'كل زوج تحت ضوئه الخاص': ['Her çift kendi ışığı altında', 'Every pair under its own light'],
  'جلد طبيعي وتفاصيل مدروسة': ['Hakiki deri ve özenli detaylar', 'Genuine leather and considered details'],
  // العملات
  'الليرة التركية': ['Türk lirası', 'Turkish lira'],
  'الدولار الأمريكي': ['ABD doları', 'US dollar'],
  'الريال السعودي': ['Suudi riyali', 'Saudi riyal'],
  'ر.س': ['SAR', 'SAR'],
};

let extraAt = 0, extra = {};
function extraContent() {
  // ترجمات يضيفها المالك (إعداد i18n) — تُقرأ مرة كل 10 ثوانٍ على الأكثر
  if (Date.now() - extraAt > 10000) { extraAt = Date.now(); try { extra = (getSetting('i18n', {}) || {}).content || {}; } catch { extra = {}; } }
  return extra;
}
export function resetContentCache() { extraAt = 0; }

/** ترجمة نص محتوى (اسم، وصف، لون…) */
export function lx(s, lang) {
  if (lang === 'ar' || typeof s !== 'string' || !s) return s;
  const key = s.trim();
  const e = extraContent()[key];
  if (e && e[lang]) return e[lang];
  const c = C[key];
  if (c) return lang === 'tr' ? c[0] : c[1];
  // وصف الصورة: «الاسم — اللون — على العارض»
  if (key.includes(' — ')) { const parts = key.split(' — '); if (parts.some((x) => C[x.trim()] || extraContent()[x.trim()])) return parts.map((x) => lx(x, lang)).join(' — '); }
  return s;
}
/** كل الترجمات المعروفة للغة (للبحث بالتركية/الإنجليزية) */
export function contentPairs(lang) {
  const out = Object.entries(C).map(([ar, v]) => [ar, lang === 'tr' ? v[0] : v[1]]);
  for (const [ar, v] of Object.entries(extraContent())) if (v?.[lang]) out.push([ar, v[lang]]);
  return out;
}

/** يترجم كل النصوص داخل كائن (الإعدادات العامة) */
export function localizeDeep(v, lang, skip = new Set(['url', 'image', 'logo_url', 'mark_url', 'mark_light_url', 'email', 'phone', 'whatsapp', 'instagram', 'id', 'code', 'category', 'wordmark', 'name_en', 'currency', 'currency_label'])) {
  if (lang === 'ar') return v;
  if (typeof v === 'string') return lx(v, lang);
  if (Array.isArray(v)) return v.map((x) => localizeDeep(x, lang, skip));
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = skip.has(k) ? x : localizeDeep(x, lang, skip); return o; }
  return v;
}

export function localizeProduct(p, lang) {
  if (lang === 'ar' || !p) return p;
  const o = { ...p, name: lx(p.name, lang), subtitle: lx(p.subtitle, lang) };
  if ('description' in p) o.description = lx(p.description, lang);
  if ('size_guide' in p) o.size_guide = lx(p.size_guide, lang);
  if (p.colors) o.colors = p.colors.map((c) => ({ ...c, name: lx(c.name, lang) }));
  const alt = (m) => (m ? { ...m, alt: lx(m.alt, lang) } : m);
  if (p.media) o.media = p.media.map(alt);
  if (p.image) o.image = alt(p.image);
  // المقاسات تبقى قيمًا (تُرسل في الطلبات والفلاتر)، مع تسمية للعرض
  if (p.sizes) o.size_labels = Object.fromEntries(p.sizes.map((s) => [s, lx(s, lang)]));
  return o;
}
export const localizeProducts = (list, lang) => (lang === 'ar' ? list : list.map((p) => localizeProduct(p, lang)));

export function localizeLines(lines, lang) {
  if (lang === 'ar') return lines;
  return lines.map((l) => ({ ...l, name: lx(l.name, lang), color: lx(l.color, lang), size_label: lx(l.size, lang) }));
}

/* ───────── رسائل الواجهة البرمجية (الأخطاء والتسميات) ───────── */
const M = {
  // حالات الطلب والدفع
  'بانتظار الدفع': ['Ödeme bekleniyor', 'Awaiting payment'],
  'مؤكد': ['Onaylandı', 'Confirmed'],
  'قيد التجهيز': ['Hazırlanıyor', 'Processing'],
  'تم الشحن': ['Kargoya verildi', 'Shipped'],
  'تم التسليم': ['Teslim edildi', 'Delivered'],
  'ملغي': ['İptal edildi', 'Cancelled'],
  'غير مدفوع': ['Ödenmedi', 'Unpaid'],
  'قيد الدفع': ['Ödeme sürüyor', 'Payment pending'],
  'مدفوع': ['Ödendi', 'Paid'],
  'فشل الدفع': ['Ödeme başarısız', 'Payment failed'],
  'مسترد': ['İade edildi', 'Refunded'],
  // أسماء الحقول (تظهر داخل «» في رسائل التحقق)
  'القسم': ['Kategori', 'Category'], 'البحث': ['Arama', 'Search'], 'المقاس': ['Beden', 'Size'], 'اللون': ['Renk', 'Colour'],
  'أقل سعر': ['En düşük fiyat', 'Minimum price'], 'أعلى سعر': ['En yüksek fiyat', 'Maximum price'], 'الصفحة': ['Sayfa', 'Page'], 'العدد': ['Adet', 'Count'],
  'المنتج': ['Ürün', 'Product'], 'الرابط': ['Bağlantı', 'Link'], 'الرمز': ['Kod', 'Code'], 'الاسم': ['Ad', 'Name'], 'النتيجة': ['Sonuç', 'Result'],
  'الكمية': ['Adet', 'Quantity'], 'مفتاح الطلب': ['Sipariş anahtarı', 'Order key'], 'المدينة': ['Şehir', 'City'], 'الحي': ['Semt', 'District'],
  'الشارع والمبنى': ['Cadde ve bina', 'Street and building'], 'ملاحظات التوصيل': ['Teslimat notları', 'Delivery notes'], 'منطقة الشحن': ['Kargo bölgesi', 'Shipping region'],
  'طريقة الدفع': ['Ödeme yöntemi', 'Payment method'], 'عملة العرض': ['Görüntüleme para birimi', 'Display currency'], 'شركة الشحن': ['Kargo firması', 'Carrier'],
  'رقم التتبع': ['Takip numarası', 'Tracking number'], 'البريد الإلكتروني': ['E-posta', 'Email'], 'رقم الجوال': ['Cep telefonu', 'Mobile number'],
  'الرابط المختصر': ['Kısa bağlantı', 'Slug'], 'كلمة المرور': ['Şifre', 'Password'], 'كلمة المرور الحالية': ['Mevcut şifre', 'Current password'],
  'كلمة المرور الجديدة': ['Yeni şifre', 'New password'], 'الفترة': ['Dönem', 'Period'], 'اسم المنتج': ['Ürün adı', 'Product name'], 'النوع': ['Tür', 'Type'],
  'الوصف المختصر': ['Kısa açıklama', 'Short description'], 'الوصف': ['Açıklama', 'Description'], 'دليل المقاسات': ['Beden rehberi', 'Size guide'],
  'السعر': ['Fiyat', 'Price'], 'السعر قبل الخصم': ['İndirimsiz fiyat', 'Price before discount'], 'الحالة': ['Durum', 'Status'], 'رمز المنتج': ['Ürün kodu', 'Product code'],
  'مصدر البيانات': ['Veri kaynağı', 'Data source'], 'رابط المصدر': ['Kaynak bağlantısı', 'Source link'], 'اسم اللون': ['Renk adı', 'Colour name'],
  'لون خلفية العرض': ['Sahne arka plan rengi', 'Stage background colour'], 'سعر اللون': ['Renk fiyatı', 'Colour price'], 'رمز المخزون SKU': ['Stok kodu (SKU)', 'Stock code (SKU)'],
  'نوع الصورة': ['Görsel türü', 'Image type'], 'مصدر الصورة': ['Görsel kaynağı', 'Image source'], 'الصورة الأصلية المرجعية': ['Referans orijinal fotoğraf', 'Reference original photo'],
  'ملاحظة المراجعة (اللون والطول والقَصّة)': ['İnceleme notu (renk, boy ve kesim)', 'Review note (colour, length and cut)'], 'وصف الصورة': ['Görsel açıklaması', 'Image description'],
  'المصدر': ['Kaynak', 'Source'], 'الترخيص': ['Lisans', 'Licence'], 'الصورة': ['Görsel', 'Image'], 'عنوان المشهد': ['Sahne başlığı', 'Scene title'],
  'وصف المشهد': ['Sahne açıklaması', 'Scene description'], 'لون الخلفية': ['Arka plan rengi', 'Background colour'], 'عنوان البطاقة': ['Kart başlığı', 'Card title'],
  'وصف البطاقة': ['Kart açıklaması', 'Card description'], 'صورة البطاقة': ['Kart görseli', 'Card image'], 'نص الترحيب': ['Karşılama metni', 'Welcome text'],
  'الغرض': ['Amaç', 'Purpose'], 'الطلب': ['Sipariş', 'Order'], 'اسم المتجر': ['Mağaza adı', 'Store name'], 'الاسم اللاتيني': ['Latin harfli ad', 'Latin name'],
  'الشعار النصي': ['Slogan', 'Tagline'], 'رمز العملة': ['Para birimi kodu', 'Currency code'], 'اسم العملة': ['Para birimi adı', 'Currency name'],
  'الخانات العشرية': ['Ondalık basamak', 'Decimal places'], 'بلد أرقام الجوال': ['Telefon numarası ülkesi', 'Phone number country'],
  'نص شريط نسخة العرض': ['Demo şeridi metni', 'Demo ribbon text'], 'الشعار': ['Logo', 'Logo'], 'الرمز الفاتح': ['Açık renkli simge', 'Light mark'],
  'اسم العلامة': ['Marka adı', 'Brand name'], 'الهاتف': ['Telefon', 'Phone'], 'واتساب': ['WhatsApp', 'WhatsApp'], 'العنوان': ['Adres', 'Address'],
  'إنستغرام': ['Instagram', 'Instagram'], 'ساعات العمل': ['Çalışma saatleri', 'Opening hours'], 'السياسة': ['Politika', 'Policy'],
  'معرّف المنطقة': ['Bölge kimliği', 'Region ID'], 'اسم المنطقة': ['Bölge adı', 'Region name'], 'رسوم الشحن': ['Kargo ücreti', 'Shipping fee'],
  'شحن مجاني فوق': ['Ücretsiz kargo sınırı', 'Free shipping over'], 'مدة التوصيل': ['Teslimat süresi', 'Delivery time'], 'مزوّد الدفع': ['Ödeme sağlayıcısı', 'Payment provider'],
  'العملة': ['Para birimi', 'Currency'], 'كلمة المرور المؤقتة': ['Geçici şifre', 'Temporary password'], 'المستخدم': ['Kullanıcı', 'User'], 'الدور': ['Rol', 'Role'],
  'اسم الصورة': ['Görsel adı', 'Image name'], 'المورد': ['Tedarikçi', 'Supplier'],
  // رسائل المتجر
  'المنتج غير موجود.': ['Ürün bulunamadı.', 'Product not found.'],
  'لم يُعثر على الطلب.': ['Sipariş bulunamadı.', 'Order not found.'],
  'الدخول بالبريد غير متاح حاليًا. حاول لاحقًا أو أكمل طلبك كضيف.': ['E-postayla giriş şu anda kullanılamıyor. Daha sonra deneyin veya misafir olarak devam edin.', 'Email sign-in isn’t available right now. Try later or check out as a guest.'],
  'انتظر قليلًا قبل طلب رمز جديد.': ['Yeni kod istemeden önce biraz bekleyin.', 'Please wait a moment before requesting a new code.'],
  'وصلنا إلى الحد اليومي لإرسال رموز الدخول. حاول مرة أخرى بعد ساعات، أو أكمل طلبك كضيف دون تسجيل دخول.': ['Günlük giriş kodu sınırına ulaşıldı. Birkaç saat sonra tekrar deneyin veya giriş yapmadan misafir olarak devam edin.', 'We’ve reached today’s limit for sign-in codes. Try again in a few hours, or check out as a guest.'],
  'تعذّر إرسال الرمز الآن. حاول مرة أخرى بعد قليل.': ['Kod şu anda gönderilemedi. Biraz sonra tekrar deneyin.', 'Couldn’t send the code right now. Try again shortly.'],
  'اطلب رمزًا جديدًا.': ['Yeni bir kod isteyin.', 'Request a new code.'],
  'انتهت صلاحية الرمز. اطلب رمزًا جديدًا.': ['Kodun süresi doldu. Yeni bir kod isteyin.', 'The code has expired. Request a new one.'],
  'تجاوزت عدد المحاولات. اطلب رمزًا جديدًا.': ['Deneme sınırını aştınız. Yeni bir kod isteyin.', 'Too many attempts. Request a new code.'],
  'هذا البريد مخصص للإدارة. ادخل من صفحة الإدارة.': ['Bu e-posta yönetim içindir. Yönetim sayfasından giriş yapın.', 'This email is for the admin panel. Sign in from the admin page.'],
  'الحساب موقوف. تواصل مع المتجر.': ['Hesap askıya alındı. Mağazayla iletişime geçin.', 'This account is suspended. Please contact the store.'],
  'أكمل اسمك ووافق على سياسة الخصوصية لإنشاء حسابك.': ['Hesabınızı oluşturmak için adınızı girin ve gizlilik politikasını kabul edin.', 'Enter your name and accept the privacy policy to create your account.'],
  'غير موجود.': ['Bulunamadı.', 'Not found.'],
  'توقيع غير صالح.': ['Geçersiz imza.', 'Invalid signature.'],
  'صيغة غير صحيحة.': ['Geçersiz biçim.', 'Invalid format.'],
  'عملية الدفع غير موجودة.': ['Ödeme işlemi bulunamadı.', 'Payment not found.'],
  'السلة فارغة.': ['Sepet boş.', 'Your bag is empty.'],
  'عدد المنتجات في الطلب كبير.': ['Siparişte çok fazla ürün var.', 'Too many items in the order.'],
  'الدفع عند الاستلام غير متاح حاليًا.': ['Kapıda ödeme şu anda kullanılamıyor.', 'Cash on delivery isn’t available right now.'],
  'الدفع التجريبي غير متاح.': ['Test ödemesi kullanılamıyor.', 'Test payment isn’t available.'],
  'تم استخدام مفتاح الطلب لبيانات مختلفة. حدّث الصفحة.': ['Sipariş anahtarı farklı veriler için kullanıldı. Sayfayı yenileyin.', 'The order key was used for different data. Refresh the page.'],
  'اختر منطقة شحن صحيحة.': ['Geçerli bir kargo bölgesi seçin.', 'Choose a valid shipping region.'],
  'بعض المنتجات لم تعد متوفرة بالكمية المطلوبة.': ['Bazı ürünler istenen miktarda artık mevcut değil.', 'Some items are no longer available in the requested quantity.'],
  'نفدت الكمية أثناء إتمام الطلب.': ['Sipariş tamamlanırken stok tükendi.', 'Stock ran out while placing the order.'],
  'الطلب غير موجود.': ['Sipariş bulunamadı.', 'Order not found.'],
  'أدخل رقم التتبع قبل تغيير الحالة إلى «تم الشحن».': ['Durumu «Kargoya verildi» yapmadan önce takip numarasını girin.', 'Enter the tracking number before changing the status to “Shipped”.'],
  'النطاق غير مسموح.': ['Bu alan adına izin verilmiyor.', 'Origin not allowed.'],
  'طلب من نطاق غير مسموح.': ['İzin verilmeyen bir alan adından istek.', 'Request from a disallowed origin.'],
  'انتهت صلاحية الصفحة. حدّث الصفحة وحاول مرة أخرى.': ['Sayfanın süresi doldu. Sayfayı yenileyip tekrar deneyin.', 'This page has expired. Refresh and try again.'],
  'سجّل الدخول إلى لوحة الإدارة.': ['Yönetim paneline giriş yapın.', 'Sign in to the admin panel.'],
  'أكمل التحقق الإضافي أولًا.': ['Önce ek doğrulamayı tamamlayın.', 'Complete the extra verification first.'],
  'فعّل التحقق متعدد العوامل لحسابك قبل المتابعة.': ['Devam etmeden önce hesabınız için çok faktörlü doğrulamayı etkinleştirin.', 'Turn on multi-factor authentication for your account before continuing.'],
  'ليست لديك صلاحية لتنفيذ هذه العملية.': ['Bu işlem için yetkiniz yok.', 'You don’t have permission to do this.'],
  'هذه العملية متاحة لمالك المتجر فقط.': ['Bu işlem yalnızca mağaza sahibine açıktır.', 'Only the store owner can do this.'],
  'سجّل الدخول لعرض حسابك.': ['Hesabınızı görmek için giriş yapın.', 'Sign in to view your account.'],
  'رقم الجوال غير صحيح. اكتبه بصيغة ‎+90 5XX XXX XX XX‎ (جوال تركي).': ['Telefon numarası geçersiz. ‎+90 5XX XXX XX XX‎ biçiminde yazın (Türk cep telefonu).', 'Invalid mobile number. Use the format ‎+90 5XX XXX XX XX‎ (Turkish mobile).'],
  'رقم الجوال غير صحيح. اكتبه بصيغة 05XXXXXXXX.': ['Telefon numarası geçersiz. 05XXXXXXXX biçiminde yazın.', 'Invalid mobile number. Use the format 05XXXXXXXX.'],
  'رقم الجوال غير صحيح.': ['Telefon numarası geçersiz.', 'Invalid mobile number.'],
  'البريد الإلكتروني غير صحيح.': ['E-posta adresi geçersiz.', 'Invalid email address.'],
  'حجم البيانات المرسلة كبير.': ['Gönderilen veri çok büyük.', 'The data sent is too large.'],
  'صيغة البيانات غير صحيحة.': ['Veri biçimi geçersiz.', 'Invalid data format.'],
  'حجم الملف أكبر من المسموح.': ['Dosya izin verilenden büyük.', 'The file is larger than allowed.'],
  'عدد الملفات أو الحقول أكبر من المسموح.': ['Dosya veya alan sayısı izin verilenden fazla.', 'Too many files or fields.'],
  'حدث خطأ غير متوقع. حاول مرة أخرى.': ['Beklenmeyen bir hata oluştu. Tekrar deneyin.', 'An unexpected error occurred. Please try again.'],
  'المسار غير موجود.': ['Yol bulunamadı.', 'Route not found.'],
  // رسائل الإدارة
  'البريد أو كلمة المرور غير صحيحة.': ['E-posta veya şifre hatalı.', 'Incorrect email or password.'],
  'ابدأ تسجيل الدخول من جديد.': ['Girişe baştan başlayın.', 'Start signing in again.'],
  'رمز التحقق غير صحيح.': ['Doğrulama kodu hatalı.', 'Incorrect verification code.'],
  'التحقق الإضافي مفعّل مسبقًا.': ['Ek doğrulama zaten etkin.', 'Extra verification is already on.'],
  'الرمز غير صحيح. تأكد من وقت الجهاز وحاول مجددًا.': ['Kod hatalı. Cihaz saatini kontrol edip tekrar deneyin.', 'Incorrect code. Check your device’s clock and try again.'],
  'كلمة المرور الحالية غير صحيحة.': ['Mevcut şifre hatalı.', 'The current password is incorrect.'],
  'أضف لونًا واحدًا على الأقل.': ['En az bir renk ekleyin.', 'Add at least one colour.'],
  'عدد الألوان أو المقاسات كبير.': ['Renk veya beden sayısı çok fazla.', 'Too many colours or sizes.'],
  'الرابط المختصر مستخدم لمنتج آخر.': ['Kısa bağlantı başka bir ürün tarafından kullanılıyor.', 'The slug is used by another product.'],
  'مقاس مرتبط بلون غير موجود.': ['Beden, olmayan bir renge bağlı.', 'A size is linked to a colour that doesn’t exist.'],
  'أضف مقاسًا ومخزونًا قبل النشر.': ['Yayınlamadan önce beden ve stok ekleyin.', 'Add a size and stock before publishing.'],
  'اختر صورة للرفع.': ['Yüklemek için bir görsel seçin.', 'Choose an image to upload.'],
  'اللون لا يتبع هذا المنتج.': ['Renk bu ürüne ait değil.', 'That colour doesn’t belong to this product.'],
  'اختر صورة «القطعة وحدها» الأصلية لهذا المنتج مرجعًا.': ['Referans olarak bu ürünün orijinal «yalnızca ürün» fotoğrafını seçin.', 'Choose this product’s original “piece only” photo as the reference.'],
  'المرجع يجب أن يكون صورة أصلية للقطعة، لا صورة مولّدة.': ['Referans, yapay zekâ görseli değil, ürünün orijinal fotoğrafı olmalıdır.', 'The reference must be an original photo of the piece, not a generated image.'],
  'الصورة المرجعية للون مختلف.': ['Referans fotoğraf farklı bir renge ait.', 'The reference photo is for a different colour.'],
  'الصورة غير موجودة.': ['Görsel bulunamadı.', 'Image not found.'],
  'لتحويلها إلى صورة مولّدة ارفعها من جديد مع صورتها الأصلية المرجعية.': ['Yapay zekâ görseline dönüştürmek için referans orijinal fotoğrafıyla yeniden yükleyin.', 'To mark it as generated, upload it again with its original reference photo.'],
  'اختر ملف GLB.': ['Bir GLB dosyası seçin.', 'Choose a GLB file.'],
  'اكتب سعر الصرف رقمًا أكبر من صفر (مثل 42.5).': ['Döviz kurunu sıfırdan büyük bir sayı olarak yazın (ör. 42.5).', 'Enter the exchange rate as a number above zero (e.g. 42.5).'],
  'البريد مستخدم مسبقًا.': ['Bu e-posta zaten kullanılıyor.', 'This email is already in use.'],
  'المستخدم غير موجود.': ['Kullanıcı bulunamadı.', 'User not found.'],
  'لا يمكن إيقاف حساب المالك الحالي.': ['Mevcut sahip hesabı askıya alınamaz.', 'The current owner account can’t be suspended.'],
  'يجب أن يبقى مالك واحد فعّال على الأقل.': ['En az bir etkin sahip kalmalıdır.', 'At least one active owner must remain.'],
  'الملف فارغ.': ['Dosya boş.', 'The file is empty.'],
  'القسم مختلف بين الصفوف؛ اعتُمد الأول.': ['Kategori satırlar arasında farklı; ilki kullanıldı.', 'Category differs between rows; the first was used.'],
  'الاسم مختلف بين الصفوف؛ اعتُمد الأول.': ['Ad satırlar arasında farklı; ilki kullanıldı.', 'Name differs between rows; the first was used.'],
  'السعر يختلف بين مقاسات اللون نفسه؛ حدّده من اللوحة.': ['Aynı rengin bedenleri arasında fiyat farklı; panelden belirleyin.', 'Price differs between sizes of the same colour; set it in the panel.'],
  'لا يوجد بيان ترخيص/تصريح للصور (عمود image_license)؛ لن تُرفق الصور.': ['Görseller için lisans/izin beyanı yok (image_license sütunu); görseller eklenmeyecek.', 'No licence/permission statement for the images (image_license column); images won’t be attached.'],
  'صحّح أخطاء الملف أولًا ثم أعد المعاينة.': ['Önce dosyadaki hataları düzeltin, sonra önizlemeyi yenileyin.', 'Fix the file’s errors first, then preview again.'],
  'اختر ملف CSV.': ['Bir CSV dosyası seçin.', 'Choose a CSV file.'],
  'قائمة الصور غير صالحة.': ['Görsel listesi geçersiz.', 'The image list is invalid.'],
  'ملف CSV أكبر من 1 ميغابايت.': ['CSV dosyası 1 MB’tan büyük.', 'The CSV file is larger than 1 MB.'],
  'في الملف أخطاء تمنع الاستيراد.': ['Dosyada içe aktarmayı engelleyen hatalar var.', 'The file has errors that prevent importing.'],
  'عملة غير مدعومة للتعديل.': ['Düzenleme için desteklenmeyen para birimi.', 'Unsupported currency for editing.'],
  'سعر الصرف يجب أن يكون رقمًا أكبر من صفر.': ['Döviz kuru sıfırdan büyük bir sayı olmalıdır.', 'The exchange rate must be a number above zero.'],
  'التحديث التلقائي غير مفعّل. اضبط RATES_API_KEY في بيئة الخادم، أو عدّل الأسعار يدويًا.': ['Otomatik güncelleme kapalı. Sunucu ortamında RATES_API_KEY ayarlayın veya kurları elle düzenleyin.', 'Automatic updates are off. Set RATES_API_KEY on the server, or edit rates manually.'],
  'تعذّر الاتصال بمزوّد الأسعار. حاول لاحقًا أو عدّل يدويًا.': ['Kur sağlayıcısına bağlanılamadı. Daha sonra deneyin veya elle düzenleyin.', 'Couldn’t reach the rates provider. Try later or edit manually.'],
  'الملف ليس صورة صالحة.': ['Dosya geçerli bir görsel değil.', 'The file isn’t a valid image.'],
  'الصيغ المسموحة: JPG أو PNG أو WebP أو AVIF.': ['İzin verilen biçimler: JPG, PNG, WebP veya AVIF.', 'Allowed formats: JPG, PNG, WebP or AVIF.'],
  'ملف النموذج يجب أن يكون بصيغة GLB.': ['Model dosyası GLB biçiminde olmalıdır.', 'The model file must be a GLB.'],
  'تعذّر إرسال البريد.': ['E-posta gönderilemedi.', 'Couldn’t send the email.'],
  // متطلبات النشر
  'السعر المعتمد بالليرة': ['onaylı TL fiyatı', 'approved lira price'],
  'المخزون الذي يحدده المالك': ['sahibin belirlediği stok', 'owner-set stock'],
  'صورة أصلية مصرّح بها لكل لون': ['her renk için izinli orijinal fotoğraf', 'a licensed original photo for each colour'],
  'درجة كل لون (للمعاينة)': ['her rengin tonu (önizleme için)', 'each colour’s shade (for preview)'],
  'مقاس واحد على الأقل': ['en az bir beden', 'at least one size'],
};
const mx = (s, lang) => { const m = M[s] || C[s]; return m ? (lang === 'tr' ? m[0] : m[1]) : s; };
const f = (s, lang) => mx(s, lang); // اسم حقل
const pl = (n, lang, tr, en1, enN) => (lang === 'tr' ? `${n} ${tr}` : `${n} ${n === 1 ? en1 : enN}`);
// رسائل فيها متغيرات: [تعبير، تركي، إنجليزي]
const P = [
  [/^حقل «(.+)» مطلوب\.$/, (m, l) => (l === 'tr' ? `«${f(m[1], l)}» alanı zorunludur.` : `“${f(m[1], l)}” is required.`)],
  [/^قيمة «(.+)» غير صالحة\.$/, (m, l) => (l === 'tr' ? `«${f(m[1], l)}» değeri geçersiz.` : `Invalid value for “${f(m[1], l)}”.`)],
  [/^طول «(.+)» يجب أن يكون بين (\d+) و(\d+) حرفًا\.$/, (m, l) => (l === 'tr' ? `«${f(m[1], l)}» ${m[2]} ile ${m[3]} karakter arasında olmalıdır.` : `“${f(m[1], l)}” must be between ${m[2]} and ${m[3]} characters.`)],
  [/^صيغة «(.+)» غير صحيحة\.$/, (m, l) => (l === 'tr' ? `«${f(m[1], l)}» biçimi geçersiz.` : `Invalid format for “${f(m[1], l)}”.`)],
  [/^قيمة «(.+)» يجب أن تكون عددًا صحيحًا بين (-?\d+) و(-?\d+)\.$/, (m, l) => (l === 'tr' ? `«${f(m[1], l)}» ${m[2]} ile ${m[3]} arasında bir tam sayı olmalıdır.` : `“${f(m[1], l)}” must be a whole number between ${m[2]} and ${m[3]}.`)],
  [/^قيمة «(.+)» غير مسموحة\.$/, (m, l) => (l === 'tr' ? `«${f(m[1], l)}» için bu değere izin verilmiyor.` : `That value isn’t allowed for “${f(m[1], l)}”.`)],
  [/^«(.+)» يجب أن يكون لونًا بصيغة #RRGGBB\.$/, (m, l) => (l === 'tr' ? `«${f(m[1], l)}» #RRGGBB biçiminde bir renk olmalıdır.` : `“${f(m[1], l)}” must be a colour in #RRGGBB format.`)],
  [/^عدد المحاولات كبير\. حاول مرة أخرى بعد (\d+) دقيقة\.$/, (m, l) => (l === 'tr' ? `Çok fazla deneme. ${m[1]} dakika sonra tekrar deneyin.` : `Too many attempts. Try again in ${m[1]} minute${m[1] === '1' ? '' : 's'}.`)],
  [/^الرمز غير صحيح\. تبقّى (\d+) (?:محاولة|محاولتان|محاولات)\.$/, (m, l) => (l === 'tr' ? `Kod hatalı. ${m[1]} deneme hakkınız kaldı.` : `Incorrect code. ${pl(Number(m[1]), l, '', 'attempt', 'attempts')} left.`)],
  [/^لا يمكن نقل الطلب من «(.+)» إلى «(.+)»\.$/, (m, l) => (l === 'tr' ? `Sipariş «${mx(m[1], l)}» durumundan «${mx(m[2], l)}» durumuna geçirilemez.` : `The order can’t move from “${mx(m[1], l)}” to “${mx(m[2], l)}”.`)],
  [/^رمز المنتج «(.+)» مستخدم لمنتج آخر\.$/, (m, l) => (l === 'tr' ? `«${m[1]}» ürün kodu başka bir ürün tarafından kullanılıyor.` : `Product code “${m[1]}” is used by another product.`)],
  [/^المقاس (.+) مكرر لنفس اللون\.$/, (m, l) => (l === 'tr' ? `${m[1]} bedeni aynı renk için tekrarlanmış.` : `Size ${m[1]} is repeated for the same colour.`)],
  [/^رمز SKU «(.+)» مستخدم مسبقًا\.$/, (m, l) => (l === 'tr' ? `«${m[1]}» SKU kodu zaten kullanılıyor.` : `SKU “${m[1]}” is already in use.`)],
  [/^لا يمكن النشر قبل استكمال: (.+?)\.( احفظه مسودة\.)?$/, (m, l) => { const items = m[1].split('، ').map((x) => mx(x, l)).join(', '); return l === 'tr' ? `Yayınlamadan önce tamamlayın: ${items}.${m[2] ? ' Taslak olarak kaydedin.' : ''}` : `Can’t publish until you complete: ${items}.${m[2] ? ' Save it as a draft.' : ''}`; }],
  [/^السعر التلقائي لـ (\w+) يغيّر القيمة (\d+)% دفعة واحدة\. راجعه ثم أكّد التحديث\.$/, (m, l) => (l === 'tr' ? `${m[1]} için otomatik kur değeri tek seferde %${m[2]} değiştiriyor. Kontrol edip güncellemeyi onaylayın.` : `The automatic rate for ${m[1]} changes the value by ${m[2]}% at once. Review it, then confirm.`)],
  [/^تغيّر السعر (\d+)% دفعة واحدة \(أكثر من (\d+)%\)\. تأكّد من القيمة ثم أكّد الحفظ\.$/, (m, l) => (l === 'tr' ? `Kur tek seferde %${m[1]} değişti (%${m[2]}’den fazla). Değeri kontrol edip kaydetmeyi onaylayın.` : `The rate changed by ${m[1]}% at once (more than ${m[2]}%). Check the value, then confirm saving.`)],
  [/^المزوّد لم يُرجع سعرًا صالحًا لـ (\w+)\.$/, (m, l) => (l === 'tr' ? `Sağlayıcı ${m[1]} için geçerli bir kur döndürmedi.` : `The provider didn’t return a valid rate for ${m[1]}.`)],
  [/^الحد الأقصى (\d+) صف في الملف الواحد\.$/, (m, l) => (l === 'tr' ? `Bir dosyada en fazla ${m[1]} satır olabilir.` : `A file can have at most ${m[1]} rows.`)],
  [/^الحد الأقصى (\d+) صورة في الدفعة الواحدة\.$/, (m, l) => (l === 'tr' ? `Bir seferde en fazla ${m[1]} görsel yüklenebilir.` : `At most ${m[1]} images per batch.`)],
  [/^لون (\w+)$/, (m, l) => (l === 'tr' ? `${m[1]} rengi` : `${m[1]} colour`)],
];

/** يترجم رسالة خطأ/تسمية عربية من الخادم */
export function translateMsg(s, lang) {
  if (lang === 'ar' || typeof s !== 'string' || !/[؀-ۿ]/.test(s)) return s;
  const exact = M[s] || C[s];
  if (exact) return lang === 'tr' ? exact[0] : exact[1];
  for (const [re, fn] of P) { const m = s.match(re); if (m) return fn(m, lang); }
  return s;
}
export const statusLabel = (s, lang) => translateMsg(s, lang);

/** طبقة Express: تحدد لغة الطلب وتترجم حقل error في كل استجابة JSON */
export function i18nMiddleware(req, res, next) {
  req.lang = reqLang(req);
  if (req.path.startsWith('/api/')) res.setHeader('Vary', 'Accept-Language');
  if (req.lang !== 'ar') {
    const json = res.json.bind(res);
    res.json = (body) => {
      if (body && typeof body === 'object' && !Array.isArray(body)) {
        if (typeof body.error === 'string') body = { ...body, error: translateMsg(body.error, req.lang) };
        if (typeof body.message === 'string') body = { ...body, message: translateMsg(body.message, req.lang) };
      }
      return json(body);
    };
  }
  next();
}
