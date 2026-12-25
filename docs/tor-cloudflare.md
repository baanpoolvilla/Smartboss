# เปิด Cloudflare ให้ smartboss.in.th (TOR แถว 133 WAF/Anti-DDoS, แถว 151 CDN)

**สถานะ 25 ธ.ค. 2569:** โดเมนใช้ name server ของ Cloudflare แล้ว เมฆยังสีเทาทั้งหมด (ยังไม่ได้ป้องกันอะไร) · โค้ดฝั่งเครื่องพร้อม แต่ยังไม่ได้ลงเครื่องจริง · **สองแถวนี้เขียวได้เมื่อทำครบคู่มือนี้แล้ว**

ทำนอกเวลางาน เผื่อเวลา 1 ชั่วโมง ทำตามลำดับ ข้อไหนไม่ผ่านให้หยุด

**กฎสองข้อที่ห้ามพลาด**
- `device.smartboss.in.th` ต้องเป็น**เมฆสีเทา**ตลอด เครื่องสแกนนิ้วผ่านการตรวจของ Cloudflare ไม่ได้
- **ห้าม**ตั้งไฟร์วอลล์ให้เครื่องรับเฉพาะ IP ของ Cloudflare เครื่องสแกนจะต่อไม่ได้

แก้เฉพาะโดเมน `smartboss.in.th` เท่านั้น ไม่แตะโดเมนอื่นในบัญชี

## 1. ก่อนเริ่ม: จดค่าไว้

1. ในเว็บ SmartBoss เปิด `/admin/security` (ทำทุกบริษัทที่ใช้หน้าเงินเดือน) ดูว่ามีรายการ **IP ที่เปิดหน้าเงินเดือนได้** ไหม
   - ถ้ามี: หลังเปิด Cloudflare เครื่องในออฟฟิศอาจเปลี่ยนไปใช้ IP แบบ IPv6 (มีเครื่องหมาย `:`) แล้วเปิดหน้าเงินเดือนไม่ได้ ให้ดูข้อ 6
2. จด IP ของตัวเองที่หน้านั้นแสดง

## 2. ที่เครื่องเซิร์ฟเวอร์: ลงโค้ดและโหลดค่า

ต้องมีโค้ดชุดนี้บน `main` ก่อน (ให้ผู้พัฒนารวมและ push ให้)

```bash
cd /opt/smartboss
sudo -u smartboss bash deploy/release.sh
sudo -u smartboss bash deploy/enable-cloudflare.sh
sudo -u smartboss bash deploy/enable-cloudflare.sh --apply
```

ต้องเห็น `รายการ IP ของ Cloudflare ตรง`, `Caddyfile ตรวจผ่าน` และ `โหลดค่าใหม่แล้ว` · เว็บสะดุดไม่กี่วินาที

ให้เซิร์ฟเวอร์คุยกับที่เก็บไฟล์ของตัวเองตรง ๆ ไม่ต้องอ้อมออกไปผ่าน Cloudflare:

```bash
sudo grep -E '^(S3|STORAGE)_ENDPOINT' /etc/smartboss/smartboss.env
```

ถ้าขึ้น `https://files.smartboss.in.th` ให้รัน (ครั้งเดียว):

```bash
echo "127.0.0.1 files.smartboss.in.th" | sudo tee -a /etc/hosts
getent hosts files.smartboss.in.th     # ต้องขึ้น 127.0.0.1
head -5 /etc/hosts
```

ถ้าหัวไฟล์ `/etc/hosts` เขียนถึง `cloud-init` / `manage_etc_hosts` ค่านี้จะหายเมื่อรีสตาร์ตเครื่อง ให้เพิ่มบรรทัดเดียวกันใน `/etc/cloud/templates/hosts.debian.tmpl` ด้วย

ตรวจใบรับรองของเครื่องเรา (ต้องผ่านก่อนเปิดเมฆส้ม):

```bash
for h in smartboss.in.th www.smartboss.in.th app.smartboss.in.th files.smartboss.in.th; do
  echo "== $h"; echo | openssl s_client -connect 127.0.0.1:443 -servername $h -verify_hostname $h 2>/dev/null \
    | grep -m1 'Verify return code'; echo | openssl s_client -connect 127.0.0.1:443 -servername $h 2>/dev/null | openssl x509 -noout -enddate
done
```

ทุกชื่อต้องขึ้น `Verify return code: 0 (ok)` และวันหมดอายุในอนาคต

แล้วเปิดเว็บ ล็อกอิน เปิดรูปแนบ อัปโหลดรูป — ต้องใช้ได้เหมือนเดิม

## 3. ใน Cloudflare: ตั้งค่าก่อนเปิดเมฆ

เข้า dash.cloudflare.com → เลือก `smartboss.in.th` (ชื่อเมนูอาจย้ายที่ ใช้ช่องค้นหาด้านบนได้)

| เมนู | ตั้งเป็น | ทำไม |
|---|---|---|
| SSL/TLS › Overview | **Full (strict)** | โหมด Flexible ทำให้เว็บวนไม่จบ |
| SSL/TLS › Edge Certificates › Always Use HTTPS | **ปิด** | เครื่องเราเด้งไป https ให้อยู่แล้ว และใช้ port 80 ต่ออายุใบรับรอง |
| SSL/TLS › Edge Certificates › Minimum TLS Version | **1.2** (ดูหมายเหตุ TLS ข้างล่าง) | |
| Caching › Configuration › Browser Cache TTL | **Respect Existing Headers** | ไม่งั้นหน้าเว็บเก่าค้างในเครื่องผู้ใช้ |
| Speed › Rocket Loader | **ปิด** | ทำให้หน้าเว็บเสีย |
| Scrape Shield › Email Obfuscation | **ปิด** | ทำให้หน้าเว็บเสีย |
| Security › Bots › Bot Fight Mode | **ปิด** | อาจบล็อก LINE, Stripe, n8n |

**บังคับทำก่อนเปิดเมฆส้ม** — **Caching › Cache Rules › Create rule** ชื่อ `no-cache-api-files` กด Edit expression วาง:

```
(starts_with(http.request.uri.path, "/api/")) or (http.host eq "files.smartboss.in.th")
```

เลือก **Bypass cache** แล้ว Deploy (กันรูปและไฟล์แนบส่วนตัวถูกเก็บสำเนาไว้ที่ Cloudflare)

**Security › WAF › Rate limiting rules** (ฟรีได้ 1 กฎ): เมื่อ `URI Path` **equals** `/api/auth/login` · เกิน **20** คำขอใน **10 วินาที** ต่อ IP → **Block** 10 วินาที
อย่าใช้ `/api/auth/*` เพราะรวมการต่ออายุการล็อกอิน และทั้งออฟฟิศใช้ IP เดียวกัน

**Security › WAF › Managed rules**: ตรวจว่า **Cloudflare Free Managed Ruleset** เปิดอยู่

## 4. เปิดเมฆสีส้ม ทีละกลุ่ม

DNS › Records → กด Edit ที่แถวนั้น → สลับ Proxy status เป็นส้ม → Save · รอ 5 นาที ตรวจ แล้วค่อยทำกลุ่มถัดไป

| ลำดับ | ชื่อ | ตรวจ |
|---|---|---|
| 1 | `smartboss.in.th` และ `www` | หน้าแนะนำระบบเปิดได้ |
| 2 | `app` | ข้อ 5 ทุกข้อ |
| 3 | `files` | เปิดรูปเก่า รูปใหม่ ดาวน์โหลดไฟล์ อัปโหลดรูปและไฟล์ **แล้วตรวจข้อ 5.7 ทันที** |
| ✋ | `device` | **ไม่เปิด** |

## 5. ตรวจหลังเปิด

1. ล็อกอิน ออกแล้วล็อกอินใหม่
2. เปิดแชทสองเครื่อง ส่งข้อความ ต้องเด้งเองโดยไม่รีเฟรช (รอ 3 นาทีแล้วลองอีกครั้ง)
3. **`/admin/security` ต้องแสดง IP ของคุณเอง** (เทียบกับ whatismyipaddress.com) ถ้าแสดง IP ที่ขึ้นต้น `104.`, `172.6x.`, `162.158.` แปลว่าเป็น IP ของ Cloudflare → ถอยกลับ (ข้อ 7)
4. `/admin/audit` การล็อกอินล่าสุดเป็น IP จริง
5. เครื่องสแกนนิ้ว: สแกนหนึ่งครั้ง เวลาต้องเข้าระบบ
6. ถ้าใช้ LINE / Stripe / n8n: ส่งทดสอบ · ถ้าไม่เข้า ดู Cloudflare › Security › Events ว่าถูกบล็อกไหม
7. **ไฟล์ส่วนตัวต้องไม่ถูกเก็บสำเนา** (สำคัญที่สุด): เปิดเว็บด้วย Chrome กด F12 › Network ติ๊ก **Disable cache** → เปิดรูปแนบหนึ่งรูป แล้วรีเฟรช 2 ครั้ง
   กดดูคำขอ `/api/files/...` และคำขอที่ไป `files.smartboss.in.th` → Headers: `cf-cache-status` **ห้ามเป็น `HIT`** (เป็น `DYNAMIC` / `BYPASS` หรือไม่มีหัวนี้)
   ถ้าเป็น `HIT` → ถอยกลับ (ข้อ 7) แล้วตรวจ Cache Rule
8. CDN ทำงาน: ใน Network เลือกไฟล์ใต้ `/_next/static/` ต้องมี `server: cloudflare` และรีเฟรชซ้ำแล้ว `cf-cache-status: HIT`

แคปหน้าจอข้อ 7–8 และหน้า Security ของ Cloudflare เก็บเป็นหลักฐาน TOR

## 6. ถ้ามีรายการ IP หน้าเงินเดือน

เปิด `/admin/security` ถ้า IP ที่แสดงมี `:` ให้เพิ่มเข้ารายการ โดยใส่สี่กลุ่มแรกตามด้วย `*` เช่น `2001:fb1:14a:9c3:*`
ผู้ให้บริการเน็ตบ้านอาจเปลี่ยนเลขนี้ได้ ถ้าเข้าไม่ได้อีกให้เพิ่มใหม่ · เจ้าของที่เข้าหน้า `/admin/security` จากที่ไหนก็แก้รายการได้

## 7. ถอยกลับ

1. **DNS › Records → สลับเมฆกลับเป็นสีเทา** ทุกชื่อที่เปิด — มีผลภายในราว 5 นาที เท่านี้พอ
2. ค่าในเครื่องปล่อยไว้ได้ (เมฆเทาแล้วไม่มีผลอะไร) บรรทัดใน `/etc/hosts` ก็ปล่อยได้

## 8. ดูต่อในสัปดาห์แรกและหลังจากนั้น

- **ใบรับรอง:** เครื่องเรายังต่ออายุเองผ่าน port 80 (ห้ามปิด port 80 · ห้ามเปิด Always Use HTTPS) รันคำสั่งตรวจในข้อ 2 เดือนละครั้ง วันหมดอายุต้องเหลือเกิน 25 วัน ถ้าเหลือน้อยกว่า:
  `sudo -u smartboss docker compose -f /opt/smartboss/deploy/docker-compose.yml logs --tail=100 caddy`
  ถ้าหมดอายุ ผู้ใช้จะเห็น Error 526 → สลับเมฆเป็นเทาแล้วแจ้งผู้พัฒนา
- **รายการ IP ของ Cloudflare** นาน ๆ เปลี่ยนที: `sudo -u smartboss bash deploy/enable-cloudflare.sh` ถ้าบอกว่าไม่ตรง ให้ผู้พัฒนาแก้ `deploy/Caddyfile`
- **ขึ้น server ใหม่:** ต้องเพิ่มบรรทัด `/etc/hosts` ในข้อ 2 ด้วย

## ข้อจำกัดที่ควรรู้

- อัปโหลดผ่าน Cloudflare ฟรีได้สูงสุด 100MB ระบบเราจำกัด 25MB จึงไม่กระทบ
- Cloudflare ตัดคำขอที่เซิร์ฟเวอร์ไม่ตอบเกิน **100 วินาที** (Error 524) · แชทสดไม่โดน (ส่งสัญญาณทุก 25 วินาที) · งานที่อาจโดน:
  - AI วิเคราะห์โฆษณาช่วงยาว ๆ — เซิร์ฟเวอร์ยังทำต่อและบันทึกผล ให้รอสักครู่แล้วรีเฟรชดูในรายการรายงานก่อนกดซ้ำ
  - เปิดดูวิดีโอใหญ่ที่ต้องแปลงก่อน (เช่น จาก iPhone) ครั้งแรก — แปลงได้นานสุด 5 นาที เซิร์ฟเวอร์เก็บผลไว้ ให้รอแล้วเปิดใหม่
- **หมายเหตุ TLS (TOR แถว 129):** เมื่อเมฆส้ม เบราว์เซอร์คุยกับ Cloudflare ค่า `APP_TLS_MIN` บนเครื่องไม่ได้กำหนดสิ่งที่ผู้ใช้เห็นอีกต่อไป ให้ตั้ง Minimum TLS Version ใน Cloudflare แทน · ถ้าตั้ง `APP_TLS_MIN=tls1.3` บนเครื่อง Cloudflare ยังต่อได้ (ใช้ TLS 1.3 กับเครื่องเรา ต้องเปิด SSL/TLS › Edge Certificates › TLS 1.3 ไว้)
- คนที่รู้ IP ของเครื่องยังยิงตรงข้าม Cloudflare ได้ (IP หาได้จาก `device` ที่เป็นเมฆเทา) การป้องกัน DDoS จึงไม่สมบูรณ์ · ทางปิดช่องนี้คือแยกเครื่องสแกนไปคนละ IP แล้วค่อยจำกัด ต้องออกแบบเพิ่ม
