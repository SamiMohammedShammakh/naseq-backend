import express from 'express';
import { config } from '../config.js';
import { q, getSetting } from '../db.js';
import { asyncH, HttpError, bad, v, rateLimit, securityLog, audit, rotateSession, destroySession, requireCustomer, clientIp, hit } from '../lib/security.js';
import { otpCode, hmac, safeEqual, randomToken } from '../lib/crypto.js';
import { sendMail, readDevMailbox, mailReady, mailProvider } from '../lib/mailer.js';
import { otpEmail, MAIL_LANGS } from '../lib/mail-templates.js';
import crypto from 'node:crypto';
import { listProducts, getProduct, filterOptions, gallery, hydrate, categories, visibleSql } from '../lib/catalog.js';
import { quote, createOrder, orderView, paymentSettings, signPayload, verifySignature, processPaymentEvent, shippingZones } from '../lib/orders.js';
import { publicFx } from '../lib/rates.js';
import { localizeDeep, localizeProduct, localizeProducts, localizeLines, lx, statusLabel, contentPairs } from '../lib/i18n.js';

export const router = express.Router();
// عرض الطلب بلغة العميل: الحالة وطريقة الدفع وأسماء القطع وألوانها (الأرقام والعنوان كما هي)
export const localOrder = (o, lang) => (lang === 'ar' ? o : { ...o, status_label: statusLabel(o.status_label, lang), payment_label: statusLabel(o.payment_label, lang), items: localizeLines(o.items, lang) });
const MIN = 60 * 1000;

export function publicSettings(lang = 'ar') {
  const store = getSetting('store', {});
  const ps = paymentSettings();
  const out = {
    store, brand: getSetting('brand', {}), contact: getSetting('contact', {}), policies: getSetting('policies', {}),
    home: getSetting('home', {}), shipping: { zones: shippingZones() },
    payments: { cod: !!ps.cod_enabled, test: !!ps.test_enabled && !config.isProd },
    fx: publicFx(store.currency),
    env: config.appEnv,
  };
  if (lang === 'ar') return out;
  const loc = localizeDeep(out, lang);
  // اسم المتجر العربي «نَسَق» يبقى شعارًا بجانب NASEQ في كل اللغات
  return { ...loc, store: { ...loc.store, name: out.store.name }, env: out.env, payments: out.payments, lang };
}

router.get('/api/session', (req, res) => {
  res.json({ csrf: req.session.csrf, user: req.user ? { email: req.user.email, name: req.user.name, phone: req.user.phone } : null, settings: publicSettings(req.lang) });
});

router.get('/api/home', (req, res) => {
  const latest = q.all(`SELECT p.*, c.slug category FROM products p JOIN categories c ON c.id = p.category_id WHERE ${visibleSql()} ORDER BY p.created_at DESC, p.id DESC LIMIT 8`);
  res.json({ latest: localizeProducts(hydrate(latest), req.lang) });
});

const listQuery = (req) => ({
  category: req.query.category ? v.oneOf(req.query.category, ['clothing', 'shoes', 'accessories'], 'القسم') : undefined,
  q: req.query.q ? v.str(req.query.q, { name: 'البحث', max: 60 }) : undefined,
  size: req.query.size ? v.str(req.query.size, { name: 'المقاس', max: 20 }) : undefined,
  color: req.query.color ? v.str(req.query.color, { name: 'اللون', max: 40 }) : undefined,
  min: v.int(req.query.min, { name: 'أقل سعر', required: false }),
  max: v.int(req.query.max, { name: 'أعلى سعر', required: false }),
  featured: req.query.featured === '1' || req.query.featured === 'true',
  sort: ['new', 'price_asc', 'price_desc'].includes(req.query.sort) ? req.query.sort : 'new',
  page: v.int(req.query.page || 1, { name: 'الصفحة', min: 1, max: 500 }),
  limit: v.int(req.query.limit || 12, { name: 'العدد', min: 1, max: 48 }),
});
router.get('/api/categories', (req, res) => res.json(categories().map((c) => ({ ...c, name: lx(c.name, req.lang) }))));
router.get('/api/products', (req, res) => {
  const lq = listQuery(req);
  // البحث بالتركية/الإنجليزية: يطابق أيضًا النصوص العربية التي تحمل الترجمة المكتوبة
  if (lq.q && req.lang !== 'ar') { const needle = lq.q.toLocaleLowerCase(req.lang); lq.alt = contentPairs(req.lang).filter(([, tr]) => tr.toLocaleLowerCase(req.lang).includes(needle)).map(([ar]) => ar).slice(0, 50); }
  const r = listProducts(lq);
  res.json({ ...r, items: localizeProducts(r.items, req.lang) });
});
router.get('/api/products/:slug', (req, res) => {
  const p = getProduct(v.str(req.params.slug, { name: 'المنتج', max: 80 }));
  if (!p) throw new HttpError(404, 'المنتج غير موجود.');
  res.json(localizeProduct(p, req.lang));
});
router.get('/api/filters', (req, res) => {
  const f = filterOptions(listQuery(req).category);
  // القيم تبقى كما هي (تُرسل للتصفية)، والتسميات بلغة الواجهة
  res.json({ ...f, colors: f.colors.map((c) => ({ ...c, label: lx(c.name, req.lang) })), size_labels: Object.fromEntries(f.sizes.map((s) => [s, lx(s, req.lang)])) });
});
router.get('/api/gallery/:category', (req, res) => {
  const g = gallery(v.oneOf(req.params.category, ['clothing', 'shoes', 'accessories'], 'القسم'));
  res.json({ items: localizeProducts(g.items, req.lang), scene: localizeDeep(g.scene, req.lang) });
});

/* ───── السلة والطلب ───── */
router.post('/api/cart/quote', rateLimit('quote', 120, MIN), (req, res) => {
  if (!Array.isArray(req.body?.items) || !req.body.items.length) return res.json({ lines: [], subtotal: 0, shipping: 0, total: 0, zones: localizeDeep(shippingZones(), req.lang) });
  const qt = quote(req.body.items, req.body.zone_id);
  res.json(req.lang === 'ar' ? qt : { ...qt, lines: localizeLines(qt.lines, req.lang), zone: localizeDeep(qt.zone, req.lang), zones: localizeDeep(qt.zones, req.lang) });
});

router.post('/api/checkout', rateLimit('checkout', 20, 10 * MIN), (req, res) => {
  const { order, replayed, payment } = createOrder({ body: req.body, userId: req.user?.id, idempotencyKey: req.get('idempotency-key') });
  const next = order.payment_method === 'test' && order.status === 'pending_payment' && payment ? `/pay/test/${payment.intent_id}` : `/order/${order.track_token}`;
  res.status(replayed ? 200 : 201).json({ number: order.number, track_token: order.track_token, status: order.status, replayed, next });
});

// تتبع طلب الضيف عبر رابط عشوائي آمن (192 بت)
router.get('/api/orders/track/:token', rateLimit('track', 60, MIN), (req, res) => {
  const token = v.str(req.params.token, { name: 'الرابط', min: 20, max: 64, pattern: /^[A-Za-z0-9_-]+$/ });
  const o = q.get('SELECT * FROM orders WHERE track_token = ?', token);
  if (!o) throw new HttpError(404, 'لم يُعثر على الطلب.');
  res.json(localOrder(orderView(o), req.lang));
});

/* ───── الدخول/التسجيل بالبريد برمز من 6 أرقام ─────
   الأمان: رمز من مولّد آمن، يُخزَّن HMAC(فلفل الخادم، ملح لكل رمز + البريد + الرمز) لا نصًا، صالح 10 دقائق ولمرة واحدة،
   طلب جديد يُبطل القديم، 5 محاولات خاطئة ثم يُبطل، 60 ثانية بين الإرسالين للبريد نفسه، حدود لكل IP ولكل بريد في
   الربع ساعة وفي الساعة، وحد يومي عام للإرسال، ومقارنة بزمن ثابت. الاستجابة وزمنها متطابقان سواء البريد مسجّل أم لا.
   الرمز لا يظهر في أي سجل ولا في موضوع الرسالة. */
const RESEND_COOLDOWN_S = 60;
const CONSENT_VERSION = 'kvkk-2026-12';
const emailKey = (req) => String(req.body?.email || '').trim().toLowerCase().slice(0, 160);
const maskEmail = (e) => { const [u, d] = String(e).split('@'); return d ? `${u.slice(0, 1)}***@${d}` : '***'; };
const ipHash = (req) => hmac(config.otpPepper, `ip:${clientIp(req)}`).slice(0, 24);
const codeHash = (salt, email, code) => (salt ? hmac(config.otpPepper, `${salt}:${email}:${code}`) : hmac(config.otpPepper, `${email}:${code}`));
// حدّ في الساعة يُسجَّل في سجل التدقيق والأمان (دون بيانات حساسة)
const hourly = (name, limit, keyFn) => (req, res, next) => {
  const r = hit(`${name}:${keyFn(req)}`, limit, 60 * MIN);
  if (r.ok) return next();
  res.setHeader('Retry-After', r.retryAfter);
  securityLog(req, 'rate_limited', { bucket: name });
  audit(req, 'otp_rate_limited', 'auth', '', { bucket: name, email: maskEmail(emailKey(req)) });
  next(new HttpError(429, `عدد المحاولات كبير. حاول مرة أخرى بعد ${Math.ceil(r.retryAfter / 60)} دقيقة.`, 'RATE_LIMIT'));
};
// زمن استجابة أدنى ثابت يخفي فروق التنفيذ الصغيرة
const padTo = async (t0, ms = 450) => { const left = ms - (Date.now() - t0); if (left > 0) await new Promise((r) => setTimeout(r, left)); };
const dayStart = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d.getTime(); };

router.post('/api/auth/otp/request',
  rateLimit('otp-ip', 20, 15 * MIN), rateLimit('otp-email', 5, 15 * MIN, emailKey),
  hourly('otp-ip-hour', 40, clientIp), hourly('otp-email-hour', 8, emailKey),
  asyncH(async (req, res) => {
    const t0 = Date.now();
    const email = v.email(String(req.body?.email ?? '').trim());
    const lang = MAIL_LANGS.includes(req.body?.lang) ? req.body.lang : 'ar';
    if (!mailReady()) { // الإنتاج بلا مزوّد: الدخول لا يعمل (لا رجوع لصندوق العرض)
      securityLog(req, 'mail_not_configured', {});
      return res.status(503).json({ error: 'الدخول بالبريد غير متاح حاليًا. حاول لاحقًا أو أكمل طلبك كضيف.', code: 'MAIL_NOT_CONFIGURED' });
    }
    const last = q.get('SELECT created_at FROM otp_codes WHERE email = ? ORDER BY id DESC LIMIT 1', email);
    if (last && Date.now() - last.created_at < RESEND_COOLDOWN_S * 1000) {
      await padTo(t0);
      throw new HttpError(429, 'انتظر قليلًا قبل طلب رمز جديد.', 'RESEND_COOLDOWN', { retry_after: Math.ceil((RESEND_COOLDOWN_S * 1000 - (Date.now() - last.created_at)) / 1000) });
    }
    const sentToday = q.get('SELECT COUNT(*) n FROM otp_codes WHERE created_at >= ? AND sent = 1', dayStart()).n;
    if (sentToday >= config.mailDailyCap) {
      audit(req, 'otp_daily_cap_reached', 'auth', '', { cap: config.mailDailyCap });
      securityLog(req, 'otp_daily_cap', { cap: config.mailDailyCap });
      await padTo(t0);
      throw new HttpError(429, 'وصلنا إلى الحد اليومي لإرسال رموز الدخول. حاول مرة أخرى بعد ساعات، أو أكمل طلبك كضيف دون تسجيل دخول.', 'DAILY_LIMIT');
    }
    const code = otpCode();
    const salt = crypto.randomBytes(16).toString('hex');
    const now = Date.now();
    q.run('UPDATE otp_codes SET used_at = ? WHERE email = ? AND used_at IS NULL', now, email); // طلب جديد يُبطل القديم
    const row = q.run('INSERT INTO otp_codes (email, code_hash, expires_at, created_at, salt, ip_hash, lang, sent) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
      email, codeHash(salt, email, code), now + config.otpTtlMs, now, salt, ipHash(req), lang);
    const msg = otpEmail({ code, minutes: config.otpTtlMs / MIN, lang, store: getSetting('store', {}), brand: getSetting('brand', {}) });
    try {
      await sendMail({ to: email, ...msg });
    } catch (e) {
      // الرمز لم يصل: نبطله، ونسجّل السبب العام فقط (بلا رمز ولا محتوى)، ورسالة واحدة عامة للعميل
      q.run('UPDATE otp_codes SET used_at = ?, sent = 0 WHERE id = ?', Date.now(), Number(row.lastInsertRowid));
      securityLog(req, 'mail_failed', { provider: mailProvider(), reason: e?.reason || 'error', email: maskEmail(email) });
      audit(req, 'otp_send_failed', 'auth', '', { provider: mailProvider(), reason: e?.reason || 'error', email: maskEmail(email) });
      await padTo(t0);
      return res.status(502).json({ error: 'تعذّر إرسال الرمز الآن. حاول مرة أخرى بعد قليل.', code: 'MAIL_FAILED' });
    }
    audit(req, 'otp_sent', 'auth', '', { email: maskEmail(email), provider: mailProvider() });
    await padTo(t0);
    res.json({ ok: true, sent_to: email, expires_in: config.otpTtlMs / 1000, resend_after: RESEND_COOLDOWN_S, max_attempts: 5, dev_mailbox: mailProvider() === 'demo' });
  }));

router.post('/api/auth/otp/verify', rateLimit('otp-verify-ip', 30, 15 * MIN), hourly('otp-verify-hour', 60, clientIp), (req, res) => {
  const email = v.email(String(req.body?.email ?? '').trim());
  const code = v.str(req.body?.code, { name: 'الرمز', min: 6, max: 6, pattern: /^\d{6}$/ });
  const row = q.get('SELECT * FROM otp_codes WHERE email = ? AND used_at IS NULL ORDER BY id DESC LIMIT 1', email);
  const fail = (msg, reason, extra = {}) => {
    securityLog(req, 'otp_failed', { email: maskEmail(email), reason, ...extra });
    audit(req, 'customer_login_failed', 'auth', '', { email: maskEmail(email), reason });
    throw new HttpError(400, msg, 'OTP_INVALID', extra);
  };
  if (!row) fail('اطلب رمزًا جديدًا.', 'no_code', { attempts_left: 0 });
  if (row.expires_at < Date.now()) { q.run('UPDATE otp_codes SET used_at = ? WHERE id = ?', Date.now(), row.id); fail('انتهت صلاحية الرمز. اطلب رمزًا جديدًا.', 'expired', { expired: true, attempts_left: 0 }); }
  if (row.attempts >= 5) { q.run('UPDATE otp_codes SET used_at = ? WHERE id = ?', Date.now(), row.id); fail('تجاوزت عدد المحاولات. اطلب رمزًا جديدًا.', 'max_attempts', { attempts_left: 0 }); }
  if (!safeEqual(row.code_hash, codeHash(row.salt, email, code))) {
    q.run('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?', row.id);
    const left = 4 - row.attempts;
    if (left <= 0) q.run('UPDATE otp_codes SET used_at = ? WHERE id = ?', Date.now(), row.id); // المحاولة الخامسة الخاطئة تُبطل الرمز
    fail(left > 0 ? `الرمز غير صحيح. تبقّى ${left} ${left === 1 ? 'محاولة' : left === 2 ? 'محاولتان' : 'محاولات'}.` : 'تجاوزت عدد المحاولات. اطلب رمزًا جديدًا.', 'wrong_code', { attempt: row.attempts + 1, attempts_left: Math.max(0, left) });
  }
  let user = q.get('SELECT * FROM users WHERE email = ?', email);
  if (user && user.role !== 'customer') throw new HttpError(403, 'هذا البريد مخصص للإدارة. ادخل من صفحة الإدارة.');
  if (user && !user.active) throw new HttpError(403, 'الحساب موقوف. تواصل مع المتجر.');
  let created = false;
  if (!user) {
    // حساب جديد عند أول تحقق ناجح — بعد إثبات ملكية البريد، وبالاسم وموافقة صريحة على الخصوصية (KVKK)
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (name.length < 2 || req.body?.consent !== true) {
      return res.json({ ok: false, profile_required: true, message: 'أكمل اسمك ووافق على سياسة الخصوصية لإنشاء حسابك.' }); // الرمز يبقى صالحًا
    }
    const cleanName = v.str(name, { name: 'الاسم', min: 2, max: 80 });
    const r = q.run("INSERT INTO users (email, name, role, is_demo, consent_at, consent_version) VALUES (?, ?, 'customer', ?, ?, ?)", email, cleanName, config.isDemo ? 1 : 0, Date.now(), CONSENT_VERSION);
    user = { id: Number(r.lastInsertRowid) };
    created = true;
  }
  q.run('UPDATE otp_codes SET used_at = ? WHERE id = ?', Date.now(), row.id);
  // ربط طلبات الضيف السابقة بنفس البريد بعد إثبات ملكيته
  q.run('UPDATE orders SET user_id = ? WHERE email = ? AND user_id IS NULL', user.id, email);
  const s = rotateSession(req, res, 'store', user.id); // معرّف جلسة جديد (منع تثبيت الجلسة)
  audit({ user: { id: user.id, email: maskEmail(email) }, ip: req.ip, socket: req.socket }, created ? 'customer_signup' : 'customer_login_success', 'user', user.id, { email: maskEmail(email) });
  res.json({ ok: true, csrf: s.csrf, created });
});

router.post('/api/auth/logout', (req, res) => { destroySession(req, res, 'store'); res.json({ ok: true }); });

// صندوق بريد العرض — متاح في نسخة العرض فقط
router.get('/api/dev/mailbox', (req, res) => {
  if (!config.isDemo) throw new HttpError(404, 'غير موجود.');
  res.json(readDevMailbox(req.query.email ? String(req.query.email) : ''));
});

/* ───── حساب العميل: يرى طلباته فقط ───── */
router.get('/api/account/orders', requireCustomer, (req, res) => {
  res.json(q.all('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 50', req.user.id).map((o) => localOrder(orderView(o), req.lang)));
});
router.get('/api/account/orders/:number', requireCustomer, (req, res) => {
  const o = q.get('SELECT * FROM orders WHERE number = ? AND user_id = ?', String(req.params.number).slice(0, 20), req.user.id);
  if (!o) { securityLog(req, 'order_access_denied', { number: req.params.number }); throw new HttpError(404, 'لم يُعثر على الطلب.'); }
  res.json(localOrder(orderView(o), req.lang));
});
router.put('/api/account/profile', requireCustomer, (req, res) => {
  const name = v.str(req.body?.name, { name: 'الاسم', max: 80, required: false });
  const phone = req.body?.phone ? v.phone(req.body.phone) : '';
  q.run('UPDATE users SET name = ?, phone = ? WHERE id = ?', name, phone, req.user.id);
  res.json({ ok: true });
});

/* ───── الدفع ───── */
// إشعار مزوّد الدفع: يُتحقق من التوقيع، ثم يطابق الطلب والمبلغ والعملة، ولا يُعالج الحدث نفسه مرتين
export const webhookRaw = express.raw({ type: 'application/json', limit: '64kb' });
router.post('/api/payments/webhook', webhookRaw, rateLimit('webhook', 300, MIN), (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  if (!verifySignature(raw, req.get('naseq-signature'))) {
    securityLog(req, 'webhook_bad_signature', {});
    throw new HttpError(400, 'توقيع غير صالح.', 'BAD_SIGNATURE');
  }
  let evt; try { evt = JSON.parse(raw); } catch { throw bad('صيغة غير صحيحة.'); }
  const r = processPaymentEvent(evt);
  if (r.result === 'amount_mismatch' || r.result === 'unknown_intent') securityLog(req, 'webhook_rejected', { result: r.result });
  res.json(r);
});

// صفحة الدفع التجريبي (تحاكي صفحة المزوّد المستضافة) — معطّلة في التشغيل التجاري
router.get('/api/pay/test/:intent', (req, res) => {
  if (config.isProd) throw new HttpError(404, 'غير موجود.');
  const p = q.get('SELECT p.intent_id, p.amount, p.currency, p.status, o.number, o.track_token FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.intent_id = ?', String(req.params.intent).slice(0, 60));
  if (!p) throw new HttpError(404, 'عملية الدفع غير موجودة.');
  res.json(p);
});
router.post('/api/pay/test/:intent', rateLimit('paytest', 30, MIN), asyncH(async (req, res) => {
  if (config.isProd) throw new HttpError(404, 'غير موجود.');
  const outcome = v.oneOf(req.body?.outcome, ['succeeded', 'failed', 'cancelled'], 'النتيجة');
  const p = q.get('SELECT p.*, o.track_token FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.intent_id = ?', String(req.params.intent).slice(0, 60));
  if (!p) throw new HttpError(404, 'عملية الدفع غير موجودة.');
  // نرسل الإشعار الموقّع إلى نقطة الاستقبال الحقيقية، تمامًا كما يفعل المزوّد
  const raw = JSON.stringify({ id: 'evt_' + randomToken(12), type: `payment.${outcome}`, data: { intent_id: p.intent_id, amount: p.amount, currency: p.currency } });
  const r = await fetch(`http://127.0.0.1:${req.socket.localPort}/api/payments/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'naseq-signature': signPayload(raw) }, body: raw });
  const result = await r.json();
  res.json({ ...result, next: `/order/${p.track_token}` });
}));
