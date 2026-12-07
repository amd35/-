#!/bin/sh
# استيراد ملف نسخة احتياطية جاهز (yalla.dump) إلى قاعدة Yalla Phone الحالية.
# يعتمد على scripts/restore-db.sh: نسخة احتياطية أولاً ← قاعدة مؤقتة ← تقرير ← دمج بلا حذف.
#
#   ./scripts/import-yalla-dump.sh                          # معاينة /tmp/yalla.dump (لا كتابة)
#   ./scripts/import-yalla-dump.sh /path/yalla.dump --apply  # تطبيق فعلي
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
FILE=""
APPLY=0

for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    -h|--help) sed -n '2,6p' "$0"; exit 0 ;;
    -*) echo "خيار غير معروف: $arg"; exit 1 ;;
    *) FILE=$arg ;;
  esac
done
FILE=${FILE:-/tmp/yalla.dump}

[ -f "$FILE" ] || {
  echo "✖ لم أجد الملف: $FILE"
  echo "  ضع النسخة في /tmp/yalla.dump أو مرّر مسارها: ./scripts/import-yalla-dump.sh /path/yalla.dump"
  exit 1
}
[ -s "$FILE" ] || { echo "✖ الملف فارغ: $FILE"; exit 1; }

# pg_dump المخصص يبدأ بـ PGDMP، والنصي يبدأ بتعليق PostgreSQL database dump
if [ "$(head -c 5 "$FILE")" = "PGDMP" ]; then
  FMT="pg_dump custom"
elif head -n 5 "$FILE" | grep -qiE 'PostgreSQL database dump|CREATE TABLE|SET statement_timeout'; then
  FMT="SQL نصي"
else
  echo "✖ الملف لا يبدو نسخة pg_dump صالحة: $FILE"
  exit 1
fi

echo "الملف: $FILE ($(wc -c < "$FILE") بايت) — الصيغة: $FMT"

if [ "$APPLY" -eq 1 ]; then
  echo "الوضع: تطبيق فعلي — دمج آمن (بلا حذف، بلا تصفير أرصدة)"
  exec "$SCRIPT_DIR/restore-db.sh" --file "$FILE" --apply
fi

echo "الوضع: معاينة فقط — لن يُكتب شيء. للتطبيق الفعلي أضف --apply"
exec "$SCRIPT_DIR/restore-db.sh" --file "$FILE"
