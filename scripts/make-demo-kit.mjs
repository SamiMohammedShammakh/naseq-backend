// يجهّز «عدّة العرض الحي»: صور جاكيت سويدي بلونين (وحده + على العارض) وشعار محل بديل لتجربة إعادة الهوية.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { ROOT } from '../server/config.js';
import * as I from './lib/illustrations.mjs';

const out = path.join(ROOT, 'demo-upload-kit');
fs.mkdirSync(out, { recursive: true });
const items = [
  ['suede-jacket-sand-alone.png', I.clothingImage('trucker', '#B48A62', 'alone', null)],
  ['suede-jacket-sand-on-model.png', I.clothingImage('trucker', '#B48A62', 'model', null)],
  ['suede-jacket-burgundy-alone.png', I.clothingImage('trucker', '#69323E', 'alone', null)],
  ['suede-jacket-burgundy-on-model.png', I.clothingImage('trucker', '#69323E', 'model', null)],
];
for (const [f, s] of items) await sharp(Buffer.from(s), { density: 96 }).resize(1000, 1250).png().toFile(path.join(out, f));
// شعار محل بديل (مِرآة | MIRAA) — لاختبار تغيير الهوية
const alt = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300" viewBox="0 0 600 300"><rect width="600" height="300" fill="none"/>
<circle cx="150" cy="150" r="95" fill="none" stroke="#1F3A5F" stroke-width="18"/><path d="M95 205 205 95" stroke="#C8A24A" stroke-width="18" stroke-linecap="round"/>
<text x="290" y="170" font-family="sans-serif" font-weight="800" font-size="92" fill="#1F3A5F" letter-spacing="6">MIRAA</text></svg>`;
await sharp(Buffer.from(alt), { density: 96 }).png().toFile(path.join(out, 'alt-store-logo-miraa.png'));
fs.writeFileSync(path.join(out, 'README.txt'), `عدّة العرض الحي — نَسَق
- suede-jacket-*-alone.png / *-on-model.png : صور الجاكيت للعرض العملي (الخطوة 1 في دليل العرض). ارفعها مع تفعيل «صورة توضيحية».
- alt-store-logo-miraa.png : شعار محل بديل لتجربة تغيير الهوية من الإعدادات.
كل الصور رسوم توضيحية أصلية من إنتاج المشروع (scripts/lib/illustrations.mjs).
`);
console.log('✓ demo-upload-kit جاهز');
