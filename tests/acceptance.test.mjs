// اختبارات القبول لمتجر نَسَق: رحلة العرض العملي + ضوابط الأمان (البند 10).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setupEnv, Client, key, checkoutBody, ROOT } from './helpers.mjs';

let server, base, mods;
before(async () => {
  setupEnv();
  const { createApp } = await import('../server/app.js');
  mods = {
    security: await import('../server/lib/security.js'),
    orders: await import('../server/lib/orders.js'),
    db: await import('../server/db.js'),
    crypto: await import('../server/lib/crypto.js'),
  };
  const app = createApp();
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());
beforeEach(() => mods.security.resetRateLimits());

const variantId = (slug, size, { minStock = 1 } = {}) => mods.db.q.get('SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.slug = ? AND v.size = ? AND v.stock >= ? ORDER BY v.id LIMIT 1', slug, size, minStock)?.id;
const stockOf = (id) => mods.db.q.get('SELECT stock FROM variants WHERE id = ?', id).stock;
const setStock = (id, n) => mods.db.q.run('UPDATE variants SET stock = ? WHERE id = ?', n, id);

/* ═════════ رحلة العرض العملي الكاملة (البند 9) ═════════ */
test('رحلة العرض: المالك يضيف جاكيت بلونين وصوره، الزبون يطلب، الموظف يشحن', async () => {
  const owner = new Client(base);
  assert.equal((await owner.adminLogin('owner@naseq.demo', 'Naseq@Owner2026')).status, 200);

  // 1) إنشاء جاكيت بلونين وعدة مقاسات ومخزون لكل تركيبة
  const sizes = ['S', 'M', 'L'];
  const colors = [{ key: 'c1', name: 'رملي', hex: '#B48A62' }, { key: 'c2', name: 'عنابي', hex: '#69323E' }];
  const variants = colors.flatMap((c, ci) => sizes.map((s, si) => ({ color_key: c.key, size: s, sku: `SUEDE-${ci}${si}`, stock: s === 'M' && ci === 1 ? 1 : 4 })));
  const created = await owner.post('/api/admin/products', { name: 'جاكيت سويدي', slug: 'suede-trucker-jacket', category: 'clothing', type: 'trucker', subtitle: 'سويد ناعم', description: 'جاكيت للعرض', price: 54900, status: 'draft', colors, variants });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const pid = created.data.id;
  const [sand, burg] = created.data.colors;

  // رفع صورة القطعة وحدها وعلى العارض لكل لون
  const kit = path.join(ROOT, 'demo-upload-kit');
  for (const [color, prefix] of [[sand, 'sand'], [burg, 'burgundy']]) {
    let refId = null;
    for (const [role, file] of [['alone', `suede-jacket-${prefix}-alone.png`], ['model', `suede-jacket-${prefix}-on-model.png`]]) {
      const fd = new FormData();
      fd.append('file', new Blob([fs.readFileSync(path.join(kit, file))], { type: 'image/png' }), file);
      fd.append('role', role); fd.append('color_id', String(color.id)); fd.append('source', 'demo-upload-kit'); fd.append('license', 'ملك المشروع');
      // صورة القطعة الأصلية أولًا، ثم صورة العارض المولّدة مربوطة بها مع ملاحظة المراجعة
      if (role === 'alone') fd.append('kind', 'photo');
      else { fd.append('kind', 'ai'); fd.append('ref_media_id', String(refId)); fd.append('review_note', 'اللون والطول والقَصّة مطابقة للصورة الأصلية'); }
      const up = await owner.req('POST', `/api/admin/products/${pid}/media`, { form: fd });
      assert.equal(up.status, 201, JSON.stringify(up.data));
      assert.match(up.data.url_lg, /\.webp$/);
      assert.match(up.data.url_avif, /\.avif$/);
      if (role === 'alone') refId = up.data.id; else { assert.equal(up.data.ref_media_id, refId); assert.equal(up.data.illustrative, 1); }
    }
  }
  // المسودة غير ظاهرة للزبائن
  const anon = new Client(base);
  assert.equal((await anon.get('/api/products/suede-trucker-jacket')).status, 404);

  // 2) النشر ووضعه ضمن القطع المميزة في معرض الملابس
  assert.equal((await owner.post(`/api/admin/products/${pid}/status`, { status: 'published' })).status, 200);
  const gal = await owner.get('/api/admin/galleries');
  const current = gal.data.products.filter((p) => p.category === 'clothing' && p.featured).sort((a, b) => a.featured_sort - b.featured_sort).map((p) => p.id);
  assert.equal((await owner.put('/api/admin/galleries/clothing', { product_ids: [pid, ...current], scene: { title: 'معرض الملابس', subtitle: '' } })).status, 200);

  // 3) الزبون يرى الجاكيت على العارض ويبدّل اللون ويختار المقاس ويطلب
  const g = await anon.get('/api/gallery/clothing');
  const jacket = g.data.items[0];
  assert.equal(jacket.slug, 'suede-trucker-jacket');
  for (const c of jacket.colors) assert.ok(jacket.media.some((m) => m.color_id === c.id && m.role === 'model'), 'صورة على العارض لكل لون');
  const v = jacket.variants.find((x) => x.color_id === burg.id && x.size === 'M');
  await anon.session();
  const order = await anon.post('/api/checkout', checkoutBody([{ variant_id: v.id, qty: 1 }], { payment_method: 'test' }), { headers: { 'idempotency-key': key() } });
  assert.equal(order.status, 201, JSON.stringify(order.data));
  const intent = order.data.next.split('/').pop();
  const paid = await anon.post(`/api/pay/test/${intent}`, { outcome: 'succeeded' });
  assert.equal(paid.data.result, 'paid');
  assert.equal(stockOf(v.id), 0, 'المخزون خُصم');

  // 4) يظهر الطلب في لوحة الإدارة، والموظف يغيّر الحالة ويضيف رقم التتبع
  const oid = mods.db.q.get('SELECT id FROM orders WHERE number = ?', order.data.number).id;
  const staff = new Client(base);
  assert.equal((await staff.adminLogin('staff@naseq.demo', 'Naseq@Staff2026')).status, 200);
  const list = await staff.get(`/api/admin/orders?q=${order.data.number}`);
  assert.equal(list.data.items[0].payment_status, 'paid');
  assert.equal((await staff.patch(`/api/admin/orders/${oid}`, { status: 'processing' })).status, 200);
  const noTrack = await staff.patch(`/api/admin/orders/${oid}`, { status: 'shipped' });
  assert.equal(noTrack.status, 400, 'الشحن يتطلب رقم تتبع');
  const shipped = await staff.patch(`/api/admin/orders/${oid}`, { status: 'shipped', carrier: 'سمسا', tracking_number: 'SMSA-123456' });
  assert.equal(shipped.data.status, 'shipped');
  const track = await anon.get(`/api/orders/track/${order.data.track_token}`);
  assert.equal(track.data.tracking_number, 'SMSA-123456');
});

/* ═════════ 5) نفاد المقاس، فشل الدفع، تكرار الشراء ═════════ */
test('نفاد المقاس: الخادم يرفض طلب مقاس نفد', async () => {
  const c = new Client(base); await c.session();
  const id = variantId('essential-cotton-tee', 'L', { minStock: 0 });
  setStock(id, 0);
  const r = await c.post('/api/checkout', checkoutBody([{ variant_id: id, qty: 1 }]), { headers: { 'idempotency-key': key() } });
  assert.equal(r.status, 409);
  assert.equal(r.data.code, 'OUT_OF_STOCK');
  assert.match(r.data.error, /لم تعد متوفرة/);
});

test('طلبان متزامنان على آخر قطعة: ينجح واحد فقط ولا يصبح المخزون سالبًا', async () => {
  const id = variantId('cotton-overshirt-jacket', 'M', { minStock: 0 });
  setStock(id, 1);
  const a = new Client(base), b = new Client(base);
  await a.session(); await b.session();
  const [r1, r2] = await Promise.all([
    a.post('/api/checkout', checkoutBody([{ variant_id: id, qty: 1 }]), { headers: { 'idempotency-key': key() } }),
    b.post('/api/checkout', checkoutBody([{ variant_id: id, qty: 1 }], { email: 'other@example.com' }), { headers: { 'idempotency-key': key() } }),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [201, 409]);
  assert.equal(stockOf(id), 0);
});

test('تكرار محاولة الشراء بنفس المفتاح (ضغط مزدوج) يعيد الطلب نفسه ويخصم مرة واحدة', async () => {
  const id = variantId('long-wool-coat', 'L', { minStock: 0 }); setStock(id, 5);
  const c = new Client(base); await c.session();
  const k = key(), body = checkoutBody([{ variant_id: id, qty: 2 }]);
  const [r1, r2] = await Promise.all([c.post('/api/checkout', body, { headers: { 'idempotency-key': k } }), c.post('/api/checkout', body, { headers: { 'idempotency-key': k } })]);
  assert.equal(r1.data.number, r2.data.number);
  assert.ok([r1.data.replayed, r2.data.replayed].includes(true));
  assert.equal(stockOf(id), 3);
  const diff = await c.post('/api/checkout', checkoutBody([{ variant_id: id, qty: 1 }]), { headers: { 'idempotency-key': k } });
  assert.equal(diff.status, 409, 'نفس المفتاح لبيانات مختلفة يُرفض');
});

test('فشل الدفع: يُلغى الطلب ويعود المخزون', async () => {
  const id = variantId('classic-leather-sneaker', '42', { minStock: 0 }); setStock(id, 3);
  const c = new Client(base); await c.session();
  const r = await c.post('/api/checkout', checkoutBody([{ variant_id: id, qty: 1 }], { payment_method: 'test' }), { headers: { 'idempotency-key': key() } });
  assert.equal(stockOf(id), 2);
  const res = await c.post(`/api/pay/test/${r.data.next.split('/').pop()}`, { outcome: 'failed' });
  assert.equal(res.data.result, 'failed');
  assert.equal(stockOf(id), 3);
  const t = await c.get(`/api/orders/track/${r.data.track_token}`);
  assert.equal(t.data.status, 'cancelled'); assert.equal(t.data.payment_status, 'failed');
});

test('الأسعار والشحن يُحسبان على الخادم ويُتجاهل أي سعر من المتصفح', async () => {
  const id = variantId('essential-cotton-tee', 'S', { minStock: 0 }); setStock(id, 5);
  const c = new Client(base); await c.session();
  const r = await c.post('/api/checkout', checkoutBody([{ variant_id: id, qty: 1, price: 1, unit_price: 1 }], { total: 1, shipping: 0 }), { headers: { 'idempotency-key': key() } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const o = mods.db.q.get('SELECT * FROM orders WHERE number = ?', r.data.number);
  // 899,90 ₺ + شحن إسطنبول 79,90 ₺ (تحت حد الشحن المجاني 1.500 ₺)
  assert.equal(o.subtotal, 89990); assert.equal(o.shipping, 7990); assert.equal(o.total, 97980); assert.equal(o.currency, 'TRY');
  assert.equal(o.phone, '+90 532 123 45 67');
});

/* ═════════ أمان: عزل الطلبات ═════════ */
test('عزل الطلبات: كل عميل يرى طلباته وحدها', async () => {
  const sara = new Client(base), khaled = new Client(base);
  await sara.customerLogin('sara@example.com');
  await khaled.customerLogin('khaled@example.com');
  const s = await sara.get('/api/account/orders'), k = await khaled.get('/api/account/orders');
  assert.ok(s.data.length > 0 && k.data.length > 0);
  const sNums = s.data.map((o) => o.number), kNums = k.data.map((o) => o.number);
  assert.equal(sNums.filter((n) => kNums.includes(n)).length, 0);
  const sOwners = mods.db.q.all(`SELECT DISTINCT email FROM orders WHERE number IN (${sNums.map(() => '?').join(',')})`, ...sNums).map((r) => r.email);
  assert.deepEqual(sOwners, ['sara@example.com']);
  assert.equal((await khaled.get(`/api/account/orders/${sNums[0]}`)).status, 404, 'خالد لا يصل لطلب سارة');
  assert.equal((await new Client(base).get('/api/account/orders')).status, 401);
  // تتبع الضيف برابط عشوائي فقط
  assert.equal((await new Client(base).get('/api/orders/track/' + 'A'.repeat(32))).status, 404);
  const tok = mods.db.q.get('SELECT track_token FROM orders LIMIT 1').track_token;
  assert.ok(tok.length >= 32);
});

/* ═════════ أمان: صلاحيات الموظف ═════════ */
test('صلاحيات الموظف: يحدّث الشحنة، ويُرفض تغيير الأدوار أو الدفع أو المنتجات', async () => {
  const staff = new Client(base);
  await staff.adminLogin('staff@naseq.demo', 'Naseq@Staff2026');
  const oid = mods.db.q.get("SELECT id FROM orders WHERE status = 'confirmed' LIMIT 1").id;
  assert.equal((await staff.patch(`/api/admin/orders/${oid}`, { carrier: 'أرامكس', tracking_number: 'ARX-1' })).status, 200);
  const ownerId = mods.db.q.get("SELECT id FROM users WHERE email = 'staff@naseq.demo'").id;
  assert.equal((await staff.patch(`/api/admin/users/${ownerId}`, { role: 'owner' })).status, 403);
  assert.equal((await staff.get('/api/admin/users')).status, 403);
  assert.equal((await staff.put('/api/admin/settings/payments', { cod_enabled: false, test_enabled: false })).status, 403);
  assert.equal((await staff.put('/api/admin/settings/store', { name: 'x', currency: 'USD', currency_label: '$' })).status, 403);
  assert.equal((await staff.get('/api/admin/products')).status, 403);
  assert.equal((await staff.get('/api/admin/audit')).status, 403);
  assert.ok(mods.db.q.get("SELECT 1 FROM audit_log WHERE action = 'permission_denied' AND actor_email = 'staff@naseq.demo'"));
  assert.ok(mods.db.q.get("SELECT 1 FROM security_log WHERE type = 'permission_denied'"));
  assert.equal((await new Client(base).get('/api/admin/orders')).status, 401, 'المسارات الإدارية محمية');
});

/* ═════════ أمان: إشعار الدفع ═════════ */
test('إشعار الدفع: توقيع، مطابقة المبلغ والعملة، وعدم تكرار المعالجة', async () => {
  const { signPayload } = mods.orders;
  const id = variantId('polished-leather-loafer', '42', { minStock: 0 }); setStock(id, 4);
  const c = new Client(base); await c.session();
  const r = await c.post('/api/checkout', checkoutBody([{ variant_id: id, qty: 1 }], { payment_method: 'test' }), { headers: { 'idempotency-key': key() } });
  const pay = mods.db.q.get('SELECT * FROM payments WHERE intent_id = ?', r.data.next.split('/').pop());
  const send = (evt, sig) => { const raw = JSON.stringify(evt); return new Client(base).req('POST', '/api/payments/webhook', { raw, headers: { 'content-type': 'application/json', 'naseq-signature': sig ?? signPayload(raw) } }); };
  const good = { id: 'evt_t1', type: 'payment.succeeded', data: { intent_id: pay.intent_id, amount: pay.amount, currency: pay.currency } };
  assert.equal((await send(good, 't=1,v1=bad')).status, 400, 'توقيع خاطئ');
  assert.equal((await send(good, `t=${Math.floor(Date.now() / 1000) - 3600},v1=${mods.crypto.hmac('whsec_test', 'x')}`)).status, 400, 'توقيع قديم');
  assert.equal((await send({ ...good, id: 'evt_t0', data: { ...good.data, amount: 1 } })).data.result, 'amount_mismatch');
  assert.equal((await send({ ...good, id: 'evt_t00', data: { ...good.data, currency: 'USD' } })).data.result, 'amount_mismatch');
  assert.equal(mods.db.q.get('SELECT payment_status FROM orders WHERE id = ?', pay.order_id).payment_status, 'pending');
  assert.equal((await send(good)).data.result, 'paid');
  assert.equal((await send(good)).data.result, 'duplicate', 'نفس الحدث لا يُعالج مرتين');
  assert.equal((await send({ ...good, id: 'evt_t2' })).data.result, 'already_final');
  assert.equal(stockOf(id), 3, 'المخزون خُصم مرة واحدة');
  assert.equal(mods.db.q.get('SELECT COUNT(*) n FROM payments WHERE order_id = ? AND status = ?', pay.order_id, 'succeeded').n, 1);
});

/* ═════════ أمان: رموز التحقق وتحديد المعدل ═════════ */
test('رمز التحقق: خمس محاولات، استخدام لمرة واحدة، وحدّ لعدد الطلبات برسالة عربية', async () => {
  const c = new Client(base); await c.session();
  const email = 'otp-test@example.com';
  await c.post('/api/auth/otp/request', { email });
  const code = (await c.get(`/api/dev/mailbox?email=${email}`)).data[0].text.match(/\b(\d{6})\b/)[1];
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/auth/otp/verify', { email, code: wrong })).status, 400);
  const blocked = await c.post('/api/auth/otp/verify', { email, code });
  assert.equal(blocked.status, 400, 'بعد 5 محاولات خاطئة يُبطل الرمز');
  // رمز صحيح يُستخدم مرة واحدة
  mods.db.q.run('DELETE FROM otp_codes WHERE email = ?', email);
  await c.post('/api/auth/otp/request', { email });
  const code2 = (await c.get(`/api/dev/mailbox?email=${email}`)).data[0].text.match(/\b(\d{6})\b/)[1];
  assert.equal((await c.post('/api/auth/otp/verify', { email, code: code2, name: 'عميل اختبار', consent: true })).status, 200); // حساب جديد: الاسم والموافقة (الميزة ب)
  const c2 = new Client(base); await c2.session();
  assert.equal((await c2.post('/api/auth/otp/verify', { email, code: code2 })).status, 400, 'لا يُعاد استخدام الرمز');
  // تحديد المعدل
  mods.security.resetRateLimits();
  const c3 = new Client(base); await c3.session();
  let last;
  for (let i = 0; i < 7; i++) { mods.db.q.run("DELETE FROM otp_codes WHERE email = 'flood@example.com'"); last = await c3.post('/api/auth/otp/request', { email: 'flood@example.com' }); }
  assert.equal(last.status, 429);
  assert.match(last.data.error, /عدد المحاولات كبير/);
  assert.ok(mods.db.q.get("SELECT 1 FROM security_log WHERE type = 'rate_limited'"));
});

test('تسجيل دخول الإدارة: محاولات فاشلة تُسجَّل ويُطبّق الحد', async () => {
  const c = new Client(base);
  let r;
  for (let i = 0; i < 6; i++) r = await c.adminLogin('owner@naseq.demo', 'wrong-password');
  assert.equal(r.status, 429);
  assert.ok(mods.db.q.get("SELECT COUNT(*) n FROM security_log WHERE type = 'login_failed'").n >= 5);
  const row = mods.db.q.get("SELECT details FROM security_log WHERE type = 'login_failed' LIMIT 1");
  assert.ok(!row.details.includes('wrong-password'), 'لا تُسجّل كلمة المرور');
});

/* ═════════ أمان: CSRF والجلسات والترويسات ═════════ */
test('CSRF والجلسات وترويسات الأمان', async () => {
  const c = new Client(base); await c.session();
  const noToken = await c.req('POST', '/api/cart/quote', { body: { items: [] }, headers: { 'x-csrf-token': '' } });
  assert.equal(noToken.status, 403); assert.equal(noToken.data.code, 'CSRF');
  const r = await new Client(base).req('GET', '/api/session');
  const cookie = r.headers.getSetCookie()[0];
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Lax/);
  const admin = new Client(base);
  const login = await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@naseq.demo', password: 'Naseq@Owner2026' }) });
  assert.match(login.headers.getSetCookie()[0], /SameSite=Strict/);
  const h = (await fetch(base + '/')).headers;
  assert.match(h.get('content-security-policy'), /script-src 'self'/);
  assert.match(h.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(h.get('x-content-type-options'), 'nosniff');
  assert.equal(h.get('x-powered-by'), null);
  void admin;
});

/* ═════════ أمان: المدخلات والاستعلامات والمحتوى ═════════ */
test('التحقق من المدخلات: حقن SQL، ملف ليس صورة، ونص HTML يُخزَّن كنص', async () => {
  const anon = new Client(base);
  const inj = await anon.get(`/api/products?q=${encodeURIComponent("' OR 1=1; DROP TABLE products; --")}`);
  assert.equal(inj.status, 200); assert.equal(inj.data.total, 0);
  assert.ok(mods.db.q.get('SELECT COUNT(*) n FROM products').n > 0);
  assert.equal((await anon.get('/api/products?min=abc')).status, 400);
  const owner = new Client(base); await owner.adminLogin('owner@naseq.demo', 'Naseq@Owner2026');
  const fd = new FormData(); fd.append('file', new Blob(['<?php echo 1; ?>'], { type: 'image/png' }), 'x.png'); fd.append('role', 'alone');
  const up = await owner.req('POST', '/api/admin/products/1/media', { form: fd });
  assert.equal(up.status, 400); assert.match(up.data.error, /ليس صورة/);
  const bad = await owner.post('/api/admin/products', { name: 'x', slug: 'BAD SLUG', category: 'clothing', price: 1, colors: [{ name: 'a', hex: '#000000' }], variants: [] });
  assert.equal(bad.status, 400);
  const xss = '<img src=x onerror=alert(1)>';
  const p = await owner.post('/api/admin/products', { name: xss, slug: 'xss-test', category: 'clothing', price: 100, status: 'published', colors: [{ key: 'a', name: xss, hex: '#000000' }], variants: [{ color_key: 'a', size: 'M', sku: 'XSS-1', stock: 1 }] });
  assert.equal(p.status, 201);
  assert.equal((await anon.get('/api/products/xss-test')).data.name, xss, 'يُخزّن كنص ويُرمَّز عند العرض في الواجهة');
  // ترميز العرض في الواجهة: يُفحص هنا إن كانت الواجهة موجودة (المستودع الموحّد)، وفي naseq-web باختباراته
  const corePath = [path.join(ROOT, 'public/js/store/core.js'), path.join(ROOT, '../naseq-web/public/js/store/core.js')].find((f) => fs.existsSync(f));
  if (corePath) assert.match(fs.readFileSync(corePath, 'utf8'), /export const esc/);
  const negStock = await owner.put(`/api/admin/products/${p.data.id}`, { name: 'x2', slug: 'xss-test', category: 'clothing', price: 100, colors: [{ id: p.data.colors[0].id, name: 'a', hex: '#000000' }], variants: [{ color_key: String(p.data.colors[0].id), size: 'M', sku: 'XSS-1', stock: -5 }] });
  assert.equal(negStock.status, 400);
});

/* ═════════ سجل التدقيق ═════════ */
test('سجل التدقيق: تغيير الأدوار والأسعار والمخزون وحالات الطلب، دون أسرار، ومتاح للمالك', async () => {
  const owner = new Client(base); await owner.adminLogin('owner@naseq.demo', 'Naseq@Owner2026');
  const cat = mods.db.q.get("SELECT id FROM users WHERE email = 'catalog@naseq.demo'").id;
  assert.equal((await owner.patch(`/api/admin/users/${cat}`, { permissions: ['products'], password: 'NewSecretPass123' })).status, 200);
  const prod = await owner.get('/api/admin/products/1');
  const body = { ...prod.data, price: prod.data.price + 1000, colors: prod.data.colors.map((c) => ({ ...c, key: String(c.id) })), variants: prod.data.variants.map((x) => ({ ...x, color_key: String(x.color_id), stock: x.stock + 1 })) };
  assert.equal((await owner.put('/api/admin/products/1', body)).status, 200);
  const log = await owner.get('/api/admin/audit');
  const actions = log.data.map((r) => r.action);
  for (const a of ['user_updated', 'price_changed', 'stock_changed', 'order_updated']) assert.ok(actions.includes(a), a);
  const all = JSON.stringify(mods.db.q.all('SELECT details FROM audit_log')) + JSON.stringify(mods.db.q.all('SELECT details FROM security_log'));
  for (const s of ['NewSecretPass123', 'Naseq@Owner2026', 'wrong-password', 'whsec_test']) assert.ok(!all.includes(s), `لا يحتوي ${s}`);
  const sec = await owner.get('/api/admin/audit?kind=security');
  assert.ok(sec.data.length > 0);
});

/* ═════════ التحقق الإضافي للإدارة ═════════ */
test('TOTP: تفعيل التحقق الإضافي ثم يصبح مطلوبًا عند الدخول', async () => {
  const owner = new Client(base); await owner.adminLogin('catalog@naseq.demo', 'NewSecretPass123');
  const setup = await owner.post('/api/admin/mfa/setup', {});
  assert.match(setup.data.qr, /^data:image\/png/);
  const now = Date.now();
  const code = mods.crypto.totpAt(setup.data.secret, Math.floor(now / 30000));
  assert.equal((await owner.post('/api/admin/mfa/enable', { code })).status, 200);
  const again = new Client(base);
  const r = await again.adminLogin('catalog@naseq.demo', 'NewSecretPass123');
  assert.equal(r.data.mfa, true);
  assert.equal((await again.get('/api/admin/products')).status, 401, 'لا وصول قبل الرمز');
  assert.equal((await again.post('/api/admin/mfa/verify', { code })).status, 400, 'لا يُعاد استخدام الرمز نفسه');
  const next = mods.crypto.totpAt(setup.data.secret, Math.floor(now / 30000) + 1);
  assert.equal((await again.post('/api/admin/mfa/verify', { code: next })).status, 200);
  assert.equal((await again.get('/api/admin/products')).status, 200);
});

/* ═════════ تغيير الهوية لمحل آخر ═════════ */
test('إعادة تهيئة الهوية: اسم وشعار وألوان وعملة محل آخر', async () => {
  const owner = new Client(base); await owner.adminLogin('owner@naseq.demo', 'Naseq@Owner2026');
  const fd = new FormData(); fd.append('purpose', 'logo');
  fd.append('file', new Blob([fs.readFileSync(path.join(ROOT, 'demo-upload-kit/alt-store-logo-miraa.png'))], { type: 'image/png' }), 'logo.png');
  const logo = await owner.req('POST', '/api/admin/uploads', { form: fd });
  assert.equal(logo.status, 200);
  assert.equal((await owner.put('/api/admin/settings/store', { name: 'مِرآة', name_en: 'MIRAA', tagline: 'متجر تجريبي آخر', currency: 'AED', currency_label: 'د.إ', minor_units: 2 })).status, 200);
  assert.equal((await owner.put('/api/admin/settings/brand', { colors: { ivory: '#F5F7FA', charcoal: '#1F3A5F', sand: '#C8A24A', burgundy: '#8B2E3C', olive: '#4F6D5A' }, logo_url: logo.data.url, mark_url: logo.data.url, mark_light_url: logo.data.url, wordmark: 'MIRAA' })).status, 200);
  const s = await new Client(base).get('/api/session');
  assert.equal(s.data.settings.store.name, 'مِرآة');
  assert.equal(s.data.settings.store.currency, 'AED');
  assert.equal(s.data.settings.brand.colors.charcoal, '#1F3A5F');
  assert.equal(s.data.settings.brand.logo_url, logo.data.url);
  assert.equal((await owner.put('/api/admin/settings/brand', { colors: { ivory: 'red' } })).status, 400);
});

/* ═════════ فحص الأسرار ═════════ */
test('لا أسرار في المستودع أو ملفات الواجهة', async () => {
  const { execFileSync } = await import('node:child_process');
  const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts/scan-secrets.mjs')]).toString();
  assert.match(out, /لا أسرار/);
});
