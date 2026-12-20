#!/usr/bin/env bash
# ซ้อมกู้ฐานข้อมูลและจับเวลา — TOR แถว 140 · กู้ลงฐานชั่วคราวชื่อ smartboss_drill เท่านั้น ไม่แตะฐานจริง
#
#   sudo bash deploy/restore-drill.sh                 # ใช้ dump ล่าสุดในเครื่อง
#   sudo bash deploy/restore-drill.sh /path/file.dump
set -euo pipefail
ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}
set -a; . "$ENV_FILE"; set +a
: "${DATABASE_URL:?ไม่มี DATABASE_URL}"
COMPOSE=${COMPOSE_FILE_PATH:-/opt/smartboss/deploy/docker-compose.yml}
FILE=${1:-$(ls -1t /var/backups/smartboss/smartboss-*.dump | head -1)}
DRILL=smartboss_drill
DRILL_URL=$(printf '%s' "$DATABASE_URL" | sed -E "s#(//[^/]+/)[^?]*#\\1$DRILL#")
# กันพลาด: ต้องชี้ฐานซ้อมจริง ๆ
case "$DRILL_URL" in *"/$DRILL"*) ;; *) echo "แปลง URL ไปฐานซ้อมไม่สำเร็จ" >&2; exit 1 ;; esac

pg() { docker compose -f "$COMPOSE" exec -T postgres "$@"; }
START=$(date +%s)
pg psql -q -d "$DATABASE_URL" -c "DROP DATABASE IF EXISTS $DRILL" -c "CREATE DATABASE $DRILL"
pg pg_restore --no-owner -d "$DRILL_URL" < "$FILE" || echo "⚠ pg_restore มีคำเตือน ดูด้านบน" >&2
echo "── จำนวนแถวที่กู้ได้"
pg psql -d "$DRILL_URL" -c "SELECT (SELECT count(*) FROM core.users) AS users, (SELECT count(*) FROM core.organizations) AS orgs, (SELECT count(*) FROM core.audit_logs) AS audit_logs"
pg psql -q -d "$DATABASE_URL" -c "DROP DATABASE $DRILL"
echo "กู้ $FILE ใช้เวลา $(( $(date +%s) - START )) วินาที (เป้าทั้งระบบ ≤ 4 ชม.)"
