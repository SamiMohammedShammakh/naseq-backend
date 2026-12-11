// خادم SMTP وهمي للتطوير والاختبار (لا يُستعمل في الإنتاج): يستقبل الرسائل ويعرضها عبر HTTP محلي.
// الاستخدام: node scripts/dev-smtp.mjs [منفذ SMTP=2525] [منفذ HTTP=2526]
// ثم شغّل الخادم بـ MAIL_PROVIDER=smtp SMTP_URL=smtp://127.0.0.1:2525 وافتح http://127.0.0.1:2526/messages
import http from 'node:http';
import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';

const [smtpPort = 2525, httpPort = 2526] = process.argv.slice(2).map(Number);
const messages = [];
const smtp = new SMTPServer({ secure: false, authOptional: true, disabledCommands: ['STARTTLS', 'AUTH'], logger: false,
  onData(stream, session, cb) { simpleParser(stream).then((m) => { messages.unshift({ to: m.to?.text, from: m.from?.text, subject: m.subject, text: m.text, html: m.html, date: new Date().toISOString() }); messages.length = Math.min(messages.length, 200); cb(); }).catch(cb); } });
smtp.listen(smtpPort, '127.0.0.1', () => console.log(`SMTP وهمي على 127.0.0.1:${smtpPort}`));
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/messages') {
    const to = (u.searchParams.get('to') || '').toLowerCase();
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(messages.filter((m) => !to || m.to?.toLowerCase() === to)));
  }
  if (u.pathname === '/last.html') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(messages[0]?.html || '<p>لا رسائل</p>'); }
  res.writeHead(404); res.end();
}).listen(httpPort, '127.0.0.1', () => console.log(`الرسائل: http://127.0.0.1:${httpPort}/messages`));
