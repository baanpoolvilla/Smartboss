#!/usr/bin/env bash
# เตรียม Caddy ให้อยู่หลัง Cloudflare (WAF / Anti-DDoS / CDN) — TOR แถว 133, 151
#
#   sudo bash deploy/enable-cloudflare.sh          # สร้างและตรวจค่าตั้งใหม่ ยังไม่เปลี่ยนของจริง
#   sudo bash deploy/enable-cloudflare.sh --apply  # ตรวจผ่านแล้วจึงสลับไปใช้
#
# ไม่แก้ deploy/Caddyfile และ docker-compose.yml เดิม: สร้างไฟล์ใหม่ใน deploy/extras/generated/
# ถ้า caddy validate ไม่ผ่าน จะไม่มีอะไรเปลี่ยน · ย้อน: docker compose -f deploy/docker-compose.yml up -d caddy
#
# ลำดับที่ถูกต้อง: (1) รันสคริปต์นี้ด้วย --apply (2) ค่อยเปิดเมฆสีส้มใน Cloudflare
# เฉพาะโดเมนเว็บและหน้าแนะนำ · โดเมนเครื่องสแกนห้ามเปิด · รายละเอียด docs/tor-cloudflare.md
#
# แนะนำ: จำกัดไฟร์วอลล์ของเครื่องให้รับ 443 จากเลข IP ของ Cloudflare เท่านั้น ไม่งั้นยิงตรงเข้าเครื่องข้าม WAF ได้
set -euo pipefail
DIR=$(cd "$(dirname "$0")" && pwd)
OUT="$DIR/extras/generated"
mkdir -p "$OUT"

RANGES=$( { curl -fsS -m 20 https://www.cloudflare.com/ips-v4; echo; curl -fsS -m 20 https://www.cloudflare.com/ips-v6; } | grep -E '^[0-9a-fA-F:.]+/[0-9]+$' | tr '\n' ' ')
[ "$(echo "$RANGES" | wc -w)" -ge 10 ] || { echo "ดึงรายการ IP ของ Cloudflare ไม่สำเร็จ — หยุด" >&2; exit 1; }

# 1) global: เชื่อหัวข้อ IP เฉพาะคำขอที่มาจาก Cloudflare  2) ส่ง IP จริงของผู้ใช้ให้แอป (ตัวจำกัดคำขอใช้ค่านี้)
awk -v ranges="$RANGES" '
  !done && $0 == "{" { print; print "\tservers {"; print "\t\ttrusted_proxies static " ranges; print "\t\tclient_ip_headers CF-Connecting-IP"; print "\t}"; done = 1; next }
  { print }
  /^[\t ]*flush_interval -1/ { print "\t\theader_up X-Forwarded-For {client_ip}" }
' "$DIR/Caddyfile" > "$OUT/Caddyfile.cloudflare"
grep -q 'trusted_proxies static' "$OUT/Caddyfile.cloudflare" && grep -q 'header_up X-Forwarded-For' "$OUT/Caddyfile.cloudflare" \
  || { echo "แก้ Caddyfile ไม่ครบ (รูปแบบไฟล์เปลี่ยน) — หยุด" >&2; exit 1; }

cat > "$OUT/compose.cloudflare.yml" <<YML
services:
  caddy:
    volumes:
      - $OUT/Caddyfile.cloudflare:/etc/caddy/Caddyfile:ro
YML

compose() { docker compose -f "$DIR/docker-compose.yml" -f "$OUT/compose.cloudflare.yml" "$@"; }
compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
echo "ตรวจผ่าน: $OUT/Caddyfile.cloudflare"
if [ "${1:-}" = "--apply" ]; then
  compose up -d --force-recreate caddy
  echo "สลับแล้ว — เปิดเว็บตรวจ แล้วค่อยเปิดเมฆสีส้มใน Cloudflare"
  echo "⚠ คำสั่ง docker compose up ที่ใช้ไฟล์หลักไฟล์เดียวจะสลับกลับเป็นค่าเดิม"
else
  echo "ยังไม่เปลี่ยนของจริง — ใช้จริงให้เติม --apply"
fi
