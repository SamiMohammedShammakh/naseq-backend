import { createApp } from './app.js';
import { config } from './config.js';

let app;
try { app = createApp(); } catch (e) { console.error(e.message); process.exit(1); }
app.listen(config.port, () => {
  console.log(`\n  نَسَق | NASEQ — ${config.isDemo ? 'نسخة العرض التجريبية' : 'التشغيل التجاري'}`);
  console.log(`  المتجر:        ${config.publicUrl}`);
  console.log(`  لوحة الإدارة:  ${config.publicUrl}/admin/login\n`);
});
