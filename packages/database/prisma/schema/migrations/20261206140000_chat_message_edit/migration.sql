-- แก้ไขข้อความแชท + ประวัติข้อความเดิม (ผู้ใช้ 6/12/2569) — เพิ่มอย่างเดียว ข้อความเดิมไม่เปลี่ยน
ALTER TABLE "chat"."messages" ADD COLUMN IF NOT EXISTS "edited_at" TIMESTAMP(3);
ALTER TABLE "chat"."messages" ADD COLUMN IF NOT EXISTS "edit_history" JSONB NOT NULL DEFAULT '[]';
