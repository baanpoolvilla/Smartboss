-- ใบงาน PM อัตโนมัติส่งตรวจ ผ่าน/ไม่ผ่าน (ผู้ใช้ 6/12/2569) — เพิ่มอย่างเดียว ปิดไว้ก่อน เปิดที่ ตั้งค่าแจ้งซ่อม
ALTER TABLE "core"."performance_settings" ADD COLUMN IF NOT EXISTS "pm_review_enabled" BOOLEAN NOT NULL DEFAULT false;
