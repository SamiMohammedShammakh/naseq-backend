# المستودعات الثلاثة على GitHub — أوامر جاهزة

المشروع يُطوَّر في مستودع واحد (فيه تاريخ commits المراحل)، ثم يُقسَّم إلى ثلاثة مستودعات نظيفة **بتاريخ جديد**. التقسيم يأخذ الملفات المتتبَّعة في Git فقط، فلا `node_modules` ولا قواعد بيانات ولا ملفات `.env`.

| المستودع | المحتوى | يُنشر على |
|---|---|---|
| `naseq-backend` | `server/` و`scripts/` و`tests/` و`db/` (SQL + تقرير + ERD) و`docs/` و`openapi.yaml` و`Dockerfile` و`render.yaml` | Render أو Railway |
| `naseq-web` | `public/` (المتجر + لوحة الإدارة) و`netlify.toml` و`scripts/` و`screenshots/` | Netlify |
| `naseq-mobile` | تطبيق Expo (TypeScript) | Expo Go / EAS |

## 1) توليد المجلدات الثلاثة (إن لم تستخدم الجاهزة في الحزمة)

```bash
cd naseq                                   # المستودع الموحّد
node scripts/split-repos.mjs ../naseq-repos YOUR_GITHUB_USERNAME
```
اسم المستخدم يُكتب في روابط README بين المستودعات. المجلدات الجاهزة في الحزمة مولّدة بـ `OWNER`: إن استخدمتها، استبدل `OWNER` في ملفات `README.md` باسمك.

## 2) التحقق قبل الرفع (في كل مجلد)

```bash
cd ../naseq-repos/naseq-backend && npm ci && npm test && npm run scan:secrets
cd ../naseq-web     && npm test && node ../naseq-backend/scripts/scan-secrets.mjs .
cd ../naseq-mobile  && npm ci && npm test && npx tsc --noEmit && node ../naseq-backend/scripts/scan-secrets.mjs .
```

## 3) إنشاء المستودعات ورفعها

استبدل `YOUR_GITHUB_USERNAME` باسمك. الطريقة (أ) تحتاج [GitHub CLI](https://cli.github.com) بعد `gh auth login`.

### naseq-backend
```bash
cd ../naseq-repos/naseq-backend
git init -b main
git add .
git status --short | grep -E '\.env$|node_modules|\.db$' && echo "توقف: ملف لا يجب رفعه" || echo "نظيف"
git commit -m "NASEQ backend: Express API, SQLite, PostgreSQL schema, OpenAPI, Docker/Render"
# (أ) بـ GitHub CLI
gh repo create YOUR_GITHUB_USERNAME/naseq-backend --public --source . --remote origin --push \
  --description "NASEQ store backend — Node.js/Express REST API, PostgreSQL schema, OpenAPI"
# (ب) بدون CLI: أنشئ مستودعًا فارغًا باسم naseq-backend من github.com/new (بلا README)، ثم:
# git remote add origin https://github.com/YOUR_GITHUB_USERNAME/naseq-backend.git
# git push -u origin main
```

### naseq-web
```bash
cd ../naseq-web
git init -b main
git add .
git commit -m "NASEQ web: Arabic RTL storefront + admin, static site for Netlify"
gh repo create YOUR_GITHUB_USERNAME/naseq-web --public --source . --remote origin --push \
  --description "NASEQ storefront — vanilla JavaScript (RTL), deployed on Netlify"
# أو: git remote add origin https://github.com/YOUR_GITHUB_USERNAME/naseq-web.git && git push -u origin main
```

### naseq-mobile
```bash
cd ../naseq-mobile
git init -b main
git add .
git commit -m "NASEQ mobile: React Native + Expo + TypeScript (Android/iOS, RTL)"
gh repo create YOUR_GITHUB_USERNAME/naseq-mobile --public --source . --remote origin --push \
  --description "NASEQ mobile app — React Native, Expo, TypeScript"
# أو: git remote add origin https://github.com/YOUR_GITHUB_USERNAME/naseq-mobile.git && git push -u origin main
```

## 4) بعد الرفع
1. افتح كل مستودع وتأكد أن README يعرض اللقطات.
2. Settings → General → About: أضف رابط Netlify أو Render في خانة Website.
3. **لا تغيّر المستودعات إلى خاصة** إن كان النموذج يتطلب روابط عامة. الأسرار غير موجودة أصلًا في الكود.
4. لتحديث مستودع لاحقًا: عدّل في المستودع الموحّد، وأعد تشغيل `split-repos.mjs` إلى مجلد مؤقت، ثم انسخ التغييرات إلى المستودع المرفوع واعمل commit.

## لماذا تاريخ جديد؟
تاريخ المستودع الموحّد مرفق كحزمة `naseq-monorepo.bundle` (فيه commits المراحل) للرجوع إليه. المستودعات الثلاثة تبدأ نظيفة، فلا يمكن أن تظهر فيها بالخطأ ملفات حُذفت سابقًا من التاريخ (أسرار، قواعد بيانات، node_modules). الفحص `scan:secrets` نظيف على التاريخ كله أيضًا: `git log -p | grep -E 'sk_live_|AKIA|BEGIN .*PRIVATE KEY'` لا يعيد شيئًا.
