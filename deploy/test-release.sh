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
cp "$SRC/deploy/release.sh" "$SRC/deploy/web-slots.sh" "$SRC/deploy/smartboss.crontab" "$T/repo/deploy/"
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
  *"turbo run build"*) echo "new-dist" > apps/workforce-api/dist/main.js ;;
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
chmod +x "$T/bin/"*

run() { # FAIL=... — ปล่อยรุ่นหนึ่งรอบ
  (cd "$T/repo" && PATH="$T/bin:$PATH" STUB="$T" FAIL="${1:-}" ENV_FILE="$T/env" LOCK_FILE="$T/lock" MIN_FREE_MB=1 \
    PREFLIGHT_TIMEOUT=3 HEALTH_TIMEOUT=3 SETTLE_SECONDS=0 RETRY_SECONDS=0 bash deploy/release.sh --no-pull > "$T/log" 2>&1)
}
W=$T/repo/apps/web
pointer() { tr -d '\r\n' < "$W/.next-current" 2>/dev/null || echo .next; }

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
check "ย้ายแคช build และกุญแจ action" '[ -f "$W/.next-a/cache/turbopack/x" ] && [ -f "$W/.next-a/cache/.rscinfo" ]'
check "ลบ types เก่า" '[ ! -d "$W/.next/types" ]'
[ $rc = 0 ] || cat "$T/log"

echo "2) build ล้ม"
run build; rc=$?
check "ล้ม" '[ $rc != 0 ]'
check "ยังชี้รุ่นเดิม" '[ "$(pointer)" = .next-a ] && [ -f "$W/.next-a/BUILD_ID" ]'
check "คืน dist ของบริการฝั่งหลัง" '[ "$(cat "$T/repo/apps/workforce-api/dist/main.js")" = new-dist ]'
check "คืนแคช build" '[ -f "$W/.next-a/cache/turbopack/x" ]'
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

[ "$FAILS" = 0 ] && echo "ผ่านทั้งหมด" || { echo "ไม่ผ่าน $FAILS ข้อ"; tail -n 30 "$T/log"; exit 1; }
