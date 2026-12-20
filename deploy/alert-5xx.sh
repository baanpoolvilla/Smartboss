#!/usr/bin/env bash
# แจ้ง IT เมื่อ 5xx เกิน 5% ใน 5 นาที — TOR แถว 145 · ให้ cron ของ root เรียกทุกนาที
#
# ตั้งใน /etc/smartboss/smartboss.env:
#   ALERT_WEBHOOK_URL=https://...   (n8n / Discord / Slack · รับ JSON {"text": "..."})
#   ALERT_LINE_TOKEN=...  ALERT_LINE_TO=...   (LINE Messaging API: channel access token และ userId/groupId ของทีม IT)
# ตั้งทางไหนก็ได้ หรือทั้งสองทาง · ส่งสำเร็จอย่างน้อยหนึ่งทางถือว่าแจ้งแล้ว
# ค่าปรับได้: ALERT_5XX_PERCENT=5  ALERT_MIN_REQUESTS=20  ALERT_COOLDOWN_SEC=900
#
# ทดสอบโดยไม่ต้องมีเครื่องจริง: LOG_FILE=ไฟล์.log ENV_FILE=/dev/null bash deploy/alert-5xx.sh
# ⚠ เครื่องดับทั้งเครื่องตัวนี้แจ้งไม่ได้ ต้องมีตัวเช็กจากภายนอก (Cloud Monitoring uptime check) คู่กัน
set -euo pipefail
ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}
set -a; . "$ENV_FILE"; set +a
COMPOSE=${COMPOSE_FILE_PATH:-/opt/smartboss/deploy/docker-compose.yml}
PERCENT=${ALERT_5XX_PERCENT:-5}
MIN=${ALERT_MIN_REQUESTS:-20}
COOLDOWN=${ALERT_COOLDOWN_SEC:-900}
STATE=${STATE_FILE:-/var/tmp/smartboss-alert-5xx}
NOW=${NOW_EPOCH:-$(date +%s)}

read_log() {
  if [ -n "${LOG_FILE:-}" ]; then cat "$LOG_FILE"
  else docker compose -f "$COMPOSE" exec -T caddy tail -n 20000 /data/log/app.log; fi
}

# log ของ Caddy เป็น JSON บรรทัดละคำขอ มี "ts" (epoch) และ "status"
read -r TOTAL BAD < <(read_log | awk -v since="$((NOW - 300))" '
  match($0, /"ts":[0-9.]+/) { ts = substr($0, RSTART + 5, RLENGTH - 5) + 0 }
  ts >= since && match($0, /"status":[0-9]+/) { total++; if (substr($0, RSTART + 9, RLENGTH - 9) + 0 >= 500) bad++ }
  { ts = 0 }
  END { print total + 0, bad + 0 }')

[ "$TOTAL" -ge "$MIN" ] || exit 0
[ $(( BAD * 100 )) -gt $(( TOTAL * PERCENT )) ] || exit 0
LAST=$(cat "$STATE" 2>/dev/null || echo 0)
[ $(( NOW - LAST )) -ge "$COOLDOWN" ] || exit 0

MSG="SmartBoss: 5xx $BAD จาก $TOTAL คำขอใน 5 นาที (เกิน $PERCENT%)"
echo "$MSG"
SENT=0 TRIED=0
if [ -n "${ALERT_WEBHOOK_URL:-}" ]; then
  TRIED=1
  curl -fsS -m 15 -H 'Content-Type: application/json' -d "{\"text\":\"$MSG\"}" "$ALERT_WEBHOOK_URL" >/dev/null && SENT=1
fi
if [ -n "${ALERT_LINE_TOKEN:-}" ] && [ -n "${ALERT_LINE_TO:-}" ]; then
  TRIED=1
  # token ส่งทาง stdin ไม่ให้โผล่ใน ps
  printf 'header = "Authorization: Bearer %s"\n' "$ALERT_LINE_TOKEN" | curl -fsS -m 15 -K - -H 'Content-Type: application/json' \
    -d "{\"to\":\"$ALERT_LINE_TO\",\"messages\":[{\"type\":\"text\",\"text\":\"$MSG\"}]}" https://api.line.me/v2/bot/message/push >/dev/null && SENT=1
fi
[ "$TRIED" = 1 ] || echo "⚠ ไม่ได้ตั้ง ALERT_WEBHOOK_URL หรือ ALERT_LINE_TOKEN/ALERT_LINE_TO" >&2
# จดเวลาเมื่อส่งสำเร็จเท่านั้น — ส่งไม่ผ่านรอบหน้าลองใหม่เอง
if [ "$TRIED" = 1 ] && [ "$SENT" = 0 ]; then exit 1; fi
echo "$NOW" > "$STATE"
