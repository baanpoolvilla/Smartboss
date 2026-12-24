#!/usr/bin/env bash
# สำรองฐานข้อมูล — ตั้งให้รันทุกคืนด้วย cron (ดู docs/deploy.md หัวข้อ 9)
#
#   sudo bash deploy/backup.sh
#
# เก็บ 14 วันล่าสุดไว้บนเครื่อง และถ้าตั้ง BACKUP_BUCKET ไว้จะส่งสำเนาเข้ารหัสขึ้นที่เก็บแบบ S3 ด้วย
#
# ⚠ backup ที่อยู่บนเครื่องเดียวกับฐานข้อมูล ไม่ใช่ backup — VM หายไปก็หายด้วยกัน
#   ตั้ง BACKUP_BUCKET เสมอ หรืออย่างน้อยเปิด Backups/Snapshots ของผู้ให้บริการเครื่อง
set -euo pipefail

ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}
OUT_DIR=${OUT_DIR:-/var/backups/smartboss}
KEEP_DAYS=${KEEP_DAYS:-14}
umask 077

set -a; . "$ENV_FILE"; set +a
: "${DATABASE_URL:?ไม่มี DATABASE_URL}"

COMPOSE=${COMPOSE_FILE_PATH:-/opt/smartboss/deploy/docker-compose.yml}
pg() { docker compose -f "$COMPOSE" exec -T postgres "$@"; }

mkdir -p "$OUT_DIR"
STAMP=$(date +%Y%m%d-%H%M%S)
FILE="$OUT_DIR/smartboss-$STAMP.dump"
ROLES="$OUT_DIR/smartboss-$STAMP.roles.sql"
# เขียนชื่อชั่วคราวก่อน ผ่านการตรวจแล้วจึงเปลี่ยนชื่อ — pg_dump ล้มกลางทางจะไม่เหลือไฟล์เสียที่ restore-drill หยิบไปใช้
PART="$OUT_DIR/.partial-$STAMP"
trap 'rm -f "$PART"' EXIT

# -Fc = custom format บีบอัดในตัว และ pg_restore เลือกกู้ทีละตารางได้
# รันผ่านคอนเทนเนอร์เพื่อให้เวอร์ชัน pg_dump ตรงกับเซิร์ฟเวอร์เสมอ
pg pg_dump -Fc -d "$DATABASE_URL" > "$PART"

# ไฟล์เปล่า/ครึ่ง ๆ ถือว่าล้มเหลว — ดีกว่าเก็บไฟล์เสียไว้แล้วนึกว่ามี backup
SIZE=$(stat -c%s "$PART")
if [ "$SIZE" -lt 10000 ]; then
  echo "backup ขนาดผิดปกติ ($SIZE ไบต์) — ถือว่าล้มเหลว" >&2
  exit 1
fi
[ "$(head -c 5 "$PART")" = PGDMP ] || { echo "ไฟล์ที่ได้ไม่ใช่ dump ของ Postgres — ถือว่าล้มเหลว" >&2; exit 1; }

chmod 600 "$PART"
mv "$PART" "$FILE"
echo "เขียนแล้ว: $FILE ($((SIZE / 1024 / 1024)) MB)"

# ส่งสำเนาออกนอกเครื่อง (ตั้ง BACKUP_* แล้วเท่านั้น) — ส่งไม่สำเร็จก็ยังล้างของเก่าในเครื่องต่อ แล้วจบด้วยรหัสผิดพลาด
FAILED=0

# pg_dump ไม่เก็บ role (workforce_app, workforce_lookup) — กู้ลงเครื่องใหม่โดยไม่มีไฟล์นี้ สิทธิ์และกฎแยกบริษัทจะหาย
if ! pg pg_dumpall --globals-only --no-role-passwords -d "$DATABASE_URL" > "$ROLES"; then
  rm -f "$ROLES"; FAILED=1; echo "⚠ เก็บรายชื่อ role ไม่สำเร็จ" >&2
fi

if [ -n "${BACKUP_BUCKET:-}" ]; then
  (
    set -e
    . "$(dirname "$0")/offsite-lib.sh"
    offsite_check
    TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
    offsite_encrypt "$FILE" "$TMP/$(basename "$FILE").enc"
    [ ! -f "$ROLES" ] || offsite_encrypt "$ROLES" "$TMP/$(basename "$ROLES").enc"
    rc "$TMP" copy /src "off:$BACKUP_BUCKET/db"
    echo "ส่งขึ้น $BACKUP_BUCKET/db/ แล้ว (เข้ารหัส)"
  ) &
  wait $! || { FAILED=1; echo "⚠ ส่งสำเนาออกนอกเครื่องไม่สำเร็จ" >&2; }
fi

# ล้างของเก่าหลังจากตัวใหม่สำเร็จแล้วเท่านั้น
find "$OUT_DIR" -maxdepth 1 \( -name 'smartboss-*.dump' -o -name 'smartboss-*.roles.sql' \) -mtime "+$KEEP_DAYS" -delete
echo "เหลือไฟล์ในเครื่อง: $(find "$OUT_DIR" -maxdepth 1 -name 'smartboss-*.dump' | wc -l) ไฟล์"
exit $FAILED
