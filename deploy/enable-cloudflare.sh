#!/usr/bin/env bash
# ตรวจและโหลดค่า Caddy สำหรับอยู่หลัง Cloudflare — TOR แถว 133, 151
#
#   sudo -u smartboss bash deploy/enable-cloudflare.sh          # ตรวจอย่างเดียว ไม่เปลี่ยนของจริง
#   sudo -u smartboss bash deploy/enable-cloudflare.sh --apply  # ตรวจผ่านแล้วจึงสร้าง caddy ใหม่ (เว็บสะดุดไม่กี่วินาที)
#
# ค่าตั้งทั้งหมดอยู่ใน deploy/Caddyfile แล้ว (ไม่มีไฟล์เสริม) จึงไม่หายเมื่อรัน docker compose up ครั้งถัดไป
# สคริปต์นี้ไม่แตะ Cloudflare — การเปิดเมฆสีส้มทำเองในหน้าเว็บ ตาม docs/tor-cloudflare.md
#
# ⚠ ห้ามจำกัดไฟร์วอลล์ให้รับ 443 เฉพาะ IP ของ Cloudflare: โดเมนเครื่องสแกนอยู่เครื่องเดียวกันและต่อตรง
#   เครื่องสแกนนิ้วจะส่งเวลาไม่ได้ทั้งหมด
set -euo pipefail
DIR=$(cd "$(dirname "$0")" && pwd)

# 1) รายการ IP ของ Cloudflare ใน Caddyfile ยังตรงกับที่ประกาศอยู่ไหม
live=$( { curl -fsS -m 20 https://www.cloudflare.com/ips-v4; echo; curl -fsS -m 20 https://www.cloudflare.com/ips-v6; } | tr -d '\r' | grep -E '^[0-9a-fA-F:.]+/[0-9]+$' | sort)
[ "$(wc -w <<<"$live")" -ge 10 ] || { echo "ดึงรายการ IP ของ Cloudflare ไม่สำเร็จ — หยุด" >&2; exit 1; }
ours=$(tr -d '\r' < "$DIR/Caddyfile" | sed -n 's/^[[:space:]]*trusted_proxies static //p' | tr ' ' '\n' | grep . | sort) || ours=""
if [ "$live" != "$ours" ]; then
  echo "รายการ IP ใน deploy/Caddyfile ไม่ตรงกับของ Cloudflare — หยุด (< ของเรา · > ของ Cloudflare)" >&2
  diff <(echo "$ours") <(echo "$live") >&2 || true
  exit 1
fi
echo "รายการ IP ของ Cloudflare ตรง"

# 2) ไวยากรณ์ Caddyfile
compose() { docker compose -f "$DIR/docker-compose.yml" "$@"; }
compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
echo "Caddyfile ตรวจผ่าน"

if [ "${1:-}" = "--apply" ]; then
  # --force-recreate: git pull เปลี่ยนตัวไฟล์ คอนเทนเนอร์เดิมยังเห็นไฟล์เก่า และ up -d เฉย ๆ ไม่ทำอะไร
  compose up -d --force-recreate caddy
  echo "โหลดค่าใหม่แล้ว — เปิดเว็บตรวจก่อนเปิดเมฆสีส้ม"
else
  echo "ยังไม่เปลี่ยนของจริง — ใช้จริงให้เติม --apply"
fi
