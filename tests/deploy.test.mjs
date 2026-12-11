// إعدادات النشر: واجهة على نطاق آخر (Netlify) وخادم API فقط (Render).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { ROOT } from './helpers.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'naseq-deploy-'));
const base = { ...process.env, NASEQ_SKIP_ENV_FILE: '1', NODE_ENV: 'test' };
const strong = (n) => n.repeat(40);
const liveDb = path.join(dir, 'shop-live.db');
const prodEnv = (over = {}) => ({ ...base, APP_ENV: 'production', PORT: '0', DB_PATH: liveDb, MEDIA_DIR: path.join(dir, 'live-media'), PUBLIC_URL: 'https://api.naseq.example', SMTP_URL: 'smtp://127.0.0.1:2525', TRUST_PROXY: '1', SESSION_SECRET: strong('a'), OTP_PEPPER: strong('b'), PAYMENT_WEBHOOK_SECRET: strong('c'), BACKUP_KEY: strong('d'), ...over });
const children = [];
after(() => children.forEach((c) => c.kill()));

async function boot(env) {
  const child = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', `
    process.chdir(${JSON.stringify(ROOT)});
    const { createApp } = await import('./server/app.js');
    const s = createApp().listen(0, '127.0.0.1', () => console.log('PORT=' + s.address().port));`], { cwd: ROOT, env });
  children.push(child);
  const port = await new Promise((res, rej) => { child.stdout.on('data', (d) => { const m = String(d).match(/PORT=(\d+)/); if (m) res(m[1]); }); child.stderr.on('data', (d) => process.stderr.write(d)); child.on('exit', rej); });
  return `http://127.0.0.1:${port}`;
}

test('CROSS_SITE_COOKIES يُرفض بدون كوكيز Secure، وALLOWED_ORIGINS يجب أن يكون https', () => {
  const r = spawnSync(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...base, APP_ENV: 'demo', PORT: '0', DB_PATH: path.join(dir, 'd.db'), CROSS_SITE_COOKIES: '1' }, encoding: 'utf8', timeout: 10000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /CROSS_SITE_COOKIES/);
  const r2 = spawnSync(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: prodEnv({ ALLOWED_ORIGINS: 'http://naseq.netlify.app' }), encoding: 'utf8', timeout: 10000 });
  assert.equal(r2.status, 1);
  assert.match(r2.stderr, /ALLOWED_ORIGINS/);
});

test('خادم API فقط في التجاري: فحص الصحة بلا تحويل، كوكي المتجر SameSite=None، والإدارة Strict', async () => {
  execFileSync(process.execPath, ['--no-warnings', 'scripts/create-owner.mjs'], { cwd: ROOT, env: { ...prodEnv(), OWNER_EMAIL: 'boss@shop.example', OWNER_PASSWORD: 'A-very-long-owner-pass-2026!' }, stdio: 'pipe' });
  const url = await boot(prodEnv({ STATIC_DIR: 'none', CROSS_SITE_COOKIES: '1', ALLOWED_ORIGINS: 'https://naseq.netlify.app' }));
  const health = await fetch(url + '/api/health', { redirect: 'manual' });
  assert.equal(health.status, 200, 'فحص الصحة الداخلي لا يُحوَّل');
  assert.equal((await fetch(url + '/api/products', { redirect: 'manual' })).status, 301, 'بقية المسارات تُحوَّل إلى HTTPS');

  const H = { 'x-forwarded-proto': 'https', origin: 'https://naseq.netlify.app' };
  const sess = await fetch(url + '/api/session', { headers: H });
  const cookie = sess.headers.getSetCookie()[0];
  assert.match(cookie, /^__Host-naseq_sid=/);
  assert.match(cookie, /SameSite=None/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /HttpOnly/);
  assert.equal(sess.headers.get('access-control-allow-origin'), 'https://naseq.netlify.app');

  const login = await fetch(url + '/api/admin/login', { method: 'POST', headers: { 'x-forwarded-proto': 'https', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'boss@shop.example', password: 'A-very-long-owner-pass-2026!' }) });
  assert.equal(login.status, 200, await login.clone().text());
  assert.match(login.headers.getSetCookie().find((c) => c.startsWith('__Host-naseq_admin=')), /SameSite=Strict/);

  const root = await fetch(url + '/', { headers: { 'x-forwarded-proto': 'https' } });
  assert.equal((await root.json()).name, 'NASEQ API', 'بدون واجهة: الجذر يصف الـ API');
});
