#!/usr/bin/env bash
# สำรองแบบเพิ่มเฉพาะส่วนที่เปลี่ยน (incremental) ของ PostgreSQL 18 — TOR แถว 139
#
#   sudo bash deploy/backup-incremental.sh full   # ชุดเต็ม (สัปดาห์ละครั้ง)
#   sudo bash deploy/backup-incremental.sh incr   # เฉพาะส่วนที่เปลี่ยนจากรอบก่อน (ทุกชั่วโมง)
#   sudo bash deploy/backup-incremental.sh restore /โฟลเดอร์ปลายทาง   # ประกอบกลับเป็นข้อมูลเต็ม
#
# เก็บที่ /var/backups/smartboss/incr (ในคอนเทนเนอร์คือ /backups/incr) แล้วส่งออกนอกเครื่องถ้าตั้ง BACKUP_* ไว้
# ยังไม่เคยรันจริง — ลองกู้ให้สำเร็จก่อนเชื่อถือ และคง backup.sh (dump ทุกคืน) ไว้เสมอ
#
# แนะนำ: ฐานยังเล็ก dump เต็มรายชั่วโมง (backup-offsite.sh) กู้ง่ายกว่ามาก ใช้ตัวนี้เมื่อ dump หนึ่งรอบนานเกิน ~10 นาที
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}
set -a; . "$ENV_FILE"; set +a
: "${DATABASE_URL:?ไม่มี DATABASE_URL}"
COMPOSE=${COMPOSE_FILE_PATH:-/opt/smartboss/deploy/docker-compose.yml}
ROOT=${INCR_DIR:-/var/backups/smartboss/incr}
INNER=/backups/incr
pg() { docker compose -f "$COMPOSE" exec -T postgres "$@"; }
umask 077
mkdir -p "$ROOT"
STAMP=$(date +%Y%m%d-%H%M%S)

case "${1:-}" in
  full|incr)
    # summarize_wal ต้องเปิดก่อน pg จึงรู้ว่าบล็อกไหนเปลี่ยน — เปิดได้โดยไม่รีสตาร์ต
    if [ "$(pg psql -tAq -d "$DATABASE_URL" -c 'show summarize_wal')" != on ]; then
      pg psql -q -d "$DATABASE_URL" -c 'alter system set summarize_wal = on' -c 'select pg_reload_conf()' >/dev/null
      echo "เปิด summarize_wal แล้ว — รอบนี้ต้องเป็นชุดเต็ม"; set -- full
    fi
    LAST=$(ls -1d "$ROOT"/*/ 2>/dev/null | sort | tail -1 || true)
    ARGS=()
    if [ "$1" = incr ] && [ -n "$LAST" ] && [ -f "$LAST/backup_manifest" ]; then
      ARGS=(--incremental="$INNER/$(basename "$LAST")/backup_manifest"); KIND=incr
    else
      KIND=full
    fi
    OWNER=$(pg sh -c 'echo $POSTGRES_USER')
    pg pg_basebackup -U "$OWNER" -D "$INNER/$STAMP-$KIND" -Fp -Xs -c fast "${ARGS[@]}"
    echo "เขียนแล้ว: $ROOT/$STAMP-$KIND"
    if [ -n "${BACKUP_BUCKET:-}" ]; then
      . "$HERE/offsite-lib.sh"; offsite_check
      TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
      tar -C "$ROOT" -czf "$TMP/b.tar.gz" "$STAMP-$KIND"
      offsite_encrypt "$TMP/b.tar.gz" "$TMP/$STAMP-$KIND.tar.gz.enc"
      rm "$TMP/b.tar.gz"
      rc "$TMP" copy /src "off:$BACKUP_BUCKET/incr"
    fi
    # เก็บ 35 วัน: ลบเฉพาะชุดที่เก่ากว่าชุดเต็มล่าสุดที่อายุเกินเกณฑ์ (ชุดต่อเนื่องต้องมีชุดเต็มของมันเสมอ)
    CUT=$(date -d '35 days ago' +%Y%m%d)
    KEEP_FROM=$(ls -1 "$ROOT" | grep -- '-full$' | awk -v c="$CUT" 'substr($0,1,8) <= c' | sort | tail -1 || true)
    if [ -n "$KEEP_FROM" ]; then
      for d in "$ROOT"/*/; do [[ $(basename "$d") < "$KEEP_FROM" ]] && rm -rf "$d"; done
    fi
    ;;
  restore)
    OUT=${2:?บอกโฟลเดอร์ปลายทาง (ในคอนเทนเนอร์ เช่น /backups/restored)}
    FULL=$(ls -1 "$ROOT" | grep -- '-full$' | sort | tail -1)
    [ -n "$FULL" ] || { echo "ไม่มีชุดเต็ม" >&2; exit 1; }
    CHAIN=()
    for n in $(ls -1 "$ROOT" | sort); do [[ $n < $FULL ]] || CHAIN+=("$INNER/$n"); done
    pg pg_combinebackup "${CHAIN[@]}" -o "$OUT"
    pg pg_verifybackup "$OUT"
    echo "ประกอบแล้วที่ $OUT จาก ${#CHAIN[@]} ชุด — ใช้เป็น data directory ของ Postgres 18 ได้"
    ;;
  *) echo "ใช้: $0 full|incr|restore <ปลายทาง>" >&2; exit 2 ;;
esac
