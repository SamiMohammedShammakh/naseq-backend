import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

// ترحيلات قاعدة البيانات بالترتيب. لا تعدّل ترحيلًا منشورًا؛ أضف ترحيلًا جديدًا.
export const migrations = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('owner','staff','customer')),
  password_hash TEXT,
  permissions TEXT NOT NULL DEFAULT '[]',
  totp_secret TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  totp_last_step INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,               -- SHA-256 للرمز، لا يُخزّن الرمز نفسه
  kind TEXT NOT NULL CHECK (kind IN ('store','admin')),
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  mfa_pending INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE otp_codes (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_otp_email ON otp_codes(email, created_at);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  type TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL CHECK (price >= 0),          -- بالوحدة الصغرى للعملة (هللة/فلس)
  compare_price INTEGER,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  featured INTEGER NOT NULL DEFAULT 0,
  featured_sort INTEGER NOT NULL DEFAULT 0,
  model3d_url TEXT,
  size_guide TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_products_cat_status ON products(category_id, status, created_at);
CREATE INDEX idx_products_featured ON products(featured, featured_sort);

CREATE TABLE product_colors (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  hex TEXT NOT NULL DEFAULT '#191918',
  stage_bg TEXT,                       -- لون خلفية مشهد الإكسسوارات لهذا الخيار
  price INTEGER,                       -- سعر مختلف لهذا اللون (اختياري)
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_colors_product ON product_colors(product_id, sort);

CREATE TABLE variants (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  color_id INTEGER NOT NULL REFERENCES product_colors(id) ON DELETE CASCADE,
  size TEXT NOT NULL,
  sku TEXT NOT NULL UNIQUE,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  UNIQUE (product_id, color_id, size)
);
CREATE INDEX idx_variants_product ON variants(product_id);

CREATE TABLE media (
  id INTEGER PRIMARY KEY,
  product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
  color_id INTEGER REFERENCES product_colors(id) ON DELETE SET NULL,
  role TEXT NOT NULL DEFAULT 'alone' CHECK (role IN ('alone','model','detail')),
  url_lg TEXT NOT NULL,
  url_sm TEXT NOT NULL,
  url_avif TEXT,
  width INTEGER, height INTEGER,
  alt TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  is_primary INTEGER NOT NULL DEFAULT 0,
  illustrative INTEGER NOT NULL DEFAULT 0,      -- «صورة توضيحية»
  source TEXT NOT NULL DEFAULT '',
  license TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_media_product ON media(product_id, color_id, role, sort);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  user_id INTEGER REFERENCES users(id),
  email TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,                -- JSON
  zone_id TEXT NOT NULL,
  subtotal INTEGER NOT NULL, shipping INTEGER NOT NULL, total INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending_payment','confirmed','processing','shipped','delivered','cancelled')),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cod','test','provider')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','pending','paid','failed','refunded')),
  stock_reserved INTEGER NOT NULL DEFAULT 1,
  carrier TEXT NOT NULL DEFAULT '',
  tracking_number TEXT NOT NULL DEFAULT '',
  track_token TEXT NOT NULL UNIQUE,
  idempotency_key TEXT UNIQUE,
  request_hash TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_orders_user ON orders(user_id, created_at);
CREATE INDEX idx_orders_email ON orders(email);
CREATE INDEX idx_orders_created ON orders(created_at);
CREATE INDEX idx_orders_status ON orders(status);

CREATE TABLE order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER, variant_id INTEGER,
  name TEXT NOT NULL, color TEXT NOT NULL, size TEXT NOT NULL, sku TEXT NOT NULL,
  unit_price INTEGER NOT NULL, qty INTEGER NOT NULL CHECK (qty > 0),
  image TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_items_order ON order_items(order_id);

CREATE TABLE payments (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  provider TEXT NOT NULL,
  intent_id TEXT NOT NULL UNIQUE,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','cancelled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_payments_order ON payments(order_id);

CREATE TABLE payment_events (
  id INTEGER PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,         -- منع تكرار معالجة الإشعار نفسه
  intent_id TEXT NOT NULL,
  type TEXT NOT NULL,
  result TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  actor_id INTEGER, actor_email TEXT,
  action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '', entity_id TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '{}', ip TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_audit_at ON audit_log(at);

CREATE TABLE security_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  type TEXT NOT NULL, email TEXT, user_id INTEGER, ip TEXT NOT NULL DEFAULT '', path TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_security_at ON security_log(at);
`,
  },
  {
    version: 2,
    name: 'media_kind',
    // نوع الصورة: drawing رسم بالكود (احتياطي للعرض)، photo تصوير حقيقي، ai صورة مولّدة (تُوسم «صورة توضيحية»)
    sql: `
ALTER TABLE media ADD COLUMN kind TEXT NOT NULL DEFAULT 'photo' CHECK (kind IN ('drawing', 'photo', 'ai'));
UPDATE media SET kind = 'drawing' WHERE illustrative = 1 AND source LIKE 'رسم توضيحي%';
UPDATE media SET kind = 'ai' WHERE illustrative = 1 AND kind = 'photo';
`,
  },
  {
    version: 3,
    name: 'real_products',
    // منتجات المحل الفعلية: رمز المنتج من المصدر، مصدر البيانات، علامة «تجريبي»، وبنود تنتظر مراجعة المالك قبل النشر.
    // الصورة المولّدة تُربط بالصورة الأصلية التي بُنيت عليها مع ملاحظة المراجعة (اللون/الطول/القَصّة).
    sql: `
ALTER TABLE products ADD COLUMN code TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN source_name TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN source_url TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN pending TEXT NOT NULL DEFAULT '[]';
CREATE UNIQUE INDEX idx_products_code ON products(code) WHERE code != '';
ALTER TABLE media ADD COLUMN ref_media_id INTEGER REFERENCES media(id) ON DELETE SET NULL;
ALTER TABLE media ADD COLUMN review_note TEXT NOT NULL DEFAULT '';
`,
  },
  {
    version: 4,
    name: 'exchange_rates',
    // عملات العرض: TRY عملة الأساس والمحاسبة. rate_per_unit = كم ميكرو-ليرة تساوي وحدة واحدة (1 USD = 50 ₺ → 50000000).
    // الطلب يبقى بالليرة، ويُحفظ معه للمراجعة فقط عملة العرض وسعرها وقت الطلب (لا تغيّر المبالغ).
    // ترحيل آمن: جدول جديد وعمودان بقيم افتراضية (الطلبات الحالية = عرض بالليرة)، لا تعديل لأي بيانات قائمة.
    sql: `
CREATE TABLE exchange_rates (
  currency TEXT PRIMARY KEY CHECK (currency IN ('TRY','USD','SAR')),
  rate_per_unit INTEGER NOT NULL CHECK (rate_per_unit > 0),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('base','manual','auto')),
  updated_at INTEGER NOT NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
INSERT INTO exchange_rates (currency, rate_per_unit, source, updated_at) VALUES
  ('TRY', 1000000, 'base', CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('USD', 50000000, 'manual', CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('SAR', 13333333, 'manual', CAST(strftime('%s','now') AS INTEGER) * 1000);
ALTER TABLE orders ADD COLUMN display_currency TEXT NOT NULL DEFAULT 'TRY' CHECK (display_currency IN ('TRY','USD','SAR'));
ALTER TABLE orders ADD COLUMN display_rate INTEGER CHECK (display_rate IS NULL OR display_rate > 0);
`,
  },
  {
    version: 5,
    name: 'email_login',
    // الدخول بالبريد: ملح لكل رمز (الرمز يُخزَّن hash بملح وفلفل لا نصًا)، وIP مجزّأ، ولغة الرسالة، وحالة الإرسال،
    // وموافقة الخصوصية (KVKK) عند إنشاء الحساب. ترحيل آمن: أعمدة جديدة بقيم افتراضية، والرموز القديمة تبقى صالحة بصيغتها.
    sql: `
ALTER TABLE otp_codes ADD COLUMN salt TEXT NOT NULL DEFAULT '';
ALTER TABLE otp_codes ADD COLUMN ip_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE otp_codes ADD COLUMN lang TEXT NOT NULL DEFAULT 'ar';
ALTER TABLE otp_codes ADD COLUMN sent INTEGER NOT NULL DEFAULT 1;
CREATE INDEX idx_otp_created ON otp_codes(created_at);
ALTER TABLE users ADD COLUMN consent_at INTEGER;
ALTER TABLE users ADD COLUMN consent_version TEXT NOT NULL DEFAULT '';
`,
  },
];

let db;

export function openDb(file = config.dbPath) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

export function migrate(d) {
  d.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT, applied_at TEXT DEFAULT (datetime(\'now\')))');
  const done = new Set(d.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version));
  for (const m of migrations) {
    if (done.has(m.version)) continue;
    d.exec('BEGIN');
    try {
      d.exec(m.sql);
      d.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(m.version, m.name);
      d.exec('COMMIT');
    } catch (e) { d.exec('ROLLBACK'); throw e; }
  }
}

export const getDb = () => db;

// معاملة متزامنة: BEGIN IMMEDIATE يحجز الكتابة فورًا فيمنع تعارض طلبين على آخر قطعة
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
}

export const q = {
  get: (sql, ...p) => db.prepare(sql).get(...p),
  all: (sql, ...p) => db.prepare(sql).all(...p),
  run: (sql, ...p) => db.prepare(sql).run(...p),
};

// إعدادات JSON
export function getSetting(key, fallback = null) {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return r ? JSON.parse(r.value) : fallback;
}
export function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}

export const placeholders = (arr) => arr.map(() => '?').join(',');
