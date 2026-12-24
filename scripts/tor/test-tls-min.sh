#!/usr/bin/env bash
# TOR แถว 129 — ทดสอบ APP_TLS_MIN / WWW_TLS_MIN / DEVICE_TLS_MIN กับ deploy/Caddyfile ตัวจริง (สำเนาชั่วคราว พอร์ตชั่วคราว)
#   bash scripts/tor/test-tls-min.sh                 # ต้องมีคำสั่ง caddy และ openssl
#   CADDY=/path/caddy bash scripts/tor/test-tls-min.sh
set -euo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)
CADDY=${CADDY:-caddy}
HTTPS_PORT=${HTTPS_PORT:-18443}
HTTP_PORT=${HTTP_PORT:-18080}
command -v "$CADDY" >/dev/null || { echo "ไม่มี caddy — ติดตั้งก่อน (apt install caddy) หรือชี้ CADDY=/path/caddy" >&2; exit 2; }
command -v openssl >/dev/null || { echo "ไม่มี openssl" >&2; exit 2; }
if (exec 3<>"/dev/tcp/127.0.0.1/$HTTPS_PORT") 2>/dev/null; then echo "พอร์ต $HTTPS_PORT ถูกใช้อยู่" >&2; exit 2; fi

TMP=$(mktemp -d)
PID=
stop() { [ -z "$PID" ] || { kill "$PID" 2>/dev/null || true; wait "$PID" 2>/dev/null || true; PID=; }; }
trap 'stop; rm -rf "$TMP"' EXIT
export XDG_DATA_HOME=$TMP/data XDG_CONFIG_HOME=$TMP/config
FAIL=0

# สำเนา: ออกใบรับรองเองในเครื่อง ไม่ติดต่อ Let's Encrypt · log ลงโฟลเดอร์ชั่วคราว
sed -e "s#/data/log/#$TMP/#g" \
    -e "s#^\(\s*\)email {\$ACME_EMAIL}#\1local_certs\n\1skip_install_trust\n\1admin off\n\1http_port $HTTP_PORT\n\1https_port $HTTPS_PORT\n\1default_bind 127.0.0.1#" \
    "$REPO/deploy/Caddyfile" > "$TMP/Caddyfile"
grep -q local_certs "$TMP/Caddyfile" || { echo "แก้สำเนา Caddyfile ไม่สำเร็จ" >&2; exit 1; }

export APP_DOMAIN=app.test WWW_DOMAIN=www.test DEVICE_DOMAIN=device.test FILES_DOMAIN=files.test ACME_EMAIL=a@example.com

accepts() { # <ชื่อ> <tls1_2|tls1_3>
  # เก็บผลก่อนค่อยค้น — ต่อท่อเข้า grep -q ภายใต้ pipefail จะล้มแบบสุ่ม
  local out
  out=$(timeout 10 openssl s_client -connect "127.0.0.1:$HTTPS_PORT" -servername "$1" "-$2" </dev/null 2>/dev/null || true)
  [[ $out == *"-----BEGIN CERTIFICATE"* ]]
}
expect() { # <ชื่อ> <tls1_2|tls1_3> <yes|no>
  local got=no
  if accepts "$1" "$2"; then got=yes; fi
  if [ "$got" = "$3" ]; then echo "  ผ่าน   $1 $2 รับ=$got"; else echo "  ไม่ผ่าน $1 $2 รับ=$got ต้องการ $3"; FAIL=1; fi
}

run() { # <ชื่อรอบ> <app> <www> <device>   ค่า "-" = ไม่ตั้ง
  echo "── $1"
  local v
  unset APP_TLS_MIN WWW_TLS_MIN DEVICE_TLS_MIN
  [ "$2" = - ] || export APP_TLS_MIN=$2
  [ "$3" = - ] || export WWW_TLS_MIN=$3
  [ "$4" = - ] || export DEVICE_TLS_MIN=$4
  "$CADDY" run --config "$TMP/Caddyfile" --adapter caddyfile >"$TMP/run.log" 2>&1 &
  PID=$!
  for _ in $(seq 1 50); do
    if accepts app.test tls1_3; then break; fi
    kill -0 "$PID" 2>/dev/null || { tail -20 "$TMP/run.log" >&2; return 1; }
    sleep 0.2
  done
  # files.test ใช้ค่าเดียวกับ APP_TLS_MIN
  for pair in "app.test:$2" "files.test:$2" "www.test:$3" "device.test:$4"; do
    v=${pair#*:}
    expect "${pair%:*}" tls1_3 yes
    if [ "$v" = tls1.3 ]; then expect "${pair%:*}" tls1_2 no; else expect "${pair%:*}" tls1_2 yes; fi
  done
  stop
}

run "ค่าเริ่มต้น (ไม่ตั้งอะไร)" - - -
run "บังคับ 1.3 ทุกชื่อ" tls1.3 tls1.3 tls1.3
run "บังคับเฉพาะเว็บ เครื่องสแกนยังรับ 1.2" tls1.3 tls1.3 -

echo "── ไม่ตั้ง WWW_DOMAIN (ไฟล์เขียนว่าต้องขึ้นได้ตามปกติ)"
unset APP_TLS_MIN WWW_TLS_MIN DEVICE_TLS_MIN
if WWW_DOMAIN="" "$CADDY" validate --config "$TMP/Caddyfile" --adapter caddyfile >"$TMP/v.log" 2>&1; then
  echo "  ผ่าน   validate ได้"
else
  # ไม่นับเป็นตก: บล็อกไม่มีชื่อมีมาก่อนการแก้แถว 129 — ถ้าขึ้นแบบนี้ คอมเมนต์ใน Caddyfile ไม่ตรงจริง
  echo "  ⚠ เตือน  ไม่ตั้ง WWW_DOMAIN แล้ว validate ไม่ได้ — เครื่องจริงต้องตั้ง WWW_DOMAIN เสมอ"; tail -3 "$TMP/v.log"
fi

# ค่าจาก deploy/.env ต้องไปถึงคอนเทนเนอร์ caddy
if command -v docker >/dev/null && docker compose version >/dev/null 2>&1; then
  echo "── docker compose config"
  printf '%s\n' POSTGRES_PASSWORD=x MINIO_ROOT_USER=x MINIO_ROOT_PASSWORD=x APP_DOMAIN=a.test DEVICE_DOMAIN=d.test FILES_DOMAIN=f.test ACME_EMAIL=a@example.com > "$TMP/env"
  cfg() { env -u APP_TLS_MIN -u WWW_TLS_MIN -u DEVICE_TLS_MIN -u APP_DOMAIN -u WWW_DOMAIN -u DEVICE_DOMAIN -u FILES_DOMAIN -u ACME_EMAIL "$@" docker compose --env-file "$TMP/env" -f "$REPO/deploy/docker-compose.yml" config; }
  for k in APP_TLS_MIN WWW_TLS_MIN DEVICE_TLS_MIN; do
    if [[ $(cfg) == *"$k: tls1.2"* && $(cfg "$k=tls1.3") == *"$k: tls1.3"* ]]; then echo "  ผ่าน   $k ถึงคอนเทนเนอร์"; else echo "  ไม่ผ่าน $k"; FAIL=1; fi
  done
else
  echo "── ข้าม docker compose config (ไม่มี docker)"
fi

[ "$FAIL" = 0 ] && echo "✓ ผ่าน" || { echo "✗ ไม่ผ่าน" >&2; exit 1; }
