#!/usr/bin/env bash
# แจ้ง IT เมื่อ 5xx เกิน 5% ใน 5 นาที — TOR แถว 145 · ให้ cron ของ root เรียกทุกนาที
# ทำงานแยกจากเว็บ เว็บล่มก็ยังแจ้งได้ · ตรวจทั้งเว็บ (app) และเครื่องสแกน (device)
# บริษัทเดียวมีปัญหา: เว็บส่งเมลเองจาก apps/web/lib/company-alert.ts
#
# ตั้งใน /etc/smartboss/smartboss.env ทางไหนก็ได้ ส่งสำเร็จอย่างน้อยหนึ่งทางถือว่าแจ้งแล้ว:
#   ALERT_EMAIL_TO=a@x.com,b@x.com   (ใช้ SMTP_* และ MAIL_FROM ชุดเดียวกับเว็บ)
#   ALERT_WEBHOOK_URL=https://...   (n8n / Discord / Slack · รับ JSON {"text": "..."})
#   ALERT_LINE_TOKEN=...  ALERT_LINE_TO=...   (LINE Messaging API)
# ค่าปรับได้: ALERT_5XX_PERCENT=5  ALERT_MIN_REQUESTS=20  ALERT_COOLDOWN_SEC=900
#
# ลองส่งจริงหนึ่งครั้ง: sudo bash deploy/alert-5xx.sh --test
# ทดสอบโดยไม่ต้องมีเครื่องจริง: LOG_FILE=ไฟล์.log ENV_FILE=/dev/null bash deploy/alert-5xx.sh
# ⚠ เครื่องดับทั้งเครื่องตัวนี้แจ้งไม่ได้ ต้องมีตัวเช็กจากภายนอก (DigitalOcean › Monitoring › Uptime) คู่กัน
set -euo pipefail
ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}
# อ่านทีละค่า ไม่สั่งรันไฟล์ตั้งค่า (ค่าที่มี < > หรือช่องว่าง เช่น MAIL_FROM จะได้ไม่พัง)
get() {
  local v
  v=$(sed -n "s/^[[:space:]]*$1=//p" "$ENV_FILE" | tail -n 1 | tr -d '\r')
  case "$v" in \"*\") v=${v#\"}; v=${v%\"} ;; \'*\') v=${v#\'}; v=${v%\'} ;; esac
  printf '%s' "${v:-${!1:-}}"
}
COMPOSE=${COMPOSE_FILE_PATH:-/opt/smartboss/deploy/docker-compose.yml}
PERCENT=$(get ALERT_5XX_PERCENT); PERCENT=${PERCENT:-5}
MIN=$(get ALERT_MIN_REQUESTS); MIN=${MIN:-20}
COOLDOWN=$(get ALERT_COOLDOWN_SEC); COOLDOWN=${COOLDOWN:-900}
STATE=${STATE_FILE:-/var/tmp/smartboss-alert-5xx}
NOW=${NOW_EPOCH:-$(date +%s)}

read_log() {
  if [ -n "${LOG_FILE:-}" ]; then cat "$LOG_FILE"
  else docker compose -f "$COMPOSE" exec -T caddy sh -c "[ ! -f /data/log/$1.log ] || tail -n 20000 /data/log/$1.log"; fi
}

send_email() {
  local to host port user pass from scheme cfg rcpt=() addr
  to=$(get ALERT_EMAIL_TO); host=$(get SMTP_HOST); port=$(get SMTP_PORT); user=$(get SMTP_USER); pass=$(get SMTP_PASS); from=$(get MAIL_FROM)
  [ -n "$to" ] && [ -n "$host" ] && [ -n "$from" ] || return 1
  from=$(printf '%s' "$from" | sed 's/.*<\(.*\)>.*/\1/')
  scheme=smtp; [ "$(get SMTP_SECURE)" != true ] || scheme=smtps
  for addr in ${to//,/ }; do rcpt+=(--mail-rcpt "$addr"); done
  # รหัสผ่านส่งทาง stdin ไม่ให้โผล่ใน ps
  # เมลเซิร์ฟเวอร์ (Dovecot/Plesk) เสนอ DIGEST-MD5 ก่อน แล้ว curl เลือกเอง = Login denied · ใช้ PLAIN แบบเดียวกับเว็บ และต้องเข้ารหัสก่อนส่งรหัสผ่าน
  local auth=()
  [ -z "$user" ] || auth=(--ssl-reqd --login-options AUTH=PLAIN)
  cfg=""
  if [ -n "$user" ]; then cfg="$user:$pass"; cfg=${cfg//\\/\\\\}; cfg="user = \"${cfg//\"/\\\"}\""; fi
  printf '%s\n' "$cfg" | curl -fsS -m 30 --ssl "${auth[@]}" -K - --url "$scheme://$host:${port:-587}" --mail-from "$from" "${rcpt[@]}" -T <(
    printf 'From: SmartBoss <%s>\r\nTo: %s\r\nSubject: =?UTF-8?B?%s?=\r\nDate: %s\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' \
      "$from" "$to" "$(printf 'SmartBoss: เว็บมีปัญหา' | base64 -w0)" "$(LC_ALL=C date -R)"
    printf '%s\n' "$1" | base64 -w 76
  ) >/dev/null
}

notify() {
  local msg=$1 sent=0 tried=0
  echo "$msg"
  if [ -n "$(get ALERT_EMAIL_TO)" ]; then tried=1; send_email "$msg" && sent=1; fi
  if [ -n "$(get ALERT_WEBHOOK_URL)" ]; then
    tried=1
    curl -fsS -m 15 -H 'Content-Type: application/json' -d "{\"text\":\"$msg\"}" "$(get ALERT_WEBHOOK_URL)" >/dev/null && sent=1
  fi
  if [ -n "$(get ALERT_LINE_TOKEN)" ] && [ -n "$(get ALERT_LINE_TO)" ]; then
    tried=1
    printf 'header = "Authorization: Bearer %s"\n' "$(get ALERT_LINE_TOKEN)" | curl -fsS -m 15 -K - -H 'Content-Type: application/json' \
      -d "{\"to\":\"$(get ALERT_LINE_TO)\",\"messages\":[{\"type\":\"text\",\"text\":\"$msg\"}]}" https://api.line.me/v2/bot/message/push >/dev/null && sent=1
  fi
  [ "$tried" = 1 ] || { echo "⚠ ไม่ได้ตั้ง ALERT_EMAIL_TO, ALERT_WEBHOOK_URL หรือ ALERT_LINE_TOKEN/ALERT_LINE_TO" >&2; return 0; }
  [ "$sent" = 1 ]
}

if [ "${1:-}" = "--test" ]; then
  [ -n "$(get ALERT_EMAIL_TO)$(get ALERT_WEBHOOK_URL)$(get ALERT_LINE_TOKEN)" ] || { echo "ยังไม่ได้ตั้งผู้รับ (ALERT_EMAIL_TO) ใน $ENV_FILE" >&2; exit 1; }
  notify "ทดสอบการแจ้งเตือนของ SmartBoss — ได้รับข้อความนี้แปลว่าใช้งานได้" && echo "ส่งแล้ว" || { echo "ส่งไม่สำเร็จ" >&2; exit 1; }
  exit 0
fi

RC=0
for NAME in app device; do
  # log ของ Caddy เป็น JSON บรรทัดละคำขอ มี "ts" (epoch) และ "status"
  read -r TOTAL BAD < <(read_log "$NAME" | awk -v since="$((NOW - 300))" '
    match($0, /"ts":[0-9.]+/) { ts = substr($0, RSTART + 5, RLENGTH - 5) + 0 }
    ts >= since && match($0, /"status":[0-9]+/) { total++; if (substr($0, RSTART + 9, RLENGTH - 9) + 0 >= 500) bad++ }
    { ts = 0 }
    END { print total + 0, bad + 0 }')
  [ "$TOTAL" -ge "$MIN" ] || continue
  [ $(( BAD * 100 )) -gt $(( TOTAL * PERCENT )) ] || continue
  LAST=$(cat "$STATE-$NAME" 2>/dev/null || echo 0)
  [ $(( NOW - LAST )) -ge "$COOLDOWN" ] || continue
  WHERE=เว็บ; [ "$NAME" = app ] || WHERE=เครื่องสแกน
  # จดเวลาเมื่อส่งสำเร็จเท่านั้น — ส่งไม่ผ่านรอบหน้าลองใหม่เอง
  if notify "SmartBoss ($WHERE): เปิดไม่ได้ $BAD จาก $TOTAL คำขอใน 5 นาที (เกิน $PERCENT%)"; then echo "$NOW" > "$STATE-$NAME"; else RC=1; fi
done
exit $RC
