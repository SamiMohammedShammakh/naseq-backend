// استعادة نسخة احتياطية مشفّرة إلى بيئة منفصلة والتحقق منها.
// الاستخدام: npm run restore -- <ملف.naseqbak> <مجلد-الهدف>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../server/config.js';
import { decrypt, sha256 } from '../server/lib/crypto.js';

const [file, target] = process.argv.slice(2);
if (!file || !target) { console.error('الاستخدام: npm run restore -- <ملف.naseqbak> <مجلد-الهدف>'); process.exit(1); }
const dest = path.resolve(target);
if (dest === path.dirname(config.dbPath)) { console.error('✗ استعد إلى مجلد منفصل، لا فوق بيانات التشغيل الحالية.'); process.exit(1); }
let plain;
try { plain = decrypt(fs.readFileSync(file), config.backupKey); } catch { console.error('✗ تعذّر فك التشفير: BACKUP_KEY غير صحيح أو الملف تالف.'); process.exit(1); }
const mlen = plain.readUInt32BE(0);
const manifest = JSON.parse(plain.subarray(4, 4 + mlen).toString());
const db = plain.subarray(4 + mlen, 4 + mlen + manifest.db_bytes);
const media = plain.subarray(4 + mlen + manifest.db_bytes);
if (sha256(db) !== manifest.db_sha256 || sha256(media) !== manifest.media_sha256) { console.error('✗ فشل التحقق من سلامة النسخة.'); process.exit(1); }
fs.mkdirSync(path.join(dest, 'media'), { recursive: true });
fs.writeFileSync(path.join(dest, 'naseq.db'), db);
if (media.length) execFileSync('tar', ['-C', path.join(dest, 'media'), '-xf', '-'], { input: media });
const d = new DatabaseSync(path.join(dest, 'naseq.db'));
const integrity = d.prepare('PRAGMA integrity_check').get().integrity_check;
const counts = Object.fromEntries(['products', 'variants', 'orders', 'users', 'media', 'audit_log'].map((t) => [t, d.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n]));
const missing = d.prepare("SELECT url_lg FROM media WHERE url_lg LIKE '/media/%'").all().filter((r) => !fs.existsSync(path.join(dest, 'media', r.url_lg.slice(7)))).length;
d.close();
const result = { restored_to: dest, backup_created_at: manifest.created_at, integrity, counts, missing_media_files: missing, ok: integrity === 'ok' && missing === 0 };
console.log(JSON.stringify(result, null, 2));
process.exit(result.ok ? 0 : 1);
