# 04 · ติดตั้งเฟิร์มแวร์ (ไฟล์เดียว ใช้กับทั้ง 4 เครื่อง)

โฟลเดอร์: `attendance/ESP/smartboss_fingerprint/` · เวอร์ชัน `sb-2.0.0`
GLT-001 Office · GLT-002 Medina · GLT-003 Madaguscar · GLT-004 Brittany — **แฟลชไฟล์เดียวกันทั้งหมด** ความต่างระหว่างเครื่องมาจาก Activation Token เท่านั้น
(ไม่มี Device ID ฮาร์ดโค้ด · ไม่มี Wi-Fi SSID/รหัสผ่านในโค้ด · ไม่มี API key ร่วม)

## สถานะการตรวจ
| รายการ | สถานะ |
|---|---|
| คอมไพล์ (PlatformIO, Arduino-ESP32 **3.3.13**, esp32dev, Huge APP) | 🟢 ผ่าน — Flash 45.4% (1.43 MB/3 MB), RAM 18.5% |
| ลิงก์ libsodium (Ed25519→X25519, scalarmult) + mbedTLS GCM | 🟢 ผ่าน |
| Crypto self-test ตอนบูต (เวกเตอร์ที่สร้างจาก server จริง) | 🟡 เขียนแล้ว + เวกเตอร์ตรวจฝั่ง server ผ่าน — **ยังไม่เคยรันบน ESP32** |
| ทำงานกับ AS608 / LCD / buzzer จริง | ⚪ **UNTESTED** (ไม่มีฮาร์ดแวร์) |
| Arduino-ESP32 core 4.x | ❌ ยังไม่รองรับ (mbedTLS 4 ย้าย GCM เป็น private API) — ใช้ 3.x |

## ไลบรารี (Arduino IDE → Library Manager)
ArduinoJson **7.x** · WiFiManager (tzapu) 2.0.17+ · Adafruit Fingerprint Sensor Library 2.1+ · LiquidCrystal_I2C (marcoschwartz) · libsodium มากับ core (ไม่ต้องลง)

## ค่า Arduino IDE (ต้องตรงกับของเดิม)
Board **ESP32 Dev Module** · Flash 4MB · Partition **Huge APP (3MB No OTA/1MB SPIFFS)** · Upload 460800 · Serial 115200
> ⚠️ ห้ามเปลี่ยน Partition Scheme และ **ห้ามติ๊ก “Erase All Flash Before Sketch Upload”** — NVS (กุญแจ Ed25519 + sequence) อยู่ในพาร์ทิชันที่ตำแหน่งเดิม
> เปลี่ยนแล้วเครื่องจะ “ลืมตัวตน” ต้องออก Activation Token ใหม่ (และ sequence รีเซ็ต)

## ขั้นตอน
### เครื่องที่ใช้ `attendance_esp32_workforce` อยู่แล้ว (มีกุญแจใน NVS)
1. เปิด `smartboss_fingerprint.ino` → Upload ทับ (หรือ `esptool write_flash 0x10000 dist/smartboss_fingerprint-sb-2.0.0.app.bin` — เขียนเฉพาะแอป ไม่แตะ NVS)
2. เครื่องใช้ Wi-Fi ที่จำไว้ + กุญแจเดิม **ไม่ต้อง activate ใหม่** · ชื่อบนจอมาจาก server (`device_code`) หลังเปิดเครื่องครั้งแรกอาจแสดงรหัสย่อ 8 ตัว
### เครื่องที่ยังใช้เฟิร์มแวร์รุ่นเก่า (`attendance_esp32_wifi` + X-Device-Key)
1. หน้าเว็บ: ตั้งค่า → เครื่องสแกน → ลงทะเบียนเครื่อง (ถ้ายังไม่มี) → **ออกโทเคนผูกเครื่อง** (อายุ 1 ชม. ใช้ครั้งเดียว)
2. แฟลชไฟล์นี้ → เปิด Serial Monitor 115200 → วางโทเคนเมื่อจอขึ้น “Need token” (หรือกรอกใน portal)
3. ถ้า Wi-Fi ยังไม่เคยตั้ง: เครื่องเปิด AP ชื่อ `SB-FP-xxxx` — **ชื่อและรหัสผ่าน AP แสดงบนจอ LCD** (รหัสผ่านสร้างจาก MAC ของเครื่องนั้น ไม่ใช่ค่าตายตัวร่วม) → ต่อมือถือ → เลือก Wi-Fi, ตั้ง Server URL, วางโทเคน
4. จอขึ้น “Activated!” → เสร็จ

## พฤติกรรมของเฟิร์มแวร์
- สแกนมาก่อนเสมอ: งาน sync/ลบ/ซิงค์ทำเฉพาะตอนไม่มีนิ้ววาง ทีละ 1 งาน; การดึง/ถอดซองรันบน core 0
- ความจุเซนเซอร์อ่านจริงจาก ReadSysPara, ขนาด data packet อ่านจริง (ไม่เดา 128), bitmap slot อ่านจาก ReadIndexTable → ส่งใน heartbeat
- ไม่เขียนทับ slot ที่มีของ (กัน mis-binding) ยกเว้นเนื้อหาตรงกับที่ server ส่ง (กรณี ACK หายแล้วสั่งซ้ำ)
- เขียนแล้ว **อ่านกลับ → SHA-256 ตรง** จึง ACK; ไม่ตรงจะลบ slot นั้นทิ้งแล้ว ACK ล้มเหลว (`VERIFY_FAILED`)
- ACK เก็บใน NVS (outbox) ส่งซ้ำจนสำเร็จ → รอดเน็ตหลุด/ไฟดับ; รับคำสั่งได้หลายตัวต่อรอบ (R4)
- เน็ตหลุด: เครื่องไม่ล็อก (ต่อ Wi-Fi ใหม่ในพื้นหลัง) แต่ **การสแกนลงเวลาระหว่างออฟไลน์ไม่ถูกเก็บคิว** (ข้อจำกัดเดิมของเฟิร์มแวร์ทุกรุ่น — จอขึ้น “No Internet!”) · คิวออฟไลน์ของเหตุการณ์สแกนยังไม่ได้ทำในรอบนี้ (เฉพาะ sync/ACK/ลบ ที่ทนออฟไลน์)
- เฟิร์มแวร์ไม่ Serial.print template/กุญแจ/ซองใด ๆ
- ถ้า self-test crypto ไม่ผ่านตอนบูต: จอขึ้น “CRYPTO SELFTEST FAILED” เครื่องยังสแกนได้ แต่ปฏิเสธงาน sync/อัปโหลด

## ไฟล์
`smartboss_fingerprint.ino` (ฮาร์ดแวร์ + คำสั่ง) · `workforce_client.h` (เครือข่าย/คิว/outbox) · `sync_crypto.h` (ECIES) · `selftest_vector.h` (สร้างจาก `apps/workforce-api/tools/gen-firmware-selftest-vector.ts`) ·
`platformio.ini` (ตรวจคอมไพล์) · `dist/` (แอปที่คอมไพล์แล้ว + SHA256)

## ข้อควรระวังด้านความลับ
สเก็ตช์เก่า (`Medina/`, `Madaguscar/`, `Brittany/`, `attendance_esp32_wifi/`, `attendance_esp32_workforce/`) **ยังมี Wi-Fi SSID/รหัสผ่านฝังในซอร์ส** — ไม่ได้แก้ (เป็น repo `attendance/` แยก) · แนะนำเปลี่ยนรหัส Wi-Fi นั้นและเลิกใช้สเก็ตช์เหล่านั้น
