#!/bin/sh
# استيراد آمن لنسخة قاعدة بيانات قديمة إلى قاعدة Yalla Phone الحالية.
# الخطوات: نسخة احتياطية كاملة ← قاعدة مؤقتة ← تقرير مقارنة ← دمج بلا حذف أو استبدال.
#
#   ./scripts/restore-db.sh --file /path/old.sql              # معاينة فقط (لا كتابة)
#   ./scripts/restore-db.sh --file /path/old.dump --apply     # تطبيق فعلي
#   ./scripts/restore-db.sh --from "postgres://ro@old/db"     # سحب من الخادم القديم مباشرة
#
# الخيارات: --file <مسار أو رابط تحميل> | --from <رابط قراءة لقاعدة قديمة> | --apply
set -eu

TS=$(date -u +%Y%m%d-%H%M%S)
BACKUP_DIR=${BACKUP_DIR:-/tmp/yalla-backups}
SCRATCH_DB=${SCRATCH_DB:-app_restore}
FILE=""
FROM=""
APPLY=0

while [ $# -gt 0 ]; do
  case "$1" in
    --file) FILE=$2; shift 2 ;;
    --from) FROM=$2; shift 2 ;;
    --apply) APPLY=1; shift ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) echo "خيار غير معروف: $1"; exit 1 ;;
  esac
done

[ -n "$FILE" ] || [ -n "$FROM" ] || { echo "✖ حدد --file أو --from"; exit 1; }

DB_CONTAINER=${DB_CONTAINER:-$(docker ps --format '{{.Names}}' | grep -E '(^|-)db-1$' | head -n1 || true)}
API_CONTAINER=${API_CONTAINER:-$(docker ps --format '{{.Names}}' | grep -E '(^|-)api-1$' | head -n1 || true)}
[ -n "$DB_CONTAINER" ] || { echo "✖ لم أجد حاوية قاعدة البيانات (db-1)"; exit 1; }
[ -n "$API_CONTAINER" ] || { echo "✖ لم أجد حاوية الـ api (api-1)"; exit 1; }

PGUSER=$(docker exec "$DB_CONTAINER" printenv POSTGRES_USER)
PGDATABASE=$(docker exec "$DB_CONTAINER" printenv POSTGRES_DB)
[ "$SCRATCH_DB" != "$PGDATABASE" ] || { echo "✖ القاعدة المؤقتة لا يمكن أن تكون نفس القاعدة الحالية"; exit 1; }
echo "قاعدة البيانات الحالية: $PGDATABASE (الحاوية $DB_CONTAINER)"

# ① نسخة احتياطية كاملة قبل أي كتابة
mkdir -p "$BACKUP_DIR"
BACKUP="$BACKUP_DIR/pre-restore-$TS.sql.gz"
echo "① نسخة احتياطية كاملة ← $BACKUP"
docker exec "$DB_CONTAINER" pg_dump -U "$PGUSER" -d "$PGDATABASE" --no-owner --no-privileges | gzip > "$BACKUP"
SIZE=$(wc -c < "$BACKUP")
TABLES=$(zcat "$BACKUP" | grep -c '^COPY ' || true)
if [ "$SIZE" -lt 1000 ] || [ "$TABLES" -lt 1 ]; then
  echo "✖ فشلت النسخة الاحتياطية — تم الإيقاف دون أي تعديل"
  exit 1
fi
echo "   الحجم: $SIZE بايت | الجداول: $TABLES"

# ② ملف النسخة القديمة
DUMP="$BACKUP_DIR/old-dump-$TS"
if [ -n "$FROM" ]; then
  echo "② سحب النسخة القديمة من الخادم القديم"
  docker exec "$DB_CONTAINER" pg_dump "$FROM" --no-owner --no-privileges > "$DUMP"
else
  case "$FILE" in
    http://*|https://*)
      echo "② تنزيل النسخة القديمة"
      curl -fsSL "$FILE" -o "$DUMP" || { echo "✖ فشل التنزيل"; exit 1; }
      ;;
    *) DUMP=$FILE ;;
  esac
fi
[ -s "$DUMP" ] || { echo "✖ ملف النسخة القديمة فارغ أو غير موجود"; exit 1; }
echo "   $DUMP ($(wc -c < "$DUMP") بايت)"

# ③ قاعدة مؤقتة منفصلة — لا يُلمس شيء في القاعدة الحالية قبل التقرير
echo "③ قاعدة مؤقتة: $SCRATCH_DB"
docker exec "$DB_CONTAINER" psql -U "$PGUSER" -d postgres -v ON_ERROR_STOP=1 -q \
  -c "drop database if exists \"$SCRATCH_DB\"" \
  -c "create database \"$SCRATCH_DB\""

# ④ تحميل النسخة القديمة داخل القاعدة المؤقتة فقط
ERR="$BACKUP_DIR/load-$TS.log"
if [ "$(head -c 5 "$DUMP")" = "PGDMP" ]; then
  echo "④ تحميل نسخة pg_dump (custom)"
  docker exec -i "$DB_CONTAINER" pg_restore -U "$PGUSER" -d "$SCRATCH_DB" \
    --no-owner --no-privileges --no-comments < "$DUMP" 2> "$ERR" || true
else
  echo "④ تحميل نسخة SQL نصية"
  grep -v -E '^(CREATE DATABASE|ALTER DATABASE .* OWNER|CREATE SCHEMA public;|\\connect)' "$DUMP" \
    | docker exec -i "$DB_CONTAINER" psql -U "$PGUSER" -d "$SCRATCH_DB" -v ON_ERROR_STOP=1 -q -o /dev/null 2> "$ERR" \
    || { echo "✖ فشل تحميل النسخة القديمة:"; head -n 10 "$ERR"; exit 1; }
fi
ERRORS=$(grep -c '^ERROR' "$ERR" || true)
if [ "$ERRORS" -gt 0 ]; then
  echo "✖ ظهرت $ERRORS أخطاء أثناء التحميل — تم الإيقاف دون أي تعديل:"
  head -n 10 "$ERR"
  echo "   الحل: أعد توليد النسخة بـ pg_dump --no-owner --no-privileges"
  exit 1
fi

# ⑤ المقارنة والدمج (معاملة واحدة، بلا حذف أو استبدال)
echo "⑤ مقارنة ودمج"
set +e
if [ "$APPLY" -eq 1 ]; then
  docker exec "$API_CONTAINER" npx tsx scripts/restoreMerge.ts --source-db "$SCRATCH_DB" --report "/tmp/restore-report-$TS.json" --apply
else
  docker exec "$API_CONTAINER" npx tsx scripts/restoreMerge.ts --source-db "$SCRATCH_DB" --report "/tmp/restore-report-$TS.json"
fi
RC=$?
set -e
docker cp "$API_CONTAINER:/tmp/restore-report-$TS.json" "$BACKUP_DIR/restore-report-$TS.json" >/dev/null 2>&1 || true

if [ "$APPLY" -eq 1 ]; then
  echo ""
  echo "↩ للتراجع الكامل (يعيد القاعدة كما كانت قبل الاستيراد):"
  echo "   zcat $BACKUP | docker exec -i $DB_CONTAINER psql -U $PGUSER -d $PGDATABASE"
else
  echo ""
  echo "ℹ لم يُكتب شيء. للتطبيق الفعلي أعد الأمر مع --apply"
fi
echo "⑤ القاعدة المؤقتة $SCRATCH_DB باقية للمراجعة — لحذفها:"
echo "   docker exec $DB_CONTAINER psql -U $PGUSER -d postgres -c 'drop database $SCRATCH_DB'"

exit $RC
