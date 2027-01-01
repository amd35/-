# نشر YALLA PHONE على سيرفر خاص بـDocker

هذا الدليل ينشر التطبيق على سيرفرك أنت (VPS أو سيرفر داخلي) باستخدام Docker Compose.
ملفات النشر كلها في مجلد `deploy/`:

| الملف | الوظيفة |
| --- | --- |
| `docker-compose.prod.yml` | الحزمة كاملة: قاعدة بيانات + API + الواجهة |
| `Dockerfile.api` | صورة الخادم (Express + WebSocket) مبنية من `server/` |
| `Dockerfile.web` | بناء الواجهة بـVite وتقديمها بـnginx |
| `nginx.conf` | تقديم الواجهة + تمرير `/api` و`/uploads` و`/ws` إلى الـAPI |
| `.env.example` | كل متغيرات البيئة المطلوبة، مشروحة |

> ملاحظة: هذا النشر خاص بالسيرفر الإنتاجي. تشغيل المعاينة داخل Base44 يبقى على ملف
> Compose الذي تملكه بيئة Base44، ولا علاقة له بهذه الملفات.

## 1. المتطلبات

- سيرفر Linux (Ubuntu 22.04 أو أحدث) بـ2 معالج و4 غيغا ذاكرة كحد أدنى.
- Docker Engine 24+ مع إضافة Compose: `docker --version && docker compose version`.
- نطاق (Domain) يشير بسجل `A` إلى عنوان السيرفر.
- المنفذان 80 و443 مفتوحان في جدار الحماية.

## 2. جلب المشروع

```bash
git clone <repo-url> yalla-phone
cd yalla-phone
```

## 3. إعداد المتغيرات

```bash
cp deploy/.env.example deploy/.env
```

ثم عدّل `deploy/.env` وغيّر على الأقل:

```bash
openssl rand -hex 32   # ضعه في SECRET_KEY
```

- `POSTGRES_PASSWORD` — كلمة مرور قوية (حروف وأرقام فقط).
- `ADMIN_PASSWORD` + `ADMIN_EMAIL` — دخول لوحة `/admin`.
- `APP_PUBLIC_URL` — نطاقك الكامل مثل `https://yalla.example.com`.
- `SEED_MEMBERS=off` و`SEED_ACTIVITY=off` — على الإنتاج، وإلا أُنشئت 10,000 حساب
  تجريبي وتفاعلت رسائلها ومكالماتها تلقائياً.

ملف `deploy/.env` لا يُرفع إلى Git (مذكور في `.gitignore`)، فلا تشاركه.

## 4. الإقلاع

```bash
docker compose -f deploy/docker-compose.prod.yml up -d --build
```

البناء الأول يستغرق عدة دقائق (تنزيل الحزم وبناء الواجهة). عند الإقلاع:

- تُنشأ قاعدة البيانات الفارغة تلقائياً.
- يطبّق الـAPI المخطط كاملاً من `server/src/schema.sql` (كل الأوامر idempotent، فلا
  حاجة لأي أمر هجرة يدوي).
- يُنشأ حساب الإدارة `admin` بكلمة `ADMIN_PASSWORD`، وحساب صاحب التطبيق إن وضعت
  `OWNER_EMAIL`/`OWNER_PASSWORD`.

## 5. التحقق

```bash
docker compose -f deploy/docker-compose.prod.yml ps
docker compose -f deploy/docker-compose.prod.yml logs -f api   # حتى تظهر: [api] listening on 0.0.0.0:4000
curl -fsS http://localhost:${WEB_PORT:-80}/api/health
```

ثم افتح النطاق في المتصفح: تظهر شاشة الدخول، ولوحة الإدارة على `/admin`.
الخدمتان `db` و`api` و`web` يجب أن تكون `healthy` في `ps`.

## 6. HTTPS (ضروري للمكالمات والإشعارات)

المتصفح يمنع المايك والكاميرا والإشعارات على HTTP، لذلك ضع طبقة TLS أمام الحزمة.
أسهل طريقة هي Caddy (شهادة تلقائية):

```bash
# اجعل الواجهة على منفذ داخلي: WEB_PORT=8080 في deploy/.env ثم أعد التشغيل
docker compose -f deploy/docker-compose.prod.yml up -d
```

`/etc/caddy/Caddyfile`:

```
yalla.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

```bash
sudo systemctl reload caddy
```

بديل: `certbot` مع nginx أمام الحاوية. في الحالتين حدّث `APP_PUBLIC_URL` إلى
`https://…` وأعد تشغيل `api`.

## 7. النسخ الاحتياطي

```bash
# قاعدة البيانات
docker compose -f deploy/docker-compose.prod.yml exec -T db \
  pg_dump -U yalla -d yalla -Fc > backup-$(date +%F).dump

# الصور والموسيقى والمقاطع (حجم uploads)
docker run --rm -v yalla-phone_uploads:/data -v "$PWD":/backup alpine \
  tar czf /backup/uploads-$(date +%F).tar.gz -C /data .
```

الاستعادة: `pg_restore -U yalla -d yalla --clean --if-exists < backup.dump`.

## 8. التحديث

```bash
git pull
docker compose -f deploy/docker-compose.prod.yml up -d --build
```

المخطط يُطبّق من جديد تلقائياً عند إقلاع الـAPI. لا تحذف الحجمين `db-data` و
`uploads` وإلا فقدت الحسابات والصور.

## 9. السجلات والمشاكل الشائعة

```bash
docker compose -f deploy/docker-compose.prod.yml logs -f api web db
```

- **الـAPI يعيد الإقلاع**: تحقق من `DATABASE_URL` وكلمة مرور Postgres (حروف وأرقام فقط).
- **502 من nginx**: الـAPI لم يجهز بعد؛ انتظر دقيقة وراجع `logs api`.
- **الدخول لا يعمل بعد تغيير `SECRET_KEY`**: كل الجلسات القديمة تُلغى — هذا سلوك مقصود.
- **رفع الملفات مرفوض**: الحد 30 ميغابايت في `nginx.conf` و25 في الـAPI.

## 10. تطبيق أندرويد

تطبيق Capacitor يحتاج عنوان API عاماً: `VITE_API_URL=https://yalla.example.com`
(بلا `/api` وبلا شرطة أخيرة) عند `npm run sync:android`، والخطوات الكاملة في
`docs/ANDROID.md`. نفس النطاق يجب أن يكون مضافاً في `CORS_ORIGINS` إن اختلف أصل التطبيق.
