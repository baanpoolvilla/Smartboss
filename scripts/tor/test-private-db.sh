#!/usr/bin/env bash
# TOR แถว 130 — พิสูจน์ deploy/extras/compose.private-db.yml: คนนอกวงต่อฐานไม่ได้ โปรเซสบนเครื่องต่อผ่าน 127.0.0.1 ได้
#   bash scripts/tor/test-private-db.sh
# ใช้โปรเจกต์ compose พอร์ต และ volume ชั่วคราวของตัวเอง · ลบเฉพาะของที่สร้าง · ไม่แตะโปรเจกต์ smartboss
set -euo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)
P=sbpdb-$$
PORT=${PDB_PORT:-$((20000 + RANDOM % 20000))}
command -v docker >/dev/null || { echo "ไม่มี docker — ติดตั้ง Docker Engine ใน WSL ก่อน" >&2; exit 2; }
docker info >/dev/null 2>&1 || { echo "docker daemon ยังไม่ทำงาน" >&2; exit 2; }
V=$(docker compose version --short 2>/dev/null | sed 's/^v//') || { echo "ไม่มี docker compose" >&2; exit 2; }
# !override ต้องใช้ compose 2.24.4 ขึ้นไป
[ "$(printf '%s\n' 2.24.4 "$V" | sort -V | head -1)" = 2.24.4 ] || { echo "docker compose $V เก่าเกินไป (ต้อง ≥ 2.24.4)" >&2; exit 2; }
if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then echo "พอร์ต $PORT ถูกใช้อยู่ — ตั้ง PDB_PORT ใหม่" >&2; exit 2; fi
[ -z "$(docker ps -aq --filter "label=com.docker.compose.project=$P")" ] || { echo "มีโปรเจกต์ $P อยู่แล้ว" >&2; exit 2; }

TMP=$(mktemp -d)
OUTSIDE=$P-outside
CREATED_NET=0
cat > "$TMP/override.yml" <<YML
services:
  postgres:
    ports: !override ["127.0.0.1:$PORT:5432"]
    volumes: !override ["pg:/var/lib/postgresql"]
volumes: { pg: {} }
YML
printf '%s\n' POSTGRES_USER=smartboss POSTGRES_DB=smartboss POSTGRES_PASSWORD=pdbtest MINIO_ROOT_USER=x MINIO_ROOT_PASSWORD=x \
  APP_DOMAIN=a.test DEVICE_DOMAIN=d.test FILES_DOMAIN=f.test ACME_EMAIL=a@example.com > "$TMP/env"
dc() { env -u POSTGRES_USER -u POSTGRES_DB -u POSTGRES_PASSWORD docker compose -p "$P" --env-file "$TMP/env" \
  -f "$REPO/deploy/docker-compose.yml" -f "$REPO/deploy/extras/compose.private-db.yml" -f "$TMP/override.yml" "$@"; }
cleanup() {
  dc down -v >/dev/null 2>&1 || true
  [ "$CREATED_NET" = 0 ] || docker network rm "$OUTSIDE" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

FAIL=0
ok() { echo "  ผ่าน   $*"; }
no() { echo "  ไม่ผ่าน $*"; FAIL=1; }
must() { local m=$1; shift; if "$@" >/dev/null 2>&1; then ok "$m"; else no "$m"; fi; }
mustnot() { local m=$1; shift; if "$@" >/dev/null 2>&1; then no "$m (ต่อได้)"; else ok "$m"; fi; }

dc up -d --wait postgres
CID=$(dc ps -q postgres)
NETS=$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$CID")
must "อยู่ network ${P}_dbprivate อย่างเดียว ($NETS)" test "$NETS" = "${P}_dbprivate "
IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$CID")
BIND=$(docker port "$CID" 5432/tcp)
must "เผยพอร์ตแค่ 127.0.0.1 ($BIND)" test "$BIND" = "127.0.0.1:$PORT"

docker network create "$OUTSIDE" >/dev/null; CREATED_NET=1
# probe <network> <host> <port> : ต่อ TCP จากคอนเทนเนอร์ใน network นั้น
probe() { docker run --rm --network "$1" --add-host hostgw:host-gateway postgres:18 timeout 5 bash -c ">/dev/tcp/$2/$3"; }

echo "── ตัวควบคุม (ต้องต่อได้ ไม่งั้นผลด้านลบเชื่อไม่ได้)"
must "คอนเทนเนอร์ในวงเดียวกัน → postgres:5432" probe "${P}_dbprivate" postgres 5432
if command -v psql >/dev/null; then
  must "psql บนเครื่อง → 127.0.0.1:$PORT" env PGPASSWORD=pdbtest psql -h 127.0.0.1 -p "$PORT" -U smartboss -d smartboss -tAc 'select 1'
else
  must "เครื่อง → TCP 127.0.0.1:$PORT (ไม่มี psql)" timeout 5 bash -c ">/dev/tcp/127.0.0.1/$PORT"
fi
must "คอนเทนเนอร์นอกวงออกเครือข่ายได้ (ตัวเครื่องมือทดสอบใช้ได้)" docker run --rm --network "$OUTSIDE" postgres:18 getent hosts localhost

echo "── จากนอกวง (ต้องต่อไม่ได้)"
mustnot "นอกวง → ชื่อ postgres" probe "$OUTSIDE" postgres 5432
mustnot "นอกวง → IP คอนเทนเนอร์ $IP:5432" probe "$OUTSIDE" "$IP" 5432
mustnot "นอกวง → เครื่องแม่ (host-gateway):$PORT" probe "$OUTSIDE" hostgw "$PORT"
for H in $(hostname -I 2>/dev/null || true); do
  [[ $H =~ ^[0-9.]+$ ]] || continue
  mustnot "IP ของเครื่อง $H:$PORT" timeout 5 bash -c ">/dev/tcp/$H/$PORT"
done
echo "หมายเหตุ: เครื่องแม่เองยังต่อ IP คอนเทนเนอร์ได้ (ปกติของ Docker) และยังไม่ได้ลองจากเครื่องอื่นในวง LAN"

[ "$FAIL" = 0 ] && echo "✓ ผ่าน" || { echo "✗ ไม่ผ่าน" >&2; exit 1; }
