#!/usr/bin/env bash
# ซ้อมสำรองและกู้ทั้งวงจรบนเครื่องทดสอบ — TOR แถว 139, 140, 141
# เปิด PostgreSQL 18 กับ MinIO ชั่วคราว แล้วเรียกสคริปต์จริงทุกตัว (backup, incremental, offsite, restore-drill)
#
#   sudo bash deploy/rehearse-backup-local.sh
#   sudo ROWS=2000000 bash deploy/rehearse-backup-local.sh   # ใส่ข้อมูลมากขึ้นเพื่อดูเวลากู้
#   sudo KEEP=1 bash deploy/rehearse-backup-local.sh         # ไม่ลบของซ้อม
#
# ไม่ยอมรันถ้ามี /etc/smartboss (= เครื่องจริง) และไม่มีทางข้าม · ลบเฉพาะคอนเทนเนอร์และโฟลเดอร์ที่ตัวเองสร้าง
# พิสูจน์ได้: สคริปต์ทำงานครบวงจรและข้อมูลกลับมาตรงทุกแถว
# พิสูจน์ไม่ได้: เวลากู้ของข้อมูลจริง และการอยู่คนละ Region (ต้องมีที่เก็บจริงของผู้ให้บริการ)
set -euo pipefail

[ ! -e /etc/smartboss ] || { echo "เครื่องนี้มี /etc/smartboss = เครื่องจริง — ไม่รัน" >&2; exit 1; }
[ "$(id -u)" = 0 ] || { echo "ต้องรันด้วย sudo (ไฟล์สำรองเป็นของ root)" >&2; exit 1; }
for c in docker openssl curl flock; do command -v "$c" >/dev/null || { echo "ไม่มี $c" >&2; exit 1; }; done
[ -z "$(docker ps -aq --filter label=com.docker.compose.project=smartboss)" ] \
  || { echo "มีคอนเทนเนอร์ของระบบจริง (โปรเจกต์ smartboss) อยู่ — ไม่รัน" >&2; exit 1; }

HERE=$(cd "$(dirname "$0")" && pwd)
ROWS=${ROWS:-200000}
[[ $ROWS =~ ^[0-9]+$ ]] || { echo "ROWS ต้องเป็นตัวเลข" >&2; exit 1; }
P=smartboss-rehearse-$$
WORK=$(mktemp -d "/var/tmp/$P.XXXX")
chmod 700 "$WORK"
export ENV_FILE=$WORK/env
YML=$WORK/compose.yml
dc() { docker compose -f "$YML" "$@"; }
cleanup() {
  if [ -n "${KEEP:-}" ]; then echo "เก็บไว้ที่ $WORK · ลบเอง: docker ps -aq --filter name=$P | xargs docker rm -fv; rm -rf $WORK"; return; fi
  docker ps -aq --filter "name=^$P-fresh" | xargs -r docker rm -fv >/dev/null || true
  [ ! -f "$WORK/new/compose.yml" ] || docker compose -f "$WORK/new/compose.yml" down -v >/dev/null 2>&1 || true
  [ ! -f "$YML" ] || dc down -v >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT
step() { printf '\n── %s\n' "$*"; }
die() { echo "✗ $*" >&2; exit 1; }

mkdir "$WORK/backups"
# แทน deploy/.env ของเครื่องต้นทาง (backup-offsite.sh เก็บไปด้วย)
printf '%s\n' MINIO_ROOT_USER=rehearse MINIO_ROOT_PASSWORD=rehearse-secret > "$WORK/.env"
openssl rand -hex 32 > "$WORK/backup.pass"
cat > "$YML" <<YML_END
name: $P
services:
  postgres:
    image: ${POSTGRES_IMAGE:-postgres:18}
    environment: { POSTGRES_USER: smartboss, POSTGRES_DB: smartboss, POSTGRES_PASSWORD: rehearse, TZ: Asia/Bangkok }
    volumes: ["pg:/var/lib/postgresql", "$WORK/backups:/backups"]
    healthcheck: { test: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "smartboss"], interval: 2s, retries: 60 }
  minio:
    image: minio/minio:latest
    command: ["server", "/data"]
    environment: { MINIO_ROOT_USER: rehearse, MINIO_ROOT_PASSWORD: rehearse-secret }
    volumes: ["minio:/data"]
volumes: { pg: {}, minio: {} }
YML_END
cat > "$ENV_FILE" <<ENV_END
DATABASE_URL=postgresql://smartboss:rehearse@127.0.0.1:5432/smartboss?sslmode=disable
COMPOSE_FILE_PATH=$YML
OUT_DIR=$WORK/backups
INCR_DIR=$WORK/backups/incr
BACKUP_BUCKET=offsite
BACKUP_ENDPOINT=http://minio:9000
BACKUP_ACCESS_KEY_ID=rehearse
BACKUP_SECRET_ACCESS_KEY=rehearse-secret
BACKUP_PASSPHRASE_FILE=$WORK/backup.pass
RCLONE_NETWORK=${P}_default
STORAGE_BUCKET=smartboss
STORAGE_ENDPOINT=http://minio:9000
STORAGE_ACCESS_KEY_ID=rehearse
STORAGE_SECRET_ACCESS_KEY=rehearse-secret
ENV_END

step "เปิด PostgreSQL 18 และ MinIO ชั่วคราว"
dc up -d --wait postgres
dc up -d minio
for i in $(seq 1 30); do
  if dc exec -T minio mc alias set l http://127.0.0.1:9000 rehearse rehearse-secret >/dev/null 2>&1; then break; fi
  [ "$i" != 30 ] || die "MinIO ไม่ขึ้น"; sleep 2
done
dc exec -T minio mc mb l/offsite l/smartboss
echo "ไฟล์แนบทดสอบ" | dc exec -T minio mc pipe l/smartboss/a/file.txt

q() { dc exec -T postgres psql -qtA -v ON_ERROR_STOP=1 -U smartboss -d smartboss "$@"; }
# โครงย่อของตารางที่ restore-drill นับ + role และกฎ RLS แบบเดียวกับของจริง
q <<SQL
CREATE ROLE workforce_app NOLOGIN NOBYPASSRLS;
CREATE SCHEMA core;
CREATE TABLE core.organizations (id int PRIMARY KEY, name text);
CREATE TABLE core.users (id int PRIMARY KEY, org_id int REFERENCES core.organizations, name text);
CREATE TABLE core.audit_logs (id bigserial PRIMARY KEY, user_id int REFERENCES core.users, detail text);
ALTER TABLE core.users ENABLE ROW LEVEL SECURITY;
CREATE POLICY by_org ON core.users TO workforce_app USING (org_id = current_setting('app.org', true)::int);
GRANT USAGE ON SCHEMA core TO workforce_app;
GRANT SELECT ON core.users TO workforce_app;
INSERT INTO core.organizations SELECT g, 'บริษัท ' || g FROM generate_series(1, 20) g;
INSERT INTO core.users SELECT g, g % 20 + 1, 'พนักงาน ' || g FROM generate_series(1, 1000) g;
INSERT INTO core.audit_logs (user_id, detail) SELECT g % 1000 + 1, md5(g::text) || md5((g * 7)::text) FROM generate_series(1, $ROWS) g;
SQL
more() { q -c "INSERT INTO core.audit_logs (user_id, detail) SELECT g % 1000 + 1, '$1' || g FROM generate_series(1, 2000) g" -c "UPDATE core.users SET name = name || '$1' WHERE id <= 50"; }
# ลายนิ้วมือข้อมูล: จำนวนแถว + ผลรวมแฮชทุกแถว + กฎ RLS ที่ผูกกับ role
FP="SELECT (SELECT count(*) || ':' || sum(hashtextextended(a::text, 0)) FROM core.audit_logs a) || '/' || (SELECT count(*) || ':' || sum(hashtextextended(u::text, 0)) FROM core.users u) || '/' || (SELECT count(*) FROM core.organizations) || '/' || (SELECT count(*) FROM pg_policies WHERE roles = '{workforce_app}')"
off() { ( set -a; . "$ENV_FILE"; set +a; . "$HERE/offsite-lib.sh"; offsite_check; rc "$@" ); }
# fetch <ชื่อบนที่เก็บ> <ไฟล์ปลายทาง> — โหลดแล้วถอดรหัส
fetch() { off - cat "off:offsite/$1" | openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$WORK/backup.pass" -out "$2"; }
# fresh <ชื่อ> [docker args...] — เครื่องฐานข้อมูลใหม่ที่ไม่เกี่ยวกับตัวเดิม
fresh() {
  local name=$P-fresh-$1; shift
  docker run -d --name "$name" -e POSTGRES_USER=smartboss -e POSTGRES_DB=smartboss -e POSTGRES_PASSWORD=x "$@" postgres:18 >/dev/null
  for _ in $(seq 1 150); do
    if docker exec "$name" pg_isready -q -h 127.0.0.1 -U smartboss; then return 0; fi
    sleep 2
  done
  docker logs --tail 30 "$name" >&2; return 1
}
fq() { docker exec -i "$P-fresh-$1" psql -qtA -v ON_ERROR_STOP=1 -U smartboss -d smartboss -c "$2"; }

step "1) ตรวจที่เก็บปลายทาง (setup-backup-bucket.sh)"
bash "$HERE/setup-backup-bucket.sh"

step "2) สำรองทุกคืน + ซ้อมกู้ (backup.sh, restore-drill.sh)"
bash "$HERE/backup.sh"
bash "$HERE/restore-drill.sh"

step "3) สำรองแบบเพิ่ม: เต็ม → เพิ่ม → เพิ่ม (backup-incremental.sh)"
# ชุดเก่าปลอมไว้พิสูจน์การลบของหมดอายุ: 20200101 ต้องหาย 20200108 (ชุดเต็มล่าสุดที่เกินเกณฑ์) ต้องอยู่
mkdir -p "$WORK/backups/incr/20200101-000000-full" "$WORK/backups/incr/20200102-000000-incr" "$WORK/backups/incr/20200108-000000-full"
bash "$HERE/backup-incremental.sh" full
for n in ก ข; do
  more "$n"; sleep 1
  T0=$(date +%s); bash "$HERE/backup-incremental.sh" incr; echo "ใช้ $(( $(date +%s) - T0 )) วินาที"
done
ls -1 "$WORK/backups/incr"
[ "$(find "$WORK/backups/incr" -maxdepth 1 -name '2*-incr' | wc -l)" = 2 ] || die "ต้องได้ชุด incr 2 ชุด (อาจถอยไปทำชุดเต็ม หรือลบของเก่าไม่ถูก)"
[ ! -e "$WORK/backups/incr/20200101-000000-full" ] && [ -e "$WORK/backups/incr/20200108-000000-full" ] || die "ลบของหมดอายุไม่ถูกชุด"
WANT=$(q -c "$FP")

step "4) กู้จากชุดเพิ่มที่โหลดกลับมาจากที่เก็บนอกเครื่อง แล้วเปิดเป็นเครื่องใหม่"
T0=$(date +%s)
mkdir "$WORK/backups/dl"
N=0
for f in $(off - lsf off:offsite/incr); do
  fetch "incr/$f" "$WORK/one.tar.gz"; tar -C "$WORK/backups/dl" -xzf "$WORK/one.tar.gz"; N=$((N + 1))
done
rm -f "$WORK/one.tar.gz"
[ "$N" = 3 ] || die "นอกเครื่องต้องมี 3 ชุด แต่มี $N"
INCR_DIR=$WORK/backups/dl INCR_INNER=/backups/dl bash "$HERE/backup-incremental.sh" restore /backups/restored
fresh incr -e PGDATA=/restored -v "$WORK/backups/restored:/restored"
GOT=$(fq incr "$FP")
T_INCR=$(( $(date +%s) - T0 ))
[ "$GOT" = "$WANT" ] || die "ข้อมูลที่กู้จากชุดเพิ่มไม่ตรง: ต้องได้ $WANT ได้ $GOT"
echo "✓ ตรงทุกแถว ใช้ $T_INCR วินาที"

step "5) สำรองรายชั่วโมงออกนอกเครื่อง แล้วกู้ลงเครื่องใหม่ (backup-offsite.sh)"
bash "$HERE/backup-offsite.sh"
WANT=$(q -c "$FP")
T0=$(date +%s)
LATEST=$(off - lsf off:offsite/db | grep '\.dump\.enc$' | sort | tail -1)
fetch "db/$LATEST" "$WORK/db.dump"
fetch "db/${LATEST%.dump.enc}.roles.sql.enc" "$WORK/roles.sql"
fresh dump
# role smartboss มีอยู่แล้วในเครื่องใหม่ จึงยอมให้คำสั่งนั้น error ได้ — ผลจริงตัดสินที่ pg_restore กับลายนิ้วมือ
docker exec -i "$P-fresh-dump" psql -q -U smartboss -d smartboss < "$WORK/roles.sql" || true
docker exec -i "$P-fresh-dump" pg_restore --exit-on-error -U smartboss -d smartboss < "$WORK/db.dump"
GOT=$(fq dump "$FP")
T_DUMP=$(( $(date +%s) - T0 ))
[ "$GOT" = "$WANT" ] || die "ข้อมูลที่กู้จาก dump ไม่ตรง: ต้องได้ $WANT ได้ $GOT"
[ "$(off - cat off:offsite/files/smartboss/a/file.txt)" = "ไฟล์แนบทดสอบ" ] || die "ไฟล์แนบบนที่เก็บไม่ตรง"
echo "✓ ตรงทุกแถว ใช้ $T_DUMP วินาที"

step "6) กู้ลงเครื่องใหม่จากที่เก็บแบบโฟลเดอร์ (restore-new-machine.sh)"
OFF_DIR=$WORK/offsite-dir
for f in $(off - lsf -R --files-only off:offsite); do mkdir -p "$OFF_DIR/$(dirname "$f")"; off - cat "off:offsite/$f" > "$OFF_DIR/$f"; done
mkdir "$WORK/new"
cat > "$WORK/new/compose.yml" <<YML_END
name: $P-new
services:
  postgres:
    image: ${POSTGRES_IMAGE:-postgres:18}
    environment: { POSTGRES_USER: smartboss, POSTGRES_DB: smartboss, POSTGRES_PASSWORD: rehearse, TZ: Asia/Bangkok }
    volumes: ["pgdata:/var/lib/postgresql"]
    healthcheck: { test: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "smartboss"], interval: 2s, retries: 60 }
  minio:
    image: minio/minio:latest
    command: ["server", "/data"]
    environment: { MINIO_ROOT_USER: "\${MINIO_ROOT_USER}", MINIO_ROOT_PASSWORD: "\${MINIO_ROOT_PASSWORD}" }
    volumes: ["miniodata:/data"]
    healthcheck: { test: ["CMD", "mc", "ready", "local"], interval: 2s, retries: 60 }
volumes: { pgdata: {}, miniodata: {} }
YML_END
restore() {
  OFFSITE_DIR=$OFF_DIR RESTORE_ENV=/dev/null BACKUP_PASSPHRASE_FILE=$WORK/backup.pass \
  ENV_DEST=$WORK/new/smartboss.env COMPOSE_ENV_DEST=$WORK/new/.env COMPOSE_FILE_PATH=$WORK/new/compose.yml \
  SERVICES="postgres minio" TARGET_NETWORK=$P-new_default TARGET_S3_ENDPOINT=http://minio:9000 \
  REQUIRED_ROLES=workforce_app SKIP_APP_CHECKS=1 bash "$HERE/restore-new-machine.sh" "$@"
}
restore
[ ! -e "$WORK/new/smartboss.env" ] || die "โหมดดูอย่างเดียวต้องไม่เขียนอะไร"
T0=$(date +%s)
restore --apply
T_NEW=$(( $(date +%s) - T0 ))
NEWPG=$(docker compose -f "$WORK/new/compose.yml" ps -q postgres)
GOT=$(docker exec "$NEWPG" psql -qtA -v ON_ERROR_STOP=1 -U smartboss -d smartboss -c "$FP")
[ "$GOT" = "$WANT" ] || die "ข้อมูลบนเครื่องใหม่ไม่ตรง: ต้องได้ $WANT ได้ $GOT"
if restore --apply >"$WORK/refuse.log" 2>&1; then die "ต้องไม่ยอมกู้ทับฐานที่มีข้อมูล"; fi
grep -q -- '--replace-existing' "$WORK/refuse.log" || { cat "$WORK/refuse.log"; die "ปฏิเสธด้วยเหตุอื่น"; }
restore --apply --replace-existing
[ "$(docker exec "$NEWPG" psql -qtA -U smartboss -d postgres -c "SELECT count(*) FROM pg_database WHERE datname LIKE 'smartboss_old_%'")" = 1 ] || die "ฐานเดิมต้องถูกเปลี่ยนชื่อเก็บไว้"
echo "✓ เครื่องใหม่ตรงทุกแถว ไม่กู้ทับโดยไม่สั่ง และฐานเดิมยังอยู่"

step "สรุป (audit_logs ตั้งต้น $ROWS แถว)"
echo "กู้ลงเครื่องใหม่    $T_NEW วินาที"
echo "กู้จากชุดเพิ่ม     $T_INCR วินาที"
echo "กู้จาก dump เต็ม   $T_DUMP วินาที"
echo "✓ ซ้อมผ่านทุกขั้น"
