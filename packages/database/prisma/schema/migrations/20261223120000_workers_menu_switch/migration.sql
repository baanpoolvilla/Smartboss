-- เมนู "คนงาน" ในระบบบุคคล เปิด/ปิดได้รายบริษัทที่ /admin/modules
-- เปิดไว้ให้ทุกบริษัท (รวมที่ยังไม่เปิดระบบบุคคล) หน้าจอทุกคนจึงเหมือนเดิมจนกว่าบริษัทจะปิดเอง
INSERT INTO "core"."modules" ("id", "code", "name", "color", "is_enabled", "sort_order")
VALUES (gen_random_uuid()::text, 'daily_worker', 'คนงาน', '#B45309', false, 11)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "core"."org_modules" ("org_id", "module_id", "is_enabled")
SELECT o."id", m."id", true
  FROM "core"."organizations" o
  JOIN "core"."modules" m ON m."code" = 'daily_worker'
ON CONFLICT DO NOTHING;
