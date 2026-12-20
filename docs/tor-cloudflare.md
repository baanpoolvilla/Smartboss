# เปิดใช้ Cloudflare (TOR แถว 133 WAF/Anti-DDoS, แถว 151 CDN)

ยังไม่ได้เปิดใช้ เอกสารนี้คือขั้นตอนเมื่อพร้อม · ค่า TTL ของ DNS ควรตั้ง 300 ก่อนย้ายหนึ่งวัน

## สิ่งที่ต้องมี
- บัญชี Cloudflare (แพ็กเกจฟรีพอสำหรับเริ่ม)
- สิทธิ์แก้ nameserver ของโดเมน `smartboss.in.th`

## ขั้นตอน
1. เพิ่มโดเมนใน Cloudflare แล้ว**เทียบรายการ DNS ทุกตัวกับของเดิม** (`app`, `files`, `device`, `www`, โดเมนหลัก, และระเบียนอีเมลถ้ามี)
2. ตั้ง proxy (เมฆสีส้ม) เฉพาะ `app`, `files`, `www` และโดเมนหลัก
3. **`device` ต้องเป็นเมฆสีเทา (DNS only)** เครื่องสแกน ESP32 ผ่านการตรวจของ Cloudflare ไม่ได้
4. SSL/TLS › โหมด **Full (strict)** (ห้าม Flexible จะวนลูป)
5. เปลี่ยน nameserver ที่ผู้จดทะเบียนโดเมน
6. ปิด Rocket Loader และ Email Obfuscation (ทำให้หน้าเว็บแบบ React ทำงานผิด)
7. เปิด WAF Managed Ruleset และ Rate limiting rule สำหรับ `/api/auth/*`

## แก้ที่เครื่อง (ทำพร้อมกับการเปิดเมฆสีส้ม)
ไม่แก้ข้อนี้ ตัวจำกัดคำขอและประวัติการเข้าสู่ระบบจะเห็น IP ของ Cloudflare แทนของผู้ใช้

ใส่ในบล็อกบนสุดของ `deploy/Caddyfile` (ช่วง IP อ่านจาก https://www.cloudflare.com/ips/ วันที่ทำจริง):

```
{
	email {$ACME_EMAIL}
	servers {
		trusted_proxies static <ช่วง IPv4 และ IPv6 ของ Cloudflare คั่นด้วยช่องว่าง>
		client_ip_headers CF-Connecting-IP
	}
}
```

แล้วตรวจ: `docker compose -f deploy/docker-compose.yml run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`
และโหลดใหม่: `docker compose -f deploy/docker-compose.yml restart caddy`

## เรื่องที่ตรวจไว้แล้ว
- ท่อสด (`/api/realtime`) ส่งสัญญาณทุก 25 วินาที ต่ำกว่าเวลาตัดของ Cloudflare (100 วินาที)
- อัปโหลดสูงสุด 25MB ต่ำกว่าเพดานแพ็กเกจฟรี (100MB)
- ไฟล์ `/_next/static/*` มีหัว cache อยู่แล้ว Cloudflare จะทำ CDN ให้เอง · ห้ามตั้งกฎ cache กับ `/api/*`

## ตรวจหลังเปิด
- ล็อกอิน แชทรับข้อความสด อัปโหลดรูป เปิดไฟล์เก่า
- เครื่องสแกนส่งเวลาเข้า (log ของ `device`)
- `/admin/audit` เห็น IP จริงของผู้ใช้
- Caddy ต่ออายุใบรับรองได้ (ดู log ภายในสัปดาห์แรก)

## ถอยกลับ
เปลี่ยนเมฆสีส้มเป็นสีเทา มีผลภายในไม่กี่นาที
