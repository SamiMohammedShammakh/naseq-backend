import { q } from '../db.js';

// بنود تنتظر قرار المالك قبل نشر منتج مستورد. تُحفظ في products.pending وتُزال حين تكتمل.
export const PENDING_LABELS = {
  price: 'السعر المعتمد بالليرة',
  stock: 'المخزون الذي يحدده المالك',
  images: 'صورة أصلية مصرّح بها لكل لون',
  color_hex: 'درجة كل لون (للمعاينة)',
  variants: 'مقاس واحد على الأقل',
};

const parse = (s) => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.filter((x) => PENDING_LABELS[x]) : []; } catch { return []; } };

// الألوان التي لا تملك صورة «القطعة وحدها» حقيقية (ليست مولّدة ولا رسمًا) ومعها بيان ترخيص
export function colorsMissingPhoto(productId) {
  return q.all(`SELECT pc.id, pc.name FROM product_colors pc WHERE pc.product_id = ? AND NOT EXISTS (
      SELECT 1 FROM media m WHERE m.product_id = pc.product_id AND (m.color_id = pc.id OR m.color_id IS NULL)
        AND m.role = 'alone' AND m.kind = 'photo' AND m.license != '')
    ORDER BY pc.sort, pc.id`, productId);
}

// يعيد تقييم البنود: يزيل ما اكتمل ويحفظ النتيجة. confirmed = بنود أكّدها المالك بحفظ النموذج (السعر/المخزون/الألوان)
export function refreshPending(productId, { confirmed = [] } = {}) {
  const p = q.get('SELECT id, price, pending FROM products WHERE id = ?', productId);
  if (!p) return null;
  let pending = parse(p.pending).filter((x) => !confirmed.includes(x));
  if (p.price > 0) pending = pending.filter((x) => x !== 'price');
  if (pending.includes('images') && !colorsMissingPhoto(p.id).length) pending = pending.filter((x) => x !== 'images');
  const next = JSON.stringify([...new Set(pending)]);
  if (next !== p.pending) q.run('UPDATE products SET pending = ? WHERE id = ?', next, p.id);
  return readiness(p.id);
}

// ما يمنع النشر الآن
export function readiness(productId) {
  const p = q.get('SELECT id, pending FROM products WHERE id = ?', productId);
  const pending = parse(p?.pending);
  const issues = [...pending];
  if (!q.get('SELECT 1 FROM variants WHERE product_id = ?', productId)) issues.push('variants');
  const missingPhoto = pending.includes('images') ? colorsMissingPhoto(productId).map((c) => c.name) : [];
  return {
    ready: issues.length === 0,
    issues: [...new Set(issues)].map((k) => ({ key: k, label: PENDING_LABELS[k], ...(k === 'images' ? { colors: missingPhoto } : {}) })),
  };
}

export const issuesText = (r) => r.issues.map((i) => (i.colors?.length ? `${i.label} (${i.colors.join('، ')})` : i.label)).join('، ');
