#!/usr/bin/env bash
# ตรวจว่าที่เก็บสำรองปลายทางใช้ได้จริง (เขียน อ่าน ลบ ไฟล์ทดสอบหนึ่งไฟล์) — ไม่สร้างหรือแก้อย่างอื่น
#
#   sudo bash deploy/setup-backup-bucket.sh
#
# ก่อนรัน สร้างเองในหน้าเว็บผู้ให้บริการ (DigitalOcean: Spaces Object Storage → Create):
#   1) บัคเก็ตใน Region คนละที่กับเครื่อง   2) กุญแจเข้าถึง (Access Key)   3) ใส่ BACKUP_* ใน smartboss.env
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}
set -a; . "$ENV_FILE"; set +a
. "$HERE/offsite-lib.sh"
offsite_check

# เครื่อง DigitalOcean บอก Region ของตัวเองได้ — เทียบกับ endpoint ของปลายทาง
HERE_REGION=$(curl -s -m 3 http://169.254.169.254/metadata/v1/region || true)
if [[ $HERE_REGION =~ ^[a-z]{3}[0-9]$ && $BACKUP_ENDPOINT == *"$HERE_REGION."* ]]; then
  echo "ปลายทางอยู่ Region เดียวกับเครื่อง ($HERE_REGION) — TOR แถว 141 ให้คนละ Region" >&2; exit 1
fi

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
PROBE="probe-$(date +%s).txt"
echo ok > "$TMP/$PROBE"
rc "$TMP" copy /src "off:$BACKUP_BUCKET/probe"
[ "$(rc - cat "off:$BACKUP_BUCKET/probe/$PROBE")" = ok ] || { echo "อ่านไฟล์ทดสอบกลับมาไม่ตรง" >&2; exit 1; }
rc - deletefile "off:$BACKUP_BUCKET/probe/$PROBE"
echo "ใช้ได้: เขียน อ่าน ลบ บน $BACKUP_BUCKET สำเร็จ"
