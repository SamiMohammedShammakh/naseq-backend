# لقطات شاشة تطبيق الجوال — نَسَق

المطلوب للتسليم ثلاث لقطات: **الرئيسية**، **قائمة المنتجات**، **تفاصيل المنتج**. لا يمكن تشغيل محاكي في بيئة التطوير، لذلك تُلتقط على جهازك. اسم كل ملف بحروف لاتينية فقط:

| الملف | الشاشة | الرابط العميق |
|---|---|---|
| `mobile-01-home.png` | الرئيسية | `/` |
| `mobile-02-products.png` | قائمة المنتجات (قسم الأحذية) | `/products?category=shoes&title=الأحذية` |
| `mobile-03-product.png` | تفاصيل المنتج | `/p/canvas-low-sneaker` |

ضعها في `deliverables/mobile-screenshots/`.

## 1) شغّل التطبيق بالبيانات التجريبية (بلا خادم)

```bash
cd naseq-mobile
npm install
EXPO_PUBLIC_USE_MOCK=1 npx expo start            # Windows PowerShell: $env:EXPO_PUBLIC_USE_MOCK=1; npx expo start
```
- **Android:** شغّل محاكيًا من Android Studio (Device Manager → Pixel 7 مثلًا) ثم اضغط `a` في الطرفية. أو افتح **Expo Go** على هاتفك وامسح رمز QR.
- **iOS (macOS فقط):** اضغط `i` لفتح محاكي iPhone. أو امسح QR بكاميرا iPhone بعد تثبيت Expo Go.

البيانات التجريبية = لقطة من بيانات العرض نفسها (7 منتجات بصورها، 3 أقسام، بالليرة التركية)، فاللقطات تطابق المتجر على الويب.
أول تشغيل يجب أن يكون **من اليمين لليسار**. إن ظهر من اليسار في Expo Go، أغلق التطبيق تمامًا وافتحه مجددًا (يُطبَّق `forcesRTL` عند الإقلاع).

## 2) Android — المحاكي (adb)

```bash
# شريط حالة نظيف (الساعة 9:41، بطارية كاملة، بلا إشعارات)
adb shell settings put global sysui_demo_allowed 1
adb shell am broadcast -a com.android.systemui.demo -e command enter
adb shell am broadcast -a com.android.systemui.demo -e command clock -e hhmm 0941
adb shell am broadcast -a com.android.systemui.demo -e command battery -e level 100 -e plugged false
adb shell am broadcast -a com.android.systemui.demo -e command notifications -e visible false

# عنوان Expo يظهر في الطرفية بعد npx expo start (مثل exp://192.168.1.20:8081)
EXP=exp://192.168.1.20:8081
mkdir -p deliverables/mobile-screenshots

adb shell am start -a android.intent.action.VIEW -d "$EXP/--/"                                   && sleep 4
adb exec-out screencap -p > deliverables/mobile-screenshots/mobile-01-home.png
adb shell am start -a android.intent.action.VIEW -d "$EXP/--/products?category=shoes&title=%D8%A7%D9%84%D8%A3%D8%AD%D8%B0%D9%8A%D8%A9" && sleep 4
adb exec-out screencap -p > deliverables/mobile-screenshots/mobile-02-products.png
adb shell am start -a android.intent.action.VIEW -d "$EXP/--/p/canvas-low-sneaker"               && sleep 4
adb exec-out screencap -p > deliverables/mobile-screenshots/mobile-03-product.png

adb shell am broadcast -a com.android.systemui.demo -e command exit
```
بديل يدوي: زر الكاميرا في شريط أدوات المحاكي (Take screenshot).

## 3) iOS — المحاكي (xcrun simctl)

```bash
xcrun simctl status_bar booted override --time "9:41" --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
EXP=exp://127.0.0.1:8081
mkdir -p deliverables/mobile-screenshots

xcrun simctl openurl booted "$EXP/--/"                                  && sleep 4
xcrun simctl io booted screenshot deliverables/mobile-screenshots/mobile-01-home.png
xcrun simctl openurl booted "$EXP/--/products?category=shoes&title=%D8%A7%D9%84%D8%A3%D8%AD%D8%B0%D9%8A%D8%A9" && sleep 4
xcrun simctl io booted screenshot deliverables/mobile-screenshots/mobile-02-products.png
xcrun simctl openurl booted "$EXP/--/p/canvas-low-sneaker"              && sleep 4
xcrun simctl io booted screenshot deliverables/mobile-screenshots/mobile-03-product.png

xcrun simctl status_bar booted clear
```
بديل يدوي: ‎⌘S‎ في نافذة المحاكي.

## 4) هاتف حقيقي (Expo Go)
افتح كل شاشة بالتنقل، ثم: Android ← زر التشغيل + خفض الصوت. iPhone ← الزر الجانبي + رفع الصوت. انقل الصور إلى الحاسوب وأعد تسميتها بالأسماء أعلاه.

## 5) اللقطات على الخادم الحقيقي (اختياري)
```bash
EXPO_PUBLIC_API_URL=https://naseq-api.onrender.com npx expo start
```
في هذا الوضع يختفي شريط «بيانات تجريبية»، والصور من الخادم المنشور.

## قائمة فحص قبل التسليم
- [ ] الاتجاه من اليمين لليسار (الشعار يمين الرأس، سهم الرجوع يشير لليمين)
- [ ] الخطوط العربية محمّلة (Tajawal للعناوين، وليس خط النظام)
- [ ] شاشة تفاصيل المنتج تُظهر المقاس غير المتاح مشطوبًا
- [ ] الأسماء: `mobile-01-home.png`، `mobile-02-products.png`، `mobile-03-product.png` (لا مسافات ولا رموز)
- [ ] الحجم: كل لقطة PNG أقل من 2MB عادة؛ إن كبرت: `pngquant --quality=70-90 --ext .png --force deliverables/mobile-screenshots/*.png`

## معاينة مرجعية
`naseq-mobile/docs/preview-*.png`: معاينة للشاشات الثلاث من بناء ويب مؤقت (react-native-web، عرض 390). أُخذت للتحقق من التخطيط واتجاه RTL فقط. **ليست بديلًا عن لقطات المحاكي المطلوبة.**
