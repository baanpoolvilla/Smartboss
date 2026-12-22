# 03 · API

Prefix `/api/workforce/v1` · ทุก POST/PATCH ต้องมี `Idempotency-Key`

## ฝั่ง HR (Bearer token + permission)
| Method · Path | Permission | หน้าที่ |
|---|---|---|
| GET/PATCH `/biometric-sync/settings?company_id=` | devices.read / devices.manage | ตั้งค่า (เปิดใช้ต้อง `pdpa_approved:true`) |
| GET `/biometric-sync/overview` | devices.read | รายเครื่อง: online, ความจุ, ว่าง, จำนวน, job แยกสถานะ, progress, ล่าสุด, mismatch |
| GET `/biometric-sync/jobs?device_id&employment_id&status&limit` | devices.read | งาน sync (status OFFLINE คำนวณให้) |
| GET `/biometric-sync/events` | devices.read | ประวัติ |
| GET `/biometric-sync/mismatches?device_id` | devices.read | ความไม่ตรงกัน server ↔ เซนเซอร์ |
| POST `/biometric-sync/resync` | devices.enroll-biometric | requeue FAILED/RETRYING/PENDING (ทั้งหมด/เครื่อง/พนักงาน) |
| POST `/biometric-sync/jobs/{jobId}:retry` | devices.enroll-biometric | ลองงานเดียวใหม่ (รีเซ็ต attempts) |
| GET/PATCH `/employments/{id}/biometric-access` | read / manage | สิทธิ์ใช้เครื่อง รายพนักงาน |
| POST `/devices/{id}/biometric-import` | devices.manage | นำเข้าของเดิมเข้าตู้ (`confirm:false` = นับเฉยๆ) |
| POST `/devices/{id}/biometric-orphans:clear` | devices.enroll-biometric | ลบ slot กำพร้า |
| POST `/biometric-enrollments` | enroll-biometric | **เปลี่ยน:** `template_slot` ไม่ต้องส่ง (server จัดให้) · ตอบ `template_slot` กลับ · เต็ม → 409 |
| POST `/employments/{id}/biometric-enrollments:delete` | enroll-biometric | ลบทุกเครื่อง (ใช้ logic ใหม่; คืน `{jobs}` เหมือนเดิม) |

ไม่มี endpoint ใดคืน template/ciphertext/hash ให้ฝั่ง HR (มี test ตรวจ)

## ฝั่งเครื่อง (ลายเซ็น Ed25519 ต่อคำขอ)
| Path | ที่เพิ่ม |
|---|---|
| POST `/device-ingestion/heartbeats` | `sensor_capacity?`, `sensor_slots?` (base64 bitmap, bit0 = slot ต่ำสุดของไบต์) |
| GET `/device-ingestion/commands` | คำสั่งใหม่ `SYNC_TEMPLATE`, `UPLOAD_TEMPLATE`; `ENROLL_BIOMETRIC.payload.upload.server_pk` เมื่อเปิดฟีเจอร์ |
| GET `/device-ingestion/template-envelopes/{jobId}` | **ใหม่** ปล่อยซองให้เฉพาะเครื่องเจ้าของ job ขณะ job = SYNCING และคำสั่งยังไม่หมดอายุ |
| POST `/device-ingestion/commands:ack` | เพิ่ม `template_envelope?`, `template_hash?`, `error_code?` (nonce ใช้ได้ครั้งเดียว → ACK ซ้ำถูกปฏิเสธ) |

## ความปลอดภัยที่ test ยืนยัน
ซองผูก device+job (เครื่องอื่นขอ → 4xx) · AAD ผิด → ไม่เก็บอะไร · hash ผิด → ไม่ขึ้น SYNCED · ACK ซ้ำ → ปฏิเสธ · sync_events/audit ไม่มี ciphertext/กุญแจ
