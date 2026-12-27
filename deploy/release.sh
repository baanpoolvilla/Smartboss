#!/usr/bin/env bash
# ปล่อยเวอร์ชันใหม่ — ใช้ทั้งตอนติดตั้งครั้งแรกและตอนอัปเดต
#
#   sudo -u smartboss bash deploy/release.sh          # ดึงโค้ดล่าสุดแล้ว build
#   sudo -u smartboss bash deploy/release.sh --no-pull # build ของที่มีอยู่
#
# ไม่รัน migration ให้โดยตั้งใจ — การเปลี่ยนโครงฐานข้อมูลควรเป็นการตัดสินใจของคน
# ไม่ใช่ผลข้างเคียงของการ deploy (ถ้ามี migration ใหม่ สคริปต์จะเตือนแล้วหยุด)
set -euo pipefail

cd "$(dirname "$0")/.."
ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}
PULL=1
[ "${1:-}" = "--no-pull" ] && PULL=0

step() { printf '\n\033[1;36m── %s\033[0m\n' "$*"; }

# ปล่อยซ้อนกันสองรอบจะแย่งช่อง build กัน
if command -v flock >/dev/null; then
  exec 9>"${LOCK_FILE:-/var/tmp/smartboss-release.lock}"
  flock -n 9 || { echo "มีการปล่อยรุ่นอีกรอบกำลังทำงานอยู่" >&2; exit 1; }
fi

if [ "$PULL" = 1 ]; then
  step "ดึงโค้ดล่าสุด"
  before=$(git rev-parse HEAD)
  git pull --ff-only 9>&-
  if [ "$(git rev-parse HEAD)" != "$before" ]; then
    # เริ่มใหม่ด้วยสคริปต์ของรุ่นที่เพิ่งดึงมา
    exec 9>&-
    exec bash deploy/release.sh --no-pull
  fi
fi

. deploy/web-slots.sh

# build กินที่หลายร้อย MB — ดิสก์เต็มกลางทางแย่กว่าไม่เริ่ม
free_mb=$(df -Pk . | awk 'NR==2 {print int($4/1024)}')
if [ "$free_mb" -lt "${MIN_FREE_MB:-2048}" ]; then
  echo "✗ ดิสก์เหลือ ${free_mb} MB น้อยกว่า ${MIN_FREE_MB:-2048} MB — เคลียร์ก่อน (df -h · du -sh .turbo apps/web/.next*)" >&2
  exit 1
fi

# ── ออกกลางทางเมื่อไหร่ ของที่ให้บริการอยู่ต้องกลับมาครบ ──
DIST_BACKUP=.release-prev-dist.tar
OLD_SLOT=$(web_current_slot)
web_point "$OLD_SLOT" # ไฟล์ชี้ค้างหลังย้อนไปโค้ดเก่า — แก้ให้ตรงกับตัวที่รันจริงก่อนเริ่ม
NEW_SLOT=$(web_next_slot)
STAGE=start # start → building → switched → done
cleanup() {
  local rc=$?
  set +e
  trap '' INT TERM HUP PIPE # เก็บกวาดให้จบ แม้กด Ctrl-C ซ้ำหรือ SSH หลุด
  web_stop_preflight
  case "$STAGE" in
    building) web_drop_cache "$NEW_SLOT"; dist_restore "$DIST_BACKUP" ;;
    # สลับแล้วแต่ยังไม่ผ่านการตรวจ: ชี้กลับอย่างเดียวไม่พอ ต้องรีสตาร์ตให้ตัวที่รันตรงกับไฟล์ชี้
    switched) web_point "$OLD_SLOT"; dist_restore "$DIST_BACKUP"; restart_all ;;
  esac
  rm -f "$DIST_BACKUP"
  return "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP

step "ติดตั้ง dependency"
# ใช้ store เดิมที่ node_modules ถูกติดตั้งไว้ — `sudo -u` เปลี่ยน HOME แล้ว pnpm จะชี้ store อื่น
# และขอลบ node_modules ทั้งก้อนซึ่งไม่มีใครกดยืนยันได้ (ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY)
if [ -z "${pnpm_config_store_dir:-}" ] && [ -f node_modules/.modules.yaml ]; then
  store=$(sed -nE 's/^[[:space:]]*"?storeDir"?:[[:space:]]*"?([^",]+)"?,?[[:space:]]*$/\1/p' node_modules/.modules.yaml)
  store=${store%/v[0-9]*}
  if [ -n "$store" ] && [ -d "$store" ]; then export pnpm_config_store_dir="$store"; fi
fi
# --frozen-lockfile: ถ้า lockfile ไม่ตรงกับ package.json ให้ล้มดีกว่าแอบอัปเกรดเอง
pnpm install --frozen-lockfile 9>&-

step "สร้าง Prisma client ใหม่ให้ตรงกับ schema ที่เพิ่งดึงมา"
# ⚠ ห้ามตัดขั้นนี้ออก — prisma generate ผูกไว้กับ postinstall ซึ่งจะทำงาน
# ต่อเมื่อ pnpm install ได้ติดตั้งอะไรจริง ๆ  แต่การแก้ schema ไม่ได้เปลี่ยน
# dependency ⇒ install เป็น no-op ⇒ client ยังเป็นตัวเก่าที่ไม่รู้จักคอลัมน์ใหม่
# แล้ว build จะล้มด้วย "Object literal may only specify known properties"
# ซึ่งอ่านแล้วนึกว่าโค้ดผิด ทั้งที่โค้ดถูก client ต่างหากที่เก่า (เจอมาแล้วตอน deploy จริง)
pnpm db:generate

step "ตรวจว่ามี migration ค้างไหม"
set -a; . "$ENV_FILE"; set +a
export DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}"
if ! pnpm --filter @smartboss/database exec prisma migrate status >/dev/null 2>&1; then
  cat >&2 <<'EOF'

⚠ มี migration ที่ยังไม่ได้ลง หรือฐานข้อมูลไม่ตรงกับโค้ด

  ตรวจก่อน:  pnpm --filter @smartboss/database exec prisma migrate status
  ลงจริง:    pnpm db:deploy && pnpm wf:migrate

  แล้วค่อยรัน release.sh อีกครั้ง — ทำตอนที่มีเวลาดูผล ไม่ใช่ตอนรีบ
EOF
  exit 1
fi

step "build แพ็กเกจและบริการฝั่งหลัง"
# ขั้นตรวจชนิดข้อมูลของ next build กินหน่วยความจำเกินค่าเริ่มต้นของ Node (~2 GB) แล้วตายกลางทาง
# (เจอจริง 22/12/2569) — ขยายเพดานเป็น 3 GB (เครื่องแรม 4 GB ควรมี swap)
# turbo ส่งตัวแปรนี้ต่อให้ task เพราะอยู่ใน globalPassThroughEnv ของ turbo.json
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=3072}"
dist_snapshot "$DIST_BACKUP"
STAGE=building
pnpm turbo run build --filter='!@smartboss/web' 9>&-

# ตรวจ migration ของ workforce **หลัง build** เพราะ wf:migrate เป็น TypeScript ที่
# import @workforce/config ซึ่งชี้ main ไปที่ dist/ (ดู bootstrap-db.sh) — ตรวจก่อน
# build จะตายด้วย MODULE_NOT_FOUND บนเครื่องที่ยังไม่เคย build
#
# ด่านนี้จำเป็น: ขั้นตรวจด้านบนดูแต่ฝั่ง Prisma ⇒ deploy โค้ดที่ต้องการคอลัมน์ใหม่
# ของ schema workforce ได้โดยไม่มีอะไรเตือน แล้วทุกหน้าที่อ่านตารางนั้นพังเป็น 500
# ทั้งโมดูล (เจอจริง 2026-09-22: เพิ่ม companies.attendance_correction_approvals
# แล้ว /hr ทั้งโมดูลขึ้น Internal Server Error เพราะ /companies อ่านคอลัมน์ที่ยังไม่มี)
#
# ล้มที่นี่ = ยังไม่รีสตาร์ต ⇒ บริการที่รันอยู่ยังเป็นเวอร์ชันเดิมที่เข้ากับฐานข้อมูล
step "ตรวจ migration ของระบบบุคคล (workforce)"
if ! pnpm wf:migrate --verify; then
  cat >&2 <<'EOF'

⚠ schema ของ workforce ไม่ตรงกับโค้ดที่เพิ่ง build

  ลงจริง:  pnpm wf:migrate

  แล้วรัน release.sh --no-pull อีกครั้ง
  (ยังไม่รีสตาร์ตบริการ ของที่รันอยู่จึงยังเป็นเวอร์ชันเดิมที่ใช้งานได้)
EOF
  exit 1
fi

# ประวัติการแก้ไข (TOR แถว 144): ติดตัวบันทึกให้ตารางที่เพิ่งเกิด — รันซ้ำได้ ไม่ครบก็ไม่หยุด deploy แค่เตือน
step "ตัวบันทึกประวัติการแก้ไข"
audit=$(psql "$DATABASE_URL" -At -v ON_ERROR_STOP=1 -c 'SELECT * FROM core.attach_change_triggers()' || echo "attach|failed: เรียกไม่ได้")
if grep -E '\|(failed|missing)' <<<"$audit"; then echo "⚠ ตารางข้างบนยังไม่มีตัวบันทึกประวัติ — รัน release.sh --no-pull อีกครั้งนอกเวลางาน" >&2; fi

step "build เว็บลง $NEW_SLOT (ตัวที่ให้บริการอยู่ $OLD_SLOT ไม่ถูกแตะ)"
web_prepare "$NEW_SLOT"
# ปิดแคชของ turbo: มันจำผลลัพธ์เป็น .next/** ถ้าใช้กับช่องอื่นจะได้ช่องว่างหรือเขียนทับของที่ให้บริการอยู่
# ไม่ตรวจชนิดข้อมูลบนเครื่องจริง (ดู next.config.mjs) · อยากให้ตรวจ: สั่งด้วย NEXT_SKIP_TYPECHECK=0
NEXT_SKIP_TYPECHECK=${NEXT_SKIP_TYPECHECK:-1} NEXT_DIST_DIR=$NEW_SLOT pnpm turbo run build --filter=@smartboss/web --only --cache=local:,remote: 9>&-
[ -f "$WEB/$NEW_SLOT/BUILD_ID" ] || { echo "✗ build เว็บไม่ได้ผลลัพธ์ที่ $NEW_SLOT" >&2; exit 1; }
web_keep_old_chunks "$NEW_SLOT"

step "ลองเปิดรุ่นใหม่ที่พอร์ตสำรองก่อนสลับ"
if ! web_preflight "$NEW_SLOT" "${PREFLIGHT_PORT:-3999}"; then
  echo "✗ รุ่นใหม่เปิดไม่ผ่าน — ยังไม่ได้สลับ เว็บที่ให้บริการอยู่ยังเป็นรุ่นเดิม (ดูข้อความข้างบน)" >&2
  exit 1
fi

# ── สลับรุ่น ──
SERVICES="smartboss-web smartboss-api smartboss-worker smartboss-gateway"
#
# -n = ไม่ยอมถามรหัสผ่าน ล้มทันทีแทน
#
# ⚠ ลำดับชื่อบริการต้องตรงกับบรรทัดใน /etc/sudoers.d/smartboss เป๊ะ
# sudoers เทียบคำสั่งแบบตรงตัวรวมลำดับอาร์กิวเมนต์ — ถ้าไม่ match sudo จะถาม
# รหัสผ่าน แต่ smartboss เป็น system user ที่ไม่มีรหัสผ่าน สคริปต์เลยค้างรอ
# input ที่ไม่มีวันมา จนกว่าจะกด Ctrl-C (เจอมาแล้วตอนติดตั้งจริง)
restart_all() { sudo -n systemctl restart smartboss-web smartboss-api smartboss-worker smartboss-gateway; }

# บริการฝั่งหลังที่ทำงานอยู่ก่อนปล่อย ต้องยังทำงานอยู่และไม่ล้มวนหลังปล่อย
was_active=""
for s in smartboss-api smartboss-worker smartboss-gateway; do
  [ "$(systemctl is-active "$s" 2>/dev/null)" = active ] && was_active="$was_active $s"
done
services_ok() {
  local s n=""
  for s in $was_active; do n="$n $(systemctl show -p NRestarts --value "$s" 2>/dev/null)"; done
  sleep "${SETTLE_SECONDS:-8}"
  local m=""
  for s in $was_active; do
    [ "$(systemctl is-active "$s" 2>/dev/null)" = active ] || { echo "✗ $s ไม่ทำงาน" >&2; return 1; }
    m="$m $(systemctl show -p NRestarts --value "$s" 2>/dev/null)"
  done
  [ "$n" = "$m" ] || { echo "✗ บริการฝั่งหลังล้มแล้วเริ่มใหม่วนอยู่" >&2; return 1; }
}

step "สลับไปรุ่นใหม่และรีสตาร์ตบริการ"
web_point "$NEW_SLOT"
STAGE=switched
started=$SECONDS
if ! restart_all; then
  cat >&2 <<'HINT'

✗ รีสตาร์ตบริการไม่ได้ — ชี้กลับรุ่นเดิมแล้ว · ถ้า sudo ถามรหัสผ่าน แปลว่ายังไม่ได้ติดตั้งกฎ sudoers

  ติดตั้งด้วยบัญชีที่มีสิทธิ์ sudo (ไม่ใช่ smartboss):

    sudo install -m 440 -o root -g root \
         /opt/smartboss/deploy/sudoers.d-smartboss /etc/sudoers.d/smartboss
    sudo visudo -c

  แล้วรัน release.sh ใหม่

HINT
  web_point "$OLD_SLOT"
  dist_restore "$DIST_BACKUP"
  restart_all || true # เผื่อบางบริการถูกรีสตาร์ตไปแล้ว
  STAGE=done
  exit 1
fi

step "รอให้พร้อมรับงาน"
healthy=0
if web_wait_healthy 3000 "$NEW_SLOT" "${HEALTH_TIMEOUT:-60}"; then
  echo "เว็บพร้อมแล้ว — หยุดให้บริการราว $((SECONDS - started)) วินาที"
  services_ok && healthy=1
else
  echo "✗ เว็บรุ่นใหม่ไม่ผ่านการตรวจใน ${HEALTH_TIMEOUT:-60} วินาที — ดู: journalctl -u smartboss-web -n 100" >&2
fi

if [ "$healthy" != 1 ]; then
  step "กลับไปรุ่นเดิมอัตโนมัติ"
  web_point "$OLD_SLOT"
  dist_restore "$DIST_BACKUP"
  # ล้มวนจนติดเพดาน StartLimit ของ systemd ได้ — รอแล้วลองใหม่
  for i in 1 2 3; do
    restart_all && break
    sleep "${RETRY_SECONDS:-30}"
  done
  STAGE=done
  if web_wait_healthy 3000 "$OLD_SLOT" "${HEALTH_TIMEOUT:-60}"; then
    echo "✗ ปล่อยรุ่นใหม่ไม่สำเร็จ — ตอนนี้ให้บริการด้วยเว็บรุ่นเดิม ($OLD_SLOT)" >&2
  else
    echo "✗✗ รุ่นเดิมก็เปิดไม่ขึ้น — ย้อนทั้งโค้ดด้วย deploy/rollback.sh (ดูวิธีหัวไฟล์)" >&2
  fi
  exit 1
fi
STAGE=done

# จดรุ่นที่ให้บริการสำเร็จ — rollback.sh ย้อนไปรุ่นสำเร็จก่อนหน้า ไม่ใช่รุ่นที่ปล่อยไม่ผ่าน
STATE_DIR=${STATE_DIR:-/var/tmp}
head_sha=$(git rev-parse HEAD 2>/dev/null || true)
live_sha=$(cat "$STATE_DIR/smartboss-live-sha" 2>/dev/null || true)
if [ -n "$head_sha" ]; then
  if [ -n "$live_sha" ] && [ "$live_sha" != "$head_sha" ]; then
    echo "$live_sha" > "$STATE_DIR/smartboss-rollback-point" || true
  fi
  echo "$head_sha" > "$STATE_DIR/smartboss-live-sha" || true
fi

step "ติดตั้งตารางงานอัตโนมัติ (deploy/smartboss.crontab)"
# ตารางงานอยู่ในโค้ด ไม่ได้ตั้งมือบนเครื่อง ⇒ ย้ายเครื่องแล้ว deploy ครั้งแรกก็มาครบ (ผู้ใช้ 3/11/2569)
# ลงเป็น crontab ของ smartboss เอง ไม่ต้องใช้ sudo · ไม่สำเร็จ = เตือน ไม่หยุด deploy (แอปขึ้นแล้ว)
if crontab deploy/smartboss.crontab; then
  echo "ตารางงานปัจจุบัน:"
  crontab -l | grep -v '^\s*#' | grep -v '^\s*$' || true
else
  echo "⚠ ติดตั้งตารางงานไม่ได้ — ดูว่า smartboss ถูกห้ามใช้ cron ไหม (/etc/cron.allow, /etc/cron.deny)" >&2
fi
if [ ! -f /etc/cron.d/smartboss-root ]; then
  echo "⚠ ยังไม่ได้ติดตั้งงานของ root (สำรองฐานข้อมูล) — ติดตั้งครั้งเดียวด้วยบัญชีที่มี sudo:" >&2
  echo "    sudo install -m 644 -o root -g root /opt/smartboss/deploy/smartboss-root.cron /etc/cron.d/smartboss-root" >&2
fi

systemctl --no-pager --lines=0 status \
  smartboss-web smartboss-api smartboss-worker smartboss-gateway || true

printf '\n\033[1;32m✔ ปล่อยเวอร์ชันใหม่เรียบร้อย\033[0m\n'
