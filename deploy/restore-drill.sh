#!/usr/bin/env bash
# ซ้อมกู้ฐานข้อมูลและจับเวลา — TOR แถว 140 · กู้ลงฐานชั่วคราวชื่อ smartboss_drill เท่านั้น ไม่แตะฐานจริง
#
#   sudo bash deploy/restore-drill.sh                 # ใช้ dump ล่าสุดในเครื่อง
#   sudo bash deploy/restore-drill.sh /path/file.dump
#
# จบด้วยรหัสผิดพลาดถ้า pg_restore มี error แม้ข้อเดียว หรือกู้แล้วไม่มีผู้ใช้/บริษัทเลย
#
# กู้จริงลงเครื่องใหม่ (การซ้อมนี้ไม่ครอบคลุม เพราะใช้ role ที่มีอยู่แล้วในเครื่องเดิม):
#   1) psql < smartboss-<เวลา>.roles.sql     สร้าง role ก่อน (ขึ้นว่า role ของแอปมีอยู่แล้ว = ปกติ)
#   2) pg_restore -d <ฐานเปล่า> < smartboss-<เวลา>.dump
#   ข้ามข้อ 1 แล้วกฎแยกข้อมูลระหว่างบริษัทจะหาย · ทั้งสองข้อถูกซ้อมใน rehearse-backup-local.sh
set -euo pipefail
ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}
set -a; . "$ENV_FILE"; set +a
: "${DATABASE_URL:?ไม่มี DATABASE_URL}"
COMPOSE=${COMPOSE_FILE_PATH:-/opt/smartboss/deploy/docker-compose.yml}
OUT_DIR=${OUT_DIR:-/var/backups/smartboss}
FILE=${1:-$(find "$OUT_DIR" -maxdepth 1 -name 'smartboss-*.dump' | sort | tail -1)}
[ -s "$FILE" ] || { echo "ไม่พบไฟล์ dump ให้ซ้อม (ใน $OUT_DIR)" >&2; exit 1; }
DRILL=smartboss_drill
DRILL_URL=$(printf '%s' "$DATABASE_URL" | sed -E "s#(//[^/]+/)[^?]*#\\1$DRILL#")
# กันพลาด: ต้องชี้ฐานซ้อมจริง ๆ
case "$DRILL_URL" in *"/$DRILL"|*"/$DRILL?"*) ;; *) echo "แปลง URL ไปฐานซ้อมไม่สำเร็จ" >&2; exit 1 ;; esac

pg() { docker compose -f "$COMPOSE" exec -T postgres "$@"; }
main_sql() { pg psql -q -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -c "$1"; }
drop_drill() { main_sql "DROP DATABASE IF EXISTS $DRILL WITH (FORCE)"; }

START=$(date +%s)
drop_drill
# ล้มกลางทางก็ต้องลบ — ฐานซ้อมมีข้อมูลจริงครบทุกแถวและกินดิสก์เท่าฐานจริง
trap 'drop_drill || echo "⚠ ลบฐาน $DRILL ไม่สำเร็จ ลบเอง" >&2' EXIT
main_sql "CREATE DATABASE $DRILL TEMPLATE template0"
FAILED=0
pg pg_restore --no-owner -d "$DRILL_URL" < "$FILE" || { FAILED=1; echo "✗ pg_restore มี error ดูด้านบน" >&2; }
SECS=$(( $(date +%s) - START ))
echo "── จำนวนแถวที่กู้ได้"
COUNTS=$(pg psql -tA -F ' ' -v ON_ERROR_STOP=1 -d "$DRILL_URL" -c "SELECT (SELECT count(*) FROM core.users), (SELECT count(*) FROM core.organizations), (SELECT count(*) FROM core.audit_logs)" < /dev/null)
read -r USERS ORGS LOGS <<< "$COUNTS"
echo "users=$USERS orgs=$ORGS audit_logs=$LOGS"
if [ "$USERS" -eq 0 ] || [ "$ORGS" -eq 0 ]; then FAILED=1; echo "✗ กู้แล้วไม่มีผู้ใช้หรือบริษัท" >&2; fi
echo "กู้ $FILE ใช้เวลา $SECS วินาที (เฉพาะฐานข้อมูล · เป้าทั้งระบบ ≤ 4 ชม.)"
[ "$FAILED" = 0 ] || { echo "✗ ซ้อมกู้ไม่ผ่าน" >&2; exit 1; }
echo "✓ ซ้อมกู้ผ่าน"
