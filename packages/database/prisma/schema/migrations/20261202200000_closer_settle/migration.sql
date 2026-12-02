-- ผู้ปิดงานจบใบเองได้ (ไม่มีค่าใช้จ่าย / รู้ราคาแล้ว) — ค่าตั้งต้นปิด
ALTER TABLE "core"."performance_settings" ADD COLUMN "closer_settle" BOOLEAN NOT NULL DEFAULT false;
