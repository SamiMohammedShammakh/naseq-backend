import { config } from '../config.js';
import { q, tx, placeholders, getSetting } from '../db.js';
import { HttpError, bad, v } from './security.js';
import { randomToken, sha256, hmac, safeEqual } from './crypto.js';
import { showDemo } from './catalog.js';
import { BASE, SUPPORTED, convertMinor } from './currency.js';
import { rateOf } from './rates.js';

export const STATUS_LABELS = {
  pending_payment: 'بانتظار الدفع', confirmed: 'مؤكد', processing: 'قيد التجهيز', shipped: 'تم الشحن', delivered: 'تم التسليم', cancelled: 'ملغي',
};
export const PAYMENT_LABELS = { unpaid: 'غير مدفوع', pending: 'قيد الدفع', paid: 'مدفوع', failed: 'فشل الدفع', refunded: 'مسترد' };

/* ───────── التسعير: يُحسب دائمًا على الخادم من بيانات المتجر ───────── */
export function normalizeItems(items) {
  if (!Array.isArray(items) || !items.length) throw bad('السلة فارغة.');
  if (items.length > 30) throw bad('عدد المنتجات في الطلب كبير.');
  const merged = new Map();
  for (const it of items) {
    const id = v.int(it?.variant_id, { name: 'المنتج', min: 1 });
    const qty = v.int(it?.qty, { name: 'الكمية', min: 1, max: 10 });
    merged.set(id, Math.min(10, (merged.get(id) || 0) + qty));
  }
  return [...merged].map(([variant_id, qty]) => ({ variant_id, qty }));
}

export function shippingZones() { return (getSetting('shipping', {}).zones || []).filter((z) => z.active !== false); }

export function quote(rawItems, zoneId) {
  const items = normalizeItems(rawItems);
  const ids = items.map((i) => i.variant_id);
  const rows = q.all(`
    SELECT v.id variant_id, v.size, v.sku, v.stock, p.id product_id, p.slug, p.name, p.price, p.status, p.is_demo, pc.id color_id, pc.name color, pc.hex, pc.price color_price,
      (SELECT m.url_sm FROM media m WHERE m.product_id = p.id AND (m.color_id = pc.id OR m.color_id IS NULL) AND m.role = 'alone' ORDER BY (m.color_id = pc.id) DESC, m.is_primary DESC, m.sort LIMIT 1) image
    FROM variants v JOIN products p ON p.id = v.product_id JOIN product_colors pc ON pc.id = v.color_id
    WHERE v.id IN (${placeholders(ids)})`, ...ids);
  const byId = new Map(rows.map((r) => [r.variant_id, r]));
  const lines = items.map(({ variant_id, qty }) => {
    const r = byId.get(variant_id);
    if (!r || r.status !== 'published' || (r.is_demo && !showDemo())) return { variant_id, qty, unavailable: true, available: 0 };
    const unit = r.color_price ?? r.price;
    return { variant_id, product_id: r.product_id, slug: r.slug, name: r.name, color: r.color, hex: r.hex, size: r.size, sku: r.sku, image: r.image || '', unit_price: unit, qty, line_total: unit * qty, available: r.stock, unavailable: r.stock < qty };
  });
  const subtotal = lines.filter((l) => !l.unavailable).reduce((s, l) => s + l.line_total, 0);
  const zones = shippingZones();
  const zone = zones.find((z) => z.id === zoneId) || null;
  const shipping = zone ? (zone.free_over && subtotal >= zone.free_over ? 0 : zone.fee) : 0;
  const store = getSetting('store', {});
  return { lines, subtotal, shipping, total: subtotal + shipping, currency: store.currency || 'TRY', zone, zones };
}

/* ───────── إنشاء الطلب وحجز المخزون في معاملة واحدة ───────── */
export function paymentSettings() {
  return { cod_enabled: true, test_enabled: true, provider_enabled: false, ...getSetting('payments', {}) };
}

export function createOrder({ body, userId, idempotencyKey }) {
  const key = v.str(idempotencyKey, { name: 'مفتاح الطلب', min: 16, max: 80, pattern: /^[A-Za-z0-9_-]+$/ });
  const contact = {
    name: v.str(body?.name, { name: 'الاسم', min: 2, max: 80 }),
    email: v.email(body?.email),
    phone: v.phone(body?.phone),
  };
  const address = {
    city: v.str(body?.address?.city, { name: 'المدينة', min: 2, max: 60 }),
    district: v.str(body?.address?.district, { name: 'الحي', min: 2, max: 80 }),
    street: v.str(body?.address?.street, { name: 'الشارع والمبنى', min: 3, max: 160 }),
    notes: v.str(body?.address?.notes, { name: 'ملاحظات التوصيل', max: 200, required: false }),
  };
  const zoneId = v.str(body?.zone_id, { name: 'منطقة الشحن', max: 40 });
  const method = v.oneOf(body?.payment_method, ['cod', 'test'], 'طريقة الدفع');
  const ps = paymentSettings();
  if (method === 'cod' && !ps.cod_enabled) throw bad('الدفع عند الاستلام غير متاح حاليًا.');
  if (method === 'test' && (!ps.test_enabled || config.isProd)) throw bad('الدفع التجريبي غير متاح.');
  const items = normalizeItems(body?.items);
  // عملة العرض للمراجعة فقط: المبالغ والدفع بالليرة دائمًا، والسعر يُقرأ من قاعدة البيانات لا من العميل
  const displayCurrency = body?.display_currency ? v.oneOf(body.display_currency, SUPPORTED, 'عملة العرض') : BASE;
  const requestHash = sha256(JSON.stringify({ items, contact, address, zoneId, method }));

  return tx(() => {
    const existing = q.get('SELECT * FROM orders WHERE idempotency_key = ?', key);
    if (existing) {
      if (existing.request_hash !== requestHash) throw new HttpError(409, 'تم استخدام مفتاح الطلب لبيانات مختلفة. حدّث الصفحة.', 'IDEMPOTENCY_MISMATCH');
      return { order: existing, replayed: true, payment: q.get('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC', existing.id) };
    }
    const qt = quote(items, zoneId);
    if (!qt.zone) throw bad('اختر منطقة شحن صحيحة.');
    const missing = qt.lines.filter((l) => l.unavailable);
    if (missing.length) throw new HttpError(409, 'بعض المنتجات لم تعد متوفرة بالكمية المطلوبة.', 'OUT_OF_STOCK', { lines: missing.map((l) => ({ variant_id: l.variant_id, available: l.available })) });

    // خصم مشروط: لن ينجح إذا سبق طلب آخر إلى آخر قطعة
    for (const l of qt.lines) {
      const r = q.run('UPDATE variants SET stock = stock - ? WHERE id = ? AND stock >= ?', l.qty, l.variant_id, l.qty);
      if (r.changes !== 1) throw new HttpError(409, 'نفدت الكمية أثناء إتمام الطلب.', 'OUT_OF_STOCK', { lines: [{ variant_id: l.variant_id, available: 0 }] });
    }
    const status = method === 'cod' ? 'confirmed' : 'pending_payment';
    const payStatus = method === 'cod' ? 'unpaid' : 'pending';
    const showFx = displayCurrency !== BASE && qt.currency === BASE ? displayCurrency : BASE;
    const ins = q.run(`INSERT INTO orders (number, user_id, email, name, phone, address, zone_id, subtotal, shipping, total, currency, status, payment_method, payment_status, track_token, idempotency_key, request_hash, display_currency, display_rate)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      'TMP-' + randomToken(6), userId ?? null, contact.email, contact.name, contact.phone, JSON.stringify(address), zoneId,
      qt.subtotal, qt.shipping, qt.total, qt.currency, status, method, payStatus, randomToken(24), key, requestHash,
      showFx, showFx === BASE ? null : rateOf(showFx));
    const orderId = Number(ins.lastInsertRowid);
    const number = `NSQ-${100000 + orderId}`;
    q.run('UPDATE orders SET number = ? WHERE id = ?', number, orderId);
    for (const l of qt.lines) {
      q.run('INSERT INTO order_items (order_id, product_id, variant_id, name, color, size, sku, unit_price, qty, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        orderId, l.product_id, l.variant_id, l.name, l.color, l.size, l.sku, l.unit_price, l.qty, l.image);
    }
    let payment = null;
    if (method === 'test') {
      const intent = 'pi_test_' + randomToken(12);
      q.run('INSERT INTO payments (order_id, provider, intent_id, amount, currency) VALUES (?, ?, ?, ?, ?)', orderId, 'test', intent, qt.total, qt.currency);
      payment = q.get('SELECT * FROM payments WHERE intent_id = ?', intent);
    }
    return { order: q.get('SELECT * FROM orders WHERE id = ?', orderId), replayed: false, payment };
  });
}

export function releaseStock(orderId) {
  const o = q.get('SELECT id, stock_reserved FROM orders WHERE id = ?', orderId);
  if (!o || !o.stock_reserved) return false;
  for (const it of q.all('SELECT variant_id, qty FROM order_items WHERE order_id = ?', orderId)) {
    q.run('UPDATE variants SET stock = stock + ? WHERE id = ?', it.qty, it.variant_id);
  }
  q.run("UPDATE orders SET stock_reserved = 0, updated_at = datetime('now') WHERE id = ?", orderId);
  return true;
}

/* ───────── إشعارات الدفع الموقّعة ───────── */
export function signPayload(raw, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${hmac(config.webhookSecret, `${t}.${raw}`)}`;
}
export function verifySignature(raw, header, toleranceSec = 300) {
  const parts = Object.fromEntries(String(header || '').split(',').map((p) => p.split('=')));
  const t = Number(parts.t);
  if (!t || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  return safeEqual(hmac(config.webhookSecret, `${t}.${raw}`), parts.v1);
}

export function processPaymentEvent(evt) {
  const eventId = v.str(evt?.id, { name: 'event', max: 100 });
  const type = v.oneOf(evt?.type, ['payment.succeeded', 'payment.failed', 'payment.cancelled'], 'type');
  const intentId = v.str(evt?.data?.intent_id, { name: 'intent', max: 100 });
  return tx(() => {
    if (q.get('SELECT 1 FROM payment_events WHERE event_id = ?', eventId)) return { result: 'duplicate' };
    const record = (result) => { q.run('INSERT INTO payment_events (event_id, intent_id, type, result) VALUES (?, ?, ?, ?)', eventId, intentId, type, result); return { result }; };
    const pay = q.get('SELECT * FROM payments WHERE intent_id = ?', intentId);
    if (!pay) return record('unknown_intent');
    if (Number(evt.data.amount) !== pay.amount || String(evt.data.currency) !== pay.currency) return record('amount_mismatch');
    if (pay.status !== 'pending') return record('already_final');
    const order = q.get('SELECT * FROM orders WHERE id = ?', pay.order_id);
    if (type === 'payment.succeeded') {
      q.run("UPDATE payments SET status = 'succeeded', updated_at = datetime('now') WHERE id = ?", pay.id);
      if (order.status === 'pending_payment') {
        q.run("UPDATE orders SET status = 'confirmed', payment_status = 'paid', updated_at = datetime('now') WHERE id = ?", order.id);
      } else {
        // وصل الدفع بعد إلغاء الطلب (مثلًا انتهاء المهلة): يُسجَّل للمراجعة والاسترداد
        q.run("UPDATE orders SET payment_status = 'paid', notes = notes || ' | دفع وصل بعد الإلغاء — يتطلب استردادًا', updated_at = datetime('now') WHERE id = ?", order.id);
      }
      return record('paid');
    }
    q.run(`UPDATE payments SET status = ?, updated_at = datetime('now') WHERE id = ?`, type === 'payment.failed' ? 'failed' : 'cancelled', pay.id);
    if (order.status === 'pending_payment') {
      q.run("UPDATE orders SET status = 'cancelled', payment_status = 'failed', updated_at = datetime('now') WHERE id = ?", order.id);
      releaseStock(order.id);
    }
    return record(type === 'payment.failed' ? 'failed' : 'cancelled');
  });
}

// إلغاء الطلبات التي تجاوزت مهلة الدفع وإعادة المخزون
export function expirePendingPayments(now = Date.now()) {
  const cutoff = new Date(now - config.pendingPaymentTtlMs).toISOString().replace('T', ' ').slice(0, 19);
  const stale = q.all("SELECT id FROM orders WHERE status = 'pending_payment' AND created_at < ?", cutoff);
  for (const o of stale) tx(() => {
    q.run("UPDATE orders SET status = 'cancelled', payment_status = 'failed', notes = notes || ' | انتهت مهلة الدفع', updated_at = datetime('now') WHERE id = ? AND status = 'pending_payment'", o.id);
    q.run("UPDATE payments SET status = 'cancelled' WHERE order_id = ? AND status = 'pending'", o.id);
    releaseStock(o.id);
  });
  return stale.length;
}

/* ───────── تحديث الحالة من لوحة الإدارة ───────── */
const FLOW = { pending_payment: ['cancelled'], confirmed: ['processing', 'shipped', 'cancelled'], processing: ['shipped', 'cancelled'], shipped: ['delivered'], delivered: [], cancelled: [] };
export function updateOrderStatus(orderId, { status, carrier, tracking_number }) {
  return tx(() => {
    const o = q.get('SELECT * FROM orders WHERE id = ?', orderId);
    if (!o) throw new HttpError(404, 'الطلب غير موجود.');
    const changes = {};
    if (status && status !== o.status) {
      if (!FLOW[o.status]?.includes(status)) throw bad(`لا يمكن نقل الطلب من «${STATUS_LABELS[o.status]}» إلى «${STATUS_LABELS[status] || status}».`);
      if (status === 'shipped' && !(tracking_number || o.tracking_number)) throw bad('أدخل رقم التتبع قبل تغيير الحالة إلى «تم الشحن».');
      changes.status = status;
      if (status === 'cancelled') {
        releaseStock(o.id);
        if (o.payment_status === 'paid') changes.payment_status = 'refunded';
      }
      if (status === 'delivered' && o.payment_method === 'cod') changes.payment_status = 'paid';
    }
    if (carrier != null) changes.carrier = v.str(carrier, { name: 'شركة الشحن', max: 60, required: false });
    if (tracking_number != null) changes.tracking_number = v.str(tracking_number, { name: 'رقم التتبع', max: 60, required: false, pattern: /^[A-Za-z0-9-]*$/ });
    const keys = Object.keys(changes);
    if (keys.length) q.run(`UPDATE orders SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`, ...keys.map((k) => changes[k]), o.id);
    return { before: { status: o.status, tracking_number: o.tracking_number }, after: changes };
  });
}

export function orderView(o, { admin = false } = {}) {
  const items = q.all('SELECT name, color, size, sku, unit_price, qty, image, variant_id FROM order_items WHERE order_id = ?', o.id);
  const out = {
    number: o.number, status: o.status, status_label: STATUS_LABELS[o.status], payment_method: o.payment_method,
    payment_status: o.payment_status, payment_label: PAYMENT_LABELS[o.payment_status],
    subtotal: o.subtotal, shipping: o.shipping, total: o.total, currency: o.currency,
    carrier: o.carrier, tracking_number: o.tracking_number, created_at: o.created_at, updated_at: o.updated_at,
    name: o.name, address: JSON.parse(o.address), zone_id: o.zone_id, items,
    // للمراجعة فقط: العملة التي كان العميل يتصفح بها وسعرها وقتها، والقيمة التقريبية للإجمالي (المحاسبة بالليرة)
    display_currency: o.display_currency || BASE, display_rate: o.display_rate ?? null,
    display_total: o.display_rate ? convertMinor(o.total, o.display_rate) : null,
  };
  if (admin) Object.assign(out, { id: o.id, email: o.email, phone: o.phone, notes: o.notes, user_id: o.user_id, stock_reserved: !!o.stock_reserved });
  return out;
}
