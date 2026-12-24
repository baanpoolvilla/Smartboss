# เปิดใช้ Cloudflare (TOR แถว 133 WAF/Anti-DDoS, แถว 151 CDN)

**สถานะ 24 ธ.ค. 2569:** เพิ่ม `smartboss.in.th` ใน Cloudflare แล้ว (แพ็กเกจฟรี) · DNS ครบ 5 ชื่อ (`@`, `www`, `app`, `files`, `device`) ตรงกับผู้ให้บริการเดิม เมฆเทาทั้งหมด · SSL = Full (strict) · Email Obfuscation และ Rocket Loader ปิด · WAF Managed Ruleset และ DDoS เปิดมาให้

ลำดับที่เหลือ:
1. เปลี่ยน nameserver ที่ผู้จดโดเมนเป็น `adam.ns.cloudflare.com` และ `rayne.ns.cloudflare.com` (เมฆยังเทา เว็บทำงานเหมือนเดิม)
2. รอ Cloudflare ขึ้นว่า Active แล้วตรวจเว็บ ไฟล์แนบ และเครื่องสแกน
3. ที่เครื่อง: `sudo bash deploy/enable-cloudflare.sh --apply`
4. เปิดเมฆสีส้มที่ `app`, `files`, `www`, `@` · **ห้ามเปิดที่ `device`**
5. เพิ่ม Rate limiting rule ของ `/api/auth/*`

รายละเอียดเดิมอยู่ข้างล่าง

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
