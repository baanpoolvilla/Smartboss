# 02 · ฐานข้อมูล (migration 0027)

ไฟล์: `packages/workforce/db/migrations/0027_biometric_central_sync.sql` · rollback: `packages/workforce/db/rollbacks/0027_biometric_central_sync.down.sql`
(rollback อยู่นอกโฟลเดอร์ migrations เพราะ migrator โหลดทุก `*.sql` ในโฟลเดอร์นั้น)

ทุกตารางใหม่: `ENABLE + FORCE ROW LEVEL SECURITY` ด้วย `workforce.current_tenant_id()` + GRANT ให้ `workforce_app` (schema-invariants test ตรวจให้)

| ตาราง | หน้าที่ | จุดสำคัญ |
|---|---|---|
| `biometric_settings` | ตั้งค่ารายบริษัท (PK tenant+company) | `central_storage_enabled` default **false**; CHECK เปิดได้เมื่อมี `pdpa_approved_at`; retention/retry/offline/TTL ทั้งหมดเป็น setting (ไม่ฮาร์ดโค้ด) |
| `biometric_templates` | ตู้เก็บ (เข้ารหัส) | `ciphertext`, `wrapped_dek`, `key_id`, `template_hash`, `template_size 1..4096`; `status` ACTIVE/SUPERSEDED/DELETE_PENDING/DELETED; CHECK: DELETED ⇔ ciphertext/DEK เป็น NULL; unique ACTIVE ต่อ (employment, finger) |
| `biometric_access_policies` | สิทธิ์รายพนักงาน | `ALL_DEVICES` / `SELECTED` |
| `biometric_device_grants` | เครื่องที่เลือกไว้ (เมื่อ SELECTED) | |
| `biometric_sync_jobs` | งาน sync ต่อ (template × เครื่อง) | status ครบตามสเปค; `attempts`, `next_attempt_at`, `command_id`, `enrollment_id`, `template_slot`, `is_source`; unique ของ job ที่ยังไม่จบต่อ (template, device) |
| `biometric_sync_events` | ประวัติ/audit รายเหตุการณ์ | `detail` เป็นเมตาดาต้าเท่านั้น (ห้ามมี template/hash/กุญแจ) |

## ตารางเดิมที่ปรับ (ไม่ลบข้อมูลเดิม)
- `devices` + `sensor_capacity`, `sensor_slots` (bytea), `sensor_reported_at`, `last_reconciled_at`
- `device_commands` CHECK เพิ่ม `SYNC_TEMPLATE`, `UPLOAD_TEMPLATE`
- `biometric_enrollments`: status เพิ่ม `SUSPENDED`, `DELETE_PENDING`; เพิ่ม `template_id`, `source` (LOCAL/SYNC/IMPORT);
  unique index ของ slot สร้างใหม่ให้ครอบทั้ง 4 สถานะที่จอง slot (กัน slot ซ้ำ/ผูกผิดคน)

## การลบอย่างปลอดภัย
ลบ = ตั้ง `ciphertext`/`wrapped_dek` เป็น NULL (crypto-shredding) → `status=DELETED` (CHECK บังคับ) ·
`purge_after` + `purgeDueTemplates` ทำตามวัน retention · หมุนกุญแจ: `BIOMETRIC_VAULT_KEY_PREVIOUS(+_ID)` ให้ถอดของเก่าได้ระหว่างย้ายไปกุญแจใหม่
