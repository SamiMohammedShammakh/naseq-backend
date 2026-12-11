// استيراد منتجات المحل أو المورد من ملف CSV (صف لكل لون × مقاس) مع صورها.
// القواعد:
//  • البيانات من المصدر: الاسم، رمز المنتج، الألوان، المقاسات، الصور. السعر بالليرة التركية والمخزون يحددهما المالك.
//  • ما ينقص من السعر أو المخزون أو الصور المصرّح بها يُحفظ كبنود معلّقة، ويبقى المنتج مسودة حتى يراجعه المالك.
//  • لا تُرفق صورة بلا بيان ترخيص/تصريح. كل صورة يُعاد ترميزها (sharp) وتُحذف بياناتها الوصفية.
//  • الاستيراد لا ينشر ولا يحذف شيئًا: إعادة الاستيراد تحدّث وتضيف فقط.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { q, tx, getSetting } from '../db.js';
import { v, bad, asyncH, rateLimit, audit } from './security.js';
import { processImage } from './media.js';
import { refreshPending, readiness } from './readiness.js';

const MIN = 60 * 1000;
const MAX_ROWS = 2000;
const MAX_IMAGES = 60;
export const TEMPLATE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'product-import-template.csv');

/* ───────── CSV ───────── */
// يقبل الفاصلة أو الفاصلة المنقوطة (Excel التركي/العربي) أو Tab، ويتجاهل BOM
export function parseCsv(text) {
  text = String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const first = text.split('\n', 1)[0];
  const count = (ch) => { let n = 0, inq = false; for (const c of first) { if (c === '"') inq = !inq; else if (!inq && c === ch) n++; } return n; };
  const delim = [';', '\t', ','].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ',');
  const rows = []; let row = [], cell = '', inq = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inq) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inq = false; } else cell += c;
    } else if (c === '"' && cell === '') inq = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; if (rows.length > MAX_ROWS + 1) break; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return { delim, rows: rows.filter((r) => r.some((x) => x.trim() !== '')) };
}

// أسماء الأعمدة المقبولة (إنجليزية أو عربية)
const COLS = {
  category: ['category', 'القسم'], code: ['code', 'product_code', 'رمز المنتج', 'الرمز'], name: ['name', 'اسم المنتج', 'الاسم'],
  subtitle: ['subtitle', 'وصف مختصر'], description: ['description', 'الوصف'], color: ['color', 'اللون'], color_hex: ['color_hex', 'درجة اللون', 'hex'],
  size: ['size', 'المقاس'], sku: ['sku'], price_try: ['price_try', 'price', 'السعر', 'السعر بالليرة'], compare_price_try: ['compare_price_try', 'السعر قبل الخصم'],
  stock: ['stock', 'المخزون', 'الكمية'], images: ['images', 'الصور', 'صور القطعة'], model_images: ['model_images', 'صور العارض', 'صور على العارض'],
  image_license: ['image_license', 'ترخيص الصور', 'تصريح الصور'], source_name: ['source_name', 'المصدر'], source_url: ['source_url', 'رابط المصدر'],
  stage_bg: ['stage_bg', 'خلفية المشهد'], size_guide: ['size_guide', 'دليل المقاسات'],
};
const CATEGORY = { clothing: 'clothing', 'ملابس': 'clothing', 'الملابس': 'clothing', shoes: 'shoes', 'أحذية': 'shoes', 'الأحذية': 'shoes', accessories: 'accessories', 'إكسسوارات': 'accessories', 'الإكسسوارات': 'accessories' };

function headerMap(header) {
  const norm = (s) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const map = {}; const unknown = [];
  header.forEach((h, i) => {
    const key = Object.keys(COLS).find((k) => COLS[k].some((a) => norm(a) === norm(h)));
    if (key && map[key] == null) map[key] = i; else if (h.trim()) unknown.push(h.trim());
  });
  return { map, unknown };
}

// «1299.90» «1.299,90» «1,299.90» «₺1.299» «1299 TL» ← قيمة عشرية؛ فارغ ← null
export function parsePrice(raw) {
  let s = String(raw ?? '').replace(/[₺\s]|TL|TRY/gi, '');
  if (!s) return null;
  if (!/^\d[\d.,]*$/.test(s)) return NaN;
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ',';
    s = s.replace(dec === '.' ? /,/g : /\./g, '').replace(dec, '.');
  } else {
    const sep = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : null;
    if (sep) {
      const parts = s.split(sep);
      // فاصل واحد يليه 3 أرقام بالضبط = فاصل آلاف (1.299 = 1299)؛ غير ذلك فاصل عشري
      s = parts.length > 2 || parts.at(-1).length === 3 ? parts.join('') : parts.join('.');
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

const splitList = (s) => String(s || '').split(/[|;\n]/).map((x) => x.trim()).filter(Boolean);
const baseName = (s) => path.basename(String(s).replace(/\\/g, '/')).normalize('NFC').toLowerCase();
const slugOf = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'product';
const skuOf = (s) => String(s).toUpperCase().replace(/[^A-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const sizeToken = (s) => skuOf(s) || 'OS';

/* ───────── التخطيط (بلا كتابة) ───────── */
// fileNames: أسماء الصور المرفقة. يعيد خطة تُعرض للمالك قبل التنفيذ، ويُعاد حسابها على الخادم عند التنفيذ.
export function planImport(text, fileNames = []) {
  const store = getSetting('store', {}) || {};
  const minor = 10 ** (store.minor_units ?? 2);
  const errors = [], warnings = [];
  const files = new Set(fileNames.map(baseName));
  const { delim, rows } = parseCsv(text);
  if (!rows.length) return { ok: false, errors: [{ line: 0, msg: 'الملف فارغ.' }], warnings, products: [] };
  if (rows.length > MAX_ROWS + 1) return { ok: false, errors: [{ line: 0, msg: `الحد الأقصى ${MAX_ROWS} صف في الملف الواحد.` }], warnings, products: [] };
  const { map, unknown } = headerMap(rows[0]);
  for (const k of ['code', 'name', 'category', 'color', 'size']) if (map[k] == null) errors.push({ line: 1, msg: `العمود «${COLS[k][0]}» (${COLS[k][1]}) غير موجود في السطر الأول.` });
  if (unknown.length) warnings.push({ line: 1, msg: `أعمدة غير معروفة تُجوهلت: ${unknown.slice(0, 8).join('، ')}` });
  if (store.currency !== 'TRY' && (map.price_try != null || map.compare_price_try != null)) {
    errors.push({ line: 0, msg: `عملة المتجر الحالية ${store.currency || '—'}. الأسعار المستوردة بالليرة التركية: حوّل العملة إلى TRY (₺) من «إعدادات المتجر» أولًا.` });
  }
  if (errors.length) return { ok: false, delim, errors, warnings, products: [] };

  const cell = (r, k) => (map[k] == null ? '' : String(r[map[k]] ?? '').trim());
  const groups = new Map();
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const code = cell(r, 'code');
    try {
      v.str(code, { name: 'رمز المنتج', max: 60, pattern: /^[A-Za-z0-9][A-Za-z0-9._/-]*$/ });
      v.str(cell(r, 'name'), { name: 'اسم المنتج', min: 2, max: 120 });
      if (!CATEGORY[cell(r, 'category').toLowerCase()]) throw bad(`القسم «${cell(r, 'category')}» غير معروف (clothing / shoes / accessories).`);
      v.str(cell(r, 'color'), { name: 'اللون', max: 40 });
      v.str(cell(r, 'size'), { name: 'المقاس', max: 20 });
    } catch (e) { errors.push({ line, msg: e.message }); return; }
    if (!groups.has(code)) groups.set(code, []);
    groups.get(code).push({ line, r });
  });

  const skusInFile = new Map();
  const products = [];
  for (const [code, list] of groups) {
    const first = (k) => list.map(({ r }) => cell(r, k)).find(Boolean) || '';
    const existing = q.get('SELECT id, slug, status, price, is_demo FROM products WHERE code = ?', code);
    const plan = {
      code, action: existing ? 'update' : 'create', product_id: existing?.id || null, lines: list.map((x) => x.line),
      name: first('name'), category: CATEGORY[first('category').toLowerCase()], subtitle: first('subtitle'), description: first('description'), size_guide: first('size_guide'),
      source_name: first('source_name'), source_url: first('source_url'), image_license: first('image_license'),
      price: null, compare_price: null, colors: [], sizes: [], variants: [], pending: [], notes: [],
    };
    try {
      v.str(plan.subtitle, { name: 'الوصف المختصر', max: 160, required: false });
      v.str(plan.description, { name: 'الوصف', max: 4000, required: false });
      v.str(plan.size_guide, { name: 'دليل المقاسات', max: 2000, required: false });
      v.str(plan.source_name, { name: 'المصدر', max: 120, required: false });
      v.str(plan.source_url, { name: 'رابط المصدر', max: 300, required: false, pattern: /^https?:\/\/[^\s<>"']+$/ });
      v.str(plan.image_license, { name: 'ترخيص الصور', max: 160, required: false });
    } catch (e) { errors.push({ line: list[0].line, msg: `${code}: ${e.message}` }); continue; }
    if (new Set(list.map(({ r }) => CATEGORY[cell(r, 'category').toLowerCase()])).size > 1) plan.notes.push('القسم مختلف بين الصفوف؛ اعتُمد الأول.');
    if (new Set(list.map(({ r }) => cell(r, 'name'))).size > 1) plan.notes.push('الاسم مختلف بين الصفوف؛ اعتُمد الأول.');
    if (existing && existing.is_demo) { errors.push({ line: list[0].line, msg: `${code}: الرمز مستخدم لمنتج تجريبي.` }); continue; }

    // السعر: سعر لكل لون، وسعر المنتج هو الأقل. اختلاف السعر بين مقاسات اللون نفسه غير مدعوم ← يُترك للمراجعة.
    const priceByColor = new Map(); let priceProblem = false, priceMissing = false, comparePrice = null;
    let stockMissing = false, hexMissing = false;
    const colorIdx = new Map();
    for (const { line, r } of list) {
      const colorName = cell(r, 'color'); const size = cell(r, 'size');
      if (!colorIdx.has(colorName)) {
        const hexRaw = cell(r, 'color_hex'); const stageRaw = cell(r, 'stage_bg');
        const okHex = /^#?[0-9a-fA-F]{6}$/.test(hexRaw);
        if (!okHex) hexMissing = true;
        colorIdx.set(colorName, plan.colors.length);
        plan.colors.push({ name: colorName, hex: okHex ? `#${hexRaw.replace('#', '').toUpperCase()}` : null, stage_bg: /^#?[0-9a-fA-F]{6}$/.test(stageRaw) ? `#${stageRaw.replace('#', '').toUpperCase()}` : null, images: [], model_images: [], missing_files: [] });
      }
      const color = plan.colors[colorIdx.get(colorName)];
      if (!plan.sizes.includes(size)) plan.sizes.push(size);
      // السعر
      const pr = parsePrice(cell(r, 'price_try'));
      if (Number.isNaN(pr)) { warnings.push({ line, msg: `${code}: السعر «${cell(r, 'price_try')}» غير مفهوم؛ تُرك للمراجعة.` }); priceMissing = true; }
      else if (pr == null || pr <= 0) priceMissing = true;
      else {
        const m = Math.round(pr * minor);
        if (priceByColor.has(colorName) && priceByColor.get(colorName) !== m) priceProblem = true;
        if (!priceByColor.has(colorName)) priceByColor.set(colorName, m);
      }
      const cp = parsePrice(cell(r, 'compare_price_try'));
      if (cp && !Number.isNaN(cp)) comparePrice = Math.max(comparePrice || 0, Math.round(cp * minor));
      // المخزون
      const stRaw = cell(r, 'stock'); let stock = null;
      if (stRaw === '') stockMissing = true;
      else if (!/^\d{1,6}$/.test(stRaw)) { warnings.push({ line, msg: `${code}: المخزون «${stRaw}» غير صالح؛ تُرك للمراجعة.` }); stockMissing = true; }
      else stock = Number(stRaw);
      // SKU
      let sku = cell(r, 'sku');
      if (sku && !/^[A-Za-z0-9_-]{1,60}$/.test(sku)) { warnings.push({ line, msg: `${code}: SKU «${sku}» يحوي رموزًا غير مسموحة؛ وُلّد رمز بديل.` }); sku = ''; }
      if (!sku) sku = skuOf(`${code}-${colorIdx.get(colorName) + 1}-${sizeToken(size)}`);
      if (skusInFile.has(sku) && skusInFile.get(sku) !== `${code}|${colorName}|${size}`) { errors.push({ line, msg: `${code}: SKU «${sku}» مكرر في الملف.` }); continue; }
      skusInFile.set(sku, `${code}|${colorName}|${size}`);
      const owner = q.get('SELECT product_id FROM variants WHERE sku = ?', sku);
      if (owner && owner.product_id !== existing?.id) { errors.push({ line, msg: `${code}: SKU «${sku}» مستخدم لمنتج آخر في المتجر.` }); continue; }
      if (plan.variants.some((x) => x.color === colorName && x.size === size)) { warnings.push({ line, msg: `${code}: ${colorName} / ${size} مكرر؛ اعتُمد الصف الأول.` }); continue; }
      plan.variants.push({ color: colorName, size, sku, stock });
      // الصور: أسماء ملفات مرفقة، لكل لون
      for (const [k, list2] of [['images', splitList(cell(r, 'images'))], ['model_images', splitList(cell(r, 'model_images'))]]) {
        for (const f of list2) {
          const b = baseName(f);
          if (color[k].includes(b) || color.missing_files.includes(b)) continue;
          if (files.has(b)) color[k].push(b); else color.missing_files.push(b);
        }
      }
    }
    // تجميع السعر
    if (priceByColor.size) {
      plan.price = Math.min(...priceByColor.values());
      plan.colors.forEach((c) => { const m = priceByColor.get(c.name); c.price = m != null && m !== plan.price ? m : null; });
    }
    if (priceMissing || priceProblem || !priceByColor.size) plan.pending.push('price');
    if (priceProblem) plan.notes.push('السعر يختلف بين مقاسات اللون نفسه؛ حدّده من اللوحة.');
    if (comparePrice && plan.price && comparePrice > plan.price) plan.compare_price = comparePrice;
    if (stockMissing) plan.pending.push('stock');
    if (hexMissing) plan.pending.push('color_hex');
    // الصور المصرّح بها
    const anyImages = plan.colors.some((c) => c.images.length || c.model_images.length);
    if (anyImages && !plan.image_license) {
      plan.notes.push('لا يوجد بيان ترخيص/تصريح للصور (عمود image_license)؛ لن تُرفق الصور.');
      plan.colors.forEach((c) => { c.skipped = c.images.length + c.model_images.length; c.images = []; c.model_images = []; });
    }
    for (const c of plan.colors) if (c.missing_files.length) plan.notes.push(`صور غير مرفقة للون ${c.name}: ${c.missing_files.slice(0, 5).join('، ')}`);
    if (plan.colors.some((c) => !c.images.length)) plan.pending.push('images');
    plan.pending = [...new Set(plan.pending)];
    plan.status = 'draft';
    if (existing) {
      plan.slug = existing.slug;
      plan.current_status = existing.status;
    } else {
      let slug = slugOf(code), n = 2;
      while (q.get('SELECT 1 FROM products WHERE slug = ?', slug) || products.some((p) => p.slug === slug)) slug = `${slugOf(code)}-${n++}`;
      plan.slug = slug;
    }
    products.push(plan);
  }
  return { ok: errors.length === 0 && products.length > 0, delim, errors, warnings, products,
    summary: { products: products.length, create: products.filter((p) => p.action === 'create').length, update: products.filter((p) => p.action === 'update').length,
      variants: products.reduce((n, p) => n + p.variants.length, 0), images: products.reduce((n, p) => n + p.colors.reduce((m, c) => m + c.images.length + c.model_images.length, 0), 0),
      needs_review: products.filter((p) => p.pending.length).length } };
}

/* ───────── التنفيذ ───────── */
// fileMap: اسم الملف (أحرف صغيرة) ← { path } أو { buffer }. actor: req أو كائن بنفس الشكل (للسطر البرمجي).
export async function applyImport(plan, fileMap, actor) {
  if (!plan.ok) throw bad('صحّح أخطاء الملف أولًا ثم أعد المعاينة.');
  const results = [];
  for (const p of plan.products) {
    const cat = q.get('SELECT id FROM categories WHERE slug = ?', p.category);
    const res = { code: p.code, name: p.name, action: p.action, images_added: 0, image_errors: [] };
    const ids = tx(() => {
      let id = p.product_id;
      if (id) {
        const cur = q.get('SELECT * FROM products WHERE id = ?', id);
        q.run(`UPDATE products SET category_id=?, name=?, subtitle=?, description=?, size_guide=?, price=?, compare_price=?, source_name=?, source_url=?, updated_at=datetime('now') WHERE id=?`,
          cat.id, p.name, p.subtitle || cur.subtitle, p.description || cur.description, p.size_guide || cur.size_guide, p.price ?? cur.price, p.compare_price ?? cur.compare_price,
          p.source_name || cur.source_name, p.source_url || cur.source_url, id);
      } else {
        id = Number(q.run(`INSERT INTO products (category_id, name, slug, type, subtitle, description, size_guide, price, compare_price, status, featured, featured_sort, code, source_name, source_url, is_demo, pending)
          VALUES (?,?,?,?,?,?,?,?,?,'draft',0,99,?,?,?,0,?)`, cat.id, p.name, p.slug, '', p.subtitle, p.description, p.size_guide, p.price ?? 0, p.compare_price, p.code, p.source_name, p.source_url, JSON.stringify(p.pending)).lastInsertRowid);
      }
      const colorIds = {}; let newColorNoHex = false, newVariantNoStock = false;
      const maxSort = q.get('SELECT COALESCE(MAX(sort), -1) m FROM product_colors WHERE product_id = ?', id).m;
      p.colors.forEach((c, i) => {
        const ex = q.get('SELECT id FROM product_colors WHERE product_id = ? AND name = ?', id, c.name);
        if (ex) {
          q.run('UPDATE product_colors SET hex = COALESCE(?, hex), stage_bg = COALESCE(?, stage_bg), price = ? WHERE id = ?', c.hex, c.stage_bg, c.price ?? null, ex.id);
          colorIds[c.name] = ex.id;
        } else {
          if (!c.hex) newColorNoHex = true;
          colorIds[c.name] = Number(q.run('INSERT INTO product_colors (product_id, name, hex, stage_bg, price, sort) VALUES (?,?,?,?,?,?)', id, c.name, c.hex || '#9A968F', c.stage_bg, c.price ?? null, maxSort + 1 + i).lastInsertRowid);
        }
      });
      for (const x of p.variants) {
        const cid = colorIds[x.color];
        const ex = q.get('SELECT id FROM variants WHERE product_id = ? AND color_id = ? AND size = ?', id, cid, x.size);
        if (ex) q.run('UPDATE variants SET sku = ?, stock = COALESCE(?, stock) WHERE id = ?', x.sku, x.stock, ex.id);
        else { if (x.stock == null) newVariantNoStock = true; q.run('INSERT INTO variants (product_id, color_id, size, sku, stock) VALUES (?,?,?,?,?)', id, cid, x.size, x.sku, x.stock ?? 0); }
      }
      if (p.product_id) {
        // تحديث منتج قائم: ما اعتمده المالك سابقًا (المخزون/درجات الألوان) لا يعود معلّقًا إلا لعناصر جديدة
        const prev = JSON.parse(q.get('SELECT pending FROM products WHERE id = ?', id).pending || '[]');
        const keep = p.pending.filter((k) => (k === 'stock' ? prev.includes('stock') || newVariantNoStock : k === 'color_hex' ? prev.includes('color_hex') || newColorNoHex : true));
        q.run('UPDATE products SET pending = ? WHERE id = ?', JSON.stringify(keep), id);
      }
      return { id, colorIds };
    });
    res.product_id = ids.id;
    // الصور: تُعالج بعد إنشاء المنتج. صور المصدر حقيقية (photo) وليست مولّدة.
    const source = (f) => `${p.source_name || 'المورد'}: ${f}`.slice(0, 160);
    for (const c of p.colors) {
      for (const [role, list] of [['alone', c.images], ['model', c.model_images]]) {
        for (const f of list) {
          const cid = ids.colorIds[c.name];
          if (q.get('SELECT 1 FROM media WHERE product_id = ? AND color_id = ? AND role = ? AND source = ?', ids.id, cid, role, source(f))) continue;
          const file = fileMap.get(f);
          if (!file) { res.image_errors.push(`${f}: غير مرفق`); continue; }
          try {
            const img = await processImage(file.buffer || fs.readFileSync(file.path), `products/${ids.id}`);
            const sort = (q.get('SELECT MAX(sort) m FROM media WHERE product_id = ?', ids.id).m ?? -1) + 1;
            const hasPrimary = q.get('SELECT 1 FROM media WHERE product_id = ? AND is_primary = 1', ids.id);
            q.run(`INSERT INTO media (product_id, color_id, role, url_lg, url_sm, url_avif, width, height, alt, sort, is_primary, illustrative, source, license, kind)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?,?,'photo')`, ids.id, cid, role, img.url_lg, img.url_sm, img.url_avif, img.width, img.height,
              `${p.name} — ${c.name}${role === 'model' ? ' (على العارض)' : ''}`.slice(0, 160), sort, !hasPrimary && role === 'alone' ? 1 : 0, source(f), p.image_license.slice(0, 160));
            res.images_added++;
          } catch (e) { res.image_errors.push(`${f}: ${e.message}`); }
        }
      }
    }
    const r = refreshPending(ids.id, { confirmed: [] });
    // منتج منشور صار ينقصه شيء ← يعود مسودة حتى يراجعه المالك
    const st = q.get('SELECT status FROM products WHERE id = ?', ids.id).status;
    if (st === 'published' && !r.ready) { q.run("UPDATE products SET status = 'draft', featured = 0 WHERE id = ?", ids.id); res.unpublished = true; }
    res.status = q.get('SELECT status FROM products WHERE id = ?', ids.id).status;
    res.pending = readiness(ids.id).issues.map((i) => i.label);
    results.push(res);
  }
  audit(actor, 'products_imported', 'product', '', {
    products: results.map((x) => x.name).slice(0, 50), refs: results.map((x) => x.product_id).slice(0, 50),
    created: results.filter((x) => x.action === 'create').length, updated: results.filter((x) => x.action === 'update').length,
    images: results.reduce((n, x) => n + x.images_added, 0),
  });
  return { results };
}

/* ───────── مسارات لوحة الإدارة (/api/admin/import) ───────── */
export const importRouter = express.Router();
const csvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1, fields: 4, fieldSize: 64 * 1024 } });
const tmpRoot = path.join(os.tmpdir(), 'naseq-import');
const bundleUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { fs.mkdirSync(tmpRoot, { recursive: true }); cb(null, tmpRoot); },
    // اسم عشوائي على القرص؛ الاسم الأصلي يُستخدم للمطابقة فقط
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}`),
  }),
  limits: { fileSize: 12 * 1024 * 1024, files: MAX_IMAGES + 1, fields: 4 },
});
// busboy يقرأ أسماء الملفات غير اللاتينية كـ latin1
const fixName = (n) => { const u = Buffer.from(n, 'latin1').toString('utf8'); return u.includes('�') ? n : u; };

importRouter.get('/template.csv', (req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="naseq-product-import-template.csv"');
  res.send(fs.readFileSync(TEMPLATE_PATH));
});

importRouter.post('/preview', rateLimit('import-preview', 30, MIN), csvUpload.single('csv'), (req, res) => {
  if (!req.file) throw bad('اختر ملف CSV.');
  let names = [];
  try { names = JSON.parse(req.body?.file_names || '[]'); } catch { throw bad('قائمة الصور غير صالحة.'); }
  if (!Array.isArray(names) || names.length > MAX_IMAGES) throw bad(`الحد الأقصى ${MAX_IMAGES} صورة في الدفعة الواحدة.`);
  res.json(planImport(req.file.buffer.toString('utf8'), names.map((n) => v.str(n, { name: 'اسم الصورة', max: 200 }))));
});

importRouter.post('/apply', rateLimit('import-apply', 10, MIN), bundleUpload.fields([{ name: 'csv', maxCount: 1 }, { name: 'images', maxCount: MAX_IMAGES }]), asyncH(async (req, res) => {
  const all = [...(req.files?.csv || []), ...(req.files?.images || [])];
  try {
    const csv = req.files?.csv?.[0];
    if (!csv) throw bad('اختر ملف CSV.');
    if (csv.size > 1024 * 1024) throw bad('ملف CSV أكبر من 1 ميغابايت.');
    const fileMap = new Map((req.files?.images || []).map((f) => [baseName(fixName(f.originalname)), { path: f.path }]));
    // الخطة يُعاد حسابها هنا؛ لا نثق بأي خطة مرسلة من المتصفح
    const plan = planImport(fs.readFileSync(csv.path, 'utf8'), [...fileMap.keys()]);
    if (!plan.ok) return res.status(400).json({ error: 'في الملف أخطاء تمنع الاستيراد.', plan });
    const out = await applyImport(plan, fileMap, req);
    res.json({ ...out, warnings: plan.warnings, summary: plan.summary });
  } finally {
    for (const f of all) fs.rmSync(f.path, { force: true });
  }
}));
