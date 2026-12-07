-- ใบสั่งซื้อครบวงจรแบบงาน (ผู้ใช้ 7/12/2569): เตือนก่อนครบกำหนด · ขอเลื่อนกำหนดส่ง · ตรวจรับของ
-- เพิ่มอย่างเดียว · ใบเดิม = ไม่มีคำขอ/ไม่ต้องตรวจ · ตรวจรับของปิดไว้ก่อน เปิดที่ ตั้งค่าแจ้งซ่อม
ALTER TABLE "maintenance"."purchase_orders" ADD COLUMN IF NOT EXISTS "stage_due_on" DATE;
ALTER TABLE "maintenance"."purchase_orders" ADD COLUMN IF NOT EXISTS "due_request" JSONB;
ALTER TABLE "maintenance"."purchase_orders" ADD COLUMN IF NOT EXISTS "reminded_key" TEXT;
ALTER TABLE "maintenance"."purchase_orders" ADD COLUMN IF NOT EXISTS "inspect_status" TEXT;
ALTER TABLE "maintenance"."purchase_orders" ADD COLUMN IF NOT EXISTS "inspected_by" TEXT;
ALTER TABLE "maintenance"."purchase_orders" ADD COLUMN IF NOT EXISTS "inspected_at" TIMESTAMP(3);
ALTER TABLE "maintenance"."purchase_orders" ADD COLUMN IF NOT EXISTS "inspect_note" TEXT;
ALTER TABLE "core"."performance_settings" ADD COLUMN IF NOT EXISTS "po_inspect_enabled" BOOLEAN NOT NULL DEFAULT false;
