#!/usr/bin/env bash
# เปิดเว็บที่ build แล้ว ล็อกอิน แล้วไล่เปิดทุกหน้า — ต้องผ่านก่อนบอกว่า "ดีพอยได้"
# (บทเรียน 24/12/2569: tsc + test + build ผ่าน แต่ทุกหน้าบน prod เป็น 500)
#
# ใช้บนเครื่องทดสอบเท่านั้น ห้ามรันบน prod: รันจากรากโปรเจกต์หลัง `pnpm build`
#   SMOKE_EMAIL=... SMOKE_PASSWORD=... bash scripts/smoke-pages.sh
# ต้องมี: DATABASE_URL (ฐานทดสอบ), JWT_SECRET และค่าอื่นแบบที่ .env ใช้ · Redis รันอยู่
# บัญชีทดสอบควรถือทุกบทบาทและเปิดทุกโมดูล ไม่งั้นหลายหน้าถูกเด้งออกโดยไม่ได้ตรวจ
# ลองสวิตช์: ใส่ env นำหน้า เช่น FEED_WINDOW=1 REQUESTS_SERVER_PAGE=1
# ตรวจเฉพาะการวาดหน้าฝั่งเซิร์ฟเวอร์ — ไม่ได้กดปุ่มหรือรัน JavaScript ในเบราว์เซอร์
set -uo pipefail
cd "$(dirname "$0")/.."
: "${SMOKE_EMAIL:?}" "${SMOKE_PASSWORD:?}" "${DATABASE_URL:?}"
case "$DATABASE_URL" in *127.0.0.1*|*localhost*) ;; *) echo "DATABASE_URL ต้องเป็นฐานในเครื่อง" >&2; exit 2 ;; esac

PORT=${SMOKE_PORT:-3111}; BASE="http://127.0.0.1:$PORT"; OUT=$(mktemp -d)
export NODE_ENV=production COOKIE_SECURE=false DATABASE_SSL=false
export WORKFORCE_API_BASE=${WORKFORCE_API_BASE:-http://127.0.0.1:3100/api/workforce/v1}
export AUTH_PROVIDER=smartboss AUTH_ISSUER=smartboss AUTH_AUDIENCE=smartboss-web AUTH_TENANT_CLAIM=orgId
export AUTH_SMARTBOSS_SECRET=${AUTH_SMARTBOSS_SECRET:-${JWT_SECRET:?}}

# API ระบบบุคคลในโหมด production ไม่ยอมที่เก็บไฟล์แบบโฟลเดอร์ — เครื่องทดสอบใช้ค่า S3 หลอก (ตอนเริ่มยังไม่ต่อจริง)
if [ "${STORAGE_DRIVER:-filesystem}" = filesystem ]; then
  export STORAGE_DRIVER=s3 STORAGE_BUCKET=smoke STORAGE_REGION=us-east-1 STORAGE_ENDPOINT=http://127.0.0.1:9000 \
    STORAGE_ACCESS_KEY_ID=smoke STORAGE_SECRET_ACCESS_KEY=smoke-secret STORAGE_FORCE_PATH_STYLE=true
fi

PIDS=()
trap 'kill "${PIDS[@]}" 2>/dev/null' EXIT
SERVICE_NAME=workforce-api node apps/workforce-api/dist/main.js >"$OUT/api.log" 2>&1 & PIDS+=($!)
SERVICE_NAME=workforce-worker node apps/workforce-worker/dist/main.js >"$OUT/worker.log" 2>&1 & PIDS+=($!)
SERVICE_NAME=workforce-device-gateway node apps/workforce-device-gateway/dist/main.js >"$OUT/gateway.log" 2>&1 & PIDS+=($!)
(cd apps/web && exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$PORT") >"$OUT/web.log" 2>&1 & PIDS+=($!)
for _ in $(seq 60); do curl -sf -o /dev/null "$BASE/favicon.ico" && break; sleep 1; done

code=$(curl -s -c "$OUT/jar" -o "$OUT/login.json" -w '%{http_code}' -H 'content-type: application/json' -H "origin: $BASE" \
  -d "{\"email\":\"$SMOKE_EMAIL\",\"password\":\"$SMOKE_PASSWORD\"}" "$BASE/api/auth/login")
[ "$code" = 200 ] || { echo "ล็อกอินไม่ได้ ($code) ดู $OUT" >&2; exit 1; }
# SMOKE_LANG=en (ใช้คู่กับ I18N=1) = เปิดทุกหน้าในภาษาอังกฤษ
if [ -n "${SMOKE_LANG:-}" ]; then printf '127.0.0.1\tFALSE\t/\tFALSE\t0\tsb_lang\t%s\n' "$SMOKE_LANG" >>"$OUT/jar"; fi

# ทุก page.tsx ที่ไม่มีช่องแปรผัน ([id]) — ตัดวงเล็บกลุ่มออกจาก path
ROUTES=$(find apps/web/app -name page.tsx | sed -e 's#^apps/web/app##' -e 's#/page\.tsx$##' -e 's#/([^)]*)##g' -e 's#^$#/#' | grep -v '\[' | sort -u)
for u in $ROUTES; do curl -s -b "$OUT/jar" -m 60 -o /dev/null -w "%{http_code} $u %{redirect_url}\n" "$BASE$u"; done >"$OUT/pages.txt"
for u in /login /signup /m /m/link /worker-login /forgot; do curl -s -m 60 -o /dev/null -w "%{http_code} $u\n" "$BASE$u"; done >"$OUT/anon.txt"

echo "หน้าที่เปิดแบบล็อกอิน: $(wc -l <"$OUT/pages.txt")"; awk '{print $1}' "$OUT/pages.txt" | sort | uniq -c
fail=0
if grep -hE '^(5..|000) ' "$OUT/pages.txt" "$OUT/anon.txt"; then echo "✗ มีหน้าพัง"; fail=1; fi
if grep -q '⨯' "$OUT/web.log"; then grep -A4 '⨯' "$OUT/web.log" | head -40; echo "✗ log มี error"; fail=1; fi
NAMES=(api worker gateway web)
for i in "${!PIDS[@]}"; do
  kill -0 "${PIDS[$i]}" 2>/dev/null || { echo "✗ ${NAMES[$i]} ตาย:"; grep -iE 'error|  - ' "$OUT/${NAMES[$i]}.log" | head -8 | cut -c1-200; fail=1; }
done
# เด้งเกินครึ่ง = บัญชีทดสอบสิทธิ์ไม่พอ ผลที่ "ผ่าน" เชื่อไม่ได้
[ "$(grep -c '^200 ' "$OUT/pages.txt")" -ge $(( $(wc -l <"$OUT/pages.txt") / 2 )) ] || { echo "✗ หน้า 200 น้อยกว่าครึ่ง"; fail=1; }
[ "$fail" = 0 ] && echo "✓ ผ่าน · ผลเต็มที่ $OUT" || echo "ผลเต็มที่ $OUT"
exit $fail
