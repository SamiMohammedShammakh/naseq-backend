// أسعار الصرف من قاعدة البيانات: قراءة للعرض، وتعديل يدوي من الإدارة، وتحديث تلقائي اختياري.
import { config } from '../config.js';
import { q } from '../db.js';
import { HttpError } from './security.js';
import { CURRENCIES, SUPPORTED, BASE, MAX_JUMP, changeRatio, formatRate } from './currency.js';

export const allRates = () => q.all('SELECT currency, rate_per_unit, source, updated_at, updated_by FROM exchange_rates ORDER BY CASE currency WHEN \'TRY\' THEN 0 ELSE 1 END, currency');
export const rateOf = (code) => q.get('SELECT rate_per_unit FROM exchange_rates WHERE currency = ?', code)?.rate_per_unit || null;

/** ما تحتاجه الواجهة والتطبيق: العملات وأسعارها (العرض فقط ممكن حين تكون عملة المتجر الليرة) */
export function publicFx(storeCurrency) {
  const enabled = storeCurrency === BASE;
  return {
    base: BASE, enabled,
    currencies: enabled ? allRates().map((r) => ({ ...CURRENCIES[r.currency], rate: r.rate_per_unit, updated_at: r.updated_at, source: r.source })) : [],
  };
}

/** يحدّث سعرًا بعد التحقق: موجب، وليس عملة الأساس، والتغيّر الشاذ (>25%) يتطلب تأكيدًا صريحًا */
export function updateRate({ code, rate, source, confirm, userId }) {
  if (!SUPPORTED.includes(code) || code === BASE) throw new HttpError(400, 'عملة غير مدعومة للتعديل.', 'BAD_CURRENCY');
  if (!Number.isSafeInteger(rate) || rate <= 0) throw new HttpError(400, 'سعر الصرف يجب أن يكون رقمًا أكبر من صفر.', 'BAD_RATE');
  const cur = rateOf(code);
  const ratio = changeRatio(cur, rate);
  if (cur && ratio > MAX_JUMP && !confirm) {
    throw new HttpError(409, `تغيّر السعر ${Math.round(ratio * 100)}% دفعة واحدة (أكثر من ${MAX_JUMP * 100}%). تأكّد من القيمة ثم أكّد الحفظ.`, 'RATE_JUMP', { currency: code, from: formatRate(cur), to: formatRate(rate), change_pct: Math.round(ratio * 1000) / 10 });
  }
  q.run('UPDATE exchange_rates SET rate_per_unit = ?, source = ?, updated_at = ?, updated_by = ? WHERE currency = ?', rate, source, Date.now(), userId ?? null, code);
  return { currency: code, from: cur, to: rate, change_pct: Math.round(ratio * 1000) / 10, jump_confirmed: ratio > MAX_JUMP };
}

/** التحديث التلقائي (اختياري): معطّل ما لم يُضبط RATES_API_KEY. المزوّد الافتراضي exchangerate-api.com (خطة مجانية) */
export const autoRatesEnabled = () => !!config.ratesApiKey;
export async function fetchAutoRates() {
  if (!autoRatesEnabled()) throw new HttpError(400, 'التحديث التلقائي غير مفعّل. اضبط RATES_API_KEY في بيئة الخادم، أو عدّل الأسعار يدويًا.', 'AUTO_RATES_OFF');
  const url = config.ratesApiUrl.replace('{key}', encodeURIComponent(config.ratesApiKey)).replace('{base}', BASE);
  let data;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } });
    data = await r.json();
    if (!r.ok) throw new Error(String(r.status));
  } catch { throw new HttpError(502, 'تعذّر الاتصال بمزوّد الأسعار. حاول لاحقًا أو عدّل يدويًا.', 'RATES_PROVIDER'); }
  const per = data?.conversion_rates || data?.rates || {}; // كم وحدة من العملة تساوي ليرة واحدة
  const out = {};
  for (const code of SUPPORTED) {
    if (code === BASE) continue;
    const x = Number(per[code]);
    if (!(x > 0) || !Number.isFinite(x)) throw new HttpError(502, `المزوّد لم يُرجع سعرًا صالحًا لـ ${code}.`, 'RATES_PROVIDER');
    out[code] = Math.round(1_000_000 / x); // ميكرو-ليرة لكل وحدة (تحويل السعر مرة واحدة إلى عدد صحيح)
  }
  return out;
}
