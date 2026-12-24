-- บริษัทที่สมัครเอง: Boss เพิ่มคนงาน/แก้เวลาคนงานได้ (เมนู "คนงาน" ในระบบบุคคล) — เพิ่มสิทธิ์อย่างเดียว บริษัทเดิมไม่แตะ
INSERT INTO "core"."role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "core"."roles" r
  JOIN "core"."organizations" o ON o."id" = r."org_id" AND o."signup_source" = 'self'
  JOIN "core"."permissions" p ON p."code" IN ('daily_worker.manage', 'daily_worker.override')
 WHERE r."code" = 'CEO'
ON CONFLICT DO NOTHING;
