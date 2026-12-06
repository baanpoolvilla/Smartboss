-- PM ล็อกวันเองจากปฏิทิน (ผู้ใช้ 6/12/2569) — เก็บเป็น "เดือน-วัน" (MM-DD) ซ้ำทุกปี
-- ว่าง = ใช้ความถี่แบบเดิม เพิ่มอย่างเดียว แผนเดิมไม่เปลี่ยน
ALTER TABLE "maintenance"."pm_schedules" ADD COLUMN IF NOT EXISTS "fixed_dates" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
