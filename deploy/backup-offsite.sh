#!/usr/bin/env bash
# สำรองรายชั่วโมงออกนอกเครื่อง — TOR แถว 139 (สูญข้อมูลไม่เกิน 1 ชม.) และ 141 (เก็บ ≥ 30 วัน คนละ Region)
#
#   sudo bash deploy/backup-offsite.sh            # ฐานข้อมูล + ไฟล์แนบ + ไฟล์ค่าตั้ง
#
# ต้องตั้งใน /etc/smartboss/smartboss.env:
#   BACKUP_BUCKET=ชื่อบัคเก็ต                      (สร้างด้วย deploy/setup-backup-bucket.sh)
#   BACKUP_PASSPHRASE_FILE=/etc/smartboss/backup.pass   (รหัสเข้ารหัสไฟล์ env · ต้องจดเก็บไว้นอกเครื่องด้วย)
#
# ใช้ pg_dump เต็มทุกชั่วโมงแทน incremental: ฐานยังเล็ก กู้ได้ในคำสั่งเดียว ไม่ต้องเรียง WAL และไม่ต้องรีสตาร์ต Postgres
# เมื่อ dump หนึ่งรอบใช้เวลาเกิน ~10 นาที ค่อยเปลี่ยนเป็น WAL archiving
set -euo pipefail

ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}
set -a; . "$ENV_FILE"; set +a
: "${DATABASE_URL:?ไม่มี DATABASE_URL}"
: "${BACKUP_BUCKET:?ไม่ได้ตั้ง BACKUP_BUCKET — สำรองในเครื่องอย่างเดียวไม่ช่วยเมื่อเครื่องเสีย}"

COMPOSE=${COMPOSE_FILE_PATH:-/opt/smartboss/deploy/docker-compose.yml}
FILES_DIR=${FILES_DIR:-/var/lib/docker/volumes/smartboss_miniodata/_data}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
umask 077
STAMP=$(date +%Y%m%d-%H%M%S)

# 1) ฐานข้อมูล
DUMP="$TMP/smartboss-$STAMP.dump"
docker compose -f "$COMPOSE" exec -T postgres pg_dump -Fc -d "$DATABASE_URL" > "$DUMP"
[ "$(stat -c%s "$DUMP")" -ge 10000 ] || { echo "dump ขนาดผิดปกติ — ถือว่าล้มเหลว" >&2; exit 1; }
gcloud storage cp "$DUMP" "gs://$BACKUP_BUCKET/db/" --quiet

# 2) ไฟล์แนบ (ใบเสร็จ รูปหน้างาน สลิป) — ส่งเฉพาะที่เปลี่ยน ไม่ลบของปลายทางตามต้นทาง
gcloud storage rsync -r "$FILES_DIR" "gs://$BACKUP_BUCKET/files" --quiet

# 3) ไฟล์ค่าตั้ง (มี FIELD_ENCRYPTION_KEY — หายแล้วเลขบัญชี/รหัส 2 ชั้นอ่านไม่ได้) เข้ารหัสก่อนส่งเสมอ
if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ] && [ -s "$BACKUP_PASSPHRASE_FILE" ]; then
  openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$ENV_FILE" -out "$TMP/env.enc"
  gcloud storage cp "$TMP/env.enc" "gs://$BACKUP_BUCKET/env/env-$(date +%Y%m%d).enc" --quiet
else
  echo "⚠ ไม่ได้ตั้ง BACKUP_PASSPHRASE_FILE — ไม่ได้สำรองไฟล์ค่าตั้ง/กุญแจ" >&2
fi

echo "$(date '+%F %T') สำรองนอกเครื่องสำเร็จ $STAMP"
