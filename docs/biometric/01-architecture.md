# 01 · สถาปัตยกรรม

## หลักการ
- **เครื่องเป็นเจ้าของการจับคู่ (matching) เสมอ** — เซนเซอร์ AS608 ยังสแกน/จับคู่ในตัวเองเหมือนเดิม server ไม่ทำ matching
- server เก็บ **template ที่เข้ารหัสแล้วเท่านั้น** เพื่อแจกจ่ายให้เครื่องอื่น ไม่เก็บภาพลายนิ้วมือดิบ ไม่เก็บ plaintext
- ยังใช้ **Ed25519 + Activation Token** เหมือนเดิม ไม่มี API key ร่วม ไม่มีตัวตนเครื่องฮาร์ดโค้ดในเฟิร์มแวร์

## การเข้ารหัสสองชั้น
1. **ตู้เก็บ (vault) — envelope encryption**: template แต่ละอันมี DEK สุ่ม 32 ไบต์ เข้ารหัส AES-256-GCM (AAD = template id + key id);
   DEK ถูกห่อด้วย KEK จาก env `BIOMETRIC_VAULT_KEY` (ไม่อยู่ใน DB) · KEK คนละตัวกับ `FIELD_ENCRYPTION_KEY` (config บังคับ)
   → ลบ `ciphertext` + `wrapped_dek` = crypto-shredding กู้คืนไม่ได้
2. **ระหว่างทาง (transport) — ECIES**: X25519 ephemeral + KDF `SHA256("smartboss-tpl-v1"‖epk‖recipientPk‖shared)` + AES-256-GCM
   - เครื่อง → server (ตอน enroll/นำเข้า): เข้ารหัสด้วย public key ของ server (derive จาก KEK ด้วย HKDF) · AAD `ul|<nonce>|<deviceId>`
   - server → เครื่อง (ตอน sync): เข้ารหัสด้วย public key X25519 ที่แปลงจากกุญแจเซ็น Ed25519 ของ **เครื่องนั้น** · AAD `dl|<jobId>|<deviceId>|<templateId>|<version>`
   - เครื่องใช้กุญแจเซ็นเดิม (NVS) แปลงเป็น X25519 ด้วย libsodium → **ไม่ต้องมีกุญแจใหม่/ไม่ต้องแก้ identity**
   - ซองผูกกับเครื่อง+job+เวอร์ชัน → ใช้ซ้ำ/ใช้ผิดเครื่อง/ถูกสลับ → ถอดไม่ได้

## Feature flag สองชั้น (ปิดเป็นค่าเริ่มต้นทั้งคู่)
| ชั้น | ที่ตั้ง | ผล |
|---|---|---|
| Server | env `BIOMETRIC_SYNC_ENABLED` (ต้องมี `BIOMETRIC_VAULT_KEY`) | ปิด = ไม่มีโค้ดส่วนใหม่ทำงานเลย |
| บริษัท | `biometric_settings.central_storage_enabled` | เปิดได้เมื่อมี `pdpa_approved_at` (DB CHECK) |

ปิดอยู่ = enroll ทำงานเหมือนรุ่นก่อน (เครื่องไม่ได้รับ server key จึงไม่อัปโหลด template)

## Flow หลัก
```
HR สั่ง enroll (เว็บ) ──► server จอง slot ว่างของเครื่อง (ตามความจุที่เซนเซอร์รายงาน)
        │                     └─ ENROLL_BIOMETRIC {slot, upload.server_pk}
เครื่อง Office: พนักงานวางนิ้ว 2 ครั้ง → UpChar → seal(server_pk) → ACK(template_envelope, hash)
        │
server: ถอดซอง → ตรวจ hash → vault.store (เข้ารหัส) → enrollment ACTIVE (เครื่องต้นทาง)
        └─ สร้าง sync job PENDING ให้ทุกเครื่องที่ "มีสิทธิ์" (ALL_DEVICES หรือ SELECTED)
เครื่องปลายทาง poll → SYNC_TEMPLATE {job, hash, size}
        └─ GET /device-ingestion/template-envelopes/{job} → ถอดซอง (core 0) → ตรวจ hash
        └─ (core 1, ตอนไม่มีนิ้ววาง) เช็ค slot ว่าง → DownChar+Store → อ่านกลับ SHA-256 ตรง? → ACK(hash)
server: ตรวจ hash ใน ACK == vault → job SYNCED + enrollment ACTIVE ที่เครื่องนั้น
```
- **ไม่สร้างข้อมูลหลายแหล่ง**: 1 template (ตู้) ↔ N enrollment (ต่อเครื่อง) ↔ N sync job
- **slot ต่อเครื่องจัดที่ server** (1..capacity-1, ต่ำสุดที่ว่าง) และจองทุกสถานะ PENDING/ACTIVE/SUSPENDED/DELETE_PENDING จนเครื่อง ACK การลบ → ไม่ซ้ำ ไม่ผูกผิดคน
- **สแกนไม่ถูกบล็อก**: sync รันเฉพาะตอนไม่มีนิ้ววาง ทีละ 1 งานต่อรอบ; การดึง/ถอดซองอยู่บน core 0

## สถานะ job
`PENDING → SYNCING → SYNCED` · ล้มเหลว → `RETRYING` (backoff ทวีคูณ) → `FAILED` เมื่อครบ `retry_max_attempts` ·
`OFFLINE` (คำนวณจาก `last_seen_at` เทียบ `offline_after_seconds` ไม่เก็บใน DB) · `REVOKED` (เครื่องถูกเพิกถอน/สิทธิ์ถูกถอน/พนักงานพ้นสภาพก่อน sync) ·
`DELETE_PENDING → DELETED` (รอเครื่อง ACK การลบ)

## พ้นสภาพ / ลบ (R1)
`terminateEmployment` เรียก `onEmploymentTerminated` ใน transaction เดียวกัน:
1. enrollment ที่ ACTIVE → `DELETE_PENDING` **ทันที** (ตัวสแกนระบุตัวตนเฉพาะ ACTIVE ⇒ สแกนไม่ได้ทันทีแม้เครื่องยังไม่ออนไลน์)
2. สร้างคำสั่ง `DELETE_BIOMETRIC` ทุกเครื่อง (อายุ `deletion_command_ttl_hours` = ทน offline) · เครื่องลบแล้วอ่านกลับว่า slot ว่างจริงจึง ACK
3. template ในตู้: ทำลายทันที (`retention_days_after_termination=0`) หรือรอครบวันที่ตั้งแล้ว purge (crypto-shred)
4. ทุกขั้นเขียน audit + `biometric_sync_events` (ไม่มีข้อมูลชีวมิติ)

## Reconciliation
heartbeat รายงาน `sensor_capacity` + `sensor_slots` (bitmap) → server เทียบกับที่เชื่อ:
`MISSING_ON_SENSOR` (ซ่อมอัตโนมัติด้วย job ใหม่) · `ORPHAN_ON_SENSOR` (ต้องให้ HR ตัดสิน: ลบ slot) · `COUNT_DIFFERS`

## ไม่ได้ทำ / ข้อจำกัดที่ต้องรู้
- **ยังไม่ยืนยันว่า template ของ AS608 ข้ามตัวเซนเซอร์ได้จริง** (⚪ ต้องรันชุดทดสอบใน 13-phase0) — ถ้าไม่ผ่าน Approach A ใช้ไม่ได้กับคู่เซนเซอร์นั้น
- ขนาด template สมมติ 512 ไบต์ (AS608) — เฟิร์มแวร์/server รองรับ 1..4096 แต่ต้องยืนยันกับเซนเซอร์จริง
- เครื่องรุ่นเก่า (เฟิร์มแวร์เดิม) ยังใช้งานได้ แต่ไม่เข้าร่วมระบบกลาง (ไม่รายงาน bitmap/ไม่รับ SYNC)
