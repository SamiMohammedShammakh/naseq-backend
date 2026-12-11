import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { config } from '../config.js';
import { randomToken } from './crypto.js';
import { bad } from './security.js';

const ALLOWED = new Set(['jpeg', 'png', 'webp', 'avif', 'heif', 'svg']);

// يعيد ترميز الصورة (فيحذف بيانات EXIF والموقع) ويجهّز مقاسات الجوال والكمبيوتر
export async function processImage(buffer, folder, { allowSvg = false } = {}) {
  let meta;
  try { meta = await sharp(buffer, { limitInputPixels: 40_000_000 }).metadata(); } catch { throw bad('الملف ليس صورة صالحة.'); }
  if (!ALLOWED.has(meta.format) || (meta.format === 'svg' && !allowSvg)) throw bad('الصيغ المسموحة: JPG أو PNG أو WebP أو AVIF.');
  const dir = path.join(config.mediaDir, folder);
  fs.mkdirSync(dir, { recursive: true });
  const id = randomToken(9);
  const base = sharp(buffer, { density: meta.format === 'svg' ? 144 : undefined }).rotate();
  const lg = await base.clone().resize({ width: 1200, height: 1500, fit: 'inside', withoutEnlargement: meta.format !== 'svg' }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
  const sm = await base.clone().resize({ width: 520, height: 650, fit: 'inside', withoutEnlargement: meta.format !== 'svg' }).webp({ quality: 78 }).toBuffer();
  const avif = await base.clone().resize({ width: 1200, height: 1500, fit: 'inside', withoutEnlargement: meta.format !== 'svg' }).avif({ quality: 55, effort: 2 }).toBuffer();
  fs.writeFileSync(path.join(dir, `${id}-lg.webp`), lg.data);
  fs.writeFileSync(path.join(dir, `${id}-sm.webp`), sm);
  fs.writeFileSync(path.join(dir, `${id}-lg.avif`), avif);
  const url = (f) => `/media/${folder}/${f}`.replace(/\\/g, '/');
  return { url_lg: url(`${id}-lg.webp`), url_sm: url(`${id}-sm.webp`), url_avif: url(`${id}-lg.avif`), width: lg.info.width, height: lg.info.height };
}

export function saveModel(buffer, folder) {
  if (buffer.length < 20 || buffer.subarray(0, 4).toString('ascii') !== 'glTF') throw bad('ملف النموذج يجب أن يكون بصيغة GLB.');
  const dir = path.join(config.mediaDir, folder);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${randomToken(9)}.glb`;
  fs.writeFileSync(path.join(dir, name), buffer);
  return `/media/${folder}/${name}`;
}

export function removeMediaFiles(...urls) {
  for (const u of urls) {
    if (!u || !u.startsWith('/media/')) continue;
    const p = path.resolve(config.mediaDir, '.' + u.slice('/media'.length));
    if (p.startsWith(config.mediaDir)) fs.rmSync(p, { force: true });
  }
}
