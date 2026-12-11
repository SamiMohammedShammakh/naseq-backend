# قاعدة البيانات وSQL

| الملف | الوصف |
|---|---|
| `NASEQ_Database.sql` | نسخة PostgreSQL من **مخطط قاعدة بيانات التطبيق الفعلي** (17 جدولًا بالأسماء نفسها، من 5 migrations في `server/db.js`): جداول وقيود وفهارس ودوال ومشغّلات وعروض وبيانات تجريبية آمنة واستعلامات وأمثلة CRUD |
| `NASEQ_Database_ERD.png` | مخطط ERD يُرسم من كتالوج PostgreSQL نفسه (Graphviz) |
| `NASEQ_Database_run_log.txt` | مخرجات تشغيل الملف من قاعدة فارغة |
| `tools/` | مولّد الملف والمخطط (`build_pg_sql.py`، `build_erd.py`، وأجزاء SQL المكتوبة يدويًا) |

> **تقرير Word التركي (`NASEQ_Veri_Tabani_Proje_Raporu.docx`) لم يُنجز بعد.** حُذف التقرير العربي القديم لأنه كان يصف تصميمًا من 27 جدولًا لا يطابق قاعدة التطبيق.

## التشغيل
```bash
createdb naseq && psql -v ON_ERROR_STOP=1 -d naseq -f NASEQ_Database.sql
```
الملف يحذف المخطط `naseq` ويعيد بناءه، فيمكن إعادة تشغيله. اختُبر على PostgreSQL 16.16 من قاعدة فارغة (تشغيلان: exit 0 والمخرجات متطابقة).

## علاقة الملف بقاعدة التطبيق
التطبيق يعمل على **SQLite** (`node:sqlite`، وضع WAL، `foreign_keys=ON`). هذا الملف **تحويل** للمخطط نفسه إلى PostgreSQL: الأسماء والحقول والعلاقات واحدة، والفروق في الأنواع فقط (تُذكر في رأس الملف: IDENTITY، TIMESTAMPTZ، JSONB، قيود CHECK للأعلام). التطبيق نفسه لم يُنقل إلى PostgreSQL.
- بيانات العينة مأخوذة من قاعدة العرض الفعلية بعد `npm run seed`، وكلمات المرور وجُتونات التتبع مستبدلة بقيم وهمية.
- السلة محفوظة في المتصفح (localStorage) فلا جدول لها، وصلاحيات الأدوار عمود في `users`، ومناطق الشحن في `settings`: هذا تصميم التطبيق الحالي، فلم تُضف جداول لزيادة العدد.

## إعادة التوليد
```bash
npm run seed                                   # قاعدة العرض الفعلية data/demo.db
python3 deliverables/sql/tools/build_pg_sql.py data/demo.db deliverables/sql/NASEQ_Database.sql
python3 deliverables/sql/tools/build_erd.py <قاعدة-بعد-تشغيل-الملف> deliverables/sql/NASEQ_Database_ERD.png
```
