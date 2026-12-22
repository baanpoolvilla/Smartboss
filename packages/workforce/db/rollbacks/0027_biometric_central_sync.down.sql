-- Rollback ของ migration 0027_biometric_central_sync.sql
--
-- ⚠️ ทำลายข้อมูลใน vault ทั้งหมด (template เข้ารหัส, sync jobs, ประวัติ, สิทธิ์รายเครื่อง)
--    ลายนิ้วที่อยู่ในเซ็นเซอร์ของแต่ละเครื่องและตาราง biometric_enrollments เดิม "ไม่ถูกแตะ"
--    ใช้ได้ต่อโดยไม่ต้องลงทะเบียนใหม่
--
-- ก่อนรัน:
--   1) ปิด BIOMETRIC_SYNC_ENABLED และ biometric_settings.central_storage_enabled
--   2) สำรองฐานข้อมูล (pg_dump) เก็บไว้ตามนโยบาย retention — ไฟล์สำรองมี ciphertext ของ vault
--   3) แถวใน device_commands ที่เป็น SYNC_TEMPLATE/UPLOAD_TEMPLATE ถูกยกเลิกก่อน (ด้านล่าง)
--   4) แถว biometric_enrollments สถานะ SUSPENDED/DELETE_PENDING ถูกปรับเป็น DELETED/ACTIVE ตามเหตุผลด้านล่าง
--
-- รันเป็น transaction เดียว (runner ของโปรเจกต์ใช้ transaction ต่อไฟล์) และไม่ลบเอง
-- ลบแถว schema_migrations ของเวอร์ชัน 27 ด้วยมือหลังรันสำเร็จ

BEGIN;

-- 1) ยกเลิกคำสั่งชนิดใหม่ที่ค้าง และลบแถวที่จะผิด constraint เดิม
UPDATE workforce.device_commands SET status = 'CANCELLED'
  WHERE command_type IN ('SYNC_TEMPLATE', 'UPLOAD_TEMPLATE') AND status IN ('PENDING', 'DELIVERED');
DELETE FROM workforce.device_commands WHERE command_type IN ('SYNC_TEMPLATE', 'UPLOAD_TEMPLATE');

-- 2) สถานะ enrollment ที่ constraint เดิมไม่รู้จัก
--    SUSPENDED → ACTIVE ไม่ถูกต้องเชิงธุรกิจ (คนลาออก) จึงแปลงเป็น DELETED ทั้งสองแบบ
--    เครื่องยังมีลายนิ้วค้างอยู่ในเซ็นเซอร์: ต้องสั่งลบจากหน้าเว็บ/CLEAR_SENSOR ภายหลัง
UPDATE workforce.biometric_enrollments SET status = 'DELETED', deleted_at = COALESCE(deleted_at, now())
  WHERE status IN ('SUSPENDED', 'DELETE_PENDING');

-- 3) ตาราง/คอลัมน์ใหม่
DROP TABLE IF EXISTS workforce.biometric_sync_events;
DROP TABLE IF EXISTS workforce.biometric_sync_jobs;
DROP TABLE IF EXISTS workforce.biometric_device_grants;
DROP TABLE IF EXISTS workforce.biometric_access_policies;

ALTER TABLE workforce.biometric_enrollments DROP COLUMN IF EXISTS template_id;
ALTER TABLE workforce.biometric_enrollments DROP COLUMN IF EXISTS source;

DROP TABLE IF EXISTS workforce.biometric_templates;
DROP TABLE IF EXISTS workforce.biometric_settings;

ALTER TABLE workforce.devices
  DROP COLUMN IF EXISTS sensor_capacity,
  DROP COLUMN IF EXISTS sensor_slots,
  DROP COLUMN IF EXISTS sensor_reported_at,
  DROP COLUMN IF EXISTS last_reconciled_at;

-- 4) คืน constraint และ index เดิมตาม 0002
ALTER TABLE workforce.device_commands DROP CONSTRAINT IF EXISTS device_commands_command_type_check;
ALTER TABLE workforce.device_commands
  ADD CONSTRAINT device_commands_command_type_check
  CHECK (command_type IN ('ENROLL_BIOMETRIC', 'DELETE_BIOMETRIC', 'CLEAR_SENSOR', 'UPDATE_CONFIG', 'REBOOT'));

ALTER TABLE workforce.biometric_enrollments DROP CONSTRAINT IF EXISTS biometric_enrollments_status_check;
ALTER TABLE workforce.biometric_enrollments
  ADD CONSTRAINT biometric_enrollments_status_check CHECK (status IN ('PENDING', 'ACTIVE', 'DELETED'));

DROP INDEX IF EXISTS workforce.biometric_enrollments_device_slot_key;
CREATE UNIQUE INDEX biometric_enrollments_device_slot_key
  ON workforce.biometric_enrollments (device_id, template_slot)
  WHERE status IN ('PENDING', 'ACTIVE');

COMMIT;
