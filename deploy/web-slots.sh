#!/usr/bin/env bash
# ฟังก์ชันปล่อยเว็บแบบไม่แตะของที่กำลังให้บริการ (TOR แถว 32, 71) — release.sh เป็นคนเรียก
#
# เว็บมีช่อง build สองช่อง apps/web/.next-a กับ .next-b สลับกันใช้ ไฟล์ apps/web/.next-current
# บอกว่าช่องไหนให้บริการอยู่ (next.config.mjs อ่านตอนสตาร์ต · ไม่มีไฟล์ = .next แบบเดิม)
# build ลงช่องว่าง → ลองเปิดที่พอร์ตสำรอง → สลับไฟล์ชี้ → รีสตาร์ต · ไม่ผ่านก็ชี้กลับช่องเดิม

WEB=${WEB:-apps/web}
POINTER=$WEB/.next-current

web_current_slot() {
  local s=
  [ -f "$POINTER" ] && s=$(tr -d ' \r\n' < "$POINTER")
  # .next ถูก build หลังจากชี้ช่องครั้งล่าสุด = ย้อนไปโค้ดรุ่นเก่าที่ไม่รู้จักช่องแล้ว ตัวที่รันอยู่คือ .next ห้ามลบ
  [ -n "$s" ] && [ "$WEB/.next/BUILD_ID" -nt "$POINTER" ] && s=
  case "$s" in .next-a|.next-b) echo "$s" ;; *) echo .next ;; esac
}

web_next_slot() { [ "$(web_current_slot)" = .next-a ] && echo .next-b || echo .next-a; }

web_point() { # ช่อง — เขียนไฟล์ชี้แบบสลับทีเดียว ไม่มีจังหวะที่ไฟล์ว่าง
  if [ "$1" = .next ]; then rm -f "$POINTER"; return; fi
  printf '%s\n' "$1" > "$POINTER.tmp" && mv -f "$POINTER.tmp" "$POINTER"
}

# ก่อน build: เก็บเฉพาะช่องที่ให้บริการอยู่ แล้วยกแคชไปช่องใหม่
web_prepare() { # ช่องใหม่
  local cur new=$1 s
  cur=$(web_current_slot)
  [ "$new" != "$cur" ] || { echo "ช่องใหม่ซ้ำกับช่องที่ใช้อยู่" >&2; return 1; }
  web_return_cache "$new"
  for s in .next .next-a .next-b; do
    [ "$s" = "$cur" ] || rm -rf "${WEB:?}/$s"
  done
  # tsconfig.json รวม types/ ของทุกช่อง — ของรุ่นเก่าอ้างหน้าที่อาจถูกลบแล้ว build จะล้ม (ตอนรันไม่ได้อ่าน)
  rm -rf "${WEB:?}/$cur/types" "${WEB:?}/$cur/dev"
  mkdir -p "$WEB/$new/cache"
  # แคชของ Turbopack ใช้ตอน build อย่างเดียว ย้ายได้ (ไม่กินดิสก์เพิ่ม)
  [ ! -d "$WEB/$cur/cache/turbopack" ] || mv "$WEB/$cur/cache/turbopack" "$WEB/$new/cache/turbopack"
  # กุญแจของ Server Action — ถ้าเปลี่ยน แท็บที่เปิดค้างกดบันทึกไม่ได้
  [ ! -f "$WEB/$cur/cache/.rscinfo" ] || cp -p "$WEB/$cur/cache/.rscinfo" "$WEB/$new/cache/.rscinfo"
}

# build ไม่สำเร็จ / ถูกทิ้ง: คืนแคชให้ช่องที่ใช้อยู่
web_return_cache() { # ช่องที่จะทิ้ง
  local cur from=$1
  cur=$(web_current_slot)
  if [ "$from" != "$cur" ] && [ -d "$WEB/$from/cache/turbopack" ] && [ -d "$WEB/$cur" ] && [ ! -d "$WEB/$cur/cache/turbopack" ]; then
    mkdir -p "$WEB/$cur/cache" && mv "$WEB/$from/cache/turbopack" "$WEB/$cur/cache/turbopack"
  fi
}

# แท็บที่เปิดค้างยังขอไฟล์ JS/CSS ของรุ่นก่อน — ยกมาไว้ในช่องใหม่ (ชื่อไฟล์เป็นแฮช ไม่ทับกัน)
# static-own.txt = ไฟล์ของรุ่นนั้นเอง ⇒ ยกต่อแค่รุ่นเดียว ไม่พอกขึ้นเรื่อย ๆ
# ต้องทำก่อนสตาร์ต เพราะ next start อ่านรายชื่อไฟล์ static ครั้งเดียว
web_keep_old_chunks() { # ช่องใหม่
  local cur new=$1 f
  cur=$(web_current_slot)
  (cd "$WEB/$new/static" && find . -type f) > "$WEB/$new/static-own.txt" || return 1
  [ -d "$WEB/$cur/static" ] || return 0
  if [ -f "$WEB/$cur/static-own.txt" ]; then
    cat "$WEB/$cur/static-own.txt"
  else
    (cd "$WEB/$cur/static" && find . -type f) # อัปเกรดครั้งแรกจากแบบเดิม
  fi | while IFS= read -r f; do
    [ -f "$WEB/$cur/static/$f" ] && [ ! -e "$WEB/$new/static/$f" ] || continue
    mkdir -p "$(dirname "$WEB/$new/static/$f")" && cp -p "$WEB/$cur/static/$f" "$WEB/$new/static/$f" || exit 1
  done
}

# เว็บที่พอร์ตนี้คือรุ่นในช่องนี้ และหน้าเข้าสู่ระบบกับไฟล์ JS โหลดได้จริง (หน้า 200 อย่างเดียวไม่พอ)
# static/<BUILD_ID>/ มีเฉพาะในรุ่นนั้น (รุ่นเก่ากว่าไม่มี) และเปิดได้โดยไม่ต้องล็อกอิน
web_healthy() { # พอร์ต ช่อง
  local base=http://127.0.0.1:$1 id html chunk
  id=$(tr -d ' \r\n' < "$WEB/$2/BUILD_ID" 2>/dev/null) || return 1
  curl -fsS --max-time 10 -o /dev/null "$base/_next/static/$id/_buildManifest.js" 2>/dev/null || return 1
  html=$(curl -fsS --max-time 20 "$base/login" 2>/dev/null) || return 1
  chunk=$(grep -o '/_next/static/[^"\\ ]*\.js' <<<"$html" | head -n 1)
  [ -n "$chunk" ] || return 1
  curl -fsS --max-time 10 -o /dev/null "$base$chunk" 2>/dev/null
}

web_wait_healthy() { # พอร์ต ช่อง วินาที
  local end=$((SECONDS + $3))
  until web_healthy "$1" "$2"; do
    [ "$SECONDS" -lt "$end" ] || return 1
    sleep 1
  done
}

# ลองเปิดรุ่นใหม่ที่พอร์ตสำรองก่อนแตะของจริง — SMARTBOSS_PREFLIGHT ปิดงานเบื้องหลัง (คิว ตัววัด)
web_preflight() { # ช่อง พอร์ต
  local rc=0
  (
    cd "$WEB" && NEXT_DIST_DIR=$1 SMARTBOSS_PREFLIGHT=1 QUEUE_BULL=0 ALERT_EMAIL_TO= SENTRY_DSN= TZ=Asia/Bangkok \
      exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$2"
  ) 9>&- &
  PREFLIGHT_PID=$!
  web_wait_healthy "$2" "$1" "${PREFLIGHT_TIMEOUT:-60}" || rc=1
  kill -0 "$PREFLIGHT_PID" 2>/dev/null || rc=1 # ตายไปแล้ว = ที่ตอบคือโปรเซสอื่นที่ครองพอร์ตอยู่
  web_stop_preflight
  return "$rc"
}

web_stop_preflight() {
  [ -n "${PREFLIGHT_PID:-}" ] || return 0
  kill "$PREFLIGHT_PID" 2>/dev/null || true
  wait "$PREFLIGHT_PID" 2>/dev/null || true
  PREFLIGHT_PID=
}

# dist/ ของบริการฝั่งหลังถูก build ทับที่เดิม — เก็บสำเนาไว้คืนเมื่อปล่อยรุ่นไม่สำเร็จ
dist_snapshot() { # ไฟล์ .tar
  local dirs
  dirs=$(find apps packages -name node_modules -prune -o -type d -name dist -print -prune)
  rm -f "$1"
  [ -z "$dirs" ] || tar -cf "$1" $dirs
}
dist_restore() { [ ! -f "$1" ] || tar -xf "$1"; }
