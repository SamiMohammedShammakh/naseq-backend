// إنشاء حساب المالك الأول وتهيئة المتجر الفارغ للتشغيل التجاري.
// الاستخدام: OWNER_EMAIL=you@shop.com OWNER_PASSWORD='...' npm run create-owner
import { config } from '../server/config.js';
const { openDb, q, setSetting, getSetting } = await import('../server/db.js');
const { hashPassword } = await import('../server/lib/crypto.js');
openDb();
const email = (process.env.OWNER_EMAIL || '').toLowerCase().trim();
const pw = process.env.OWNER_PASSWORD || '';
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || pw.length < 12) { console.error('✗ حدد OWNER_EMAIL وOWNER_PASSWORD (12 حرفًا على الأقل).'); process.exit(1); }
if (q.get("SELECT 1 FROM users WHERE role = 'owner' AND is_demo = 0")) { console.error('✗ يوجد مالك مسبقًا. أدر الحسابات من لوحة الإدارة.'); process.exit(1); }
q.run("INSERT INTO users (email, name, role, password_hash, is_demo) VALUES (?, 'المالك', 'owner', ?, 0)", email, hashPassword(pw));
[['clothing', 'الملابس', 1], ['shoes', 'الأحذية', 2], ['accessories', 'الإكسسوارات', 3]].forEach(([s, n, o]) => q.run('INSERT OR IGNORE INTO categories (slug, name, sort) VALUES (?, ?, ?)', s, n, o));
const defaults = {
  store: { name: 'نَسَق', name_en: 'NASEQ', tagline: '', currency: 'TRY', currency_label: '₺', minor_units: 2 },
  brand: { colors: { ivory: '#F4EFE7', charcoal: '#191918', sand: '#CAB39A', burgundy: '#69323E', olive: '#545B46' }, logo_url: '', mark_url: '/brand/mark.svg', mark_light_url: '/brand/mark-light.svg', wordmark: 'NASEQ' },
  contact: {}, policies: {}, shipping: { zones: [] }, payments: { cod_enabled: true, test_enabled: false, provider_enabled: false },
  galleries: {}, home: { cards: [], hero_note: '' },
};
for (const [k, v] of Object.entries(defaults)) if (getSetting(k) == null) setSetting(k, v);
console.log(`✓ أُنشئ المالك ${email} في ${config.appEnv}. سجّل الدخول وفعّل التحقق الإضافي ثم أكمل الإعدادات.`);
