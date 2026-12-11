// فحص المستودع وملفات الواجهة المرسلة للمتصفح بحثًا عن أسرار. يخرج برمز 1 عند وجود اشتباه.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// الاستخدام: npm run scan:secrets [مجلد]  — بلا مجلد يفحص هذا المستودع
const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['node_modules', '.git', '.expo', 'data', 'backups', 'demo-upload-kit', 'assets-src', 'dist']);
const PATTERNS = [
  ['مفتاح Stripe حي', /sk_live_[0-9a-zA-Z]{10,}/],
  ['مفتاح AWS', /AKIA[0-9A-Z]{16}/],
  ['مفتاح خاص', /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['رمز GitHub', /gh[pousr]_[A-Za-z0-9]{30,}/],
  ['مفتاح Google', /AIza[0-9A-Za-z_-]{35}/],
  ['رمز npm', /npm_[A-Za-z0-9]{36}/],
  ['رابط قاعدة بيانات بكلمة مرور', /postgres(ql)?:\/\/[^:\s"']+:[^@\s"'$]{6,}@(?!localhost|127\.0\.0\.1)/],
  ['رابط SMTP بكلمة مرور', /smtps?:\/\/[^:\s"']+:[^@\s"']{6,}@/],
  ['قيمة سر مضمّنة', /(SESSION_SECRET|OTP_PEPPER|PAYMENT_WEBHOOK_SECRET|BACKUP_KEY)\s*[=:]\s*["']?(?!change-me|whsec_demo_only|\$|process)[A-Za-z0-9+/_-]{24,}/],
];
// ملفات الواجهة (public) لا يجب أن تذكر أسماء متغيرات الأسرار إطلاقًا
const PUBLIC_FORBIDDEN = /(SESSION_SECRET|OTP_PEPPER|PAYMENT_WEBHOOK_SECRET|BACKUP_KEY|SMTP_URL|webhookSecret|sessionSecret)/;

const findings = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name) || (e.name === '.env' && dir === ROOT)) continue; // .env محلي ومستثنى من Git
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!/\.(m?js|cjs|tsx?|json|html|css|md|txt|example|ya?ml|toml|sql|sh|py|env)$/i.test(e.name) && !e.name.startsWith('.env')) continue;
    if (p.includes(`${path.sep}vendor${path.sep}`)) continue;
    const text = fs.readFileSync(p, 'utf8');
    const rel = path.relative(ROOT, p);
    for (const [name, re] of PATTERNS) if (re.test(text) && !rel.startsWith('scripts' + path.sep + 'scan-secrets')) findings.push(`${rel}: ${name}`);
    if ((rel.startsWith('public' + path.sep) || rel.startsWith('src' + path.sep) || rel === 'App.tsx') && PUBLIC_FORBIDDEN.test(text)) findings.push(`${rel}: اسم متغير سري في ملف يُرسل للمتصفح`);
  }
}
walk(ROOT);
const gi = fs.existsSync(path.join(ROOT, '.gitignore')) ? fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8') : '';
if (!/^\.env$/m.test(gi)) findings.push('.gitignore: لا يستثني ملف .env');
if (findings.length) { console.error('✗ اشتباه بأسرار:\n- ' + findings.join('\n- ')); process.exit(1); }
console.log(`✓ لا أسرار في ${process.argv[2] ? path.basename(ROOT) : 'المستودع'} أو ملفات الواجهة.`);
