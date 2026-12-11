// بدء التشغيل على منصة استضافة (Render/Railway/Docker).
// - التجاري: يشغّل الخادم مباشرة (المالك يُنشأ مرة واحدة بـ npm run create-owner).
// - نسخة العرض المستضافة: تُبنى بيانات العرض تلقائيًا إذا كانت القاعدة فارغة (القرص المؤقت يُمسح عند إعادة النشر).
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { config } = await import('../server/config.js');

function hasCatalog() {
  if (!fs.existsSync(config.dbPath)) return false;
  try {
    const db = new DatabaseSync(config.dbPath, { readOnly: true });
    const n = db.prepare("SELECT COUNT(*) n FROM products").get().n;
    db.close();
    return n > 0;
  } catch { return false; }
}

if (config.isDemo && !hasCatalog()) {
  if (process.env.DEMO_PUBLIC === '1' && !process.env.DEMO_OWNER_PASSWORD) {
    console.error('✗ نسخة عرض على الإنترنت (DEMO_PUBLIC=1): ضع DEMO_OWNER_PASSWORD وDEMO_STAFF_PASSWORD وDEMO_CATALOG_PASSWORD بقيم خاصة.');
    process.exit(1);
  }
  console.log('… قاعدة العرض فارغة: بناء بيانات العرض (قرابة دقيقة)');
  const r = spawnSync(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts/seed.mjs')], { stdio: 'inherit', env: process.env });
  if (r.status !== 0) process.exit(r.status || 1);
}
await import('../server/index.js');
