#!/usr/bin/env bash
# กู้ระบบลง "เครื่องใหม่" จากที่สำรองนอกเครื่อง แล้วจับเวลาเทียบ 4 ชม. — TOR แถว 140
#
#   sudo bash deploy/restore-new-machine.sh                      # ดูอย่างเดียว (ค่าเริ่มต้น ไม่เขียนอะไร)
#   sudo bash deploy/restore-new-machine.sh --apply              # กู้จริง: ค่าตั้ง + ฐานข้อมูล + ไฟล์แนบ
#   sudo bash deploy/restore-new-machine.sh --apply --build --start-app    # รวม build และเปิดเว็บ/API
#   ตัวเลือก: --compose-env ไฟล์ (ชุดสำรองเก่าไม่มี deploy/.env) · --replace-existing (เครื่องมีข้อมูลอยู่แล้ว)
#
# ต้นทาง: ใส่ BACKUP_* และ BACKUP_PASSPHRASE_FILE ใน /root/smartboss-restore.env (RESTORE_ENV)
#         หรือ OFFSITE_DIR=/โฟลเดอร์ (โครงเดียวกับบัคเก็ต: db/ env/ files/<ถัง>/)
# เครื่องใหม่ต้องมี: docker compose, openssl, โค้ดใน /opt/smartboss · --build ต้องมี node 22 + pnpm
# ตรวจแอป/build ทำในชื่อผู้ใช้ smartboss (systemd รันด้วยผู้ใช้นี้): สร้างก่อนและให้เป็นเจ้าของโค้ด
#   useradd --system --create-home smartboss && chown -R smartboss:smartboss /opt/smartboss
# สคริปต์นี้ไม่เปิด worker, caddy, crontab — เปิดเองตอนสลับเครื่อง (กันแจ้งเตือนซ้ำจากสองเครื่อง)
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
APPLY=0 REPLACE=0 BUILD=0 START=0 COMPOSE_ENV_SRC=
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) APPLY=1 ;;
    --replace-existing) REPLACE=1 ;;
    --build) BUILD=1 ;;
    --start-app) START=1 ;;
    --compose-env) COMPOSE_ENV_SRC=${2:?บอกไฟล์}; shift ;;
    *) echo "ไม่รู้จักตัวเลือก: $1" >&2; exit 2 ;;
  esac
  shift
done

die() { echo "✗ $*" >&2; exit 1; }
RESTORE_ENV=${RESTORE_ENV:-/root/smartboss-restore.env}
if [ -r "$RESTORE_ENV" ]; then set -a; . "$RESTORE_ENV"; set +a; fi
OFFSITE_DIR=${OFFSITE_DIR:-}
ENV_DEST=${ENV_DEST:-/etc/smartboss/smartboss.env}
COMPOSE_ENV_DEST=${COMPOSE_ENV_DEST:-$HERE/.env}
COMPOSE=${COMPOSE_FILE_PATH:-$HERE/docker-compose.yml}
SERVICES=${SERVICES:-postgres redis minio}
# ไฟล์แนบเขียนลง MinIO ของเครื่องนี้เท่านั้น — STORAGE_ENDPOINT ในค่าตั้งที่กู้มาเป็นโดเมนที่ DNS ยังชี้เครื่องเก่า
TARGET_S3_ENDPOINT=${TARGET_S3_ENDPOINT:-http://127.0.0.1:9000}
TARGET_NETWORK=${TARGET_NETWORK:-host}
REQUIRED_ROLES=${REQUIRED_ROLES:-workforce_app workforce_lookup}
[[ $TARGET_S3_ENDPOINT =~ ^http://(127\.0\.0\.1|localhost|minio)(:[0-9]+)?$ ]] || die "TARGET_S3_ENDPOINT ต้องเป็น MinIO ของเครื่องนี้"

[ "$(id -u)" = 0 ] || die "ต้องรันด้วย sudo"
for c in docker openssl curl; do command -v "$c" >/dev/null || die "ไม่มี $c"; done
docker compose version >/dev/null 2>&1 || die "ไม่มี docker compose"
[ -f "$COMPOSE" ] || die "ไม่พบ $COMPOSE"
APP_USER=${APP_USER:-smartboss}
REPO=$(cd "$HERE/.." && pwd)
if [ "$APPLY" = 1 ] && [ "${SKIP_APP_CHECKS:-0}" != 1 ]; then
  id "$APP_USER" >/dev/null 2>&1 || die "ไม่มีผู้ใช้ $APP_USER — สร้างก่อน: useradd --system --create-home $APP_USER"
  [ "$(stat -c %U "$REPO")" = "$APP_USER" ] || die "$REPO ต้องเป็นของ $APP_USER: chown -R $APP_USER:$APP_USER $REPO"
fi
if [ "$BUILD" = 1 ]; then for c in node pnpm; do command -v "$c" >/dev/null || die "--build ต้องมี $c"; done; fi
[ -s "${BACKUP_PASSPHRASE_FILE:-}" ] || die "ต้องตั้ง BACKUP_PASSPHRASE_FILE (รหัสที่จดเก็บไว้นอกเครื่อง)"
. "$HERE/offsite-lib.sh"
if [ -n "$OFFSITE_DIR" ]; then [ -d "$OFFSITE_DIR/db" ] || die "ไม่พบ $OFFSITE_DIR/db"; else offsite_check; fi

list() { if [ -n "$OFFSITE_DIR" ]; then ls -1 "$OFFSITE_DIR/$1" 2>/dev/null || true; else rc - lsf "off:$BACKUP_BUCKET/$1"; fi; }
get() { if [ -n "$OFFSITE_DIR" ]; then cat "$OFFSITE_DIR/$1"; else rc - cat "off:$BACKUP_BUCKET/$1"; fi; }
dec() { openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$BACKUP_PASSPHRASE_FILE"; }
fetch() { get "$1" | dec > "$2" || die "โหลดหรือถอดรหัส $1 ไม่สำเร็จ"; [ -s "$2" ] || die "$1 ว่างเปล่า"; }

START_ALL=$(date +%s)
LAST=$START_ALL
REPORT=()
mark() { local now; now=$(date +%s); REPORT+=("$(printf '%6d วินาที  %s' $((now - LAST)) "$1")"); LAST=$now; }

# ── เลือกชุดสำรอง: dump ล่าสุดที่มีไฟล์ role คู่กัน ──
DB_LIST=$(list db)
DUMP=
for f in $(printf '%s\n' "$DB_LIST" | grep -E '^smartboss-[0-9]{8}-[0-9]{6}\.dump\.enc$' | sort -r); do
  if grep -qx "${f%.dump.enc}.roles.sql.enc" <<< "$DB_LIST"; then DUMP=$f; break; fi
done
[ -n "$DUMP" ] || die "ไม่พบ dump ที่มีไฟล์ role คู่กันในที่สำรอง"
ROLES=${DUMP%.dump.enc}.roles.sql.enc
ENV_LIST=$(list env)
ENV_NAME=$(printf '%s\n' "$ENV_LIST" | grep -E '^env-[0-9]{8}\.enc$' | sort | tail -1 || true)
CENV_NAME=$(printf '%s\n' "$ENV_LIST" | grep -E '^compose-env-[0-9]{8}\.enc$' | sort | tail -1 || true)
[ -n "$ENV_NAME" ] || die "ไม่พบไฟล์ค่าตั้ง env-*.enc"
TS=${DUMP#smartboss-}; TS=${TS%.dump.enc}
# ชื่อไฟล์เป็นเวลาไทย เครื่องใหม่มักตั้ง UTC
AGE_MIN=$(( ($(date +%s) - $(TZ=Asia/Bangkok date -d "${TS:0:8} ${TS:9:2}:${TS:11:2}:${TS:13:2}" +%s)) / 60 ))
echo "ชุดสำรอง: $DUMP (อายุ $AGE_MIN นาที) · $ENV_NAME · ${CENV_NAME:-ไม่มี compose-env}"
[ "$(get "env/$ENV_NAME" | dec 2>/dev/null | grep -c '^DATABASE_URL=')" -ge 1 ] || die "รหัสถอดไม่ถูก หรือไฟล์ค่าตั้งเสีย"
echo "รหัสถอดใช้ได้"
if [ -n "$OFFSITE_DIR" ]; then echo "ขนาดไฟล์แนบ: $(du -sh "$OFFSITE_DIR/files" 2>/dev/null | cut -f1 || true)"; else rc - size "off:$BACKUP_BUCKET/files" || true; fi
echo "ดิสก์ว่าง: $(df -h --output=avail "$HERE" | tail -1 | tr -d ' ')"

# ── กันกู้ทับเครื่องที่ใช้งานอยู่ (ตรวจไม่ได้ = ถือว่ามีข้อมูล) ──
PROJECT=$(sed -n 's/^name: *//p' "$COMPOSE" | head -1)
[ -n "$PROJECT" ] || die "ไฟล์ compose ไม่มี name:"
if command -v systemctl >/dev/null; then
  for s in smartboss-web smartboss-api smartboss-worker; do
    ! systemctl is-active --quiet "$s" 2>/dev/null || die "$s กำลังทำงาน — นี่คือเครื่องที่ใช้งานอยู่ หยุดบริการเองก่อนถ้าตั้งใจจริง"
  done
fi
EXISTING=
CID=$(docker ps -q --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.service=postgres")
if [ -n "$CID" ]; then
  N=$(docker exec "$CID" sh -c 'psql -tAq -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select case when to_regclass('\''core.users'\'') is null then 0 else 1 end"' 2>/dev/null || echo '?')
  if [ "$N" = 1 ]; then N=$(docker exec "$CID" sh -c 'psql -tAq -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select count(*) from core.users"' 2>/dev/null || echo '?'); fi
  [ "$N" = 0 ] || EXISTING="ฐานข้อมูลโปรเจกต์ $PROJECT มีผู้ใช้ $N คน"
elif [ -n "$(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT")" ]; then
  EXISTING="มี volume ของโปรเจกต์ $PROJECT แต่ฐานไม่ได้เปิด ตรวจข้อมูลไม่ได้"
fi
for f in "$ENV_DEST" "$COMPOSE_ENV_DEST"; do [ ! -e "$f" ] || EXISTING="${EXISTING:+$EXISTING · }มี $f"; done
[ -z "$EXISTING" ] || echo "⚠ เครื่องนี้ไม่ว่าง: $EXISTING"

if [ "$APPLY" = 0 ]; then
  echo "── โหมดดูอย่างเดียว ไม่ได้เขียนอะไร · กู้จริงใส่ --apply${EXISTING:+ --replace-existing}"
  exit 0
fi
[ -z "$EXISTING" ] || [ "$REPLACE" = 1 ] || die "ไม่กู้ทับ: $EXISTING — ถ้าตั้งใจจริงใส่ --replace-existing (ฐานและค่าตั้งเดิมจะถูกเปลี่ยนชื่อเก็บไว้ ไม่ลบ)"

umask 077
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
STAMP=$(date +%Y%m%d_%H%M%S)

# ── ค่าตั้ง ──
fetch "env/$ENV_NAME" "$TMP/smartboss.env"
if [ -z "$COMPOSE_ENV_SRC" ] && [ -n "$CENV_NAME" ]; then fetch "env/$CENV_NAME" "$TMP/compose.env"; COMPOSE_ENV_SRC=$TMP/compose.env; fi
[ -n "$COMPOSE_ENV_SRC" ] || [ -f "$COMPOSE_ENV_DEST" ] || die "ชุดสำรองไม่มี deploy/.env — ส่งด้วย --compose-env"
put() { # <ต้นทาง> <ปลายทาง> <สิทธิ์>
  local dir; dir=$(dirname "$2")
  # /etc/smartboss: สิทธิ์เดียวกับ init-env.sh (งานตั้งเวลาของ smartboss ต้องอ่านได้)
  if [ ! -d "$dir" ]; then
    install -d -m 750 "$dir"
    ! getent group smartboss >/dev/null || chgrp smartboss "$dir"
  fi
  if [ -e "$2" ]; then cmp -s "$1" "$2" && return 0; cp -p "$2" "$2.before-restore-$STAMP"; fi
  install -m "$3" "$1" "$2"
}
put "$TMP/smartboss.env" "$ENV_DEST" 640
[ -z "$COMPOSE_ENV_SRC" ] || put "$COMPOSE_ENV_SRC" "$COMPOSE_ENV_DEST" 600
if getent group smartboss >/dev/null; then
  chgrp smartboss "$ENV_DEST"
  chown smartboss:smartboss "$COMPOSE_ENV_DEST" 2>/dev/null || true
fi
mark "โหลดและวางไฟล์ค่าตั้ง"

dc() { docker compose -f "$COMPOSE" --env-file "$COMPOSE_ENV_DEST" "$@"; }
# shellcheck disable=SC2086
dc up -d --wait $SERVICES
mark "เปิดบริการพื้นฐาน ($SERVICES)"

# ── ฐานข้อมูล: role ก่อน แล้วจึง dump (ห้ามใช้ --no-owner ไม่งั้นกฎแยกบริษัทเพี้ยน) ──
read -r PGUSER_ PGDB_ <<< "$(dc exec -T postgres sh -c 'echo $POSTGRES_USER $POSTGRES_DB')"
sql() { dc exec -T postgres psql -qtA -v ON_ERROR_STOP=1 -U "$PGUSER_" "$@"; }
fetch "db/$ROLES" "$TMP/roles.sql"
fetch "db/$DUMP" "$TMP/db.dump"
[ "$(head -c 5 "$TMP/db.dump")" = PGDMP ] || die "ไฟล์ dump เสีย"
mark "โหลดและถอดรหัสฐานข้อมูล ($(du -h "$TMP/db.dump" | cut -f1))"
dc exec -T postgres psql -q -U "$PGUSER_" -d postgres < "$TMP/roles.sql" >"$TMP/roles.log" 2>&1 || true
grep -E 'ERROR' "$TMP/roles.log" | grep -v 'already exists' && die "สร้าง role มี error" || true
for r in $REQUIRED_ROLES; do
  [ "$(sql -d postgres -c "select count(*) from pg_roles where rolname = '$r'")" = 1 ] || die "ไม่มี role $r หลังโหลดไฟล์ role"
done
# volume เดิมเก็บรหัสเก่าไว้ (POSTGRES_PASSWORD มีผลแค่ครั้งแรก) — ตั้งให้ตรงกับ deploy/.env ที่กู้มา
PW=$(set -a; . "$COMPOSE_ENV_DEST"; printf '%s' "${POSTGRES_PASSWORD:-}")
[ -z "$PW" ] || printf 'alter role "%s" password %s;\n' "$PGUSER_" "'${PW//\'/\'\'}'" | dc exec -T postgres psql -q -v ON_ERROR_STOP=1 -U "$PGUSER_" -d postgres
if [ "$(sql -d "$PGDB_" -c "select count(*) from pg_tables where schemaname not in ('pg_catalog','information_schema')")" != 0 ]; then
  OLD=${PGDB_}_old_$STAMP
  sql -d postgres -c "alter database \"$PGDB_\" with allow_connections false" \
    -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$PGDB_'" \
    -c "alter database \"$PGDB_\" rename to \"$OLD\"" -c "create database \"$PGDB_\" template template0" >/dev/null
  echo "ฐานเดิมเก็บไว้ชื่อ $OLD (ปิดการต่อไว้ ลบเองเมื่อแน่ใจ)"
fi
dc exec -T postgres pg_restore --exit-on-error -U "$PGUSER_" -d "$PGDB_" < "$TMP/db.dump" || die "pg_restore ล้ม"
read -r USERS ORGS <<< "$(sql -F ' ' -d "$PGDB_" -c 'select (select count(*) from core.users), (select count(*) from core.organizations)')"
POLICIES=$(sql -d "$PGDB_" -c 'select count(*) from pg_policies')
echo "users=$USERS orgs=$ORGS rls_policies=$POLICIES"
[ "$USERS" -gt 0 ] && [ "$ORGS" -gt 0 ] && [ "$POLICIES" -gt 0 ] || die "ข้อมูลที่กู้ไม่ครบ"
mark "กู้ฐานข้อมูลและตรวจ"

# ── ไฟล์แนบ → MinIO ของเครื่องนี้ ──
set -a; . "$COMPOSE_ENV_DEST"; set +a
: "${MINIO_ROOT_USER:?ไม่มี MINIO_ROOT_USER}" "${MINIO_ROOT_PASSWORD:?ไม่มี MINIO_ROOT_PASSWORD}"
export RCLONE_CONFIG_DST_TYPE=s3 RCLONE_CONFIG_DST_PROVIDER=Minio RCLONE_CONFIG_DST_FORCE_PATH_STYLE=true
export RCLONE_CONFIG_DST_ENDPOINT="$TARGET_S3_ENDPOINT" RCLONE_CONFIG_DST_ACCESS_KEY_ID="$MINIO_ROOT_USER" RCLONE_CONFIG_DST_SECRET_ACCESS_KEY="$MINIO_ROOT_PASSWORD"
export MC_HOST_t="http://$MINIO_ROOT_USER:$MINIO_ROOT_PASSWORD@${TARGET_S3_ENDPOINT#http://}"
mc() { docker run --rm --network "$TARGET_NETWORK" -e MC_HOST_t minio/mc "$@"; }
BUCKETS=$( (set -a; . "$TMP/smartboss.env"; printf '%s\n' "${STORAGE_BUCKET:-}" "${S3_BUCKET:-}") | sed '/^$/d' | sort -u)
for B in $BUCKETS; do
  mc mb --ignore-existing "t/$B" >/dev/null
  mc anonymous set none "t/$B" >/dev/null
  # กู้ทับของเดิม: ไฟล์ที่ถูกเขียนทับย้ายไปถัง <ชื่อ>-replaced ก่อน
  EXTRA=()
  if [ -n "$EXISTING" ]; then mc mb --ignore-existing "t/$B-replaced" >/dev/null; EXTRA=(--backup-dir "dst:$B-replaced/$STAMP"); fi
  if [ -n "$OFFSITE_DIR" ]; then
    [ -d "$OFFSITE_DIR/files/$B" ] || { echo "⚠ ที่สำรองไม่มีไฟล์ของถัง $B"; continue; }
    RCLONE_NETWORK=$TARGET_NETWORK rc "$OFFSITE_DIR/files/$B" copy /src "dst:$B" "${EXTRA[@]}"
    RCLONE_NETWORK=$TARGET_NETWORK rc "$OFFSITE_DIR/files/$B" check /src "dst:$B" --one-way --size-only || die "ไฟล์ถัง $B ไม่ครบ"
  else
    RCLONE_NETWORK=$TARGET_NETWORK rc - copy "off:$BACKUP_BUCKET/files/$B" "dst:$B" "${EXTRA[@]}"
    RCLONE_NETWORK=$TARGET_NETWORK rc - check "off:$BACKUP_BUCKET/files/$B" "dst:$B" --one-way --size-only || die "ไฟล์ถัง $B ไม่ครบ"
  fi
done
mark "กู้ไฟล์แนบ"

# ── โค้ด โครงสร้างฐาน และเปิดเว็บ ──
CHECKS_OK=1
if [ "${SKIP_APP_CHECKS:-0}" != 1 ]; then
  # รันในชื่อผู้ใช้ของบริการ — ถ้าสร้างด้วย root ใต้ umask 077 บริการจะอ่านโค้ดตัวเองไม่ได้
  APP_HOME=$(getent passwd "$APP_USER" | cut -d: -f6)
  as_app() {
    runuser -u "$APP_USER" -- env HOME="$APP_HOME" bash -c 'set -euo pipefail; umask 022; cd "$1"; set -a; . "$2"; set +a; eval "$3"' _ "$REPO" "$ENV_DEST" "$1"
  }
  if [ "$BUILD" = 1 ]; then
    as_app 'pnpm install --frozen-lockfile && pnpm db:generate && NODE_OPTIONS=--max-old-space-size=3072 pnpm turbo run build'
    mark "ติดตั้งและ build"
  fi
  if [ -d "$REPO/node_modules" ] && command -v pnpm >/dev/null; then
    as_app 'export DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}"; pnpm --filter @smartboss/database exec prisma migrate status && pnpm wf:migrate --verify' || die "migration ไม่ตรงกับโค้ด (เช็กรุ่นโค้ด หรือรัน pnpm db:deploy && pnpm wf:migrate)"
    mark "ตรวจ migration"
  else
    echo "⚠ ยังไม่ได้ติดตั้ง dependency — ข้ามการตรวจ migration"; CHECKS_OK=0
  fi
  if [ "$START" = 1 ]; then
    for u in web api; do [ -f "/etc/systemd/system/smartboss-$u.service" ] || install -m 644 "$HERE/systemd/smartboss-$u.service" /etc/systemd/system/; done
    systemctl daemon-reload
    systemctl start smartboss-web smartboss-api
  fi
  OK=0
  for _ in $(seq 1 60); do
    if curl -fsS -m 5 -o /dev/null http://127.0.0.1:3000/login 2>/dev/null &&
      [[ $(curl -fsS -m 5 http://127.0.0.1:4100/api/workforce/v1/health/ready 2>/dev/null || true) == '{"status":"ok"'* ]]; then OK=1; break; fi
    [ "$START" = 1 ] || break
    sleep 2
  done
  if [ "$OK" = 1 ]; then mark "health check"; else echo "⚠ เว็บ/API ยังไม่ผ่าน health check"; CHECKS_OK=0; [ "$START" = 0 ] || die "เปิดแล้วไม่ผ่าน health check"; fi
fi

TOTAL=$(( $(date +%s) - START_ALL ))
echo "── เวลาแต่ละขั้น"; printf '%s\n' "${REPORT[@]}"
echo "รวม $TOTAL วินาที (เกณฑ์ ≤ 14400) · ข้อมูลย้อนหลัง $AGE_MIN นาทีก่อนเริ่ม"
[ "$TOTAL" -le 14400 ] || die "เกิน 4 ชั่วโมง"
cat <<'MSG'
── เหลือทำเองตอนสลับเครื่อง (เครื่องเก่าต้องปิดแล้ว)
  1) เปลี่ยน DNS 4 ชื่อ มาเครื่องนี้  2) docker compose -f deploy/docker-compose.yml up -d caddy
  3) systemctl enable --now smartboss-web smartboss-api smartboss-gateway smartboss-worker
  4) crontab ของ smartboss และ /etc/cron.d/smartboss-root  5) ลองเข้าสู่ระบบ เปิดรูปแนบ และสแกนลงเวลา
  ไฟล์ที่ชุดสำรองไม่มี ต้องวางเอง: /etc/smartboss/google-ads-service-account.json (ถ้าใช้) และ BACKUP_PASSPHRASE_FILE
MSG
[ "$CHECKS_OK" = 1 ] || { echo "⚠ กู้ข้อมูลครบ แต่ยังตรวจแอปไม่ครบ — ยังไม่นับว่าผ่าน" >&2; exit 3; }
echo "✓ กู้สำเร็จ"
