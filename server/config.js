import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// تحميل .env إن وُجد (Node 22+). متغيرات البيئة الفعلية لها الأولوية.
const envFile = process.env.NASEQ_ENV_FILE || path.join(ROOT, '.env');
if (fs.existsSync(envFile) && !process.env.NASEQ_SKIP_ENV_FILE) {
  try { process.loadEnvFile(envFile); } catch { /* تجاهل */ }
}

const env = process.env;
const APP_ENV = env.APP_ENV === 'production' ? 'production' : 'demo';
const isProd = APP_ENV === 'production';
const DEMO_SECRET = 'change-me-demo-only';

export const config = {
  appEnv: APP_ENV,
  isProd,
  isDemo: !isProd,
  port: Number(env.PORT || 3000),
  publicUrl: (env.PUBLIC_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
  dbPath: path.resolve(ROOT, env.DB_PATH || (isProd ? './data/naseq.db' : './data/demo.db')),
  mediaDir: path.resolve(ROOT, env.MEDIA_DIR || (isProd ? './data/media' : './data/demo-media')),
  sessionSecret: env.SESSION_SECRET || DEMO_SECRET,
  otpPepper: env.OTP_PEPPER || DEMO_SECRET,
  webhookSecret: env.PAYMENT_WEBHOOK_SECRET || 'whsec_demo_only',
  backupKey: env.BACKUP_KEY || DEMO_SECRET,
  // مزوّد البريد: resend (الأساسي) أو brevo أو smtp (احتياطي) أو demo (نسخة العرض فقط). المفاتيح من البيئة فقط.
  mailProvider: (env.MAIL_PROVIDER || '').toLowerCase(),
  smtpUrl: env.SMTP_URL || '',
  resendApiKey: env.RESEND_API_KEY || '',
  resendApiUrl: env.RESEND_API_URL || 'https://api.resend.com/emails',
  brevoApiKey: env.BREVO_API_KEY || '',
  brevoApiUrl: env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email',
  mailFrom: env.MAIL_FROM || 'نَسَق <no-reply@example.com>',
  // حد يومي عام لإرسال رموز الدخول (خطة Resend المجانية 100 رسالة يوميًا؛ نترك هامشًا)
  mailDailyCap: /^\d+$/.test(env.MAIL_DAILY_CAP || '') ? Number(env.MAIL_DAILY_CAP) : 80,
  paymentProvider: env.PAYMENT_PROVIDER || 'test',
  // أسعار الصرف: يدوية من لوحة الإدارة افتراضيًا. التحديث التلقائي اختياري ومعطّل ما لم يُضبط المفتاح.
  ratesApiKey: env.RATES_API_KEY || '',
  ratesApiUrl: env.RATES_API_URL || 'https://v6.exchangerate-api.com/v6/{key}/latest/{base}',
  adminMfaRequired: isProd || env.ADMIN_MFA === 'required',
  // عدد الوكلاء الموثوقين أمام التطبيق (1 = Render وحده، 2 = Netlify ثم Render). false = لا وكيل.
  trustProxy: /^[1-9]$/.test(env.TRUST_PROXY || '') ? Number(env.TRUST_PROXY) : env.TRUST_PROXY === 'true' ? 1 : false,
  cookieSecure: isProd || env.COOKIE_SECURE === '1',
  // النطاقات المسموح لها باستدعاء API من متصفح على نطاق آخر (Netlify مثلًا). مفصولة بفواصل، بلا شرطة أخيرة.
  allowedOrigins: (env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean),
  // نطاقات تُقبل منها عمليات لوحة الإدارة عبر وكيل يجعلها من نفس النطاق للمتصفح (Netlify proxy). لا CORS للإدارة أبدًا.
  adminOrigins: (env.ADMIN_ORIGINS || '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean),
  // وضع «الواجهة على نطاق مختلف مباشرة»: كوكي جلسة المتجر SameSite=None (يتطلب Secure). جلسة الإدارة تبقى Strict دائمًا.
  crossSiteCookies: env.CROSS_SITE_COOKIES === '1',
  // مجلد الواجهة الذي يخدمه الخادم (اختياري). في المستودع المنفصل: ../naseq-web/public إن وُجد.
  staticDir: env.STATIC_DIR === 'none' ? null : env.STATIC_DIR ? path.resolve(ROOT, env.STATIC_DIR) : [path.join(ROOT, 'public'), path.resolve(ROOT, '../naseq-web/public')].find((d) => fs.existsSync(path.join(d, 'index.html'))) || null,
  sessionTtlMs: 1000 * 60 * 60 * 24 * 14,
  adminSessionTtlMs: 1000 * 60 * 60 * 8,
  otpTtlMs: 1000 * 60 * 10,
  pendingPaymentTtlMs: 1000 * 60 * 30,
};

// في التشغيل التجاري: نرفض الإقلاع بأسرار العرض أو القيم الضعيفة
export function assertProductionConfig() {
  if (config.crossSiteCookies && !config.cookieSecure) {
    const err = new Error('CROSS_SITE_COOKIES=1 يتطلب كوكيز Secure (التشغيل التجاري أو COOKIE_SECURE=1) لأن المتصفحات ترفض SameSite=None بدونها.');
    err.code = 'BAD_PROD_CONFIG'; throw err;
  }
  if (!isProd) return;
  const problems = [];
  for (const [k, v] of Object.entries({ SESSION_SECRET: config.sessionSecret, OTP_PEPPER: config.otpPepper, PAYMENT_WEBHOOK_SECRET: config.webhookSecret, BACKUP_KEY: config.backupKey })) {
    if (!v || v.includes('demo') || v.includes('change-me') || v.length < 32) problems.push(`${k} غير مضبوط بقيمة سرية قوية (32 حرفًا على الأقل)`);
  }
  if (!config.publicUrl.startsWith('https://')) problems.push('PUBLIC_URL يجب أن يبدأ بـ https:// في التشغيل التجاري');
  // الدخول في الإنتاج يتطلب مزوّد بريد حقيقيًا مضبوطًا (لا رجوع لصندوق العرض)
  const mp = config.mailProvider || (config.smtpUrl ? 'smtp' : '');
  if (!mp) problems.push('مزوّد البريد غير مضبوط: اضبط MAIL_PROVIDER=resend مع RESEND_API_KEY (أو brevo/smtp) لإرسال رموز الدخول');
  else if (mp === 'demo') problems.push('MAIL_PROVIDER=demo غير مسموح في التشغيل التجاري');
  else if (mp === 'resend' && !config.resendApiKey) problems.push('RESEND_API_KEY مطلوب مع MAIL_PROVIDER=resend');
  else if (mp === 'brevo' && !config.brevoApiKey) problems.push('BREVO_API_KEY مطلوب مع MAIL_PROVIDER=brevo');
  else if (mp === 'smtp' && !config.smtpUrl) problems.push('SMTP_URL مطلوب مع MAIL_PROVIDER=smtp');
  else if (!['resend', 'brevo', 'smtp'].includes(mp)) problems.push(`MAIL_PROVIDER غير معروف: ${mp}`);
  for (const o of [...config.allowedOrigins, ...config.adminOrigins]) if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o)) problems.push(`ALLOWED_ORIGINS: «${o}» يجب أن يكون نطاق https كاملًا بلا مسار`);
  if (/demo/i.test(path.basename(config.dbPath))) problems.push('DB_PATH يشير إلى قاعدة بيانات العرض — افصل قاعدة البيانات التجارية');
  if (problems.length) {
    const err = new Error('إعدادات التشغيل التجاري غير مكتملة:\n- ' + problems.join('\n- '));
    err.code = 'BAD_PROD_CONFIG';
    throw err;
  }
}
