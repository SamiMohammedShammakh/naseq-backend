// فصل البيئات: التشغيل التجاري يرفض الأسرار الضعيفة وحسابات العرض وأدوات العرض.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { ROOT } from './helpers.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'naseq-env-'));
const demoDb = path.join(dir, 'demo.db');
const base = { ...process.env, NASEQ_SKIP_ENV_FILE: '1', NODE_ENV: 'test' };
execFileSync(process.execPath, ['--no-warnings', 'scripts/seed.mjs'], { cwd: ROOT, env: { ...base, APP_ENV: 'demo', SEED_FAST: '1', DB_PATH: demoDb, MEDIA_DIR: path.join(dir, 'm') }, stdio: 'pipe' });
const strong = (n) => n.repeat(40);
const prodEnv = (over = {}) => ({ ...base, APP_ENV: 'production', PORT: '0', DB_PATH: path.join(dir, 'shop-live.db'), MEDIA_DIR: path.join(dir, 'live-media'), PUBLIC_URL: 'https://shop.example.com', SMTP_URL: 'smtp://127.0.0.1:2525', TRUST_PROXY: '1', SESSION_SECRET: strong('a'), OTP_PEPPER: strong('b'), PAYMENT_WEBHOOK_SECRET: strong('c'), BACKUP_KEY: strong('d'), ...over });
let child;
after(() => child?.kill());

test('التشغيل التجاري يرفض الإقلاع بأسرار العرض', () => {
  const r = spawnSync(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: prodEnv({ SESSION_SECRET: 'change-me-demo-only' }), encoding: 'utf8', timeout: 10000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /SESSION_SECRET/);
  const r2 = spawnSync(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: prodEnv({ DB_PATH: demoDb }), encoding: 'utf8', timeout: 10000 });
  assert.equal(r2.status, 1, 'يرفض قاعدة بيانات العرض');
});

test('بيانات العرض لا تُحمَّل على البيئة التجارية', () => {
  const r = spawnSync(process.execPath, ['--no-warnings', 'scripts/seed.mjs'], { cwd: ROOT, env: prodEnv(), encoding: 'utf8' });
  assert.equal(r.status, 1);
});

test('حسابات العرض وأدواته لا تعمل في البيئة التجارية', async () => {
  fs.copyFileSync(demoDb, path.join(dir, 'shop-live.db')); // أسوأ حالة: نُسخت بيانات عرض إلى التجاري
  child = spawn(process.execPath, ['--no-warnings', '-e', `
    process.chdir(${JSON.stringify(ROOT)});
    const { createApp } = await import('./server/app.js');
    const s = createApp().listen(0, '127.0.0.1', () => console.log('PORT=' + s.address().port));`, '--input-type=module'], { cwd: ROOT, env: prodEnv() });
  const port = await new Promise((res, rej) => { child.stdout.on('data', (d) => { const m = String(d).match(/PORT=(\d+)/); if (m) res(m[1]); }); child.stderr.on('data', (d) => process.stderr.write(d)); child.on('exit', rej); });
  const url = `http://127.0.0.1:${port}`;
  const H = { 'x-forwarded-proto': 'https', 'content-type': 'application/json' };
  const redirect = await fetch(url + '/api/session', { redirect: 'manual' }); // /api/health مستثنى لفحص المنصة الداخلي
  assert.equal(redirect.status, 301, 'HTTP يُحوَّل إلى HTTPS');
  const login = await fetch(url + '/api/admin/login', { method: 'POST', headers: H, body: JSON.stringify({ email: 'owner@naseq.demo', password: 'Naseq@Owner2026' }) });
  assert.equal(login.status, 401, 'حساب العرض مرفوض');
  const sess = await fetch(url + '/api/session', { headers: H });
  assert.match(sess.headers.getSetCookie()[0], /^__Host-naseq_sid=.*Secure/);
  assert.match(sess.headers.get('strict-transport-security'), /max-age/);
  const s = await sess.json();
  assert.equal(s.settings.payments.test, false, 'الدفع التجريبي معطّل');
  assert.equal((await fetch(url + '/api/dev/mailbox', { headers: H })).status, 404);
  assert.equal((await fetch(url + '/api/pay/test/pi_test_x', { headers: H })).status, 404);
});
