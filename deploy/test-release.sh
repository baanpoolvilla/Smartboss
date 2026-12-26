#!/usr/bin/env bash
# ทดสอบ release.sh ในโฟลเดอร์ชั่วคราวด้วยคำสั่งปลอม (pnpm, sudo, systemctl, curl, psql) — ไม่แตะเครื่องจริง
#   bash deploy/test-release.sh
set -u
SRC=$(cd "$(dirname "$0")/.." && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
FAILS=0
check() { if eval "$2"; then echo "  ok  $1"; else echo "  FAIL $1"; FAILS=$((FAILS+1)); fi; }

mkdir -p "$T/bin" "$T/repo/deploy" "$T/repo/apps/web/node_modules/next/dist/bin" "$T/repo/apps/workforce-api/dist" "$T/repo/packages"
cp "$SRC/deploy/release.sh" "$SRC/deploy/rollback.sh" "$SRC/deploy/web-slots.sh" "$SRC/deploy/smartboss.crontab" "$T/repo/deploy/"
echo 'DATABASE_URL=x' > "$T/env"
# next start ปลอมของขั้นลองเปิด — แค่ค้างไว้ และจดว่าเปิดช่องไหน
cat > "$T/repo/apps/web/node_modules/next/dist/bin/next" <<'JS'
require("fs").writeFileSync(process.env.STUB + "/preflight", process.env.NEXT_DIST_DIR + " " + process.env.SMARTBOSS_PREFLIGHT);
setInterval(() => {}, 1000);
JS

cat > "$T/bin/pnpm" <<'EOS'
#!/usr/bin/env bash
case "$*" in
  *"--filter=@smartboss/web"*)
    n=$(($(cat "$STUB/n" 2>/dev/null || echo 0) + 1)); echo "$n" > "$STUB/n"
    d=apps/web/$NEXT_DIST_DIR
    [ "${FAIL:-}" = build ] && exit 1
    mkdir -p "$d/static/chunks" "$d/static/$n" "$d/server" "$d/types" "$d/cache"
    echo "$n" > "$d/BUILD_ID"
    echo m > "$d/static/$n/_buildManifest.js"
    echo "js$n" > "$d/static/chunks/c$n.js" ;;
  *"turbo run build"*) [ "${FAIL:-}" = rollback ] && exit 1; echo "new-dist" > apps/workforce-api/dist/main.js ;;
esac
exit 0
EOS
cat > "$T/bin/sudo" <<'EOS'
#!/usr/bin/env bash
[ "${FAIL:-}" = sudo ] && exit 1
# "รีสตาร์ต": โปรเซสเว็บปลอมอ่านไฟล์ชี้ตอนนี้
cat apps/web/.next-current 2>/dev/null > "$STUB/live" || echo .next > "$STUB/live"
[ -s "$STUB/live" ] || echo .next > "$STUB/live"
echo restart >> "$STUB/restarts"
EOS
cat > "$T/bin/curl" <<'EOS'
#!/usr/bin/env bash
url=; for a in "$@"; do case "$a" in http*) url=$a ;; esac; done
port=${url#http://127.0.0.1:}; port=${port%%/*}; path=${url#http://127.0.0.1:$port}
if [ "$port" = 3000 ]; then slot=$(tr -d '\r\n' < "$STUB/live"); else slot=$(cut -d' ' -f1 "$STUB/preflight" 2>/dev/null) || exit 7; fi
d=apps/web/$slot; [ -d apps/web ] || d=$slot
[ -d "$d" ] || d=$slot
[ -f "$d/BUILD_ID" ] || exit 7
new=$(cat "$STUB/n" 2>/dev/null)
# สัญญาณหยุดมาระหว่างรอเว็บหลังสลับ (กด Ctrl-C / SSH หลุด)
if [ "${FAIL:-}" = interrupt ] && [ "$port" = 3000 ]; then kill -TERM "$(cat "$STUB/pid")"; exit 22; fi
[ "${FAIL:-}" = preflight ] && [ "$port" != 3000 ] && exit 22
[ "${FAIL:-}" = health ] && [ "$port" = 3000 ] && [ "$(cat "$d/BUILD_ID")" = "$new" ] && exit 22
case "$path" in
  /login) echo "<script src=\"/_next/static/chunks/c$(cat "$d/BUILD_ID").js\"></script>" ;;
  /_next/*) [ -f "$d/${path#/_next/}" ] ;;
esac
EOS
printf '#!/usr/bin/env bash\ncase "$1" in is-active) echo active ;; show) echo 0 ;; esac\n' > "$T/bin/systemctl"
printf '#!/usr/bin/env bash\nexit 0\n' > "$T/bin/psql"
printf '#!/usr/bin/env bash\nexit 0\n' > "$T/bin/crontab"
# git ปลอม: pull เปลี่ยน HEAD
cat > "$T/bin/git" <<'EOS'
#!/usr/bin/env bash
case "$1" in
  rev-parse) cat "$STUB/head" ;;
  pull) [ ! -f "$STUB/incoming" ] || mv "$STUB/incoming" "$STUB/head" ;;
  checkout) echo "$3" > "$STUB/head" ;;
esac
EOS
echo sha0 > "$T/head"
chmod +x "$T/bin/"*

run() { # FAIL=... — ปล่อยรุ่นหนึ่งรอบ
  (cd "$T/repo" && PATH="$T/bin:$PATH" STUB="$T" FAIL="${1:-}" ENV_FILE="$T/env" LOCK_FILE="$T/lock" MIN_FREE_MB=1 \
    STATE_DIR="$T" PREFLIGHT_TIMEOUT=3 HEALTH_TIMEOUT=3 SETTLE_SECONDS=0 RETRY_SECONDS=0 \
    bash -c 'echo $$ > "$STUB/pid"; exec bash deploy/release.sh "$@"' _ ${2---no-pull} > "$T/log" 2>&1)
}
rollback() { (cd "$T/repo" && PATH="$T/bin:$PATH" STUB="$T" FAIL="${1:-}" ENV_FILE="$T/env" REPO="$T/repo" bash deploy/rollback.sh sha0 > "$T/log" 2>&1); }
W=$T/repo/apps/web
pointer() { cat "$W/.next-current" 2>/dev/null | tr -d '\r\n' | grep . || echo .next; }

# โครงเดิมบนเครื่องจริง: มีแต่ .next
mkdir -p "$W/.next/static/chunks" "$W/.next/types" "$W/.next/cache/turbopack"
echo 0 > "$W/.next/BUILD_ID"; mkdir -p "$W/.next/static/0"; echo m > "$W/.next/static/0/_buildManifest.js"
echo js0 > "$W/.next/static/chunks/c0.js"; echo tp > "$W/.next/cache/turbopack/x"; echo key > "$W/.next/cache/.rscinfo"
echo .next > "$T/live"; echo old-dist > "$T/repo/apps/workforce-api/dist/main.js"

echo "1) อัปเกรดครั้งแรกจากแบบเดิม"
run; rc=$?
check "สำเร็จ" '[ $rc = 0 ]'
check "ชี้ .next-a" '[ "$(pointer)" = .next-a ]'
check "ลองเปิดก่อนสลับ โดยปิดงานเบื้องหลัง" 'grep -q "^.next-a 1$" "$T/preflight"'
check "ของเดิมยังอยู่ครบ" '[ -f "$W/.next/static/chunks/c0.js" ]'
check "ไฟล์ของแท็บเก่ายังโหลดได้จากช่องใหม่" '[ -f "$W/.next-a/static/chunks/c0.js" ]'
check "ไม่ยกแคช build ข้ามช่อง แต่ยกกุญแจ action" '[ ! -e "$W/.next-a/cache/turbopack" ] && [ -f "$W/.next-a/cache/.rscinfo" ]'
check "ลบ types เก่า" '[ ! -d "$W/.next/types" ]'
[ $rc = 0 ] || cat "$T/log"

echo "2) build ล้ม"
run build; rc=$?
check "ล้ม" '[ $rc != 0 ]'
check "ยังชี้รุ่นเดิม" '[ "$(pointer)" = .next-a ] && [ -f "$W/.next-a/BUILD_ID" ]'
check "คืน dist ของบริการฝั่งหลัง" '[ "$(cat "$T/repo/apps/workforce-api/dist/main.js")" = new-dist ]'
check "ทิ้งแคชของช่องที่ build ล้ม" '[ ! -e "$W/.next-b/cache/turbopack" ]'
check "ไม่รีสตาร์ต" '[ "$(wc -l < "$T/restarts")" -eq 1 ]'

echo "3) ลองเปิดไม่ผ่าน"
echo before > "$T/repo/apps/workforce-api/dist/main.js"
run preflight; rc=$?
check "ล้ม" '[ $rc != 0 ]'
check "ไม่สลับ ไม่รีสตาร์ต" '[ "$(pointer)" = .next-a ] && [ "$(wc -l < "$T/restarts")" -eq 1 ]'
check "คืน dist เดิม" '[ "$(cat "$T/repo/apps/workforce-api/dist/main.js")" = before ]'

echo "4) ปล่อยรุ่นที่สอง"
run; rc=$?
new=$(cat "$T/n")
check "สำเร็จ สลับไป .next-b" '[ $rc = 0 ] && [ "$(pointer)" = .next-b ]'
check "เก็บไฟล์ของรุ่นก่อนหน้ารุ่นเดียว" '[ -f "$W/.next-b/static/chunks/c1.js" ] && [ ! -f "$W/.next-b/static/chunks/c0.js" ]'
check "ลบ .next แบบเดิมทิ้งแล้ว" '[ ! -d "$W/.next" ]'

echo "5) รุ่นใหม่ไม่ผ่านหลังรีสตาร์ต"
echo before > "$T/repo/apps/workforce-api/dist/main.js"
run health; rc=$?
check "ล้ม" '[ $rc != 0 ]'
check "กลับช่องเดิมเองและรีสตาร์ตด้วยรุ่นเดิม" '[ "$(pointer)" = .next-b ] && [ "$(tr -d "\r\n" < "$T/live")" = .next-b ]'
check "คืน dist เดิม" '[ "$(cat "$T/repo/apps/workforce-api/dist/main.js")" = before ]'
check "บอกว่าให้บริการด้วยรุ่นเดิม" 'grep -q "เว็บรุ่นเดิม" "$T/log"'

echo "6) รีสตาร์ตไม่ได้ (ไม่มี sudoers)"
run sudo; rc=$?
check "ล้มและชี้กลับ" '[ $rc != 0 ] && [ "$(pointer)" = .next-b ]'

echo "7) มีคนย้อนไปโค้ดเก่าซึ่ง build ลง .next ทับหลังจากชี้ช่อง"
mkdir -p "$W/.next/static/99"; echo 99 > "$W/.next/BUILD_ID"; echo m > "$W/.next/static/99/_buildManifest.js"
touch -d "+1 minute" "$W/.next/BUILD_ID"
run build
check "ไม่ลบ .next ที่กำลังรันอยู่" '[ -f "$W/.next/BUILD_ID" ]'

echo "8) ถูกหยุดระหว่างรอเว็บหลังสลับ"
rm -rf "$W/.next"; run; before=$(pointer)
run interrupt; rc=$?
check "ล้ม ชี้กลับ และรีสตาร์ตให้ตัวที่รันตรงกับไฟล์ชี้" '[ $rc != 0 ] && [ "$(pointer)" = "$before" ] && [ "$(tr -d "\r\n" < "$T/live")" = "$before" ]'
run build
check "รอบถัดไปไม่ลบช่องที่รันอยู่" '[ -f "$W/$before/BUILD_ID" ]'

echo "9) ดึงโค้ดใหม่ แล้วเริ่มใหม่ด้วยสคริปต์ที่ดึงมา"
echo sha1 > "$T/head"; run; echo sha2 > "$T/incoming"; run "" " "; rc=$?
check "สำเร็จหลัง pull" '[ $rc = 0 ] && [ "$(cat "$T/smartboss-live-sha")" = sha2 ]'
check "จุดย้อนคือรุ่นสำเร็จก่อนหน้า" '[ "$(cat "$T/smartboss-rollback-point")" = sha1 ]'
echo sha3 > "$T/incoming"; run build " "
check "ปล่อยไม่ผ่านไม่เปลี่ยนจุดย้อน" '[ "$(cat "$T/smartboss-live-sha")" = sha2 ] && [ "$(cat "$T/smartboss-rollback-point")" = sha1 ]'

echo "10) rollback.sh"
run; before=$(pointer)
rollback rollback
check "build ล้ม ยังชี้ช่องเดิม" '[ "$(pointer)" = "$before" ]'
mkdir -p "$W/.next"; echo r > "$W/.next/BUILD_ID" # pnpm ปลอมของ rollback ไม่ได้ build เว็บให้
rollback; rc=$?
check "สำเร็จ เลิกชี้ช่อง" '[ $rc = 0 ] && [ "$(pointer)" = .next ]'

[ "$FAILS" = 0 ] && echo "ผ่านทั้งหมด" || { echo "ไม่ผ่าน $FAILS ข้อ"; tail -n 30 "$T/log"; exit 1; }
