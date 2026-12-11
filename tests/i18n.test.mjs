// اللغات الثلاث في الواجهة البرمجية: المحتوى ورسائل الأخطاء بلغة ترويسة Accept-Language (ar | tr | en)،
// والقيم التي تُرسل في الطلبات (المقاسات، أسماء الألوان في الفلتر، المعرّفات) لا تتغير، والعربية تبقى الافتراضي.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupEnv, Client } from './helpers.mjs';

let server, base, mods;
before(async () => {
  setupEnv();
  const { createApp } = await import('../server/app.js');
  mods = { security: await import('../server/lib/security.js'), i18n: await import('../server/lib/i18n.js') };
  const app = createApp();
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());
beforeEach(() => mods.security.resetRateLimits());
const get = (url, lang) => new Client(base).get(url, lang ? { headers: { 'accept-language': lang } } : {});

test('default stays Arabic (no or unknown Accept-Language)', async () => {
  for (const lang of [undefined, '*', 'de-DE']) {
    const r = await get('/api/products/leather-crossbody-bag', lang);
    assert.equal(r.data.name, 'حقيبة كتف جلدية');
    assert.equal(r.data.size_labels, undefined);
  }
});

test('product in Turkish and English; sizes stay as values with labels', async () => {
  const tr = await get('/api/products/leather-crossbody-bag', 'tr-TR,tr;q=0.9');
  assert.equal(tr.data.name, 'Deri çapraz çanta');
  assert.deepEqual(tr.data.colors.map((c) => c.name), ['Konyak', 'Bordo']);
  assert.deepEqual(tr.data.sizes, ['مقاس واحد']);
  assert.equal(tr.data.size_labels['مقاس واحد'], 'Tek beden');
  assert.match(tr.data.description, /\*\*Bakım:\*\*/);
  const en = await get('/api/products/long-wool-coat', 'en');
  assert.equal(en.data.name, 'Double-breasted wool coat');
  assert.equal(en.data.media[0].alt.startsWith('Double-breasted wool coat'), true);
  assert.match(tr.headers.get('vary'), /Accept-Language/);
});

test('search works with Turkish/English words; filters keep Arabic values with labels', async () => {
  const r = await get('/api/products?q=chelsea', 'en');
  assert.deepEqual(r.data.items.map((p) => p.slug), ['suede-chelsea-boot']);
  const f = await get('/api/filters?category=accessories', 'tr');
  const cognac = f.data.colors.find((c) => c.name === 'كونياك');
  assert.equal(cognac.label, 'Konyak');
  const byColor = await get(`/api/products?color=${encodeURIComponent(cognac.name)}`, 'tr');
  assert.equal(byColor.data.items[0].name, 'Deri çapraz çanta');
});

test('session settings, categories and gallery scene are translated; store name mark stays', async () => {
  const s = await get('/api/session', 'en');
  assert.equal(s.data.settings.store.tagline, 'Clothing, shoes and accessories in one harmony');
  assert.equal(s.data.settings.store.name, 'نَسَق');
  assert.equal(s.data.settings.shipping.zones[0].name, 'Istanbul');
  assert.deepEqual((await get('/api/categories', 'tr')).data.map((c) => c.name), ['Giyim', 'Ayakkabı', 'Aksesuar']);
  assert.equal((await get('/api/gallery/shoes', 'tr')).data.scene.title, 'Ayakkabı rafı');
});

test('error messages are translated, including messages with field names', async () => {
  const a = await get('/api/products/nope', 'en');
  assert.equal(a.status, 404);
  assert.equal(a.data.error, 'Product not found.');
  const b = await get('/api/products?page=0', 'tr');
  assert.equal(b.data.error, '«Sayfa» 1 ile 500 arasında bir tam sayı olmalıdır.');
  const c = await get('/api/products?page=0');
  assert.match(c.data.error, /الصفحة/);
});

test('translateMsg covers templated server messages', () => {
  const { translateMsg } = mods.i18n;
  assert.equal(translateMsg('لا يمكن نقل الطلب من «مؤكد» إلى «تم التسليم».', 'en'), 'The order can’t move from “Confirmed” to “Delivered”.');
  assert.equal(translateMsg('الرمز غير صحيح. تبقّى 2 محاولتان.', 'en'), 'Incorrect code. 2 attempts left.');
  assert.equal(translateMsg('لا يمكن النشر قبل استكمال: السعر المعتمد بالليرة، مقاس واحد على الأقل. احفظه مسودة.', 'tr'), 'Yayınlamadan önce tamamlayın: onaylı TL fiyatı, en az bir beden. Taslak olarak kaydedin.');
  assert.equal(translateMsg('نص غير معروف', 'en'), 'نص غير معروف');
});
