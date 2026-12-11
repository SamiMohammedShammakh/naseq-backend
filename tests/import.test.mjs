// استيراد منتجات المحل/المورد: مسودات بالليرة، بنود معلّقة، صور مصرّح بها فقط، إخفاء المنتجات التجريبية.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupEnv, Client, key, checkoutBody } from './helpers.mjs';

let server, base, mods, owner, sharp;

before(async () => {
  setupEnv();
  const { createApp } = await import('../server/app.js');
  mods = { security: await import('../server/lib/security.js'), importer: await import('../server/lib/importer.js') };
  sharp = (await import('sharp')).default;
  const app = createApp();
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
  owner = new Client(base);
  assert.equal((await owner.adminLogin('owner@naseq.demo', 'Naseq@Owner2026')).status, 200);
});
after(() => server?.close());
beforeEach(() => mods.security.resetRateLimits());

// صور اختبار مولّدة (مربع بلون مختلف لكل ملف) — ليست صور منتجات
const fixture = (hex) => sharp({ create: { width: 300, height: 375, channels: 3, background: hex } }).jpeg().toBuffer();
const HEADER = 'category,code,name,color,color_hex,size,price_try,stock,images,model_images,image_license,source_name,stage_bg';
const CSV = [
  HEADER,
  'clothing,T-TEE-1,تيشيرت اختبار,أبيض,#F4F1EA,S,"1.299,90",3,tee-white.jpg,tee-white-model.jpg,تصريح المورد,مورد الاختبار,',
  'clothing,T-TEE-1,تيشيرت اختبار,أبيض,#F4F1EA,M,"1.299,90",5,,,,,',
  'clothing,T-TEE-1,تيشيرت اختبار,أسود,#191918,M,"1.299,90",2,tee-black.jpg,,,,',
  'clothing,T-SHIRT-2,قميص اختبار,أزرق,#A9C1D6,M,,,shirt-blue.jpg,,تصريح المورد,مورد الاختبار,',
  'clothing,T-COAT-3,معطف بلا ترخيص صور,جملي,#8A6A4F,L,4500,1,coat-camel.jpg,,,مورد الاختبار,',
  'shoes,T-LOAF-1,لوفر اختبار,بني,#6B4A33,42,2499,2,loafer-brown.jpg,,تصوير المحل,المحل,',
  'shoes,T-RUN-2,حذاء جري اختبار,رمادي,#8F948A,41,1999,4,runner-grey.jpg,,تصوير المحل,المحل,',
  'shoes,T-BOOT-3,بوت اختبار,أسود,,43,3299,1,boot-black.jpg,,تصوير المحل,المحل,',
  'accessories,T-BAG-1,حقيبة اختبار,أسود,#191918,مقاس واحد,899,3,bag-black.jpg,,تصوير المحل,المحل,#545B46',
  'accessories,T-BAG-1,حقيبة اختبار,عنابي,#69323E,مقاس واحد,899,2,bag-burgundy.jpg|../../etc/passwd,,,,#CAB39A',
].join('\n');
const FILES = { 'tee-white.jpg': '#F4F1EA', 'tee-white-model.jpg': '#E0D8C8', 'tee-black.jpg': '#222222', 'shirt-blue.jpg': '#A9C1D6', 'coat-camel.jpg': '#8A6A4F',
  'loafer-brown.jpg': '#6B4A33', 'runner-grey.jpg': '#8F948A', 'boot-black.jpg': '#111111', 'bag-black.jpg': '#191918', 'bag-burgundy.jpg': '#69323E' };

const csvForm = (text, names = Object.keys(FILES)) => {
  const fd = new FormData();
  fd.append('csv', new Blob([text], { type: 'text/csv' }), 'products.csv');
  fd.append('file_names', JSON.stringify(names));
  return fd;
};
const bundleForm = async (text, names = Object.keys(FILES)) => {
  const fd = new FormData();
  fd.append('csv', new Blob(['﻿' + text], { type: 'text/csv' }), 'products.csv');
  for (const n of names) fd.append('images', new Blob([await fixture(FILES[n])], { type: 'image/jpeg' }), n);
  return fd;
};

test('قراءة الأسعار والـCSV: الفاصلة المنقوطة، BOM، علامات الاقتباس', () => {
  const { parsePrice, parseCsv } = mods.importer;
  assert.equal(parsePrice('1.299,90'), 1299.9);
  assert.equal(parsePrice('1,299.90'), 1299.9);
  assert.equal(parsePrice('₺1.299'), 1299);
  assert.equal(parsePrice('1299 TL'), 1299);
  assert.equal(parsePrice('12.50'), 12.5);
  assert.equal(parsePrice(''), null);
  assert.ok(Number.isNaN(parsePrice('مجاني')));
  const r = parseCsv('﻿code;name;images\r\nA-1;"قميص; أبيض";"a.jpg|b.jpg"\r\n');
  assert.equal(r.delim, ';');
  assert.deepEqual(r.rows[1], ['A-1', 'قميص; أبيض', 'a.jpg|b.jpg']);
});

test('الاستيراد يرفض الأسعار ما دامت عملة المتجر ليست الليرة التركية', async () => {
  assert.equal((await owner.put('/api/admin/settings/store', { name: 'نَسَق', name_en: 'NASEQ', tagline: '', currency: 'SAR', currency_label: 'ر.س', minor_units: 2 })).status, 200);
  const r = await owner.req('POST', '/api/admin/import/preview', { form: csvForm(CSV) });
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, false);
  assert.match(r.data.errors[0].msg, /TRY/);
});

test('الموظف بلا صلاحية المنتجات لا يستورد', async () => {
  const staff = new Client(base);
  await staff.adminLogin('staff@naseq.demo', 'Naseq@Staff2026');
  assert.equal((await staff.req('POST', '/api/admin/import/preview', { form: csvForm(CSV) })).status, 403);
  assert.equal((await staff.get('/api/admin/import/template.csv')).status, 403);
});

test('القالب متاح للتحميل ويُقرأ بلا أخطاء أعمدة', async () => {
  const t = await owner.get('/api/admin/import/template.csv');
  assert.equal(t.status, 200);
  assert.match(t.headers.get('content-type'), /text\/csv/);
  assert.match(t.data, /^category,code,name/);
});

test('معاينة ثم استيراد: مسودات بالليرة، صور مرتبطة باللون، ونواقص معلّقة', async () => {
  assert.equal((await owner.put('/api/admin/settings/store', { name: 'نَسَق', name_en: 'NASEQ', tagline: '', currency: 'TRY', currency_label: '₺', minor_units: 2 })).status, 200);
  const pv = await owner.req('POST', '/api/admin/import/preview', { form: csvForm(CSV) });
  assert.equal(pv.status, 200, JSON.stringify(pv.data));
  assert.equal(pv.data.ok, true, JSON.stringify(pv.data.errors));
  assert.equal(pv.data.summary.create, 7);
  const by = Object.fromEntries(pv.data.products.map((p) => [p.code, p]));
  assert.equal(by['T-TEE-1'].price, 129990, 'السعر بالقرش من «1.299,90»');
  assert.deepEqual(by['T-TEE-1'].pending, []);
  assert.deepEqual(by['T-SHIRT-2'].pending.sort(), ['price', 'stock']);
  assert.ok(by['T-COAT-3'].pending.includes('images'), 'صور بلا ترخيص لا تُرفق');
  assert.ok(by['T-BOOT-3'].pending.includes('color_hex'));
  assert.ok(by['T-BAG-1'].colors[1].missing_files.includes('passwd'), 'اسم المسار يُقصّ إلى اسم الملف فقط');
  // لا شيء كُتب في المعاينة
  assert.equal((await owner.get('/api/admin/products?q=T-TEE-1')).data.length, 0);

  const ap = await owner.req('POST', '/api/admin/import/apply', { form: await bundleForm(CSV) });
  assert.equal(ap.status, 200, JSON.stringify(ap.data));
  assert.equal(ap.data.results.length, 7);
  assert.ok(ap.data.results.every((r) => r.status === 'draft'), 'كل المستورد مسودة');
  const tee = (await owner.get(`/api/admin/products/${ap.data.results.find((r) => r.code === 'T-TEE-1').product_id}`)).data;
  assert.equal(tee.code, 'T-TEE-1');
  assert.equal(tee.is_demo, false);
  assert.equal(tee.readiness.ready, true);
  const white = tee.colors.find((c) => c.name === 'أبيض'), black = tee.colors.find((c) => c.name === 'أسود');
  assert.ok(tee.media.some((m) => m.color_id === white.id && m.role === 'alone' && m.kind === 'photo'));
  assert.ok(tee.media.some((m) => m.color_id === white.id && m.role === 'model' && m.kind === 'photo'), 'صورة المورد على العارض حقيقية');
  assert.ok(tee.media.some((m) => m.color_id === black.id && m.role === 'alone'));
  assert.equal(tee.variants.length, 3);
  const shirt = (await owner.get(`/api/admin/products/${ap.data.results.find((r) => r.code === 'T-SHIRT-2').product_id}`)).data;
  assert.equal(shirt.readiness.ready, false);
  // النشر ممنوع حتى يحدد المالك السعر والمخزون
  const pub = await owner.post(`/api/admin/products/${shirt.id}/status`, { status: 'published' });
  assert.equal(pub.status, 400);
  assert.match(pub.data.error, /السعر/);
  // المالك يحدد السعر والمخزون من النموذج ← يصبح قابلًا للنشر
  const body = { ...shirt, price: 149000, status: 'published', colors: shirt.colors.map((c) => ({ ...c, key: String(c.id) })), variants: shirt.variants.map((x) => ({ ...x, color_key: String(x.color_id), stock: 4 })) };
  const saved = await owner.put(`/api/admin/products/${shirt.id}`, body);
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.status, 'published');
  // معطف بلا صور مصرّح بها: لا ينشر حتى تُرفع صورة أصلية بترخيص
  const coat = ap.data.results.find((r) => r.code === 'T-COAT-3');
  assert.equal(coat.images_added, 0);
  assert.equal((await owner.post(`/api/admin/products/${coat.product_id}/status`, { status: 'published' })).status, 400);
});

test('إعادة الاستيراد لا تكرر الصور ولا تمسح مخزونًا حدده المالك', async () => {
  const list = (await owner.get('/api/admin/products?q=T-SHIRT-2')).data;
  const id = list[0].id;
  const before = (await owner.get(`/api/admin/products/${id}`)).data;
  const ap = await owner.req('POST', '/api/admin/import/apply', { form: await bundleForm(CSV) });
  assert.equal(ap.status, 200);
  assert.ok(ap.data.results.every((r) => r.action === 'update'));
  assert.equal(ap.data.results.reduce((n, r) => n + r.images_added, 0), 0, 'لا صور مكررة');
  const after = (await owner.get(`/api/admin/products/${id}`)).data;
  assert.equal(after.media.length, before.media.length);
  assert.deepEqual(after.variants.map((x) => x.stock), before.variants.map((x) => x.stock), 'المخزون الفارغ في الملف لا يمسح ما حدده المالك');
  assert.equal(after.price, 149000, 'السعر الفارغ في الملف لا يمسح سعر المالك');
  assert.equal(after.status, 'published');
});

test('إخفاء المنتجات التجريبية: الكتالوج والمعارض والسلة تعرض منتجات المحل فقط', async () => {
  const anon = new Client(base); await anon.session();
  const demoBefore = (await anon.get('/api/products?limit=48')).data.items;
  assert.ok(demoBefore.length > 1);
  // نشر بقية المنتجات الجاهزة واختيارها للمعارض
  const real = (await owner.get('/api/admin/products?origin=real')).data;
  for (const p of real.filter((x) => x.status === 'draft' && !x.pending.length)) assert.equal((await owner.post(`/api/admin/products/${p.id}/status`, { status: 'published' })).status, 200);
  const g = (await owner.get('/api/admin/galleries')).data;
  for (const cat of ['clothing', 'shoes', 'accessories']) {
    const ids = g.products.filter((p) => p.category === cat && !p.is_demo).map((p) => p.id);
    assert.ok(ids.length, `منتجات منشورة في ${cat}`);
    assert.equal((await owner.put(`/api/admin/galleries/${cat}`, { product_ids: ids, scene: {} })).status, 200);
  }
  const demoItem = demoBefore.find((p) => !p.code.startsWith('T-'));
  const demoFull = (await anon.get(`/api/products/${demoItem.slug}`)).data;
  assert.equal((await owner.put('/api/admin/settings/catalog', { show_demo: false })).status, 200);
  const items = (await anon.get('/api/products?limit=48')).data.items;
  assert.equal(items.length, 5, 'خمسة جاهزة؛ البوت ينقصه درجة اللون والمعطف صوره');
  assert.ok(items.every((p) => p.code.startsWith('T-')), 'لا منتجات تجريبية في الكتالوج');
  assert.equal((await anon.get(`/api/products/${demoItem.slug}`)).status, 404);
  for (const cat of ['clothing', 'shoes', 'accessories']) {
    const gal = (await anon.get(`/api/gallery/${cat}`)).data.items;
    assert.ok(gal.length && gal.every((p) => p.code.startsWith('T-')), `معرض ${cat} من منتجات المحل`);
  }
  const bag = (await anon.get('/api/gallery/accessories')).data.items[0];
  assert.equal(bag.colors.length, 2);
  for (const c of bag.colors) assert.ok(bag.media.some((m) => m.color_id === c.id && m.role === 'alone'), `صورة للون ${c.name}`);
  // متغير منتج تجريبي مخفي لا يُطلب
  const order = await anon.post('/api/checkout', checkoutBody([{ variant_id: demoFull.variants[0].id, qty: 1 }]), { headers: { 'idempotency-key': key() } });
  assert.equal(order.status >= 400 && order.status < 500, true, JSON.stringify(order.data));
  // إعادة الإظهار
  assert.equal((await owner.put('/api/admin/settings/catalog', { show_demo: true })).status, 200);
  assert.equal((await anon.get(`/api/products/${demoItem.slug}`)).status, 200);
});
