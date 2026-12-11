// نسخة احتياطية مشفّرة (AES-256-GCM) لقاعدة البيانات ووسائط المتجر.
// الاستخدام: npm run backup [-- --out ./backups]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { config, ROOT } from '../server/config.js';
import { encrypt, sha256 } from '../server/lib/crypto.js';

const outDir = path.resolve(ROOT, process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : './backups');
fs.mkdirSync(outDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'naseq-bak-'));
const dbCopy = path.join(tmp, 'db.sqlite');
// لقطة متسقة أثناء التشغيل
const src = new DatabaseSync(config.dbPath);
src.exec(`VACUUM INTO '${dbCopy.replace(/'/g, "''")}'`);
src.close();
const dbBuf = fs.readFileSync(dbCopy);
const mediaBuf = fs.existsSync(config.mediaDir) ? execFileSync('tar', ['-C', config.mediaDir, '-cf', '-', '.'], { maxBuffer: 2 ** 31 }) : Buffer.alloc(0);
const manifest = Buffer.from(JSON.stringify({ app: 'naseq', env: config.appEnv, created_at: new Date().toISOString(), db_bytes: dbBuf.length, db_sha256: sha256(dbBuf), media_bytes: mediaBuf.length, media_sha256: sha256(mediaBuf) }));
const header = Buffer.alloc(4); header.writeUInt32BE(manifest.length);
const plain = Buffer.concat([header, manifest, dbBuf, mediaBuf]);
const file = path.join(outDir, `naseq-${config.appEnv}-${new Date().toISOString().replace(/[:.]/g, '-')}.naseqbak`);
fs.writeFileSync(file, encrypt(plain, config.backupKey), { mode: 0o600 });
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`✓ نسخة مشفّرة: ${file}\n  قاعدة البيانات ${(dbBuf.length / 1024).toFixed(0)} ك.ب · الوسائط ${(mediaBuf.length / 1048576).toFixed(1)} م.ب`);
console.log('  احفظ BACKUP_KEY في مكان آمن منفصل؛ لا يمكن فك النسخة بدونه.');
