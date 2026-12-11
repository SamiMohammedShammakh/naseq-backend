// طبقة مزوّد البريد بواجهة واحدة: sendMail({ to, subject, html, text })
//   demo   — «صندوق بريد العرض» في الذاكرة (نسخة العرض فقط، ممنوع في التشغيل التجاري)
//   resend — Resend عبر API (الأساسي): RESEND_API_KEY
//   brevo  — Brevo عبر API: BREVO_API_KEY
//   smtp   — أي خادم SMTP عبر nodemailer (احتياطي): SMTP_URL
// الوضع من MAIL_PROVIDER، والمفاتيح من البيئة فقط. الفشل يُرمى بخطأ عام بلا تفاصيل داخلية ويُسجَّل بلا محتوى الرسالة.
import { config } from '../config.js';

const devMailbox = [];
let smtp = null, smtpUrl = '';

export class MailError extends Error { constructor(reason) { super('تعذّر إرسال البريد.'); this.code = 'MAIL_FAILED'; this.reason = reason; } }

/** المزوّد الفعّال: المضبوط صراحة، وإلا SMTP إن وُجد عنوانه، وإلا صندوق العرض (نسخة العرض فقط) */
export function mailProvider() {
  const p = config.mailProvider || (config.smtpUrl ? 'smtp' : config.isProd ? '' : 'demo');
  return ['demo', 'smtp', 'resend', 'brevo'].includes(p) ? p : '';
}
/** هل يمكن الإرسال فعلًا؟ (في التشغيل التجاري: مزوّد حقيقي بمفتاحه، لا صندوق العرض) */
export function mailReady() {
  const p = mailProvider();
  if (p === 'demo') return !config.isProd;
  if (p === 'smtp') return !!config.smtpUrl;
  if (p === 'resend') return !!config.resendApiKey;
  if (p === 'brevo') return !!config.brevoApiKey;
  return false;
}

// «اسم <email@domain>» → { name, email }
function parseFrom(from) {
  const m = /^\s*(.*?)\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(from || '');
  return m ? { name: m[1].replace(/^"|"$/g, ''), email: m[2] } : { name: '', email: String(from || '').trim() };
}
const noBreaks = (s) => !/[\r\n]/.test(String(s ?? ''));

async function postJson(url, headers, body) {
  let r;
  try { r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) }); }
  catch (e) { throw new MailError(e?.name === 'TimeoutError' ? 'timeout' : 'network'); }
  if (!r.ok) throw new MailError(`http_${r.status}`);
  return r.json().catch(() => ({}));
}

export async function sendMail({ to, subject, text, html }) {
  // منع حقن الترويسات: لا أسطر جديدة في المرسل إليه أو الموضوع
  if (!noBreaks(to) || !noBreaks(subject) || !/^[^\s@<>"',;]+@[^\s@<>"',;]+$/.test(to || '')) throw new MailError('bad_input');
  const provider = mailProvider();
  if (!mailReady()) throw new MailError('not_configured');
  if (provider === 'demo') {
    devMailbox.unshift({ to, subject, text, at: new Date().toISOString() });
    devMailbox.length = Math.min(devMailbox.length, 50);
    if (process.env.NODE_ENV !== 'test') console.log(`[demo-mail] إلى ${to}: ${subject}`); // الموضوع لا يحوي الرمز أبدًا
    return { delivered: false, devMailbox: true, provider };
  }
  if (provider === 'resend') {
    const r = await postJson(config.resendApiUrl, { authorization: `Bearer ${config.resendApiKey}` }, { from: config.mailFrom, to: [to], subject, html, text });
    return { delivered: true, provider, id: typeof r.id === 'string' ? r.id : undefined };
  }
  if (provider === 'brevo') {
    const r = await postJson(config.brevoApiUrl, { 'api-key': config.brevoApiKey }, { sender: parseFrom(config.mailFrom), to: [{ email: to }], subject, htmlContent: html, textContent: text });
    return { delivered: true, provider, id: typeof r.messageId === 'string' ? r.messageId : undefined };
  }
  // smtp
  try {
    if (!smtp || smtpUrl !== config.smtpUrl) {
      const nodemailer = (await import('nodemailer')).default;
      smtp = nodemailer.createTransport(config.smtpUrl, { disableFileAccess: true, disableUrlAccess: true });
      smtpUrl = config.smtpUrl;
    }
    const info = await smtp.sendMail({ from: config.mailFrom, to, subject, text, html, disableFileAccess: true, disableUrlAccess: true });
    return { delivered: true, provider, id: info?.messageId };
  } catch (e) { throw new MailError(e?.responseCode ? `smtp_${e.responseCode}` : e?.code === 'ECONNREFUSED' ? 'smtp_refused' : 'smtp_error'); }
}

export const readDevMailbox = (email) => devMailbox.filter((m) => !email || m.to.toLowerCase() === email.toLowerCase()).slice(0, 10);
