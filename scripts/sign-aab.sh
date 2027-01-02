#!/usr/bin/env bash
# توقيع حزمة AAB بمفتاحك الخاص (upload key) قبل رفعها إلى Google Play.
#
#   scripts/sign-aab.sh --create --keystore ~/keys/upload.jks --alias upload
#   scripts/sign-aab.sh --keystore ~/keys/upload.jks --alias upload
#   scripts/sign-aab.sh --keystore ~/keys/upload.jks --alias upload --aab path/app-release.aab --out signed.aab
#
# كلمة السر تُطلب تفاعليًا (بلا ظهور على الشاشة) أو تُقرأ من KEYSTORE_PASSWORD / KEY_PASSWORD.
# المفتاح يبقى على جهازك: لا يُرفع إلى git ولا يُرسل لأي خدمة.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
AAB="$ROOT/web/android/app/build/outputs/bundle/release/app-release.aab"
OUT=""
KS=""
ALIAS="upload"
CREATE=0

usage() {
  cat <<'TXT'
الاستخدام:
  scripts/sign-aab.sh --keystore <file.jks> [--alias upload] [--aab <in.aab>] [--out <out.aab>]
  scripts/sign-aab.sh --create --keystore <file.jks> [--alias upload]

  --create    إنشاء مفتاح توقيع جديد (keytool) ثم الخروج
  --aab       الحزمة غير الموقّعة (افتراضي: web/android/app/build/outputs/bundle/release/app-release.aab)
  --out       اسم الحزمة الموقّعة (افتراضي: <in>-signed.aab)
  --alias     اسم المفتاح داخل الملف (افتراضي: upload)
TXT
}

while [ $# -gt 0 ]; do
  case "$1" in
    --aab) AAB="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --keystore) KS="$2"; shift 2 ;;
    --alias) ALIAS="$2"; shift 2 ;;
    --create) CREATE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "خيار غير معروف: $1" >&2; usage; exit 1 ;;
  esac
done

[ -n "$KS" ] || { echo "خطأ: --keystore مطلوب" >&2; exit 1; }
command -v jarsigner >/dev/null || { echo "خطأ: jarsigner غير موجود (ثبّت JDK 21)" >&2; exit 1; }

if [ "$CREATE" = 1 ]; then
  command -v keytool >/dev/null || { echo "خطأ: keytool غير موجود (ثبّت JDK 21)" >&2; exit 1; }
  [ -f "$KS" ] && { echo "خطأ: الملف موجود مسبقًا: $KS" >&2; exit 1; }
  mkdir -p "$(dirname "$KS")"
  echo "أنشئ مفتاح التوقيع واحفظ كلمة السر في مكان آمن — لا يمكن استعادتها." >&2
  keytool -genkeypair -v -keystore "$KS" -alias "$ALIAS" -keyalg RSA -keysize 2048 -validity 10000
  echo "تم إنشاء المفتاح: $KS" >&2
  exit 0
fi

[ -f "$KS" ] || { echo "خطأ: ملف المفتاح غير موجود: $KS" >&2; exit 1; }
[ -f "$AAB" ] || { echo "خطأ: حزمة AAB غير موجودة: $AAB" >&2; exit 1; }
[ -n "$OUT" ] || OUT="${AAB%.aab}-signed.aab"

if [ -n "${KEYSTORE_PASSWORD:-}" ]; then
  STORE_PASS="$KEYSTORE_PASSWORD"
else
  read -rsp 'كلمة سر المفتاح (keystore password): ' STORE_PASS >&2
  echo >&2
fi
if [ -n "${KEY_PASSWORD:-}" ]; then
  KEY_PASS="$KEY_PASSWORD"
else
  read -rsp 'كلمة سر المفتاح الفرعي (Enter = نفسها): ' KEY_PASS >&2
  echo >&2
fi
[ -n "$KEY_PASS" ] || KEY_PASS="$STORE_PASS"

cp -f "$AAB" "$OUT"
KEYSTORE_PASSWORD="$STORE_PASS" KEY_PASSWORD="$KEY_PASS" jarsigner \
  -keystore "$KS" -storepass:env KEYSTORE_PASSWORD -keypass:env KEY_PASSWORD \
  -sigalg SHA256withRSA -digestalg SHA-256 \
  "$OUT" "$ALIAS"
unset STORE_PASS KEY_PASS

echo "--- التحقق ---"
jarsigner -verify "$OUT" | grep -E 'jar verified|jar is unsigned' || true
echo "الحزمة الموقّعة: $OUT"
echo "ارفعها في Play Console ▸ Production ▸ Create new release (Play App Signing مفعّل)."
