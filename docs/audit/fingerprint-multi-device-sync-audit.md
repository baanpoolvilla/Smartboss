# Audit: Fingerprint Centralization & Multi-Device Sync

> สถานะเอกสาร: **Phase 1 — Audit และ Design เท่านั้น** (ยังไม่แก้โค้ด/DB/firmware ใดๆ รอการอนุมัติก่อนเริ่ม Implementation)
> วันที่ตรวจ: 2026-12-22 · ฐานโค้ด: `main` @ `e17d998b` (repo SmartBoss) + repo ซ้อน `attendance/` @ `a52be52` (firmware + ระบบ attendance เดิม)
> สัญลักษณ์: 🟢 รองรับแล้ว · 🟡 รองรับบางส่วน/ต้องตรวจเพิ่ม · 🔴 ยังไม่รองรับ/ต้องพัฒนาใหม่ · ⚪ ยังไม่มีหลักฐานยืนยัน

**ข้อจำกัดของการตรวจ**
- อ่านโค้ดอย่างเดียว ไม่ได้ต่อเครื่องจริง ไม่ได้เรียก API production ไม่ได้อ่านข้อมูลชีวมิติ ไม่ได้ compile firmware
- `attendance/` เป็น git repo แยก (nested) ที่ไม่ถูก track ใน repo หลัก — path ด้านล่างที่ขึ้นต้น `attendance/` อยู่ใน repo นั้น
- ไม่พบโฟลเดอร์ `ESP/` ที่ root ของ SmartBoss — ไฟล์ firmware จริงอยู่ที่ `attendance/ESP/...`
- ตัวเลขเรื่อง AS608 ที่มาจากความรู้ทั่วไป/datasheet (ไม่ใช่จากโค้ดหรือผลทดสอบ) ติดป้าย ⚪ ทุกจุด

---

## 1. Executive Summary

1. **ปัจจุบัน (ระบบใหม่ workforce) ลงทะเบียนครั้งเดียวใช้ได้เครื่องเดียว** Template อยู่ในเซ็นเซอร์ AS608 ของเครื่องนั้นเท่านั้น ฐานข้อมูลกลางเก็บแค่ "ใครอยู่ slot ไหนของเครื่องไหน" + hash (ซึ่ง firmware ไม่เคยส่ง)
2. พนักงานที่ลงทะเบียนที่ Office แล้วไปสแกนที่ Medina จะ **ไม่ถูกรู้จัก** — การสแกนถูกบันทึกเป็นหลักฐานแต่ไม่มีเจ้าของ จอขึ้น `NOT LINKED!`
3. **ระบบเดิม (`attendance_esp32_wifi` + `backend/server.js`) มี sync ข้ามเครื่องจริง** (commit `a52be52`) โดยเก็บ template เป็น base64 plaintext ใน `fp_users.fp_template` — ระบบใหม่ตัดออกโดยเจตนาเพราะเป็นข้อ Critical #4 ใน spec
4. โค้ดอ่าน/เขียน template ระดับ packet (`downloadTemplate`/`uploadTemplate`/`fpReadPacket`/`fpWritePacket`) **ยังอยู่ใน firmware ใหม่ครบ แต่ไม่มีใครเรียก**
5. README ของ firmware ใหม่อ้างว่า "spec ห้ามให้ template ออกจากเซ็นเซอร์" — **ตรวจกับ spec จริงแล้วไม่ใช่การห้ามเด็ดขาด** spec ระบุว่า "MVP enroll แยกต่อเครื่อง" และ "ถ้าจำเป็นต้อง sync จริงให้ใช้ encrypted vault + encrypt ต่อ device public key + audit ทุกครั้ง" (§6.2, `HR_ATTENDANCE_PAYROLL_REBUILD_SPEC_TH.md:344-347`) ดังนั้นเส้นทางที่ต้องการ **ได้รับอนุญาตโดย spec หากทำตามเงื่อนไข**
6. **ยังไม่มีหลักฐานว่า template จาก AS608 ตัวหนึ่งใช้ได้บน AS608 อีกตัว** (ไม่มีผลทดสอบในรีโป) — ต้องทำ PoC บนฮาร์ดแวร์จริงก่อนลงทุนพัฒนา
7. พบช่องโหว่ที่ **มีอยู่แล้วในระบบปัจจุบัน** ที่ควรแก้ไม่ว่าจะเลือกทางไหน: (a) ลาออกแล้ว **ไม่มีตัวสร้าง deletion job อัตโนมัติ** (b) command ที่หมดอายุทิ้ง enrollment `PENDING` ค้างและล็อก slot (c) WiFi credential ฝังใน source ของ Office/Medina
8. **คำแนะนำ:** แนวทาง A (vault กลางเข้ารหัสต่อ device public key) หลังผ่าน 2 เงื่อนไข — PoC ฮาร์ดแวร์ผ่าน และฝ่ายกฎหมาย/DPO อนุมัติ (ดู §14) ระหว่างรอ ใช้แนวทาง C ที่ปรับปรุง (ปุ่ม "ลงทะเบียนทุกเครื่อง" ในหน้าเดียว) ได้ทันที

---

## 2. Current Architecture (As-Is)

```mermaid
flowchart LR
  subgraph Branch[แต่ละสาขา ×4]
    S[AS608 sensor<br/>template อยู่ใน flash เซ็นเซอร์] -->|UART 57600| E[ESP32<br/>Ed25519 sk ใน NVS]
  end
  E -- "POST time-events:batch (template_slot)" --> API[workforce-api]
  API -- "GET commands / POST commands:ack" --> E
  API --> DB[(Postgres<br/>biometric_enrollments<br/>device_id+slot → employment<br/>ไม่มีตัว template)]
```

### 2.1 คำตอบ 11 ข้อ

| # | คำถาม | คำตอบ (ข้อเท็จจริง) | หลักฐาน |
|---|---|---|---|
| 1 | Template เก็บที่ไหน | เฉพาะใน flash ของเซ็นเซอร์ AS608 แต่ละตัว ผ่าน `finger.storeModel(id)` ไม่มีสำเนาที่อื่น | `attendance/ESP/attendance_esp32_workforce/attendance_esp32_workforce.ino:392`; `packages/workforce/db/migrations/0002_devices_and_raw_time.sql:134` ("ห้ามเก็บ template หรือภาพลายนิ้วมือใน cloud") |
| 2 | DB เก็บ template จริงหรือ slot mapping | เก็บ **slot mapping** (`device_id, template_slot → employment_id`) + คอลัมน์ `template_hash` (bytea, nullable) ไม่มีคอลัมน์ template/ภาพ | `0002_...sql:138-154`; `packages/workforce/db/src/schema/devices.ts:105-131` (comment บรรทัด 113); API ไม่คืน hash ออกไปด้วย `device.service.ts:367` |
| 3 | ลงทะเบียน 1 ครั้งใช้ได้กี่เครื่อง | **1 เครื่อง** คำสั่ง `ENROLL_BIOMETRIC` ผูกกับ `device_id` เดียว และ unique `(device_id, slot)` | `device.service.ts:197-243`; `0002_...sql:157-159` |
| 4 | แต่ละเครื่องมี DB นิ้วแยกกันไหม | **แยก** (เซ็นเซอร์ละชุด) และ slot ถูกจัดสรรแยกต่อเครื่อง | `apps/web/app/(shell)/hr/actions.ts:2754-2772` |
| 5 | มี sync template ข้ามเครื่องอยู่ไหม | **ไม่มี** ไม่มี endpoint รับ/ส่ง template; firmware ไม่เรียก `uploadTemplate` | `workforce_client.h:204-232` (poll รองรับแค่ 3 command); `.ino:469-473` (comment ยืนยัน); `ingestion.controller.ts:25-75` (มีแค่ time-events, heartbeats, sync-state, commands, commands:ack) |
| 6 | Enroll ที่ Office แล้วสแกนที่ Medina | **ไม่รู้จัก** — Medina จะ match ไม่เจอในเซ็นเซอร์ (`fingerSearch` ล้มเหลว → `-2`) ถ้าบังเอิญ match slot ที่คนอื่นถือ จะถูกผูกผิดคนตามตาราง slot ของ Medina | `.ino:517-531`; `ingestion.service.ts:203-213` (slot ไม่รู้จัก → `employment_id = null`); `.ino:333-340` (จอ `NOT LINKED!`) |
| 7 | Slot ซ้ำข้ามเครื่องมีปัญหาไหม | **ไม่มี** ในโมเดลปัจจุบัน เพราะ slot ถูก scope ด้วย `device_id` (partial unique index เฉพาะ PENDING/ACTIVE) แต่จะ **กลายเป็นปัญหาทันทีที่ copy template** ถ้าไม่ map slot ต่อเครื่อง (ระบบเดิมใช้ `finger_id` เดียวทั้งระบบเลยไม่มีปัญหานี้) | `0002_...sql:157-159`; `backend/server.js:663-664` |
| 8 | เพิ่มเครื่องใหม่ ดึงพนักงานเดิมอย่างไร | **ไม่ดึง** ต้อง activate token แล้ว enroll ทีละคนที่เครื่องใหม่ | `attendance/ESP/README-TH.txt:28` |
| 9 | ลาออกแล้วลบนิ้วทุกเครื่องไหม | **ไม่อัตโนมัติ** ตอน terminate มีแค่ publish event `people.employment.terminated` และ comment ว่า "Phase 2 ผูก consumer" — grep ทั้ง repo ไม่พบ consumer; มีเฉพาะปุ่มกดลบด้วยมือ (HR) ซึ่งสร้าง job ครบทุกเครื่อง | `apps/workforce-api/src/people/people.service.ts:333-340`; `device.service.ts:282-331`; ปุ่ม: `apps/web/app/(shell)/hr/employees/[id]/page.tsx:885` |
| 10 | เครื่อง Offline | **สแกน:** firmware ใหม่ (Arduino) ไม่มี offline queue — ถ้า WiFi/HTTP ล้มจอขึ้น `No Internet!`/`Server Error!` **ไม่บันทึก** (`.ino:313-331`). ESP-IDF firmware (`workforce/firmware/esp32-fingerprint`) ออกแบบมีคิว 100,000 event แต่ README ระบุยังไม่เคย build/flash. **คำสั่ง:** command ค้างที่ server จนหมดอายุ (enroll 10 นาที, delete 7 วัน) | `device.service.ts:232,293`; `workforce/firmware/esp32-fingerprint/README.md` |
| 11 | ข้อกำหนดห้ามนำ template ออกจากเซ็นเซอร์ | **มี แต่เป็น "default ห้าม plaintext" ไม่ใช่ห้ามเด็ดขาด** เหตุผล: (ก) ระบบเดิมเก็บ base64 plaintext แล้วแจกทุกเครื่อง = Critical #4; (ข) ข้อมูลชีวมิติเป็น Sensitive (PDPA). ทางออกที่ spec เปิดไว้: encrypted vault + encrypt ต่อ device public key + audit | `HR_ATTENDANCE_PAYROLL_REBUILD_SPEC_TH.md:131,142,344-347`; `Guide/02_WORKFLOWS_AND_STATE_MACHINES.md:110-115`; `Guide/05_SECURITY_OPERATIONS_TESTING_ROADMAP.md:15,25,53` |

> ข้อสังเกต: README/comment ใน firmware ใหม่เขียนว่า "spec ห้ามให้ template ออกจากตัวเซนเซอร์" (`README.md:26-27`, `.ino:471`) ซึ่ง **เข้มกว่าที่ spec เขียนจริง** ควรแก้ถ้อยคำเมื่อได้ข้อสรุป เพื่อไม่ให้ทีมเข้าใจว่าเป็นข้อห้ามเด็ดขาด

### 2.2 ประเด็นเสี่ยงที่ตรวจพบในระบบปัจจุบัน (ไม่เกี่ยวกับ sync แต่กระทบการออกแบบ)

| # | ประเด็น | หลักฐาน | สถานะ |
|---|---|---|---|
| R1 | ไม่มีตัวสร้าง deletion job ตอนลาออก — template ของคนลาออกค้างในเซ็นเซอร์ทุกเครื่องจนกว่า HR จะกดเอง | `people.service.ts:333` | 🔴 |
| R2 | ไม่มี job หมดอายุ command: `ENROLL` ที่หมดอายุเปลี่ยนแค่ตอนมี ack มาช้า (`ingestion.service.ts:444-447`) ถ้าไม่มี ack enrollment ค้าง `PENDING` ตลอด และ unique index (PENDING/ACTIVE) ล็อก slot นั้นไว้ | `ingestion.service.ts:444`; `0002_...sql:157-159`; grep ไม่พบ sweep/cron | 🔴 |
| R3 | `ENROLL` ack ไม่มี `template_hash` เพราะ firmware ไม่ได้อ่าน template — `template_hash` เป็น NULL ตลอด จึง **ยืนยันไม่ได้ว่าเซ็นเซอร์มี template ตรงกับที่ DB เข้าใจ** | `workforce_client.h:240-244` | 🟡 |
| R4 | Firmware poll หยิบคำสั่งแรกคำสั่งเดียวต่อรอบ (`items[0]`) ทั้งที่ server คืนได้ 20 และถ้า ack หาย คำสั่งสถานะ `DELIVERED` จะถูกส่งซ้ำ → `ENROLL` ซ้ำจะให้พนักงานวางนิ้วอีกรอบ | `workforce_client.h:217`; `device.repository.ts:277-294` | 🟡 |
| R5 | UI จำกัด slot ที่ 1–999 (ค่าคงที่) แต่ไม่ได้อ่านความจุจริงของเซ็นเซอร์ (`getParameters` ไม่ถูกเรียก) | `actions.ts:2764-2768`; grep `.ino` ไม่พบ | 🟡 (ขัดกฎ "ห้าม hard code" ของโปรเจกต์ด้วย) |
| R6 | WiFi SSID/password ฝังใน source ของ `attendance_esp32_workforce` และ `Medina` (Office/ระบบเดิมด้วย) ขณะที่ spec ระบุเป็น Critical #2 | `attendance/ESP/Medina/Medina.ino:58-59`; `attendance_esp32_workforce.ino:70-71` | 🔴 |
| R7 | Firmware ทุกตัว (Arduino) ยังไม่เคยทดสอบกับบอร์ด/เซิร์ฟเวอร์จริงตามเอกสารของตัวเอง แต่ผู้ใช้แจ้งว่า Office และ Medina ผูกระบบแล้ว → **ไม่มีผลทดสอบในรีโปที่ยืนยัน**; อาจมีเวอร์ชันที่ flash จริงต่างจาก source | `attendance/ESP/README-TH.txt:36`; `README.md:99-102` | ⚪ |
| R8 | Office ใช้ source `wf-1.0.0` ส่วนสาขาเป็น `wf-1.0.1` (version drift) และ source ของ Office ไม่มี `BRANCH_CODE`/`lcdMutex` | diff `.ino` (บรรทัด 66, 598-600) | 🟡 |
| R9 | Arduino firmware เก็บ `sk` ใน NVS ผ่าน `Preferences` — **ไม่พบหลักฐานว่าเปิด NVS/flash encryption** (ฝั่ง ESP-IDF เปิด `CONFIG_NVS_ENCRYPTION=y`) | `workforce_client.h:71-77,124-126`; `workforce/firmware/.../sdkconfig.defaults:13` | ⚪ |

---

## 3. Gap Analysis & เปรียบเทียบระบบเก่า vs ใหม่

### 3.1 ฟังก์ชัน/API ที่สั่งตรวจ

| รายการ | ระบบเดิม `attendance_esp32_wifi` / `backend/server.js` | ระบบใหม่ `attendance_esp32_workforce` / workforce-api | สถานะนำกลับมาใช้ |
|---|---|---|---|
| `fpReadPacket()` | มี `…wifi.ino:252` | **ยังมี** `…workforce.ino:226-256` (ไม่มีผู้เรียก) | 🟢 ใช้ต่อได้ — แต่มีข้อสังเกต: อ่านแล้ว **ทิ้ง checksum ไม่ตรวจ** (`:252-253`) และ buffer 300B/แพ็กเก็ต ต้องเสริมการตรวจก่อนใช้จริง |
| `fpWritePacket()` | `…wifi.ino:285` | **ยังมี** `…workforce.ino:259-271` | 🟢 |
| `downloadTemplate()` | `…wifi.ino:300` (`loadModel`→`getModel`/UpChar→อ่านแพ็กเก็ต) | **ยังมี** `:274-287` | 🟡 ต้องเพิ่มการตรวจ ack ของ UpChar และตรวจขนาด/CRC; ปัจจุบัน `return total >= TEMPLATE_SIZE` ไม่ตรวจความถูกต้อง |
| `uploadTemplate()` | `…wifi.ino:316` (DownChar buf1 → 128B chunks → `storeModel`) | **ยังมี** `:290-306` | 🟡 ไม่ตรวจ ack หลังส่งข้อมูลแต่ละแพ็กเก็ต ไม่ตรวจว่า slot ว่าง และไม่ verify หลังเขียน |
| `syncTemplates()` | `…wifi.ino:510-552` pull ทั้งชุดทุกครั้งที่ version เปลี่ยน (ไม่ใช่ delta) | **ถูกนำออก** (comment `:469-473`) | 🔴 ต้องเขียนใหม่ เป็นรายคำสั่ง/รายคน ไม่ใช่ full resync |
| `/api/sync-templates` | `backend/server.js:660-671` ส่ง template ทุกคนเป็น plaintext JSON | **ไม่มี** | 🔴 พัฒนาใหม่แบบเข้ารหัสต่อเครื่อง |
| `/api/sync-check` | `server.js:644-658` ตรวจ version + ลงทะเบียนเครื่องใน `devices` | แทนที่ด้วย `GET /device-ingestion/sync-state` + `heartbeats` (`ingestion.controller.ts:42-57`) แต่ **sync-state คืนแค่ acked_sequence** ไม่เกี่ยวกับ template (`ingestion.service.ts:359-383`) | 🟡 |
| `/api/enroll-complete` | `server.js:580-594` รับ template base64 + bump version | แทนที่ด้วย `POST commands:ack` (`ingestion.controller.ts:66`) ไม่รับ template | 🟡 ต้องขยาย schema (ดู §9) |
| `ENROLL_BIOMETRIC` | ไม่มี (ใช้ queue ใน RAM `enrollQueue`) | 🟢 มี: command + nonce + expiry + ผูกเครื่อง (`device.service.ts:234-243`, `workforce_client.h:227`, `.ino:430-437`) | 🟢 |
| `DELETE_BIOMETRIC` | ไม่มี (ลบแถวใน DB เท่านั้น `server.js:731`) | 🟢 มี + deletion job ต่อเครื่อง (`device.service.ts:282-331`, `.ino:438-446`) | 🟢 ใช้ต่อได้; 🔴 เรื่องตัวสร้างอัตโนมัติ (R1) |
| `CLEAR_SENSOR` | ผ่าน flag RAM `sensorClearPending` (`server.js:610-627`) | 🟢 มีเป็น command (`.ino:447-455`) แต่ **ไม่มีทาง trigger จาก UI/API** — ค้นไม่พบ endpoint ที่สร้าง command ชนิดนี้ (grep ทั้ง repo พบ `CLEAR_SENSOR` แค่ใน enum `contracts/src/devices.ts:110`, migration และ firmware; service สร้างแค่ ENROLL/DELETE) | 🟡 |
| Device Command ACK | `…/enroll-complete` ไม่มี nonce | 🟢 `commands:ack` nonce ใช้ครั้งเดียว กัน replay (`ingestion.service.ts:427-494`) | 🟢 |

### 3.2 เหตุผลด้านความปลอดภัยที่เปลี่ยน architecture

อ้างจาก `HR_ATTENDANCE_PAYROLL_REBUILD_SPEC_TH.md:131-142`:
- template เป็น base64 plaintext ใน `fp_users.fp_template` และส่งให้ **ทุกเครื่อง** (Critical #4)
- ทุกเครื่องใช้ `X-Device-Key` ร่วมกัน และ `DEVICE_KEY_REQUIRED` ไม่บังคับ (`backend/server.js:12,183-190`) — คนที่ได้ key จากเครื่องใดเครื่องหนึ่งก็ **ดึง template ทั้งบริษัท** ผ่าน `/api/sync-templates` ได้
- ไม่มี audit การดึง/คัดลอก template
- ไม่มี RLS/tenant isolation

### 3.3 Legacy code ที่ไม่ถูกเรียกใช้

| รายการ | ที่อยู่ |
|---|---|
| `fpReadPacket`, `fpWritePacket`, `downloadTemplate`, `uploadTemplate`, `FP_CMD_DOWNCHAR`, `TEMPLATE_SIZE` | `attendance_esp32_workforce.ino:107-110,226-306` (และสำเนาใน `Medina/Madaguscar/Brittany`) |
| `ENROLL`/`DELETE`/`CLEAR` มี switch รองรับ แต่ไม่มี type `SYNC`/`UPDATE_CONFIG`/`REBOOT` ฝั่ง firmware (ตกที่ `WF_CMD_UNSUPPORTED`) | `workforce_client.h:227-230`; `.ino:456-458` |
| `POST /legacy/attendance` (ปิดด้วย `LEGACY_INGEST_KEY` ว่าง) | `ingestion.controller.ts:98-119` |

---

## 4. Hardware Compatibility (AS608)

| ประเด็น | สิ่งที่ยืนยันได้จากโค้ด | ⚪ ต้องทดสอบ/ตรวจ datasheet |
|---|---|---|
| อ่าน template จากเซ็นเซอร์ | 🟡 โค้ดมี (`loadModel`→UpChar→อ่านแพ็กเก็ต) และเคยถูกเขียนใน commit `a52be52` แต่ **ไม่มีผลทดสอบ/บันทึกว่าสำเร็จบนบอร์ดจริงในรีโป** | ทดสอบจริง |
| เขียน template ลงเซ็นเซอร์อีกตัว | 🟡 โค้ดมี (DownChar→`storeModel`) ไม่มีผลทดสอบ | ทดสอบจริง |
| ใช้ template ร่วมกันข้ามเซ็นเซอร์ | ⚪ **ไม่มีหลักฐาน** ห้ามสรุปว่าได้ | ต้องทดสอบ: enroll ที่ A → copy → สแกนที่ B ด้วยนิ้วเดียวกัน หลายครั้ง/หลายมุม วัด FRR และ match score |
| ความเข้ากันได้ firmware/algorithm | ⚪ โค้ดไม่ได้อ่านรุ่น/เวอร์ชันของเซ็นเซอร์ (ไม่เรียก `getParameters`/ReadSysPara) | อ่านรุ่น/ความจุ/security level ของทั้ง 4 ตัว; module "AS608" ราคาถูกอาจเป็นชิปต่างผู้ผลิต |
| ขนาด template | โค้ดสมมติ **512 ไบต์** (`TEMPLATE_SIZE 512`, `.ino:110`) และ `downloadTemplate` รับได้ ≥512 | ⚪ ยืนยันขนาดจริงบนเครื่อง (log จำนวนไบต์ที่ได้) |
| จำนวน slot สูงสุด | 🟡 UI ตั้งเพดาน 999 (`actions.ts:2765`) **ไม่อิงความจุจริง**; ความจุจริงต่างตามรุ่น — ⚪ ตัวเลขทั่วไปที่เคยเห็นคือราว 162–300 ต่อโมดูล ต้องอ่านจากเซ็นเซอร์จริง (`getParameters`) ถ้าความจุน้อยกว่าจำนวนพนักงาน **ทุกแนวทางจะล้ม** |  อ่านค่าจริงทั้ง 4 ตัว |
| RAM/Flash ของ ESP32 | template 512B ต่อคน — buffer ชั่วคราวต่อ 1 template ไม่เป็นปัญหา; โค้ดเก่าใช้ `httpGetBig` โหลด JSON ทั้งชุดเข้า RAM (`…wifi.ino:515`) ซึ่งไม่ scale — ระบบใหม่ควร **ดึงทีละ template** | วัด free heap จริงตอนทำ TLS + libsodium |
| เวลา sync โดยประมาณ | คำนวณจากโค้ด: UART 57600 ≈ 5.7 KB/s ส่ง 512B ≈ 0.1 s + `delay(10)×4` + `delay(60)` + `storeModel` + HTTP ≈ **ประมาณ 0.5–1.5 วินาที/template/เครื่อง** (ประมาณการ ไม่ใช่ค่าวัด) ⇒ 100 คน × 3 เครื่อง ≈ 5–8 นาทีรวมถ้าไล่ต่อเนื่อง | วัดจริง |

**ข้อสรุป:** ต้องมี **PoC Gate** ก่อนพัฒนา — ถ้า template copy ข้ามเซ็นเซอร์ไม่แม่นพอ แนวทาง A/B ใช้ไม่ได้ ต้องกลับไปแนวทาง C

---

## 5. Proposed Architecture (To-Be) และเปรียบเทียบ 3 แนวทาง

### 5.1 เปรียบเทียบ

| เกณฑ์ | **A. Central vault (เข้ารหัสต่อเครื่อง)** | **B. Device-to-device ไม่เก็บถาวร** | **C. Local enrollment (ปัจจุบัน)** |
|---|---|---|---|
| ลงทะเบียนครั้งเดียว | 🟢 ใช่ | 🟡 ใช่ แต่ต้องมีต้นทางออนไลน์ตอนจะส่ง | 🔴 ไม่ (ทีละเครื่อง) |
| Security | 🟡 พื้นผิวโจมตีเพิ่ม (vault) แต่คุมได้: เข้ารหัสซองต่อ public key เครื่อง, KMS, audit | 🟡 ไม่มีสำเนาถาวรบน server แต่ต้องมีที่พักข้อมูลระหว่างทาง (สาขาอยู่คนละเครือข่าย ไม่มี LAN ร่วม จึงต้อง relay ผ่าน server อยู่ดี) | 🟢 ดีที่สุด (ไม่ออกจากเซ็นเซอร์) |
| Privacy/PDPA | 🔴 ข้อมูลชีวมิติ (sensitive) เก็บกลาง ต้อง DPIA + ฐานกฎหมาย + retention | 🟡 ลดการเก็บ แต่ยังเป็นการส่งข้อมูลชีวมิติออกจากเครื่อง | 🟢 minimization ดีสุด |
| ความซับซ้อนพัฒนา | 🔴 สูง (vault, key mgmt, sync state, firmware) | 🔴 สูงและเปราะ (ต้อง relay + จัดคิว + ต้นทางต้องออนไลน์) | 🟢 ต่ำ |
| ค่าใช้จ่าย | 🟡 KMS/secret store เล็กน้อย + งานพัฒนา | 🟡 งานพัฒนา | 🟢 ต่ำ แต่ค่าแรง HR ต่อเนื่อง |
| Offline | 🟢 เครื่อง pull ตอนออนไลน์ ใช้งาน local ตอนออฟไลน์ได้ | 🔴 ต้นทางต้องออนไลน์พร้อมปลายทาง | 🟢 ใช้งาน local ได้ |
| ขยายเครื่องในอนาคต | 🟢 เครื่องใหม่ bootstrap จาก vault ได้เลย | 🔴 ต้องหา "เครื่องต้นทาง" ทุกครั้ง | 🔴 enroll ทุกคนใหม่ |
| ความเสี่ยงข้อมูลสูญหาย | 🟢 มีสำเนากู้คืน (เปลี่ยนเซ็นเซอร์ได้) | 🔴 เซ็นเซอร์พัง = ต้อง enroll ใหม่ | 🔴 เหมือน B |
| เครื่องถูกขโมย | 🟡 ถูกขโมยได้ template ของ **เครื่องนั้น** (ถ้าเครื่องไม่ได้เข้ารหัส flash) แต่ revoke key ได้และซองของเครื่องอื่นไม่เปิดด้วยกุญแจเครื่องนั้น | 🟡 เหมือน A | 🟡 เหมือนกัน (template อยู่ในเซ็นเซอร์ plaintext) |
| กระทบ production เดิม | 🟡 ต้อง flash firmware ใหม่ทุกเครื่อง + migration เพิ่มตาราง (ไม่แตะตารางเดิม) | 🟡 เหมือน A | 🟢 ไม่กระทบ |

### 5.2 คำแนะนำ

**แนะนำ A** ภายใต้เงื่อนไข (1) PoC ฮาร์ดแวร์ผ่าน (2) กฎหมาย/DPO อนุมัติ (3) ตั้ง retention ได้ เหตุผล: เป็นทางเดียวที่ตอบ "ลงทะเบียนครั้งเดียว + เครื่องใหม่ + เปลี่ยนเซ็นเซอร์ + ออฟไลน์" ได้พร้อมกัน และตรงกับทางที่ spec เปิดไว้ (§6.2, บรรทัด 344-347) B ไม่เหมาะเพราะสาขาไม่มี LAN ร่วม ต้อง relay ผ่าน server อยู่ดี จึงได้ความเสี่ยงเกือบเท่า A แต่ไม่ได้ประโยชน์ด้านการกู้คืน

**ทางเลือกระหว่างทาง (ไม่ต้องรอ PoC/กฎหมาย):** ปรับ C ให้ HR กดครั้งเดียวสร้างคำสั่ง enroll ให้ครบทุกเครื่องที่อนุญาต (ใช้ `requestEnrollment` ที่มีอยู่วนต่อเครื่อง) พนักงานยังต้องวางนิ้วที่แต่ละสาขา ซึ่งไม่ตรง requirement แต่ลดงาน HR

### 5.3 ภาพรวม To-Be (แนวทาง A)

```mermaid
flowchart LR
  subgraph Office[GLT-001 Office]
    S1[AS608] --> E1[ESP32]
  end
  subgraph Br[สาขา GLT-002..004]
    S2[AS608] --> E2[ESP32]
  end
  E1 -- "1 UPLOAD: template ถูก seal ด้วย vault public key" --> API[workforce-api]
  API --> V[(Template Vault<br/>ciphertext + KMS-wrapped key<br/>ไม่ log)]
  API --> D[(biometric_template_distributions<br/>สถานะรายเครื่อง)]
  V -- "2 re-seal ต่อ device public key" --> API
  API -- "3 SYNC_TEMPLATE cmd (ซองเข้ารหัส)" --> E2
  E2 -- "4 write+verify → ACK(hash)" --> API
  API --> AUD[(Audit log)]
```

### 5.4 Sequence (Expected Workflow)

```mermaid
sequenceDiagram
  autonumber
  actor HR
  participant UI as SmartBoss Web
  participant API as workforce-api
  participant V as Vault/KMS
  participant O as Office (GLT-001)
  participant M as Medina/Madaguscar/Brittany
  HR->>UI: เลือกพนักงาน + ลงทะเบียนที่ Office
  UI->>API: requestEnrollment(employment, office, finger)
  API-->>O: ENROLL_BIOMETRIC (nonce, expiry)
  O->>O: พนักงานวางนิ้ว 2 ครั้ง, storeModel(slot)
  O->>API: ACK success (+ template sealed ด้วย vault pubkey)
  API->>V: เก็บ ciphertext, สร้าง template_id/version/hash
  API->>API: สร้าง distribution สถานะ PENDING ต่อเครื่องที่ได้รับสิทธิ์
  loop ทุกเครื่องปลายทาง
    API-->>M: SYNC_TEMPLATE (ซองเข้ารหัสต่อ pubkey เครื่องนั้น, slot ที่ server จัดให้)
    M->>M: เปิดซอง, uploadTemplate, verify
    M->>API: ACK (SUCCESS + hash) หรือ FAILED
    API->>API: SYNCED / FAILED→RETRYING
  end
  UI->>HR: ตารางสถานะรายเครื่อง
```

### 5.5 สถานะ Sync ที่เสนอ

| สถานะ | ความหมาย | ที่มา |
|---|---|---|
| PENDING | สร้างงานแล้ว ยังไม่ถูกส่งให้เครื่อง | ใหม่ |
| SYNCING | เครื่องรับคำสั่งแล้ว (ตรงกับ command `DELIVERED`) | map จากสถานะ command ที่มี |
| SYNCED | เครื่อง ACK SUCCESS + hash ตรง | map จาก `ACKED` |
| FAILED | เครื่อง ACK FAILED หรือ hash ไม่ตรง | map จาก `FAILED` |
| RETRYING | ล้มเหลว/หมดอายุ แล้วระบบสร้างคำสั่งใหม่ (จำกัดจำนวนครั้ง + backoff) | ใหม่ |
| OFFLINE | เครื่องไม่ส่ง heartbeat เกินเกณฑ์ (**derived** จาก `last_seen_at` ไม่เก็บ) | ใหม่ (ค่าเกณฑ์ต้องเป็น setting ไม่ hard code) |
| REVOKED | สิทธิ์ถูกถอน/ลบแล้ว | ขยายจาก `DELETED` |

สถานะปัจจุบันที่มี: enrollment `PENDING/ACTIVE/DELETED` (`0002_...sql:151-152`), command `PENDING/DELIVERED/ACKED/FAILED/EXPIRED/CANCELLED` (`0002_...sql:119-120`) ⇒ **ต้องมีตาราง distribution แยก** ไม่ควรยัดลง enrollment

---

## 6. Edge Cases

| กรณี | ระบบปัจจุบัน | ที่ต้องทำเพิ่มสำหรับ To-Be |
|---|---|---|
| เครื่อง Offline ระหว่าง sync | 🟡 command ค้าง `PENDING/DELIVERED` จนหมดอายุ (`device.repository.ts:288-289`) | คำสั่ง sync ต้อง TTL ยาว + re-queue; แสดง OFFLINE |
| เน็ตหลุดระหว่างส่ง | 🟡 ack ไม่ถึง → server ส่งคำสั่งซ้ำ (R4) | คำสั่งต้อง idempotent: ตรวจ hash ใน slot ก่อนเขียน |
| ไฟดับระหว่างบันทึก template | ⚪ ไม่มีข้อมูล (storeModel เป็นการเขียน flash ของเซ็นเซอร์) | หลังบูต เทียบ hash/ตรวจ slot แล้วรายงาน; ถ้าไม่ตรงให้ถือว่า FAILED |
| Slot เต็ม | 🟡 UI เพดาน 999 ไม่อิงเซ็นเซอร์ (R5) | อ่านความจุจริงจากเซ็นเซอร์ผ่าน heartbeat; server ปฏิเสธก่อนสร้างงาน |
| Slot ชนกัน | 🟢 unique `(device_id, slot)` + 409 (`device.service.ts:216-219`) | server เป็นคนจัด slot ต่อเครื่อง (ไม่ใช้ slot ของ Office ซ้ำ) |
| Template ซ้ำ (คนเดียวสองครั้ง/สองคนนิ้วคล้ายกัน) | 🔴 ไม่มีการตรวจ | ตรวจด้วย `fingerSearch` ก่อน enroll; แจ้ง HR ถ้า match คนอื่น |
| หลายนิ้ว | 🟢 schema รองรับ (ไม่มี unique ต่อพนักงาน) + UI เลือกนิ้ว | distribution ต่อ (template_id, device) |
| พนักงานลาออก | 🔴 ไม่อัตโนมัติ (R1) | consumer event `people.employment.terminated` → deletion job ทุกเครื่อง + ลบจาก vault ตาม retention |
| เปลี่ยนแผนก/สาขา | ⚪ ไม่พบโมเดลสิทธิ์รายสาขาของพนักงาน (ใครสแกนเครื่องไหนได้) | ต้องออกแบบ "device access policy" ใหม่ |
| เครื่องใหม่เข้าระบบ | 🔴 ต้อง enroll ใหม่หมด | bootstrap จาก vault เป็นชุดตามสิทธิ์ |
| เครื่องถูก reset | 🟡 key หาย → ต้อง activate ใหม่ (`README-TH.txt:14,32` ห้ามลบ NVS); เซ็นเซอร์ยังมี template | หลัง re-activate ให้ reconcile ด้วย heartbeat `template_count` + hash |
| เปลี่ยนเซ็นเซอร์ | 🔴 ต้อง enroll ใหม่ทั้งหมด | bootstrap จาก vault |
| เครื่องถูกเพิกถอนสิทธิ์ | 🟡 `revokeDevice` ถอน credential + `REVOKED` (`device.service.ts:152-187`) แต่ **ไม่ยกเลิก command ค้างและไม่ปิด enrollment ของเครื่องนั้น** | ยกเลิก distribution + หยุด re-seal ให้เครื่องนั้น |
| Sync สำเร็จบางเครื่อง | — | สถานะรายเครื่อง + retry เฉพาะที่ล้ม |
| ACK หาย/ซ้ำ | 🟢 ซ้ำถูกปฏิเสธ 409 (`ingestion.service.ts:443`); 🟡 firmware ไม่ retry ack (`workforce_client.h:261`) | ack ต้อง idempotent + firmware retry |
| กันลงเวลาผิดบุคคล | 🟢 ระบบ resolve ด้วย `(device_id, slot)` ที่ ACTIVE เท่านั้น (`device.repository.ts:352-366`); 🟡 หลัง copy template ต้องให้แน่ใจว่า slot ที่ถูกลบ/ลาออกถูกล้างจริงก่อนถูก reuse | ห้าม reuse slot จนกว่า DELETE ACK; verify hash |

---

## 7. Security & Privacy Assessment

| หัวข้อ | สถานะปัจจุบัน | ข้อกำหนดที่เสนอ (To-Be) |
|---|---|---|
| Encryption at rest | 🟢 template ไม่ถูกเก็บกลาง; 🟡 `sk` ใน NVS (⚪ ไม่ยืนยัน NVS encryption ใน Arduino build) | Vault: AES-256-GCM/XChaCha20-Poly1305 ต่อ record + data key ห่อด้วย KMS/secret store แยกจาก DB; เปิด flash/NVS encryption บนเครื่อง production |
| Encryption in transit | 🟢 HTTPS + ลายเซ็นทุกคำขอ (`workforce_client.h:372-386`) | ซองเข้ารหัสระดับ payload (sealed box ต่อ pubkey เครื่อง) ซ้อนบน TLS — กัน TLS-terminating proxy/CDN (มี Cloudflare ในโครงการ `docs/tor-cloudflare.md`) เห็น template |
| Key management | Ed25519 รายเครื่องใน NVS | ใช้ Ed25519 เดิมเป็นตัวตน; แปลงเป็น X25519 (`crypto_sign_ed25519_pk_to_curve25519`, libsodium ที่ firmware ใช้อยู่) หรือเพิ่มคู่กุญแจเข้ารหัสแยก (**ต้องตัดสินใจ ไม่ใช้กุญแจเดียวสองหน้าที่ถ้าไม่จำเป็น**); vault KEK แยกต่อ tenant + หมุนเวียนได้ |
| Device authentication | 🟢 Ed25519 + activation token ใช้ครั้งเดียว อายุ 1 ชม. (`device.controller.ts:51-60`, `device-activation.service.ts`) | **คงเดิม ห้ามย้อนไป shared key** |
| Device authorization | 🟡 มี `status ACTIVE` เท่านั้น | policy "พนักงานคนนี้ได้ที่เครื่องไหน" + server ไม่ส่งซองให้เครื่องที่ไม่ได้รับสิทธิ์ |
| Template access control | 🟢 API ไม่คืน hash/template (`device.service.ts:367`) | endpoint ดาวน์โหลดซองได้เฉพาะ `DeviceAuthenticated` ที่เป็นเจ้าของ pubkey; ไม่มี endpoint ฝั่ง HR ที่อ่าน template ได้; permission แยก (เช่น `workforce.devices.sync-biometric`) |
| Replay protection | 🟢 nonce + expiry สำหรับ command (`ingestion.service.ts:438-447`) | sync command ใช้ nonce เดิม + ผูกซองกับ `device_id`+`template_version` (AAD) กันเอาซองเครื่องหนึ่งไปใช้อีกเครื่อง |
| Audit log | 🟢 ทุก request/ack/delete มี audit (`device.service.ts:245-256,320-327`; `ingestion.service.ts:483-490`) | audit ทุกการอัปโหลด/แจก/ลบ/เข้าถึง vault (ไม่ใส่เนื้อ template) |
| Data retention | ⚪ ไม่มีนโยบายในโค้ด | กำหนดเป็น setting รายบริษัท (ตามกฎ "ห้าม hard code"); ลบ vault เมื่อลาออกพร้อม deletion jobs |
| Secure deletion | 🟡 deletion job รอ ack ต่อเครื่อง (`device.service.ts:306-315`) แต่ไม่มีตัวสร้างอัตโนมัติ (R1); backup ของ vault ต้องมีวงจรลบ/crypto-shred | crypto-shredding (ทำลาย key ของ record) + ครอบคลุม backup |
| Device revocation | 🟢 ถอน credential (`device.service.ts:152-187`) | + ยกเลิกงาน sync ค้าง + ล้างสิทธิ์ซอง |
| Least privilege | 🟢 permission แยก `devices.enroll-biometric` (`device.controller.ts:112,126`) | แยกสิทธิ์ vault; Payroll ไม่ควรเห็น (Guide/05 บรรทัด 12-30) |
| ห้ามเก็บภาพดิบ | 🟢 ไม่มีโค้ดเก็บภาพ | คงข้อกำหนด |
| ห้าม log template/key/token | 🟡 ไม่พบ log ที่พิมพ์ template; firmware พิมพ์ HTTP response ขึ้น Serial (`workforce_client.h:262`) | ห้ามพิมพ์ซองใน Serial/log; ตรวจในขั้น code review |

**ต้องผ่านการตรวจสอบกฎหมาย/ความเป็นส่วนตัวก่อนลงมือ (Gate):**
1. ฐานกฎหมายสำหรับข้อมูลชีวมิติ (PDPA มาตรา 26 — ข้อมูลอ่อนไหว) โดยเฉพาะ **การใช้ consent ในความสัมพันธ์นายจ้าง–ลูกจ้าง** (`Guide/05_SECURITY_OPERATIONS_TESTING_ROADMAP.md:23` ระบุไว้แล้วให้ DPO ตรวจ)
2. DPIA สำหรับ "การเก็บ template กลาง" ซึ่งต่างจากที่ DPIA ฉบับเดิมน่าจะประเมิน (device-local)
3. บทบาท Controller/Processor ระหว่างบริษัทลูกค้ากับ SmartBoss และผู้ให้บริการ infra (ปัจจุบัน production อยู่ DigitalOcean — ต้องประเมินการเก็บ/โอนข้อมูลข้ามประเทศ)
4. Privacy notice/ระยะเวลาเก็บ/สิทธิของเจ้าของข้อมูล และวิธีลงเวลาทางเลือก
5. แผนแจ้งเหตุละเมิดข้อมูล

---

## 8. Impact Analysis (ถ้าพัฒนาแนวทาง A)

> ชื่อไฟล์ "สร้างใหม่" เป็นข้อเสนอ ยังไม่ได้สร้าง

| ส่วน | แก้ไขไฟล์เดิม | สร้างใหม่ | เวลาประเมิน* |
|---|---|---|---|
| Database | `packages/workforce/db/src/schema/devices.ts` (เพิ่ม export); `…/schema/index.ts` | `migrations/00NN_biometric_template_vault.sql` (ตาราง vault + `biometric_template_distributions` + RLS `ENABLE/FORCE` ตามแบบ `0002_...sql:379-393`); เพิ่มชนิด command `SYNC_TEMPLATE`/`UPLOAD_TEMPLATE` ใน CHECK (`0002_...sql:110-112`) ต้อง `ALTER` constraint | 3–4 วัน |
| Backend | `devices/device.service.ts`, `device.repository.ts`, `ingestion/ingestion.service.ts` (ack รับ template/hash), `people/people.service.ts:333` (consumer ลาออก) | `biometric/vault.service.ts`, `biometric/envelope-crypto.ts`, `biometric/sync-scheduler.ts` (retry/expire sweep แก้ R2), jobs/consumer ลาออก | 8–12 วัน |
| API/Contracts | `packages/workforce/contracts/src/devices.ts` (command enum บรรทัด 107-113, ack schema 120-130), `routes.ts`, `ingestion.ts` | endpoint: `GET /device-ingestion/template-envelopes/:id`, `POST …/template-uploads`, `GET /biometric-sync-status` | 3–4 วัน |
| Frontend | `apps/web/app/(shell)/hr/settings/devices/page.tsx`, `enroll-fingerprint-form.tsx`, `hr/actions.ts:2729+`, `hr/employees/[id]/page.tsx` | คอมโพเนนต์ตารางสถานะรายเครื่อง + ปุ่ม retry/revoke; settings: เกณฑ์ OFFLINE, retention, เครื่องที่อนุญาตต่อสาขา | 4–6 วัน |
| ESP32 firmware | `workforce_client.h` (payload ack, หลาย command/รอบ, retry ack), `.ino` ทั้ง 5 สำเนา: `runWorkforceCommand` เพิ่ม case, ใช้ `downloadTemplate/uploadTemplate` พร้อมตรวจ checksum/ack/verify, เพิ่ม sealed-box | ไฟล์ crypto helper ร่วม — **แนะนำรวม 4 สำเนาที่ซ้ำกันเป็นโค้ดเดียว** (ลดความเสี่ยง drift R8) | 8–12 วัน (+ เวลาทดสอบบนบอร์ดจริง) |
| Infrastructure | `deploy/` (env ของ KMS/KEK), backup policy | secret store/KEK, กำหนด backup ที่ crypto-shred ได้ | 2–3 วัน |
| Security | ปรับ `docs/` threat model | เอกสาร DPIA, ผล pen-test เฉพาะ vault | 3–5 วัน (ขนานกับพัฒนา) + เวลาฝ่ายกฎหมาย (นอกเหนือการควบคุม) |
| Migration | — | สคริปต์ backfill: เครื่องเดิมที่มีนิ้วอยู่ **ไม่มี template ใน DB** ต้องให้ Office อัปโหลดขึ้น vault (ดึงจากเซ็นเซอร์ด้วย `UPLOAD_TEMPLATE` ทีละ slot) | 2–3 วัน |
| Automated tests | `apps/workforce-api/src/ingestion.test.ts`, `scripts/verify-device-protocol.mjs`, `testing/device-client.ts` (simulator เดินโปรโตคอลใหม่) | unit: envelope-crypto, state machine; integration: RLS, retry, revoke | 5–7 วัน |
| UAT | — | ดู §11 | 3–5 วัน |
| Deployment | — | ลำดับ: migration → API → web → firmware (ทีละเครื่อง เริ่มจากบอร์ดทดสอบ) | 1–2 วัน |
| Rollback | — | feature flag ปิด sync ฝั่ง server; firmware รุ่นใหม่ต้อง **backward-compatible** (ไม่รู้จัก command → ตก `UNSUPPORTED` และ ack FAILED ตามเดิม `.ino:456-458`); ตารางใหม่ drop ได้โดยไม่กระทบตารางเดิม | — |

\* ประมาณการแบบหยาบสำหรับนักพัฒนา 1 คน ยังไม่รวมเวลารอฮาร์ดแวร์/กฎหมาย ไม่ใช่ commitment — **รวมประมาณ 40–60 วันทำงาน** + PoC 2–3 วัน

### 8.1 เครื่อง Office และ Medina ต้อง flash ใหม่ไหม — กุญแจเดิมใน NVS รอดไหม

- **ต้อง flash** เพราะ logic อยู่ใน firmware (command ใหม่, sealed-box, การอัปโหลด template) 🔴
- **กุญแจเดิมรอดได้ถ้า flash แค่แอป ไม่ลบ NVS** ⚪ (ไม่ได้ทดลอง): คีย์เก็บใน namespace `wf_ident` คีย์ `sk` (`workforce_client.h:37,71-77`) และ sequence counter ใน NVS เช่นกัน (`:142,298-299`)
- **ความเสี่ยงที่ต้องตรวจก่อน flash:** (1) อย่าเลือก "Erase All Flash" (`README-TH.txt:14` ห้ามลบ flash/NVS); (2) ถ้าต้องเปลี่ยน Partition Scheme เพราะขนาดแอปโต (README-TH บรรทัด 12-13 กล่าวถึง) **ตำแหน่ง NVS อาจเปลี่ยนและกุญแจหาย** → ต้อง activate ใหม่ด้วย token; (3) ถ้าเปิด NVS/flash encryption ภายหลัง ต้อง provision ใหม่
- **มาตรการ:** ทดสอบ flash บนบอร์ดสำรองก่อน; สำรอง `device_id`/สถานะ ไว้; เตรียม activation token สำรองสำหรับ Office/Medina; ยืนยันว่า source ที่จะ flash เป็นรุ่นเดียวกับที่ใช้งานจริง (R7, R8)

---

## 9. รายการไฟล์ที่ได้รับผลกระทบ (สรุปจาก §8)

**แก้ไข:** `packages/workforce/db/src/schema/devices.ts`, `packages/workforce/contracts/src/devices.ts`, `…/routes.ts`, `…/ingestion.ts`, `apps/workforce-api/src/devices/{device.service,device.repository,device.controller}.ts`, `apps/workforce-api/src/ingestion/{ingestion.service,ingestion.controller}.ts`, `apps/workforce-api/src/people/people.service.ts`, `apps/web/app/(shell)/hr/actions.ts`, `apps/web/app/(shell)/hr/settings/devices/{page,enroll-fingerprint-form,delete-enrollments-button}.tsx`, `apps/web/app/(shell)/hr/employees/[id]/page.tsx`, `attendance/ESP/{attendance_esp32_workforce,Medina,Madaguscar,Brittany}/*.ino` + `workforce_client.h` (×4), `apps/workforce-api/src/ingestion.test.ts`, `scripts/verify-device-protocol.mjs`, `scripts/device-sim.mjs`

**สร้างใหม่ (ข้อเสนอ):** migration vault+distribution, `biometric/{vault.service,envelope-crypto,sync-scheduler}.ts`, UI สถานะ sync, เอกสาร DPIA/retention, shared firmware header

---

## 10. Development Roadmap

| Phase | งาน | ประตูผ่าน |
|---|---|---|
| 0 | **PoC ฮาร์ดแวร์** (ไม่แตะ production): อ่านรุ่น/ความจุ/ขนาด template; copy A→B ด้วยบอร์ดทดสอบและ **นิ้วทดสอบ** วัดความแม่นยำ | แม่นยำเท่า enroll ตรง → ไปต่อ; ไม่ผ่าน → ใช้ C |
| 0b | **Legal gate** DPIA/DPO อนุมัติ + ตัดสินใจ retention | เอกสารอนุมัติ |
| 1 | แก้ช่องโหว่เดิม: consumer ลาออก (R1), sweep command หมดอายุ (R2), ack ส่งซ้ำ/หลายคำสั่งต่อรอบ (R4), ย้าย WiFi credential ออกจาก source (R6) — **ทำได้โดยไม่ต้องรอ A** | test ผ่าน |
| 2 | DB + vault + envelope crypto + simulator | unit/integration ผ่าน |
| 3 | Firmware รุ่นใหม่ + ทดสอบบนบอร์ดสำรอง | PoC ซ้ำบนโค้ดจริง |
| 4 | UI + สถานะรายเครื่อง | UAT |
| 5 | Pilot: Office→Medina เฉพาะ test employee → ขยาย Madaguscar/Brittany | UAT checklist |
| 6 | Backfill พนักงานเดิม + ปิดช่อง legacy | รายงาน reconcile |

---

## 11. UAT Checklist

- [ ] Office → Medina/Madaguscar/Brittany: สแกนด้วยนิ้วเดียวกันผ่านทุกเครื่อง ≥ 20 ครั้งต่อเครื่อง (หลายมุม/นิ้วแห้ง-เปียก) บันทึก FRR/FAR
- [ ] สแกนแล้วชื่อ/สาขา/เวลาในระบบถูกคน; คนนอกระบบขึ้น NOT LINKED ไม่เกิด attendance
- [ ] ปิด WiFi เครื่องปลายทางระหว่าง sync → กลับมา sync ต่อได้ ไม่ซ้ำ ไม่เสียหาย
- [ ] ตัดไฟระหว่างเขียน template → หลังบูตสถานะไม่ผิด
- [ ] ACK หาย/ซ้ำ → ไม่ enroll ซ้ำ ไม่เกิดสถานะผิด
- [ ] ลาออก → ทุกเครื่องลบครบ (ตรวจเซ็นเซอร์จริง) + vault ถูกลบตาม retention
- [ ] เพิ่มเครื่องใหม่ → ได้ชุดพนักงานตามสิทธิ์
- [ ] Revoke เครื่อง → ไม่ได้รับซองใหม่ และงานค้างถูกยกเลิก
- [ ] ซองของเครื่อง A เปิดบนเครื่อง B ไม่ได้
- [ ] ไม่พบ template/token/key ใน log, Serial, audit, response ใดๆ
- [ ] Office/Medina หลัง flash: ไม่ถามโทเคนซ้ำ, sequence ไม่ถอยหลัง, heartbeat ปกติ
- [ ] ใช้ข้อมูลทดสอบเท่านั้น ไม่ใช้นิ้วพนักงานจริง (Guide/05 บรรทัด 361)

---

## 12. Risk Assessment

| ความเสี่ยง | โอกาส | ผลกระทบ | การลด |
|---|---|---|---|
| template ข้ามเซ็นเซอร์ใช้ไม่ได้/แม่นต่ำ | ไม่ทราบ ⚪ | สูงมาก (ทั้งโครงการล้ม) | PoC Gate ก่อน |
| ความจุเซ็นเซอร์ < จำนวนพนักงานรวม | ไม่ทราบ ⚪ | สูง | อ่านความจุจริงก่อนตัดสินใจ; ถ้าไม่พอ ใช้นโยบายสิทธิ์ต่อสาขา |
| ข้อมูลชีวมิติรั่วจาก vault | ต่ำ-กลาง | สูงมาก (PDPA) | envelope encryption, KMS แยก, audit, pen-test |
| กฎหมายไม่อนุมัติ | กลาง | สูง | Legal gate ก่อนเขียนโค้ด; fallback แนวทาง C |
| Flash แล้วกุญแจ NVS หาย (Office/Medina) | กลาง | กลาง (ต้อง activate ใหม่ ไม่เสียข้อมูล) | ทดสอบบอร์ดสำรอง; token สำรอง |
| Firmware ยังไม่เคยผ่านการทดสอบบนบอร์ดตามเอกสารเอง (R7) | สูง | กลาง-สูง | ทดสอบระบบปัจจุบันให้นิ่งก่อนต่อยอด |
| Source 4 สำเนาไม่ตรงกัน (drift) | สูง | กลาง | รวมโค้ดร่วม |
| Slot ตกค้างทำให้ match ผิดคน | กลาง | สูง (ลงเวลาผิดคน) | ไม่ reuse slot จนกว่า DELETE ACK; reconcile ด้วย hash |
| ไม่มี offline queue ใน Arduino firmware | สูง | กลาง | นอกขอบเขต sync แต่ควรแจ้งเจ้าของ |

---

## 13. Effort Estimation

| ช่วง | ประมาณ |
|---|---|
| PoC ฮาร์ดแวร์ (Phase 0) | 2–3 วัน (ต้องมีบอร์ด 2 ชุด + เวลาเข้าถึงเครื่อง) |
| Hardening ก่อนหน้า (Phase 1: R1,R2,R4,R6) | 5–8 วัน |
| พัฒนาแนวทาง A (Phase 2–4) | 35–50 วัน |
| UAT/Pilot/Backfill | 6–10 วัน |
| รวม | **ราว 50–70 วันทำงาน** (นักพัฒนา 1 คน) ไม่รวมเวลารอกฎหมาย |
| ทางเลือก C+ (ปุ่มลงทะเบียนทุกเครื่อง + Phase 1) | ราว 8–12 วัน |

(ประมาณการหยาบ ไม่ใช่ผลวัด ควรทบทวนหลัง PoC)

---

## 14. Recommendation และ Decision Required

**คำแนะนำ**
1. เริ่มที่ **Phase 0 PoC** และ **Legal gate** ขนานกัน ยังไม่เขียนโค้ดฟีเจอร์
2. ทำ **Phase 1 (hardening)** ได้เลยโดยไม่ต้องรอ — แก้ช่องโหว่จริงที่มีอยู่ (ลาออกไม่ลบนิ้ว, slot ค้าง)
3. ถ้า PoC และกฎหมายผ่าน → แนวทาง **A**; ถ้าไม่ผ่านอย่างใดอย่างหนึ่ง → แนวทาง **C+**

**ต้องการการตัดสินใจจากคุณ**
1. อนุมัติให้ทำ PoC ฮาร์ดแวร์ (ต้องใช้บอร์ด/เซ็นเซอร์ทดสอบ ไม่ใช่เครื่อง production และใช้นิ้วทดสอบเท่านั้น) ใช่หรือไม่
2. ใครเป็นผู้ติดต่อฝ่ายกฎหมาย/DPO และยอมรับได้ไหมที่ข้อมูลชีวมิติ (แบบเข้ารหัส) จะถูกเก็บกลางบนเซิร์ฟเวอร์ที่ DigitalOcean
3. นโยบายสิทธิ์: พนักงานทุกคนสแกนได้ทุกสาขา หรือกำหนดต่อสาขา/ต่อคน (กระทบ schema และจำนวนที่ต้องเก็บต่อเซ็นเซอร์ — ถ้าความจุเซ็นเซอร์จำกัดจะจำเป็น)
4. อนุมัติให้แยกงาน Phase 1 (hardening) ออกมาทำก่อนหรือไม่
5. ยืนยันว่า firmware ที่ flash อยู่บน Office/Medina ตอนนี้ตรงกับ source ใน `attendance/ESP/` หรือไม่ (ผมตรวจไม่ได้)
6. ตั้ง retention ของ template ใน vault (เช่น ลบเมื่อลาออกทันที หรือหลังกี่วัน) — ควรเป็น setting รายบริษัท

*ไม่มีการแก้ source, ไม่ได้รัน migration/deploy/flash, ไม่ได้ commit, ไม่ได้เรียก API production, ไม่ได้อ่านข้อมูลชีวมิติ และไม่ได้คัดลอกค่า secret ใดลงในรายงานนี้ (พบ WiFi credential ฝังใน source — อ้างตำแหน่งบรรทัดเท่านั้น)*
