-- ค้นแจ้งเตือนตามบริษัท+ชนิด (เช่น เตือน OT ค้างอนุมัติ) เดิมอ่านทั้งตาราง — จำลอง 10,001 บริษัท (10.7 ล้านแถว) ใช้ 15–17 วิ/ครั้ง
CREATE INDEX IF NOT EXISTS "notifications_org_id_type_idx" ON "core"."notifications" ("org_id", "type");
