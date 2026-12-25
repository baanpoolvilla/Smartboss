#!/usr/bin/env bash
# ย้อนโค้ดบนเครื่องจริงกลับไปรุ่นก่อนหน้า แล้ว build + รีสตาร์ต
#
# รุ่นเก่าอาจยังไม่มีไฟล์นี้ จึงดึงออกมาจาก main ก่อนรัน:
#   cd /opt/smartboss
#   sudo -u smartboss bash -c 'git show main:deploy/rollback.sh > /tmp/rollback.sh'
#   sudo -u smartboss env pnpm_config_store_dir=/home/smartboss/.local/share/pnpm/store \
#        setsid nohup bash /tmp/rollback.sh > /tmp/rollback.log 2>&1 < /dev/null &
#   tail -f /tmp/rollback.log
#
# ไม่ใส่เลขรุ่น = ใช้จุดที่จดไว้ใน /var/tmp/smartboss-rollback-point
# ไม่ย้อนฐานข้อมูล: migration ที่ลงแล้วเป็นการเพิ่มอย่างเดียว โค้ดเก่าใช้งานได้ · release.sh ใช้ย้อนไม่ได้
# เพราะมันหยุดเมื่อฐานมี migration ที่โค้ดเก่าไม่รู้จัก
# กลับไปรุ่นใหม่: sudo -u smartboss git checkout main แล้วปล่อยรุ่นตามปกติ
set -euo pipefail
cd "${REPO:-/opt/smartboss}"
SHA=${1:-$(cat /var/tmp/smartboss-rollback-point)}
ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}

echo "── ย้อนไปรุ่น $SHA"
git checkout --detach "$SHA"
pnpm install --frozen-lockfile < /dev/null
pnpm db:generate
set -a; . "$ENV_FILE"; set +a
export DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}"
# ล้างความจำของ tsc — เปลี่ยนแค่รุ่นแพ็กเกจ tsc ไม่รู้ว่าต้องสร้าง type ใหม่ แล้ว build ล้ม
find apps packages -path '*/dist/*.tsbuildinfo' -not -path '*/node_modules/*' -delete
# รุ่นเป้าหมายอาจเก่ากว่าช่อง build ของ release.sh — build ลง .next เสมอ
# เลิกชี้ช่องหลัง build สำเร็จเท่านั้น: build ล้มแล้วเครื่องรีสตาร์ต ยังเปิดช่องเดิมได้
rm -rf apps/web/.next-a/types apps/web/.next-b/types
NEXT_DIST_DIR=.next pnpm turbo run build
rm -f apps/web/.next-current
sudo -n systemctl restart smartboss-web smartboss-api smartboss-worker smartboss-gateway
for i in $(seq 1 60); do
  curl -fsS -o /dev/null http://127.0.0.1:3000/login && { echo "✔ ย้อนกลับแล้ว เว็บพร้อม"; exit 0; }
  sleep 1
done
echo "เว็บไม่ขึ้นใน 60 วินาที — ดู: journalctl -u smartboss-web -n 100" >&2
exit 1
