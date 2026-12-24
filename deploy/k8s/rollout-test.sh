#!/usr/bin/env bash
# วัดช่วงที่เว็บหยุดตอนอัปเดตรุ่นบน Kubernetes — TOR แถว 32, 71 (เกณฑ์: หยุดไม่เกิน 1 นาที)
# ใช้กับ k3s ในเครื่องทดสอบที่ทิ้งได้เท่านั้น
#
#   sudo bash deploy/k8s/rollout-test.sh                     # build อิมเมจเองแล้วทดสอบ
#   sudo IMAGE=smartboss:abc bash deploy/k8s/rollout-test.sh # ใช้อิมเมจที่ build ไว้แล้วใน Docker
#   sudo PREBUILT=/root/sb bash deploy/k8s/rollout-test.sh   # เครื่องแรม 4GB: ห่อโฟลเดอร์ที่ build แล้ว ไม่ build ซ้ำ
#   sudo KEEP=1 bash deploy/k8s/rollout-test.sh              # ไม่ลบของทดสอบ เอาไว้เปิดดู
#
# ต้องมี: docker, k3s, curl, openssl · แรมว่างราว 6 GB ถ้า build ในนี้ · PREBUILT ใช้ราว 3 GB · เปิดฐานและ redis ชั่วคราวในคลัสเตอร์เอง
# จบด้วยรหัส 0 เมื่อทุกบริการขึ้นครบ และหยุดนานที่สุดไม่เกิน MAX_DOWN วินาที
set -euo pipefail

# ── กันรันผิดเครื่อง (ไม่มีทางข้าม) ──
[ ! -e /etc/smartboss ] || { echo "เครื่องนี้มี /etc/smartboss = เครื่องจริง — ไม่รัน" >&2; exit 1; }
[ "$(id -u)" = 0 ] || { echo "ต้องรันด้วย sudo (k3s ต้องใช้ root)" >&2; exit 1; }
for c in docker k3s curl openssl; do command -v "$c" >/dev/null || { echo "ไม่มี $c" >&2; exit 1; }; done
# ใช้ค่าตั้งของ k3s ในเครื่องเสมอ ไม่สนใจ KUBECONFIG ที่อาจชี้คลัสเตอร์จริง
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
[ -r "$KUBECONFIG" ] || { echo "ไม่พบ $KUBECONFIG — เปิด k3s ก่อน" >&2; exit 1; }
SERVER=$(k3s kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}')
[[ $SERVER =~ ^https://(127\.0\.0\.1|localhost):[0-9]+$ ]] || { echo "k3s ชี้ไป $SERVER ไม่ใช่เครื่องนี้ — ไม่รัน" >&2; exit 1; }
[ "$(k3s kubectl get nodes --no-headers | wc -l)" = 1 ] || { echo "คลัสเตอร์มีหลายเครื่อง ไม่ใช่เครื่องทดสอบ — ไม่รัน" >&2; exit 1; }

NS=smartboss
if k3s kubectl get namespace "$NS" >/dev/null 2>&1; then
  echo "มี namespace $NS อยู่แล้ว — ไม่แตะ ถ้าเป็นของทดสอบรอบก่อน ลบเองก่อน: k3s kubectl delete namespace $NS" >&2; exit 1
fi

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
SQL=$REPO/packages/workforce/db/sql
MAX_DOWN=${MAX_DOWN:-60}
k() { k3s kubectl -n "$NS" "$@"; }
step() { printf '\n── %s\n' "$*"; }

TMP=$(mktemp -d)
PROBE_PID=
CREATED=0
cleanup() {
  local rc=$?
  touch "$TMP/stop"
  [ -z "$PROBE_PID" ] || wait "$PROBE_PID" 2>/dev/null || true
  if [ "$rc" != 0 ] && [ "$CREATED" = 1 ]; then
    k get pods -o wide || true
    for a in web api gateway worker migrate cron; do echo "── log $a"; k logs -l "app=$a" --tail=30 --all-containers || true; done
  fi
  if [ "$CREATED" = 1 ] && [ -z "${KEEP:-}" ]; then k3s kubectl delete namespace "$NS" --wait=true --timeout=120s || true; fi
  rm -rf "$TMP"
  exit "$rc"
}
trap cleanup EXIT

AVAIL_MB=$(awk '/MemAvailable/ { print int($2 / 1024) }' /proc/meminfo)
NEED_MB=2500
[ -n "${IMAGE:-}${PREBUILT:-}" ] || NEED_MB=5000
[ "$AVAIL_MB" -ge "$NEED_MB" ] || { echo "แรมว่าง ${AVAIL_MB} MB ไม่พอ (ต้องการ ${NEED_MB}) — ปิดงานอื่นก่อน หรือใช้ PREBUILT=" >&2; exit 1; }

if [ -z "${IMAGE:-}" ] && [ -n "${PREBUILT:-}" ]; then
  [ -d "$PREBUILT/apps/web/.next" ] && [ -f "$PREBUILT/apps/workforce-api/dist/main.js" ] || { echo "$PREBUILT ยังไม่ได้ build" >&2; exit 1; }
  IMAGE=smartboss:rollout-test
  step "ห่ออิมเมจจาก $PREBUILT"
  DOCKER_BUILDKIT=1 docker build -f "$HERE/Dockerfile.prebuilt" -t "$IMAGE" "$PREBUILT"
fi
if [ -z "${IMAGE:-}" ]; then
  IMAGE=smartboss:rollout-test
  step "build อิมเมจ $IMAGE (ครั้งแรกอาจนานหลายสิบนาที)"
  docker build -f "$HERE/Dockerfile" -t "$IMAGE" "$REPO"
fi
step "ส่งอิมเมจเข้า k3s"
docker save "$IMAGE" | k3s ctr images import -

step "ฐานข้อมูลและ redis ชั่วคราว"
CREATED=1
k3s kubectl apply -f "$HERE/namespace.yaml"
PG_PASS=$(openssl rand -hex 16)
SECRET=$(openssl rand -hex 32)
cat <<YML | k apply -f -
apiVersion: apps/v1
kind: Deployment
metadata: { name: postgres }
spec:
  selector: { matchLabels: { app: postgres } }
  template:
    metadata: { labels: { app: postgres } }
    spec:
      containers:
        - name: postgres
          image: postgres:18
          env:
            - { name: POSTGRES_USER, value: smartboss }
            - { name: POSTGRES_DB, value: smartboss }
            - { name: POSTGRES_PASSWORD, value: "$PG_PASS" }
          # ต่อผ่าน TCP เพราะตอนเตรียมฐานครั้งแรก Postgres เปิดเฉพาะ socket แล้วปิดตัวเองหนึ่งรอบ
          readinessProbe:
            exec: { command: ["pg_isready", "-h", "127.0.0.1", "-U", "smartboss"] }
            periodSeconds: 3
---
apiVersion: v1
kind: Service
metadata: { name: postgres }
spec: { selector: { app: postgres }, ports: [{ port: 5432 }] }
---
apiVersion: apps/v1
kind: Deployment
metadata: { name: redis }
spec:
  selector: { matchLabels: { app: redis } }
  template:
    metadata: { labels: { app: redis } }
    spec:
      containers: [{ name: redis, image: "redis:8" }]
---
apiVersion: v1
kind: Service
metadata: { name: redis }
spec: { selector: { app: redis }, ports: [{ port: 6379 }] }
YML
k rollout status deploy/postgres --timeout=5m
k rollout status deploy/redis --timeout=5m

# ตั้งพอร์ตแบบเดียวกับ smartboss.env จริง (127.0.0.1:4100) เพื่อพิสูจน์ว่า yaml ตั้งทับให้ถูก
umask 077
cat > "$TMP/env" <<ENV
NODE_ENV=production
DATABASE_URL=postgresql://smartboss:$PG_PASS@postgres:5432/smartboss?sslmode=disable
DATABASE_URL_UNPOOLED=postgresql://smartboss:$PG_PASS@postgres:5432/smartboss?sslmode=disable
DATABASE_SSL=false
REDIS_URL=redis://redis:6379
JWT_SECRET=$SECRET
AUTH_SMARTBOSS_SECRET=$SECRET
AUTH_PROVIDER=smartboss
AUTH_ISSUER=smartboss
AUTH_AUDIENCE=smartboss-web
AUTH_TENANT_CLAIM=orgId
CRON_SECRET=$(openssl rand -hex 32)
FIELD_ENCRYPTION_KEY=$(openssl rand -base64 32)
COOKIE_SECURE=true
S3_BUCKET=test
S3_ENDPOINT=http://files.invalid
S3_REGION=auto
S3_ACCESS_KEY_ID=test
S3_SECRET_ACCESS_KEY=test-secret
STORAGE_DRIVER=s3
STORAGE_BUCKET=test
STORAGE_REGION=auto
STORAGE_ENDPOINT=http://files.invalid
STORAGE_ACCESS_KEY_ID=test
STORAGE_SECRET_ACCESS_KEY=test-secret
STORAGE_FORCE_PATH_STYLE=true
CORS_ALLOWED_ORIGINS=https://app.invalid
HTTP_HOST=127.0.0.1
HTTP_PORT=4100
GATEWAY_HOST=127.0.0.1
GATEWAY_PORT=3200
GATEWAY_UPSTREAM=http://127.0.0.1:4100
WORKFORCE_API_BASE=http://127.0.0.1:4100/api/workforce/v1
DEFAULT_TIME_ZONE=Asia/Bangkok
DEFAULT_CURRENCY=THB
LOG_LEVEL=info
ENV
k create secret generic smartboss-env --from-env-file="$TMP/env"

# ลงไฟล์ yaml จริง เปลี่ยนแค่ชื่ออิมเมจ
manifest() { sed "s#smartboss:VERSION#$IMAGE#" "$1"; }
sql() { k exec -i deploy/postgres -- psql -U smartboss -d smartboss -q -v ON_ERROR_STOP=1 < "$SQL/$1" >/dev/null; }

step "สร้างตาราง (jobs/migrate.yaml)"
sql 00-create-role.sql
manifest "$HERE/jobs/migrate.yaml" | k apply -f -
for i in $(seq 1 120); do
  [ "$(k get job migrate -o jsonpath='{.status.succeeded}')" != 1 ] || break
  [ -z "$(k get job migrate -o jsonpath='{.status.failed}')" ] || { echo "migration ล้ม" >&2; exit 1; }
  [ "$i" != 120 ] || { echo "migration ไม่เสร็จใน 10 นาที" >&2; exit 1; }
  sleep 5
done
for f in 01-grant-app-role.sql 02-lookup-functions-owner.sql 04-performance-lookup.sql 05-report-working-days.sql; do sql "$f"; done

step "ลงทั้ง 4 บริการ"
# งานตั้งเวลาพักไว้ระหว่างวัดช่วงหยุด แล้วค่อยสั่งรันมือหนึ่งงานด้านล่าง
for f in "$HERE"/*.yaml; do manifest "$f" | sed 's/^\(\s*\)concurrencyPolicy: Forbid$/&\n\1suspend: true/' | k3s kubectl apply -f -; done
for d in api gateway web worker; do k rollout status "deploy/$d" --timeout=5m; done

# ฐานข้อมูลและรุ่นของตาราง — ต้องอ่านจาก body เพราะ /health/ready ตอบ 200 เสมอ
READY=$(curl -s -m 10 "http://$(k get svc api -o jsonpath='{.spec.clusterIP}'):3100/api/workforce/v1/health/ready")
[[ $READY == '{"status":"ok"'* ]] || { echo "api ยังไม่พร้อม: $READY" >&2; exit 1; }

step "CronJob รันมือ (attendance-chat) — พิสูจน์ว่าเรียก /api/cron ได้"
k create job cron-check --from=cronjob/attendance-chat
k wait --for=condition=complete --timeout=5m job/cron-check

if k3s kubectl get crd ingressroutes.traefik.io >/dev/null 2>&1; then
  step "ทางเข้า HTTPS (Traefik) ด้วยใบรับรองทดสอบ"
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=app.test -addext "subjectAltName=DNS:app.test,DNS:device.test" -keyout "$TMP/tls.key" -out "$TMP/tls.crt" 2>/dev/null
  k create secret tls smartboss-tls --cert="$TMP/tls.crt" --key="$TMP/tls.key"
  sed -e 's/app\.example\.com/app.test/g' -e 's/device\.example\.com/device.test/g' "$HERE/ingress/traefik.yaml" | k3s kubectl apply -f -
  NODE_IP=$(k3s kubectl get nodes -o jsonpath='{.items[0].status.addresses[?(@.type=="InternalIP")].address}')
  https() { curl -s -k -m 20 --resolve "app.test:443:$NODE_IP" "$@"; }
  for _ in $(seq 1 30); do [ "$(https -o /dev/null -w '%{http_code}' https://app.test/login || true)" != 200 ] || break; sleep 2; done
  want() { [ "$2" = "$3" ] && echo "  ผ่าน   $1 ($2)" || { echo "  ไม่ผ่าน $1 ได้ $2 ต้องการ $3" >&2; exit 1; }; }
  want "HTTPS /login" "$(https -o /dev/null -w '%{http_code}' https://app.test/login)" 200
  want "HSTS" "$(https -D - -o /dev/null https://app.test/login | grep -ci '^strict-transport-security')" 1
  want "เขียนข้ามเว็บ" "$(https -o /dev/null -w '%{http_code}' -X POST -H 'Sec-Fetch-Site: cross-site' https://app.test/api/auth/login)" 403
  head -c 27000000 /dev/zero > "$TMP/big"
  want "ไฟล์เกิน 25MB" "$(https -o /dev/null -w '%{http_code}' --data-binary "@$TMP/big" https://app.test/api/auth/login || true)" 413
else
  echo "ข้ามการทดสอบทางเข้า — คลัสเตอร์ไม่มี Traefik"
fi

# ยิงที่ ClusterIP ของ Service ตรง ๆ — port-forward ผูกกับ pod เดียว จะหลุดเองทุกครั้งที่สลับ pod
URL="http://$(k get svc web -o jsonpath='{.spec.clusterIP}'):3000/login"
pod_uid() { k get pods -l app=web --field-selector=status.phase=Running -o jsonpath='{.items[*].metadata.uid}'; }
BEFORE=$(pod_uid)

step "ยิง $URL ทุก 0.5 วินาทีระหว่าง rollout restart"
probe() {
  local code t0 left
  while [ ! -e "$TMP/stop" ]; do
    t0=$(date +%s%3N)
    code=$(curl -s -o /dev/null -m 5 -w '%{http_code}' "$URL" || true)
    echo "$t0 $(date +%s%3N) ${code:-000}" >> "$TMP/probe"
    left=$(( 500 - ($(date +%s%3N) - t0) ))
    [ "$left" -le 0 ] || sleep "$(printf '0.%03d' "$left")"
  done
}
probe & PROBE_PID=$!
sleep 5
START=$(date +%s)
k rollout restart deploy/web
k rollout status deploy/web --timeout=5m
echo "สลับ pod เสร็จใน $(( $(date +%s) - START )) วินาที"
# เผื่อช่วงที่ตัวเก่ากำลังปิด (terminationGracePeriod 30 วินาที)
sleep 35
touch "$TMP/stop"; wait "$PROBE_PID"; PROBE_PID=
[ "$(pod_uid)" != "$BEFORE" ] || { echo "pod ไม่ได้ถูกเปลี่ยน — ผลใช้ไม่ได้" >&2; exit 1; }

# ช่วงหยุด = จากคำขอสำเร็จครั้งสุดท้ายก่อนพลาด ถึงคำขอสำเร็จครั้งถัดไป (นับแบบเผื่อไว้)
RESULT=$(awk '
  NR==1 { ok=$1 }
  { n++; if ($3 == 200) { if (bad && $2-ok > max) max=$2-ok; ok=$1; bad=0 } else { bad=1; fail++ } last=$2 }
  END { if (bad && last-ok > max) max=last-ok; printf "%d %d %d", n, fail, max }' "$TMP/probe")
read -r TOTAL FAIL DOWN_MS <<< "$RESULT"
step "ผล"
echo "ยิงทั้งหมด $TOTAL ครั้ง · ไม่สำเร็จ $FAIL ครั้ง"
echo "หยุดนานที่สุด $((DOWN_MS / 1000)).$(printf '%03d' $((DOWN_MS % 1000))) วินาที (เกณฑ์ไม่เกิน $MAX_DOWN)"
[ "$FAIL" -eq 0 ] || awk '$3 != 200 { print $3 }' "$TMP/probe" | sort | uniq -c
[ "$TOTAL" -gt 20 ] && [ "$FAIL" -lt "$TOTAL" ] || { echo "ข้อมูลไม่พอหรือไม่เคยตอบสำเร็จ — ถือว่าไม่ผ่าน" >&2; exit 1; }
[ "$DOWN_MS" -le $((MAX_DOWN * 1000)) ] || { echo "✗ เกินเกณฑ์" >&2; exit 1; }
echo "✓ ผ่าน"
