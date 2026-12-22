# ระบบลายนิ้วมือกลาง & Multi-Device Sync (Smartboss)

ลงทะเบียนนิ้วครั้งเดียวที่เครื่องใดก็ได้ → ใช้สแกนได้ทุกเครื่องที่มีสิทธิ์ · ใช้ Approach A (ตู้เก็บ template แบบเข้ารหัสที่ server)

> **สถานะ ณ วันส่งมอบ:** พัฒนาและทดสอบด้วย Simulator ผ่านแล้ว · **ยังไม่เคยทดสอบบนฮาร์ดแวร์จริง (AS608) เลย** ·
> ฟีเจอร์ปิดอยู่เป็นค่าเริ่มต้น (`BIOMETRIC_SYNC_ENABLED=false` + ตั้งค่ารายบริษัทเป็นปิด) ระบบเดิมจึงทำงานเหมือนเดิมทุกประการ

| เอกสาร | เนื้อหา |
|---|---|
| [01-architecture.md](01-architecture.md) | สถาปัตยกรรม การเข้ารหัส flow ทั้งหมด |
| [02-database-schema.md](02-database-schema.md) | ตาราง migration 0027 และ constraint |
| [03-api.md](03-api.md) | API ฝั่ง HR และฝั่งเครื่อง |
| [04-firmware-install.md](04-firmware-install.md) | ติดตั้งเฟิร์มแวร์ตัวเดียวลง 4 เครื่อง |
| [05-hardware-wiring.md](05-hardware-wiring.md) | การต่อสาย/ค่า board |
| [06-migration-guide.md](06-migration-guide.md) | นำเข้าลายนิ้วเดิม + backup/verify |
| [07-deployment-guide.md](07-deployment-guide.md) | ลำดับ deploy และเงื่อนไขก่อนเปิดใช้ |
| [08-rollback-guide.md](08-rollback-guide.md) | ถอยกลับทุกระดับ |
| [09-hr-manual.md](09-hr-manual.md) | คู่มือ HR |
| [10-uat-checklist.md](10-uat-checklist.md) | Hardware UAT (ต้องทำบนเครื่องจริง) |
| [11-test-report.md](11-test-report.md) | ผลทดสอบ (แยก Simulator กับฮาร์ดแวร์จริง) |
| [12-modified-files.md](12-modified-files.md) | รายการไฟล์ทั้งหมดที่เพิ่ม/แก้ |
| [13-phase0-hardware-compat.md](13-phase0-hardware-compat.md) | ชุดทดสอบความเข้ากันของ AS608 (เฟิร์มแวร์ PoC v2 + เครื่องมือ Windows) |
| [14-firmware-compatibility.md](14-firmware-compatibility.md) | wf-1.0.0 / wf-1.0.1 / sb-2.0.0: NVS, Device Identity, Partition |
| [15-hardware-uat-manual.md](15-hardware-uat-manual.md) | คู่มือ Hardware UAT ทีละขั้น GLT-003 ↔ GLT-004 พร้อมผลที่ถูกต้อง |
| [../audit/fingerprint-multi-device-sync-audit.md](../audit/fingerprint-multi-device-sync-audit.md) | รายงาน audit (Phase 1 เดิม) |

## ปัญหาจาก audit (R1–R7) → แก้ที่ไหน
| | ปัญหา | สถานะ |
|---|---|---|
| R1 | พ้นสภาพแล้วไม่มีตัวสร้างงานลบ | 🟢 `PeopleService.terminateEmployment` → `onEmploymentTerminated` (test ผ่าน) |
| R2 | คำสั่ง enroll หมดอายุแล้ว enrollment PENDING ค้างล็อก slot | 🟢 `expireStale` ใน dispatch (test ผ่าน) |
| R3 | ENROLL ACK ไม่ส่ง template_hash | 🟡 เฟิร์มแวร์ส่งแล้ว (คอมไพล์ผ่าน) · ยังไม่ทดสอบบนเครื่อง |
| R4 | firmware รับคำสั่งแรกตัวเดียว/ACK พลาดแล้วหาย | 🟡 คิวหลายคำสั่ง + outbox ใน NVS (คอมไพล์ผ่าน) · ยังไม่ทดสอบบนเครื่อง |
| R5 | ความจุเซนเซอร์ฮาร์ดโค้ด 1000 | 🟢 server จัด slot ตามความจุที่เซนเซอร์รายงาน · 🟡 firmware อ่าน ReadSysPara (ยังไม่ทดสอบบนเครื่อง) |
| R6 | Wi-Fi/รหัสผ่านฮาร์ดโค้ดในซอร์ส | 🟡 เฟิร์มแวร์ใหม่ไม่มี · **สเก็ตช์เก่าใน repo `attendance/` ยังมี → ต้องเปลี่ยนรหัส Wi-Fi (ผู้ใช้ทำ)** |
| R7 | เฟิร์มแวร์ไม่เคยถูกคอมไพล์/ทดสอบใน CI | 🟡 คอมไพล์ผ่านแล้ว (PlatformIO) · ทดสอบบนเครื่องยัง ⚪ |
