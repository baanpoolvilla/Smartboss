#!/usr/bin/env bash
# ซ้อมย้ายไฟล์ไปที่เก็บใหม่บนเครื่องทดสอบ — TOR แถว 14, 79, 152 · คู่มือ docs/storage-cloud-runbook.md
#
#   bash deploy/rehearse-storage-local.sh            # ที่เก็บปลอมในหน่วยความจำ ต้องมีแค่ node + pnpm install แล้ว
#   bash deploy/rehearse-storage-local.sh --minio    # MinIO จริงสองตัว (ต้องมี Docker)
#
# ไม่ยอมรันบนเครื่องจริง · ไม่อ่านค่าตั้งของระบบ · ลบเฉพาะคอนเทนเนอร์ที่ตัวเองสร้าง
set -euo pipefail

[ ! -e /etc/smartboss ] || { echo "เครื่องนี้มี /etc/smartboss = เครื่องจริง — ไม่รัน" >&2; exit 1; }
command -v node >/dev/null || { echo "ไม่มี node" >&2; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd)
unset REHEARSE_OLD_ENDPOINT REHEARSE_NEW_ENDPOINT

case "${1:-}" in
  "") ;;
  --minio)
    command -v docker >/dev/null || { echo "ไม่มี docker" >&2; exit 1; }
    command -v curl >/dev/null || { echo "ไม่มี curl" >&2; exit 1; }
    P=sb-storage-rehearse-$$
    trap 'docker rm -fv "$P-old" "$P-new" >/dev/null 2>&1 || true' EXIT
    for S in old new; do
      docker run -d --name "$P-$S" -p 127.0.0.1::9000 \
        -e MINIO_ROOT_USER=rehearse -e MINIO_ROOT_PASSWORD=rehearse-secret \
        minio/minio:latest server /data >/dev/null
      URL="http://$(docker port "$P-$S" 9000/tcp | head -1)"
      for i in $(seq 1 30); do
        curl -fsS "$URL/minio/health/live" >/dev/null 2>&1 && break
        [ "$i" != 30 ] || { echo "MinIO ไม่ขึ้น" >&2; exit 1; }
        sleep 2
      done
      if [ "$S" = old ]; then export REHEARSE_OLD_ENDPOINT=$URL; else export REHEARSE_NEW_ENDPOINT=$URL; fi
    done
    ;;
  *) echo "ใช้: $0 [--minio]" >&2; exit 2 ;;
esac

node "$HERE/../apps/web/scripts/storage-rehearse.mjs"
