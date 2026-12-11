import express from 'express';
import multer from 'multer';
import QRCode from 'qrcode';
import { config } from '../config.js';
import { q, tx, getSetting, setSetting, placeholders } from '../db.js';
import {
  asyncH, HttpError, bad, v, rateLimit, securityLog, audit, rotateSession, destroySession,
  requireAdmin, requirePerm, requireOwner, PERMISSIONS, can,
} from '../lib/security.js';
import { hashPassword, verifyPassword, newTotpSecret, verifyTotp, totpUri, encrypt, decrypt } from '../lib/crypto.js';
import { getProduct, sortSizes } from '../lib/catalog.js';
import { updateOrderStatus, orderView, STATUS_LABELS } from '../lib/orders.js';
import { processImage, saveModel, removeMediaFiles } from '../lib/media.js';
import { refreshPending, readiness, issuesText } from '../lib/readiness.js';
import { importRouter } from '../lib/importer.js';
import { allRates, updateRate, autoRatesEnabled, fetchAutoRates } from '../lib/rates.js';
import { CURRENCIES, parseRate, formatRate } from '../lib/currency.js';

export const router = express.Router();
const MIN = 60 * 1000;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024, files: 1 } });
const uploadModel = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });

const secretEnc = (s) => encrypt(Buffer.from(s), config.sessionSecret).toString('base64');
const secretDec = (s) => decrypt(Buffer.from(s, 'base64'), config.sessionSecret).toString();
const meView = (req) => ({
  user: { id: req.user.id, email: req.user.email, name: req.user.name, role: req.user.role, permissions: req.user.role === 'owner' ? Object.keys(PERMISSIONS) : req.user.permissions, totp_enabled: !!req.user.totp_enabled, is_demo: !!req.user.is_demo },
  csrf: req.session.csrf, env: config.appEnv, mfa_required: config.adminMfaRequired, permissions_catalog: PERMISSIONS,
});

/* ═════════ الدخول والتحقق الإضافي ═════════ */
const emailKey = (req) => String(req.body?.email || '').toLowerCase().slice(0, 160);
router.post('/login', rateLimit('admin-login-ip', 10, 15 * MIN), rateLimit('admin-login-email', 5, 15 * MIN, emailKey), (req, res) => {
  const email = v.email(req.body?.email);
  const password = v.str(req.body?.password, { name: 'كلمة المرور', max: 200 });
  const u = q.get("SELECT * FROM users WHERE email = ? AND role IN ('owner','staff')", email);
  const ok = verifyPassword(password, u?.password_hash);
  if (!u || !ok || !u.active || (config.isProd && u.is_demo)) {
    securityLog(req, 'login_failed', { email, reason: !u ? 'unknown' : !ok ? 'password' : !u.active ? 'inactive' : 'demo_account_in_production' });
    throw new HttpError(401, 'البريد أو كلمة المرور غير صحيحة.', 'BAD_LOGIN');
  }
  const s = rotateSession(req, res, 'admin', u.id, { mfaPending: !!u.totp_enabled });
  audit({ user: u, ip: req.ip, socket: req.socket }, 'admin_login', 'user', u.id, { mfa: !!u.totp_enabled });
  res.json({ ok: true, csrf: s.csrf, mfa: !!u.totp_enabled, mfa_setup_required: config.adminMfaRequired && !u.totp_enabled });
});

router.post('/mfa/verify', rateLimit('admin-mfa', 10, 15 * MIN), (req, res) => {
  if (!req.session?.mfa_pending || !req.session.user_id) throw new HttpError(401, 'ابدأ تسجيل الدخول من جديد.');
  const code = v.str(req.body?.code, { name: 'الرمز', min: 6, max: 6, pattern: /^\d{6}$/ });
  const u = q.get('SELECT * FROM users WHERE id = ?', req.session.user_id);
  const step = u?.totp_secret && verifyTotp(secretDec(u.totp_secret), code, u.totp_last_step);
  if (!step) { securityLog(req, 'mfa_failed', { email: u?.email }); throw new HttpError(400, 'رمز التحقق غير صحيح.', 'MFA_INVALID'); }
  q.run('UPDATE users SET totp_last_step = ? WHERE id = ?', step, u.id);
  q.run('UPDATE sessions SET mfa_pending = 0 WHERE id = ?', req.session.id);
  res.json({ ok: true, csrf: req.session.csrf });
});

router.post('/logout', (req, res) => { destroySession(req, res, 'admin'); res.json({ ok: true }); });

// حالة الدخول بلا خطأ 401 (تستدعيها اللوحة عند الإقلاع قبل /me) — لا تكشف أي بيانات
router.get('/status', (req, res) => {
  const admin = !!req.user && ['owner', 'staff'].includes(req.user.role) && req.session?.kind === 'admin';
  res.json({ signed_in: admin && !req.session.mfa_pending, mfa_pending: admin && !!req.session.mfa_pending });
});

router.use(requireAdmin);

router.get('/me', (req, res) => res.json(meView(req)));

router.post('/mfa/setup', asyncH(async (req, res) => {
  if (req.user.totp_enabled) throw bad('التحقق الإضافي مفعّل مسبقًا.');
  const secret = newTotpSecret();
  q.run('UPDATE users SET totp_secret = ? WHERE id = ?', secretEnc(secret), req.user.id);
  const uri = totpUri(secret, req.user.email, getSetting('store', {}).name_en || 'NASEQ');
  res.json({ secret, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) });
}));
router.post('/mfa/enable', (req, res) => {
  const code = v.str(req.body?.code, { name: 'الرمز', min: 6, max: 6, pattern: /^\d{6}$/ });
  const u = q.get('SELECT totp_secret, totp_last_step FROM users WHERE id = ?', req.user.id);
  const step = u?.totp_secret && verifyTotp(secretDec(u.totp_secret), code, u.totp_last_step);
  if (!step) throw new HttpError(400, 'الرمز غير صحيح. تأكد من وقت الجهاز وحاول مجددًا.', 'MFA_INVALID');
  q.run('UPDATE users SET totp_enabled = 1, totp_last_step = ? WHERE id = ?', step, req.user.id);
  audit(req, 'mfa_enabled', 'user', req.user.id);
  res.json({ ok: true });
});
router.post('/password', (req, res) => {
  const current = v.str(req.body?.current, { name: 'كلمة المرور الحالية', max: 200 });
  const next = v.str(req.body?.next, { name: 'كلمة المرور الجديدة', min: 10, max: 200 });
  const u = q.get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
  if (!verifyPassword(current, u.password_hash)) { securityLog(req, 'password_change_failed', { email: req.user.email }); throw bad('كلمة المرور الحالية غير صحيحة.'); }
  q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(next), req.user.id);
  q.run("DELETE FROM sessions WHERE user_id = ? AND kind = 'admin' AND id != ?", req.user.id, req.session.id);
  audit(req, 'password_changed', 'user', req.user.id);
  res.json({ ok: true });
});

/* ═════════ نظرة عامة ═════════ */
router.get('/overview', (req, res) => {
  const days = v.int(req.query.days || 30, { name: 'الفترة', min: 1, max: 365 });
  const since = `datetime('now', '-${days} days')`;
  const stats = q.get(`SELECT
      SUM(CASE WHEN status IN ('confirmed','pending_payment') THEN 1 ELSE 0 END) new_orders,
      COUNT(*) orders,
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total ELSE 0 END), 0) paid_sales,
      SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) cancelled
    FROM orders WHERE created_at >= ${since}`);
  const daily = q.all(`SELECT date(created_at) day, COALESCE(SUM(CASE WHEN payment_status='paid' THEN total END),0) paid, COUNT(*) n FROM orders WHERE created_at >= ${since} GROUP BY day ORDER BY day`);
  const lowStock = q.all(`SELECT v.id, v.sku, v.size, v.stock, p.name, p.id product_id, pc.name color FROM variants v JOIN products p ON p.id = v.product_id JOIN product_colors pc ON pc.id = v.color_id
    WHERE p.status = 'published' AND v.stock <= 2 ORDER BY v.stock, p.name LIMIT 12`);
  const latest = q.all('SELECT id, number, name, total, currency, status, payment_status, created_at FROM orders ORDER BY id DESC LIMIT 8').map((o) => ({ ...o, status_label: STATUS_LABELS[o.status] }));
  res.json({ days, stats: { ...stats, new_orders: stats.new_orders || 0 }, daily, low_stock: lowStock, latest, currency: getSetting('store', {}).currency });
});

/* ═════════ المنتجات والمخزون ═════════ */
router.get('/products', requirePerm('products'), (req, res) => {
  const where = [], args = [];
  if (req.query.status && ['draft', 'published', 'archived'].includes(req.query.status)) { where.push('p.status = ?'); args.push(req.query.status); }
  else where.push("p.status != 'archived'");
  if (req.query.category) { where.push('c.slug = ?'); args.push(String(req.query.category)); }
  if (req.query.q) { where.push('(p.name LIKE ? OR p.slug LIKE ? OR p.code LIKE ?)'); args.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`); }
  if (req.query.origin === 'demo') where.push('p.is_demo = 1'); else if (req.query.origin === 'real') where.push('p.is_demo = 0');
  const rows = q.all(`SELECT p.id, p.slug, p.name, p.price, p.status, p.featured, p.code, p.is_demo, p.pending, c.slug category,
      (SELECT COALESCE(SUM(stock),0) FROM variants WHERE product_id = p.id) stock,
      (SELECT COUNT(*) FROM variants WHERE product_id = p.id AND stock = 0) sold_out,
      (SELECT url_sm FROM media WHERE product_id = p.id AND role = 'alone' ORDER BY is_primary DESC, sort LIMIT 1) image
    FROM products p JOIN categories c ON c.id = p.category_id WHERE ${where.join(' AND ')} ORDER BY p.is_demo, p.updated_at DESC, p.id DESC LIMIT 200`, ...args);
  res.json(rows.map((r) => ({ ...r, is_demo: !!r.is_demo, pending: readiness(r.id).issues })));
});
router.get('/products/:id', requirePerm('products'), (req, res) => {
  const p = getProduct(v.int(req.params.id, { name: 'المنتج', min: 1 }), { includeDrafts: true });
  if (!p) throw new HttpError(404, 'المنتج غير موجود.');
  const raw = q.get('SELECT compare_price, size_guide, description, code, source_name, source_url, is_demo FROM products WHERE id = ?', p.id);
  // للوحة فقط: مصدر الصورة وترخيصها وملاحظة مراجعة المولّدة
  const extra = new Map(q.all('SELECT id, source, license, review_note FROM media WHERE product_id = ?', p.id).map((m) => [m.id, m]));
  const media = p.media.map((m) => ({ ...m, ...extra.get(m.id) }));
  res.json({ ...p, ...raw, media, is_demo: !!raw.is_demo, readiness: readiness(p.id) });
});

function validateProduct(b) {
  const cat = q.get('SELECT id FROM categories WHERE slug = ?', v.oneOf(b?.category, ['clothing', 'shoes', 'accessories'], 'القسم'));
  const colors = Array.isArray(b?.colors) ? b.colors : [];
  const variants = Array.isArray(b?.variants) ? b.variants : [];
  if (!colors.length) throw bad('أضف لونًا واحدًا على الأقل.');
  if (colors.length > 12 || variants.length > 200) throw bad('عدد الألوان أو المقاسات كبير.');
  return {
    category_id: cat.id,
    name: v.str(b.name, { name: 'اسم المنتج', min: 2, max: 120 }),
    slug: v.slug(b.slug),
    type: v.str(b.type, { name: 'النوع', max: 30, required: false }),
    subtitle: v.str(b.subtitle, { name: 'الوصف المختصر', max: 160, required: false }),
    description: v.str(b.description, { name: 'الوصف', max: 4000, required: false }),
    size_guide: v.str(b.size_guide, { name: 'دليل المقاسات', max: 2000, required: false }),
    price: v.int(b.price, { name: 'السعر', min: 0, max: 100_000_000 }),
    compare_price: v.int(b.compare_price, { name: 'السعر قبل الخصم', min: 0, max: 100_000_000, required: false }),
    status: v.oneOf(b.status || 'draft', ['draft', 'published', 'archived'], 'الحالة'),
    featured: b.featured ? 1 : 0,
    // رمز المنتج كما في كتالوج المحل أو المورد (مختلف عن SKU لكل لون ومقاس)
    code: v.str(b.code, { name: 'رمز المنتج', max: 60, required: false, pattern: /^[A-Za-z0-9][A-Za-z0-9._\/-]*$/ }),
    source_name: v.str(b.source_name, { name: 'مصدر البيانات', max: 120, required: false }),
    source_url: v.str(b.source_url, { name: 'رابط المصدر', max: 300, required: false, pattern: /^https?:\/\/[^\s<>"']+$/ }),
    colors: colors.map((c, i) => ({
      key: String(c.key ?? c.id ?? `n${i}`), id: c.id ? v.int(c.id, { name: 'اللون', min: 1 }) : null,
      name: v.str(c.name, { name: 'اسم اللون', max: 40 }), hex: v.hex(c.hex), stage_bg: c.stage_bg ? v.hex(c.stage_bg, 'لون خلفية العرض') : null,
      price: v.int(c.price, { name: 'سعر اللون', min: 0, max: 100_000_000, required: false }), sort: i,
    })),
    variants: variants.map((x) => ({
      id: x.id ? v.int(x.id, { name: 'المقاس', min: 1 }) : null, color_key: String(x.color_key ?? x.color_id),
      size: v.str(x.size, { name: 'المقاس', max: 20 }), sku: v.str(x.sku, { name: 'رمز المخزون SKU', max: 60, pattern: /^[A-Za-z0-9_-]+$/ }),
      stock: v.int(x.stock, { name: 'الكمية', min: 0, max: 100000 }),
    })),
  };
}

function saveProduct(req, id, d) {
  return tx(() => {
    const before = id ? q.get('SELECT price, status, name FROM products WHERE id = ?', id) : null;
    if (id && !before) throw new HttpError(404, 'المنتج غير موجود.');
    const dupe = q.get('SELECT id FROM products WHERE slug = ? AND id != ?', d.slug, id || -1);
    if (dupe) throw bad('الرابط المختصر مستخدم لمنتج آخر.');
    if (d.code && q.get('SELECT id FROM products WHERE code = ? AND id != ?', d.code, id || -1)) throw bad(`رمز المنتج «${d.code}» مستخدم لمنتج آخر.`);
    if (id) {
      q.run(`UPDATE products SET category_id=?, name=?, slug=?, type=?, subtitle=?, description=?, size_guide=?, price=?, compare_price=?, status=?, featured=?, code=?, source_name=?, source_url=?, updated_at=datetime('now') WHERE id=?`,
        d.category_id, d.name, d.slug, d.type, d.subtitle, d.description, d.size_guide, d.price, d.compare_price, d.status, d.featured, d.code, d.source_name, d.source_url, id);
    } else {
      id = Number(q.run('INSERT INTO products (category_id, name, slug, type, subtitle, description, size_guide, price, compare_price, status, featured, featured_sort, code, source_name, source_url, pending) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        d.category_id, d.name, d.slug, d.type, d.subtitle, d.description, d.size_guide, d.price, d.compare_price, d.status, d.featured, 99, d.code, d.source_name, d.source_url, JSON.stringify(d.pending || [])).lastInsertRowid);
    }
    // الألوان
    const existingColors = q.all('SELECT id FROM product_colors WHERE product_id = ?', id).map((r) => r.id);
    const keyToId = {};
    for (const c of d.colors) {
      if (c.id && existingColors.includes(c.id)) {
        q.run('UPDATE product_colors SET name=?, hex=?, stage_bg=?, price=?, sort=? WHERE id=?', c.name, c.hex, c.stage_bg, c.price, c.sort, c.id);
        keyToId[c.key] = c.id; keyToId[String(c.id)] = c.id;
      } else {
        keyToId[c.key] = Number(q.run('INSERT INTO product_colors (product_id, name, hex, stage_bg, price, sort) VALUES (?,?,?,?,?,?)', id, c.name, c.hex, c.stage_bg, c.price, c.sort).lastInsertRowid);
      }
    }
    const keepColors = new Set(Object.values(keyToId));
    for (const cid of existingColors) if (!keepColors.has(cid)) q.run('DELETE FROM product_colors WHERE id = ?', cid);
    // المقاسات والمخزون لكل تركيبة لون × مقاس
    const existingVariants = q.all('SELECT id, sku, stock, size, color_id FROM variants WHERE product_id = ?', id);
    const keepV = new Set(); const stockChanges = [];
    const seen = new Set();
    for (const x of d.variants) {
      const colorId = keyToId[x.color_key];
      if (!colorId) throw bad('مقاس مرتبط بلون غير موجود.');
      const combo = `${colorId}:${x.size}`;
      if (seen.has(combo)) throw bad(`المقاس ${x.size} مكرر لنفس اللون.`);
      seen.add(combo);
      const skuOwner = q.get('SELECT id, product_id FROM variants WHERE sku = ?', x.sku);
      const ex = existingVariants.find((e) => e.id === x.id) || existingVariants.find((e) => e.color_id === colorId && e.size === x.size);
      if (skuOwner && skuOwner.id !== ex?.id) throw bad(`رمز SKU «${x.sku}» مستخدم مسبقًا.`);
      if (ex) {
        q.run('UPDATE variants SET color_id=?, size=?, sku=?, stock=? WHERE id=?', colorId, x.size, x.sku, x.stock, ex.id);
        if (ex.stock !== x.stock) stockChanges.push({ sku: x.sku, from: ex.stock, to: x.stock });
        keepV.add(ex.id);
      } else {
        keepV.add(Number(q.run('INSERT INTO variants (product_id, color_id, size, sku, stock) VALUES (?,?,?,?,?)', id, colorId, x.size, x.sku, x.stock).lastInsertRowid));
        stockChanges.push({ sku: x.sku, from: 0, to: x.stock });
      }
    }
    for (const e of existingVariants) if (!keepV.has(e.id)) q.run('DELETE FROM variants WHERE id = ?', e.id);
    // حفظ النموذج من اللوحة يعني أن المالك اعتمد المخزون ودرجات الألوان المعروضة؛ الاستيراد يمرّر confirmed فارغة
    const r = refreshPending(id, { confirmed: d.confirmed ?? ['stock', 'color_hex'] });
    if (d.status === 'published' && !r.ready) throw bad(`لا يمكن النشر قبل استكمال: ${issuesText(r)}. احفظه مسودة.`);
    audit(req, before ? 'product_updated' : 'product_created', 'product', id, { name: d.name, status: d.status });
    if (before && before.price !== d.price) audit(req, 'price_changed', 'product', id, { from: before.price, to: d.price });
    if (before && before.status !== d.status) audit(req, 'product_status_changed', 'product', id, { from: before.status, to: d.status });
    if (stockChanges.length) audit(req, 'stock_changed', 'product', id, { changes: stockChanges.slice(0, 50) });
    return id;
  });
}

router.post('/products', requirePerm('products'), (req, res) => {
  const id = saveProduct(req, null, validateProduct(req.body));
  res.status(201).json(getProduct(id, { includeDrafts: true }));
});
router.put('/products/:id', requirePerm('products'), (req, res) => {
  const id = saveProduct(req, v.int(req.params.id, { name: 'المنتج', min: 1 }), validateProduct(req.body));
  res.json(getProduct(id, { includeDrafts: true }));
});
router.post('/products/:id/status', requirePerm('products'), (req, res) => {
  const id = v.int(req.params.id, { name: 'المنتج', min: 1 });
  const status = v.oneOf(req.body?.status, ['draft', 'published', 'archived'], 'الحالة');
  const p = q.get('SELECT status FROM products WHERE id = ?', id);
  if (!p) throw new HttpError(404, 'المنتج غير موجود.');
  if (status === 'published') {
    const r = refreshPending(id, { confirmed: [] });
    if (!r.ready) throw bad(r.issues.length === 1 && r.issues[0].key === 'variants' ? 'أضف مقاسًا ومخزونًا قبل النشر.' : `لا يمكن النشر قبل استكمال: ${issuesText(r)}.`);
  }
  q.run("UPDATE products SET status = ?, featured = CASE WHEN ? = 'archived' THEN 0 ELSE featured END, updated_at = datetime('now') WHERE id = ?", status, status, id);
  audit(req, 'product_status_changed', 'product', id, { from: p.status, to: status });
  res.json({ ok: true });
});

/* ───── صور المنتج ───── */
router.post('/products/:id/media', requirePerm('products'), rateLimit('upload', 60, MIN), upload.single('file'), asyncH(async (req, res) => {
  const id = v.int(req.params.id, { name: 'المنتج', min: 1 });
  if (!q.get('SELECT 1 FROM products WHERE id = ?', id)) throw new HttpError(404, 'المنتج غير موجود.');
  if (!req.file) throw bad('اختر صورة للرفع.');
  const role = v.oneOf(req.body.role || 'alone', ['alone', 'model', 'detail'], 'نوع الصورة');
  const colorId = req.body.color_id ? v.int(req.body.color_id, { name: 'اللون', min: 1 }) : null;
  if (colorId && !q.get('SELECT 1 FROM product_colors WHERE id = ? AND product_id = ?', colorId, id)) throw bad('اللون لا يتبع هذا المنتج.');
  // kind: photo = تصوير حقيقي (من المحل أو المورد)، ai = مولّدة تُوسم «صورة توضيحية»
  const kind = req.body.kind ? v.oneOf(req.body.kind, ['photo', 'ai'], 'مصدر الصورة') : (req.body.illustrative === '1' || req.body.illustrative === 'true' ? 'ai' : 'photo');
  const illustrative = kind === 'ai' ? 1 : 0;
  let refId = null, reviewNote = '';
  if (kind === 'ai' && role === 'model') {
    // صورة العارض المولّدة تُبنى على صورة القطعة الأصلية وتُراجع مقابلها
    refId = v.int(req.body.ref_media_id, { name: 'الصورة الأصلية المرجعية', min: 1 });
    const ref = q.get("SELECT color_id, kind FROM media WHERE id = ? AND product_id = ? AND role = 'alone'", refId, id);
    if (!ref) throw bad('اختر صورة «القطعة وحدها» الأصلية لهذا المنتج مرجعًا.');
    if (ref.kind === 'ai') throw bad('المرجع يجب أن يكون صورة أصلية للقطعة، لا صورة مولّدة.');
    if (colorId && ref.color_id && ref.color_id !== colorId) throw bad('الصورة المرجعية للون مختلف.');
    reviewNote = v.str(req.body.review_note, { name: 'ملاحظة المراجعة (اللون والطول والقَصّة)', min: 8, max: 300 });
  }
  const img = await processImage(req.file.buffer, `products/${id}`);
  const sort = (q.get('SELECT MAX(sort) m FROM media WHERE product_id = ?', id).m ?? -1) + 1;
  const hasPrimary = q.get("SELECT 1 FROM media WHERE product_id = ? AND is_primary = 1", id);
  // الصورة المرفوعة صورة فوتوغرافية؛ «توضيحية» تعني مولّدة أو معدّلة فتُوسم للعميل
  const r = q.run('INSERT INTO media (product_id, color_id, role, url_lg, url_sm, url_avif, width, height, alt, sort, is_primary, illustrative, source, license, kind, ref_media_id, review_note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id, colorId, role, img.url_lg, img.url_sm, img.url_avif, img.width, img.height, v.str(req.body.alt, { name: 'وصف الصورة', max: 160, required: false }), sort,
    !hasPrimary && role === 'alone' ? 1 : 0, illustrative, v.str(req.body.source, { name: 'المصدر', max: 160, required: false }), v.str(req.body.license, { name: 'الترخيص', max: 160, required: false }), kind, refId, reviewNote);
  refreshPending(id, { confirmed: [] });
  audit(req, 'media_uploaded', 'product', id, { media: Number(r.lastInsertRowid), role, kind, ref_media_id: refId });
  res.status(201).json(q.get('SELECT * FROM media WHERE id = ?', r.lastInsertRowid));
}));
router.patch('/media/:id', requirePerm('products'), (req, res) => {
  const id = v.int(req.params.id, { name: 'الصورة', min: 1 });
  const m = q.get('SELECT * FROM media WHERE id = ?', id);
  if (!m) throw new HttpError(404, 'الصورة غير موجودة.');
  const role = req.body.role ? v.oneOf(req.body.role, ['alone', 'model', 'detail'], 'نوع الصورة') : m.role;
  const colorId = req.body.color_id === null || req.body.color_id === '' ? null : req.body.color_id ? v.int(req.body.color_id, { name: 'اللون', min: 1 }) : m.color_id;
  if (colorId && !q.get('SELECT 1 FROM product_colors WHERE id = ? AND product_id = ?', colorId, m.product_id)) throw bad('اللون لا يتبع هذا المنتج.');
  const illus = req.body.illustrative != null ? (req.body.illustrative ? 1 : 0) : m.illustrative;
  if (illus && !m.illustrative && role === 'model' && !m.ref_media_id) throw bad('لتحويلها إلى صورة مولّدة ارفعها من جديد مع صورتها الأصلية المرجعية.');
  const kind = m.kind === 'drawing' ? 'drawing' : illus ? 'ai' : 'photo';
  tx(() => {
    if (req.body.is_primary) q.run('UPDATE media SET is_primary = 0 WHERE product_id = ?', m.product_id);
    q.run('UPDATE media SET role = ?, color_id = ?, is_primary = ?, alt = ?, illustrative = ?, kind = ? WHERE id = ?', role, colorId, req.body.is_primary ? 1 : m.is_primary,
      req.body.alt != null ? v.str(req.body.alt, { name: 'وصف الصورة', max: 160, required: false }) : m.alt, illus, kind, id);
  });
  refreshPending(m.product_id, { confirmed: [] });
  res.json(q.get('SELECT * FROM media WHERE id = ?', id));
});
router.post('/products/:id/media-order', requirePerm('products'), (req, res) => {
  const id = v.int(req.params.id, { name: 'المنتج', min: 1 });
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map((x) => v.int(x, { name: 'الصورة', min: 1 }));
  tx(() => ids.forEach((mid, i) => q.run('UPDATE media SET sort = ? WHERE id = ? AND product_id = ?', i, mid, id)));
  res.json({ ok: true });
});
router.delete('/media/:id', requirePerm('products'), (req, res) => {
  const m = q.get('SELECT * FROM media WHERE id = ?', v.int(req.params.id, { name: 'الصورة', min: 1 }));
  if (!m) throw new HttpError(404, 'الصورة غير موجودة.');
  q.run('DELETE FROM media WHERE id = ?', m.id);
  if (!m.url_lg.startsWith('/media/demo/')) removeMediaFiles(m.url_lg, m.url_sm, m.url_avif);
  refreshPending(m.product_id, { confirmed: [] });
  audit(req, 'media_deleted', 'product', m.product_id, { media: m.id });
  res.json({ ok: true });
});
router.post('/products/:id/model', requirePerm('products'), uploadModel.single('file'), (req, res) => {
  const id = v.int(req.params.id, { name: 'المنتج', min: 1 });
  if (!req.file) throw bad('اختر ملف GLB.');
  const url = saveModel(req.file.buffer, `products/${id}`);
  q.run("UPDATE products SET model3d_url = ?, updated_at = datetime('now') WHERE id = ?", url, id);
  audit(req, 'model3d_uploaded', 'product', id);
  res.json({ model3d_url: url });
});
router.delete('/products/:id/model', requirePerm('products'), (req, res) => {
  const id = v.int(req.params.id, { name: 'المنتج', min: 1 });
  q.run("UPDATE products SET model3d_url = NULL, updated_at = datetime('now') WHERE id = ?", id);
  audit(req, 'model3d_removed', 'product', id);
  res.json({ ok: true });
});

/* ───── استيراد منتجات المحل/المورد ───── */
router.use('/import', requirePerm('products'), importRouter);

/* ═════════ الأقسام والمعارض ═════════ */
router.get('/galleries', requirePerm('galleries'), (req, res) => {
  const rows = q.all(`SELECT p.id, p.name, p.featured, p.featured_sort, p.is_demo, c.slug category,
    (SELECT url_sm FROM media WHERE product_id = p.id AND role = 'alone' ORDER BY is_primary DESC, sort LIMIT 1) image
    FROM products p JOIN categories c ON c.id = p.category_id WHERE p.status = 'published' ORDER BY p.featured DESC, p.featured_sort, p.name`);
  const colors = q.all(`SELECT pc.id, pc.product_id, pc.name, pc.hex, pc.stage_bg FROM product_colors pc JOIN products p ON p.id = pc.product_id JOIN categories c ON c.id = p.category_id WHERE c.slug = 'accessories' AND p.status = 'published' ORDER BY pc.product_id, pc.sort`);
  res.json({ products: rows.map((r) => ({ ...r, is_demo: !!r.is_demo })), accessory_colors: colors, home: getSetting('home', {}), galleries: getSetting('galleries', {}), show_demo: getSetting('catalog', {})?.show_demo !== false });
});
router.put('/galleries/:category', requirePerm('galleries'), (req, res) => {
  const category = v.oneOf(req.params.category, ['clothing', 'shoes', 'accessories'], 'القسم');
  const ids = (Array.isArray(req.body?.product_ids) ? req.body.product_ids : []).slice(0, 12).map((x) => v.int(x, { name: 'المنتج', min: 1 }));
  const scene = req.body?.scene || {};
  tx(() => {
    q.run(`UPDATE products SET featured = 0 WHERE category_id = (SELECT id FROM categories WHERE slug = ?)`, category);
    ids.forEach((id, i) => q.run(`UPDATE products SET featured = 1, featured_sort = ? WHERE id = ? AND status = 'published' AND category_id = (SELECT id FROM categories WHERE slug = ?)`, i, id, category));
    const g = getSetting('galleries', {});
    g[category] = {
      title: v.str(scene.title, { name: 'عنوان المشهد', max: 80, required: false }),
      subtitle: v.str(scene.subtitle, { name: 'وصف المشهد', max: 160, required: false }),
    };
    setSetting('galleries', g);
    if (category === 'accessories' && Array.isArray(req.body?.stage_colors)) {
      for (const c of req.body.stage_colors.slice(0, 100)) q.run('UPDATE product_colors SET stage_bg = ? WHERE id = ?', c.stage_bg ? v.hex(c.stage_bg, 'لون الخلفية') : null, v.int(c.id, { name: 'اللون', min: 1 }));
    }
  });
  audit(req, 'gallery_updated', 'gallery', category, { products: ids });
  res.json({ ok: true });
});
router.put('/home', requirePerm('galleries'), (req, res) => {
  const cards = (Array.isArray(req.body?.cards) ? req.body.cards : []).slice(0, 3).map((c) => ({
    category: v.oneOf(c.category, ['clothing', 'shoes', 'accessories'], 'القسم'),
    title: v.str(c.title, { name: 'عنوان البطاقة', max: 40 }),
    subtitle: v.str(c.subtitle, { name: 'وصف البطاقة', max: 120, required: false }),
    image: v.str(c.image, { name: 'صورة البطاقة', max: 300, pattern: /^\/(media|brand)\/[A-Za-z0-9/_.-]+$/ }),
  }));
  const home = { ...getSetting('home', {}), cards, hero_note: v.str(req.body?.hero_note, { name: 'نص الترحيب', max: 160, required: false }) };
  setSetting('home', home);
  audit(req, 'home_updated', 'settings', 'home');
  res.json(home);
});
// رفع صورة عامة (بطاقات الرئيسية/الشعار)
router.post('/uploads', rateLimit('upload', 60, MIN), upload.single('file'), asyncH(async (req, res) => {
  const purpose = v.oneOf(req.body?.purpose, ['home', 'logo'], 'الغرض');
  if (!can(req.user, purpose === 'logo' ? 'settings' : 'galleries')) { securityLog(req, 'permission_denied', { perm: purpose }); throw new HttpError(403, 'ليست لديك صلاحية لتنفيذ هذه العملية.', 'FORBIDDEN'); }
  if (!req.file) throw bad('اختر صورة للرفع.');
  if (purpose === 'logo' && /svg/.test(req.file.mimetype)) {
    // الشعار: نحوّل SVG إلى صورة نقطية لتجنّب تنفيذ أي نص برمجي داخل الملف
    const img = await processImage(req.file.buffer, 'brand', { allowSvg: true });
    return res.json({ url: img.url_lg });
  }
  const img = await processImage(req.file.buffer, purpose === 'logo' ? 'brand' : 'home');
  res.json({ url: img.url_lg });
}));

/* ═════════ الطلبات ═════════ */
router.get('/orders', requirePerm('orders'), (req, res) => {
  const where = [], args = [];
  if (req.query.status && STATUS_LABELS[req.query.status]) { where.push('status = ?'); args.push(req.query.status); }
  if (req.query.q) { const s = String(req.query.q).slice(0, 80); where.push('(number LIKE ? OR email LIKE ? OR name LIKE ? OR phone LIKE ?)'); args.push(`%${s}%`, `%${s}%`, `%${s}%`, `%${s}%`); }
  const page = v.int(req.query.page || 1, { name: 'الصفحة', min: 1, max: 1000 });
  const W = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = q.get(`SELECT COUNT(*) n FROM orders ${W}`, ...args).n;
  const rows = q.all(`SELECT id, number, name, email, total, currency, status, payment_status, payment_method, created_at FROM orders ${W} ORDER BY id DESC LIMIT 25 OFFSET ?`, ...args, (page - 1) * 25);
  res.json({ items: rows.map((o) => ({ ...o, status_label: STATUS_LABELS[o.status] })), total, page, pages: Math.max(1, Math.ceil(total / 25)) });
});
router.get('/orders/:id', requirePerm('orders'), (req, res) => {
  const o = q.get('SELECT * FROM orders WHERE id = ?', v.int(req.params.id, { name: 'الطلب', min: 1 }));
  if (!o) throw new HttpError(404, 'الطلب غير موجود.');
  const payments = q.all('SELECT provider, intent_id, amount, currency, status, created_at FROM payments WHERE order_id = ?', o.id);
  const history = q.all("SELECT at, actor_email, action, details FROM audit_log WHERE entity = 'order' AND entity_id = ? ORDER BY id DESC LIMIT 30", String(o.id));
  res.json({ ...orderView(o, { admin: true }), payments, history, track_url: `${config.publicUrl}/order/${o.track_token}` });
});
router.patch('/orders/:id', requirePerm('orders'), (req, res) => {
  const id = v.int(req.params.id, { name: 'الطلب', min: 1 });
  const status = req.body?.status ? v.oneOf(req.body.status, Object.keys(STATUS_LABELS), 'الحالة') : undefined;
  const r = updateOrderStatus(id, { status, carrier: req.body?.carrier, tracking_number: req.body?.tracking_number });
  audit(req, 'order_updated', 'order', id, r);
  res.json(orderView(q.get('SELECT * FROM orders WHERE id = ?', id), { admin: true }));
});

/* ═════════ إعدادات المتجر ═════════ */
router.get('/settings', requirePerm('settings'), (req, res) => {
  const out = { store: getSetting('store', {}), brand: getSetting('brand', {}), contact: getSetting('contact', {}), policies: getSetting('policies', {}), shipping: getSetting('shipping', {}) };
  if (can(req.user, 'payments')) out.payments = getSetting('payments', {});
  // ظهور المنتجات التجريبية مقابل منتجات المحل الفعلية المنشورة في كل قسم
  out.catalog = { show_demo: getSetting('catalog', {})?.show_demo !== false, counts: q.all(`SELECT c.slug category,
      SUM(CASE WHEN p.is_demo = 1 AND p.status = 'published' THEN 1 ELSE 0 END) demo,
      SUM(CASE WHEN p.is_demo = 0 AND p.status = 'published' THEN 1 ELSE 0 END) real,
      SUM(CASE WHEN p.is_demo = 0 AND p.status = 'published' AND p.featured = 1 THEN 1 ELSE 0 END) real_featured,
      SUM(CASE WHEN p.is_demo = 0 AND p.status = 'draft' THEN 1 ELSE 0 END) real_drafts
    FROM categories c LEFT JOIN products p ON p.category_id = c.id GROUP BY c.id ORDER BY c.sort`) };
  res.json(out);
});
const SECTION_PERM = { store: 'settings', brand: 'settings', contact: 'settings', policies: 'settings', shipping: 'settings', payments: 'payments', catalog: 'settings' };
router.put('/settings/:section', (req, res, next) => {
  const section = v.oneOf(req.params.section, Object.keys(SECTION_PERM), 'القسم');
  return requirePerm(SECTION_PERM[section])(req, res, (err) => {
    if (err) return next(err);
    const b = req.body || {};
    let value;
    if (section === 'store') value = {
      name: v.str(b.name, { name: 'اسم المتجر', max: 40 }), name_en: v.str(b.name_en, { name: 'الاسم اللاتيني', max: 40, required: false }),
      tagline: v.str(b.tagline, { name: 'الشعار النصي', max: 120, required: false }),
      currency: v.str(b.currency, { name: 'رمز العملة', min: 3, max: 3, pattern: /^[A-Z]{3}$/ }),
      currency_label: v.str(b.currency_label, { name: 'اسم العملة', max: 12 }),
      minor_units: v.int(b.minor_units ?? 2, { name: 'الخانات العشرية', min: 0, max: 3 }),
      phone_country: b.phone_country ? v.oneOf(b.phone_country, ['TR', 'SA', 'INTL'], 'بلد أرقام الجوال') : (getSetting('store', {})?.phone_country || 'INTL'),
      demo_notice: v.str(b.demo_notice ?? getSetting('store', {})?.demo_notice ?? '', { name: 'نص شريط نسخة العرض', max: 160, required: false }),
    };
    if (section === 'brand') {
      const colors = {};
      for (const k of ['ivory', 'charcoal', 'sand', 'burgundy', 'olive']) colors[k] = v.hex(b.colors?.[k], `لون ${k}`);
      const img = (x, n) => v.str(x, { name: n, max: 300, required: false, pattern: /^\/(media|brand)\/[A-Za-z0-9/_.-]+$/ });
      value = { colors, logo_url: img(b.logo_url, 'الشعار'), mark_url: img(b.mark_url, 'الرمز'), mark_light_url: img(b.mark_light_url, 'الرمز الفاتح'), wordmark: v.str(b.wordmark, { name: 'اسم العلامة', max: 30, required: false }) };
    }
    if (section === 'contact') value = {
      phone: v.str(b.phone, { name: 'الهاتف', max: 20, required: false }), whatsapp: v.str(b.whatsapp, { name: 'واتساب', max: 20, required: false }),
      email: b.email ? v.email(b.email) : '', address: v.str(b.address, { name: 'العنوان', max: 200, required: false }),
      instagram: v.str(b.instagram, { name: 'إنستغرام', max: 60, required: false, pattern: /^[A-Za-z0-9._]*$/ }), hours: v.str(b.hours, { name: 'ساعات العمل', max: 80, required: false }),
    };
    if (section === 'policies') value = Object.fromEntries(['shipping', 'returns', 'privacy'].map((k) => [k, v.str(b[k], { name: 'السياسة', max: 6000, required: false })]));
    if (section === 'shipping') value = {
      zones: (Array.isArray(b.zones) ? b.zones : []).slice(0, 30).map((z) => ({
        id: v.str(z.id, { name: 'معرّف المنطقة', max: 40, pattern: /^[a-z0-9-]+$/ }), name: v.str(z.name, { name: 'اسم المنطقة', max: 60 }),
        fee: v.int(z.fee, { name: 'رسوم الشحن', min: 0, max: 10_000_000 }), free_over: v.int(z.free_over, { name: 'شحن مجاني فوق', min: 0, max: 100_000_000, required: false }),
        eta: v.str(z.eta, { name: 'مدة التوصيل', max: 40, required: false }), active: z.active !== false,
      })),
    };
    if (section === 'catalog') value = { show_demo: b.show_demo === true };
    if (section === 'payments') value = { cod_enabled: !!b.cod_enabled, test_enabled: !!b.test_enabled, provider_enabled: false, provider_name: v.str(b.provider_name, { name: 'مزوّد الدفع', max: 40, required: false }) };
    const before = getSetting(section, {});
    setSetting(section, value);
    audit(req, 'settings_updated', 'settings', section, ['payments', 'catalog'].includes(section) ? { before, after: value } : {});
    res.json(value);
  });
});

/* ═════════ المستخدمون والصلاحيات (للمالك) ═════════ */
/* ───── أسعار الصرف (العرض التقريبي فقط؛ المحاسبة بالليرة) — صلاحية settings ───── */
const rateView = (r) => ({ ...CURRENCIES[r.currency], rate: formatRate(r.rate_per_unit), rate_per_unit: r.rate_per_unit, source: r.source, updated_at: r.updated_at });
router.get('/exchange-rates', requirePerm('settings'), (req, res) => {
  res.json({ base: 'TRY', auto_enabled: autoRatesEnabled(), currencies: allRates().map(rateView) });
});
router.put('/exchange-rates/:code', requirePerm('settings'), rateLimit('fx-update', 30, 10 * MIN), (req, res) => {
  const code = v.oneOf(String(req.params.code || '').toUpperCase(), ['USD', 'SAR'], 'العملة');
  const rate = parseRate(req.body?.rate);
  if (!rate) throw bad('اكتب سعر الصرف رقمًا أكبر من صفر (مثل 42.5).', 'BAD_RATE');
  const r = updateRate({ code, rate, source: 'manual', confirm: req.body?.confirm === true, userId: req.user.id });
  audit(req, 'exchange_rate_changed', 'currency', code, { from: r.from, to: r.to, change_pct: r.change_pct, jump_confirmed: r.jump_confirmed, source: 'manual' });
  res.json({ ok: true, ...r });
});
router.post('/exchange-rates/refresh', requirePerm('settings'), rateLimit('fx-refresh', 6, 10 * MIN), asyncH(async (req, res) => {
  const fresh = await fetchAutoRates();
  const confirm = req.body?.confirm === true;
  // التحقق من كل الأسعار قبل حفظ أيّها: تغيّر شاذ في أي عملة يوقف التحديث كله حتى التأكيد
  for (const [code, rate] of Object.entries(fresh)) {
    const cur = allRates().find((x) => x.currency === code)?.rate_per_unit;
    const ratio = cur ? Math.abs(rate - cur) / cur : 0;
    if (ratio > 0.25 && !confirm) throw new HttpError(409, `السعر التلقائي لـ ${code} يغيّر القيمة ${Math.round(ratio * 100)}% دفعة واحدة. راجعه ثم أكّد التحديث.`, 'RATE_JUMP', { currency: code, from: formatRate(cur), to: formatRate(rate), change_pct: Math.round(ratio * 1000) / 10 });
  }
  const out = Object.entries(fresh).map(([code, rate]) => updateRate({ code, rate, source: 'auto', confirm: true, userId: req.user.id }));
  for (const r of out) audit(req, 'exchange_rate_changed', 'currency', r.currency, { from: r.from, to: r.to, change_pct: r.change_pct, jump_confirmed: r.jump_confirmed, source: 'auto' });
  res.json({ ok: true, updated: out });
}));

router.get('/users', requireOwner, (req, res) => {
  res.json(q.all("SELECT id, email, name, role, permissions, totp_enabled, is_demo, active, created_at FROM users WHERE role IN ('owner','staff') ORDER BY role DESC, id").map((u) => ({ ...u, permissions: JSON.parse(u.permissions) })));
});
const cleanPerms = (p) => [...new Set((Array.isArray(p) ? p : []).filter((x) => PERMISSIONS[x]))];
router.post('/users', requireOwner, (req, res) => {
  const email = v.email(req.body?.email);
  if (q.get('SELECT 1 FROM users WHERE email = ?', email)) throw bad('البريد مستخدم مسبقًا.');
  const password = v.str(req.body?.password, { name: 'كلمة المرور المؤقتة', min: 10, max: 200 });
  const perms = cleanPerms(req.body?.permissions);
  const r = q.run("INSERT INTO users (email, name, role, password_hash, permissions, is_demo) VALUES (?, ?, 'staff', ?, ?, ?)", email, v.str(req.body?.name, { name: 'الاسم', max: 80 }), hashPassword(password), JSON.stringify(perms), config.isDemo ? 1 : 0);
  audit(req, 'user_created', 'user', r.lastInsertRowid, { email, role: 'staff', permissions: perms });
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});
router.patch('/users/:id', requireOwner, (req, res) => {
  const id = v.int(req.params.id, { name: 'المستخدم', min: 1 });
  const u = q.get("SELECT * FROM users WHERE id = ? AND role IN ('owner','staff')", id);
  if (!u) throw new HttpError(404, 'المستخدم غير موجود.');
  if (u.role === 'owner' && id === req.user.id && req.body?.active === false) throw bad('لا يمكن إيقاف حساب المالك الحالي.');
  const perms = req.body?.permissions ? cleanPerms(req.body.permissions) : JSON.parse(u.permissions);
  const active = req.body?.active == null ? u.active : (req.body.active ? 1 : 0);
  const role = req.body?.role ? v.oneOf(req.body.role, ['owner', 'staff'], 'الدور') : u.role;
  if (u.role === 'owner' && role !== 'owner' && q.get("SELECT COUNT(*) n FROM users WHERE role='owner' AND active=1").n <= 1) throw bad('يجب أن يبقى مالك واحد فعّال على الأقل.');
  q.run('UPDATE users SET permissions = ?, active = ?, role = ? WHERE id = ?', JSON.stringify(perms), active, role, id);
  if (req.body?.reset_mfa) q.run('UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_last_step = 0 WHERE id = ?', id);
  if (req.body?.password) q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(v.str(req.body.password, { name: 'كلمة المرور', min: 10, max: 200 })), id);
  if (!active || req.body?.password || req.body?.reset_mfa || role !== u.role) q.run('DELETE FROM sessions WHERE user_id = ?', id);
  audit(req, role !== u.role ? 'role_changed' : 'user_updated', 'user', id, {
    email: u.email, role: { from: u.role, to: role }, permissions: { from: JSON.parse(u.permissions), to: perms }, active, reset_mfa: !!req.body?.reset_mfa, password_reset: !!req.body?.password,
  });
  res.json({ ok: true });
});

/* ═════════ سجل التدقيق والأمان ═════════ */
router.get('/audit', requirePerm('audit'), (req, res) => {
  const kind = req.query.kind === 'security' ? 'security_log' : 'audit_log';
  const page = v.int(req.query.page || 1, { name: 'الصفحة', min: 1, max: 1000 });
  const filter = req.query.q ? String(req.query.q).slice(0, 60) : '';
  const W = filter ? (kind === 'audit_log' ? 'WHERE action LIKE ? OR actor_email LIKE ? OR entity LIKE ?' : 'WHERE type LIKE ? OR email LIKE ? OR path LIKE ?') : '';
  const args = filter ? [`%${filter}%`, `%${filter}%`, `%${filter}%`] : [];
  const rows = q.all(`SELECT * FROM ${kind} ${W} ORDER BY id DESC LIMIT 50 OFFSET ?`, ...args, (page - 1) * 50);
  res.json(rows.map((r) => ({ ...r, details: JSON.parse(r.details || '{}') })));
});

/* ═════════ أدوات العرض التدريبي ═════════ */
router.get('/categories', (req, res) => res.json(q.all('SELECT slug, name FROM categories ORDER BY sort')));
router.get('/sizes', (req, res) => res.json(sortSizes(q.all('SELECT DISTINCT size FROM variants').map((r) => r.size))));
export { placeholders };
