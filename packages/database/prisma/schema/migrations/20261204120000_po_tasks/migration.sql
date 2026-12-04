-- งานจาก PR/PO ที่ค้าง (ผู้ใช้ 4/12/2569) — เพิ่มอย่างเดียว ไม่หักคะแนนจนกว่าจะตั้ง po_dock_from
ALTER TABLE "core"."performance_settings" ADD COLUMN IF NOT EXISTS "po_dock_from" DATE;
ALTER TABLE "core"."performance_settings" ADD COLUMN IF NOT EXISTS "po_days_pending" INTEGER NOT NULL DEFAULT 2;
ALTER TABLE "core"."performance_settings" ADD COLUMN IF NOT EXISTS "po_days_approved" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "core"."performance_settings" ADD COLUMN IF NOT EXISTS "po_days_ordered" INTEGER NOT NULL DEFAULT 7;
