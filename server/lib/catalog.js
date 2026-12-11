import { q, placeholders, getSetting } from '../db.js';

// المنتجات التجريبية (is_demo) تظهر للعميل ما دام المالك لم يُخفها من «إعدادات المتجر › الكتالوج»
export const showDemo = () => (getSetting('catalog', {}) || {}).show_demo !== false;
// شرط الظهور للعميل؛ القيمة ثابتة من الإعدادات وليست من مدخلات المستخدم
export const visibleSql = (a = 'p') => `${a}.status = 'published'${showDemo() ? '' : ` AND ${a}.is_demo = 0`}`;

// جلب بيانات المنتجات المرتبطة (ألوان/مقاسات/صور) بثلاثة استعلامات مجمّعة بدل استعلام لكل منتج (تجنّب N+1)
export function hydrate(products, { full = false } = {}) {
  if (!products.length) return [];
  const ids = products.map((p) => p.id);
  const ph = placeholders(ids);
  const colors = q.all(`SELECT id, product_id, name, hex, stage_bg, price, sort FROM product_colors WHERE product_id IN (${ph}) ORDER BY sort, id`, ...ids);
  const variants = q.all(`SELECT id, product_id, color_id, size, sku, stock FROM variants WHERE product_id IN (${ph}) ORDER BY id`, ...ids);
  const media = q.all(`SELECT id, product_id, color_id, role, url_lg, url_sm, url_avif, width, height, alt, sort, is_primary, kind, illustrative, ref_media_id FROM media WHERE product_id IN (${ph}) ${full ? '' : "AND role IN ('alone','model')"} ORDER BY is_primary DESC, sort, id`, ...ids);
  const by = (arr, key) => arr.reduce((m, r) => ((m[r[key]] ||= []).push(r), m), {});
  const C = by(colors, 'product_id'), V = by(variants, 'product_id'), M = by(media, 'product_id');
  return products.map((p) => {
    const vs = V[p.id] || [];
    const pm = M[p.id] || [];
    const primary = pm.find((m) => m.is_primary && m.role === 'alone') || pm.find((m) => m.role === 'alone') || pm[0] || null;
    const out = {
      id: p.id, slug: p.slug, name: p.name, subtitle: p.subtitle, category: p.category, type: p.type,
      price: p.price, compare_price: p.compare_price, featured: !!p.featured, status: p.status, code: p.code || '',
      colors: (C[p.id] || []).map((c) => ({ ...c, in_stock: vs.some((x) => x.color_id === c.id && x.stock > 0) })),
      sizes: [...new Set(vs.map((x) => x.size))],
      in_stock: vs.some((x) => x.stock > 0),
      image: primary,
      media: full ? pm : pm.filter((m) => m.role !== 'detail'),
      has3d: !!p.model3d_url,
    };
    if (full) Object.assign(out, { description: p.description, size_guide: p.size_guide, model3d_url: p.model3d_url, variants: vs });
    return out;
  });
}

const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'مقاس واحد'];
export const sortSizes = (arr) => [...arr].sort((a, b) => {
  const ia = SIZE_ORDER.indexOf(a), ib = SIZE_ORDER.indexOf(b);
  if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  return Number(a) - Number(b) || String(a).localeCompare(String(b));
});

// كتالوج مع تصفية وتقسيم إلى دفعات (LIMIT/OFFSET) — لا نجلب كل الصفوف
export function listProducts({ category, q: search, size, color, min, max, featured, sort = 'new', page = 1, limit = 12, includeDrafts = false, alt = [] }) {
  const where = [], args = [];
  if (!includeDrafts) where.push(visibleSql());
  if (featured) where.push('p.featured = 1');
  if (category) { where.push('c.slug = ?'); args.push(category); }
  if (search) {
    // alt: نصوص عربية تطابق ترجمتها كلمة البحث (البحث بالتركية/الإنجليزية)
    const altSql = alt.length ? ` OR p.name IN (${placeholders(alt)}) OR p.subtitle IN (${placeholders(alt)})` : '';
    where.push(`(p.name LIKE ? OR p.subtitle LIKE ?${altSql})`); args.push(`%${search}%`, `%${search}%`, ...alt, ...alt);
  }
  if (size) { where.push('EXISTS (SELECT 1 FROM variants v WHERE v.product_id = p.id AND v.size = ? AND v.stock > 0)'); args.push(size); }
  if (color) { where.push('EXISTS (SELECT 1 FROM product_colors pc WHERE pc.product_id = p.id AND pc.name = ?)'); args.push(color); }
  if (min != null) { where.push('p.price >= ?'); args.push(min); }
  if (max != null) { where.push('p.price <= ?'); args.push(max); }
  const W = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = { new: 'p.created_at DESC, p.id DESC', price_asc: 'p.price ASC, p.id', price_desc: 'p.price DESC, p.id' }[sort] || 'p.created_at DESC, p.id DESC';
  const total = q.get(`SELECT COUNT(*) n FROM products p JOIN categories c ON c.id = p.category_id ${W}`, ...args).n;
  const rows = q.all(`SELECT p.*, c.slug AS category FROM products p JOIN categories c ON c.id = p.category_id ${W} ORDER BY ${order} LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
  return { items: hydrate(rows), total, page, pages: Math.max(1, Math.ceil(total / limit)), limit };
}

export function getProduct(slugOrId, { includeDrafts = false } = {}) {
  const p = q.get(`SELECT p.*, c.slug AS category FROM products p JOIN categories c ON c.id = p.category_id WHERE (p.slug = ? OR p.id = ?) ${includeDrafts ? '' : `AND ${visibleSql()}`}`, String(slugOrId), Number(slugOrId) || -1);
  if (!p) return null;
  const [out] = hydrate([p], { full: true });
  out.sizes = sortSizes(out.sizes);
  return out;
}

export function filterOptions(category) {
  const args = category ? [category] : [];
  const cw = category ? 'AND c.slug = ?' : '';
  const sizes = q.all(`SELECT DISTINCT v.size FROM variants v JOIN products p ON p.id = v.product_id JOIN categories c ON c.id = p.category_id WHERE ${visibleSql()} ${cw}`, ...args).map((r) => r.size);
  const colors = q.all(`SELECT pc.name, MIN(pc.hex) hex FROM product_colors pc JOIN products p ON p.id = pc.product_id JOIN categories c ON c.id = p.category_id WHERE ${visibleSql()} ${cw} GROUP BY pc.name ORDER BY pc.name`, ...args);
  const range = q.get(`SELECT MIN(p.price) min, MAX(p.price) max FROM products p JOIN categories c ON c.id = p.category_id WHERE ${visibleSql()} ${cw}`, ...args);
  return { sizes: sortSizes(sizes), colors, price: range };
}

// الأقسام مع عدد المنتجات المنشورة (لتطبيق الجوال والواجهة)
export function categories() {
  return q.all(`SELECT c.slug, c.name, c.sort, COUNT(p.id) AS products FROM categories c LEFT JOIN products p ON p.category_id = c.id AND ${visibleSql()} GROUP BY c.id ORDER BY c.sort, c.id`);
}

// المنتجات المميزة لمشهد كل قسم (مرتبة من لوحة الإدارة)
export function gallery(category) {
  const rows = q.all(`SELECT p.*, c.slug AS category FROM products p JOIN categories c ON c.id = p.category_id WHERE c.slug = ? AND ${visibleSql()} AND p.featured = 1 ORDER BY p.featured_sort, p.id LIMIT 12`, category);
  const items = hydrate(rows, { full: true }).map((p) => ({ ...p, sizes: sortSizes(p.sizes), media: p.media.filter((m) => m.role !== 'detail') }));
  return { items, scene: (getSetting('galleries', {}) || {})[category] || {} };
}
