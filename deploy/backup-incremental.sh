#!/usr/bin/env bash
# สำรองแบบเพิ่มเฉพาะส่วนที่เปลี่ยน (incremental) ของ PostgreSQL 18 — TOR แถว 139
#
#   sudo bash deploy/backup-incremental.sh full   # ชุดเต็ม (สัปดาห์ละครั้ง)
#   sudo bash deploy/backup-incremental.sh incr   # เฉพาะส่วนที่เปลี่ยนจากรอบก่อน (ทุกชั่วโมง)
#   sudo bash deploy/backup-incremental.sh restore /โฟลเดอร์ปลายทาง   # ประกอบกลับเป็นข้อมูลเต็ม
#
# เก็บที่ /var/backups/smartboss/incr (ในคอนเทนเนอร์คือ /backups/incr) แล้วส่งออกนอกเครื่องถ้าตั้ง BACKUP_* ไว้
# ยังไม่เคยรันจริง — ซ้อมด้วย rehearse-backup-local.sh ให้สำเร็จก่อนเชื่อถือ และคง backup.sh (dump ทุกคืน) ไว้เสมอ
#
# กู้จากนอกเครื่อง: โหลด incr/*.tar.gz.enc ตั้งแต่ชุดเต็มล่าสุด ถอดรหัส แตกลง INCR_DIR แล้วสั่ง restore
# แนะนำ: ฐานยังเล็ก dump เต็มรายชั่วโมง (backup-offsite.sh) กู้ง่ายกว่ามาก ใช้ตัวนี้เมื่อ dump หนึ่งรอบนานเกิน ~10 นาที
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
ENV_FILE=${ENV_FILE:-/etc/smartboss/smartboss.env}
# ตำแหน่งที่ส่งมาตอนเรียก ชนะค่าในไฟล์
DIR_ARG=${INCR_DIR:-} INNER_ARG=${INCR_INNER:-}
set -a; . "$ENV_FILE"; set +a
: "${DATABASE_URL:?ไม่มี DATABASE_URL}"
COMPOSE=${COMPOSE_FILE_PATH:-/opt/smartboss/deploy/docker-compose.yml}
# ROOT กับ INNER ต้องเป็นโฟลเดอร์เดียวกัน มองจากนอกและในคอนเทนเนอร์
ROOT=${DIR_ARG:-${INCR_DIR:-/var/backups/smartboss/incr}}
INNER=${INNER_ARG:-${INCR_INNER:-/backups/incr}}
KEEP=${BACKUP_KEEP_DAYS:-35}
pg() { docker compose -f "$COMPOSE" exec -T postgres "$@"; }
umask 077
mkdir -p "$ROOT"

# เฉพาะชุดที่เสร็จสมบูรณ์ เรียงตามเวลา (.partial-* กับ .sent-* ไม่นับ)
sets() { find "$ROOT" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sed -nE '/^[0-9]{8}-[0-9]{6}-(full|incr)$/p' | sort; }
last_full() { sed -n '/-full$/p' | tail -1; }
# ตั้งแต่ชุดเต็มล่าสุดเป็นต้นมา = ชุดที่ต้องใช้ตอนกู้
chain() { local full; full=$(sets | last_full); [ -z "$full" ] || sets | awk -v f="$full" '$0 >= f'; }
# อ่านรายชื่อจาก stdin แล้วพิมพ์ชื่อที่ลบได้: เก่ากว่าชุดเต็มล่าสุดที่อายุเกินเกณฑ์ (ลบยกสาย ไม่ทิ้ง incr ให้ไม่มีชุดเต็ม)
expired() {
  local cut names from; cut=$(date -d "$KEEP days ago" +%Y%m%d); names=$(sort)
  from=$(printf '%s\n' "$names" | awk -v c="$cut" 'substr($0,1,8) <= c' | last_full)
  [ -z "$from" ] || printf '%s\n' "$names" | awk -v f="$from" '$0 != "" && $0 < f'
}

# take <full|incr> [ชุดก่อนหน้า] — เขียนชื่อชั่วคราวก่อน ค้างกลางทางจะไม่ถูกนับเป็นชุดที่ใช้ได้
take() {
  local kind=$1 args=() part=".partial-$STAMP-$1"
  [ "$kind" = full ] || args=(--incremental="$INNER/$2/backup_manifest")
  pg pg_basebackup -U "$OWNER" -D "$INNER/$part" -Fp -Xs -c fast "${args[@]}" || return 1
  mv -T "$ROOT/$part" "$ROOT/$STAMP-$kind" || return 1
  echo "เขียนแล้ว: $ROOT/$STAMP-$kind ($(du -sh "$ROOT/$STAMP-$kind" | cut -f1))"
}

case "${1:-}" in
  full|incr)
    KIND=$1
    exec 9> "$ROOT/.lock"
    flock -n 9 || { echo "รอบก่อนยังไม่เสร็จ — ข้ามรอบนี้" >&2; exit 1; }
    rm -rf "$ROOT"/.partial-*
    STAMP=$(date +%Y%m%d-%H%M%S)
    OWNER=$(pg sh -c 'echo $POSTGRES_USER')

    # summarize_wal ต้องเปิดก่อน pg จึงรู้ว่าบล็อกไหนเปลี่ยน — เปิดได้โดยไม่รีสตาร์ต
    if [ "$(pg psql -tAq -d "$DATABASE_URL" -c 'show summarize_wal')" != on ]; then
      pg psql -q -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -c 'alter system set summarize_wal = on' -c 'select pg_reload_conf()' >/dev/null
      echo "เปิด summarize_wal แล้ว — รอบนี้ต้องเป็นชุดเต็ม"; KIND=full
    fi
    LAST=$(sets | tail -1)
    [ -n "$LAST" ] || KIND=full
    if [ "$KIND" = incr ]; then
      # ต่อจากชุดก่อนไม่ได้ (เช่น สรุป WAL หมดอายุ 10 วัน) ให้เริ่มสายใหม่ ดีกว่าไม่มีสำรองของชั่วโมงนี้
      take incr "$LAST" || { echo "⚠ ทำแบบเพิ่มไม่ได้ — ทำชุดเต็มแทน" >&2; rm -rf "$ROOT"/.partial-*; take full; }
    else
      take full
    fi

    FAILED=0
    if [ -n "${BACKUP_BUCKET:-}" ]; then
      (
        set -e
        . "$HERE/offsite-lib.sh"; offsite_check
        TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
        # ส่งทุกชุดในสายที่ยังไม่เคยส่งสำเร็จ — ขาดชุดกลางไปชุดเดียว ชุดหลังจากนั้นกู้ไม่ได้ทั้งหมด
        for n in $(chain); do
          [ ! -e "$ROOT/.sent-$n" ] || continue
          tar -C "$ROOT" -cz "$n" | offsite_encrypt /dev/stdin "$TMP/$n.tar.gz.enc"
          rc "$TMP" copy /src "off:$BACKUP_BUCKET/incr"
          rm "$TMP/$n.tar.gz.enc"; touch "$ROOT/.sent-$n"
          echo "ส่งขึ้น $BACKUP_BUCKET/incr/$n แล้ว (เข้ารหัส)"
        done
        for n in $(rc - lsf "off:$BACKUP_BUCKET/incr" | sed -n 's/\.tar\.gz\.enc$//p' | expired); do
          rc - deletefile "off:$BACKUP_BUCKET/incr/$n.tar.gz.enc"
        done
      ) &
      wait $! || { FAILED=1; echo "⚠ ส่งสำเนาออกนอกเครื่องไม่สำเร็จ — รอบหน้าจะส่งชุดที่ค้างให้" >&2; }
    fi

    # เก็บอย่างน้อย KEEP วัน ลบยกสาย
    for n in $(sets | expired); do rm -rf "${ROOT:?}/$n" "$ROOT/.sent-$n"; done
    exit $FAILED
    ;;
  restore)
    OUT=${2:?บอกโฟลเดอร์ปลายทาง (ในคอนเทนเนอร์ เช่น /backups/restored)}
    CHAIN=()
    for n in $(chain); do CHAIN+=("$INNER/$n"); done
    [ "${#CHAIN[@]}" -gt 0 ] || { echo "ไม่มีชุดเต็มใน $ROOT" >&2; exit 1; }
    pg pg_combinebackup "${CHAIN[@]}" -o "$OUT"
    pg pg_verifybackup "$OUT"
    # คำสั่งข้างบนรันเป็น root แต่ Postgres ไม่ยอมสตาร์ตถ้าไฟล์ไม่ใช่ของ postgres
    pg chown -R postgres:postgres "$OUT"
    pg chmod 700 "$OUT"
    echo "ประกอบแล้วที่ $OUT จาก ${#CHAIN[@]} ชุด — เปิดด้วย postgres:18 โดยตั้ง PGDATA ให้ชี้โฟลเดอร์นี้"
    ;;
  *) echo "ใช้: $0 full|incr|restore <ปลายทาง>" >&2; exit 2 ;;
esac
