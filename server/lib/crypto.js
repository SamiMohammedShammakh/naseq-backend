import crypto from 'node:crypto';

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const hmac = (key, s, enc = 'hex') => crypto.createHmac('sha256', key).update(s).digest(enc);
export function safeEqual(a, b) {
  const A = Buffer.from(String(a)), B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

// كلمات المرور: scrypt مع ملح عشوائي
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$${salt.toString('base64')}$${key.toString('base64')}`;
}
export function verifyPassword(pw, stored) {
  if (!stored || !stored.startsWith('scrypt$')) { crypto.scryptSync('x', 'y', 64); return false; }
  const [, N, salt, key] = stored.split('$');
  const k = crypto.scryptSync(String(pw), Buffer.from(salt, 'base64'), 64, { N: Number(N), r: 8, p: 1 });
  return crypto.timingSafeEqual(k, Buffer.from(key, 'base64'));
}

// رمز تحقق من 6 أرقام
export const otpCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

// ───── TOTP (RFC 6238) لحسابات الإدارة ─────
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(str) {
  const s = str.replace(/=+$/, '').replace(/\s/g, '').toUpperCase();
  let bits = 0, value = 0; const out = [];
  for (const ch of s) { const i = B32.indexOf(ch); if (i < 0) continue; value = (value << 5) | i; bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));
export function totpAt(secret, step) {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
// يعيد رقم الخطوة المطابقة (لمنع إعادة استخدام الرمز) أو null
export function verifyTotp(secret, code, lastStep = 0, now = Date.now()) {
  const step = Math.floor(now / 30000);
  for (const s of [step - 1, step, step + 1]) {
    if (s > lastStep && safeEqual(totpAt(secret, s), String(code).trim())) return s;
  }
  return null;
}
export const totpUri = (secret, label, issuer = 'NASEQ') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(label)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&period=30&digits=6`;

// تشفير متماثل (للنسخ الاحتياطية وسر TOTP المخزّن)
export function deriveKey(secret, salt) { return crypto.scryptSync(secret, salt, 32); }
export function encrypt(buf, secret) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', deriveKey(secret, salt), iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([Buffer.from('NSQ1'), salt, iv, c.getAuthTag(), enc]);
}
export function decrypt(buf, secret) {
  if (buf.subarray(0, 4).toString() !== 'NSQ1') throw new Error('صيغة غير معروفة');
  const salt = buf.subarray(4, 20), iv = buf.subarray(20, 32), tag = buf.subarray(32, 48), data = buf.subarray(48);
  const d = crypto.createDecipheriv('aes-256-gcm', deriveKey(secret, salt), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]);
}
