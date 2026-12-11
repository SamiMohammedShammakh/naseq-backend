// اختيار العملة: الليرة عملة المحاسبة الوحيدة، والدولار والريال للعرض التقريبي.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setupEnv, Client, key, checkoutBody } from './helpers.mjs';

let server, base, mods;
before(async () => {
  setupEnv();
  const { createApp } = await import('../server/app.js');
  mods = { security: await import('../server/lib/security.js'), db: await import('../server/db.js'), currency: await import('../server/lib/currency.js') };
  const app = createApp();
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());
beforeEach(() => mods.security.resetRateLimits());

const owner = async () => { const c = new Client(base); await c.session(); await c.adminLogin('owner@naseq.demo', 'Naseq@Owner2026'); return c; };

test('التحويل: نفس المتجهات المشتركة مع الواجهة والتطبيق، وتقريب صحيح لكل عملة بأعداد صحيحة', () => {
  const { cases } = JSON.parse(fs.readFileSync(new URL('./fixtures/currency-vectors.json', import.meta.url), 'utf8'));
  for (const c of cases) assert.equal(mods.currency.convertMinor(c.minor_try, c.rate), c.expected, c.name);
  assert.throws(() => mods.currency.convertMinor(10.5, 42500000), /عددًا صحيحًا/);
  assert.throws(() => mods.currency.convertMinor(100, 0), /غير صالح/);
  assert.throws(() => mods.currency.convertMinor(100, -5), /غير صالح/);
  // قراءة السعر من نص بلا أعداد عشرية: 42.5 و42,5 و0.000001؛ رفض الصفر والسالب والصيغ العلمية
  assert.equal(mods.currency.parseRate('42.5'), 42500000);
  assert.equal(mods.currency.parseRate('42,5'), 42500000);
  assert.equal(mods.currency.parseRate('0.000001'), 1);
  for (const bad of ['0', '0.0', '-3', '1e3', 'abc', '', '1.1234567', null]) assert.equal(mods.currency.parseRate(bad), null, String(bad));
});

test('الجلسة تعرض العملات وأسعارها، والليرة أساس بسعر 1', async () => {
  const s = await new Client(base).session();
  assert.equal(s.settings.fx.base, 'TRY');
  assert.equal(s.settings.fx.enabled, true);
  assert.deepEqual(s.settings.fx.currencies.map((c) => c.code), ['TRY', 'SAR', 'USD']);
  const tr = s.settings.fx.currencies.find((c) => c.code === 'TRY');
  assert.equal(tr.rate, 1000000);
  assert.ok(s.settings.fx.currencies.every((c) => Number.isInteger(c.rate) && c.rate > 0 && c.label && c.updated_at));
});

test('الإدارة: تعديل السعر يدويًا يُسجَّل في التدقيق، ويُرفض الصفر والسالب، والتغيّر الشاذ يحتاج تأكيدًا', async () => {
  const c = await owner();
  const list = await c.get('/api/admin/exchange-rates');
  assert.equal(list.status, 200);
  assert.equal(list.data.auto_enabled, false, 'التحديث التلقائي معطّل بلا مفتاح');
  for (const rate of ['0', '-1', 'abc', '']) assert.equal((await c.put('/api/admin/exchange-rates/USD', { rate })).status, 400, `رفض ${rate}`);
  assert.equal((await c.put('/api/admin/exchange-rates/TRY', { rate: '2' })).status, 400, 'عملة الأساس لا تُعدّل');
  const ok = await c.put('/api/admin/exchange-rates/USD', { rate: '52.25' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.to, 52250000);
  const jump = await c.put('/api/admin/exchange-rates/USD', { rate: '80' });
  assert.equal(jump.status, 409);
  assert.equal(jump.data.code, 'RATE_JUMP');
  assert.ok(jump.data.change_pct > 25);
  assert.equal(mods.db.q.get("SELECT rate_per_unit r FROM exchange_rates WHERE currency = 'USD'").r, 52250000, 'لم يُحفظ دون تأكيد');
  const conf = await c.put('/api/admin/exchange-rates/USD', { rate: '80', confirm: true });
  assert.equal(conf.status, 200);
  assert.equal(conf.data.jump_confirmed, true);
  await c.put('/api/admin/exchange-rates/USD', { rate: '50', confirm: true });
  const logs = mods.db.q.all("SELECT details FROM audit_log WHERE action = 'exchange_rate_changed' AND entity_id = 'USD'");
  assert.equal(logs.length, 3);
  assert.ok(logs.some((l) => JSON.parse(l.details).jump_confirmed === true));
  const auto = await c.post('/api/admin/exchange-rates/refresh', {});
  assert.equal(auto.status, 400);
  assert.equal(auto.data.code, 'AUTO_RATES_OFF');
});

test('الإدارة: موظف الطلبات لا يعدّل الأسعار، والزائر لا يصل', async () => {
  const staff = new Client(base); await staff.session(); await staff.adminLogin('staff@naseq.demo', 'Naseq@Staff2026');
  assert.equal((await staff.put('/api/admin/exchange-rates/USD', { rate: '51' })).status, 403);
  const anon = new Client(base); await anon.session();
  assert.equal((await anon.get('/api/admin/exchange-rates')).status, 401);
});

test('طلب كامل بعملة عرض الدولار يُحاسَب بالليرة، ويُحفظ معه سعر العرض للمراجعة فقط', async () => {
  const c = new Client(base); await c.session();
  const p = (await c.get('/api/products?category=shoes&limit=1')).data.items[0];
  const full = (await c.get('/api/products/' + p.slug)).data;
  const v = full.variants.find((x) => x.stock > 0);
  const items = [{ variant_id: v.id, qty: 1 }];
  const qt = (await c.post('/api/cart/quote', { items, zone_id: 'istanbul' })).data;
  assert.equal(qt.currency, 'TRY');
  const r = await c.post('/api/checkout', checkoutBody(items, { display_currency: 'USD' }), { headers: { 'idempotency-key': key() } });
  assert.equal(r.status, 201);
  const o = mods.db.q.get('SELECT * FROM orders WHERE number = ?', r.data.number);
  assert.equal(o.currency, 'TRY');
  assert.equal(o.total, qt.total, 'المبلغ المحاسبي نفسه بالليرة');
  assert.equal(o.subtotal, qt.subtotal);
  assert.equal(o.display_currency, 'USD');
  const usd = mods.db.q.get("SELECT rate_per_unit r FROM exchange_rates WHERE currency = 'USD'").r;
  assert.equal(o.display_rate, usd, 'السعر من الخادم وقت الطلب');
  const track = (await c.get('/api/orders/track/' + r.data.track_token)).data;
  assert.equal(track.total, qt.total);
  assert.equal(track.display_total, mods.currency.convertMinor(qt.total, usd));
  // تغيير السعر لاحقًا لا يغيّر الطلب
  const own = await owner();
  await own.put('/api/admin/exchange-rates/USD', { rate: '55' });
  assert.equal(mods.db.q.get('SELECT display_rate FROM orders WHERE id = ?', o.id).display_rate, usd);
  assert.equal(mods.db.q.get('SELECT total FROM orders WHERE id = ?', o.id).total, qt.total);
  // عملة عرض غير مدعومة تُرفض، والطلب بلا عملة عرض = ليرة
  assert.equal((await c.post('/api/checkout', checkoutBody(items, { display_currency: 'EUR' }), { headers: { 'idempotency-key': key() } })).status, 400);
  const plain = await c.post('/api/checkout', checkoutBody(items), { headers: { 'idempotency-key': key() } });
  const o2 = mods.db.q.get('SELECT display_currency, display_rate FROM orders WHERE number = ?', plain.data.number);
  assert.deepEqual({ ...o2 }, { display_currency: 'TRY', display_rate: null });
});

test('السعر المرسل من العميل يُتجاهل: عملة العرض لا تغيّر أي مبلغ', async () => {
  const c = new Client(base); await c.session();
  const p = (await c.get('/api/products?category=clothing&limit=1')).data.items[0];
  const v = (await c.get('/api/products/' + p.slug)).data.variants.find((x) => x.stock > 0);
  const r = await c.post('/api/checkout', checkoutBody([{ variant_id: v.id, qty: 1, price: 1 }], { display_currency: 'SAR', display_rate: 1, total: 1 }), { headers: { 'idempotency-key': key() } });
  assert.equal(r.status, 201);
  const o = mods.db.q.get('SELECT * FROM orders WHERE number = ?', r.data.number);
  assert.ok(o.total > 1000);
  assert.equal(o.display_rate, mods.db.q.get("SELECT rate_per_unit r FROM exchange_rates WHERE currency = 'SAR'").r);
});
