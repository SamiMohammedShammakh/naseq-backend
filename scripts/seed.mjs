// تهيئة نسخة العرض التجريبية للسوق التركي (TRY، شحن تركي، جوال +90): الإعدادات، الأقسام، 7 منتجات بصورها، الحسابات، وطلبات نموذجية.
// الاستخدام: npm run seed   (يرفض العمل عند APP_ENV=production)
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { config, ROOT } from '../server/config.js';

if (config.isProd) { console.error('✗ لا يمكن تشغيل بيانات العرض على البيئة التجارية. استخدم npm run create-owner.'); process.exit(1); }

const { openDb, q, setSetting } = await import('../server/db.js');
const { hashPassword } = await import('../server/lib/crypto.js');
const { processImage, removeMediaFiles } = await import('../server/lib/media.js');

const fresh = !process.argv.includes('--keep');
if (fresh) {
  for (const f of [config.dbPath, config.dbPath + '-wal', config.dbPath + '-shm']) fs.rmSync(f, { force: true });
  fs.rmSync(config.mediaDir, { recursive: true, force: true });
}
openDb();
const { createOrder, updateOrderStatus, processPaymentEvent } = await import('../server/lib/orders.js');

const DEMO_DIR = path.join(config.mediaDir, 'demo');
fs.mkdirSync(DEMO_DIR, { recursive: true });

const FAST = !!process.env.SEED_FAST; // للاختبارات: صور صغيرة بلا AVIF

/* ───── الإعدادات: نسخة عرض للسوق التركي (بيانات وأسعار وشحن تجريبية) ───── */
setSetting('store', { name: 'نَسَق', name_en: 'NASEQ', tagline: 'ملابس وأحذية وإكسسوارات بنَسَق واحد', currency: 'TRY', currency_label: '₺', minor_units: 2, phone_country: 'TR',
  demo_notice: 'نسخة عرض تجريبية للدورة — المنتجات والأسعار ورسوم الشحن غير حقيقية، والصور مولّدة وموسومة' });
setSetting('brand', { colors: { ivory: '#F4EFE7', charcoal: '#191918', sand: '#CAB39A', burgundy: '#69323E', olive: '#545B46' }, logo_url: '', mark_url: '/brand/mark.svg', mark_light_url: '/brand/mark-light.svg', wordmark: 'NASEQ' });
setSetting('contact', { phone: '+90 212 000 00 00', whatsapp: '+90 500 000 00 00', email: 'hello@naseq.example', address: 'إسطنبول — كاديكوي (عنوان تجريبي)', instagram: 'naseq.store', hours: 'يوميًا ١٠:٠٠ – ٢٢:٠٠ (بتوقيت تركيا)' });
setSetting('policies', {
  shipping: 'نسخة عرض: المدد والرسوم أدناه تجريبية.\nنجهّز الطلبات خلال يوم عمل واحد. التوصيل داخل إسطنبول خلال ١–٢ يوم عمل، وأنقرة وإزمير وبورصة وأنطاليا خلال ٢–٣ أيام، وبقية الولايات التركية خلال ٢–٤ أيام عمل. يصلك رقم التتبع بالبريد فور الشحن.',
  returns: 'نسخة عرض: يمكنك الاستبدال أو الاسترجاع خلال ١٤ يومًا من الاستلام بشرط أن تكون القطعة بحالتها الأصلية مع البطاقة. الأحذية تُعاد في علبتها. يُسترد المبلغ بطريقة الدفع نفسها.',
  privacy: 'نسخة عرض: نجمع الاسم والبريد والجوال والعنوان لتنفيذ الطلب فقط، ولا نبيع البيانات ولا نخزّن بيانات البطاقات. في المتجر الفعلي تُراجع هذه السياسة وفق قانون حماية البيانات الشخصية التركي (KVKK).',
});
// مناطق شحن تركية برسوم تجريبية (بالقرش: 7990 = 79,90 ₺)
setSetting('shipping', { zones: [
  { id: 'istanbul', name: 'إسطنبول', fee: 7990, free_over: 150000, eta: '١–٢ يوم عمل', active: true },
  { id: 'tr-metro', name: 'أنقرة وإزمير وبورصة وأنطاليا', fee: 9990, free_over: 200000, eta: '٢–٣ أيام عمل', active: true },
  { id: 'tr-other', name: 'بقية الولايات التركية', fee: 12990, free_over: 250000, eta: '٢–٤ أيام عمل', active: true },
] });
// المنتجات التجريبية ظاهرة حتى يستورد المالك منتجات المحل ويخفيها من «إعدادات المتجر › الكتالوج»
setSetting('catalog', { show_demo: true });
setSetting('payments', { cod_enabled: true, test_enabled: true, provider_enabled: false, provider_name: '' });
setSetting('galleries', {
  clothing: { title: 'معرض الملابس', subtitle: 'اختر قطعة وشاهدها على العارض مباشرة' },
  shoes: { title: 'رفّ الأحذية', subtitle: 'اختر زوجًا ليصعد إلى المنصة' },
  accessories: { title: 'تفاصيل تُكمل الإطلالة', subtitle: 'اختر اللون وشاهد المشهد يتغيّر معه' },
});

/* ───── صور المنتجات (assets-src/photos/manifest.json) ───── */
const PHOTO_DIR = path.join(ROOT, 'assets-src/photos');
const manifest = JSON.parse(fs.readFileSync(path.join(PHOTO_DIR, 'manifest.json'), 'utf8'));
const photoCache = new Map();
async function photo(file) {
  if (photoCache.has(file)) return photoCache.get(file);
  const buf = fs.readFileSync(path.join(PHOTO_DIR, file));
  let out;
  if (FAST) { // الاختبارات: نسخة صغيرة واحدة بلا AVIF
    const name = file.replace(/\.[a-z]+$/, '');
    const small = await sharp(buf).resize(200, 250, { fit: 'inside' }).webp({ quality: 40 }).toBuffer({ resolveWithObject: true });
    for (const f of [`${name}-lg.webp`, `${name}-sm.webp`]) fs.writeFileSync(path.join(DEMO_DIR, f), small.data);
    out = { url_lg: `/media/demo/${name}-lg.webp`, url_sm: `/media/demo/${name}-sm.webp`, url_avif: null, width: small.info.width, height: small.info.height };
  } else out = await processImage(buf, 'demo/photos');
  photoCache.set(file, out);
  return out;
}

/* ───── بطاقات الصفحة الرئيسية من صور المنتجات نفسها ───── */
async function card(name, { file, bg, scale, cy }) {
  const W = 1000, H = 1250;
  if (!bg) { const out = sharp(fs.readFileSync(path.join(PHOTO_DIR, file))).resize(W, H, { fit: 'cover' }); return saveCard(name, out); }
  const [c1, c2] = bg;
  const prod = await sharp(fs.readFileSync(path.join(PHOTO_DIR, file))).resize({ width: Math.round(W * scale) }).toBuffer({ resolveWithObject: true });
  const top = Math.round(H * cy - prod.info.height / 2), floor = top + prod.info.height * 0.985;
  // ظل أرضي ناعم تحت المنتج مباشرة
  const back = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><radialGradient id="g" cx="50%" cy="${cy * 100 - 8}%" r="75%"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient>
    <radialGradient id="s"><stop offset="0" stop-color="#000" stop-opacity=".42"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/><ellipse cx="${W / 2}" cy="${floor}" rx="${prod.info.width * 0.46}" ry="${Math.max(16, prod.info.width * 0.035)}" fill="url(#s)"/></svg>`);
  const out = sharp(back).composite([{ input: prod.data, left: Math.round((W - prod.info.width) / 2), top }]);
  return saveCard(name, out);
}
async function saveCard(name, img) {
  const buf = await img.png().toBuffer();
  const sizes = FAST ? [[200, 250]] : [[1000, 1250]];
  const [w, h] = sizes[0];
  await sharp(buf).resize(w, h).webp({ quality: FAST ? 40 : 84 }).toFile(path.join(DEMO_DIR, `${name}-lg.webp`));
  return { url_lg: `/media/demo/${name}-lg.webp` };
}
const homeImg = {
  clothing: await card('home-clothing', { file: 'long-wool-coat__camel__model.jpg' }),
  shoes: await card('home-shoes', { file: 'polished-leather-loafer__dark-brown__side.png', bg: ['#4A4844', '#1F1E1C'], scale: 0.78, cy: 0.6 }),
  accessories: await card('home-accessories', { file: 'leather-crossbody-bag__cognac__front.png', bg: ['#86505C', '#4E242E'], scale: 0.7, cy: 0.52 }),
};
setSetting('home', {
  hero_note: 'تنسيقك الكامل في مكان واحد.',
  cards: [
    { category: 'clothing', title: 'الملابس', subtitle: 'إطلالات كاملة بخامات دافئة', image: homeImg.clothing.url_lg },
    { category: 'shoes', title: 'الأحذية', subtitle: 'كل زوج تحت ضوئه الخاص', image: homeImg.shoes.url_lg },
    { category: 'accessories', title: 'الإكسسوارات', subtitle: 'جلد طبيعي وتفاصيل مدروسة', image: homeImg.accessories.url_lg },
  ],
});

/* ───── الأقسام ───── */
[['clothing', 'الملابس', 1], ['shoes', 'الأحذية', 2], ['accessories', 'الإكسسوارات', 3]].forEach(([s, n, o]) => q.run('INSERT OR IGNORE INTO categories (slug, name, sort) VALUES (?, ?, ?)', s, n, o));
const catId = Object.fromEntries(q.all('SELECT id, slug FROM categories').map((r) => [r.slug, r.id]));

/* ───── منتجات العرض: 3 ملابس، 3 أحذية، إكسسوار بلونين — كلها بصور (لا رسوم مبسطة) ───── */
const CLOTH_SIZES = ['S', 'M', 'L', 'XL'];
const SHOE_SIZES = ['40', '41', '42', '43', '44'];
// الأسعار بالقرش التركي (89990 = 899,90 ₺) — أسعار عرض
const products = [
  { cat: 'clothing', type: 'tshirt', code: 'NSQ-TEE-01', slug: 'essential-cotton-tee', name: 'تيشيرت قطني أساسي', subtitle: 'قطن ثقيل ٢٢٠ غرام بقصّة مريحة', price: 89990, sizes: CLOTH_SIZES,
    colors: [{ name: 'عاجي', hex: '#EFE9DC' }] },
  { cat: 'clothing', type: 'overshirt', code: 'NSQ-OVS-02', slug: 'cotton-overshirt-jacket', name: 'جاكيت أوفرشيرت قطني', subtitle: 'تويل قطني ثقيل بجيبين بأغطية', price: 229990, sizes: CLOTH_SIZES,
    colors: [{ name: 'زيتوني', hex: '#5B6146' }] },
  { cat: 'clothing', type: 'coat', code: 'NSQ-COT-03', slug: 'long-wool-coat', name: 'معطف صوف مزدوج الأزرار', subtitle: 'صوف مخلوط بستة أزرار وطول فوق الركبة', price: 649900, compare: 749900, sizes: CLOTH_SIZES,
    colors: [{ name: 'جملي', hex: '#A67C55' }] },
  { cat: 'shoes', type: 'sneaker', code: 'NSQ-SNK-04', slug: 'classic-leather-sneaker', name: 'سنيكرز جلد كلاسيك', subtitle: 'جلد ناعم بكعب عنابي ونعل مخيط', price: 329900, sizes: SHOE_SIZES, model3d: true,
    colors: [{ name: 'عاجي وعنابي', hex: '#F2EFEA' }] },
  { cat: 'shoes', type: 'loafer', code: 'NSQ-LOF-05', slug: 'polished-leather-loafer', name: 'لوفر جلد مصقول', subtitle: 'جلد عجل بنعل جلدي وكعب منخفض', price: 419900, sizes: SHOE_SIZES,
    colors: [{ name: 'بني داكن', hex: '#4A2A22' }] },
  { cat: 'shoes', type: 'boot', code: 'NSQ-CHB-06', slug: 'suede-chelsea-boot', name: 'بوت تشيلسي سويدي', subtitle: 'سويد ناعم وجوانب مطاطية', price: 479900, sizes: SHOE_SIZES,
    colors: [{ name: 'بني رملي', hex: '#A57C55' }] },
  { cat: 'accessories', type: 'bag', code: 'NSQ-BAG-07', slug: 'leather-crossbody-bag', name: 'حقيبة كتف جلدية', subtitle: 'جلد طبيعي بقفل ذهبي وحزام قابل للتعديل', price: 289900, sizes: ['مقاس واحد'],
    colors: [{ name: 'كونياك', hex: '#9A5530' }, { name: 'عنابي', hex: '#6A2433' }] },
];

const DESC = {
  clothing: 'قطعة أساسية مصممة لتُنسَّق مع بقية تشكيلة نَسَق. الخامة مختارة للاستخدام اليومي وتحافظ على شكلها بعد الغسيل.\n**العناية:** غسيل بارد على ٣٠° وتجفيف بالهواء.',
  shoes: 'زوج مصمم للمشي اليومي براحة، بنعل داخلي مبطّن قابل للإزالة. اختر مقاسك المعتاد.\n**العناية:** نظّف بقطعة قماش رطبة واتركه يجف بعيدًا عن الحرارة.',
  accessories: 'تفصيلة تُكمل الإطلالة، مصنوعة بخياطة يدوية مزدوجة وحواف مصبوغة.\n**العناية:** تجنّب الماء المباشر واستخدم مرطب جلد كل بضعة أشهر.',
};
const GUIDE = {
  clothing: 'S: صدر ٩٦–١٠٠ سم | M: ١٠٢–١٠٦ | L: ١٠٨–١١٢ | XL: ١١٤–١١٨\nالعارض طوله ١٨٥ سم ويرتدي مقاس M.',
  shoes: 'المقاسات أوروبية: ٤٠ = ٢٥٫٥ سم | ٤١ = ٢٦ | ٤٢ = ٢٦٫٧ | ٤٣ = ٢٧٫٣ | ٤٤ = ٢٨ سم (طول القدم).',
  accessories: 'الحزام: ٩٠ لخصر ٧٦–٨٤ سم | ١٠٠ لخصر ٨٥–٩٤ | ١١٠ لخصر ٩٥–١٠٤.',
};

let rnd = 42; const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
console.log('… معالجة صور المنتجات (WebP/AVIF بلا بيانات EXIF)');
const featuredSort = { clothing: 0, shoes: 0, accessories: 0 };
const WORN = { clothing: 'على العارض', shoes: 'على القدم', accessories: 'قيد الاستخدام' };
let mediaCount = 0;
for (const [pi, p] of products.entries()) {
  const id = Number(q.run(`INSERT INTO products (category_id, type, slug, name, subtitle, description, size_guide, price, compare_price, status, featured, featured_sort, model3d_url, created_at, is_demo, code, source_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', 1, ?, ?, datetime('now', ?), 1, ?, 'بيانات عرض')`,
    catId[p.cat], p.type, p.slug, p.name, p.subtitle, DESC[p.cat], GUIDE[p.cat], p.price, p.compare ?? null, featuredSort[p.cat]++,
    p.model3d ? '/media/demo/3d/naseq-classic-sneaker.glb' : null, `-${(products.length - pi) * 3} hours`, p.code).lastInsertRowid);
  for (const [ci, c] of p.colors.entries()) {
    const stage = null; // خلفية مشهد الإكسسوار: درجة من لون المنتج نفسه تُحسب في الواجهة، ويغيّرها المالك من «الأقسام والمعارض»
    const colorId = Number(q.run('INSERT INTO product_colors (product_id, name, hex, stage_bg, sort) VALUES (?, ?, ?, ?, ?)', id, c.name, c.hex, stage, ci).lastInsertRowid);
    for (const [si, size] of p.sizes.entries()) {
      let stock = 2 + Math.floor(rand() * 7);
      if (p.slug === 'cotton-overshirt-jacket' && size === 'M') stock = 1; // آخر قطعة — لاختبار الطلبين المتزامنين
      if ((p.slug === 'essential-cotton-tee' && size === 'XL') || (p.slug === 'suede-chelsea-boot' && size === '44')) stock = 0; // مقاس نافد للعرض
      q.run('INSERT INTO variants (product_id, color_id, size, sku, stock) VALUES (?, ?, ?, ?, ?)', id, colorId, size, `${p.code}-${ci + 1}-${size === 'مقاس واحد' ? 'OS' : size}`, stock);
    }
    // صور اللون من ملف الصور: القطعة وحدها أولًا ثم على العارض
    const shots = manifest.photos.filter((ph) => ph.product === p.slug && ph.color === c.name).sort((a, b) => (a.role === 'alone' ? -1 : 1) - (b.role === 'alone' ? -1 : 1));
    if (!shots.some((ph) => ph.role === 'alone')) { console.error(`\n✗ لا توجد صورة «وحدها» لـ ${p.slug} / ${c.name} في assets-src/photos/manifest.json`); process.exit(1); }
    for (const [k, ph] of shots.entries()) {
      const img = await photo(ph.file);
      q.run(`INSERT INTO media (product_id, color_id, role, url_lg, url_sm, url_avif, width, height, alt, sort, is_primary, illustrative, source, license, kind, review_note)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, colorId, ph.role, img.url_lg, img.url_sm, img.url_avif, img.width, img.height,
        `${p.name} — ${c.name}${ph.role === 'model' ? ` — ${WORN[p.cat]}` : ''}`, ci * 4 + k, ci === 0 && ph.role === 'alone' ? 1 : 0, ph.kind === 'ai' ? 1 : 0, ph.source, ph.license, ph.kind, ph.review || '');
      mediaCount++;
    }
  }
  process.stdout.write('.');
}
console.log(`\n  صور المنتجات: ${mediaCount}`);
fs.mkdirSync(path.join(DEMO_DIR, '3d'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'assets-src/3d/naseq-classic-sneaker.glb'), path.join(DEMO_DIR, '3d/naseq-classic-sneaker.glb'));
console.log('');

/* ───── الحسابات التجريبية ───── */
const users = [
  // نسخة عرض مستضافة على الإنترنت: ضع كلمات مرور خاصة في متغيرات البيئة بدل كلمات المرور المنشورة في README
  { email: 'owner@naseq.demo', name: 'مالك المتجر (عرض)', role: 'owner', password: process.env.DEMO_OWNER_PASSWORD || 'Naseq@Owner2026', permissions: [] },
  { email: 'staff@naseq.demo', name: 'موظف الطلبات (عرض)', role: 'staff', password: process.env.DEMO_STAFF_PASSWORD || 'Naseq@Staff2026', permissions: ['orders'] },
  { email: 'catalog@naseq.demo', name: 'موظف المنتجات (عرض)', role: 'staff', password: process.env.DEMO_CATALOG_PASSWORD || 'Naseq@Catalog2026', permissions: ['products', 'galleries'] },
];
for (const u of users) if (u.password.length < 12) { console.error(`✗ كلمة مرور ${u.email} أقصر من 12 حرفًا.`); process.exit(1); }
for (const u of users) q.run('INSERT INTO users (email, name, role, password_hash, permissions, is_demo) VALUES (?, ?, ?, ?, ?, 1)', u.email, u.name, u.role, hashPassword(u.password), JSON.stringify(u.permissions));
for (const [email, name, phone] of [['sara@example.com', 'سارة العتيبي', '+90 532 123 45 67'], ['khaled@example.com', 'خالد الحربي', '+90 533 987 65 43']]) {
  q.run("INSERT INTO users (email, name, phone, role, is_demo) VALUES (?, ?, ?, 'customer', 1)", email, name, phone);
}

/* ───── طلبات نموذجية ───── */
const custId = (e) => q.get('SELECT id FROM users WHERE email = ?', e).id;
const pick = (slug, size) => q.get('SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.slug = ? AND v.size = ? AND v.stock > 0 ORDER BY v.id LIMIT 1', slug, size)?.id;
const addr = { city: 'İstanbul', district: 'Kadıköy / Moda', street: 'Moda Cd. No: 22 D: 8 (عنوان تجريبي)', notes: '' };
const mk = (email, name, phone, items, method, uid) => createOrder({ body: { name, email, phone, address: addr, zone_id: 'istanbul', payment_method: method, items }, userId: uid, idempotencyKey: 'seed-' + Math.random().toString(36).slice(2) + Date.now() }).order;
const sample = [
  ['sara@example.com', 'سارة العتيبي', '+90 532 123 45 67', [{ variant_id: pick('long-wool-coat', 'M'), qty: 1 }, { variant_id: pick('leather-crossbody-bag', 'مقاس واحد'), qty: 1 }], 'test', custId('sara@example.com')],
  ['khaled@example.com', 'خالد الحربي', '+90 533 987 65 43', [{ variant_id: pick('classic-leather-sneaker', '43'), qty: 1 }], 'cod', custId('khaled@example.com')],
  ['guest1@example.com', 'نورة القحطاني', '+90 535 111 22 33', [{ variant_id: pick('essential-cotton-tee', 'S'), qty: 2 }], 'cod', null],
  ['sara@example.com', 'سارة العتيبي', '+90 532 123 45 67', [{ variant_id: pick('polished-leather-loafer', '42'), qty: 1 }], 'cod', custId('sara@example.com')],
  ['guest2@example.com', 'فهد الدوسري', '+90 536 333 44 55', [{ variant_id: pick('suede-chelsea-boot', '42'), qty: 1 }], 'cod', null],
];
const orders = sample.filter((s) => s[3].every((i) => i.variant_id)).map((s) => mk(...s));
if (orders[0]) { const pay = q.get('SELECT * FROM payments WHERE order_id = ?', orders[0].id); processPaymentEvent({ id: 'evt_seed_1', type: 'payment.succeeded', data: { intent_id: pay.intent_id, amount: pay.amount, currency: pay.currency } }); updateOrderStatus(orders[0].id, { status: 'shipped', carrier: 'Yurtiçi Kargo', tracking_number: '102938475610' }); updateOrderStatus(orders[0].id, { status: 'delivered' }); }
if (orders[1]) updateOrderStatus(orders[1].id, { status: 'processing' });
if (orders[4]) updateOrderStatus(orders[4].id, { status: 'cancelled' });
q.run("UPDATE orders SET created_at = datetime('now', '-' || (8 - id) || ' days') WHERE id <= 5");
q.run("INSERT INTO audit_log (actor_email, action, entity, details) VALUES ('system', 'demo_seeded', 'system', '{}')");

console.log(`✓ بيانات العرض جاهزة — المنتجات: ${products.length}، الصور: ${q.get('SELECT COUNT(*) n FROM media').n}، الطلبات: ${orders.length}.`);
if (process.env.DEMO_OWNER_PASSWORD) console.log('  كلمات مرور العرض مأخوذة من متغيرات البيئة (لا تُطبع).'); else {
console.log('  المالك:  owner@naseq.demo  /  Naseq@Owner2026');
console.log('  الموظف:  staff@naseq.demo  /  Naseq@Staff2026  (الطلبات فقط)');
console.log('  الكتالوج: catalog@naseq.demo / Naseq@Catalog2026 (المنتجات والمعارض)'); }
console.log('  عميل:    sara@example.com (الدخول برمز يظهر في «صندوق بريد العرض»)');
