// قوالب بريد رمز الدخول: HTML متجاوب بهوية نَسَق + نسخة نصية. العربية (RTL) الافتراضية، والتركية والإنجليزية جاهزتان.
// الموضوع لا يحتوي الرمز أبدًا. كل قيمة متغيرة تُرمَّز قبل وضعها في HTML.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const T = {
  ar: {
    dir: 'rtl', lang: 'ar',
    subject: (store) => `رمز الدخول إلى ${store}`,
    preheader: (min) => `رمزك صالح لمدة ${min} دقائق ولمرة واحدة.`,
    title: 'رمز الدخول إلى حسابك',
    intro: (store) => `استخدم هذا الرمز لتسجيل الدخول إلى ${store}:`,
    expiry: (min) => `الرمز صالح لمدة ${min} دقائق، ويُستعمل مرة واحدة فقط.`,
    ignore: 'إن لم تطلب هذا الرمز فتجاهل هذه الرسالة؛ لن يتغيّر شيء في حسابك.',
    never: 'لن نطلب منك هذا الرمز أبدًا عبر الهاتف أو الرسائل. لا تشاركه مع أحد.',
    footer: (store) => `وصلتك هذه الرسالة لأن أحدهم أدخل بريدك في صفحة الدخول في ${store}.`,
  },
  tr: {
    dir: 'ltr', lang: 'tr',
    subject: (store) => `${store} giriş kodunuz`,
    preheader: (min) => `Kodunuz ${min} dakika geçerlidir ve yalnızca bir kez kullanılabilir.`,
    title: 'Hesabınıza giriş kodu',
    intro: (store) => `${store} hesabınıza giriş yapmak için bu kodu kullanın:`,
    expiry: (min) => `Kod ${min} dakika geçerlidir ve yalnızca bir kez kullanılabilir.`,
    ignore: 'Bu kodu siz istemediyseniz bu e-postayı yok sayın; hesabınızda hiçbir şey değişmez.',
    never: 'Bu kodu sizden asla telefonla veya mesajla istemeyiz. Kimseyle paylaşmayın.',
    footer: (store) => `Bu e-postayı, birisi ${store} giriş sayfasına adresinizi girdiği için aldınız.`,
  },
  en: {
    dir: 'ltr', lang: 'en',
    subject: (store) => `Your ${store} sign-in code`,
    preheader: (min) => `Your code is valid for ${min} minutes and can be used once.`,
    title: 'Your sign-in code',
    intro: (store) => `Use this code to sign in to ${store}:`,
    expiry: (min) => `The code is valid for ${min} minutes and can be used only once.`,
    ignore: "If you didn't request this code, you can ignore this email — nothing will change in your account.",
    never: 'We will never ask you for this code by phone or message. Do not share it.',
    footer: (store) => `You received this email because someone entered your address on the ${store} sign-in page.`,
  },
};
export const MAIL_LANGS = Object.keys(T);

/** { subject, html, text } لرمز الدخول. brand: { name, colors } من إعدادات المتجر */
export function otpEmail({ code, minutes = 10, lang = 'ar', store = {}, brand = {} }) {
  const t = T[lang] || T.ar;
  const name = store.name || 'NASEQ';
  const c = { ivory: '#F4EFE7', charcoal: '#191918', sand: '#CAB39A', burgundy: '#69323E', ...(brand.colors || {}) };
  const align = t.dir === 'rtl' ? 'right' : 'left';
  const font = t.lang === 'ar' ? "Tahoma, 'Segoe UI', Arial, sans-serif" : "'Segoe UI', Helvetica, Arial, sans-serif";
  const digits = String(code).split('').join('&#8202;');
  const html = `<!doctype html>
<html lang="${t.lang}" dir="${t.dir}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(t.title)}</title></head>
<body style="margin:0;padding:0;background:${c.ivory};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(t.preheader(minutes))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c.ivory};">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="${t.dir}" style="max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e6dfd4;font-family:${font};color:${c.charcoal};">
      <tr><td style="background:${c.charcoal};padding:22px 28px;text-align:${align};">
        <span style="font-size:24px;font-weight:800;color:${c.ivory};">${esc(name)}</span>
        <span style="font-size:11px;letter-spacing:4px;color:${c.sand};padding-${t.dir === 'rtl' ? 'right' : 'left'}:10px;">${esc(store.name_en || 'NASEQ')}</span>
      </td></tr>
      <tr><td style="padding:32px 28px 8px;text-align:${align};">
        <h1 style="margin:0 0 12px;font-size:22px;line-height:1.4;color:${c.charcoal};">${esc(t.title)}</h1>
        <p style="margin:0;font-size:16px;line-height:1.8;color:#4a4744;">${esc(t.intro(name))}</p>
      </td></tr>
      <tr><td align="center" style="padding:20px 28px;">
        <div dir="ltr" style="display:inline-block;padding:16px 26px;border-radius:14px;background:${c.ivory};border:1px solid ${c.sand};font-family:'Courier New',monospace;font-size:38px;font-weight:700;letter-spacing:10px;color:${c.charcoal};">${digits}</div>
      </td></tr>
      <tr><td style="padding:4px 28px 8px;text-align:${align};">
        <p style="margin:0 0 10px;font-size:15px;line-height:1.8;color:${c.burgundy};font-weight:700;">${esc(t.expiry(minutes))}</p>
        <p style="margin:0 0 10px;font-size:14px;line-height:1.8;color:#4a4744;">${esc(t.ignore)}</p>
        <p style="margin:0;font-size:13px;line-height:1.8;color:#6f6c67;">${esc(t.never)}</p>
      </td></tr>
      <tr><td style="padding:24px 28px 28px;text-align:${align};border-top:1px solid #efe9df;">
        <p style="margin:0;font-size:12px;line-height:1.7;color:#8a857e;">${esc(t.footer(name))}</p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;
  const text = [t.title, '', t.intro(name), '', `    ${code}`, '', t.expiry(minutes), t.ignore, t.never, '', '—', t.footer(name)].join('\n');
  return { subject: t.subject(name), html, text };
}
