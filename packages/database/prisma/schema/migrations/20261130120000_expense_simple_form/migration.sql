-- ฟอร์มค่าใช้จ่ายแบบย่อ (ผู้ใช้ 30/11/2569): ไม่มีแนบใบเสร็จ/รายละเอียดใบเสร็จ, "ค่าอะไร" รวมเป็นอย่างเดียว ไม่คิดภาษี · ค่าเริ่มต้นปิด = ฟอร์มเดิม
ALTER TABLE "core"."performance_settings" ADD COLUMN "expense_simple_form" BOOLEAN NOT NULL DEFAULT false;
