# 14 — ความเข้ากันของเฟิร์มแวร์ wf-1.0.0 / wf-1.0.1 / sb-2.0.0

ตรวจจากซอร์สโค้ดของสเก็ตช์เดิมในรีโป (ไม่ได้อ่านจากเครื่องจริง) — **การอัปเกรดบนเครื่องจริงยังไม่ได้ทดสอบ**

| หัวข้อ | wf-1.0.0 (Office, `attendance_esp32_workforce`) | wf-1.0.1 (Medina / Madaguscar / Brittany) | sb-2.0.0 (`smartboss_fingerprint`) |
|---|---|---|---|
| Device Identity (NVS ns `wf_ident`) | `sk` (64B Ed25519), `did`, `seq` | เหมือนกัน | **อ่านคีย์ชุดเดิม** + เพิ่ม `dcode` |
| คีย์ใหม่ที่เพิ่ม | — | — | ns `wf_ack` (outbox ACK ≤4), `dcode`; ไม่แก้/ไม่ลบคีย์เดิม |
| Prefs `atd` / `server_url` | ใช้ | ไม่ใช้ (ค่าคงที่ใน sketch) | ใช้ค่าเดิมถ้ามี มิฉะนั้นค่าเริ่มต้นเดียวกัน |
| Server URL เริ่มต้น | ตั้งในโค้ด | `https://device.smartboss.in.th` | `https://device.smartboss.in.th` (เท่ากัน) |
| Wi-Fi | ฝัง SSID/รหัสในโค้ด (**ห้ามคัดลอกไปที่ใดๆ**) | ใช้ credential ที่เก็บของ ESP + portal `FP-GLT-00x` | WiFiManager `autoConnect` — ใช้ credential เดิมที่เก็บใน NVS ของ WiFi ได้; ถ้าเชื่อมไม่ได้เปิด AP `SB-FP-xxxx` |
| Device ID/รหัสสาขา | ฝัง `OFFICE` | ฝัง `GLT-00x` | ไม่ฝัง — ใช้ `dcode`/`did` จาก NVS ที่ server ออกให้ตอน Activate |
| คำสั่งจาก server | ENROLL/DELETE/CLEAR | เหมือนกัน | + SYNC_TEMPLATE, UPLOAD_TEMPLATE (ใช้เมื่อเปิดฟีเจอร์เท่านั้น); รุ่นเก่าที่ไม่รู้จักคำสั่งใหม่ไม่เคยถูกส่ง (server ส่ง SYNC เฉพาะเครื่องที่ heartbeat รายงาน `sensor_capacity`) |
| Heartbeat | ไม่รายงานความจุ/bitmap | เหมือนเดิม | + `sensor_capacity`, `sensor_slots`; server รับได้ทั้งแบบมี/ไม่มี (ทดสอบแล้ว) |

## Partition / NVS
- ทุกตารางพาร์ทิชันมาตรฐานของ Arduino-ESP32 ที่ใช้อยู่ (default, min_spiffs, huge_app) วาง **NVS ที่ 0x9000 ขนาด 0x5000 (20 KB)** → เปลี่ยน Partition Scheme **ไม่ย้าย/ไม่ลบ NVS**
- sb-2.0.0 ขนาด 1.43 MB > slot app ของ Default (1.2 MB) → **ต้องใช้ Huge APP** (ไม่มี OTA, SPIFFS 1 MB — เฟิร์มแวร์เดิมไม่ใช้ OTA/SPIFFS จึงไม่มีข้อมูลหาย)
- ห้ามอัปโหลดภาพ merged/factory (จะเขียนทับ NVS) — ใช้ภาพ app-only `dist/smartboss_fingerprint-sb-2.0.0.app.bin` ที่ 0x10000 หรืออัปโหลดจาก Arduino IDE
- **ห้ามเปิด "Erase All Flash Before Sketch Upload"** ไม่ว่ากรณีใด — จะลบ private key ต้อง Activate ใหม่
- ความจุ NVS 20 KB: identity ~0.2 KB + outbox สูงสุด 4×~1.3 KB + Wi-Fi/อื่นๆ — เหลือเผื่อ; ถ้าเขียน NVS ล้มเหลว ACK ยังค้างใน RAM และส่งต่อได้ (หายเฉพาะกรณีรีบูตก่อนส่ง → server หมดเวลาแล้วส่งงานซ้ำ ไม่เสียหาย)

## การย้อนกลับ
อัปโหลด wf-1.0.1 กลับ (Arduino IDE ตามเดิม) — คีย์ใหม่ `wf_ack`/`dcode` ถูกเมินโดยรุ่นเก่า ไม่ต้องลบ; identity ใช้ต่อได้ ฟีเจอร์ปิดอยู่จึงไม่มีงาน SYNC ค้างที่ต้องจัดการ

## ความเสี่ยงที่ยังเหลือ (ต้องยืนยันบนเครื่อง GLT-003/004 ตอน UAT)
1. หลังอัปเกรด เครื่องยังเชื่อม Wi-Fi/ส่ง heartbeat ด้วย Device ID เดิมจริงหรือไม่
2. พาร์ทิชันของเครื่องจริงตรงตามตารางมาตรฐาน (ตรวจจาก Serial boot log: `Partition Table`)
3. ตารางที่ปรับเอง (custom partitions.csv) ในเครื่องจริง ไม่มีใน repo — ถ้ามี ต้องเทียบ offset NVS ก่อน
