#!/usr/bin/env bash
# สำรองรายชั่วโมงออกนอกเครื่อง — TOR แถว 139 (สูญข้อมูลไม่เกิน 1 ชม.) และ 141 (เก็บ ≥ 30 วัน คนละ Region)
#
#   sudo bash deploy/backup-offsite.sh            # ฐานข้อมูล + ไฟล์แนบ + ไฟล์ค่าตั้ง
#
# ต้องตั้ง BACKUP_* ใน /etc/smartboss/smartboss.env (รายชื่อและคำอธิบายอยู่ที่ deploy/offsite-lib.sh)
# ตรวจว่าปลายทางใช้ได้ก่อน: sudo bash deploy/setup-backup-bucket.sh
#
# TOR แถว 139: incremental backup · แนะนำ: pg_dump เต็มทุกชั่วโมง เพราะฐานยังเล็ก กู้ได้ในคำสั่งเดียว ไม่ต้องเรียง WAL
# และไม่ต้องรีสตาร์ต Postgres · เมื่อ dump หนึ่งรอบใช้เวลาเกิน ~10 นาที ค่อยเปลี่ยนเป็น WAL archiving
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}
set -a; . "$ENV_FILE"; set +a
: "${DATABASE_URL:?ไม่มี DATABASE_URL}"
. "$HERE/offsite-lib.sh"
offsite_check

COMPOSE=${COMPOSE_FILE_PATH:-/opt/smartboss/deploy/docker-compose.yml}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
umask 077
STAMP=$(date +%Y%m%d-%H%M%S)
mkdir "$TMP/db" "$TMP/env"

# 1) ฐานข้อมูล
DUMP="$TMP/smartboss-$STAMP.dump"
pg() { docker compose -f "$COMPOSE" exec -T postgres "$@"; }
pg pg_dump -Fc -d "$DATABASE_URL" > "$DUMP"
[ "$(stat -c%s "$DUMP")" -ge 10000 ] || { echo "dump ขนาดผิดปกติ — ถือว่าล้มเหลว" >&2; exit 1; }
offsite_encrypt "$DUMP" "$TMP/db/smartboss-$STAMP.dump.enc"
# role ไม่ได้อยู่ใน dump — ต้องใช้ตอนกู้ลงเครื่องใหม่ (วิธีกู้อยู่หัวไฟล์ restore-drill.sh)
pg pg_dumpall --globals-only --no-role-passwords -d "$DATABASE_URL" > "$TMP/roles.sql"
offsite_encrypt "$TMP/roles.sql" "$TMP/db/smartboss-$STAMP.roles.sql.enc"
rc "$TMP/db" copy /src "off:$BACKUP_BUCKET/db"

# 2) ไฟล์ค่าตั้ง (มี FIELD_ENCRYPTION_KEY — หายแล้วเลขบัญชี/รหัส 2 ชั้นอ่านไม่ได้)
offsite_encrypt "$ENV_FILE" "$TMP/env/env-$(date +%Y%m%d).enc"
# deploy/.env (รหัส Postgres/MinIO และชื่อโดเมน) — ตั้งเครื่องใหม่ไม่ได้ถ้าไม่มี (restore-new-machine.sh)
COMPOSE_ENV=${COMPOSE_ENV:-$(dirname "$COMPOSE")/.env}
if [ -r "$COMPOSE_ENV" ]; then offsite_encrypt "$COMPOSE_ENV" "$TMP/env/compose-env-$(date +%Y%m%d).enc"; else echo "⚠ อ่าน $COMPOSE_ENV ไม่ได้ — ชุดสำรองนี้ไม่มี deploy/.env" >&2; fi
rc "$TMP/env" copy /src "off:$BACKUP_BUCKET/env"

# 3) ไฟล์แนบ — ดึงผ่าน MinIO ได้เป็นไฟล์จริง · ส่งเฉพาะที่เปลี่ยน ไม่ลบปลายทางตามต้นทาง
#    ของที่ถูกเขียนทับย้ายไปเก็บใน files-old/<เวลา>
export RCLONE_CONFIG_SRC_TYPE=s3 RCLONE_CONFIG_SRC_PROVIDER=Minio RCLONE_CONFIG_SRC_FORCE_PATH_STYLE=true
export RCLONE_CONFIG_SRC_ENDPOINT="${STORAGE_ENDPOINT:-${S3_ENDPOINT:?ไม่มี STORAGE_ENDPOINT/S3_ENDPOINT}}"
export RCLONE_CONFIG_SRC_ACCESS_KEY_ID="${STORAGE_ACCESS_KEY_ID:-${S3_ACCESS_KEY_ID:-}}"
export RCLONE_CONFIG_SRC_SECRET_ACCESS_KEY="${STORAGE_SECRET_ACCESS_KEY:-${S3_SECRET_ACCESS_KEY:-}}"
for B in $(printf '%s\n' "${STORAGE_BUCKET:-}" "${S3_BUCKET:-}" | sed '/^$/d' | sort -u); do
  rc - copy "src:$B" "off:$BACKUP_BUCKET/files/$B" --backup-dir "off:$BACKUP_BUCKET/files-old/$STAMP/$B"
done

# 4) ลบของหมดอายุ (เก็บ 35 วัน เกินเกณฑ์ 30) — ทำหลังส่งของใหม่สำเร็จแล้วเท่านั้น
KEEP=${BACKUP_KEEP_DAYS:-35}
rc - delete "off:$BACKUP_BUCKET/db" --min-age "${KEEP}d"
rc - delete "off:$BACKUP_BUCKET/env" --min-age "${KEEP}d"
# files-old ดูอายุจากชื่อโฟลเดอร์ (วันที่ถูกเขียนทับ) ไม่ใช่วันที่ของไฟล์ ซึ่งอาจเก่ามาแต่เดิม
CUTOFF=$(date -d "$KEEP days ago" +%Y%m%d)
OLD=$(rc - lsf --dirs-only "off:$BACKUP_BUCKET/files-old" 2>/dev/null || true)
for D in $OLD; do
  D=${D%/}
  [[ $D =~ ^[0-9]{8}-[0-9]{6}$ ]] || continue
  if [ "${D%-*}" -lt "$CUTOFF" ]; then rc - purge "off:$BACKUP_BUCKET/files-old/$D"; fi
done

echo "$(date '+%F %T') สำรองนอกเครื่องสำเร็จ $STAMP"
