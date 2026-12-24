-- 1) อนุมัติลาได้ทุกแผนก: บทบาทที่อนุมัติลาได้อยู่แล้วได้สิทธิ์นี้ทั้งหมด (บริษัทเดิมเหมือนเดิม)
--    ยกเว้นตำแหน่งหัวหน้างาน (MANAGER) ของบริษัทที่สมัครเอง — อนุมัติได้เฉพาะแผนกที่ตั้งเป็นหัวหน้า
INSERT INTO "core"."permissions" ("id", "code", "module_id")
SELECT gen_random_uuid()::text, 'hr.leave.approve_all', (SELECT m."id" FROM "core"."modules" m WHERE m."code" = 'hr')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "core"."role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "core"."roles" r
  JOIN "core"."role_permissions" rp ON rp."role_id" = r."id"
  JOIN "core"."permissions" held ON held."id" = rp."permission_id" AND held."code" = 'hr.leave.approve'
  LEFT JOIN "core"."organizations" o ON o."id" = r."org_id"
  JOIN "core"."permissions" p ON p."code" = 'hr.leave.approve_all'
 WHERE NOT (r."code" = 'MANAGER' AND o."signup_source" IS NOT DISTINCT FROM 'self')
ON CONFLICT DO NOTHING;

-- 2) แจ้งของเสีย: ฟอร์มสั้นให้พนักงานแจ้งเอง — ให้เฉพาะบริษัทที่สมัครเอง บริษัทเดิมติ๊กเองได้ที่หน้าบทบาท
INSERT INTO "core"."permissions" ("id", "code", "module_id")
SELECT gen_random_uuid()::text, 'maintenance.workorder.report', (SELECT m."id" FROM "core"."modules" m WHERE m."code" = 'maintenance')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "core"."role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "core"."roles" r
  JOIN "core"."organizations" o ON o."id" = r."org_id" AND o."signup_source" = 'self'
  JOIN "core"."permissions" p ON p."code" = 'maintenance.workorder.report'
 WHERE r."code" <> 'WORKER'
ON CONFLICT DO NOTHING;
