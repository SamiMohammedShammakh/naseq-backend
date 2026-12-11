import path from 'node:path';
import express from 'express';
import { config, ROOT, assertProductionConfig } from './config.js';
import { openDb, q } from './db.js';
import { i18nMiddleware } from './lib/i18n.js';
import { securityHeaders, sessions, csrf, cors, originCheck, rateLimit, errorHandler, HttpError } from './lib/security.js';
import { router as storeRouter } from './routes/store.js';
import { router as adminRouter } from './routes/admin.js';
import { expirePendingPayments } from './lib/orders.js';

export function createApp({ dbFile } = {}) {
  assertProductionConfig();
  openDb(dbFile);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ? 1 : false);
  app.use(securityHeaders);

  // إجبار HTTPS في التشغيل التجاري خلف الوكيل (عدا فحص الصحة الداخلي من منصة الاستضافة)
  if (config.isProd) app.use((req, res, next) => (req.secure || req.path === '/api/health' || req.get('x-forwarded-proto') === 'https' ? next() : res.redirect(301, `https://${req.get('host')}${req.originalUrl}`)));

  // الواجهة (اختيارية): في المستودع الموحّد public/، وفي المستودعات المنفصلة ../naseq-web/public أو STATIC_DIR.
  // بدونها يعمل الخادم كـ API فقط (النشر على Render مع واجهة Netlify).
  const pub = config.staticDir;
  const longCache = { maxAge: '30d', immutable: true };
  // الصور تُطلب أيضًا من واجهة Netlify وتطبيق الجوال: نسمح بتضمينها من نطاق آخر (قراءة فقط)
  app.use('/media', (req, res, next) => { res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); next(); },
    express.static(config.mediaDir, { maxAge: '7d', fallthrough: false, dotfiles: 'deny' }));
  if (pub) {
    app.use('/fonts', express.static(path.join(pub, 'fonts'), longCache));
    app.use('/vendor', express.static(path.join(pub, 'vendor'), longCache));
    app.use(express.static(pub, { index: false, maxAge: config.isProd ? '1h' : 0 }));
  }

  // JSON لكل المسارات عدا إشعار الدفع (يحتاج النص الخام للتحقق من التوقيع)
  const json = express.json({ limit: '200kb' });
  app.use((req, res, next) => (req.path === '/api/payments/webhook' ? next() : json(req, res, next)));
  app.use(i18nMiddleware); // لغة الطلب (ar | tr | en) وترجمة رسائل الأخطاء
  app.use(cors);
  app.use('/api', rateLimit('api', 600, 60 * 1000));
  app.use(originCheck);
  app.use(sessions);
  app.use(csrf);
  app.use((req, res, next) => { if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store'); next(); });

  // فحص الصحة لـ Render/Railway: لا يكشف إصدارات أو مسارات أو أسرار
  app.get('/api/health', (req, res) => {
    let db = false; try { db = !!q.get('SELECT 1 ok'); } catch {}
    res.status(db ? 200 : 503).json({ ok: db, env: config.appEnv, db, uptime_s: Math.round(process.uptime()) });
  });
  app.use('/api/admin', adminRouter);
  app.use(storeRouter);
  app.use('/api', (req, res, next) => next(new HttpError(404, 'المسار غير موجود.')));

  // واجهات الصفحة الواحدة (إن كانت الواجهة مرفقة)
  if (pub) {
    app.get(['/admin', '/admin/*'], (req, res) => res.sendFile(path.join(pub, 'admin', 'index.html')));
    app.get('*', (req, res) => res.sendFile(path.join(pub, 'index.html')));
  } else {
    app.get('/', (req, res) => res.json({ name: 'NASEQ API', health: '/api/health', docs: 'docs/API.md' }));
  }
  app.use(errorHandler);

  const sweeper = setInterval(() => {
    try { expirePendingPayments(); q.run('DELETE FROM sessions WHERE expires_at < ?', Date.now()); q.run('DELETE FROM otp_codes WHERE created_at < ?', Date.now() - 86400000); } catch (e) { console.error('[sweeper]', e.message); }
  }, 60 * 1000);
  sweeper.unref();
  return app;
}
