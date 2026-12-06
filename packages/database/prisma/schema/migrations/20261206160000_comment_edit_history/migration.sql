-- ความเห็นใบแจ้งซ่อม/ใบสั่งซื้อที่ถูกแก้ — บอกว่าแก้เมื่อไร และข้อความเดิมก่อนแก้ (ผู้ใช้ 6/12/2569)
-- เพิ่มอย่างเดียว · ความเห็นเดิม = ไม่เคยแก้ (edited_at ว่าง)
ALTER TABLE "maintenance"."work_order_comments" ADD COLUMN IF NOT EXISTS "edited_at" TIMESTAMP(3);
ALTER TABLE "maintenance"."work_order_comments" ADD COLUMN IF NOT EXISTS "edit_history" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "maintenance"."purchase_order_comments" ADD COLUMN IF NOT EXISTS "edited_at" TIMESTAMP(3);
ALTER TABLE "maintenance"."purchase_order_comments" ADD COLUMN IF NOT EXISTS "edit_history" JSONB NOT NULL DEFAULT '[]';
-- ความเห็นใต้โน้ตในห้องแชท
ALTER TABLE "chat"."note_comments" ADD COLUMN IF NOT EXISTS "edited_at" TIMESTAMP(3);
ALTER TABLE "chat"."note_comments" ADD COLUMN IF NOT EXISTS "edit_history" JSONB NOT NULL DEFAULT '[]';
