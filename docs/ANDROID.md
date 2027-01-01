# تطبيق Android — Connect+ (Capacitor)

الواجهة (`web/`) مغلّفة الآن داخل مشروع Android أصلي عبر **Capacitor 8**، فتُبنى كملف APK/AAB
قابل للتثبيت بدلاً من صفحة ويب فقط. نفس الكود ونفس الـ API يُستخدمان في الويب وفي التطبيق.

## ما هو معدّ في المستودع

| العنصر | القيمة / المسار |
| --- | --- |
| إعداد Capacitor | `web/capacitor.config.ts` — `appId = com.connectplus.app`، `appName = Connect+`، `webDir = dist` |
| مشروع Android (Gradle) | `web/android/` — Gradle 8.14.3، AGP 8.13، Java 21، `compileSdk/targetSdk 36`، `minSdk 24` |
| إضافات Capacitor | `@capacitor/app` (زر الرجوع)، `@capacitor/splash-screen`، `@capacitor/status-bar` |
| الأيقونة و Splash | أيقونة تكيفية (قلب + سماعة) وخلفية متدرجة بنفسوية + صور splash في `web/android/app/src/main/res/` |
| تهيئة الغلاف | `web/src/lib/native.ts` (شريط الحالة، Splash، زر الرجوع) — لا يعمل إلا داخل التطبيق |
| عنوان الـ API | `VITE_API_URL` في `web/src/lib/api.ts` + `assetUrl()` لروابط `/uploads` |

### الأذونات المعلنة (`AndroidManifest.xml`)

`INTERNET`, `ACCESS_NETWORK_STATE`, `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`,
`WAKE_LOCK`, `POST_NOTIFICATIONS` — الكاميرا والميكروفون مطلوبان لمكالمات WebRTC، ويُطلبان من
المستخدم عند أول مكالمة.

### الشبكة

- كل الاتصالات في نسخة الإصدار عبر **HTTPS/WSS** (`res/xml/network_security_config.xml` يمنع
  النص الصريح). الاستثناء الوحيد لعناوين التطوير المحلية `10.0.2.2` و`localhost` و`127.0.0.1`.
- لأن الـ WebView يُقدَّم من `https://localhost` فإن طلبات الـ API تصبح cross-origin، لذلك
  السيرفر يضيف ترويسات CORS لقائمة `CORS_ORIGINS` (افتراضياً: `https://localhost`,
  `capacitor://localhost`, `http://localhost`, `http://10.0.2.2`). الويب يبقى same-origin
  ولا يتأثر.

## متطلبات البناء

- Node.js 20+ (المشروع يستخدم 22)
- **JDK 21**
- Android Studio (Ladybug أو أحدث) أو Android SDK Platform 36 + Build-Tools
- جهاز/محاكي Android 7.0 (API 24) أو أحدث

> بيئة المعاينة لا تحتوي Android SDK، لذلك بناء APK يتم على جهازك أو في CI، وليس داخل المعاينة.

## خطوات البناء

```bash
cd web
npm ci

# 1) وجّه الواجهة إلى سيرفرك العام (HTTPS، بدون /api وبدون / في النهاية)
export VITE_API_URL="https://api.example.com"

# 2) ابنِ الواجهة وانسخها + الإضافات إلى مشروع أندرويد
npm run sync:android

# 3) افتح Android Studio وابنِ APK من: Build ▸ Build Bundle(s)/APK(s) ▸ Build APK(s)
npm run open:android
```

أو من سطر الأوامر بدون Android Studio:

```bash
cd web
npm run apk:debug
# الناتج: web/android/app/build/outputs/apk/debug/app-debug.apk

cd android && ./gradlew bundleRelease
# الناتج: web/android/app/build/outputs/bundle/release/app-release.aab  (لمتجر Play)
```

بعد كل تعديل على `web/` أعد تنفيذ `npm run sync:android` (أو `npx cap sync android`) قبل البناء.

### توقيع نسخة الإصدار

مشروع الإصدار يحتاج keystore خاص بك (غير مضمّن في المستودع):

```bash
keytool -genkey -v -keystore connectplus-release.jks -alias connectplus \
  -keyalg RSA -keysize 2048 -validity 10000
```

ثم أضف `web/android/key.properties` (خارج git) و`signingConfigs` في
`web/android/app/build.gradle` كما في توثيق Android الرسمي.

### توقيع حزمة AAB للنشر على Google Play

`./gradlew bundleRelease` في هذا المستودع ينتج `app-release.aab` **غير موقّعة** (لا يوجد `signingConfigs`
في `build.gradle`). وقّعها بمفتاحك قبل الرفع:

```bash
# مرة واحدة: إنشاء مفتاح الرفع (upload key) — احفظ كلمة السر، لا يمكن استعادتها
scripts/sign-aab.sh --create --keystore ~/keys/upload.jks --alias upload

# في كل إصدار
scripts/sign-aab.sh --keystore ~/keys/upload.jks --alias upload
# الناتج: web/android/app/build/outputs/bundle/release/app-release-signed.aab
```

- السكربت يطلب كلمة السر بلا ظهور على الشاشة (أو يقرأها من `KEYSTORE_PASSWORD` / `KEY_PASSWORD`)، يوقّع بـ
  `jarsigner` (SHA-256 + RSA) ثم يتحقق من التوقيع ويطبعه.
- **لا ترفع** ملف `.jks` ولا كلمة السر إلى git ولا ترسله لأي خدمة. فقدان مفتاح الرفع يعطّل تحديث التطبيق
  على Play (إلا إذا كان Play App Signing يحفظ مفتاح التوقيع النهائي).
- Play App Signing مفعّل افتراضيًا للتطبيقات الجديدة: ترفع AAB موقّعة بـ **upload key**، وGoogle تحتفظ
  بمفتاح التوقيع النهائي. لتطبيق قائم استخدم المفتاح نفسه الذي بنيت به النسخ السابقة، وإلا رُفض الرفع.
- تحقق قبل الرفع: `java -jar bundletool.jar validate --bundle=app-release-signed.aab`
  (bundletool من `github.com/google/bundletool/releases`).
- نسخة debug الموقّعة بمفتاح debug لا تُقبل على Play؛ هي للتثبيت المباشر على الأجهزة فقط.

## بناء APK داخل بيئة المعاينة (Docker)

بيئة المعاينة لا تحتوي JDK/Android SDK على المضيف، لذا يُبنى الـ APK داخل حاوية مؤقتة (SDK محفوظ في
volume حتى لا يُعاد تنزيله):

```bash
docker run -d --name apkbuild \
  -v "$BASE44_PROJECT_ROOT/web:/workspace/web" \
  -v app_web_node_modules:/workspace/web/node_modules \
  -v android-sdk:/opt/android-sdk -v gradle-cache:/root/.gradle \
  -v android-keystore:/root/.android \
  -w /workspace/web/android eclipse-temurin:21-jdk sleep infinity

docker exec apkbuild sh -c 'apt-get update -qq && apt-get install -y -qq unzip curl zip'

# مرة واحدة: أدوات SDK + المنصّة 36
docker exec apkbuild sh -c 'mkdir -p /opt/android-sdk/cmdline-tools &&
  curl -fsSL https://dl.google.com/android/repository/commandlinetools-linux-13114758_latest.zip -o /tmp/t.zip &&
  unzip -q /tmp/t.zip -d /opt/android-sdk/cmdline-tools &&
  mv /opt/android-sdk/cmdline-tools/cmdline-tools /opt/android-sdk/cmdline-tools/latest &&
  yes | /opt/android-sdk/cmdline-tools/latest/bin/sdkmanager --licenses &&
  /opt/android-sdk/cmdline-tools/latest/bin/sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0"'

# البناء
docker exec -e ANDROID_HOME=/opt/android-sdk -w /workspace/web/android apkbuild \
  sh ./gradlew --no-daemon assembleDebug
```

- ربط `app_web_node_modules` ضروري: Gradle يقرأ حزم Capacitor من `web/node_modules` (وهي volume في compose)،
  وبلا ربطها يفشل البناء بـ «No matching variant of project :capacitor-…». وإذا أُضيفت إضافة Capacitor جديدة
  شغّل `npm install` داخل حاوية `web` قبل البناء.
- `android-keystore` يحفظ مفتاح debug بين عمليات البناء، فتبقى التحديثات تُثبَّت فوق النسخة السابقة.
- لتوقيع نسخة release بالمفتاح نفسه: `assembleRelease` ثم
  `zipalign -p -f 4 app-release-unsigned.apk aligned.apk` و
  `apksigner sign --ks /root/.android/debug.keystore --ks-pass pass:android --ks-key-alias androiddebugkey aligned.apk`
  (النسخة الناتجة غير قابلة للتصحيح `debuggable=false` وتحمل نفس البصمة).
- الناتج: `web/android/app/build/outputs/apk/debug/app-debug.apk` (موقّع بمفتاح debug — قابل للتثبيت
  مباشرة على جهاز حقيقي بعد السماح بـ «تثبيت تطبيقات غير معروفة»).
- `assembleRelease` ينتج `app-release-unsigned.apk` يحتاج توقيعك قبل التثبيت أو النشر.
- **مهم**: `VITE_API_URL` يُدمج داخل الحزمة وقت البناء. نسخة الاختبار المبنية من بيئة المعاينة
  تستخدم أصل المعاينة (`https://3000-<BASE44_PUBLIC_HOST_SUFFIX>`)، وهو يتغيّر عند إعادة إنشاء
  البيئة — أعد `npm run sync:android` ثم البناء بعد أي تغيير، أو ابنِ على سيرفر منشور ثابت.

## الاختبار على محاكي مقابل سيرفر محلي

- المحاكي يصل إلى جهازك عبر `10.0.2.2`، لذا يمكن بناء نسخة تجريبية بـ
  `VITE_API_URL=http://10.0.2.2:8000` (منفذ الـ API المنشور) — مسموح بالنص الصريح لهذا العنوان فقط.
- للاختبار على جهاز حقيقي داخل نفس الشبكة استخدم HTTPS (مثلاً نفقًا مثل ngrok/cloudflared)
  لأن العنوان المحلي غير مسموح بالنص الصريح.

## ما يعمل داخل التطبيق

- تسجيل الدخول/التسجيل بالبريد أو الهاتف وOTP (الجلسة بـ Bearer token في تخزين WebView).
- الدردشة الفورية عبر WebSocket، ورفع الصور/الملفات من منتقي ملفات أندرويد.
- مكالمات صوتية/فيديو WebRTC بعد منح إذن الكاميرا والميكروفون.
- اللودو (ونردّه وقطعه وغرفه ومبارياته) لا يفتح متصفحًا ولا نافذة «فتح باستخدام»: زر
  «نسخ دعوة صديق» في الطاولة ينسخ الكود/الرابط داخل التطبيق (`web/src/lib/invite.ts`)،
  ولا يستدعي `navigator.share()` (أندرويد يحوّلها إلى نافذة المشاركة/الـ Intent مع Chrome وبقية التطبيقات).
- زر الرجوع في أندرويد يتنقل داخل التطبيق ويخرج فقط من الشاشة الرئيسية.
- شريط حالة داكن + Splash بهوية التطبيق.

## نافذة «فتح باستخدام» (browser chooser)

السبب الجذري ليس رابطًا في الواجهة، بل غلاف Capacitor: `BridgeWebViewClient` يحوّل **كل** انتقال للصفحة
إلى نطاق غير نطاق التطبيق (`https://localhost`) إلى `Intent.ACTION_VIEW`، فيعرض أندرويد نافذة
«فتح باستخدام» (Chrome والمتصفحات). والـ WebView لا يفتح نوافذ ثانية، لذلك `target="_blank"` و`window.open`
وأي redirect أو عنوان يعيد الـ WebView تحميله تصل كلها إلى هناك — حتى دون أن يضغط العضو رابطًا.

الإصلاح في `web/android/app/src/main/java/com/connectplus/app/MainActivity.java`
(`installNavigationGuard`): يُستبدل عميل الـ WebView بواحد يمرّر صفحات التطبيق كما هي، ويسقط أي تحميل
خارجي (http/https) لم يأتِ من لمسة مستخدم (`WebResourceRequest.hasGesture()`). النتيجة:

- التنقل داخل التطبيق، تسجيل الدخول، العودة من الخلفية، وإعادة التشغيل لا تفتح أي متصفح.
- الروابط الخارجية التي يضغطها العضو (رابط إعلان مثلًا) تُفتح كما هو مقصود، وبلمسة صريحة فقط.
- ملفات `/uploads` (المرفقات، إثباتات الدفع) تُفتح داخل التطبيق لأن نطاق الـ API مضاف إلى
  `server.allowNavigation` في `web/capacitor.config.ts` (يُشتق من `VITE_API_URL` وقت `cap sync`).

**مهم**: هذا كود أصلي، فلا يصل إلى الجهاز إلا بعد `npm run sync:android` وبناء Gradle جديد — تحديث حزمة
`dist` وحدها لا يكفي. إن ظهرت النافذة بعد التحديث فتأكد أن الـ APK أُعيد بناؤه بعد `cap sync`.

ملاحظة: نافذة **المشاركة** («مشاركة باستخدام») شيء آخر تفتحه `navigator.share()` عند ضغط زر مشاركة صريح،
وليس المتصفح.

## تسجيل الدخول بـ Google (أصلي)

Google يمنع نافذة OAuth داخل الـ WebView، لذلك التطبيق لا يستخدم Google Identity Services
في النسخة الأصلية. بدلًا من ذلك:

1. `GoogleSignInPlugin.java` (Capacitor plugin باسم `GoogleSignIn`) يطلب من
   **Credential Manager** عبر Google Play Services رمز ID token.
2. `web/src/lib/google.ts` يكتشف `Capacitor.isNativePlatform()` ويستعمل هذا الـ plugin،
   ثم يرسل `{ idToken }` إلى نفس المسار `POST /api/auth/google` الذي يستعمله الويب —
   فالحساب والجلسة والربط بـ UID واحد لا يتغيّر شيء فيها.

### ما يجب ضبطه في Google Cloud Console

| العنصر | القيمة |
| --- | --- |
| OAuth client — **Web application** | الـ Client ID يُخزَّن في سرّ السيرفر `GOOGLE_CLIENT_ID`. هو نفسه الذي يُمرَّر كـ `serverClientId`، فيصبح `aud` في التوكن مطابقًا لما يتحقق منه السيرفر. |
| OAuth client — **Android** | Package name = `com.connectplus.app` + بصمة **SHA-1** لمفتاح التوقيع. بدونه يفشل الدخول (`DEVELOPER_ERROR` / `sign_in_failed`). |

- بصمة SHA-1 لمفتاح الـ debug:
  ```bash
  keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey \
    -storepass android -keypass android | grep SHA1
  ```
- لنسخة الإصدار أضف SHA-1 الخاص بـ keystore الإصدار (يمكن إضافة أكثر من بصمة لنفس الـ Android client).
- **لا حاجة** إلى `google-services.json` (هذا الملف مطلوب فقط لـ FCM).
- زر Google يظهر في التطبيق فقط عندما يعيد `GET /api/auth/providers` قيمة `googleClientId`
  صالحة (تنتهي بـ `.apps.googleusercontent.com`).

## غير مضمّن بعد

- **Push عند إغلاق التطبيق (FCM)**: يحتاج مشروع Firebase، وضع `google-services.json` في
  `web/android/app/`، وإضافة `@capacitor/push-notifications` + تسجيل التوكن على السيرفر.
- (تم) تسجيل الدخول بـ Google — صار أصليًا، انظر «تسجيل الدخول بـ Google (أصلي)» أعلاه.
- **OTP برسالة حقيقية**: يحتاج مزوّد SMS (`SMS_PROVIDER_URL`/`SMS_PROVIDER_KEY`).
- **نشر على Google Play**: يتطلب حساب مطوّر + توقيع release + سياسة خصوصية.
