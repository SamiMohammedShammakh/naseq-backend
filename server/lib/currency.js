// العملات: الليرة التركية (TRY) هي عملة الأساس والمحاسبة والدفع الوحيدة. الدولار والريال للعرض التقريبي فقط.
// سعر الصرف يُخزّن عددًا صحيحًا: كم «ميكرو-ليرة» تساوي وحدة واحدة من العملة (1 USD = 42.512345 ₺ → 42512345).
// التحويل بأعداد صحيحة (BigInt) بالوحدة الصغرى وتقريب نصف لأعلى — بلا أعداد عشرية للمال.
// نفس الدالة حرفيًا في الواجهة (public/js/shared/currency.js) والتطبيق (mobile/src/utils/currency.ts)،
// وكلها تُختبر بالمتجهات نفسها: tests/fixtures/currency-vectors.json.
export const BASE = 'TRY';
export const RATE_SCALE = 1_000_000; // 6 خانات عشرية للسعر
export const CURRENCIES = {
  TRY: { code: 'TRY', label: '₺', name: 'الليرة التركية', minor: 2 },
  USD: { code: 'USD', label: '$', name: 'الدولار الأمريكي', minor: 2 },
  SAR: { code: 'SAR', label: 'ر.س', name: 'الريال السعودي', minor: 2 },
};
export const SUPPORTED = Object.keys(CURRENCIES);
export const MAX_JUMP = 0.25; // تغيّر أكبر من 25% في تحديث واحد يحتاج تأكيدًا صريحًا

/** يحوّل مبلغًا بالقرش (TRY) إلى الوحدة الصغرى للعملة: round(minor × 10^(m−2) × SCALE / rate) */
export function convertMinor(minorTry, ratePerUnit, minorUnits = 2) {
  if (!Number.isSafeInteger(minorTry)) throw new TypeError('المبلغ يجب أن يكون عددًا صحيحًا بالقرش');
  if (!Number.isSafeInteger(ratePerUnit) || ratePerUnit <= 0) throw new TypeError('سعر الصرف غير صالح');
  const neg = minorTry < 0;
  let num = BigInt(Math.abs(minorTry)) * BigInt(RATE_SCALE);
  let den = BigInt(ratePerUnit);
  const shift = minorUnits - 2;
  if (shift > 0) num *= 10n ** BigInt(shift); else if (shift < 0) den *= 10n ** BigInt(-shift);
  const q = (num * 2n + den) / (den * 2n); // تقريب نصف لأعلى
  const r = Number(q);
  return neg ? -r : r;
}

/** «42.5» أو «42,5» → 42500000 (عدد صحيح). يرفض الصفر والسالب والصيغ العلمية وأكثر من 6 خانات عشرية */
export function parseRate(input) {
  const s = String(input ?? '').trim().replace(',', '.');
  const m = /^(\d{1,7})(?:\.(\d{1,6}))?$/.exec(s);
  if (!m) return null;
  const v = Number(m[1]) * RATE_SCALE + Number((m[2] || '').padEnd(6, '0'));
  return v > 0 ? v : null;
}
export const formatRate = (v) => `${Math.floor(v / RATE_SCALE)}.${String(v % RATE_SCALE).padStart(6, '0')}`.replace(/\.?0+$/, '');

/** نسبة التغيّر بين سعرين (موجبة دائمًا) */
export const changeRatio = (from, to) => (from > 0 ? Math.abs(to - from) / from : 0);
