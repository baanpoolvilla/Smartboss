-- โปรเจกต์ เป็นโมดูลของตัวเอง (ใช้ภายในก่อน) — ปิดเป็นค่าเริ่มต้น
-- เปิดให้เฉพาะบริษัทที่ใช้ Project Management และมีโปรเจกต์อยู่แล้ว ข้อมูลเดิมจะได้ไม่หายจากหน้าจอ
INSERT INTO "core"."modules" ("id", "code", "name", "color", "is_enabled", "sort_order")
VALUES (gen_random_uuid()::text, 'projects', 'โปรเจกต์', '#4F46E5', false, 10)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "core"."org_modules" ("org_id", "module_id", "is_enabled")
SELECT s."org_id", m."id", true
FROM "report_task"."stores" s
JOIN "core"."modules" m ON m."code" = 'projects'
WHERE s."key" = 'projects'
  AND CASE WHEN jsonb_typeof(s."data"::jsonb) = 'array' THEN jsonb_array_length(s."data"::jsonb) > 0 ELSE false END
  AND EXISTS (
    SELECT 1 FROM "core"."org_modules" om
    JOIN "core"."modules" rt ON rt."id" = om."module_id" AND rt."code" = 'report_task'
    WHERE om."org_id" = s."org_id" AND om."is_enabled"
  )
ON CONFLICT DO NOTHING;
