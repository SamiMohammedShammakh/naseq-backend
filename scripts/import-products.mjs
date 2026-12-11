// استيراد منتجات من سطر الأوامر (لملفات كبيرة أو كتالوج مورد كامل):
//   node scripts/import-products.mjs --csv path/products.csv --images path/images-folder          ← معاينة فقط
//   node scripts/import-products.mjs --csv path/products.csv --images path/images-folder --apply  ← تنفيذ (مسودات)
// القاعدة نفسها التي تستخدمها لوحة الإدارة: لا ينشر ولا يحذف، وما ينقص يبقى معلّقًا للمراجعة.
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../server/db.js';
import { planImport, applyImport } from '../server/lib/importer.js';

const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : null; };
const csvPath = arg('csv'); const dir = arg('images');
if (!csvPath) { console.error('الاستخدام: --csv <ملف> [--images <مجلد>] [--apply]'); process.exit(2); }
openDb();
const fileMap = new Map();
if (dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!f.isFile() || !/\.(jpe?g|png|webp|avif)$/i.test(f.name)) continue;
    fileMap.set(f.name.normalize('NFC').toLowerCase(), { path: path.join(dir, f.name) });
  }
}
const plan = planImport(fs.readFileSync(csvPath, 'utf8'), [...fileMap.keys()]);
for (const e of plan.errors) console.log(`✗ سطر ${e.line}: ${e.msg}`);
for (const w of plan.warnings) console.log(`! سطر ${w.line}: ${w.msg}`);
for (const p of plan.products) {
  console.log(`${p.action === 'create' ? '+' : '~'} ${p.code} — ${p.name} [${p.category}] ألوان ${p.colors.length}، مقاسات ${p.sizes.join('/')}، صور ${p.colors.reduce((n, c) => n + c.images.length + c.model_images.length, 0)}${p.pending.length ? ` — معلّق: ${p.pending.join('، ')}` : ''}`);
  for (const n of p.notes) console.log(`    · ${n}`);
}
if (!process.argv.includes('--apply')) { console.log(plan.ok ? '\nمعاينة فقط. أضف --apply للتنفيذ.' : '\nصحّح الأخطاء أولًا.'); process.exit(plan.ok ? 0 : 1); }
if (!plan.ok) process.exit(1);
const out = await applyImport(plan, fileMap, { user: { id: null, email: 'cli:import-products' }, ip: 'local' });
for (const r of out.results) console.log(`✓ ${r.name}: ${r.status === 'draft' ? 'مسودة' : r.status}، صور ${r.images_added}${r.pending.length ? `، ينقصه: ${r.pending.join('، ')}` : ''}${r.image_errors.length ? `، أخطاء صور: ${r.image_errors.join(' | ')}` : ''}`);
