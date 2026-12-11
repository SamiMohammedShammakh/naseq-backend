// الدخول/التسجيل بالبريد برمز من 6 أرقام: إرسال فعلي إلى خادم SMTP محلي وهمي، ومزوّد Resend عبر API وهمي،
// وكل ضوابط الأمان (الصلاحية، المحاولات، إعادة الاستخدام، الحدود، عدم كشف الحساب، تدوير الجلسة، الرمز خارج السجلات).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';
import { setupEnv, Client, ROOT } from './helpers.mjs';

let server, base, mods, smtp, smtpPort, resendHits = [], resendSrv, resendStatus = 200;
const inbox = [];
const logs = [];

before(async () => {
  setupEnv();
  // خادم SMTP وهمي يستقبل الرسائل ويحللها
  smtp = new SMTPServer({ secure: false, authOptional: true, disabledCommands: ['STARTTLS', 'AUTH'], logger: false,
    onData(stream, session, cb) { simpleParser(stream).then((m) => { inbox.push(m); cb(); }).catch(cb); } });
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  smtpPort = smtp.server.address().port;
  // API وهمي بصيغة Resend
  resendSrv = http.createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { resendHits.push({ headers: req.headers, body: JSON.parse(b || '{}') }); res.writeHead(resendStatus, { 'content-type': 'application/json' }); res.end(JSON.stringify(resendStatus === 200 ? { id: 'email_123' } : { message: 'boom secret-internal-detail' })); }); });
  await new Promise((r) => resendSrv.listen(0, '127.0.0.1', r));
  Object.assign(process.env, { MAIL_PROVIDER: 'smtp', SMTP_URL: `smtp://127.0.0.1:${smtpPort}`, MAIL_FROM: 'نَسَق <no-reply@naseq.test>' });
  // التقاط كل ما يُطبع للتحقق أن الرمز لا يظهر في السجلات
  for (const k of ['log', 'info', 'warn', 'error']) { const o = console[k]; console[k] = (...a) => { logs.push(a.join(' ')); o.apply(console, a); }; }
  const { createApp } = await import('../server/app.js');
  mods = { security: await import('../server/lib/security.js'), db: await import('../server/db.js'), config: (await import('../server/config.js')).config };
  const app = createApp();
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.close(); smtp?.close(); resendSrv?.close(); });
beforeEach(() => {
  mods.security.resetRateLimits();
  Object.assign(mods.config, { mailProvider: 'smtp', smtpUrl: `smtp://127.0.0.1:${smtpPort}`, mailDailyCap: 80 });
});

const lastMailTo = async (email) => {
  for (let i = 0; i < 50; i++) { const m = [...inbox].reverse().find((x) => x.to?.text?.toLowerCase() === email); if (m) return m; await new Promise((r) => setTimeout(r, 40)); }
  throw new Error('لم تصل رسالة إلى ' + email);
};
const codeOf = (m) => m.text.match(/\b(\d{6})\b/)[1];
const fresh = async () => { const c = new Client(base); await c.session(); return c; };
const request = (c, email, extra = {}) => c.post('/api/auth/otp/request', { email, ...extra });

test('تسجيل جديد: الرمز يصل فعليًا عبر SMTP بالمحتوى الصحيح، ثم الاسم والموافقة، ثم حساب جديد وجلسة جديدة', async () => {
  const c = await fresh();
  const email = 'new.customer@example.com';
  const r = await request(c, email);
  assert.equal(r.status, 200);
  assert.equal(r.data.sent_to, email);
  assert.equal(r.data.resend_after, 60);
  assert.equal(r.data.dev_mailbox, false, 'لا صندوق عرض مع مزوّد حقيقي');
  const m = await lastMailTo(email);
  const code = codeOf(m);
  assert.match(code, /^\d{6}$/);
  assert.doesNotMatch(m.subject, /\d{6}/, 'الموضوع لا يحوي الرمز');
  assert.match(m.subject, /رمز الدخول إلى نَسَق/);
  assert.match(m.from.text, /no-reply@naseq\.test/);
  assert.match(m.html, /dir="rtl"/);
  assert.match(m.html, /lang="ar"/);
  assert.ok(m.html.replace(/&#8202;/g, '').includes(code), 'الرمز بخط كبير في نسخة HTML');
  assert.match(m.text, /10 دقائق/);
  assert.match(m.text, /إن لم تطلب هذا الرمز فتجاهل هذه الرسالة/);
  // التحقق بلا اسم وموافقة لبريد جديد: يُطلب الإكمال والرمز يبقى صالحًا
  const p = await c.post('/api/auth/otp/verify', { email, code });
  assert.equal(p.status, 200);
  assert.equal(p.data.profile_required, true);
  assert.equal(mods.db.q.get('SELECT COUNT(*) n FROM users WHERE email = ?', email).n, 0, 'لا حساب قبل الموافقة');
  assert.equal((await c.post('/api/auth/otp/verify', { email, code, name: 'سارة', consent: 'yes' })).data.profile_required, true, 'الموافقة يجب أن تكون صريحة (true)');
  const before = c.cookies[Object.keys(c.cookies).find((k) => /sid/i.test(k))];
  const ok = await c.post('/api/auth/otp/verify', { email, code, name: 'سارة أحمد', consent: true });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.ok, true);
  assert.equal(ok.data.created, true);
  const after = c.cookies[Object.keys(c.cookies).find((k) => /sid/i.test(k))];
  assert.ok(before && after && before !== after, 'تدوير معرّف الجلسة بعد الدخول');
  const u = mods.db.q.get('SELECT * FROM users WHERE email = ?', email);
  assert.equal(u.name, 'سارة أحمد');
  assert.ok(u.consent_at > 0);
  assert.equal(u.consent_version, 'kvkk-2026-12');
  const s = await c.session();
  assert.equal(s.user.email, email);
  assert.ok(mods.db.q.get("SELECT 1 FROM audit_log WHERE action = 'customer_signup'"));
});

test('عميل قديم: دخول مباشر بالرمز، والرمز لا يُستعمل مرتين', async () => {
  const c = await fresh();
  const email = 'sara@example.com';
  await request(c, email);
  const code = codeOf(await lastMailTo(email));
  const ok = await c.post('/api/auth/otp/verify', { email, code });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.created, false);
  const again = await (await fresh()).post('/api/auth/otp/verify', { email, code });
  assert.equal(again.status, 400, 'استخدام لمرة واحدة');
  assert.ok(mods.db.q.get("SELECT 1 FROM audit_log WHERE action = 'customer_login_success'"));
});

test('الرمز الخطأ يعدّ المحاولات، والخامسة تُبطله حتى مع الرمز الصحيح بعدها', async () => {
  const c = await fresh();
  const email = 'tries@example.com';
  await request(c, email);
  const code = codeOf(await lastMailTo(email));
  const wrong = code === '000000' ? '111111' : '000000';
  const lefts = [];
  for (let i = 0; i < 5; i++) { const r = await c.post('/api/auth/otp/verify', { email, code: wrong }); assert.equal(r.status, 400); lefts.push(r.data.attempts_left); }
  assert.deepEqual(lefts, [4, 3, 2, 1, 0]);
  const r = await c.post('/api/auth/otp/verify', { email, code, name: 'س', consent: true });
  assert.equal(r.status, 400, 'أُبطل بعد 5 محاولات خاطئة');
});

test('الرمز المنتهي يُرفض، وطلب رمز جديد يُبطل القديم', async () => {
  const c = await fresh();
  const email = 'expiry@example.com';
  await request(c, email);
  const code1 = codeOf(await lastMailTo(email));
  mods.db.q.run('UPDATE otp_codes SET expires_at = ? WHERE email = ?', Date.now() - 1, email);
  const exp = await c.post('/api/auth/otp/verify', { email, code: code1, name: 'سارة', consent: true });
  assert.equal(exp.status, 400);
  assert.equal(exp.data.expired, true);
  // رمز ثانٍ ثم ثالث: الثاني لم يعد صالحًا
  mods.db.q.run('UPDATE otp_codes SET created_at = created_at - 120000 WHERE email = ?', email);
  await request(c, email);
  const code2 = codeOf(await lastMailTo(email));
  mods.db.q.run('UPDATE otp_codes SET created_at = created_at - 120000 WHERE email = ?', email);
  await request(c, email);
  const code3 = codeOf(await lastMailTo(email));
  if (code2 !== code3) assert.equal((await c.post('/api/auth/otp/verify', { email, code: code2, name: 'سارة', consent: true })).status, 400, 'القديم أُبطل');
  assert.equal((await c.post('/api/auth/otp/verify', { email, code: code3, name: 'سارة', consent: true })).status, 200);
});

test('فاصل 60 ثانية بين الإرسالين، وحدّ لكل بريد ولكل IP في الساعة مع سجل التدقيق', async () => {
  const c = await fresh();
  const email = 'cooldown@example.com';
  assert.equal((await request(c, email)).status, 200);
  const cd = await request(c, email);
  assert.equal(cd.status, 429);
  assert.equal(cd.data.code, 'RESEND_COOLDOWN');
  assert.ok(cd.data.retry_after > 50 && cd.data.retry_after <= 60);
  // حد الساعة لكل بريد (8): نتجاوز الفاصل والربع ساعة بمسح الرمز وتصفير حد الربع ساعة
  let last;
  for (let i = 0; i < 9; i++) {
    mods.db.q.run('DELETE FROM otp_codes WHERE email = ?', 'hourly@example.com');
    mods.security.resetRateLimits('otp-email:'); mods.security.resetRateLimits('otp-ip:'); // حدود الربع ساعة فقط، فيبقى حد الساعة
    last = await request(c, 'hourly@example.com');
    if (last.status === 429) break;
  }
  assert.equal(last.status, 429);
  assert.match(last.data.error, /عدد المحاولات كبير/);
  assert.ok(mods.db.q.get("SELECT 1 FROM audit_log WHERE action = 'otp_rate_limited' AND details LIKE '%otp-email-hour%'"), 'حد الساعة لكل بريد مسجّل في التدقيق');
  // حد الساعة لكل IP (40)
  let ipLast;
  for (let i = 0; i < 45; i++) { mods.security.resetRateLimits('otp-ip:'); mods.security.resetRateLimits('otp-email:'); ipLast = await request(c, `ip${i}@example.com`); if (ipLast.status === 429) break; }
  assert.equal(ipLast.status, 429);
  assert.ok(mods.db.q.get("SELECT 1 FROM audit_log WHERE action = 'otp_rate_limited' AND details LIKE '%otp-ip-hour%'"));
});

test('الحد اليومي العام: رسالة مفهومة وتسجيل في التدقيق بدل خطأ خام', async () => {
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const n = mods.db.q.get('SELECT COUNT(*) n FROM otp_codes WHERE created_at >= ? AND sent = 1', today.getTime()).n;
  mods.config.mailDailyCap = n; // الحد مستنفد الآن
  const r = await request(await fresh(), 'cap@example.com');
  assert.equal(r.status, 429);
  assert.equal(r.data.code, 'DAILY_LIMIT');
  assert.match(r.data.error, /الحد اليومي/);
  assert.ok(mods.db.q.get("SELECT 1 FROM audit_log WHERE action = 'otp_daily_cap_reached'"));
  assert.equal(mods.db.q.get("SELECT COUNT(*) n FROM otp_codes WHERE email = 'cap@example.com'").n, 0, 'لا رمز ولا إرسال');
});

test('عدم كشف وجود الحساب: نفس الحالة والمفاتيح والزمن تقريبًا للبريد المسجّل وغير المسجّل', async () => {
  const t = async (email) => { const c = await fresh(); const t0 = performance.now(); const r = await request(c, email); return { r, ms: performance.now() - t0 }; };
  mods.db.q.run("INSERT OR IGNORE INTO users (email, name, role) VALUES ('registered@example.com', 'مسجّل', 'customer')");
  const a = await t('registered@example.com'), b = await t('nobody-' + Date.now() + '@example.com');
  assert.equal(a.r.status, b.r.status);
  assert.deepEqual(Object.keys(a.r.data).sort(), Object.keys(b.r.data).sort());
  assert.equal(a.r.data.resend_after, b.r.data.resend_after);
  assert.ok(Math.abs(a.ms - b.ms) < 200, `فرق الزمن ${Math.round(Math.abs(a.ms - b.ms))}ms`);
  assert.ok(a.ms >= 440 && b.ms >= 440, 'زمن أدنى ثابت');
});

test('تطبيع البريد ورفض الطويل وحقن الترويسات', async () => {
  const c = await fresh();
  assert.equal((await request(c, '  Mixed.Case@Example.COM ')).status, 200);
  await lastMailTo('mixed.case@example.com');
  assert.ok(mods.db.q.get("SELECT 1 FROM otp_codes WHERE email = 'mixed.case@example.com'"));
  assert.equal((await request(c, 'a'.repeat(170) + '@example.com')).status, 400);
  assert.equal((await request(c, 'victim@example.com\r\nBcc: evil@example.com')).status, 400);
  assert.equal((await request(c, 'not-an-email')).status, 400);
  assert.equal((await request(c, 'x@example.com, y@example.com')).status, 400);
});

test('الرمز لا يظهر في أي سجل (الأمان، التدقيق، مخرجات الخادم) ولا يُخزَّن نصًا', async () => {
  const c = await fresh();
  const email = 'nolog@example.com';
  await request(c, email);
  const code = codeOf(await lastMailTo(email));
  await c.post('/api/auth/otp/verify', { email, code: code === '000000' ? '111111' : '000000' });
  const row = mods.db.q.get('SELECT * FROM otp_codes WHERE email = ? ORDER BY id DESC', email);
  assert.notEqual(row.code_hash, code);
  assert.ok(row.salt.length === 32 && row.ip_hash.length === 24);
  const dump = JSON.stringify([mods.db.q.all('SELECT * FROM security_log'), mods.db.q.all('SELECT * FROM audit_log'), mods.db.q.all('SELECT code_hash, salt, ip_hash FROM otp_codes')]);
  assert.ok(!dump.includes(code), 'الرمز في قاعدة البيانات أو السجلات');
  assert.ok(!logs.join('\n').includes(code), 'الرمز في مخرجات الخادم');
  assert.ok(!dump.includes(email), 'البريد الكامل لا يُكتب في سجلات الدخول (مقنّع)');
});

test('مزوّد Resend عبر API: المفتاح في الترويسة والمحتوى الصحيح، والفشل برسالة عامة بلا تفاصيل داخلية', async () => {
  Object.assign(mods.config, { mailProvider: 'resend', resendApiKey: 're_test_key_123', resendApiUrl: `http://127.0.0.1:${resendSrv.address().port}/emails` });
  resendHits = []; resendStatus = 200;
  const c = await fresh();
  assert.equal((await request(c, 'resend@example.com', { lang: 'en' })).status, 200);
  const h = resendHits[0];
  assert.equal(h.headers.authorization, 'Bearer re_test_key_123');
  assert.deepEqual(h.body.to, ['resend@example.com']);
  assert.match(h.body.from, /no-reply@naseq\.test/);
  assert.match(h.body.subject, /sign-in code/);
  assert.doesNotMatch(h.body.subject, /\d{6}/);
  assert.match(h.body.html, /lang="en"/);
  assert.match(h.body.text, /\b\d{6}\b/);
  resendStatus = 500;
  const bad = await request(c, 'resend-fail@example.com');
  assert.equal(bad.status, 502);
  assert.equal(bad.data.code, 'MAIL_FAILED');
  assert.ok(!JSON.stringify(bad.data).includes('secret-internal-detail'));
  const sec = mods.db.q.get("SELECT details FROM security_log WHERE type = 'mail_failed' ORDER BY id DESC");
  assert.match(sec.details, /http_500/);
  assert.equal(mods.db.q.get("SELECT COUNT(*) n FROM otp_codes WHERE email = 'resend-fail@example.com' AND used_at IS NULL").n, 0, 'الرمز الذي لم يصل يُبطل');
  // مزوّد بلا مفتاح: الدخول غير متاح (لا رجوع لصندوق العرض)
  mods.config.resendApiKey = '';
  const off = await request(c, 'nokey@example.com');
  assert.equal(off.status, 503);
  assert.equal(off.data.code, 'MAIL_NOT_CONFIGURED');
});

test('التشغيل التجاري يرفض الإقلاع بلا مزوّد بريد أو بمفتاح ناقص أو بصندوق العرض', () => {
  const strong = (c) => c.repeat(40);
  const env = { PATH: process.env.PATH, NASEQ_SKIP_ENV_FILE: '1', APP_ENV: 'production', PUBLIC_URL: 'https://shop.example.com', DB_PATH: '/tmp/naseq-prod-check.db', SESSION_SECRET: strong('a'), OTP_PEPPER: strong('b'), PAYMENT_WEBHOOK_SECRET: strong('c'), BACKUP_KEY: strong('d') };
  const check = (over) => { try { execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', "const { assertProductionConfig } = await import('./server/config.js'); assertProductionConfig(); console.log('OK')"], { cwd: ROOT, env: { ...env, ...over }, encoding: 'utf8', stdio: 'pipe' }); return 'OK'; } catch (e) { return String(e.stderr || e.message); } };
  assert.match(check({}), /مزوّد البريد غير مضبوط/);
  assert.match(check({ MAIL_PROVIDER: 'resend' }), /RESEND_API_KEY مطلوب/);
  assert.match(check({ MAIL_PROVIDER: 'demo' }), /غير مسموح/);
  assert.equal(check({ MAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_live_xxx' }), 'OK');
  assert.equal(check({ SMTP_URL: 'smtp://mail.example.com:587' }), 'OK');
});
