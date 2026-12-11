// اختبارات الواجهة البرمجية العامة (تطبيق الجوال وواجهة Netlify) وCORS وفحص النطاق.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupEnv, Client } from './helpers.mjs';

const WEB = 'https://naseq-web.netlify.app';
const EVIL = 'https://evil.example';
let server, base, mods;

before(async () => {
  setupEnv();
  process.env.ALLOWED_ORIGINS = `${WEB}, http://localhost:8888`;
  const { createApp } = await import('../server/app.js');
  mods = { security: await import('../server/lib/security.js'), db: await import('../server/db.js') };
  const app = createApp();
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());
beforeEach(() => mods.security.resetRateLimits());

const ADMIN_ONLY_KEYS = ['source', 'license', 'password_hash', 'totp_secret', 'permissions', 'request_hash', 'idempotency_key'];
const noAdminKeys = (obj) => { const s = JSON.stringify(obj); for (const k of ADMIN_ONLY_KEYS) assert.ok(!s.includes(`"${k}"`), `لا يجب كشف ${k}`); };

test('فحص الصحة /api/health', async () => {
  const r = await new Client(base).get('/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  assert.equal(r.data.db, true);
  assert.deepEqual(Object.keys(r.data).sort(), ['db', 'env', 'ok', 'uptime_s']);
});

test('الأقسام مع عدد المنتجات المنشورة', async () => {
  const r = await new Client(base).get('/api/categories');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.map((c) => c.slug), ['clothing', 'shoes', 'accessories']);
  assert.ok(r.data.every((c) => Number.isInteger(c.products) && c.products > 0));
});

test('قائمة المنتجات: ترقيم وفلترة بالقسم وبحث وترتيب ومميزة', async () => {
  const c = new Client(base);
  const p1 = await c.get('/api/products?category=shoes&limit=2&page=1');
  assert.equal(p1.status, 200);
  assert.equal(p1.data.items.length, 2);
  assert.ok(p1.data.items.every((p) => p.category === 'shoes'));
  assert.equal(p1.data.limit, 2);
  assert.ok(p1.data.pages >= 2);
  const p2 = await c.get('/api/products?category=shoes&limit=2&page=2');
  assert.notEqual(p2.data.items[0].id, p1.data.items[0].id, 'الصفحة الثانية مختلفة');

  const sorted = await c.get('/api/products?sort=price_asc&limit=48');
  const prices = sorted.data.items.map((p) => p.price);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));

  const name = sorted.data.items[0].name.split(' ')[0];
  const found = await c.get(`/api/products?q=${encodeURIComponent(name)}`);
  assert.ok(found.data.items.length >= 1 && found.data.items.every((p) => p.name.includes(name) || p.subtitle.includes(name)));

  const feat = await c.get('/api/products?featured=1&limit=48');
  assert.ok(feat.data.items.length > 0 && feat.data.items.every((p) => p.featured));

  assert.equal((await c.get('/api/products?category=cars')).status, 400);
  assert.equal((await c.get('/api/products?limit=1000')).status, 400);
  noAdminKeys(sorted.data);
  // المسودات لا تظهر
  const draftSlug = mods.db.q.get("SELECT slug FROM products WHERE status != 'published' LIMIT 1")?.slug;
  if (draftSlug) assert.equal((await c.get(`/api/products/${draftSlug}`)).status, 404);
});

test('تفاصيل المنتج: ألوان ومقاسات ومخزون وصور بدون بيانات إدارية', async () => {
  const c = new Client(base);
  const slug = (await c.get('/api/products?category=clothing&limit=1')).data.items[0].slug;
  const r = await c.get(`/api/products/${slug}`);
  assert.equal(r.status, 200);
  const p = r.data;
  for (const k of ['id', 'slug', 'name', 'price', 'colors', 'sizes', 'variants', 'media', 'description', 'size_guide']) assert.ok(k in p, k);
  assert.ok(p.colors.length && p.colors.every((x) => /^#[0-9A-Fa-f]{6}$/.test(x.hex) && typeof x.in_stock === 'boolean'));
  assert.ok(p.variants.every((v) => Number.isInteger(v.stock) && v.stock >= 0 && p.sizes.includes(v.size)));
  assert.ok(p.media.every((m) => m.url_lg.startsWith('/media/')));
  noAdminKeys(p);
  assert.equal((await c.get('/api/products/no-such-product')).status, 404);
});

test('CORS: النطاق المسموح يحصل على الترويسات مع الكوكيز، والغريب لا', async () => {
  const ok = await fetch(`${base}/api/products?limit=1`, { headers: { Origin: WEB } });
  assert.equal(ok.headers.get('access-control-allow-origin'), WEB);
  assert.equal(ok.headers.get('access-control-allow-credentials'), 'true');
  assert.match(ok.headers.get('vary') || '', /Origin/);

  const no = await fetch(`${base}/api/products?limit=1`, { headers: { Origin: EVIL } });
  assert.equal(no.headers.get('access-control-allow-origin'), null);

  const pre = await fetch(`${base}/api/cart/quote`, { method: 'OPTIONS', headers: { Origin: WEB, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-csrf-token' } });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-headers'), /X-CSRF-Token/);
  assert.equal(pre.headers.get('access-control-allow-origin'), WEB);

  const preBad = await fetch(`${base}/api/cart/quote`, { method: 'OPTIONS', headers: { Origin: EVIL, 'Access-Control-Request-Method': 'POST' } });
  assert.equal(preBad.status, 403);
  assert.equal(preBad.headers.get('access-control-allow-origin'), null);
});

test('CORS: مسارات الإدارة لا تُفتح لأي نطاق آخر', async () => {
  const r = await fetch(`${base}/api/admin/me`, { headers: { Origin: WEB } });
  assert.equal(r.headers.get('access-control-allow-origin'), null);
  const pre = await fetch(`${base}/api/admin/login`, { method: 'OPTIONS', headers: { Origin: WEB, 'Access-Control-Request-Method': 'POST' } });
  assert.equal(pre.status, 403);
  // حتى بدون CORS: طلب دخول من نطاق الواجهة يُرفض على الخادم
  const login = await fetch(`${base}/api/admin/login`, { method: 'POST', headers: { Origin: WEB, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@naseq.demo', password: 'Naseq@Owner2026' }) });
  assert.equal(login.status, 403);
});

test('فحص النطاق: طلب يغيّر البيانات من نطاق غريب يُرفض حتى مع رمز CSRF صحيح', async () => {
  const c = new Client(base);
  await c.session();
  const evil = await c.post('/api/cart/quote', { items: [] }, { headers: { origin: EVIL } });
  assert.equal(evil.status, 403);
  assert.equal(evil.data.code, 'ORIGIN');
  const good = await c.post('/api/cart/quote', { items: [] }, { headers: { origin: WEB } });
  assert.equal(good.status, 200);
  const self = await c.post('/api/cart/quote', { items: [] }, { headers: { origin: base } });
  assert.equal(self.status, 200);
  // تطبيق الجوال (بلا Origin) يعتمد على رمز CSRF كما كان
  assert.equal((await c.post('/api/cart/quote', { items: [] })).status, 200);
  const noCsrf = await c.post('/api/cart/quote', { items: [] }, { headers: { 'x-csrf-token': 'wrong' } });
  assert.equal(noCsrf.status, 403);
  const logged = mods.db.q.get("SELECT COUNT(*) n FROM security_log WHERE type = 'origin_rejected'").n;
  assert.ok(logged >= 1);
});

test('رحلة تطبيق الجوال: جلسة ← تسعير ← طلب ← تتبع', async () => {
  const c = new Client(base);
  const s = await c.session();
  assert.ok(s.csrf && s.settings.store);
  const v = mods.db.q.get("SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.status = 'published' AND v.stock >= 2 LIMIT 1").id;
  const quote = await c.post('/api/cart/quote', { items: [{ variant_id: v, qty: 1 }] });
  assert.equal(quote.status, 200);
  assert.ok(quote.data.total > 0);
  const zone = quote.data.zones?.[0]?.id || 'riyadh';
  const order = await c.post('/api/checkout', { name: 'عميل الجوال', email: 'mobile@example.com', phone: '05551234567', zone_id: zone, payment_method: 'cod', address: { city: 'مدينة', district: 'حي', street: 'شارع ١' }, items: [{ variant_id: v, qty: 1 }] }, { headers: { 'idempotency-key': 'mobile-test-key-0123456789' } });
  assert.equal(order.status, 201, JSON.stringify(order.data));
  assert.equal(mods.db.q.get('SELECT phone FROM orders WHERE number = ?', order.data.number).phone, '+90 555 123 45 67', 'الجوال يُحفظ بالصيغة الدولية');
  const track = await c.get(`/api/orders/track/${order.data.track_token}`);
  assert.equal(track.status, 200);
  assert.equal(track.data.number, order.data.number);
});

test('الجوال التركي: ‎+90‎ بأي صيغة إدخال، ويُرفض غير الجوال', () => {
  const { normalizePhone } = mods.security;
  for (const raw of ['+90 532 123 45 67', '+905321234567', '0532 123 45 67', '05321234567', '532 123 4567', '0090 532 123 45 67', '(0532) 123-45-67', '+90 05321234567']) assert.equal(normalizePhone(raw, 'TR'), '+90 532 123 45 67', raw);
  for (const bad of ['0551234567', '+90 212 000 00 00', '+966 55 123 4567', '12345', '+90 532 123 45']) assert.throws(() => normalizePhone(bad, 'TR'), /\+90/, bad);
  assert.equal(normalizePhone('+966551234567', 'SA'), '0551234567');
});

test('كل مسار في الخادم موثّق في openapi.yaml', async () => {
  const fs = await import('node:fs');
  const spec = fs.readFileSync(new URL('../openapi.yaml', import.meta.url), 'utf8');
  const documented = new Set([...spec.matchAll(/^ {2}(\/api\/[^:\s]+):\s*$/gm)].map((m) => m[1]));
  const { router: store } = await import('../server/routes/store.js');
  const { router: admin } = await import('../server/routes/admin.js');
  const norm = (p) => p.replace(/:(\w+)/g, '{$1}');
  const routes = [
    ...store.stack.filter((l) => l.route).map((l) => norm(l.route.path)),
    ...admin.stack.filter((l) => l.route).map((l) => '/api/admin' + norm(l.route.path)),
    '/api/health',
  ];
  const missing = [...new Set(routes)].filter((r) => !documented.has(r));
  assert.deepEqual(missing, [], 'مسارات غير موثقة');
});

test('حالة دخول الإدارة بلا 401 وبلا بيانات', async () => {
  const c = new Client(base);
  const r = await c.get('/api/admin/status');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { signed_in: false, mfa_pending: false });
  await c.adminLogin('owner@naseq.demo', 'Naseq@Owner2026');
  assert.deepEqual((await c.get('/api/admin/status')).data, { signed_in: true, mfa_pending: false });
  // جلسة عميل لا تُعد دخولًا إداريًا
  const cust = new Client(base);
  await cust.customerLogin('sara@example.com');
  assert.equal((await cust.get('/api/admin/status')).data.signed_in, false);
});

test('نوع الصورة (kind): رسم/تصوير/مولّدة، والمولّدة موسومة توضيحية', async () => {
  const anon = new Client(base);
  const p = (await anon.get('/api/products?category=clothing&limit=1')).data.items[0];
  const full = (await anon.get(`/api/products/${p.slug}`)).data;
  assert.ok(full.media.every((m) => ['drawing', 'photo', 'ai'].includes(m.kind)), 'كل صورة لها نوع صالح');
  const owner = new Client(base);
  await owner.adminLogin('owner@naseq.demo', 'Naseq@Owner2026');
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 40, height: 50, channels: 3, background: '#CAB39A' } }).png().toBuffer();
  const up = async (fields) => {
    const fd = new FormData();
    fd.append('file', new Blob([png], { type: 'image/png' }), 'x.png');
    fd.append('source', 'اختبار'); fd.append('license', 'اختبار');
    for (const [k, val] of Object.entries(fields)) fd.append(k, val);
    return owner.req('POST', `/api/admin/products/${full.id}/media`, { form: fd });
  };
  const photo = await up({ role: 'alone', illustrative: '0' });
  assert.equal(photo.status, 201);
  assert.equal(photo.data.kind, 'photo');
  assert.equal(photo.data.illustrative, 0);
  // صورة عارض مولّدة بلا صورة أصلية مرجعية أو بلا ملاحظة مراجعة ← مرفوضة
  assert.equal((await up({ role: 'model', illustrative: '1' })).status, 400);
  assert.equal((await up({ role: 'model', kind: 'ai', ref_media_id: String(photo.data.id) })).status, 400);
  const ai = await up({ role: 'model', kind: 'ai', ref_media_id: String(photo.data.id), review_note: 'طابقتُ اللون والطول والقَصّة' });
  assert.equal(ai.status, 201, JSON.stringify(ai.data));
  assert.equal(ai.data.kind, 'ai');
  assert.equal(ai.data.illustrative, 1);
  assert.equal(ai.data.ref_media_id, photo.data.id);
  // صورة مولّدة لا تصلح مرجعًا لصورة مولّدة أخرى
  assert.equal((await up({ role: 'model', kind: 'ai', ref_media_id: String(ai.data.id), review_note: 'مرجع غير صالح' })).status, 400);
  const after = (await anon.get(`/api/products/${p.slug}`)).data.media.find((m) => m.id === ai.data.id);
  assert.equal(after.kind, 'ai', 'النوع يصل للمتجر');
});
