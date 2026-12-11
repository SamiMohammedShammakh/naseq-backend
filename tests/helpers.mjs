import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// بيئة اختبار معزولة: قاعدة بيانات ووسائط مؤقتة، دون قراءة ملف .env
export function setupEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'naseq-test-'));
  Object.assign(process.env, {
    NASEQ_SKIP_ENV_FILE: '1', NODE_ENV: 'test', APP_ENV: 'demo',
    DB_PATH: path.join(dir, 'test.db'), MEDIA_DIR: path.join(dir, 'media'),
    SESSION_SECRET: 'test-session-secret', OTP_PEPPER: 'test-pepper', PAYMENT_WEBHOOK_SECRET: 'whsec_test', BACKUP_KEY: 'test-backup-key',
  });
  execFileSync(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts/seed.mjs')], { env: { ...process.env, SEED_FAST: '1' }, stdio: 'pipe' });
  return dir;
}

// عميل HTTP بسيط يحفظ الكوكيز ورمز CSRF
export class Client {
  constructor(base) { this.base = base; this.cookies = {}; this.csrf = null; }
  cookieHeader() { return Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; '); }
  async req(method, url, { body, headers = {}, raw, form } = {}) {
    const h = { ...headers };
    if (this.cookieHeader()) h.cookie = this.cookieHeader();
    if (this.csrf && method !== 'GET' && !('x-csrf-token' in h)) h['x-csrf-token'] = this.csrf;
    let payload;
    if (form) payload = form; else if (raw !== undefined) payload = raw; else if (body !== undefined) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(this.base + url, { method, headers: h, body: payload, redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (/Max-Age=0/.test(c)) delete this.cookies[k]; else this.cookies[k] = v; }
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  }
  get(u, o) { return this.req('GET', u, o); }
  post(u, body, o = {}) { return this.req('POST', u, { body, ...o }); }
  put(u, body, o = {}) { return this.req('PUT', u, { body, ...o }); }
  patch(u, body, o = {}) { return this.req('PATCH', u, { body, ...o }); }
  async session() { const r = await this.get('/api/session'); this.csrf = r.data.csrf; return r.data; }
  async adminLogin(email, password) {
    const r = await this.post('/api/admin/login', { email, password });
    if (r.status === 200) this.csrf = r.data.csrf;
    return r;
  }
  async customerLogin(email) {
    await this.session();
    const r1 = await this.post('/api/auth/otp/request', { email });
    if (r1.status !== 200) throw new Error('otp request ' + r1.status + JSON.stringify(r1.data));
    const box = await this.get(`/api/dev/mailbox?email=${encodeURIComponent(email)}`);
    const code = box.data[0].text.match(/\b(\d{6})\b/)[1]; // الموضوع لا يحوي الرمز (الميزة ب)
    const r2 = await this.post('/api/auth/otp/verify', { email, code, name: 'عميل اختبار', consent: true });
    if (r2.status !== 200 || !r2.data.ok) throw new Error('otp verify ' + r2.status + JSON.stringify(r2.data));
    this.csrf = r2.data.csrf;
    return r2;
  }
}

export const key = () => 'k' + Math.random().toString(36).slice(2) + Date.now().toString(36) + 'xxxxxxxx';
export const checkoutBody = (items, over = {}) => ({
  name: 'عميل اختبار', email: 'buyer@example.com', phone: '+90 532 123 45 67', zone_id: 'istanbul', payment_method: 'cod',
  address: { city: 'İstanbul', district: 'Kadıköy', street: 'Moda Cd. No: 10' }, items, ...over,
});
