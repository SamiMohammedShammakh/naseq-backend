import { config } from '../config.js';
import { q, getSetting } from '../db.js';
import { randomToken, sha256, safeEqual } from './crypto.js';

/* ───────── أخطاء موحّدة برسائل عربية ───────── */
export class HttpError extends Error {
  constructor(status, message, code = undefined, extra = undefined) { super(message); this.status = status; this.code = code; this.extra = extra; }
}
export const bad = (msg, code) => new HttpError(400, msg, code);
export const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ───────── عنوان العميل ───────── */
export const clientIp = (req) => req.ip || req.socket?.remoteAddress || '';

/* ───────── سجلات الأمان والتدقيق (مع حجب الأسرار) ───────── */
const SENSITIVE = /pass|password|code|otp|secret|token|key|card|cvv|pan|authorization|cookie/i;
export function redact(obj, depth = 0) {
  if (obj == null || typeof obj !== 'object' || depth > 4) return obj;
  if (Array.isArray(obj)) return obj.map((v) => redact(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(obj)) out[k] = SENSITIVE.test(k) ? '[REDACTED]' : redact(v, depth + 1);
  return out;
}
export function securityLog(req, type, details = {}) {
  try {
    q.run('INSERT INTO security_log (type, email, user_id, ip, path, details) VALUES (?, ?, ?, ?, ?, ?)',
      type, details.email ?? null, req?.user?.id ?? null, req ? clientIp(req) : '', req?.originalUrl?.slice(0, 200) ?? '', JSON.stringify(redact(details)));
  } catch { /* لا نُسقط الطلب بسبب السجل */ }
}
export function audit(req, action, entity = '', entityId = '', details = {}) {
  q.run('INSERT INTO audit_log (actor_id, actor_email, action, entity, entity_id, details, ip) VALUES (?, ?, ?, ?, ?, ?, ?)',
    req?.user?.id ?? null, req?.user?.email ?? 'system', action, entity, String(entityId ?? ''), JSON.stringify(redact(details)), req ? clientIp(req) : '');
}

/* ───────── ترويسات الأمان ───────── */
export function securityHeaders(req, res, next) {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'", // model-viewer يستخدم WebAssembly لفك ضغط النماذج
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self)');
  if (config.isProd) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

/* ───────── الكوكيز والجلسات ───────── */
const COOKIE = { store: config.cookieSecure ? '__Host-naseq_sid' : 'naseq_sid', admin: config.cookieSecure ? '__Host-naseq_admin' : 'naseq_admin' };
export function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function setCookie(res, name, value, { maxAge, sameSite }) {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', `SameSite=${sameSite}`];
  if (config.cookieSecure) parts.push('Secure');
  if (maxAge != null) parts.push(`Max-Age=${Math.floor(maxAge / 1000)}`);
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', [...(Array.isArray(prev) ? prev : prev ? [prev] : []), parts.join('; ')]);
}

// الإدارة: Strict دائمًا. المتجر: Lax، إلا في وضع «الواجهة على نطاق آخر» المباشر فيصبح None (مع Secure إجباريًا)
export const sameSiteFor = (kind) => (kind === 'admin' ? 'Strict' : config.crossSiteCookies && config.cookieSecure ? 'None' : 'Lax');

function loadSession(token, kind) {
  if (!token) return null;
  const s = q.get('SELECT * FROM sessions WHERE id = ? AND kind = ?', sha256(token), kind);
  if (!s) return null;
  const now = Date.now();
  if (s.expires_at < now || (kind === 'admin' && now - s.last_seen > 1000 * 60 * 60 * 2)) { q.run('DELETE FROM sessions WHERE id = ?', s.id); return null; }
  if (now - s.last_seen > 60000) q.run('UPDATE sessions SET last_seen = ? WHERE id = ?', now, s.id);
  return s;
}
export function createSession(res, kind, userId = null, { mfaPending = false } = {}) {
  const token = randomToken(32), csrf = randomToken(24), now = Date.now();
  const ttl = kind === 'admin' ? config.adminSessionTtlMs : config.sessionTtlMs;
  q.run('INSERT INTO sessions (id, kind, user_id, csrf, mfa_pending, created_at, last_seen, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    sha256(token), kind, userId, csrf, mfaPending ? 1 : 0, now, now, now + ttl);
  setCookie(res, COOKIE[kind], token, { maxAge: ttl, sameSite: sameSiteFor(kind) });
  return { id: sha256(token), csrf, user_id: userId, mfa_pending: mfaPending ? 1 : 0, kind };
}
export function destroySession(req, res, kind) {
  const token = parseCookies(req)[COOKIE[kind]];
  if (token) q.run('DELETE FROM sessions WHERE id = ?', sha256(token));
  setCookie(res, COOKIE[kind], '', { maxAge: 0, sameSite: sameSiteFor(kind) });
}

// يحمّل جلسة المتجر (أو ينشئ جلسة مجهولة تحمل رمز CSRF) وجلسة الإدارة
export function sessions(req, res, next) {
  const cookies = parseCookies(req);
  req.isAdminApi = req.path.startsWith('/api/admin');
  if (req.isAdminApi) {
    req.session = loadSession(cookies[COOKIE.admin], 'admin');
    if (!req.session && req.path !== '/api/admin/login') req.session = null;
  } else {
    req.session = loadSession(cookies[COOKIE.store], 'store');
    if (!req.session && req.path.startsWith('/api/') && req.path !== '/api/payments/webhook') req.session = createSession(res, 'store');
  }
  if (req.session?.user_id) {
    const u = q.get('SELECT id, email, name, phone, role, permissions, is_demo, active, totp_enabled FROM users WHERE id = ?', req.session.user_id);
    if (u && u.active && !(config.isProd && u.is_demo)) {
      req.user = { ...u, permissions: JSON.parse(u.permissions || '[]') };
    }
  }
  next();
}

// تدوير الجلسة عند تسجيل الدخول لمنع تثبيت الجلسة
export function rotateSession(req, res, kind, userId, opts) {
  destroySession(req, res, kind);
  return createSession(res, kind, userId, opts);
}

/* ───────── CORS لنطاقات الواجهة المسموحة فقط (ALLOWED_ORIGINS) ───────── */
// - لا يُرد Access-Control-Allow-Origin إلا لنطاق مدرج حرفيًا (لا * مع الكوكيز أبدًا).
// - مسارات /api/admin لا تحصل على CORS إطلاقًا: لوحة الإدارة تعمل من نفس النطاق فقط.
// - إشعار الدفع يأتي من خادم المزوّد لا من متصفح، فلا يحتاج CORS.
const CORS_HEADERS = 'Content-Type, X-CSRF-Token, Idempotency-Key, Accept';
export const selfOrigin = (req) => `${req.protocol}://${req.get('host')}`;
export function cors(req, res, next) {
  if (!req.path.startsWith('/api/')) return next();
  const origin = req.get('origin');
  res.vary('Origin');
  const allowed = origin && !req.path.startsWith('/api/admin') && config.allowedOrigins.includes(origin);
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
  }
  if (req.method === 'OPTIONS' && req.get('access-control-request-method')) {
    if (!allowed) return res.status(403).json({ error: 'النطاق غير مسموح.', code: 'CORS' });
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
    res.setHeader('Access-Control-Allow-Headers', CORS_HEADERS);
    res.setHeader('Access-Control-Max-Age', '600');
    return res.status(204).end();
  }
  next();
}

// طبقة إضافية فوق رمز CSRF: أي طلب يغيّر البيانات ويحمل ترويسة Origin يجب أن يأتي من نطاق الخادم نفسه
// أو من نطاق مدرج في ALLOWED_ORIGINS (ولا يُقبل نطاق خارجي لمسارات الإدارة أبدًا).
// الطلبات بلا Origin (تطبيق الجوال، curl، خوادم المزوّدين) تعتمد على رمز CSRF/التوقيع كما كانت.
export function originCheck(req, res, next) {
  if (SAFE.has(req.method) || !req.path.startsWith('/api/') || req.path === '/api/payments/webhook') return next();
  const origin = req.get('origin');
  if (!origin) return next();
  const isAdmin = req.path.startsWith('/api/admin');
  const ok = origin === selfOrigin(req) || origin === config.publicUrl || (isAdmin ? config.adminOrigins : config.allowedOrigins).includes(origin);
  if (!ok) {
    securityLog(req, 'origin_rejected', { origin: origin.slice(0, 120) });
    return next(new HttpError(403, 'طلب من نطاق غير مسموح.', 'ORIGIN'));
  }
  next();
}

/* ───────── حماية CSRF (رمز مرتبط بالجلسة في ترويسة X-CSRF-Token) ───────── */
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
export function csrf(req, res, next) {
  if (SAFE.has(req.method)) return next();
  if (req.path === '/api/payments/webhook') return next(); // محمي بالتوقيع بدل الجلسة
  if (req.path === '/api/admin/login') return next(); // قبل وجود جلسة إدارية؛ محمي بـ SameSite=Strict وتدوير الجلسة وحد المعدّل
  const sent = req.get('x-csrf-token');
  if (!req.session || !sent || !safeEqual(sent, req.session.csrf)) {
    securityLog(req, 'csrf_rejected', {});
    return next(new HttpError(403, 'انتهت صلاحية الصفحة. حدّث الصفحة وحاول مرة أخرى.', 'CSRF'));
  }
  next();
}

/* ───────── تحديد معدل الطلبات ───────── */
const buckets = new Map();
setInterval(() => { const now = Date.now(); for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k); }, 60000).unref();
export function hit(key, limit, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset < now) { b = { count: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.count++;
  return { ok: b.count <= limit, retryAfter: Math.ceil((b.reset - now) / 1000) };
}
export const resetRateLimits = (prefix) => { if (!prefix) return buckets.clear(); for (const k of buckets.keys()) if (k.startsWith(prefix)) buckets.delete(k); };
export function rateLimit(name, limit, windowMs, keyFn = (req) => clientIp(req)) {
  return (req, res, next) => {
    const r = hit(`${name}:${keyFn(req)}`, limit, windowMs);
    if (!r.ok) {
      res.setHeader('Retry-After', r.retryAfter);
      securityLog(req, 'rate_limited', { bucket: name });
      return next(new HttpError(429, `عدد المحاولات كبير. حاول مرة أخرى بعد ${Math.ceil(r.retryAfter / 60)} دقيقة.`, 'RATE_LIMIT'));
    }
    next();
  };
}

/* ───────── الصلاحيات (تُفحص على الخادم في كل عملية) ───────── */
export const PERMISSIONS = {
  products: 'المنتجات والمخزون والصور',
  galleries: 'الأقسام والمعارض',
  orders: 'الطلبات والشحن',
  settings: 'إعدادات المتجر والهوية',
  payments: 'إعدادات الدفع',
  users: 'المستخدمون والصلاحيات',
  audit: 'سجل التدقيق والأمان',
};
export const can = (user, perm) => !!user && (user.role === 'owner' || (user.role === 'staff' && user.permissions.includes(perm)));
export function requireAdmin(req, res, next) {
  if (!req.user || !['owner', 'staff'].includes(req.user.role) || req.session?.kind !== 'admin') return next(new HttpError(401, 'سجّل الدخول إلى لوحة الإدارة.', 'AUTH'));
  if (req.session.mfa_pending) return next(new HttpError(401, 'أكمل التحقق الإضافي أولًا.', 'MFA_REQUIRED'));
  const p = req.originalUrl.split('?')[0];
  if (config.adminMfaRequired && !req.user.totp_enabled && !['/api/admin/me', '/api/admin/mfa/setup', '/api/admin/mfa/enable', '/api/admin/logout', '/api/admin/password'].includes(p)) return next(new HttpError(403, 'فعّل التحقق متعدد العوامل لحسابك قبل المتابعة.', 'MFA_SETUP_REQUIRED'));
  next();
}
export const requirePerm = (perm) => (req, res, next) => {
  if (!can(req.user, perm)) {
    securityLog(req, 'permission_denied', { perm, email: req.user?.email });
    audit(req, 'permission_denied', 'permission', perm, { method: req.method, path: req.originalUrl });
    return next(new HttpError(403, 'ليست لديك صلاحية لتنفيذ هذه العملية.', 'FORBIDDEN'));
  }
  next();
};
export const requireOwner = (req, res, next) => {
  if (req.user?.role !== 'owner') {
    securityLog(req, 'permission_denied', { perm: 'owner', email: req.user?.email });
    audit(req, 'permission_denied', 'permission', 'owner', { method: req.method, path: req.originalUrl });
    return next(new HttpError(403, 'هذه العملية متاحة لمالك المتجر فقط.', 'FORBIDDEN'));
  }
  next();
};
export function requireCustomer(req, res, next) {
  if (!req.user || req.session?.kind !== 'store') return next(new HttpError(401, 'سجّل الدخول لعرض حسابك.', 'AUTH'));
  next();
}

/* ───────── التحقق من المدخلات ───────── */
// تركيا: يقبل ‎+90 532 123 45 67‎ و‎0532 123 45 67‎ و‎5321234567‎ و‎0090…‎ ← ‎+90 532 123 45 67
export function normalizePhone(raw, country) {
  const d = String(raw).replace(/[\s\-().]/g, '');
  if (country === 'TR') {
    let n = d;
    if (n.startsWith('+90')) n = n.slice(3); else if (n.startsWith('0090')) n = n.slice(4); else if (n.startsWith('90') && n.length === 12) n = n.slice(2);
    if (n.startsWith('0') && n.length === 11) n = n.slice(1); // «‎+90 0532…‎» حين يُكتب الصفر بعد البادئة
    if (!/^5\d{9}$/.test(n)) throw new HttpError(400, 'رقم الجوال غير صحيح. اكتبه بصيغة ‎+90 5XX XXX XX XX‎ (جوال تركي).');
    return `+90 ${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6, 8)} ${n.slice(8)}`;
  }
  if (country === 'SA') {
    let n = d;
    if (n.startsWith('+966')) n = '0' + n.slice(4); else if (n.startsWith('00966')) n = '0' + n.slice(5);
    if (!/^05\d{8}$/.test(n)) throw new HttpError(400, 'رقم الجوال غير صحيح. اكتبه بصيغة 05XXXXXXXX.');
    return n;
  }
  if (!/^\+?[0-9]{7,15}$/.test(d)) throw new HttpError(400, 'رقم الجوال غير صحيح.');
  return d;
}

export const v = {
  str(val, { name, min = 0, max = 200, required = true, pattern } = {}) {
    if (val == null || val === '') { if (required) throw bad(`حقل «${name}» مطلوب.`); return ''; }
    if (typeof val !== 'string' && typeof val !== 'number') throw bad(`قيمة «${name}» غير صالحة.`);
    const s = String(val).trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
    if (s.length < min || s.length > max) throw bad(`طول «${name}» يجب أن يكون بين ${min} و${max} حرفًا.`);
    if (pattern && !pattern.test(s)) throw bad(`صيغة «${name}» غير صحيحة.`);
    return s;
  },
  email(val) {
    const s = v.str(val, { name: 'البريد الإلكتروني', max: 160 }).toLowerCase();
    if (!/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(s)) throw bad('البريد الإلكتروني غير صحيح.');
    return s;
  },
  int(val, { name, min = 0, max = 1e9, required = true } = {}) {
    if (val == null || val === '') { if (required) throw bad(`حقل «${name}» مطلوب.`); return null; }
    const n = Number(val);
    if (!Number.isInteger(n) || n < min || n > max) throw bad(`قيمة «${name}» يجب أن تكون عددًا صحيحًا بين ${min} و${max}.`);
    return n;
  },
  oneOf(val, list, name) { if (!list.includes(val)) throw bad(`قيمة «${name}» غير مسموحة.`); return val; },
  hex(val, name = 'اللون') { const s = v.str(val, { name, max: 7 }); if (!/^#[0-9a-fA-F]{6}$/.test(s)) throw bad(`«${name}» يجب أن يكون لونًا بصيغة #RRGGBB.`); return s.toUpperCase(); },
  // الجوال حسب بلد المتجر (store.phone_country). يُحفظ بصيغة دولية موحّدة.
  phone(val, country = (getSetting('store', {}) || {}).phone_country) { return normalizePhone(v.str(val, { name: 'رقم الجوال', min: 7, max: 24 }), country); },
  slug(val) { return v.str(val, { name: 'الرابط المختصر', min: 2, max: 80, pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ }); },
};

export function errorHandler(err, req, res, _next) {
  if (err?.type === 'entity.too.large') err = new HttpError(413, 'حجم البيانات المرسلة كبير.');
  if (err?.type === 'entity.parse.failed') err = new HttpError(400, 'صيغة البيانات غير صحيحة.');
  if (err?.code === 'LIMIT_FILE_SIZE') err = new HttpError(413, 'حجم الملف أكبر من المسموح.');
  if (['LIMIT_FILE_COUNT', 'LIMIT_UNEXPECTED_FILE', 'LIMIT_FIELD_COUNT', 'LIMIT_FIELD_VALUE', 'LIMIT_PART_COUNT'].includes(err?.code)) err = new HttpError(400, 'عدد الملفات أو الحقول أكبر من المسموح.');
  const status = err.status || 500;
  if (status >= 500) console.error('[error]', req.method, req.originalUrl, err);
  res.status(status).json({ error: status >= 500 ? 'حدث خطأ غير متوقع. حاول مرة أخرى.' : err.message, code: err.code, ...(err.extra || {}) });
}
