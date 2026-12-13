-- PR/PO: บรรทัดบันทึกสีเทาในความเห็น (แก้/ขอเลื่อนกำหนดส่ง) แบบใบแจ้งซ่อม (ผู้ใช้ 13/12/2569) · เพิ่มอย่างเดียว ความเห็นเดิม = null = ปกติ
ALTER TABLE "maintenance"."purchase_order_comments" ADD COLUMN IF NOT EXISTS "kind" TEXT;
