#!/usr/bin/env bash
# ลบบริษัททดสอบ (ชื่อขึ้นต้น ZZ-TEST) — ลบแล้วกู้คืนไม่ได้นอกจาก restore ฐานข้อมูลทั้งก้อน
#
#   sudo bash deploy/delete-test-company.sh SM0009            ดูก่อนว่าจะลบอะไรบ้าง (ไม่ลบจริง)
#   sudo bash deploy/backup.sh                                สำรองก่อนลบจริง
#   sudo bash deploy/delete-test-company.sh SM0009 SM0009     ลบจริง (พิมพ์รหัสบริษัทซ้ำเพื่อยืนยัน)
set -euo pipefail

CODE=${1:-}
CONFIRM=${2:-}
[[ $CODE =~ ^[A-Za-z0-9_-]+$ ]] || { echo "ใช้: delete-test-company.sh <รหัสบริษัท> [รหัสบริษัทซ้ำเพื่อลบจริง]" >&2; exit 2; }
if [ -n "$CONFIRM" ] && [ "$CONFIRM" != "$CODE" ]; then
  echo "รหัสยืนยันไม่ตรงกับรหัสบริษัท — ไม่ทำอะไร" >&2
  exit 2
fi

ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}
set -a; . "$ENV_FILE"; set +a
: "${DATABASE_URL:?ไม่มี DATABASE_URL}"
URL=${DATABASE_URL_UNPOOLED:-$DATABASE_URL}
URL=${URL%%\?*}

HERE=$(cd "$(dirname "$0")" && pwd)
END=ROLLBACK
[ "$CONFIRM" = "$CODE" ] && END=COMMIT

{
  echo "BEGIN;"
  echo "SELECT set_config('sbdel.code', '$CODE', true) \\g /dev/null"
  cat "$HERE/delete-test-company.sql"
  echo "$END;"
} | psql "$URL" -q -P pager=off -v ON_ERROR_STOP=1

if [ "$END" = COMMIT ]; then
  echo "✔ ลบบริษัท $CODE แล้ว"
else
  echo "— นี่คือการดูเฉย ๆ ยังไม่ได้ลบอะไร (ลบจริง: ใส่รหัสบริษัทซ้ำอีกครั้งท้ายคำสั่ง)"
fi
